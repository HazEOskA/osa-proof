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
// Preferences. Tokeny zostają w prywatnym storage urządzenia
// właściciela; nigdy w logach, a eksport konfiguracji domyślnie je
// redaguje (jawna zgoda = includeSecrets).
import { Preferences } from "@capacitor/preferences";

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

const SECRET_KEYS = new Set([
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

/** Start apki: odtwórz konfigurację z trwałego magazynu do localStorage
 *  albo zmigruj istniejącą konfigurację WebView do trwałego magazynu. */
export async function hydrateDurableConfig(): Promise<{ restored: number; migrated: number }> {
  let restored = 0;
  let migrated = 0;
  for (const key of DURABLE_KEYS) {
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
  lsSet(key, value);
  void Preferences.set({ key, value }).catch(() => {});
}

export function durableRemove(key: string): void {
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
    try {
      value = (await Preferences.get({ key })).value;
    } catch { /* web */ }
    value = value ?? lsGet(key);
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
