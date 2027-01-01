// OSA Proof — czysta logika trwałości i odzyskiwania bazy embedded
// (bez DOM/IDB, testowalna w bun). BRAMKA WYDANIA (01.01.2027, Osa):
// błąd odzyskiwania NIGDY nie nadpisuje istniejących danych.
//
// Zasady:
// 1. Kopii nie ufamy na słowo: długość + SHA-256 z meta muszą się
//    zgadzać, inaczej kopia jest SKLASYFIKOWANA jako uszkodzona —
//    nie znika z listy (v50 odrzucała ją z kandydatów i przy obu
//    kopiach uszkodzonych startowała świeżą bazą, nadpisując dane).
// 2. Świeża baza TYLKO przy udowodnionym braku danych: zero kopii,
//    zero meta, zero błędów odczytu. Meta bez bajtów, bajty bez meta,
//    błąd odczytu magazynu = ślad danych = STOP, nie fresh.
// 3. Generacje A/B per magazyn (IDB, Preferences): zapis idzie do
//    slotu starszego/uszkodzonego/pustego, najnowsza zdrowa generacja
//    zostaje nietknięta do czasu zweryfikowanego zapisu nowej.
// 4. Uszkodzona kopia przed nadpisaniem trafia do kwarantanny
//    (bajty+meta+hash+timestamp) — ślad zawsze zostaje.

export interface PersistMeta {
  savedAt: string;
  bytes: number;
  sha256?: string;
  /** Numer generacji zapisu (rosnący). Brak = kopia sprzed bramki. */
  gen?: number;
}

export interface PersistCopy {
  /** Id slotu, np. "idb:a", "idb:b", "idb:legacy", "preferences:a". */
  source: string;
  bytes: Uint8Array;
  metaRaw: string | null | undefined;
}

export function parsePersistMeta(raw: string | null | undefined): PersistMeta | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as Partial<PersistMeta>;
    if (typeof m.savedAt !== "string" || typeof m.bytes !== "number") return null;
    return {
      savedAt: m.savedAt,
      bytes: m.bytes,
      sha256: typeof m.sha256 === "string" ? m.sha256 : undefined,
      gen: typeof m.gen === "number" ? m.gen : undefined,
    };
  } catch {
    return null;
  }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function makePersistMeta(bytes: Uint8Array, gen?: number): Promise<string> {
  const meta: PersistMeta = {
    savedAt: new Date().toISOString(),
    bytes: bytes.length,
    sha256: await sha256Hex(bytes),
    ...(gen !== undefined ? { gen } : {}),
  };
  return JSON.stringify(meta);
}

export interface ClassifiedCopy {
  copy: PersistCopy;
  intact: boolean;
  /** Powód odrzucenia, gdy intact=false. */
  reason: string;
  meta: PersistMeta | null;
  /** Kolejność generacji: gen z meta, inaczej czas zapisu. */
  rank: number;
}

function rankOf(meta: PersistMeta | null): number {
  if (!meta) return 0;
  if (typeof meta.gen === "number") return meta.gen;
  return 0;
}

/** Klasyfikacja kopii: kompletna (długość+hash zgodne) albo
 *  uszkodzona z powodem. Brak meta przy niepustych bajtach = kopia
 *  sprzed v31, warunkowo kompletna (integrity_check robi runtime),
 *  ale oznaczona w reason jako legacy. */
export async function classifyCopy(copy: PersistCopy): Promise<ClassifiedCopy> {
  const meta = parsePersistMeta(copy.metaRaw);
  const base = { copy, meta, rank: rankOf(meta) };
  if (!copy.bytes?.length) return { ...base, intact: false, reason: "puste bajty" };
  if (copy.metaRaw && !meta) return { ...base, intact: false, reason: "meta uszkodzona (nieparsowalna)" };
  if (!meta) return { ...base, intact: true, reason: "legacy bez meta" };
  if (meta.bytes !== copy.bytes.length) {
    return { ...base, intact: false, reason: `długość ${copy.bytes.length} != meta ${meta.bytes} (ucięty zapis?)` };
  }
  if (meta.sha256 && (await sha256Hex(copy.bytes)) !== meta.sha256) {
    return { ...base, intact: false, reason: "SHA-256 niezgodny z meta (korupcja)" };
  }
  return { ...base, intact: true, reason: "" };
}

export async function isCopyIntact(copy: PersistCopy): Promise<boolean> {
  return (await classifyCopy(copy)).intact;
}

/** Kompletne kopie od najnowszej generacji. Zachowane dla zgodności;
 *  decyzja startowa idzie przez decideRecovery (nie gubi uszkodzonych). */
export async function orderPersistCandidates(
  copies: PersistCopy[],
): Promise<PersistCopy[]> {
  const classified = await Promise.all(copies.map(classifyCopy));
  return classified
    .filter((c) => c.intact)
    .sort((a, b) => b.rank - a.rank || savedAtOf(b) - savedAtOf(a))
    .map((c) => c.copy);
}

function savedAtOf(c: ClassifiedCopy): number {
  return c.meta ? Date.parse(c.meta.savedAt) || 0 : 0;
}

export interface RecoveryEvidence {
  /** Meta istnieje, choć bajtów brak (ślad danych). */
  metaPresent: boolean;
  /** Błędy odczytu magazynów (IDB/Preferences) — brak dowodu pustki. */
  readErrors: string[];
}

export type RecoveryDecision =
  | { action: "use"; chosen: ClassifiedCopy; corrupt: ClassifiedCopy[]; nextGen: number }
  | { action: "fresh"; nextGen: number }
  | { action: "stop"; reason: string; corrupt: ClassifiedCopy[] };

/** Decyzja startowa bramki. Fresh wyłącznie przy udowodnionym braku
 *  danych; każda wątpliwość przy istniejących śladach = STOP. */
export async function decideRecovery(
  copies: PersistCopy[],
  evidence: RecoveryEvidence,
): Promise<RecoveryDecision> {
  const classified = await Promise.all(copies.map(classifyCopy));
  const intact = classified
    .filter((c) => c.intact)
    .sort((a, b) => b.rank - a.rank || savedAtOf(b) - savedAtOf(a));
  const corrupt = classified.filter((c) => !c.intact);
  const maxGen = Math.max(0, ...classified.map((c) => c.rank));
  if (intact.length > 0) {
    return { action: "use", chosen: intact[0], corrupt, nextGen: maxGen + 1 };
  }
  if (copies.length === 0 && !evidence.metaPresent && evidence.readErrors.length === 0) {
    return { action: "fresh", nextGen: 1 };
  }
  const reasons = [
    ...corrupt.map((c) => `${c.copy.source}: ${c.reason}`),
    ...(evidence.metaPresent && copies.length === 0 ? ["meta istnieje, bajtów brak"] : []),
    ...evidence.readErrors,
  ];
  return {
    action: "stop",
    reason:
      "STOP bramki bazy: istniejące dane są uszkodzone albo nieczytelne " +
      `(${reasons.join("; ")}). Nic nie nadpisano — bajty zostają na miejscu ` +
      "do eksportu ratunkowego. Świeży start tylko po jawnej decyzji za bramką.",
    corrupt,
  };
}

/** Slot docelowy zapisu w magazynie: pusty/uszkodzony/najstarszy —
 *  najnowsza zdrowa generacja nigdy nie jest celem zapisu. */
export function pickWriteSlot(
  slots: { slot: string; classified: ClassifiedCopy | null }[],
): string {
  const empty = slots.find((s) => !s.classified);
  if (empty) return empty.slot;
  const corrupt = slots.find((s) => s.classified && !s.classified.intact);
  if (corrupt) return corrupt.slot;
  const sorted = [...slots].sort(
    (a, b) => (a.classified?.rank ?? 0) - (b.classified?.rank ?? 0),
  );
  return sorted[0].slot;
}

/** Błąd migracji oznaczający „obiekt już istnieje” — baza sprzed
 *  śledzenia __osa_migrations albo częściowy import. Takie zdanie
 *  pomijamy; każdy inny błąd migracji nadal wywala start (STOP,
 *  dane na dysku nietknięte — zapis dopiero po sukcesie migracji). */
export function isAlreadyExistsError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /already exists|duplicate column/i.test(msg);
}
