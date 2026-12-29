/* ==========================================================================
   OSA Studio — Seed Data & Authentic Workspace Snapshot
   Mirrors real HazEOskA/osa-proof structure, contracts, and evidence.
   ========================================================================== */

window.OSA_SEED = {
  models: [
    { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", provider: "Anthropic", latency: "fast" },
    { id: "claude-opus-4", label: "Claude Opus 4", provider: "Anthropic", latency: "deep" },
    { id: "gpt-5-codex", label: "GPT-5 Codex", provider: "OpenAI", latency: "coding" },
    { id: "gemini-2-5-pro", label: "Gemini 2.5 Pro", provider: "Google", latency: "long-ctx" },
    { id: "osa-fixture", label: "Local Fixture", provider: "OSA Proof", latency: "offline" },
  ],

  slashCommands: [
    { cmd: "/codebase", desc: "Przeskanuj strukturę repozytorium i zależności" },
    { cmd: "/diff", desc: "Wygeneruj proponowaną łatkę i otwórz w panelu Diff" },
    { cmd: "/memory", desc: "Wyszukaj i wstrzyknij wpisy z pamięci NeurOSA" },
    { cmd: "/run", desc: "Otwórz terminal CLI i uruchom kontrolę projektu" },
    { cmd: "/plan", desc: "Przełącz agenta w tryb planowania krok po kroku" },
    { cmd: "/clear", desc: "Rozpocznij świeży wątek czatu" },
  ],

  starters: [
    {
      title: "Audyt architektury OSA Proof",
      desc: "Przeanalizuj przepływ od Team Graph do ProofReceipt V2 i Solana Devnet.",
      prompt: "Przeanalizuj architekturę @README.md oraz @apps/web/assets/osa-api-client.js i wskaż 3 najważniejsze granice bezpieczeństwa.",
    },
    {
      title: "Zaproponuj patch z diffem",
      desc: "Przygotuj timeout i bezpieczne ponawianie w kliencie API.",
      prompt: "/diff Dodaj obsługę timeoutu AbortController do klasy OsaApiClient w @apps/web/assets/osa-api-client.js",
    },
    {
      title: "Sprawdź pamięć i zakresy",
      desc: "Zweryfikuj aktywne wspomnienia NeurOSA i ich wpływ na kontekst.",
      prompt: "/memory Podsumuj przypięte wspomnienia dotyczące buildów Vercel, NeurOSA i trybu fixture.",
    },
    {
      title: "Uruchom diagnostykę CLI",
      desc: "Wykonaj kontrolę builda, testów i weryfikację podpisanych receiptów.",
      prompt: "/run Sprawdź status repozytorium i zweryfikuj integralność ostatnich Proof Receipts.",
    },
  ],

  files: [
    {
      path: "apps/web/assets/osa-api-client.js",
      lang: "JavaScript",
      git: "M",
      content: `(function (global) {
  "use strict";

  class OsaApiClient {
    constructor(options = {}) {
      this.baseUrl = (options.baseUrl ?? "").replace(/\\/$/, "");
      this.tokenKey = options.tokenKey || "osa.dev.session.token";
      try {
        this.sessionToken = global.sessionStorage.getItem(this.tokenKey) || "";
      } catch {
        this.sessionToken = "";
      }
    }

    setSessionToken(token) {
      this.sessionToken = token || "";
      try {
        if (this.sessionToken) global.sessionStorage.setItem(this.tokenKey, this.sessionToken);
        else global.sessionStorage.removeItem(this.tokenKey);
      } catch {}
    }

    async request(path, options = {}) {
      const response = await fetch(\`\${this.baseUrl}\${path}\`, {
        ...options,
        headers: {
          "content-type": "application/json",
          ...(this.sessionToken ? { authorization: \`Bearer \${this.sessionToken}\` } : {}),
          ...(options.headers || {})
        }
      });
      const text = await response.text();
      let body = null;
      if (text) {
        try { body = JSON.parse(text); } catch { body = text; }
      }
      if (!response.ok) {
        const error = new Error(\`OSA API \${response.status}: \${path}\`);
        error.status = response.status;
        error.body = body;
        throw error;
      }
      return body;
    }

    listLayers() { return this.request("/layers"); }
    enterLayer(layerId) {
      return this.request(\`/layers/\${encodeURIComponent(layerId)}/enter\`, { method: "POST" });
    }
    createMission(mission) {
      return this.request("/missions", { method: "POST", body: JSON.stringify(mission) });
    }
    runMission(missionId) {
      return this.request(\`/missions/\${encodeURIComponent(missionId)}/run\`, { method: "POST" });
    }
    getRunProof(runId) {
      return this.request(\`/runs/\${encodeURIComponent(runId)}/proof\`);
    }
  }

  global.OsaApiClient = OsaApiClient;
})(window);`,
    },
    {
      path: "scripts/build-dashboard.cjs",
      lang: "JavaScript",
      git: "",
      content: `"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const work = path.join(root, ".osa-dashboard-src");
const output = path.join(root, "dashboard-dist");

// Editable Build screens take precedence over the legacy source archive.
const editableSource = path.join(root, "dashboard-src");
if (fs.existsSync(path.join(editableSource, "package.json"))) {
  fs.cpSync(editableSource, work, {
    recursive: true,
    filter: (source) => !["node_modules", "dist"].includes(path.basename(source)),
  });
}

// Publish the static documentation at /docs next to the dashboard.
const docs = path.join(root, "apps", "web", "docs");
if (!fs.existsSync(path.join(docs, "index.html"))) {
  throw new Error("apps/web/docs/index.html missing");
}
fs.cpSync(docs, path.join(output, "docs"), { recursive: true });
console.log("OSA dashboard built:", output);`,
    },
    {
      path: "dashboard-src/src/views/Memory.tsx",
      lang: "TypeScript",
      git: "",
      content: `import { useEffect, useState } from "react";
import { requestJson } from "../data/data";

export interface MemoryStatus {
  state: "UNCONFIGURED" | "ACCESS_REQUIRED" | "AVAILABLE" | "UNAVAILABLE";
  message: string;
  checked_at?: string;
  brain_id?: string;
  diagnostic_code?: string;
  persistence_verified: boolean;
}

const LABEL: Record<MemoryStatus["state"], string> = {
  UNCONFIGURED: "Pamięć niepołączona",
  ACCESS_REQUIRED: "Pamięć wymaga dostępu",
  AVAILABLE: "Pamięć odpowiada",
  UNAVAILABLE: "Pamięć niedostępna",
};

export function useMemoryStatus() {
  const [status, setStatus] = useState<MemoryStatus | null>(null);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      setStatus(await requestJson<MemoryStatus>("/memory/status"));
      setError("");
    } catch {
      setStatus(null);
      setError("Nie udało się sprawdzić stanu pamięci.");
    }
  }

  useEffect(() => { void refresh(); }, []);
  return { status, error, refresh };
}`,
    },
    {
      path: "apps/studio/index.html",
      lang: "HTML",
      git: "A",
      content: `<!DOCTYPE html>
<html lang="pl" data-theme="obsidian">
  <head>
    <meta charset="UTF-8" />
    <title>OSA Studio — Agentic Workspace, IDE, CLI & Memory</title>
  </head>
  <body>
    <!-- Three-pane agentic shell: Threads/Codebase · Chat · IDE/Diff + CLI -->
    <div id="app" class="app-shell"></div>
  </body>
</html>`,
    },
    {
      path: "packages/proof-core/README.md",
      lang: "Markdown",
      git: "",
      content: `# @osa/proof-core

Deterministic verification kernel for ProofReceipt V2.

- Canonical JSON serialization (RFC 8785 subset)
- SHA-256 content addressing across input, events, and evidence
- Merkle ProofBatch inclusion proof recomputation
- No side effects, safe to execute inside browser verifiers`,
    },
    {
      path: "vercel.json",
      lang: "JSON",
      git: "",
      content: `{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "buildCommand": "node scripts/build-dashboard.cjs",
  "outputDirectory": "dashboard-dist",
  "cleanUrls": true,
  "trailingSlash": false,
  "env": {
    "OSA_EXECUTION_MODE": "fixture",
    "OSA_WEB3_SOLANA_RPC_URL": "https://api.devnet.solana.com"
  },
  "rewrites": [
    { "source": "/api/:path*", "destination": "/api/osa?__osa_path=:path*" },
    { "source": "/layers/:path*", "destination": "/api/osa?__osa_path=layers/:path*" },
    { "source": "/missions/:path*", "destination": "/api/osa?__osa_path=missions/:path*" },
    { "source": "/runs/:path*", "destination": "/api/osa?__osa_path=runs/:path*" }
  ]
}`,
    },
    {
      path: "package.json",
      lang: "JSON",
      git: "",
      content: `{
  "name": "osa-proof",
  "version": "0.1.0",
  "private": true,
  "license": "Apache-2.0",
  "bin": { "osa": "bin/osa.cjs" },
  "engines": { "node": ">=20" },
  "scripts": {
    "build": "npm run docs:check && tsc -p tsconfig.json",
    "test": "npm run build && node --test dist/tests/*.test.js",
    "start": "node dist/apps/api/src/server.js",
    "docs:check": "node scripts/sync-api-reference.cjs --check"
  },
  "dependencies": {
    "@solana/kit": "8.7.0"
  }
}`,
    },
    {
      path: "README.md",
      lang: "Markdown",
      git: "",
      content: `# OSA PROOF — CLAIM ≠ PROOF

A proof-first framework that connects agent orchestration,
execution evidence, deterministic verification, cryptographically
signed action receipts, and Solana Devnet commitments.

## Layers
- Team Graph / Mission Kernel: topology, lifecycle, scope
- Runtime / Durable worker: persistent task execution
- Evidence / APR verifier: deterministic ProofReceipt V2
- Agent Trust Fabric: Ed25519 ActionReceipts & attestation
- Merkle ProofBatch / Registry: finalized Solana Devnet state`,
    },
  ],

  pendingDiff: {
    id: "diff_timeout_01",
    file: "apps/web/assets/osa-api-client.js",
    title: "AbortController timeout w OsaApiClient.request()",
    add: 12,
    del: 2,
    status: "pending",
    lines: [
      { type: "hunk", ln: "", text: "@@ -22,12 +22,22 @@ class OsaApiClient" },
      { type: "ctx", ln: 22, text: "    async request(path, options = {}) {" },
      { type: "del", ln: 23, text: "      const response = await fetch(`${this.baseUrl}${path}`, {" },
      { type: "del", ln: 24, text: "        ...options," },
      { type: "add", ln: 23, text: "      const timeoutMs = options.timeoutMs ?? 15000;" },
      { type: "add", ln: 24, text: "      const controller = new AbortController();" },
      { type: "add", ln: 25, text: "      const timer = setTimeout(() => controller.abort(), timeoutMs);" },
      { type: "add", ln: 26, text: "      let response;" },
      { type: "add", ln: 27, text: "      try {" },
      { type: "add", ln: 28, text: "        response = await fetch(`${this.baseUrl}${path}`, {" },
      { type: "add", ln: 29, text: "          ...options," },
      { type: "add", ln: 30, text: "          signal: options.signal ?? controller.signal," },
      { type: "ctx", ln: 31, text: "          headers: {" },
      { type: "ctx", ln: 32, text: '            "content-type": "application/json",' },
      { type: "ctx", ln: 33, text: "            ...(options.headers || {})" },
      { type: "ctx", ln: 34, text: "          }" },
      { type: "add", ln: 35, text: "        });" },
      { type: "add", ln: 36, text: "      } finally {" },
      { type: "add", ln: 37, text: "        clearTimeout(timer);" },
      { type: "add", ln: 38, text: "      }" },
    ],
    patchTarget: `    async request(path, options = {}) {
      const response = await fetch(\`\${this.baseUrl}\${path}\`, {
        ...options,
        headers: {
          "content-type": "application/json",
          ...(this.sessionToken ? { authorization: \`Bearer \${this.sessionToken}\` } : {}),
          ...(options.headers || {})
        }
      });`,
    patchReplacement: `    async request(path, options = {}) {
      const timeoutMs = options.timeoutMs ?? 15000;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      try {
        response = await fetch(\`\${this.baseUrl}\${path}\`, {
          ...options,
          signal: options.signal ?? controller.signal,
          headers: {
            "content-type": "application/json",
            ...(this.sessionToken ? { authorization: \`Bearer \${this.sessionToken}\` } : {}),
            ...(options.headers || {})
          }
        });
      } finally {
        clearTimeout(timer);
      }`,
  },

  memories: [
    {
      id: "mem_01",
      scope: "verified",
      kind: "code_fact",
      pinned: true,
      createdAt: "2026-12-28T07:10:00Z",
      text: "Vercel buduje frontend z katalogu `dashboard-src/` przez `scripts/build-dashboard.cjs` i publikuje wynik do `dashboard-dist/`.",
    },
    {
      id: "mem_02",
      scope: "verified",
      kind: "receipt",
      pinned: true,
      createdAt: "2026-12-27T19:42:00Z",
      text: "Dwa podpisane wykonania agenta (`exec_467870c6` i `exec_1b59d635`) przeszły weryfikację Merkle ProofBatch na Solana Devnet (sloty 526953298 i 526956144).",
    },
    {
      id: "mem_03",
      scope: "workspace",
      kind: "user_statement",
      pinned: true,
      createdAt: "2026-12-28T06:05:00Z",
      text: "Nowy frontend ma być powściągliwy i premium (Claude / Cursor / Antigravity): zero fioletowych neonów, zero ozdobnych pilli nad nagłówkami, czytelna hierarchia typograficzna.",
    },
    {
      id: "mem_04",
      scope: "workspace",
      kind: "agent_note",
      pinned: false,
      createdAt: "2026-12-27T14:20:00Z",
      text: "Kontrakt `POST /layers/:id/enter` zwraca `ALLOWED` dla warstw publicznych i `GATED` dla regulowanych; żadna flaga w przeglądarce nie odblokowuje uprawnień.",
    },
    {
      id: "mem_05",
      scope: "global",
      kind: "code_fact",
      pinned: false,
      createdAt: "2026-12-26T11:15:00Z",
      text: "Domyślny tryb podglądu Vercel działa w `OSA_EXECUTION_MODE=fixture` — deterministyczny, bez zewnętrznych kluczy LLM.",
    },
  ],

  proofs: [
    {
      runId: "exec_467870c6",
      slot: "526953298",
      status: "FINALIZED",
      model: "qwen2.5:3b",
      hash: "9f8c2a1b7d4e6032a19d558f0bc47712e9a3d0186b4c2f7e8123aa9b04d1f62e",
      payload: "osa-proof:v2|exec_467870c6|slot:526953298|merkle:verified",
    },
    {
      runId: "exec_1b59d635",
      slot: "526956144",
      status: "FINALIZED",
      model: "qwen2.5:3b",
      hash: "4a7e09c3b2f1d84506ac71e2f9b34d08c5617ea9b0d4f23c8a6e17f5920bc31d",
      payload: "osa-proof:v2|exec_1b59d635|slot:526956144|merkle:verified",
    },
    {
      runId: "exec_local_fixture",
      slot: "local",
      status: "FIXTURE_OK",
      model: "osa-fixture",
      hash: "d14c78a0e2b9f53147c80a2e6d91b4f35a27ce80b1d64f9203a7e5c1b84d20f9",
      payload: "osa-proof:v2|exec_local_fixture|mode:fixture|verified",
    },
  ],

  threads: [
    {
      id: "thr_welcome",
      title: "Timeout w kliencie API i architektura",
      group: "Dzisiaj",
      model: "claude-sonnet-4-5",
      mode: "agent",
      updatedAt: "2026-12-28T08:15:00Z",
      messages: [
        {
          id: "m_1",
          role: "user",
          text: "Przejrzyj klienta HTTP i przygotuj bezpieczny timeout na żądaniach bez łamania kontraktu sesji.",
          files: ["apps/web/assets/osa-api-client.js"],
          memories: 3,
        },
        {
          id: "m_2",
          role: "assistant",
          model: "Claude Sonnet 4.5",
          trace: [
            { action: "Read apps/web/assets/osa-api-client.js", ms: "14 ms" },
            { action: "Memory recall (3 pinned entries)", ms: "6 ms" },
            { action: "Checked layer entry contract in vercel.json", ms: "19 ms" },
            { action: "Prepared patch diff_timeout_01 (+12 -2)", ms: "38 ms" },
          ],
          text: "Sprawdziłem `OsaApiClient.request()` w `apps/web/assets/osa-api-client.js`. Obecne wywołanie `fetch()` nie przekazuje `AbortSignal`, więc zawieszone połączenie z bridge może blokować UI bez limitu czasu.\n\nPrzygotowałem minimalną łatkę:\n- domyślny limit `timeoutMs = 15000` z możliwością nadpisania per żądanie,\n- zachowanie istniejącego `options.signal`, jeśli przekazał go wywołujący,\n- sprzątanie timera w bloku `finally`, żeby nie zostawiać wiszących uchwytów.\n\nNie dotykam nagłówka `authorization` ani ścieżki `POST /layers/:id/enter`, więc kontrakt autoryzacji pozostaje nienaruszony.",
          code: {
            lang: "javascript",
            file: "apps/web/assets/osa-api-client.js",
            content: `const timeoutMs = options.timeoutMs ?? 15000;
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), timeoutMs);
try {
  response = await fetch(\`\${this.baseUrl}\${path}\`, {
    ...options,
    signal: options.signal ?? controller.signal,
  });
} finally {
  clearTimeout(timer);
}`,
          },
          diffId: "diff_timeout_01",
        },
      ],
    },
    {
      id: "thr_mem",
      title: "Weryfikacja pamięci NeurOSA",
      group: "Wczoraj",
      model: "claude-opus-4",
      mode: "plan",
      updatedAt: "2026-12-27T18:10:00Z",
      messages: [
        {
          id: "m_3",
          role: "user",
          text: "Jak odróżnić w UI stan UNCONFIGURED od faktycznego połączenia z NeurOSA?",
          files: ["dashboard-src/src/views/Memory.tsx"],
          memories: 2,
        },
        {
          id: "m_4",
          role: "assistant",
          model: "Claude Opus 4",
          trace: [
            { action: "Read dashboard-src/src/views/Memory.tsx", ms: "11 ms" },
            { action: "Verified MemoryStatus union type", ms: "5 ms" },
          ],
          text: "W `Memory.tsx` status pochodzi wyłącznie z `GET /memory/status`. Najważniejsza zasada to **nie symulować gotowości**:\n- `UNCONFIGURED` oznacza brak podpiętej bazy/adaptera — pokazujemy jawny komunikat i lokalny tryb notatek,\n- `AVAILABLE` potwierdza kontakt z usługą, ale osobno prezentujemy pole `persistence_verified`.\n\nW nowym panelu **Memory Studio** zachowaliśmy tę samą semantykę wraz z symulatorem odpytywania i podglądem `sha256` kontekstu.",
        },
      ],
    },
  ],

  options: {
    apiBaseUrl: "",
    defaultModel: "claude-sonnet-4-5",
    temperature: 0.25,
    maxTokens: 4096,
    streamResponses: true,
    autonomy: "review", // ask | review | auto
    showReasoning: true,
    autoInjectMemory: true,
    autoRunSafeCli: true,
    theme: "obsidian",
    editorFontSize: 12.5,
    wordWrap: false,
    lineNumbers: true,
    tools: {
      codebase_read: true,
      codebase_write: true,
      cli_exec: true,
      git_ops: true,
      memory_recall: true,
      proof_verify: true,
      web_search: false,
    },
  },
};
