// PR #82 N8 (19.12.2026): kontrakt NeurOSA HISTORY + lokalny Memory
// dashboard zmergowany do maina HazEOskA/osa-proof. Zweryfikowano na
// żywo w GitHub API 19.12.2026 (merged, merge commit, diff) oraz na
// screenshocie Osy (17 checks). Uczciwa granica: kontrakt jest w repo,
// ale produkcyjne MCP w tej przestrzeni nadal wymaga URL-a/tokenu
// i testu, a integracja native-host (Windows/Hermes) nie ma dowodu —
// sam udany wrapper call jej nie ustanawia (tekst Problem z PR-a).
// Kwalifikacja dopisana na słowo Osy 19.12.2026: WORKING dotyczy
// kontraktu i CI, a native Windows acceptance pozostaje UNKNOWN.
const N8_QUALIFICATION = "N8 kontrakt+CI WORKING, native Windows UNKNOWN";

export const N8 = {
  qualification: N8_QUALIFICATION,
  pr: 82,
  title: "N8: verify NeurOSA HISTORY contract and local Memory dashboard",
  url: "https://github.com/HazEOskA/osa-proof/pull/82",
  branch: "feat/n8-neurosa-contract",
  commitShort: "03b9a7c",
  commitFull: "03b9a7cbb4b219c7a1244ea32c6b36e0f3e9d5ec",
  mergedAt: "2026-12-19 15:16 UTC",
  diff: "+1731 −164",
  commits: 7,
  checks: 17,
  summary:
    "recall przypięty do jawnego projektu i trybu, walidacja provenance/read policy, legacy receipt hashe zachowane; osobny loopback-only profil osa-memory z prywatnym mostem sesji dashboardu; Memory dashboard: prawdziwy zapis/odczyt notatki, HISTORY nowej sesji i zweryfikowane receipti SHA-256; trasy modeli w tym profilu wyłączone (OPENROUTER_MEMORY_UNSUPPORTED jawnie).",
  validation:
    "walidacja z PR-a: regresja 455 passed / 5 skip / 0 failed, P0 6/6, integracje NeurOSA 10 grup (main) i 11 grup (kandydat N8, Chromium + HTTP/SQLite + restart + tamper/offline), dashboard build/typecheck PASS, 0 wywołań modeli.",
  gate: `${N8_QUALIFICATION}. Kontrakt zmergowany w repo ≠ live integracja: produkcyjne MCP w tej przestrzeni nadal wymaga URL-a/tokenu i testu initialize + tools/list, a native-host acceptance (Windows/Hermes, instalacja, deployment) pozostaje bez dowodu — udany wrapper call sam jej nie ustanawia.`,
} as const;

export const N8_SHORT = `${N8.qualification}. PR #${N8.pr} N8 zmergowany (${N8.commitShort}): kontrakt NeurOSA HISTORY + lokalny Memory dashboard w repo; produkcyjne MCP nadal wymaga URL-a/tokenu i testu, native-host bez dowodu.`;
