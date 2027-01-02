// P0-02 (v51): adapter bezpiecznego magazynu sekretów.
//
// Sekrety (tokeny/sesja/klucz inference) NIE żyją już plaintextem w
// localStorage ani Capacitor Preferences. Trwały zapis idzie wyłącznie
// przez magazyn platformowy:
//   - desktop Electron: safeStorage (DPAPI / Keychain / Secret Service),
//     szyfrogram w userData/secure-store.json (desktop/main.cjs),
//   - Android: własny plugin Capacitor OsaSecureStore — AES-GCM, klucz
//     w Android Keystore, szyfrogram w prywatnych SharedPreferences,
//   - web/dev: brak magazynu platformowego = sekret tylko w pamięci
//     sesji (memory-only), jawny status GATED, zero zapisu plaintext.
//
// Fail-closed: na platformie natywnej/desktopowej brak działającego
// magazynu = błąd PL i brak zapisu (nigdy cichy fallback do plaintext).
// Migracja plaintext -> secure kasuje kopię plaintext dopiero po
// zweryfikowanym odczycie z magazynu (bez utraty tokenów).

export interface SecureAdapter {
  kind: string;
  available(): Promise<boolean>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export class SecureStoreUnavailableError extends Error {
  constructor(detail: string) {
    super(
      `Bezpieczny magazyn sekretów niedostępny (${detail}). ` +
        `Sekret NIE został zapisany plaintextem — fail-closed. ` +
        `Sprawdź magazyn systemowy (Keystore/DPAPI/Keychain/Secret Service) i spróbuj ponownie.`,
    );
    this.name = "SecureStoreUnavailableError";
  }
}

export interface MigrationDeps {
  keys: readonly string[];
  /** Odczyt starej kopii plaintext (localStorage/Preferences). */
  readPlain(key: string): Promise<string | null>;
  /** Usunięcie kopii plaintext — wołane dopiero po weryfikacji secure. */
  deletePlain(key: string): Promise<void>;
  secure: SecureAdapter | null;
  /** true na Android/desktop: brak secure = błąd, nie memory-only. */
  requireSecure: boolean;
}

export interface MigrationResult {
  /** Wartości sekretów do cache'u w pamięci (odczyt synchroniczny). */
  values: Record<string, string>;
  migrated: number;
  plaintextRemoved: number;
  mode: "secure" | "memory-only";
  /** Błędy odczytu magazynu per klucz. Caller MUSI je pokazać. */
  errors?: string[];
}

/**
 * Migracja/odtworzenie sekretów. Czysta logika (adaptery wstrzykiwane),
 * testowana w scripts/test-secure-store.ts z fake'ami + restartem.
 */
export async function migratePlaintextSecrets(deps: MigrationDeps): Promise<MigrationResult> {
  const values: Record<string, string> = {};
  let migrated = 0;
  let plaintextRemoved = 0;

  const secureOk = deps.secure ? await deps.secure.available().catch(() => false) : false;
  if (!secureOk && deps.requireSecure) {
    // Fail-closed: nie kasujemy plaintext (bez utraty), ale też nie
    // udajemy, że jest bezpiecznie — caller pokazuje błąd PL.
    throw new SecureStoreUnavailableError(deps.secure?.kind ?? "brak adaptera");
  }

  const errors: string[] = [];
  for (const key of deps.keys) {
    const plain = await deps.readPlain(key).catch(() => null);
    if (secureOk && deps.secure) {
      let stored: string | null;
      try {
        stored = await deps.secure.get(key);
      } catch (e) {
        // Błąd odczytu to NIE brak sekretu: nic nie zapisuj ani nie
        // kasuj, wartość z plaintext (jeśli jest) tylko do pamięci.
        errors.push(`${key}: ${e instanceof Error ? e.message : String(e)}`);
        if (plain !== null) values[key] = plain;
        continue;
      }
      if (stored !== null && stored !== undefined) {
        values[key] = stored;
        if (plain !== null) {
          await deps.deletePlain(key);
          plaintextRemoved++;
        }
        continue;
      }
      if (plain !== null) {
        await deps.secure.set(key, plain);
        const verify = await deps.secure.get(key);
        if (verify !== plain) {
          // Nie kasuj plaintext — migracja niezweryfikowana.
          throw new Error(
            `Migracja sekretu ${key} do bezpiecznego magazynu nie przeszła weryfikacji odczytu; kopia plaintext zachowana.`,
          );
        }
        values[key] = plain;
        await deps.deletePlain(key);
        plaintextRemoved++;
        migrated++;
      }
    } else if (plain !== null) {
      // Web/dev memory-only: wartość do pamięci sesji, plaintext z dysku
      // kasujemy, żeby nie leżał dalej w localStorage.
      values[key] = plain;
      await deps.deletePlain(key);
      plaintextRemoved++;
    }
  }

  return {
    values, migrated, plaintextRemoved,
    mode: secureOk ? "secure" : "memory-only",
    ...(errors.length ? { errors } : {}),
  };
}
