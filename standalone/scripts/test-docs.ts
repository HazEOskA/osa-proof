// Test dokumentacji mobilnej OSA Proof (offline): bun scripts/test-docs.ts
// Dane mobilne od 26.12.2026 (osa.mobile_docs.v1, APK v37) — poprzednia
// kopia desktopowych Framework Docs usunięta, szablon Docs.tsx bez zmian.
import { DOCS_META, DOCS_SECTIONS, searchDocs } from "../client/src/docs/content";

let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) fail++;
};

check("sekcje > 0", DOCS_SECTIONS.length > 0, `${DOCS_SECTIONS.length} sekcji`);
check("każda sekcja ma treść", DOCS_SECTIONS.every((s) => s.body.trim().length > 40));
check("każda sekcja ma grupę i tytuł", DOCS_SECTIONS.every((s) => s.group && s.title));
const ids = DOCS_SECTIONS.map((s) => s.id);
check("kotwice unikalne", new Set(ids).size === ids.length, ids.join(","));
check("kotwice kebab-case", ids.every((id) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)));

for (const id of ["start", "quickstart-mobilny", "tryby-glowne", "proof-receipti",
  "bramka-czlowieka", "czat-agenta", "podpinki-connect-gate", "docker-sandbox-codespace",
  "parowanie-mcp-qr", "skill-engine", "widget-engine", "pomysly-aktualnosci",
  "guardian-zakon-karczma", "network-gate", "motywy-dock-motion", "powiadomienia-webhooki",
  "trwalosc-offline", "aktualizacje-backup", "bezpieczenstwo-sekrety", "hub-testowy",
  "neurosa", "reference-akcje", "faq"]) {
  check(`sekcja #${id} istnieje`, ids.includes(id));
}

// Wyszukiwarka na polskich hasłach mobilnych
for (const q of ["bramka", "receipt", "podpinki", "czerwone światło", "Gate 0", "286 akcji"]) {
  const hits = searchDocs(q);
  check(`search "${q}" znajduje`, hits.length > 0, hits.map((h) => `${h.section.id}×${h.count}`).join(", "));
}
// Desktopowa kopia ma zniknąć z treści
for (const q of ["Attribution Gate", "fwGetLayers", "fixture mode", "osa.docs_export.v1", "osa-proof-three.vercel.app"]) {
  check(`search "${q}" NIE znajduje (desktop usunięty)`, searchDocs(q).length === 0);
}
check("search pusty = brak wyników", searchDocs("  ").length === 0);

// Meta mobilne
check("DOCS_META.format mobilny", DOCS_META.format === "osa.mobile_docs.v1", DOCS_META.format);
check("DOCS_META.version v45", DOCS_META.version.includes("v45"), DOCS_META.version);
check("DOCS_META.source bez desktopowego vercela", !DOCS_META.source.includes("osa-proof-three"));
check("DOCS_META.repo", DOCS_META.repo === "HazEOskA/osa-proof");
check("DOCS_META.warning po polsku ze statusami",
  DOCS_META.warning.includes("GATED") && DOCS_META.warning.includes("BLOCKED") &&
  DOCS_META.warning.includes("UNKNOWN") && DOCS_META.warning.includes("nie marketingiem"));

const all = DOCS_SECTIONS.map((s) => s.body).join("\n");
for (const token of ["WORKING", "GATED", "BLOCKED", "UNKNOWN", "v37", "286 akcji",
  "50 WORKING", "czerwone światło", "Gate 0", "Komenda 0", "Ed25519", "Solana Devnet"]) {
  check(`treść zawiera ${token}`,
    all.includes(token) || DOCS_SECTIONS.some((s) => s.status === token));
}
check("zero fetchy w treści (brak http fetch API)", !all.includes("fetch("));
check("statusy sekcji tylko ze słownika",
  DOCS_SECTIONS.every((s) => !s.status ||
    ["WORKING", "GATED", "BLOCKED", "UNKNOWN", "REFERENCE"].includes(s.status)));

console.log(fail === 0 ? "\nALL PASS" : `\n${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
