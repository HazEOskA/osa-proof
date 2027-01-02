// Trwała konfiguracja apki (v17): konfiguracja API/MCP/workera ma
// przeżywać aktualizację APK i czyszczenie storage WebView.
//
// Diagnoza (23.12.2026): endpoint/token/sesja, adres workera CodeSpace,
// inference i motywy żyły wyłącznie w localStorage WebView, a token
// workera w sessionStorage (ginął z założenia przy restarcie). Baza
// embedded (w tym konfiguracja MCP z parowania QR: settings.mcp_url /
// mcp_token) żyje w IndexedDB, a zapis był debounce'owany 150 ms bez
// flush przy zamknięciu apki. Aktualizacja w miejscu storage WebView
// zwykle zachowuje, ale reinstalacja / czyszczenie danych / ubity
// proces przed zapisem = konfiguracja znika.
//
// Naprawa: lustro krytycznych kluczy w Capacitor Preferences (natywny
// SharedPreferences w prywatnym katalogu apki, poza WebView). Przy
// starcie: wartość z Preferences odtwarza localStorage; brak w
// Preferences + wartość w local/sessionStorage = migracja do
// Preferences.
//
// P0-02 (v51): SEKRETY (SECRET_KEYS) nie idą już do Preferences ani
// localStorage plaintextem. Trwały zapis: Android Keystore (plugin
// OsaSecureStore) / Electron safeStorage (desktop). W runtime sekret
// żyje w cache'u pamięci (getSecret), hydrate migruje stare kopie
// plaintext i kasuje je po weryfikacji. Brak magazynu na platformie
// natywnej/desktop = fail-closed z błędem PL; web = memory-only GATED.
// Eksport konfiguracji domyślnie sekrety redaguje.
import { Preferences } from "@capacitor/preferences";
import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  migratePlaintextSecrets,
  SecureStoreUnavailableError,
  type SecureAdapter,
} from "./secure-store";

export const DURABLE_KEYS = [
  "osa-proof-endpoint",
  "osa-proof-token",
  "osa-proof-session",
  "osa-proof-user",
  "osa-proof-mode",
  "osa-inference",
  "osa-codespace-worker-url",
  "osa-codespace-worker-token",
  "osa-code-mode",
  "osa-code-repo",
  "osa-provider-hub-v1",
  "osa-guardian-prefs-v1",
  "osa-guardian-progress-v1",
  "osa-order-custom-templates-v1",
  "osa.theme.v1.active",
  "osa.theme.v1.community",
  // v50: klucze, które wcześniej żyły tylko w WebView (writerzy omijali
  // durableSet, a część nie była nawet na liście).
  "osa-widget-engine-v1",
  "osa.onboarding.v45",
  "osa-codespace-tab",
] as const;

/** Prefiksy kluczy dynamicznych (prefs czatu per rozmowa). */
export const DURABLE_PREFIXES = ["osa-proof-chat-prefs-"] as const;

export const SECRET_KEYS = new Set([
  "osa-proof-token",
  "osa-proof-session",
  "osa-codespace-worker-token",
  "osa-inference", // może zawierać klucz API inference
]);

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function lsSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch { /* storage niedostępny */ }
}
function lsRemove(key: string): void {
  try {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  } catch { /* ignore */ }
}

// --- P0-02: bezpieczny magazyn sekretów ------------------------------
interface OsaSecureStorePlugin {
  available(): Promise<{ available: boolean; backend?: string }>;
  get(opts: { key: string }): Promise<{ value: string | null }>;
  set(opts: { key: string; value: string }): Promise<void>;
  remove(opts: { key: string }): Promise<void>;
}
const nativeSecurePlugin = registerPlugin<OsaSecureStorePlugin>("OsaSecureStore");

const memorySecrets = new Map<string, string>();
let secureAdapter: SecureAdapter | null | undefined; // undefined = jeszcze nie rozwiązany
let secureRequired = false;
let secureStatus: { mode: "unknown" | "secure" | "memory-only" | "unavailable"; detail: string } = {
  mode: "unknown",
  detail: "hydrate jeszcze nie przeszedł",
};

export function getSecret(key: string): string | null {
  return memorySecrets.get(key) ?? null;
}
export function getSecureStoreStatus() {
  return { ...secureStatus };
}

function resolveSecureAdapter(): SecureAdapter | null {
  if (secureAdapter !== undefined) return secureAdapter;
  const desktop = (globalThis as { window?: Window }).window?.osaDesktop;
  if (desktop?.secureAvailable && desktop.secureGet && desktop.secureSet && desktop.secureRemove) {
    secureRequired = true;
    secureAdapter = {
      kind: "electron-safeStorage",
      available: () => desktop.secureAvailable!().then((r) => r.available),
      get: (key) => desktop.secureGet!(key).then((r) => r.value),
      set: (key, value) => desktop.secureSet!(key, value).then(() => undefined),
      remove: (key) => desktop.secureRemove!(key).then(() => undefined),
    };
  } else if (Capacitor.isNativePlatform()) {
    secureRequired = true;
    secureAdapter = {
      kind: "android-keystore",
      available: () => nativeSecurePlugin.available().then((r) => r.available),
      get: (key) => nativeSecurePlugin.get({ key }).then((r) => r.value),
      set: (key, value) => nativeSecurePlugin.set({ key, value }).then(() => undefined),
      remove: (key) => nativeSecurePlugin.remove({ key }).then(() => undefined),
    };
  } else {
    secureRequired = false;
    secureAdapter = null;
  }
  return secureAdapter;
}

function reportSecureError(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  secureStatus = { mode: "unavailable", detail: message };
  console.error(`[OSA secure-store] ${message}`);
  try {
    window.dispatchEvent(new CustomEvent("osa-secure-store-error", { detail: message }));
  } catch { /* brak window (testy) */ }
}

/** Start apki: odtwórz konfigurację z trwałego magazynu do localStorage
 *  albo zmigruj istniejącą konfigurację WebView do trwałego magazynu. */
export async function hydrateDurableConfig(): Promise<{ restored: number; migrated: number }> {
  let restored = 0;
  let migrated = 0;
  for (const key of DURABLE_KEYS) {
    if (SECRET_KEYS.has(key)) continue; // P0-02: sekrety niżej, przez secure-store
    try {
      const { value } = await Preferences.get({ key });
      const local = lsGet(key);
      if (value !== null && value !== undefined) {
        if (local !== value) {
          lsSet(key, value);
          restored++;
        }
      } else if (local !== null) {
        await Preferences.set({ key, value: local });
        migrated++;
      }
    } catch {
      // Brak pluginu (web/dev): konfiguracja działa jak dotąd z localStorage.
    }
  }
  // P0-02: sekrety — migracja plaintext (Preferences/localStorage) do
  // magazynu platformowego, cache w pamięci, kopie plaintext kasowane
  // po weryfikacji. Fail-closed na natywnej/desktopowej platformie.
  try {
    const adapter = resolveSecureAdapter();
    const result = await migratePlaintextSecrets({
      keys: [...SECRET_KEYS],
      readPlain: async (key) => {
        try {
          const { value } = await Preferences.get({ key });
          if (value !== null && value !== undefined) return value;
        } catch { /* web */ }
        return lsGet(key);
      },
      deletePlain: async (key) => {
        lsRemove(key);
        try { await Preferences.remove({ key }); } catch { /* web */ }
      },
      secure: adapter,
      requireSecure: secureRequired,
    });
    for (const [key, value] of Object.entries(result.values)) memorySecrets.set(key, value);
    migrated += result.migrated;
    secureStatus = result.mode === "secure"
      ? { mode: "secure", detail: adapter?.kind ?? "secure" }
      : { mode: "memory-only", detail: "web/dev: brak magazynu platformowego, sekrety tylko w pamięci sesji (GATED)" };
    if (result.mode !== "secure") console.warn(`[OSA secure-store] ${secureStatus.detail}`);
    if (result.errors?.length) reportSecureError(new Error(result.errors[0]));
  } catch (err) {
    reportSecureError(err);
    // Fail-closed, ale bez utraty: stare kopie plaintext zostają na
    // miejscu (migracja ich nie skasowała), wartości trafiają tylko do
    // pamięci sesji, a błąd jest jawny (status + event + konsola PL).
    for (const key of SECRET_KEYS) {
      const plain = lsGet(key);
      if (plain !== null) memorySecrets.set(key, plain);
    }
  }
  // Klucze dynamiczne: odtwórz z Preferences wszystko spod prefiksów.
  try {
    const { keys } = await Preferences.keys();
    for (const key of keys) {
      if (!DURABLE_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
      const { value } = await Preferences.get({ key });
      if (value !== null && value !== undefined && lsGet(key) !== value) {
        lsSet(key, value);
        restored++;
      }
    }
  } catch { /* web/dev */ }
  return { restored, migrated };
}

/** Zapis krytycznego klucza: localStorage (odczyt synchroniczny) +
 *  lustro w trwałym magazynie natywnym. */
export function durableSet(key: string, value: string): void {
  if (SECRET_KEYS.has(key)) {
    // P0-02: sekret tylko do pamięci + magazynu platformowego.
    const adapter = resolveSecureAdapter();
    if (secureRequired && !adapter) {
      throw new SecureStoreUnavailableError("brak adaptera platformowego");
    }
    memorySecrets.set(key, value);
    lsRemove(key);
    void Preferences.remove({ key }).catch(() => {});
    if (adapter) {
      void adapter.set(key, value).catch((err) => {
        memorySecrets.delete(key);
        reportSecureError(err);
      });
    } else {
      secureStatus = { mode: "memory-only", detail: "web/dev: sekret tylko w pamięci sesji (GATED), nie zapisany na dysk" };
      console.warn(`[OSA secure-store] ${secureStatus.detail}`);
    }
    return;
  }
  lsSet(key, value);
  void Preferences.set({ key, value }).catch(() => {});
}

export function durableRemove(key: string): void {
  if (SECRET_KEYS.has(key)) {
    memorySecrets.delete(key);
    lsRemove(key);
    void Preferences.remove({ key }).catch(() => {});
    const adapter = resolveSecureAdapter();
    if (adapter) void adapter.remove(key).catch((err) => reportSecureError(err));
    return;
  }
  lsRemove(key);
  void Preferences.remove({ key }).catch(() => {});
}

/** Eksport konfiguracji do pliku (droga odzysku po reinstalacji —
 *  Android przy odinstalowaniu kasuje dane apki i tego nie da się
 *  obejść bez backupu). Sekrety redagowane, chyba że jawna zgoda. */
export async function exportDurableConfig(includeSecrets = false): Promise<string> {
  const values: Record<string, string> = {};
  for (const key of DURABLE_KEYS) {
    let value: string | null = null;
    if (SECRET_KEYS.has(key)) {
      value = getSecret(key); // P0-02: sekret tylko z pamięci/magazynu
    } else {
      try {
        value = (await Preferences.get({ key })).value;
      } catch { /* web */ }
      value = value ?? lsGet(key);
    }
    if (value === null) continue;
    values[key] = !includeSecrets && SECRET_KEYS.has(key) ? "__REDACTED__" : value;
  }
  return JSON.stringify(
    {
      format: "osa-proof-config",
      version: 1,
      exportedAt: new Date().toISOString(),
      secretsIncluded: includeSecrets,
      note: includeSecrets
        ? "Zawiera tokeny — trzymaj jak hasło, nie wysyłaj przez czat."
        : "Tokeny zredagowane — po imporcie wpisz je ponownie albo sparuj QR jeszcze raz.",
      values,
    },
    null,
    2,
  );
}

/** Import konfiguracji z pliku eksportu. Zredagowane sekrety pomijane. */
export async function importDurableConfig(json: string): Promise<{ imported: number; skipped: number }> {
  const parsed = JSON.parse(json) as Record<string, unknown>;
  if (parsed.format !== "osa-proof-config")
    throw new Error("To nie jest plik konfiguracji OSA Proof (format osa-proof-config).");
  const values = (parsed.values ?? {}) as Record<string, unknown>;
  let imported = 0;
  let skipped = 0;
  for (const key of DURABLE_KEYS) {
    const value = values[key];
    if (typeof value !== "string" || value === "__REDACTED__") {
      skipped++;
      continue;
    }
    durableSet(key, value);
    imported++;
  }
  return { imported, skipped };
}
