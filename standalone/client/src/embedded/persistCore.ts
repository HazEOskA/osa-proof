// OSA Proof v50 — czysta logika trwałości bazy embedded (bez DOM/IDB,
// testowalna w bun). Lustro bazy żyje w IndexedDB i Capacitor
// Preferences; meta niesie savedAt + długość + SHA-256 bajtów.
// Kopii nie ufamy na słowo: długość i hash muszą się zgadzać, inaczej
// kopia jest odrzucana i wygrywa starsza zdrowa (kill w środku zapisu
// nie może zostawić bytes/meta z różnych generacji jako „nowszej”).
// Meta sprzed v50 (bez sha256) akceptowana tylko przy zgodnej długości.

export interface PersistMeta {
  savedAt: string;
  bytes: number;
  sha256?: string;
}

export interface PersistCopy {
  source: "idb" | "preferences";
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

export async function makePersistMeta(bytes: Uint8Array): Promise<string> {
  const meta: PersistMeta = {
    savedAt: new Date().toISOString(),
    bytes: bytes.length,
    sha256: await sha256Hex(bytes),
  };
  return JSON.stringify(meta);
}

/** Czy kopia jest kompletna: niepusta, długość zgodna z meta (gdy meta
 *  istnieje), SHA-256 zgodny (gdy meta go niesie). Brak meta = kopia
 *  sprzed v31, akceptowana warunkowo (integrity_check robi runtime). */
export async function isCopyIntact(copy: PersistCopy): Promise<boolean> {
  if (!copy.bytes?.length) return false;
  const meta = parsePersistMeta(copy.metaRaw);
  if (!meta) return true;
  if (meta.bytes !== copy.bytes.length) return false;
  if (meta.sha256) return (await sha256Hex(copy.bytes)) === meta.sha256;
  return true;
}

/** Kandydaci do startu w kolejności prób: kompletne kopie, nowsza
 *  (savedAt) pierwsza. Uszkodzona nowsza NIE wygrywa ze zdrową starszą. */
export async function orderPersistCandidates(
  copies: PersistCopy[],
): Promise<PersistCopy[]> {
  const intact: { copy: PersistCopy; savedAt: number }[] = [];
  for (const copy of copies) {
    if (await isCopyIntact(copy)) {
      const meta = parsePersistMeta(copy.metaRaw);
      intact.push({ copy, savedAt: meta ? Date.parse(meta.savedAt) || 0 : 0 });
    }
  }
  return intact.sort((a, b) => b.savedAt - a.savedAt).map((x) => x.copy);
}

/** Błąd migracji oznaczający „obiekt już istnieje” — baza sprzed
 *  śledzenia __osa_migrations albo częściowy import. Takie zdanie
 *  pomijamy; każdy inny błąd migracji nadal wywala start. */
export function isAlreadyExistsError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /already exists|duplicate column/i.test(msg);
}
