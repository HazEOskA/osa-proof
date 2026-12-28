// OSA IDE + SDK (APK v43) — port modułu z przestrzeni osa-proof
// (176 akcji, E2E prod PASS 5/5: receipt testowy #49, werdykt #50)
// do standalone embedded. Zero duplikacji krypto: seal/verify/export/
// anchor wstrzyknięte z actions.ts (ten sam proof-core co
// createReceipt/verifyReceipt: canonical JSON, SHA-256, Ed25519,
// prev_hash, Merkle). CLAIM ≠ PROOF: fale S1/I1/CLI są WORKING
// wyłącznie po dowodzie w łańcuchu embedded tej bazy (werdykt E2E /
// zapis Context / komenda CLI pieczętująca receipt); przed dowodem
// UNKNOWN z powodem. Fale 1:1 z przestrzenią: S1 SDK core, S2 klient
// HTTP + Gate GATED, S3 publikacja npm GATED, I1 edytor Context,
// I2 terminal+git za bramką GATED, I3 panel agenta GATED, CLI.
// Mutacje: właściciel + Gate 0 (gateApproved=true) + receipt.
// Sekret w tekście = BLOCKED, nic nie zapisujemy.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";

export type ReceiptLike = {
  id: number; title: string; intent: string; payload: string;
  payloadHash: string; prevHash: string; receiptHash: string;
  signature: string; merkleRoot: string;
  anchorStatus: "none" | "queued" | "anchored";
  anchorTx: string | null; anchoredAt: Date | null;
  agentName: string | null; createdAt: Date;
};
export type SdkCheck = { name: string; ok: boolean; detail: string };
export type AnchorInfo = {
  status: "WORKING" | "UNKNOWN"; detail: string; source: string;
  checkedAt: string; walletAddress: string; queued: number;
  anchored: number; health: string | null; slot: number | null;
};
export type IdeSdkDeps = {
  seal: (ctx: Ctx, args: { title: string; intent: string; payloadValue: unknown; agentName?: string }) => Promise<ReceiptLike>;
  receipts: (ctx: Ctx) => Promise<ReceiptLike[]>;
  exportReceipt: (ctx: Ctx, row: ReceiptLike) => Promise<Record<string, unknown>>;
  verifyRow: (ctx: Ctx, id: number) => Promise<{ result: "pass" | "fail"; checks: SdkCheck[]; receipt: ReceiptLike } | null>;
  verifyExport: (parsed: Record<string, unknown>) => Promise<{ result: "pass" | "fail"; checks: SdkCheck[]; title: string | null }>;
  anchorStatus: (ctx: Ctx) => Promise<AnchorInfo>;
  keyInfo: (ctx: Ctx) => Promise<{ publicKeyPem: string; keyFingerprint: string }>;
};

const SECRET_RE =
  /(dckr_pat_[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]{8,}|gho_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]+|sk-[A-Za-z0-9_-]{16,}|BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+[A-Za-z0-9._\-+/=]{16,}|(?:api[_-]?key|secret|token|password)\s*[:=]\s*\S{8,})/i;
export function containsSecret(text: string): boolean {
  return SECRET_RE.test(text);
}
function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error("GATED: mutacje OSA IDE + SDK wymagają właściciela i Gate 0.");
}
function assertNoSecret(text: string, where: string): void {
  if (containsSecret(text))
    throw new Error(`BLOCKED: treść (${where}) wygląda na sekret — sekrety tylko w apce, nie w receipcie/kontekście. Nic nie zapisano.`);
}

const receiptOut = z.object({
  id: z.number(), title: z.string(), intent: z.string(), payload: z.string(),
  payloadHash: z.string(), prevHash: z.string(), receiptHash: z.string(),
  signature: z.string(), merkleRoot: z.string(),
  anchorStatus: z.enum(["none", "queued", "anchored"]),
  anchorTx: z.string().nullable(), anchoredAt: z.string().nullable(),
  agentName: z.string().nullable(), createdAt: z.string(),
});
const checkOut = z.object({ name: z.string(), ok: z.boolean(), detail: z.string() });
const waveOut = z.object({
  id: z.string(), label: z.string(),
  status: z.enum(["WORKING", "GATED", "BLOCKED", "UNKNOWN"]),
  reason: z.string(), source: z.string(), checkedAt: z.string(),
});
function toOut(r: ReceiptLike): z.infer<typeof receiptOut> {
  return {
    id: r.id, title: r.title, intent: r.intent, payload: r.payload,
    payloadHash: r.payloadHash, prevHash: r.prevHash, receiptHash: r.receiptHash,
    signature: r.signature, merkleRoot: r.merkleRoot, anchorStatus: r.anchorStatus,
    anchorTx: r.anchorTx, anchoredAt: r.anchoredAt ? r.anchoredAt.toISOString() : null,
    agentName: r.agentName, createdAt: r.createdAt.toISOString(),
  };
}

// Wektor znanej odpowiedzi: starszy receipt do weryfikacji offline,
// gdy łańcuch tej bazy nie ma jeszcze receiptu starszego od testowego
// (świeża instalacja). Tylko klucz PUBLICZNY + podpis; wygenerowany
// tym samym proof-core (canonical JSON/SHA-256/Ed25519), 28.12.2026.
export const SDK_VECTOR = {
  format: "osa-proof-receipt.v0",
  id: 0,
  title: "OSA SDK wektor znanej odpowiedzi",
  intent: "sdk.e2e.vector",
  payload: "{\"kind\":\"osa-sdk-vector\",\"note\":\"starszy receipt — wektor weryfikacji offline\",\"version\":1}",
  payloadHash: "d5505ebc0ea6518ba9b7bd89550fe81e9738a59038e17fba9c23e900e151613c",
  prevHash: "0".repeat(64),
  receiptHash: "6ab775dca000c06e72389bb7b762f859684934941b015b56e9d76facc4ba4eae",
  signature: "MGI8zPcOyHcPzd2THkOymS3ArCJ0GNj63ODDIYRtGwBhqobsTLelsLeQ0czzVboF4/TzNjD8ovUqK2xoGFz9Aw==",
  merkleRoot: "6ab775dca000c06e72389bb7b762f859684934941b015b56e9d76facc4ba4eae",
  anchorStatus: "none",
  anchorTx: null,
  agentName: null,
  createdAt: "2026-12-28T00:00:00.000Z",
  publicKeyPem: "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAmfKky9bAdZ5gtyl2/ENTOXh1O6DTcN2zmoKf1GxEsuQ=\n-----END PUBLIC KEY-----\n",
};

export const CLI_COMMANDS = [
  "osa help",
  "osa sdk e2e",
  "osa receipt verify <id>",
  "osa receipt seal <tekst>",
  "osa anchor status",
] as const;
const CLI_HELP = [
  "OSA CLI (embedded, ten sam proof-core co apka):",
  "  osa help                    — ta lista",
  "  osa sdk e2e                 — E2E SDK 5 kroków (Gate 0, werdykt receiptem)",
  "  osa receipt verify <id>     — weryfikacja receiptu z łańcucha",
  "  osa receipt seal <tekst>    — zapieczętuj tekst jako receipt (Gate 0)",
  "  osa anchor status           — Solana Devnet na żywo albo uczciwe UNKNOWN/OFFLINE",
].join("\n");

// --- pakiet osa-proof-sdk core v0.1.0 (zero zależności) ---
const SDK_INDEX_TS = `// osa-proof-sdk core v0.1.0 — zero zależności.
// Weryfikacja eksportu receiptu OSA Proof offline: canonical JSON,
// SHA-256 payloadu, hash receiptu, podpis Ed25519 kluczem publicznym
// z eksportu (format osa-proof-receipt.v0; v1 przyjmowany wstecznie).
// Wymaga WebCrypto (przeglądarka / Node 20+ / Bun / Deno).
// CLAIM ≠ PROOF: verify przelicza, nie ufa zapisanemu statusowi.

export type ReceiptExportV0 = {
  format: "osa-proof-receipt.v0";
  id: number; title: string; intent: string; payload: string;
  payloadHash: string; prevHash: string; receiptHash: string;
  signature: string; merkleRoot: string;
  anchorStatus: "none" | "queued" | "anchored";
  anchorTx: string | null; agentName: string | null;
  createdAt: string; publicKeyPem: string;
  [key: string]: unknown;
};
/** Eksport receiptu (v0; starszy osa-proof-receipt-export.v1 też verify). */
export type ReceiptExport = ReceiptExportV0;
export type SdkCheck = { name: string; ok: boolean; detail: string };

const enc = new TextEncoder();
function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64decode(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\\s/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Canonical JSON: klucze sortowane rekurencyjnie, zero białych znaków. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + canonicalJson(v)).join(",") + "}";
}

export async function sha256Hex(input: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(input)));
}

export async function receiptHashOf(r: {
  title: string; intent: string; payloadHash: string; prevHash: string; createdAt: string;
}): Promise<string> {
  return sha256Hex(canonicalJson({
    createdAt: r.createdAt, intent: r.intent, payloadHash: r.payloadHash,
    prevHash: r.prevHash, title: r.title,
  }));
}

async function verifySignature(publicKeyPem: string, hash: string, signatureB64: string): Promise<boolean> {
  try {
    const der = b64decode(publicKeyPem
      .replace(/-----BEGIN [^-]+-----/, "").replace(/-----END [^-]+-----/, ""));
    const key = await crypto.subtle.importKey("spki", der, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, b64decode(signatureB64), enc.encode(hash));
  } catch { return false; }
}

/** Weryfikuje eksport receiptu BEZ bazy. Podmieniona treść = FAIL. */
export async function verifyReceiptExport(exp: ReceiptExport): Promise<{
  result: "pass" | "fail"; checks: SdkCheck[];
}> {
  const checks: SdkCheck[] = [
    {
      name: "Format eksportu",
      ok: exp.format === "osa-proof-receipt.v0"
        || exp.format === "osa-proof-receipt-export.v1",
      detail: String(exp.format ?? "brak formatu w eksporcie"),
    },
    {
      name: "Hash payloadu (SHA-256 canonical JSON)",
      ok: !!exp.payload && (await sha256Hex(exp.payload)) === exp.payloadHash,
      detail: exp.payloadHash ? exp.payloadHash.slice(0, 16) + "…" : "brak w eksporcie",
    },
    {
      name: "Hash receiptu",
      ok: (await receiptHashOf(exp)) === exp.receiptHash,
      detail: exp.receiptHash ? exp.receiptHash.slice(0, 16) + "…" : "brak w eksporcie",
    },
    {
      name: "Podpis Ed25519",
      ok: !!exp.publicKeyPem && await verifySignature(exp.publicKeyPem, exp.receiptHash, exp.signature),
      detail: exp.publicKeyPem ? "klucz publiczny z eksportu" : "brak klucza publicznego",
    },
  ];
  return { result: checks.every((c) => c.ok) ? "pass" : "fail", checks };
}
`;
const SDK_README = `# osa-proof-sdk core v0.1.0

Zero zależności. Weryfikacja eksportu receiptu OSA Proof offline
(canonical JSON + SHA-256 + Ed25519 przez WebCrypto).

## Quickstart

1. W apce OSA Proof: moduł **OSA IDE + SDK → SDK → Pobierz pakiet**
   (albo skopiuj pliki). Rozpakuj do swojego projektu, np. \`vendor/osa-proof-sdk/\`.
2. Wyeksportuj receipt (SDK → eksport / \`osa receipt verify <id>\`),
   zapisz JSON jako \`receipt.json\`.
3. Zweryfikuj bez bazy i bez sieci:

\`\`\`ts
import { verifyReceiptExport } from "./vendor/osa-proof-sdk/src/index.ts";
import receipt from "./receipt.json" with { type: "json" };

const { result, checks } = await verifyReceiptExport(receipt);
console.log(result); // "pass" | "fail"
for (const c of checks) console.log(c.ok ? "✓" : "✗", c.name, c.detail);
\`\`\`

Eksport receiptu ma format \`osa-proof-receipt.v0\` (pola:
id/title/intent/payload/payloadHash/prevHash/receiptHash/signature/
merkleRoot/anchorStatus/anchorTx/agentName/createdAt/publicKeyPem);
starszy \`osa-proof-receipt-export.v1\` też przechodzi verify.
Działa w przeglądarce, Node 20+, Bun i Deno (WebCrypto Ed25519).
Podmieniona treść eksportu daje \`fail\` — SDK przelicza hashe i
podpis, nie ufa zapisanemu statusowi. CLAIM ≠ PROOF.

Status fal: S1 (SDK core seal/verify/verify eksportu offline)
WORKING po E2E w apce; S2 (klient HTTP + Gate) GATED; publikacja
npm (S3, nazwa+licencja = decyzja właściciela) GATED — pakiet
pobierasz z apki, zero npm w tym wydaniu. Licencja: UNLICENSED.
`;
const SDK_PACKAGE_JSON = JSON.stringify({
  name: "osa-proof-sdk",
  version: "0.1.0",
  license: "UNLICENSED",
  private: true,
  type: "module",
  description: "OSA Proof SDK core: offline verification of receipt exports (canonical JSON, SHA-256, Ed25519). Zero dependencies.",
  main: "src/index.ts",
  exports: { ".": "./src/index.ts" },
  files: ["src/index.ts", "README.md"],
  engines: { node: ">=20" },
}, null, 2) + "\n";

export function sdkPackageFiles() {
  return [
    { path: "package.json", content: SDK_PACKAGE_JSON },
    { path: "README.md", content: SDK_README },
    { path: "src/index.ts", content: SDK_INDEX_TS },
  ];
}

function parsePayload(r: ReceiptLike): Record<string, unknown> {
  try { return JSON.parse(r.payload) as Record<string, unknown>; }
  catch { return {}; }
}

async function buildState(ctx: Ctx, deps: IdeSdkDeps) {
  const rows = await deps.receipts(ctx);
  const now = new Date().toISOString();
  const verdicts = rows.filter((r) => r.intent === "sdk.e2e.verdict");
  const lastVerdict = verdicts[verdicts.length - 1] ?? null;
  const lastPayload = lastVerdict ? parsePayload(lastVerdict) : {};
  const e2ePass = lastVerdict !== null && lastPayload.verdict === "PASS";
  const ideSave = [...rows].reverse().find((r) =>
    r.intent === "workspace.context.upsert" || r.intent === "ide.context.save");
  const cliSeal = [...rows].reverse().find((r) =>
    r.intent.startsWith("cli.") || r.intent === "sdk.e2e.verdict");
  const waves: z.infer<typeof waveOut>[] = [
    {
      id: "S1", label: "S1 · SDK core (seal/verify/verify eksportu offline)",
      status: e2ePass ? "WORKING" : "UNKNOWN",
      reason: e2ePass
        ? `E2E PASS 5/5 w tej bazie, werdykt receipt #${lastVerdict!.id}`
        : "Brak werdyktu E2E PASS w łańcuchu tej bazy — uruchom runner E2E za Gate 0.",
      source: "łańcuch receiptów embedded (intent sdk.e2e.verdict)", checkedAt: now,
    },
    {
      id: "S2", label: "S2 · klient HTTP + Gate (propose→bramka człowieka→commit, anchor, E2E przeciw standalone + 401 bez tokenu)",
      status: "GATED",
      reason: "Klient HTTP SDK nie istnieje w v43: propose→bramka człowieka→commit, anchor z kodu klienta i E2E przeciw standalone (w tym 401 bez tokenu) wymagają osobnego dowodu; SDK core v0.1.0 jest offline verify.",
      source: "zakres v43 (autoryzacja 28.12.2026)", checkedAt: now,
    },
    {
      id: "S3", label: "S3 · publikacja npm (nazwa+licencja decyzja właściciela)",
      status: "GATED",
      reason: "Zero npm w buildzie v43; pakiet osa-proof-sdk v0.1.0 (UNLICENSED) pobierasz z apki. Publikacja wymaga decyzji właściciela o nazwie i licencji.",
      source: "zakres v43 (autoryzacja 28.12.2026)", checkedAt: now,
    },
    {
      id: "I1", label: "I1 · edytor plików Context (zakładki/diff/zapis Gate 0)",
      status: ideSave ? "WORKING" : "UNKNOWN",
      reason: ideSave
        ? `Zapis Context z receiptem #${ideSave.id} (${ideSave.title})`
        : "Brak zapisu Context z receiptem w tej bazie — zapisz plik w zakładce IDE za Gate 0.",
      source: "łańcuch receiptów embedded (workspace.context.upsert)", checkedAt: now,
    },
    {
      id: "I2", label: "I2 · terminal + git za bramką (komendy bramkami Docker Sandbox, merge tylko człowiek)",
      status: "GATED",
      reason: "Terminal/git z IDE nie istnieje w v43; komendy idą istniejącymi bramkami Docker Sandbox za Gate 0, a merge robi tylko człowiek.",
      source: "zakres v43 (autoryzacja 28.12.2026)", checkedAt: now,
    },
    {
      id: "I3", label: "I3 · panel agenta (czat/Code/Network Gate/koszty/kill switch, dowód prompt→receipt)",
      status: "GATED",
      reason: "Panel agenta IDE nie istnieje w v43; wymaga dowodu prompt→receipt na czat/Code/Network Gate z kosztami i kill switchem.",
      source: "zakres v43 (autoryzacja 28.12.2026)", checkedAt: now,
    },
    {
      id: "CLI", label: "CLI · osa help/sdk e2e/receipt verify/seal/anchor status",
      status: cliSeal ? "WORKING" : "UNKNOWN",
      reason: cliSeal
        ? `Komenda pieczętująca z receiptem #${cliSeal.id} (${cliSeal.intent})`
        : "Brak receiptu z CLI/E2E w tej bazie — osa help działa read-only, dowód = osa sdk e2e albo osa receipt seal za Gate 0.",
      source: "łańcuch receiptów embedded (intent cli.* / sdk.e2e.verdict)", checkedAt: now,
    },
  ];
  const key = await deps.keyInfo(ctx);
  return {
    generatedAt: now,
    source: "embedded SQLite (receipti) + proof-core actions.ts",
    waves,
    actions: ["idesdkstate", "runsdke2e", "sdkseal", "sdkverifyreceipt",
      "sdkverifyexport", "sdkexportreceipt", "sdkpackage", "osacli"],
    cliCommands: [...CLI_COMMANDS],
    chain: {
      count: rows.length,
      headHash: rows.length ? rows[rows.length - 1]!.receiptHash : "0".repeat(64),
    },
    keyFingerprint: key.keyFingerprint,
    lastE2e: lastVerdict ? {
      verdictReceiptId: lastVerdict.id,
      testReceiptId: typeof lastPayload.testReceiptId === "number" ? lastPayload.testReceiptId : null,
      verdict: typeof lastPayload.verdict === "string" ? lastPayload.verdict : "UNKNOWN",
      at: lastVerdict.createdAt.toISOString(),
    } : null,
    package: { name: "osa-proof-sdk", version: "0.1.0" },
  };
}

type E2eStep = { id: string; label: string; ok: boolean; detail: string };
async function runE2e(ctx: Ctx, deps: IdeSdkDeps) {
  const runId = `sdk-e2e-${Date.now().toString(36)}`;
  const before = await deps.receipts(ctx);
  const older = before[0] ?? null;
  const steps: E2eStep[] = [];

  // 1) seal
  const test = await deps.seal(ctx, {
    title: "OSA SDK E2E — receipt testowy",
    intent: "sdk.e2e.test",
    payloadValue: { kind: "osa-sdk-e2e", runId, step: "seal", note: "test SDK core w łańcuchu embedded" },
  });
  steps.push({ id: "seal", label: "1. Seal receiptu testowego", ok: test.id > 0 && test.receiptHash.length === 64,
    detail: `receipt #${test.id} hash ${test.receiptHash.slice(0, 16)}… prev ${test.prevHash.slice(0, 16)}…` });

  // 2) verify w bazie
  const v = await deps.verifyRow(ctx, test.id);
  steps.push({ id: "verify", label: "2. Verify w łańcuchu (hash/podpis/prev/Merkle)",
    ok: v?.result === "pass",
    detail: v ? v.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}`).join(" · ") : "brak receiptu" });

  // 3) eksport + verify bez bazy
  const exp = await deps.exportReceipt(ctx, test);
  const ve = await deps.verifyExport(exp);
  steps.push({ id: "verify-export", label: "3. Verify eksportu bez bazy",
    ok: ve.result === "pass",
    detail: ve.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}`).join(" · ") });

  // 4) tamper musi FAIL
  const tampered = { ...exp, payload: String(exp.payload ?? "") + " " };
  const vt = await deps.verifyExport(tampered);
  steps.push({ id: "tamper", label: "4. Tamper eksportu musi FAIL",
    ok: vt.result === "fail",
    detail: `podmieniony payload → ${vt.result.toUpperCase()} (${vt.checks.filter((c) => !c.ok).map((c) => c.name).join(", ") || "brak wykrycia!"})` });

  // 5) wektor starszego receiptu
  let vectorReceiptId: number | null = null;
  if (older && older.id !== test.id) {
    vectorReceiptId = older.id;
    const vv = await deps.verifyRow(ctx, older.id);
    steps.push({ id: "vector", label: "5. Wektor starszego receiptu",
      ok: vv?.result === "pass",
      detail: `najstarszy receipt #${older.id} „${older.title}” → ${vv?.result.toUpperCase() ?? "BRAK"}` });
  } else {
    const vv = await deps.verifyExport({ ...SDK_VECTOR });
    steps.push({ id: "vector", label: "5. Wektor starszego receiptu",
      ok: vv.result === "pass",
      detail: `brak starszego w tej bazie — wektor znanej odpowiedzi offline → ${vv.result.toUpperCase()}` });
  }

  const verdict = steps.every((s) => s.ok) ? "PASS" : "FAIL";
  const verdictReceipt = await deps.seal(ctx, {
    title: `OSA SDK E2E — werdykt ${verdict}`,
    intent: "sdk.e2e.verdict",
    payloadValue: {
      kind: "osa-sdk-e2e-verdict", runId, verdict,
      testReceiptId: test.id, vectorReceiptId,
      steps: steps.map((s) => ({ id: s.id, ok: s.ok, detail: s.detail })),
    },
  });
  return {
    ok: verdict === "PASS", verdict, runId, steps,
    testReceipt: toOut(test), verdictReceipt: toOut(verdictReceipt),
    exportJson: JSON.stringify(exp, null, 2),
  };
}

export function ideSdkActions(deps: IdeSdkDeps) {
  const e2eOut = z.object({
    ok: z.boolean(), verdict: z.string(), runId: z.string(),
    steps: z.array(z.object({ id: z.string(), label: z.string(), ok: z.boolean(), detail: z.string() })),
    testReceipt: receiptOut, verdictReceipt: receiptOut, exportJson: z.string(),
  });
  return {
    idesdkstate: defineAction({
      description: "OSA IDE + SDK: fale 1:1 z przestrzenią — S1 SDK core seal/verify/verify eksportu offline, S2 klient HTTP + Gate GATED, S3 publikacja npm GATED, I1 edytor plików Context, I2 terminal+git za bramką GATED, I3 panel agenta GATED, CLI; S1/I1/CLI WORKING tylko po dowodzie w łańcuchu embedded (inaczej UNKNOWN), GATED z powodem+źródłem+czasem, ostatni werdykt E2E, pakiet osa-proof-sdk v0.1.0, komendy CLI.",
      request: z.object({}),
      response: z.object({
        generatedAt: z.string(), source: z.string(), waves: z.array(waveOut),
        actions: z.array(z.string()), cliCommands: z.array(z.string()),
        chain: z.object({ count: z.number(), headHash: z.string() }),
        keyFingerprint: z.string(),
        lastE2e: z.object({
          verdictReceiptId: z.number(), testReceiptId: z.number().nullable(),
          verdict: z.string(), at: z.string(),
        }).nullable(),
        package: z.object({ name: z.string(), version: z.string() }),
      }),
      async handler(ctx: Ctx) { return buildState(ctx, deps); },
    }),

    runsdke2e: defineAction({
      description: "Runner E2E SDK za Gate 0 właściciela: 1 seal, 2 verify w łańcuchu, 3 verify eksportu bez bazy, 4 tamper musi FAIL, 5 wektor starszego receiptu; werdykt pieczętowany receiptem Ed25519.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: e2eOut,
      async handler(ctx: Ctx) {
        requireOwner(ctx);
        const r = await runE2e(ctx, deps);
        ctx.invalidateQueries();
        return r;
      },
    }),

    sdkseal: defineAction({
      description: "SDK seal: pieczętuje tekst/JSON jako receipt proof-core za Gate 0 właściciela; sekret w treści = BLOCKED. Zwraca receipt + eksport JSON do weryfikacji offline.",
      request: z.object({
        title: z.string().trim().min(1).max(120).default("OSA SDK seal"),
        intent: z.string().trim().min(1).max(300).default("sdk.seal"),
        text: z.string().trim().min(1).max(20000),
        gateApproved: z.literal(true),
      }),
      response: z.object({ receipt: receiptOut, exportJson: z.string() }),
      async handler(ctx: Ctx, args: { title: string; intent: string; text: string }) {
        requireOwner(ctx);
        assertNoSecret(args.text, "sdkseal");
        assertNoSecret(args.title, "sdkseal tytuł");
        let payloadValue: unknown;
        try { payloadValue = JSON.parse(args.text) as unknown; }
        catch { payloadValue = { text: args.text }; }
        const row = await deps.seal(ctx, { title: args.title, intent: args.intent, payloadValue });
        ctx.invalidateQueries();
        return { receipt: toOut(row), exportJson: JSON.stringify(await deps.exportReceipt(ctx, row), null, 2) };
      },
    }),

    sdkverifyreceipt: defineAction({
      description: "SDK verify: przelicza hash payloadu, hash receiptu, podpis Ed25519, ogniwo prev_hash i Merkle root receiptu z łańcucha embedded.",
      request: z.object({ id: z.number().int().positive() }),
      response: z.object({
        result: z.enum(["pass", "fail"]), checks: z.array(checkOut), receipt: receiptOut,
      }),
      async handler(ctx: Ctx, args: { id: number }) {
        const v = await deps.verifyRow(ctx, args.id);
        if (!v) throw new Error(`Nie ma receiptu #${args.id} w łańcuchu.`);
        return { result: v.result, checks: v.checks, receipt: toOut(v.receipt) };
      },
    }),

    sdkverifyexport: defineAction({
      description: "SDK verify eksportu BEZ bazy: format osa-proof-receipt.v0 (wstecznie osa-proof-receipt-export.v1), hash payloadu, hash receiptu i podpis Ed25519 kluczem publicznym z eksportu JSON. Nic nie zapisuje.",
      request: z.object({ json: z.string().trim().min(2).max(50000) }),
      response: z.object({
        result: z.enum(["pass", "fail"]), checks: z.array(checkOut), title: z.string().nullable(),
      }),
      async handler(_ctx: Ctx, args: { json: string }) {
        let parsed: Record<string, unknown>;
        try { parsed = JSON.parse(args.json) as Record<string, unknown>; }
        catch { throw new Error("To nie jest poprawny JSON eksportu receiptu."); }
        return deps.verifyExport(parsed);
      },
    }),

    sdkexportreceipt: defineAction({
      description: "SDK eksport receiptu: JSON osa-proof-receipt.v0 (id/title/intent/payload/payloadHash/prevHash/receiptHash/signature/merkleRoot/anchorStatus/anchorTx/agentName/createdAt/publicKeyPem) do weryfikacji offline (sdkverifyexport / pakiet osa-proof-sdk). Bez sekretów.",
      request: z.object({ id: z.number().int().positive() }),
      response: z.object({ exportJson: z.string(), receipt: receiptOut }),
      async handler(ctx: Ctx, args: { id: number }) {
        const rows = await deps.receipts(ctx);
        const row = rows.find((r) => r.id === args.id);
        if (!row) throw new Error(`Nie ma receiptu #${args.id} w łańcuchu.`);
        return { exportJson: JSON.stringify(await deps.exportReceipt(ctx, row), null, 2), receipt: toOut(row) };
      },
    }),

    sdkpackage: defineAction({
      description: "Pakiet osa-proof-sdk core v0.1.0 do pobrania/kopiowania w apce: src/index.ts (zero zależności), README quickstart, package.json (license UNLICENSED, main/exports src/index.ts, engines node>=20). Publikacja npm GATED (S3).",
      request: z.object({}),
      response: z.object({
        name: z.string(), version: z.string(), source: z.string(), generatedAt: z.string(),
        files: z.array(z.object({ path: z.string(), content: z.string() })),
        bundleJson: z.string(),
      }),
      async handler() {
        const files = sdkPackageFiles();
        return {
          name: "osa-proof-sdk", version: "0.1.0",
          source: "moduł OSA IDE + SDK v43 (embedded, zero npm)",
          generatedAt: new Date().toISOString(), files,
          bundleJson: JSON.stringify({ name: "osa-proof-sdk", version: "0.1.0", files }, null, 2),
        };
      },
    }),

    osacli: defineAction({
      description: "OSA CLI embedded: osa help / osa sdk e2e (Gate 0) / osa receipt verify <id> / osa receipt seal <tekst> (Gate 0) / osa anchor status (Devnet na żywo albo UNKNOWN/OFFLINE). Nieznana komenda = błąd z listą. Bez gateApproved komenda mutująca zwraca requiresGate.",
      request: z.object({
        command: z.string().trim().min(1).max(20000),
        gateApproved: z.boolean().default(false),
      }),
      response: z.object({
        ok: z.boolean(), exitCode: z.number(), output: z.string(),
        requiresGate: z.boolean(), receipt: receiptOut.nullable(),
      }),
      async handler(ctx: Ctx, args: { command: string; gateApproved: boolean }) {
        const raw = args.command.trim().replace(/^osa\s+/i, "");
        const parts = raw.split(/\s+/).filter(Boolean);
        const cmd = parts.join(" ").toLowerCase();
        const fail = (exitCode: number, output: string, requiresGate = false) =>
          ({ ok: false, exitCode, output, requiresGate, receipt: null });
        if (cmd === "" || cmd === "help" || cmd === "--help" || cmd === "-h")
          return { ok: true, exitCode: 0, output: CLI_HELP, requiresGate: false, receipt: null };

        if (cmd === "sdk e2e") {
          if (!args.gateApproved)
            return fail(3, "Gate 0 wymagany: osa sdk e2e pieczętuje receipt testowy i werdykt. Zatwierdź wykonanie.", true);
          requireOwner(ctx);
          const r = await runE2e(ctx, deps);
          ctx.invalidateQueries();
          return {
            ok: r.ok, exitCode: r.ok ? 0 : 1, requiresGate: false,
            receipt: r.verdictReceipt,
            output: [
              ...r.steps.map((s) => `${s.ok ? "PASS" : "FAIL"} ${s.label} — ${s.detail}`),
              `Werdykt: ${r.verdict} · receipt testowy #${r.testReceipt.id} · werdykt receipt #${r.verdictReceipt.id}`,
            ].join("\n"),
          };
        }

        if (parts[0]?.toLowerCase() === "receipt" && parts[1]?.toLowerCase() === "verify") {
          const id = Number(parts[2]);
          if (!Number.isInteger(id) || id <= 0)
            return fail(2, `Błąd: osa receipt verify <id> wymaga dodatniego id.\n${CLI_HELP}`);
          const v = await deps.verifyRow(ctx, id);
          if (!v) return fail(1, `FAIL receipt #${id}: nie ma takiego receiptu w łańcuchu.`);
          return {
            ok: v.result === "pass", exitCode: v.result === "pass" ? 0 : 1,
            requiresGate: false, receipt: toOut(v.receipt),
            output: [
              `Receipt #${id} „${v.receipt.title}”: ${v.result.toUpperCase()}`,
              ...v.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name} — ${c.detail}`),
            ].join("\n"),
          };
        }

        if (parts[0]?.toLowerCase() === "receipt" && parts[1]?.toLowerCase() === "seal") {
          const text = raw.replace(/^receipt\s+seal\s*/i, "").trim();
          if (!text) return fail(2, `Błąd: osa receipt seal <tekst> wymaga tekstu.\n${CLI_HELP}`);
          if (containsSecret(text))
            return fail(4, "BLOCKED: tekst wygląda na sekret — sekrety tylko w apce. Nic nie zapisano.");
          if (!args.gateApproved)
            return fail(3, "Gate 0 wymagany: osa receipt seal pieczętuje receipt. Zatwierdź wykonanie.", true);
          requireOwner(ctx);
          const row = await deps.seal(ctx, {
            title: "OSA CLI seal", intent: "cli.receipt.seal",
            payloadValue: { text, via: "osacli" },
          });
          ctx.invalidateQueries();
          return {
            ok: true, exitCode: 0, requiresGate: false, receipt: toOut(row),
            output: `Zapieczętowano receipt #${row.id} hash ${row.receiptHash.slice(0, 16)}… prev ${row.prevHash.slice(0, 16)}…`,
          };
        }

        if (cmd === "anchor status") {
          const a = await deps.anchorStatus(ctx);
          return {
            ok: a.status === "WORKING", exitCode: a.status === "WORKING" ? 0 : 1,
            requiresGate: false, receipt: null,
            output: [
              `Anchor Solana Devnet: ${a.status}`,
              a.detail,
              `Portfel: ${a.walletAddress} · zakotwiczonych: ${a.anchored} · w kolejce: ${a.queued}`,
              `Źródło: ${a.source} · sprawdzono: ${a.checkedAt}`,
            ].join("\n"),
          };
        }

        return fail(2, `Błąd: nieznana komenda „osa ${raw}”.\n${CLI_HELP}`);
      },
    }),
  };
}
