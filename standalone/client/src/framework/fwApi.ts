// Dynamiczne wywołania akcji Framework (fw*) przez istniejący mechanizm
// api (proxy @hatch/space-sdk / embedded runtime). Akcje dodaje równolegle
// backend — dopóki ich nie ma w runtime, wywołanie kończy się błędem
// "Nieznana akcja" i UI pokazuje BLOCKED z przyczyną, nigdy crash ani
// fikcyjne dane. Gdy backend wejdzie do Actions, te same wywołania zaczną
// zwracać prawdziwe dane bez zmian w UI.
import { api } from "../api";

export type FwResult =
  | { ok: true; action: string; data: unknown }
  | { ok: false; action: string; reason: string };

type FwFn = (args?: Record<string, unknown>) => Promise<unknown>;

export async function fwCall(action: string, args?: Record<string, unknown>): Promise<FwResult> {
  try {
    const fn = (api as unknown as Record<string, FwFn | undefined>)[action];
    if (typeof fn !== "function") {
      return { ok: false, action, reason: `Akcja ${action} nie istnieje w runtime tej wersji aplikacji (backend Framework niedowieziony).` };
    }
    const data = await fn(args ?? {});
    return { ok: true, action, data };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, action, reason: msg || `Akcja ${action} zwróciła błąd bez komunikatu.` };
  }
}

/** Pierwsza tablica znaleziona w odpowiedzi (top-level albo pod znanym kluczem). */
export function pickList(data: unknown, keys: string[]): Record<string, unknown>[] {
  if (Array.isArray(data)) return data.filter(isObj);
  if (!isObj(data)) return [];
  for (const k of keys) {
    const v = data[k];
    if (Array.isArray(v)) return v.filter(isObj);
  }
  for (const v of Object.values(data)) {
    if (Array.isArray(v) && v.length && v.every(isObj)) return v as Record<string, unknown>[];
  }
  return [];
}

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}

export function pickStr(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const s = str(obj[k]);
    if (s) return s;
    if (typeof obj[k] === "number") return String(obj[k]);
  }
  return undefined;
}

/** ID z odpowiedzi akcji: id/teamId/missionId/runId, też zagnieżdżone. */
export function pickId(data: unknown, keys: string[]): string | undefined {
  if (!isObj(data)) return undefined;
  const direct = pickStr(data, keys);
  if (direct) return direct;
  for (const v of Object.values(data)) {
    if (isObj(v)) {
      const nested = pickStr(v, keys);
      if (nested) return nested;
    }
  }
  return undefined;
}

export function prettyJson(data: unknown): string {
  try {
    const s = JSON.stringify(data, null, 2);
    return s.length > 6000 ? `${s.slice(0, 6000)}\n… (ucięte)` : s;
  } catch {
    return String(data);
  }
}
