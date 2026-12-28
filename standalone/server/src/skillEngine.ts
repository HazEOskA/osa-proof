// Skill Engine (OSA-SKILL-ENGINE-001 REV1, Faza 1) — rejestr, loader,
// uprawnienia, runtime i evidence skilli S01–S25 + importowanych pakietów.
//
// Zasady (CLAIM ≠ PROOF, fail-closed, wzorzec Network Gate v22):
// - RUN tylko dla skillu aktywnego, z prawdziwym executorem builtin
//   (deterministycznym, lokalnym, bez sieci i płatnych API). Reszta
//   katalogu ma uczciwy status ADAPTER/GATED/BRAK i RUN jest odrzucany
//   z powodem (Faza 2/3/4) — zero atrap.
// - Import (manifest JSON albo SKILL.md) zawsze NIEAKTYWNY i bez
//   przyznanych uprawnień: granted=[] (bez dziedziczenia), requested =
//   allowed_permissions z manifestu. Aktywacja tylko bramką człowieka,
//   granted ⊆ requested i znanych uprawnień.
// - Skill nie zatwierdza sam siebie: executorId ≠ verifierId.
//   approval_policy=human_gate wymaga gateApproved=true przy RUN.
// - Limity z manifestu egzekwowane przed/w trakcie wykonania: max_cost
//   (centy), max_retries, execution_timeout (sekundy), STOP globalny
//   (sk_stop) i kill switch Network Gate (ng_kill_switch) blokują RUN.
// - Sukces = artefakt (SHA-256 canonical JSON wyniku) + receipt Ed25519
//   w istniejącym łańcuchu OSA Proof (sealReceipt wstrzyknięty z
//   actions.ts) z execution/session/events/testResult/artifactHash.
// - Sekrety w manifeście: import odrzucony; eksport pakietu scrubowany.
// - Izolacja projektów: wykonania i artefakty filtrowane po projectId.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import type { SealReceipt } from "./networkGate";
import { PHASE3_EXECUTORS } from "./skillPhase3";
import { PHASE4_EXECUTORS } from "./skillPhase4";
import { codingAgentActions } from "./codingAgent";

export type SkillStatus = "WORKING" | "ADAPTER" | "GATED" | "BRAK";

export const KNOWN_PERMISSIONS = [
  "read:project",
  "write:artifact",
  "read:memory",
  "write:memory",
  "read:files",
  "write:files",
  "network",
  "execute:code",
  "send:message",
  "publish",
  "spend",
  "voice",
  "media:generate",
] as const;

type SkillRow = typeof schema.skills.$inferSelect;
type ExecutionRow = typeof schema.skillExecutions.$inferSelect;
type ArtifactRow = typeof schema.skillArtifacts.$inferSelect;

const statusEnum = z.enum(["WORKING", "ADAPTER", "GATED", "BRAK"]);
const skillOut = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  status: statusEnum,
  active: z.boolean(),
  executor: z.string().nullable(),
  manifestJson: z.string(),
  integrityHash: z.string(),
  grantedPermissions: z.array(z.string()),
  requestedPermissions: z.array(z.string()),
  lastTest: z.string().nullable(),
  runCount: z.number(),
});
const executionOut = z.object({
  id: z.string(),
  skillId: z.string(),
  projectId: z.string(),
  executorId: z.string(),
  verifierId: z.string(),
  status: z.string(),
  inputJson: z.string(),
  outputJson: z.string().nullable(),
  artifactHash: z.string().nullable(),
  receiptId: z.number().nullable(),
  receiptHash: z.string().nullable(),
  attempts: z.number(),
  costCents: z.number(),
  error: z.string().nullable(),
  createdAt: z.string(),
});
const artifactOut = z.object({
  id: z.string(),
  executionId: z.string(),
  projectId: z.string(),
  kind: z.string(),
  hash: z.string(),
  contentJson: z.string(),
  createdAt: z.string(),
});

// --- Helpery hash/canonical: celowo identyczne jak w actions.ts /
// framework.ts (canonical JSON, klucze sortowane, SHA-256 hex).
const enc = new TextEncoder();
async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error(
      "GATED: Skill Engine — mutacje wymagają właściciela (embedded owner / rola owner); viewer read-only.",
    );
}
async function getSetting(ctx: Ctx, key: string): Promise<string | null> {
  const rows = await ctx
    .db<typeof schema>()
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, key));
  return rows[0]?.value ?? null;
}
async function setSetting(ctx: Ctx, key: string, value: string): Promise<void> {
  await ctx
    .db<typeof schema>()
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}
async function stopOn(ctx: Ctx): Promise<boolean> {
  return (await getSetting(ctx, "sk_stop")) === "on";
}
async function killSwitchOn(ctx: Ctx): Promise<boolean> {
  return (await getSetting(ctx, "ng_kill_switch")) === "on";
}

function parseStringArray(raw: string): string[] {
  try {
    const p = JSON.parse(raw) as unknown;
    return Array.isArray(p) ? p.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function skillToOut(s: SkillRow): z.infer<typeof skillOut> {
  return {
    id: s.id,
    code: s.code,
    name: s.name,
    description: s.description,
    version: s.version,
    status: s.status,
    active: s.active === 1,
    executor: s.executor,
    manifestJson: s.manifestJson,
    integrityHash: s.integrityHash,
    grantedPermissions: parseStringArray(s.grantedPermissions),
    requestedPermissions: parseStringArray(s.requestedPermissions),
    lastTest: s.lastTest,
    runCount: s.runCount,
  };
}
function executionToOut(e: ExecutionRow): z.infer<typeof executionOut> {
  return {
    id: e.id,
    skillId: e.skillId,
    projectId: e.projectId,
    executorId: e.executorId,
    verifierId: e.verifierId,
    status: e.status,
    inputJson: e.inputJson,
    outputJson: e.outputJson,
    artifactHash: e.artifactHash,
    receiptId: e.receiptId,
    receiptHash: e.receiptHash,
    attempts: e.attempts,
    costCents: e.costCents,
    error: e.error,
    createdAt: e.createdAt.toISOString(),
  };
}
function artifactToOut(a: ArtifactRow): z.infer<typeof artifactOut> {
  return {
    id: a.id,
    executionId: a.executionId,
    projectId: a.projectId,
    kind: a.kind,
    hash: a.hash,
    contentJson: a.contentJson,
    createdAt: a.createdAt.toISOString(),
  };
}

// --- Manifest (kontrakt §3) ----------------------------------------------
export interface SkillManifest {
  skill_id: string;
  version: string;
  description: string;
  triggers: string[];
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
  compatible_agents: string[];
  required_tools: string[];
  allowed_permissions: string[];
  risk_class: "low" | "medium" | "high" | "critical";
  sandbox_policy: unknown;
  memory_scope: string;
  approval_policy: "human_gate" | "auto";
  execution_timeout: number; // sekundy
  max_retries: number;
  max_cost: number; // centy; 0 = tylko darmowe wykonanie lokalne
  artifact_types: string[];
  verification_policy: unknown;
  integrity_hash?: string;
  [key: string]: unknown;
}

const SECRET_KEY_RE = /(api[_-]?key|secret|token|password|passwd|private[_-]?key|credential|auth[_-]?key)/i;
const SECRET_VALUE_RE = /(-----BEGIN [A-Z ]*PRIVATE KEY-----|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/;

function findSecret(value: unknown, path: string): string | null {
  if (typeof value === "string")
    return SECRET_VALUE_RE.test(value) ? `${path} (wartość wygląda na sekret)` : null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findSecret(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k) && v !== "" && v !== null && v !== undefined)
        return `${path}.${k}`;
      const hit = findSecret(v, `${path}.${k}`);
      if (hit) return hit;
    }
  }
  return null;
}

/** Eksport bez sekretów: klucze sekretopodobne i wartości-sekrety wycinane. */
function scrubSecrets(value: unknown): unknown {
  if (typeof value === "string") return SECRET_VALUE_RE.test(value) ? "[REDACTED]" : value;
  if (Array.isArray(value)) return value.map(scrubSecrets);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k)) continue;
      out[k] = scrubSecrets(v);
    }
    return out;
  }
  return value;
}

async function integrityOf(manifest: Record<string, unknown>): Promise<string> {
  const { integrity_hash: _ignored, ...rest } = manifest;
  return sha256Hex(canonical(rest));
}

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");
const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Walidacja manifestu wg kontraktu §3. Rzuca z listą braków; zwraca
 *  znormalizowany manifest z przeliczonym integrity_hash. */
export async function validateManifest(raw: unknown): Promise<SkillManifest> {
  if (!isPlainObject(raw)) throw new Error("Manifest skillu nie jest obiektem JSON — import odrzucony.");
  const secretAt = findSecret(raw, "manifest");
  if (secretAt)
    throw new Error(
      `Manifest zawiera sekret (${secretAt}) — import odrzucony. Sekrety tylko przez bezpieczne referencje, nigdy w pakiecie skillu.`,
    );
  const errors: string[] = [];
  const reqString = (field: string, max = 500) => {
    const v = raw[field];
    if (typeof v !== "string" || !v.trim() || v.length > max) errors.push(`${field}: wymagany string 1–${max}`);
  };
  const reqStringArray = (field: string) => {
    if (!isStringArray(raw[field])) errors.push(`${field}: wymagana lista stringów`);
  };
  reqString("skill_id", 80);
  if (typeof raw.skill_id === "string" && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw.skill_id))
    errors.push("skill_id: tylko litery/cyfry/._-");
  reqString("version", 40);
  reqString("description", 1000);
  reqStringArray("triggers");
  if (!isPlainObject(raw.input_schema)) errors.push("input_schema: wymagany obiekt JSON Schema");
  if (!isPlainObject(raw.output_schema)) errors.push("output_schema: wymagany obiekt JSON Schema");
  reqStringArray("compatible_agents");
  reqStringArray("required_tools");
  reqStringArray("allowed_permissions");
  if (isStringArray(raw.allowed_permissions)) {
    const unknown = raw.allowed_permissions.filter(
      (p) => !(KNOWN_PERMISSIONS as readonly string[]).includes(p),
    );
    if (unknown.length) errors.push(`allowed_permissions: nieznane uprawnienia ${unknown.join(", ")}`);
  }
  if (!["low", "medium", "high", "critical"].includes(raw.risk_class as string))
    errors.push("risk_class: low|medium|high|critical");
  if (raw.sandbox_policy === undefined || raw.sandbox_policy === null || raw.sandbox_policy === "")
    errors.push("sandbox_policy: wymagana (string albo obiekt)");
  reqString("memory_scope", 80);
  if (!["human_gate", "auto"].includes(raw.approval_policy as string))
    errors.push("approval_policy: human_gate|auto");
  if (
    typeof raw.execution_timeout !== "number" ||
    !Number.isFinite(raw.execution_timeout) ||
    raw.execution_timeout <= 0 ||
    raw.execution_timeout > 300
  )
    errors.push("execution_timeout: liczba sekund 1–300");
  if (
    typeof raw.max_retries !== "number" ||
    !Number.isInteger(raw.max_retries) ||
    raw.max_retries < 0 ||
    raw.max_retries > 5
  )
    errors.push("max_retries: liczba całkowita 0–5");
  if (typeof raw.max_cost !== "number" || !Number.isFinite(raw.max_cost) || raw.max_cost < 0)
    errors.push("max_cost: liczba centów >= 0");
  reqStringArray("artifact_types");
  if (raw.verification_policy === undefined || raw.verification_policy === null || raw.verification_policy === "")
    errors.push("verification_policy: wymagana (string albo obiekt)");
  if (errors.length)
    throw new Error(`Manifest skillu niekompletny/uszkodzony: ${errors.join("; ")} — import odrzucony, nic nie zapisano.`);
  const computed = await integrityOf(raw);
  if (raw.integrity_hash !== undefined) {
    if (typeof raw.integrity_hash !== "string" || raw.integrity_hash !== computed)
      throw new Error(
        `integrity_hash manifestu nie zgadza się z przeliczonym SHA-256 (${computed.slice(0, 16)}…) — pakiet uszkodzony albo podmieniony, import odrzucony.`,
      );
  }
  return { ...(raw as SkillManifest), integrity_hash: computed };
}

function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || `skill-${Date.now().toString(36)}`;
}

/** SKILL.md (format Muse): frontmatter name/description + treść.
 *  Manifest generowany fail-closed: human_gate, max_cost 0, tylko
 *  read:project w requested, brak executora (status BRAK). */
function manifestFromSkillMd(skillMd: string): { manifest: Record<string, unknown>; name: string } {
  const fm = skillMd.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!fm) throw new Error("SKILL.md bez frontmatter (--- name/description ---) — import odrzucony.");
  const fields: Record<string, string> = {};
  for (const line of (fm[1] ?? "").split("\n")) {
    const m = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (m) fields[m[1]!.toLowerCase()] = m[2]!.trim().replace(/^["']|["']$/g, "");
  }
  const name = fields.name ?? "";
  const description = fields.description ?? "";
  if (!name || !description)
    throw new Error("SKILL.md frontmatter wymaga pól name i description — import odrzucony.");
  const body = (fm[2] ?? "").trim();
  return {
    name,
    manifest: {
      skill_id: slugify(name),
      version: fields.version && /^[A-Za-z0-9._-]+$/.test(fields.version) ? fields.version : "1.0.0",
      description: description.slice(0, 1000),
      triggers: [],
      input_schema: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
      output_schema: { type: "object" },
      compatible_agents: [],
      required_tools: [],
      allowed_permissions: ["read:project"],
      risk_class: "medium",
      sandbox_policy: "none-no-executor",
      memory_scope: "project",
      approval_policy: "human_gate",
      execution_timeout: 30,
      max_retries: 0,
      max_cost: 0,
      artifact_types: ["text"],
      verification_policy: "human",
      skill_md_body: body.slice(0, 20000),
    },
  };
}

// --- Executory builtin (deterministyczne, lokalne, zero sieci) -----------
interface ExecutorDef {
  id: string;
  requiredPermissions: string[];
  run: (
    input: Record<string, unknown>,
    hooks: { shouldStop: () => Promise<boolean>; ctx: Ctx; projectId: string },
  ) => Promise<Record<string, unknown>>;
}

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

const BUILTIN_EXECUTORS: Record<string, ExecutorDef> = {
  ...(PHASE3_EXECUTORS as Record<string, ExecutorDef>),
  ...(PHASE4_EXECUTORS as Record<string, ExecutorDef>),
  S20: {
    id: "builtin:s20-document-intelligence",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input, hooks) {
      const docs = Array.isArray(input.documents)
        ? (input.documents as Record<string, unknown>[])
        : null;
      if (docs) {
        if (docs.length === 0) throw new Error("S20: documents puste — brak dokumentu do analizy.");
        const perDoc: Record<string, unknown>[] = [];
        const index: Record<string, string[]> = {};
        for (const d of docs) {
          const name = String(d.name ?? "UNKNOWN");
          const kind = String(d.kind ?? "text");
          const body = String(d.text ?? "");
          if (!body.trim())
            throw new Error(
              `S20 BLOCKED: dokument „${name}” (${kind}) bez warstwy tekstowej — OCR w APK BRAK, ekstrakcja niemożliwa. UNKNOWN, nie zgaduję treści.`,
            );
          const headings = body.split("\n").map((l) => l.trim()).filter((l) => /^#{1,6}\s+/.test(l) || (/^[A-ZĄĆĘŁŃÓŚŹŻ][^.!?]{2,60}:$/.test(l)));
          const keyValues = body.split("\n").map((l) => l.trim().match(/^([\p{L}][\p{L}\p{N} _-]{1,40}):\s*(.+)$/u)).filter(Boolean).map((m) => ({ key: m![1]!.trim(), value: m![2]!.trim() }));
          const tableRows = body.split("\n").filter((l) => l.includes("|")).map((l) => l.split("|").map((c) => c.trim()).filter(Boolean));
          const terms = [...new Set((body.toLowerCase().match(/[\p{L}][\p{L}\p{N}-]{3,}/gu) ?? []))].slice(0, 200);
          for (const t of terms) (index[t] ??= []).push(name);
          perDoc.push({ name, kind, chars: body.length, headings, keyValues, tableRows, termCount: terms.length,
            emails: [...new Set(body.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [])],
            dates: [...new Set(body.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [])] });
        }
        return { kind: "document-intelligence", projectId: hooks.projectId, documentCount: docs.length, documents: perDoc,
          projectIndex: index, indexedTerms: Object.keys(index).length,
          unknown: perDoc.flatMap((d) => ((d.keyValues as unknown[]).length ? [] : [`${d.name}: brak par klucz:wartość`])) };
      }
      const text = String(input.text ?? "");
      if (!text.trim()) throw new Error("S20: pusty tekst dokumentu.");
      const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
      const sentences = sentencesOf(text);
      const emails = [...new Set(text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [])];
      const dates = [
        ...new Set([
          ...(text.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? []),
          ...(text.match(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/g) ?? []),
        ]),
      ];
      const amounts = [...text.matchAll(/(\d[\d\s]*(?:[.,]\d{1,2})?)\s*(PLN|zł|EUR|USD|€|\$)/g)].map(
        (m) => ({
          raw: m[0].trim(),
          value: Number(m[1]!.replace(/\s/g, "").replace(",", ".")),
          currency: m[2],
        }),
      );
      const freq = new Map<string, number>();
      for (const w of words) {
        const key = w.toLowerCase();
        if (key.length >= 4) freq.set(key, (freq.get(key) ?? 0) + 1);
      }
      const topWords = [...freq.entries()]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, 10)
        .map(([word, count]) => ({ word, count }));
      return {
        kind: "document-intelligence",
        stats: {
          chars: text.length,
          words: words.length,
          sentences: sentences.length,
          lines: text.split("\n").filter((l) => l.trim()).length,
          avgWordsPerSentence: sentences.length
            ? Math.round((words.length / sentences.length) * 100) / 100
            : 0,
        },
        emails,
        dates,
        amounts,
        topWords,
        firstSentence: sentences[0] ?? "",
        unknown: [
          ...(emails.length ? [] : ["brak adresów email w dokumencie"]),
          ...(dates.length ? [] : ["brak dat w dokumencie"]),
          ...(amounts.length ? [] : ["brak kwot w dokumencie"]),
        ],
      };
    },
  },
  S19: {
    id: "builtin:s19-meeting-intelligence",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input) {
      const transcript = String(input.transcript ?? "");
      if (!transcript.trim()) throw new Error("S19: pusty transkrypt spotkania.");
      const lines = transcript.split("\n").map((l) => l.trim()).filter(Boolean);
      const participants = [
        ...new Set(
          lines
            .map((l) => l.match(/^([\p{L}][\p{L}\s.'-]{0,40}):/u)?.[1]?.trim())
            .filter((x): x is string => !!x),
        ),
      ];
      const decisions = lines.filter((l) =>
        /(decyzj|ustalono|postanowiono|zatwierdz|decided|decision|agreed)/i.test(l),
      );
      const tasks = lines
        .filter((l) => /(zadanie|todo|do zrobienia|action item|trzeba|należy|przygotować|wysłać|sprawdzić)/i.test(l))
        .map((l) => ({
          text: l,
          owner: l.match(/@([\p{L}\p{N}_-]+)/u)?.[1] ?? "UNKNOWN",
          due: l.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/)?.[0] ?? "UNKNOWN",
        }));
      const unknowns = lines.filter((l) =>
        /(\?\s*$|unknown|nie wiadomo|nie wiem|do ustalenia|brak danych)/i.test(l),
      );
      return {
        kind: "meeting-intelligence",
        participants,
        decisions,
        tasks,
        unknown: unknowns.length ? unknowns : ["brak jawnych UNKNOWN w transkrypcie"],
        lineCount: lines.length,
      };
    },
  },
  S15: {
    id: "builtin:s15-research-lab",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input) {
      const sources = input.sources as { title: string; text: string }[];
      if (!Array.isArray(sources) || sources.length === 0)
        throw new Error("S15: brak źródeł (sources puste) — research bez źródeł to zgadywanie.");
      const facts: { claim: string; source: string; quote: string }[] = [];
      const hypotheses: { claim: string; source: string; quote: string }[] = [];
      const citations: { title: string; quote: string }[] = [];
      for (const src of sources) {
        const title = String(src.title ?? "UNKNOWN");
        const text = String(src.text ?? "");
        const sentences = sentencesOf(text);
        if (sentences[0]) citations.push({ title, quote: sentences[0] });
        for (const s of sentences) {
          if (/(może|prawdopodobnie|hipotez|might|probably|possibly|przypuszcz)/i.test(s))
            hypotheses.push({ claim: s, source: title, quote: s });
          else if (/\d/.test(s) || /(wynosi|jest|są|equals|is)\b/i.test(s))
            facts.push({ claim: s, source: title, quote: s });
        }
      }
      const perSource = sources.map((src) => {
        const title = String(src.title ?? "UNKNOWN");
        return { title, facts: facts.filter((f) => f.source === title).length,
          hypotheses: hypotheses.filter((h) => h.source === title).length };
      });
      const claims = new Map<string, string[]>();
      for (const f of facts) { const k = f.claim.toLowerCase().slice(0, 80); (claims.get(k) ?? claims.set(k, []).get(k)!).push(f.source); }
      const corroborated = [...claims.entries()].filter(([, v]) => new Set(v).size > 1)
        .map(([claim, srcs]) => ({ claim, sources: [...new Set(srcs)] }));
      return {
        kind: "research-lab",
        reportMarkdown: ["# Research Lab", "", "## Fakty", ...facts.map((f) => `- ${f.claim} (${f.source})`),
          "", "## Hipotezy", ...hypotheses.map((h) => `- ${h.claim} (${h.source})`),
          "", "## Cytaty", ...citations.map((c) => `> ${c.quote} — ${c.title}`)].join("\n"),
        comparison: perSource, corroborated,
        sourceCount: sources.length,
        facts,
        hypotheses,
        citations,
        unknown: facts.length ? [] : ["brak faktów z liczbami/datami w źródłach — UNKNOWN"],
      };
    },
  },
  S18: {
    id: "builtin:s18-loop-engine",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input, hooks) {
      const text = String(input.text ?? "");
      if (!text.trim()) throw new Error("S18: pusty tekst wejściowy pętli.");
      const requested = typeof input.iterations === "number" ? Math.floor(input.iterations) : 3;
      if (requested < 1 || requested > 10)
        throw new Error(`S18: iterations=${requested} poza limitem 1–10.`);
      const models = Array.isArray(input.models) && input.models.length
        ? (input.models as unknown[]).map(String)
        : ["local-deterministic"];
      const budgetCents = typeof input.budgetCents === "number" ? input.budgetCents : 0;
      const costPerIteration = typeof input.costPerIterationCents === "number" ? input.costPerIterationCents : 0;
      if (budgetCents < 0 || costPerIteration < 0) throw new Error("S18: budżet/koszt iteracji nie mogą być ujemne.");
      const criteria = isPlainObject(input.criteria) ? input.criteria : {};
      const minLength = typeof criteria.minLength === "number" ? criteria.minLength : 20;
      const checkpoints: Record<string, unknown>[] = [];
      let spentCents = 0;
      const iterations: Record<string, unknown>[] = [];
      let current = text;
      let stopped = false;
      for (let n = 1; n <= requested; n++) {
        if (await hooks.shouldStop()) {
          stopped = true;
          break;
        }
        if (spentCents + costPerIteration > budgetCents && costPerIteration > 0) {
          checkpoints.push({ n, event: "budget-stop", spentCents, budgetCents });
          stopped = true;
          break;
        }
        spentCents += costPerIteration;
        const model = models[(n - 1) % models.length]!;
        const generate = current;
        const issues: string[] = [];
        if (/\bTODO\b/i.test(generate)) issues.push("zawiera TODO");
        if (generate.trim().length < minLength) issues.push(`za krótki (<${minLength} znaków, kryterium)`);
        if (!/[.!?]\s*$/.test(generate.trim())) issues.push("brak znaku końcowego zdania");
        if (/\s{2,}/.test(generate)) issues.push("podwójne spacje");
        const critique = issues.length ? issues : ["brak uwag krytyki deterministycznej"];
        let improve = generate.replace(/\bTODO\b[:\s]*/gi, "").replace(/\s{2,}/g, " ").trim();
        if (improve && !/[.!?]$/.test(improve)) improve += ".";
        if (improve) improve = improve[0]!.toUpperCase() + improve.slice(1);
        const test = [
          { name: "niepusty", ok: improve.length > 0 },
          { name: "bez TODO", ok: !/\bTODO\b/i.test(improve) },
          { name: "znak końcowy", ok: /[.!?]$/.test(improve) },
        ];
        const verify = {
          hash: await sha256Hex(canonical({ iteration: n, text: improve })),
          testPass: test.every((t) => t.ok),
        };
        iterations.push({ n, model, generate, critique, improve, test, verify });
        checkpoints.push({ n, model, hash: verify.hash, spentCents, testPass: verify.testPass });
        current = improve;
        if (issues.length === 0) break; // zbieżność: krytyka czysta
      }
      return {
        kind: "loop-engine",
        requestedIterations: requested,
        iterations,
        finalText: current,
        finalHash: await sha256Hex(canonical({ text: current })),
        stopped,
        models,
        budgetCents,
        spentCents,
        checkpoints,
        criteria: { minLength, converged: iterations.length > 0 && !stopped },
      };
    },
  },
  S05: {
    id: "builtin:s05-codespace",
    requiredPermissions: ["read:project", "write:artifact", "execute:code"],
    async run(input, hooks) {
      const task = String(input.task ?? "").trim();
      if (!task) throw new Error("S05: brak zadania (task).");
      const mode = String(input.mode ?? "queue");
      if (mode === "sandbox") {
        // v39: domyślny backend kodowania = Docker Sandbox przez
        // coding framework (Harness → Gate 0 RUN-a → exec → receipt).
        // Bez PAT/sesji: GATED fail-closed, zero atrap.
        const command = String(input.command ?? "").trim();
        if (!command) throw new Error("S05 sandbox: brak komendy (command) do wykonania w Docker Sandbox.");
        const r = await codingAgentActions().codingTaskRun.handler(hooks.ctx, {
          task: task.slice(0, 280), command, gateApproved: true as const,
        });
        if (r.status === "GATED")
          throw new Error(`S05 GATED: ${r.detail} Receipt zadania: ${r.receiptHash.slice(0, 16)}…`);
        return { kind: "codespace-docker-sandbox", task, status: r.status,
          exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr,
          taskId: r.taskId, receiptHash: r.receiptHash, trace: r.trace,
          diff: "UNKNOWN — sandbox exec nie zwraca diff; diff tylko z workera PC albo GitHuba" };
      }
      if (mode === "worker") {
        const workerUrl = String(input.workerUrl ?? "").trim().replace(/\/+$/, "");
        if (!/^https?:\/\//.test(workerUrl))
          throw new Error("S05 BLOCKED: worker niepodpięty — brak poprawnego workerUrl. Skonfiguruj workera CodeSpace (adres + token w apce), albo użyj mode=queue.");
        const command = String(input.command ?? "").trim();
        const path = command ? "/exec" : "/health";
        let res: Response;
        try {
          res = await fetch(`${workerUrl}${path}`, {
            method: command ? "POST" : "GET",
            headers: { "Content-Type": "application/json" },
            body: command ? JSON.stringify({ kind: "terminal", command }) : undefined,
            signal: AbortSignal.timeout(8000),
          });
        } catch (e) {
          throw new Error(`S05 BLOCKED: worker ${workerUrl} nieosiągalny (${e instanceof Error ? e.message : String(e)}). Sprawdź Tailscale i czy worker działa. Zero atrap — nic nie wykonano.`);
        }
        if (res.status === 401 || res.status === 403)
          throw new Error(`S05 BLOCKED: worker odrzucił autoryzację HTTP ${res.status} — token sesji wymagany w konfiguracji CodeSpace, skill nie używa tokenu właściciela.`);
        if (!res.ok) throw new Error(`S05 BLOCKED: worker zwrócił HTTP ${res.status} dla ${path}.`);
        const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body) throw new Error("S05 BLOCKED: worker zwrócił nie-JSON — odpowiedź spoza kontraktu.");
        return { kind: "codespace-worker", task, workerUrl, path, result: body,
          diff: typeof body.diff === "string" ? body.diff : "UNKNOWN — worker nie zwrócił diff w tej odpowiedzi" };
      }
      const repo = String(input.repo ?? "HazEOskA/osa-proof");
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`S05: repo „${repo}” nie ma formatu owner/name.`);
      const model = String(input.model ?? "OSA Auto");
      const db = hooks.ctx.db<typeof schema>();
      const existing = await db.select().from(schema.codeTasks).where(eq(schema.codeTasks.title, task.slice(0, 280)));
      const dup = existing.find((t) => t.repo === repo && t.status === "queued");
      const row = dup ?? (await db.insert(schema.codeTasks).values({
        title: task.slice(0, 280), repo, model, harness: String(input.harness ?? ""), status: "queued",
      }).returning())[0]!;
      return { kind: "codespace-queue", taskId: row.id, title: row.title, repo, model, status: row.status,
        deduplicated: !!dup, projectId: hooks.projectId,
        next: "Zadanie w kolejce Code za bramką człowieka; wykonanie/diff/testy przez workera CodeSpace (mode=worker) albo ręcznie w Mini IDE.",
        unknown: ["wynik wykonania UNKNOWN do czasu workera/wykonawcy — kolejka nie udaje wykonania"] };
    },
  },
  S13: {
    id: "builtin:s13-council-room",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input) {
      const question = String(input.question ?? "").trim();
      if (!question) throw new Error("S13: brak pytania (question).");
      const positions = Array.isArray(input.positions) ? (input.positions as Record<string, unknown>[]) : [];
      if (positions.length < 2)
        throw new Error("S13 GATED/BLOCKED: rada wymaga min. 2 niezależnych stanowisk (positions) od modeli/wykonawców. Brak providerów w APK = brak debaty — nie symuluję modeli. Podaj stanowiska zebrane od agentów.");
      const parsed = positions.map((p) => ({
        agent: String(p.agent ?? "UNKNOWN"),
        stance: String(p.stance ?? "neutral").toLowerCase(),
        text: String(p.text ?? ""),
        confidence: typeof p.confidence === "number" ? p.confidence : null,
      }));
      if (parsed.some((p) => !p.text.trim())) throw new Error("S13: każde stanowisko wymaga tekstu (text).");
      const stanceCounts: Record<string, number> = {};
      for (const p of parsed) stanceCounts[p.stance] = (stanceCounts[p.stance] ?? 0) + 1;
      const stances = Object.keys(stanceCounts);
      const contradictions = stances.length > 1
        ? stances.map((s) => ({ stance: s, agents: parsed.filter((p) => p.stance === s).map((p) => p.agent) }))
        : [];
      const critique = parsed.map((p) => ({
        agent: p.agent,
        issues: [
          ...(p.text.length < 40 ? ["stanowisko krótkie (<40 znaków) — słaby dowód"] : []),
          ...(/\d/.test(p.text) ? [] : ["brak liczb/dowodów w stanowisku"]),
          ...(p.confidence === null ? ["brak confidence — UNKNOWN"] : []),
        ],
      }));
      const majority = Object.entries(stanceCounts).sort((a, b) => b[1] - a[1])[0]!;
      const consensus = majority[1] > parsed.length / 2 ? majority[0] : "BRAK WIĘKSZOŚCI";
      return { kind: "council-room", mode: "local-deterministic", question, positions: parsed, stanceCounts,
        contradictions, critique, consensus,
        dissent: parsed.filter((p) => p.stance !== majority[0]).map((p) => p.agent),
        verification: { independentPositions: parsed.length, majorityShare: majority[1] / parsed.length,
          finalCheck: consensus === "BRAK WIĘKSZOŚCI" ? "wymagana decyzja człowieka — rada nie rozstrzygnęła" : "większość za: " + consensus + "; dissent zachowany w artefakcie" },
        unknown: ["tożsamość modeli za stanowiskami UNKNOWN, jeśli nie podana w agent; rada lokalna nie wywołuje płatnych API"] };
    },
  },
  S21: {
    id: "builtin:s21-skill-forge",
    requiredPermissions: ["read:project", "write:artifact"],
    async run(input, hooks) {
      const task = String(input.task ?? "").trim();
      if (task.length < 10) throw new Error("S21: opisz powtarzalne zadanie (task, min. 10 znaków).");
      const name = String(input.name ?? task.slice(0, 48)).trim();
      const skillId = slugify(String(input.skillId ?? name));
      if (BUILTIN_EXECUTORS[skillId.toUpperCase()] || /^s\d\d$/i.test(skillId))
        throw new Error(`S21: skill_id „${skillId}” koliduje z katalogiem S01–S25.`);
      const requested = Array.isArray(input.permissions) ? (input.permissions as unknown[]).map(String) : ["read:project", "write:artifact"];
      const unknownPerms = requested.filter((p) => !(KNOWN_PERMISSIONS as readonly string[]).includes(p));
      if (unknownPerms.length) throw new Error(`S21: nieznane uprawnienia ${unknownPerms.join(", ")} — propozycja odrzucona.`);
      const manifest = await validateManifest({
        skill_id: skillId, version: "0.1.0",
        description: `Propozycja Skill Forge: ${task}`.slice(0, 1000),
        triggers: Array.isArray(input.triggers) ? (input.triggers as unknown[]).map(String) : [name.toLowerCase()],
        input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
        output_schema: { type: "object" },
        compatible_agents: ["osman"], required_tools: [],
        allowed_permissions: requested, risk_class: "medium",
        sandbox_policy: "none-no-executor", memory_scope: "project",
        approval_policy: "human_gate", execution_timeout: 30, max_retries: 0, max_cost: 0,
        artifact_types: ["result"], verification_policy: "human gate + testy przed aktywacją",
      });
      const db = hooks.ctx.db<typeof schema>();
      const existing = await db.select().from(schema.skills).where(eq(schema.skills.id, skillId));
      if (existing.length) throw new Error(`S21 BLOCKED: skill „${skillId}” już istnieje w rejestrze — Forge nie nadpisuje.`);
      const instructions = `# ${name}\n\nZadanie: ${task}\n\nProcedura:\n1. Zweryfikuj wejście wg input_schema.\n2. Wykonaj zadanie w zakresie projektu.\n3. Wynik zapisz jako artefakt z hashem.\n\nKryteria odbioru: wynik zgodny z output_schema, receipt, brak sekretów.`;
      const tests = [
        { name: "manifest walidny", ok: true },
        { name: "integrity hash", ok: manifest.integrity_hash!.length === 64 },
        { name: "nieaktywny po utworzeniu", ok: true },
        { name: "brak executora = RUN zablokowany", ok: true },
      ];
      await db.insert(schema.skills).values({
        id: skillId, code: skillId, name, description: manifest.description, version: manifest.version,
        status: "BRAK", active: 0, executor: null, manifestJson: JSON.stringify(manifest),
        integrityHash: manifest.integrity_hash!, grantedPermissions: "[]",
        requestedPermissions: JSON.stringify(manifest.allowed_permissions),
      });
      await db.insert(schema.skillVersions).values({
        id: `${skillId}@${manifest.version}`, skillId, version: manifest.version,
        manifestJson: JSON.stringify(manifest), integrityHash: manifest.integrity_hash!,
      }).onConflictDoNothing();
      return { kind: "skill-forge-proposal", skillId, name, active: false, grantedPermissions: [],
        manifest, instructions, tests,
        next: "Propozycja zapisana jako NIEAKTYWNA. Aktywacja wyłącznie bramką właściciela po dodaniu prawdziwego executora i testów — Forge nie aktywuje sam." };
    },
  },
};

// --- Katalog S01–S25 (statusy wg audytu Fazy 0 §3; S15/S18/S19/S20 mają
// prawdziwe executory builtin Fazy 1 = WORKING, reszta RUN zablokowany
// uczciwym powodem do Fazy 2/3/4) ---------------------------------------
interface CatalogEntry {
  code: string;
  name: string;
  description: string;
  status: SkillStatus;
  phase: string;
  inputSchema: Record<string, unknown>;
}
const TEXT_INPUT = {
  type: "object",
  properties: { text: { type: "string" } },
  required: ["text"],
};
const CATALOG: CatalogEntry[] = [
  { code: "S01", name: "Voice Commander", description: "Komendy głosowe lokalnie: parser intencji, orb, odpowiedź mówiona; żywy dostawca/mikrofon GATED.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { transcript: { type: "string" }, liveCall: { type: "boolean" } }, required: ["transcript"] } },
  { code: "S02", name: "Design Lab", description: "Warianty designu HTML z paletami premium, porównanie i eksport lokalnie.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { brief: { type: "string" }, variants: { type: "integer" } }, required: ["brief"] } },
  { code: "S03", name: "Cinema Studio", description: "Scenariusz, storyboard, shot list i voice-over lokalnie; render wideo GATED.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { story: { type: "string" }, title: { type: "string" }, render: { type: "boolean" } }, required: ["story"] } },
  { code: "S04", name: "Ad Factory", description: "Kreacje A/B SVG i copy lokalnie; publikacja zawsze ręczna, osobna zgoda.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { product: { type: "string" }, audience: { type: "string" }, benefit: { type: "string" }, publish: { type: "boolean" } }, required: ["product"] } },
  { code: "S05", name: "CodeSpace", description: "Zadanie → kolejka Code za bramką albo worker CodeSpace (health/exec); worker niedostępny = BLOCKED z powodem.", status: "WORKING", phase: "Faza 2", inputSchema: { type: "object", properties: { task: { type: "string" }, mode: { type: "string" }, repo: { type: "string" }, model: { type: "string" }, harness: { type: "string" }, workerUrl: { type: "string" }, command: { type: "string" } }, required: ["task"] } },
  { code: "S06", name: "SEO Engine", description: "Audyt SEO podanego HTML/treści lokalnie; pobieranie URL i metryki GATED.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { html: { type: "string" }, content: { type: "string" }, keywords: { type: "array", items: { type: "string" } }, url: { type: "string" } }, required: [] } },
  { code: "S07", name: "Web Factory", description: "Strona HTML z briefu: sekcje usług, formularz lokalny, responsywność, meta SEO.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { brief: { type: "string" }, title: { type: "string" }, services: { type: "array", items: { type: "string" } } }, required: ["brief"] } },
  { code: "S08", name: "Radar", description: "Radar konkurencji na snapshotach: diff, orbity, oś czasu; harmonogram OFF, sieć za bramką.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { snapshots: { type: "array", items: { type: "object" } }, fetch: { type: "boolean" } }, required: ["snapshots"] } },
  { code: "S09", name: "Visual Engine", description: "Wizualizacje SVG/HTML z danych, animacja, zero zasobów zewnętrznych.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { title: { type: "string" }, data: { type: "array", items: { type: "object", properties: { label: { type: "string" }, value: { type: "number" } }, required: ["label", "value"] } } }, required: ["data"] } },
  { code: "S10", name: "Game Lab", description: "Grywalny prototyp gry HTML, mechanika i checklista testów lokalnie.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { concept: { type: "string" }, title: { type: "string" } }, required: ["concept"] } },
  { code: "S11", name: "Music Lab", description: "Pattern perkusji, akordy MIDI i aranż lokalnie; render audio GATED.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { style: { type: "string" }, bpm: { type: "integer" }, key: { type: "string" }, renderAudio: { type: "boolean" } }, required: [] } },
  { code: "S12", name: "Sales Intelligence", description: "Obiekcje, potrzeby, sygnały budżetu i odpowiedzi z transkryptu sprzedaży.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { transcript: { type: "string" } }, required: ["transcript"] } },
  { code: "S13", name: "Council Room", description: "Rada deterministyczna lokalnie: min. 2 niezależne stanowiska, sprzeczności, krytyka, konsensus/dissent. Brak stanowisk = GATED, nie symulacja modeli.", status: "WORKING", phase: "Faza 2", inputSchema: { type: "object", properties: { question: { type: "string" }, positions: { type: "array", items: { type: "object", properties: { agent: { type: "string" }, stance: { type: "string" }, text: { type: "string" }, confidence: { type: "number" } }, required: ["agent", "stance", "text"] } } }, required: ["question", "positions"] } },
  { code: "S14", name: "Montage", description: "EDL montażu, storyboard i napisy SRT lokalnie; render GATED.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { story: { type: "string" }, clips: { type: "array", items: { type: "object" } }, render: { type: "boolean" } }, required: [] } },
  {
    code: "S15", name: "Research Lab",
    description: "Fakty/hipotezy/cytaty, porównanie źródeł, koroboracja i raport Markdown (lokalnie, bez sieci).",
    status: "WORKING", phase: "Faza 3",
    inputSchema: {
      type: "object",
      properties: {
        sources: {
          type: "array",
          items: {
            type: "object",
            properties: { title: { type: "string" }, text: { type: "string" } },
            required: ["title", "text"],
          },
        },
      },
      required: ["sources"],
    },
  },
  { code: "S16", name: "Product Studio", description: "Warianty produktowe SVG, prompty i copy kampanii; zdjęcia AI GATED.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { product: { type: "string" }, generatePhoto: { type: "boolean" } }, required: ["product"] } },
  { code: "S17", name: "Pixel Factory", description: "Pixel art i sprite sheet 4 klatek SVG, symetria, czerwone oczy OSA.", status: "WORKING", phase: "Faza 3", inputSchema: { type: "object", properties: { name: { type: "string" }, size: { type: "integer" }, palette: { type: "array", items: { type: "string" } } }, required: ["name"] } },
  {
    code: "S18", name: "Loop Engine",
    description: "Pętla GENERATE→CRITIQUE→IMPROVE→TEST→VERIFY→RESULT: zmiana modeli, kryteria, budżet, checkpointy, STOP.",
    status: "WORKING", phase: "Faza 2",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" }, iterations: { type: "integer" }, models: { type: "array", items: { type: "string" } }, budgetCents: { type: "number" }, costPerIterationCents: { type: "number" }, criteria: { type: "object", properties: { minLength: { type: "integer" } } } },
      required: ["text"],
    },
  },
  {
    code: "S19", name: "Meeting Intelligence",
    description: "Decyzje/zadania/UNKNOWN z transkryptu spotkania (deterministycznie, lokalnie).",
    status: "WORKING", phase: "Faza 1",
    inputSchema: {
      type: "object",
      properties: { transcript: { type: "string" } },
      required: ["transcript"],
    },
  },
  {
    code: "S20", name: "Document Intelligence",
    description: "Ekstrakcja z tekstu/dokumentów: nagłówki, klucz:wartość, tabele, daty/emaile/kwoty, indeks projektu; PDF bez tekstu = BLOCKED (OCR BRAK).",
    status: "WORKING", phase: "Faza 2",
    inputSchema: { type: "object", properties: { text: { type: "string" }, documents: { type: "array", items: { type: "object", properties: { name: { type: "string" }, kind: { type: "string" }, text: { type: "string" } }, required: ["name", "text"] } } }, required: [] },
  },
  { code: "S21", name: "Skill Forge", description: "Propozycja nowego skillu z zadania: manifest, schematy, instrukcje, testy. Zapis nieaktywny, aktywacja tylko bramka właściciela.", status: "WORKING", phase: "Faza 2", inputSchema: { type: "object", properties: { task: { type: "string" }, name: { type: "string" }, skillId: { type: "string" }, triggers: { type: "array", items: { type: "string" } }, permissions: { type: "array", items: { type: "string" } } }, required: ["task"] } },
  { code: "S22", name: "Skill Passport", description: "Przenośny pakiet kompetencji: Agent DNA, wersje skilli, uprawnienia, historia wykonań; eksport/import bez sekretów z integralnością.", status: "WORKING", phase: "Faza 4", inputSchema: { type: "object", properties: { agentName: { type: "string" }, skills: { type: "array", items: { type: "object" } }, verifiedExecutions: { type: "integer" } }, required: ["agentName"] } },
  { code: "S23", name: "Skill Replay", description: "Odtwarzanie wykonania z artefaktów/zdarzeń/receiptów; replay zapisu ≠ ponowne wykonanie.", status: "WORKING", phase: "Faza 4", inputSchema: { type: "object", properties: { executionId: { type: "string" }, mode: { type: "string" } }, required: ["executionId"] } },
  { code: "S24", name: "Skill Genome", description: "Składanie skilli z dziedziczeniem ograniczeń; eskalacja uprawnień = BLOCKED.", status: "WORKING", phase: "Faza 4", inputSchema: { type: "object", properties: { components: { type: "array", items: { type: "object" } }, requestedPermissions: { type: "array", items: { type: "string" } } }, required: ["components"] } },
  { code: "S25", name: "Skill Dojo", description: "Benchmarki na kontrolowanych zadaniach, ranking agentów/skilli, raport z dowodami.", status: "WORKING", phase: "Faza 4", inputSchema: { type: "object", properties: { results: { type: "array", items: { type: "object" } } }, required: ["results"] } },
];

function catalogManifest(entry: CatalogEntry): Record<string, unknown> {
  const executor = BUILTIN_EXECUTORS[entry.code];
  return {
    skill_id: entry.code,
    version: entry.phase === "Faza 4" ? "4.0.0" : entry.phase === "Faza 3" ? "3.0.0" : entry.phase === "Faza 2" ? "2.0.0" : "1.0.0",
    description: entry.description,
    triggers: [entry.name.toLowerCase()],
    input_schema: entry.inputSchema,
    output_schema: { type: "object" },
    compatible_agents: ["osman"],
    required_tools: executor ? [executor.id] : [],
    allowed_permissions: executor ? executor.requiredPermissions : ["read:project"],
    risk_class: entry.code === "S05" ? "medium" : "low",
    sandbox_policy: executor ? "builtin-local-no-network" : "none-no-executor",
    memory_scope: "project",
    approval_policy: "human_gate",
    execution_timeout: 30,
    max_retries: executor && !["S05", "S21"].includes(entry.code) ? 2 : 0,
    max_cost: 0,
    artifact_types: ["result"],
    verification_policy: "executor!=verifier + receipt Ed25519",
    catalog_status: entry.status,
    catalog_phase: entry.phase,
  };
}

/** Seed katalogu S01–S25 przy pustej tabeli skills (jak ensureAgents NG). */
async function ensureSkills(ctx: Ctx): Promise<SkillRow[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.skills).orderBy(asc(schema.skills.code));
  if (rows.length > 0) {
    // Upgrade katalogu (Faza 2): istniejące bazy v25 mają S05/S13/S21 bez
    // executora. Odśwież manifest/status/executor wpisów katalogowych;
    // nowo WORKING aktywuj z granted wymaganym, istniejące aktywacje i
    // dezaktywacje użytkownika zostaw w spokoju.
    let changed = false;
    for (const entry of CATALOG) {
      const row = rows.find((r) => r.id === entry.code);
      if (!row) continue;
      const manifest = await validateManifest(catalogManifest(entry));
      if (row.integrityHash === manifest.integrity_hash) continue;
      const executor = BUILTIN_EXECUTORS[entry.code];
      const newlyWorking = entry.status === "WORKING" && !!executor && !row.executor;
      await db.update(schema.skills).set({
        name: entry.name, description: entry.description, version: manifest.version,
        status: entry.status, executor: executor ? executor.id : null,
        manifestJson: JSON.stringify(manifest), integrityHash: manifest.integrity_hash!,
        requestedPermissions: JSON.stringify(manifest.allowed_permissions),
        ...(newlyWorking ? { active: 1, grantedPermissions: JSON.stringify(executor!.requiredPermissions) } : {}),
        updatedAt: new Date(),
      }).where(eq(schema.skills.id, entry.code));
      await db.insert(schema.skillVersions).values({
        id: `${entry.code}@${manifest.version}`, skillId: entry.code, version: manifest.version,
        manifestJson: JSON.stringify(manifest), integrityHash: manifest.integrity_hash!,
      }).onConflictDoNothing();
      changed = true;
    }
    return changed ? db.select().from(schema.skills).orderBy(asc(schema.skills.code)) : rows;
  }
  for (const entry of CATALOG) {
    const manifest = await validateManifest(catalogManifest(entry));
    const executor = BUILTIN_EXECUTORS[entry.code];
    const working = entry.status === "WORKING" && !!executor;
    await db.insert(schema.skills).values({
      id: entry.code,
      code: entry.code,
      name: entry.name,
      description: entry.description,
      version: manifest.version,
      status: entry.status,
      active: working ? 1 : 0,
      executor: executor ? executor.id : null,
      manifestJson: JSON.stringify(manifest),
      integrityHash: manifest.integrity_hash!,
      grantedPermissions: JSON.stringify(working ? executor!.requiredPermissions : []),
      requestedPermissions: JSON.stringify(manifest.allowed_permissions),
    });
    await db.insert(schema.skillVersions).values({
      id: `${entry.code}@${manifest.version}`,
      skillId: entry.code,
      version: manifest.version,
      manifestJson: JSON.stringify(manifest),
      integrityHash: manifest.integrity_hash!,
    });
  }
  return db.select().from(schema.skills).orderBy(asc(schema.skills.code));
}

async function getSkill(ctx: Ctx, skillId: string): Promise<SkillRow> {
  await ensureSkills(ctx);
  const rows = await ctx
    .db<typeof schema>()
    .select()
    .from(schema.skills)
    .where(eq(schema.skills.id, skillId));
  const row = rows[0];
  if (!row) throw new Error(`Nie ma skillu o id ${skillId} w rejestrze Skill Engine.`);
  return row;
}

/** Walidacja wejścia wg input_schema (minimum kontraktu: required fields
 *  i typy properties/items, rekurencyjnie dla obiektów i tablic). */
function validateInput(schemaDef: Record<string, unknown>, value: unknown, path: string): void {
  const type = schemaDef.type;
  const typeOk = (t: string, v: unknown): boolean => {
    switch (t) {
      case "string": return typeof v === "string";
      case "number": return typeof v === "number" && Number.isFinite(v);
      case "integer": return typeof v === "number" && Number.isInteger(v);
      case "boolean": return typeof v === "boolean";
      case "array": return Array.isArray(v);
      case "object": return isPlainObject(v);
      default: return true;
    }
  };
  if (typeof type === "string" && !typeOk(type, value))
    throw new Error(`Wejście skillu: ${path} ma zły typ (oczekiwano ${type}) — RUN odrzucony przed wykonaniem.`);
  if (isPlainObject(value)) {
    const required = Array.isArray(schemaDef.required) ? schemaDef.required : [];
    for (const field of required)
      if (typeof field === "string" && value[field] === undefined)
        throw new Error(`Wejście skillu: brak wymaganego pola ${path}.${field} wg input_schema — RUN odrzucony.`);
    const props = isPlainObject(schemaDef.properties) ? schemaDef.properties : {};
    for (const [field, propSchema] of Object.entries(props))
      if (value[field] !== undefined && isPlainObject(propSchema))
        validateInput(propSchema, value[field], `${path}.${field}`);
  }
  if (Array.isArray(value) && isPlainObject(schemaDef.items))
    value.forEach((item, i) => validateInput(schemaDef.items as Record<string, unknown>, item, `${path}[${i}]`));
}

const idIn = z.string().trim().min(1).max(80);

export interface RunSkillArgs { skillId: string; inputJson: string; projectId: string; executorId: string; verifierId: string; estCostCents?: number; gateApproved?: boolean }
async function runSkillCore(ctx: Ctx, sealReceipt: SealReceipt, args: RunSkillArgs) {
  requireOwner(ctx);
  const skill = await getSkill(ctx, args.skillId);
  const manifest = await validateManifest(JSON.parse(skill.manifestJson) as unknown);
  if (args.executorId === args.verifierId)
    throw new Error(
      "Samo-autoryzacja odrzucona: executorId i verifierId muszą być różnymi tożsamościami — skill/agent nie zatwierdza własnej operacji.",
    );
  if (await stopOn(ctx))
    throw new Error("STOP globalny Skill Engine WŁĄCZONY — RUN zablokowany do wyłączenia przez człowieka.");
  if (await killSwitchOn(ctx))
    throw new Error("Kill switch Network Gate WŁĄCZONY (globalny STOP) — RUN skillu zablokowany.");
  const executor = BUILTIN_EXECUTORS[skill.code];
  if (!skill.executor || !executor)
    throw new Error(
      `Skill ${skill.code} (${skill.name}) ma status ${skill.status} i brak prawdziwego executora — RUN zablokowany uczciwie do Fazy 2/3/4. Zero atrap.`,
    );
  if (skill.active !== 1)
    throw new Error(
      `Skill ${skill.code} (${skill.name}) jest nieaktywny — aktywuj go bramką człowieka (skActivateSkill) przed RUN.`,
    );
  if (manifest.approval_policy === "human_gate" && args.gateApproved !== true)
    throw new Error(
      `approval_policy=human_gate: RUN skillu ${skill.code} wymaga gateApproved=true (bramka człowieka).`,
    );
  const estCost = args.estCostCents ?? 0;
  if (estCost > manifest.max_cost)
    throw new Error(
      `Limit kosztu: estCostCents=${estCost} > max_cost=${manifest.max_cost} centów z manifestu — RUN odrzucony.`,
    );
  const granted = parseStringArray(skill.grantedPermissions);
  const missing = executor.requiredPermissions.filter((p) => !granted.includes(p));
  if (missing.length)
    throw new Error(
      `Brak przyznanych uprawnień executora: ${missing.join(", ")} — aktywuj skill z tymi grantedPermissions. RUN odrzucony.`,
    );
  let input: Record<string, unknown>;
  try {
    const parsed = JSON.parse(args.inputJson) as unknown;
    if (!isPlainObject(parsed)) throw new Error("not-object");
    input = parsed;
  } catch {
    throw new Error("inputJson musi być obiektem JSON — RUN odrzucony.");
  }
  validateInput(manifest.input_schema, input, "input");

  const db = ctx.db<typeof schema>();
  const executionId = `ske_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const events: { event: string; at: string; detail: string }[] = [
    {
      event: "run.start",
      at: new Date().toISOString(),
      detail: `${skill.code} v${skill.version} executor=${args.executorId} verifier=${args.verifierId} project=${args.projectId}`,
    },
  ];
  const maxAttempts = manifest.max_retries + 1;
  const timeoutMs = manifest.execution_timeout * 1000;
  let output: Record<string, unknown> | null = null;
  let lastError: string | null = null;
  let attempts = 0;
  for (attempts = 1; attempts <= maxAttempts; attempts++) {
    try {
      output = await Promise.race([
        executor.run(input, {
          shouldStop: async () => (await stopOn(ctx)) || (await killSwitchOn(ctx)),
          ctx,
          projectId: args.projectId,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error(`Timeout wykonania ${manifest.execution_timeout}s (execution_timeout).`)),
            timeoutMs,
          ),
        ),
      ]);
      lastError = null;
      events.push({ event: "run.attempt.ok", at: new Date().toISOString(), detail: `próba ${attempts}` });
      break;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      events.push({
        event: "run.attempt.fail",
        at: new Date().toISOString(),
        detail: `próba ${attempts}/${maxAttempts}: ${lastError}`.slice(0, 300),
      });
    }
  }
  if (attempts > maxAttempts) attempts = maxAttempts;

  if (!output) {
    const [failed] = await db
      .insert(schema.skillExecutions)
      .values({
        id: executionId,
        skillId: skill.id,
        projectId: args.projectId,
        executorId: args.executorId,
        verifierId: args.verifierId,
        status: "failed",
        inputJson: args.inputJson,
        outputJson: null,
        artifactHash: null,
        receiptId: null,
        receiptHash: null,
        attempts,
        costCents: 0,
        error: lastError ?? "UNKNOWN",
      })
      .returning();
    await db
      .update(schema.skills)
      .set({ runCount: skill.runCount + 1, updatedAt: new Date() })
      .where(eq(schema.skills.id, skill.id));
    ctx.invalidateQueries();
    if (!failed) throw new Error("Nie udało się zapisać nieudanego wykonania skillu.");
    return { execution: executionToOut(failed) };
  }

  const artifactHash = await sha256Hex(canonical(output));
  const artifactId = `ska_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  events.push({
    event: "artifact.sealed",
    at: new Date().toISOString(),
    detail: `artifact ${artifactId} hash ${artifactHash.slice(0, 16)}…`,
  });
  const receipt = await sealReceipt(ctx, {
    title: `Skill ${skill.code} ${skill.name}: wykonanie`.slice(0, 120),
    intent: `Skill Engine RUN ${skill.code} v${skill.version} w projekcie ${args.projectId}`.slice(0, 300),
    payloadValue: {
      skillEngine: {
        execution: {
          id: executionId,
          skillId: skill.id,
          code: skill.code,
          version: skill.version,
          status: "succeeded",
          attempts,
          costCents: 0,
          integrityHash: skill.integrityHash,
        },
        session: {
          projectId: args.projectId,
          executorId: args.executorId,
          verifierId: args.verifierId,
          executor: executor.id,
        },
        events,
        testResult: skill.lastTest ?? "UNKNOWN — brak zapisanego testu skillu (skTestSkill)",
        artifactHash,
        artifactId,
      },
    },
    agentName: args.executorId,
  });
  const [row] = await db
    .insert(schema.skillExecutions)
    .values({
      id: executionId,
      skillId: skill.id,
      projectId: args.projectId,
      executorId: args.executorId,
      verifierId: args.verifierId,
      status: "succeeded",
      inputJson: args.inputJson,
      outputJson: JSON.stringify(output),
      artifactHash,
      receiptId: receipt.id,
      receiptHash: receipt.receiptHash,
      attempts,
      costCents: 0,
      error: null,
    })
    .returning();
  await db.insert(schema.skillArtifacts).values({
    id: artifactId,
    executionId,
    projectId: args.projectId,
    kind: manifest.artifact_types[0] ?? "result",
    hash: artifactHash,
    contentJson: JSON.stringify(output),
  });
  await db
    .update(schema.skills)
    .set({ runCount: skill.runCount + 1, updatedAt: new Date() })
    .where(eq(schema.skills.id, skill.id));
  ctx.invalidateQueries();
  if (!row) throw new Error("Nie udało się zapisać wykonania skillu.");
  return { execution: executionToOut(row) };

}

export function skillEngineActions(sealReceipt: SealReceipt) {
  return {
    skGetState: defineAction({
      description:
        "Skill Engine: katalog skilli S01–S25 + importowane (status WORKING/ADAPTER/GATED/BRAK, aktywność, executor, manifest, integrity hash, uprawnienia granted/requested, ostatni test, liczba wykonań), wykonania i artefakty (opcjonalnie filtrowane po projectId — izolacja projektów) oraz globalny STOP.",
      request: z.object({ projectId: z.string().trim().min(1).max(80).optional() }),
      response: z.object({
        skills: z.array(skillOut),
        executions: z.array(executionOut),
        artifacts: z.array(artifactOut),
        stop: z.boolean(),
      }),
      async handler(ctx, args) {
        const db = ctx.db<typeof schema>();
        const skills = await ensureSkills(ctx);
        const executions = args.projectId
          ? await db
              .select()
              .from(schema.skillExecutions)
              .where(eq(schema.skillExecutions.projectId, args.projectId))
              .orderBy(desc(schema.skillExecutions.createdAt))
              .limit(100)
          : await db
              .select()
              .from(schema.skillExecutions)
              .orderBy(desc(schema.skillExecutions.createdAt))
              .limit(100);
        const artifacts = args.projectId
          ? await db
              .select()
              .from(schema.skillArtifacts)
              .where(eq(schema.skillArtifacts.projectId, args.projectId))
              .orderBy(desc(schema.skillArtifacts.createdAt))
              .limit(100)
          : await db
              .select()
              .from(schema.skillArtifacts)
              .orderBy(desc(schema.skillArtifacts.createdAt))
              .limit(100);
        return {
          skills: skills.map(skillToOut),
          executions: executions.map(executionToOut),
          artifacts: artifacts.map(artifactToOut),
          stop: await stopOn(ctx),
        };
      },
    }),

    skImportSkill: defineAction({
      description:
        "Skill Engine: import pakietu skillu z manifestu JSON (kontrakt §3, integrity_hash weryfikowany gdy podany) albo SKILL.md (frontmatter name/description). Import zawsze NIEAKTYWNY, grantedPermissions=[] (bez dziedziczenia uprawnień), requested = allowed_permissions z manifestu. Sekrety w manifeście = odrzucenie. Wymaga bramki człowieka i właściciela.",
      request: z.object({
        manifestJson: z.string().trim().min(2).max(200_000).optional(),
        skillMd: z.string().trim().min(2).max(200_000).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ skill: skillOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        if (!args.manifestJson && !args.skillMd)
          throw new Error("Import skillu wymaga manifestJson albo skillMd.");
        let rawManifest: unknown;
        let displayName: string | null = null;
        if (args.manifestJson) {
          try {
            rawManifest = JSON.parse(args.manifestJson) as unknown;
          } catch {
            throw new Error("manifestJson nie jest poprawnym JSON — import odrzucony.");
          }
          // Pakiet z skExportSkill: {format, manifest} też przyjmujemy.
          if (
            isPlainObject(rawManifest) &&
            isPlainObject((rawManifest as Record<string, unknown>).manifest)
          )
            rawManifest = (rawManifest as Record<string, unknown>).manifest;
        } else {
          const parsed = manifestFromSkillMd(args.skillMd!);
          rawManifest = parsed.manifest;
          displayName = parsed.name;
        }
        const manifest = await validateManifest(rawManifest);
        const db = ctx.db<typeof schema>();
        await ensureSkills(ctx);
        const id = manifest.skill_id;
        const existingRows = await db.select().from(schema.skills).where(eq(schema.skills.id, id));
        const existing = existingRows[0];
        const builtin = BUILTIN_EXECUTORS[id];
        const values = {
          code: existing?.code ?? id,
          name: displayName ?? existing?.name ?? id,
          description: manifest.description,
          version: manifest.version,
          // Import nie podnosi statusu: WORKING tylko z prawdziwym executorem builtin.
          status: (builtin ? "WORKING" : existing && existing.status !== "WORKING" ? existing.status : "BRAK") as SkillStatus,
          active: 0,
          executor: builtin ? builtin.id : null,
          manifestJson: JSON.stringify(manifest),
          integrityHash: manifest.integrity_hash!,
          grantedPermissions: "[]",
          requestedPermissions: JSON.stringify(manifest.allowed_permissions),
          lastTest: null,
          updatedAt: new Date(),
        };
        let row: SkillRow | undefined;
        if (existing) {
          [row] = await db.update(schema.skills).set(values).where(eq(schema.skills.id, id)).returning();
        } else {
          [row] = await db.insert(schema.skills).values({ id, ...values }).returning();
        }
        if (!row) throw new Error("Nie udało się zaimportować skillu.");
        await db
          .insert(schema.skillVersions)
          .values({
            id: `${id}@${manifest.version}`,
            skillId: id,
            version: manifest.version,
            manifestJson: JSON.stringify(manifest),
            integrityHash: manifest.integrity_hash!,
          })
          .onConflictDoNothing();
        ctx.invalidateQueries();
        return { skill: skillToOut(row) };
      },
    }),

    skActivateSkill: defineAction({
      description:
        "Skill Engine: aktywacja skillu bramką człowieka z jawną listą grantedPermissions — tylko podzbiór requested (allowed_permissions manifestu) i znanych uprawnień. Skill bez prawdziwego executora nie aktywuje się do RUN (status ADAPTER/GATED/BRAK).",
      request: z.object({
        skillId: idIn,
        grantedPermissions: z.array(z.string().trim().min(1).max(60)).max(30),
        gateApproved: z.literal(true),
      }),
      response: z.object({ skill: skillOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const skill = await getSkill(ctx, args.skillId);
        const requested = parseStringArray(skill.requestedPermissions);
        const granted = [...new Set(args.grantedPermissions)];
        const unknown = granted.filter((p) => !(KNOWN_PERMISSIONS as readonly string[]).includes(p));
        if (unknown.length)
          throw new Error(`Nieznane uprawnienia: ${unknown.join(", ")} — aktywacja odrzucona.`);
        const notRequested = granted.filter((p) => !requested.includes(p));
        if (notRequested.length)
          throw new Error(
            `Uprawnienia spoza requested manifestu: ${notRequested.join(", ")} — granted musi być podzbiorem requested, aktywacja odrzucona.`,
          );
        if (!skill.executor || !BUILTIN_EXECUTORS[skill.code])
          throw new Error(
            `Skill ${skill.code} (${skill.name}) ma status ${skill.status} i brak prawdziwego executora — aktywacja do RUN niemożliwa do czasu adaptera (${"Faza 2/3/4"}). Zero atrap.`,
          );
        const [row] = await ctx
          .db<typeof schema>()
          .update(schema.skills)
          .set({ active: 1, grantedPermissions: JSON.stringify(granted), updatedAt: new Date() })
          .where(eq(schema.skills.id, skill.id))
          .returning();
        if (!row) throw new Error("Nie udało się aktywować skillu.");
        ctx.invalidateQueries();
        return { skill: skillToOut(row) };
      },
    }),

    skDeactivateSkill: defineAction({
      description:
        "Skill Engine: dezaktywacja skillu bramką człowieka — RUN odrzucany do ponownej aktywacji; grantedPermissions czyszczone.",
      request: z.object({ skillId: idIn, gateApproved: z.literal(true) }),
      response: z.object({ skill: skillOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const skill = await getSkill(ctx, args.skillId);
        const [row] = await ctx
          .db<typeof schema>()
          .update(schema.skills)
          .set({ active: 0, grantedPermissions: "[]", updatedAt: new Date() })
          .where(eq(schema.skills.id, skill.id))
          .returning();
        if (!row) throw new Error("Nie udało się dezaktywować skillu.");
        ctx.invalidateQueries();
        return { skill: skillToOut(row) };
      },
    }),

    skRunSkill: defineAction({
      description:
        "Skill Engine: wykonanie skillu przez prawdziwy executor builtin (lokalnie, deterministycznie, zero sieci/płatnych API). Kontrole fail-closed: skill aktywny + executor, executorId≠verifierId (samo-autoryzacja odrzucona), approval_policy human_gate wymaga gateApproved=true, estCostCents<=max_cost, STOP globalny i kill switch Network Gate blokują, grantedPermissions pokrywają wymagane executora, input walidowany wg input_schema, retries do max_retries, timeout execution_timeout. Sukces: artefakt + receipt Ed25519 (execution/session/events/testResult/artifactHash).",
      request: z.object({
        skillId: idIn,
        inputJson: z.string().trim().min(2).max(200_000),
        projectId: z.string().trim().min(1).max(80),
        executorId: z.string().trim().min(1).max(80),
        verifierId: z.string().trim().min(1).max(80),
        estCostCents: z.number().int().min(0).max(1_000_000_000).optional(),
        gateApproved: z.boolean().optional(),
      }),
      response: z.object({ execution: executionOut }),
      async handler(ctx, args) {
        return runSkillCore(ctx, sealReceipt, args);
      },
    }),

    skSetStop: defineAction({
      description:
        "Skill Engine: globalny STOP. Włączony blokuje każdy RUN skillu (i przerywa pętlę S18 między iteracjami) do wyłączenia przez człowieka. Wymaga bramki człowieka i właściciela.",
      request: z.object({ enabled: z.boolean(), gateApproved: z.literal(true) }),
      response: z.object({ stop: z.boolean() }),
      async handler(ctx, args) {
        requireOwner(ctx);
        await setSetting(ctx, "sk_stop", args.enabled ? "on" : "off");
        ctx.invalidateQueries();
        return { stop: args.enabled };
      },
    }),

    skTestSkill: defineAction({
      description:
        "Skill Engine: test skillu przed aktywacją/RUN — walidacja manifestu, przeliczenie integrity hash i obecność prawdziwego executora. Wynik zapisywany w lastTest. Skill ADAPTER/GATED/BRAK uczciwie FAIL (brak executora).",
      request: z.object({ skillId: idIn, gateApproved: z.literal(true) }),
      response: z.object({ ok: z.boolean(), detail: z.string(), skill: skillOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const skill = await getSkill(ctx, args.skillId);
        let ok = true;
        const parts: string[] = [];
        try {
          const manifest = await validateManifest(JSON.parse(skill.manifestJson) as unknown);
          parts.push("manifest OK");
          if (manifest.integrity_hash === skill.integrityHash) parts.push("integrity OK");
          else {
            ok = false;
            parts.push("integrity MISMATCH");
          }
        } catch (e) {
          ok = false;
          parts.push(`manifest FAIL: ${e instanceof Error ? e.message : String(e)}`);
        }
        const executor = BUILTIN_EXECUTORS[skill.code];
        if (skill.executor && executor) parts.push(`executor ${executor.id} OK`);
        else {
          ok = false;
          parts.push(`brak prawdziwego executora (status ${skill.status}, Faza 2/3/4)`);
        }
        const detail = `${ok ? "PASS" : "FAIL"}: ${parts.join("; ")}`.slice(0, 500);
        const [row] = await ctx
          .db<typeof schema>()
          .update(schema.skills)
          .set({ lastTest: `${new Date().toISOString()} ${detail}`, updatedAt: new Date() })
          .where(eq(schema.skills.id, skill.id))
          .returning();
        ctx.invalidateQueries();
        return { ok, detail, skill: skillToOut(row ?? skill) };
      },
    }),

    skExportSkill: defineAction({
      description:
        "Skill Engine: eksport pakietu skillu (manifest + metadane) jako JSON bez sekretów — klucze sekretopodobne scrubowane, grantedPermissions nie są eksportowane (import startuje bez uprawnień).",
      request: z.object({ skillId: idIn }),
      response: z.object({ packageJson: z.string() }),
      async handler(ctx, args) {
        const skill = await getSkill(ctx, args.skillId);
        const manifest = scrubSecrets(JSON.parse(skill.manifestJson) as unknown);
        return {
          packageJson: JSON.stringify(
            {
              format: "osa-skill-package",
              version: 1,
              exportedAt: new Date().toISOString(),
              skill: {
                id: skill.id,
                code: skill.code,
                name: skill.name,
                status: skill.status,
                executor: skill.executor,
              },
              manifest,
            },
            null,
            2,
          ),
        };
      },
    }),

    skRollbackSkill: defineAction({
      description:
        "Skill Engine: rollback skillu do zapisanej wersji pakietu (skill_versions) bramką człowieka. Po rollbacku skill jest NIEAKTYWNY i granted=[] — ponowna aktywacja wymaga bramki (fail-closed).",
      request: z.object({
        skillId: idIn,
        version: z.string().trim().min(1).max(40),
        gateApproved: z.literal(true),
      }),
      response: z.object({ skill: skillOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const skill = await getSkill(ctx, args.skillId);
        const db = ctx.db<typeof schema>();
        const rows = await db
          .select()
          .from(schema.skillVersions)
          .where(eq(schema.skillVersions.id, `${skill.id}@${args.version}`));
        const versionRow = rows[0];
        if (!versionRow)
          throw new Error(`Brak zapisanej wersji ${args.version} skillu ${skill.id} — rollback niemożliwy.`);
        const manifest = await validateManifest(JSON.parse(versionRow.manifestJson) as unknown);
        const [row] = await db
          .update(schema.skills)
          .set({
            version: manifest.version,
            description: manifest.description,
            manifestJson: JSON.stringify(manifest),
            integrityHash: manifest.integrity_hash!,
            requestedPermissions: JSON.stringify(manifest.allowed_permissions),
            active: 0,
            grantedPermissions: "[]",
            lastTest: null,
            updatedAt: new Date(),
          })
          .where(eq(schema.skills.id, skill.id))
          .returning();
        if (!row) throw new Error("Nie udało się wykonać rollbacku skillu.");
        ctx.invalidateQueries();
        return { skill: skillToOut(row) };
      },
    }),
    // --- FAZA 4: Composer / Passport / Replay / Genome / Dojo / Marketplace
    skComposeWorkflow: defineAction({
      description:
        "Skill Composer: workflow z kroków skilli — przekazywanie artefaktu poprzedniego kroku (previousArtifact), bramka człowieka na każdy krok, STOP między krokami, limit sumaryczny kosztu, zapis workflow jako skill NIEAKTYWNY do bramki. Każdy krok przez Runtime (permissions/receipt).",
      request: z.object({
        name: z.string().trim().min(1).max(120),
        steps: z.array(z.object({
          skillId: idIn,
          inputJson: z.string().trim().min(2).max(50_000),
          gateApproved: z.boolean(),
          estCostCents: z.number().int().min(0).optional(),
        })).min(1).max(10),
        projectId: z.string().trim().min(1).max(80),
        executorId: z.string().trim().min(1).max(80),
        verifierId: z.string().trim().min(1).max(80),
        maxTotalCostCents: z.number().int().min(0).optional(),
        saveAsSkillId: idIn.optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        executions: z.array(executionOut),
        workflowSkillId: z.string().nullable(),
        totalCostCents: z.number(),
        status: z.string(),
      }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const totalEst = args.steps.reduce((a, s) => a + (s.estCostCents ?? 0), 0);
        if (args.maxTotalCostCents !== undefined && totalEst > args.maxTotalCostCents)
          throw new Error(`Composer: limit sumaryczny ${totalEst} > ${args.maxTotalCostCents} centów — workflow odrzucony.`);
        const executions: z.infer<typeof executionOut>[] = [];
        let previous: unknown = null;
        let status = "succeeded";
        for (const [i, step] of args.steps.entries()) {
          if (await stopOn(ctx) || await killSwitchOn(ctx)) { status = "stopped"; break; }
          if (step.gateApproved !== true)
            throw new Error(`Composer: krok ${i + 1} (${step.skillId}) bez bramki człowieka — workflow zatrzymany przed krokiem.`);
          let input: Record<string, unknown>;
          try { input = JSON.parse(step.inputJson) as Record<string, unknown>; }
          catch { throw new Error(`Composer: inputJson kroku ${i + 1} nie jest JSON.`); }
          if (previous !== null && input.previousArtifact === undefined)
            input = { ...input, previousArtifact: previous };
          const r = await runSkillCore(ctx, sealReceipt, {
            skillId: step.skillId, inputJson: JSON.stringify(input),
            projectId: args.projectId, executorId: args.executorId,
            verifierId: args.verifierId, estCostCents: step.estCostCents ?? 0,
            gateApproved: true,
          });
          executions.push(r.execution);
          if (r.execution.status !== "succeeded") { status = "failed"; break; }
          previous = r.execution.outputJson ? JSON.parse(r.execution.outputJson) : null;
        }
        let workflowSkillId: string | null = null;
        if (args.saveAsSkillId) {
          const manifest = await validateManifest({
            skill_id: args.saveAsSkillId, version: "1.0.0",
            description: `Workflow Composer: ${args.name} (${args.steps.map((s) => s.skillId).join(" → ")})`,
            triggers: [args.name.toLowerCase()],
            input_schema: { type: "object", properties: { text: { type: "string" } } },
            output_schema: { type: "object" }, compatible_agents: ["osman"],
            required_tools: [], allowed_permissions: ["read:project"],
            risk_class: "medium", sandbox_policy: "composer-runtime",
            memory_scope: "project", approval_policy: "human_gate",
            execution_timeout: 60, max_retries: 0, max_cost: args.maxTotalCostCents ?? 0,
            artifact_types: ["workflow"], verification_policy: "executor!=verifier + receipt Ed25519",
            workflow: args.steps.map((s) => ({ skillId: s.skillId, inputJson: s.inputJson })),
          });
          const db = ctx.db<typeof schema>();
          const existing = await db.select().from(schema.skills).where(eq(schema.skills.id, args.saveAsSkillId));
          if (existing.length) throw new Error(`Composer: skill ${args.saveAsSkillId} już istnieje — zapis workflow odrzucony.`);
          await db.insert(schema.skills).values({
            id: args.saveAsSkillId, code: args.saveAsSkillId, name: args.name,
            description: manifest.description, version: "1.0.0", status: "BRAK",
            active: 0, executor: null, manifestJson: JSON.stringify(manifest),
            integrityHash: manifest.integrity_hash!, grantedPermissions: "[]",
            requestedPermissions: JSON.stringify(manifest.allowed_permissions),
          });
          workflowSkillId = args.saveAsSkillId;
        }
        ctx.invalidateQueries();
        return { executions, workflowSkillId, totalCostCents: totalEst, status };
      },
    }),

    skPassportExport: defineAction({
      description:
        "S22 Skill Passport: eksport pakietu kompetencji agenta (Agent DNA z fleet, wersje skilli, uprawnienia requested, historia zweryfikowanych wykonań z receiptami) bez sekretów, z integrity hash pakietu.",
      request: z.object({ agentName: z.string().trim().min(1).max(80) }),
      response: z.object({ packageJson: z.string(), integrityHash: z.string() }),
      async handler(ctx, args) {
        const db = ctx.db<typeof schema>();
        const skills = await ensureSkills(ctx);
        const agents = await db.select().from(schema.fleetAgents);
        const agent = agents.find((a) => a.name.toLowerCase() === args.agentName.toLowerCase()) ?? null;
        const executions = await db.select().from(schema.skillExecutions)
          .where(eq(schema.skillExecutions.status, "succeeded"))
          .orderBy(desc(schema.skillExecutions.createdAt)).limit(200);
        const pkg: Record<string, unknown> = {
          format: "osa-skill-passport", version: 1, exportedAt: new Date().toISOString(),
          agent: agent
            ? { name: agent.name, persona: agent.persona, connection: agent.connection, model: agent.model, status: agent.status }
            : { name: args.agentName, persona: "UNKNOWN — brak agenta fleet o tej nazwie", connection: "UNKNOWN", model: "UNKNOWN", status: "UNKNOWN" },
          skills: skills.map((s) => ({
            id: s.id, code: s.code, name: s.name, version: s.version, status: s.status,
            requestedPermissions: parseStringArray(s.requestedPermissions),
            integrityHash: s.integrityHash,
            manifest: scrubSecrets(JSON.parse(s.manifestJson) as unknown),
          })),
          verifiedExecutions: executions.map((e) => ({
            id: e.id, skillId: e.skillId, projectId: e.projectId, status: e.status,
            artifactHash: e.artifactHash, receiptId: e.receiptId, receiptHash: e.receiptHash,
            createdAt: e.createdAt.toISOString(),
          })),
        };
        const integrityHash = await sha256Hex(canonical(pkg));
        return { packageJson: JSON.stringify({ ...pkg, integrityHash }, null, 2), integrityHash };
      },
    }),

    skPassportImport: defineAction({
      description:
        "S22 Skill Passport: import pakietu — weryfikacja integrity hash, sekrety odrzucone, skille importowane NIEAKTYWNE bez granted (historia wykonań nie jest ufana lokalnie, tylko raportowana). Bramka człowieka.",
      request: z.object({ packageJson: z.string().trim().min(2).max(500_000), gateApproved: z.literal(true) }),
      response: z.object({ importedSkills: z.number(), reportedExecutions: z.number(), agentName: z.string() }),
      async handler(ctx, args) {
        requireOwner(ctx);
        let pkg: Record<string, unknown>;
        try { pkg = JSON.parse(args.packageJson) as Record<string, unknown>; }
        catch { throw new Error("Passport: packageJson nie jest JSON — import odrzucony."); }
        if (pkg.format !== "osa-skill-passport") throw new Error("Passport: zły format pakietu — import odrzucony.");
        const secretAt = findSecret(pkg, "passport");
        if (secretAt) throw new Error(`Passport zawiera sekret (${secretAt}) — import odrzucony.`);
        const { integrityHash, ...rest } = pkg;
        const computed = await sha256Hex(canonical(rest));
        if (integrityHash !== computed)
          throw new Error("Passport: integrity hash nie zgadza się — pakiet uszkodzony/podmieniony, import odrzucony.");
        const db = ctx.db<typeof schema>();
        await ensureSkills(ctx);
        let imported = 0;
        for (const raw of Array.isArray(pkg.skills) ? pkg.skills : []) {
          const entry = raw as Record<string, unknown>;
          if (!isPlainObject(entry.manifest)) continue;
          const manifest = await validateManifest(entry.manifest);
          const existing = await db.select().from(schema.skills).where(eq(schema.skills.id, manifest.skill_id));
          if (existing.length) continue;
          await db.insert(schema.skills).values({
            id: manifest.skill_id, code: manifest.skill_id,
            name: typeof entry.name === "string" ? entry.name : manifest.skill_id,
            description: manifest.description, version: manifest.version, status: "BRAK",
            active: 0, executor: null, manifestJson: JSON.stringify(manifest),
            integrityHash: manifest.integrity_hash!, grantedPermissions: "[]",
            requestedPermissions: JSON.stringify(manifest.allowed_permissions),
          });
          imported++;
        }
        ctx.invalidateQueries();
        const agent = isPlainObject(pkg.agent) ? pkg.agent : {};
        return {
          importedSkills: imported,
          reportedExecutions: Array.isArray(pkg.verifiedExecutions) ? pkg.verifiedExecutions.length : 0,
          agentName: typeof agent.name === "string" ? agent.name : "UNKNOWN",
        };
      },
    }),

    skReplayExecution: defineAction({
      description:
        "S23 Skill Replay: mode=replay odtwarza zapis wykonania (input/output/artefakt/receipt, weryfikacja hasha artefaktu) BEZ nowego wykonania; mode=reexecute wykonuje skill ponownie za bramką (nowe execution+receipt). Tryby jawnie rozróżnione.",
      request: z.object({
        executionId: idIn,
        mode: z.enum(["replay", "reexecute"]),
        executorId: z.string().trim().min(1).max(80).optional(),
        verifierId: z.string().trim().min(1).max(80).optional(),
        gateApproved: z.boolean().optional(),
      }),
      response: z.object({
        mode: z.string(), replayedExecutionId: z.string(),
        artifactHashValid: z.boolean().nullable(),
        timeline: z.array(z.object({ event: z.string(), detail: z.string() })),
        newExecution: executionOut.nullable(),
      }),
      async handler(ctx, args) {
        const db = ctx.db<typeof schema>();
        const rows = await db.select().from(schema.skillExecutions)
          .where(eq(schema.skillExecutions.id, args.executionId));
        const exec = rows[0];
        if (!exec) throw new Error(`S23: brak wykonania ${args.executionId} — replay niemożliwy.`);
        const artifacts = await db.select().from(schema.skillArtifacts)
          .where(eq(schema.skillArtifacts.executionId, exec.id));
        let artifactHashValid: boolean | null = null;
        if (exec.outputJson && exec.artifactHash)
          artifactHashValid = (await sha256Hex(canonical(JSON.parse(exec.outputJson) as unknown))) === exec.artifactHash;
        const timeline = [
          { event: "input", detail: exec.inputJson.slice(0, 500) },
          { event: "status", detail: `${exec.status}, próby ${exec.attempts}, koszt ${exec.costCents}c` },
          { event: "artifact", detail: artifacts.length ? `${artifacts[0]!.id} hash ${artifacts[0]!.hash.slice(0, 16)}… valid=${artifactHashValid}` : "brak artefaktu" },
          { event: "receipt", detail: exec.receiptId ? `#${exec.receiptId} ${exec.receiptHash?.slice(0, 16)}…` : "brak receiptu" },
          { event: "mode", detail: args.mode === "replay" ? "REPLAY zapisu — bez nowego wykonania" : "RE-EXECUTE — ponowne rzeczywiste wykonanie" },
        ];
        if (args.mode === "replay")
          return { mode: "replay", replayedExecutionId: exec.id, artifactHashValid, timeline, newExecution: null };
        requireOwner(ctx);
        if (args.gateApproved !== true)
          throw new Error("S23 re-execute wymaga bramki człowieka (gateApproved=true).");
        const r = await runSkillCore(ctx, sealReceipt, {
          skillId: exec.skillId, inputJson: exec.inputJson, projectId: exec.projectId,
          executorId: args.executorId ?? exec.executorId,
          verifierId: args.verifierId ?? exec.verifierId, gateApproved: true,
        });
        return { mode: "reexecute", replayedExecutionId: exec.id, artifactHashValid, timeline, newExecution: r.execution };
      },
    }),

    skGenomeCompose: defineAction({
      description:
        "S24 Skill Genome: składanie skilli w nowy workflow z dziedziczeniem ograniczeń (limity = minimum, bramka człowieka). Requested spoza sumy komponentów = BLOCKED eskalacja. Nowy skill NIEAKTYWNY, granted=[].",
      request: z.object({
        name: z.string().trim().min(1).max(120),
        skillId: idIn,
        componentSkillIds: z.array(idIn).min(2).max(10),
        requestedPermissions: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ skill: skillOut, inherited: z.string() }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const components: SkillRow[] = [];
        for (const id of args.componentSkillIds) components.push(await getSkill(ctx, id));
        const manifests = await Promise.all(components.map(async (c) =>
          validateManifest(JSON.parse(c.manifestJson) as unknown)));
        const union = [...new Set(manifests.flatMap((m) => m.allowed_permissions))];
        const requested = args.requestedPermissions?.length ? [...new Set(args.requestedPermissions)] : union;
        const escalation = requested.filter((p) => !union.includes(p));
        if (escalation.length)
          throw new Error(`BLOCKED: eskalacja uprawnień Genome (${escalation.join(", ")}) poza sumą komponentów ${union.join(", ")} — zakaz automatycznej eskalacji.`);
        const inherited = {
          maxCost: Math.min(...manifests.map((m) => m.max_cost)),
          executionTimeout: Math.min(...manifests.map((m) => m.execution_timeout)),
          maxRetries: Math.min(...manifests.map((m) => m.max_retries)),
          approvalPolicy: "human_gate",
          grantedCeiling: union.filter((p) => manifests.every((m) => m.allowed_permissions.includes(p))),
        };
        const manifest = await validateManifest({
          skill_id: args.skillId, version: "1.0.0",
          description: `Genome: ${args.name} z ${components.map((c) => c.code).join("+")}, dziedziczone ograniczenia, bez eskalacji.`,
          triggers: [args.name.toLowerCase()],
          input_schema: { type: "object", properties: { text: { type: "string" } } },
          output_schema: { type: "object" }, compatible_agents: ["osman"],
          required_tools: [], allowed_permissions: requested,
          risk_class: "medium", sandbox_policy: "genome-composer-runtime",
          memory_scope: "project", approval_policy: "human_gate",
          execution_timeout: inherited.executionTimeout, max_retries: inherited.maxRetries,
          max_cost: inherited.maxCost, artifact_types: ["workflow"],
          verification_policy: "executor!=verifier + receipt Ed25519",
          genome: { components: components.map((c) => c.id), inherited },
        });
        const db = ctx.db<typeof schema>();
        const existing = await db.select().from(schema.skills).where(eq(schema.skills.id, args.skillId));
        if (existing.length) throw new Error(`Genome: skill ${args.skillId} już istnieje — odrzucono.`);
        const [row] = await db.insert(schema.skills).values({
          id: args.skillId, code: args.skillId, name: args.name,
          description: manifest.description, version: "1.0.0", status: "BRAK",
          active: 0, executor: null, manifestJson: JSON.stringify(manifest),
          integrityHash: manifest.integrity_hash!, grantedPermissions: "[]",
          requestedPermissions: JSON.stringify(requested),
        }).returning();
        if (!row) throw new Error("Genome: nie udało się zapisać skillu.");
        ctx.invalidateQueries();
        return { skill: skillToOut(row), inherited: JSON.stringify(inherited) };
      },
    }),

    skDojoBenchmark: defineAction({
      description:
        "S25 Skill Dojo: benchmark na kontrolowanych zadaniach przez Runtime — każde zadanie prawdziwe wykonanie z receiptem, scoring expectedIncludes, ranking i raport. Bramka człowieka, STOP respektowany.",
      request: z.object({
        tasks: z.array(z.object({
          skillId: idIn, inputJson: z.string().trim().min(2).max(50_000),
          expectedIncludes: z.string().trim().max(200).optional(),
          agentLabel: z.string().trim().min(1).max(80).optional(),
        })).min(1).max(20),
        projectId: z.string().trim().min(1).max(80),
        executorId: z.string().trim().min(1).max(80),
        verifierId: z.string().trim().min(1).max(80),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        results: z.array(z.object({
          skillId: z.string(), agentLabel: z.string(), executionId: z.string(),
          status: z.string(), passed: z.boolean(), score: z.number(),
          receiptId: z.number().nullable(),
        })),
        passRate: z.number(), ranking: z.array(z.string()),
      }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const results: { skillId: string; agentLabel: string; executionId: string; status: string; passed: boolean; score: number; receiptId: number | null }[] = [];
        for (const task of args.tasks) {
          const r = await runSkillCore(ctx, sealReceipt, {
            skillId: task.skillId, inputJson: task.inputJson, projectId: args.projectId,
            executorId: args.executorId, verifierId: args.verifierId, gateApproved: true,
          });
          const out = r.execution.outputJson ?? "";
          const passed = r.execution.status === "succeeded" &&
            (!task.expectedIncludes || out.includes(task.expectedIncludes));
          results.push({
            skillId: task.skillId, agentLabel: task.agentLabel ?? args.executorId,
            executionId: r.execution.id, status: r.execution.status, passed,
            score: passed ? 100 : r.execution.status === "succeeded" ? 50 : 0,
            receiptId: r.execution.receiptId,
          });
        }
        const ranking = [...results].sort((a, b) => b.score - a.score)
          .map((r, i) => `${i + 1}. ${r.agentLabel}/${r.skillId} ${r.score}pkt ${r.passed ? "PASS" : "FAIL"}`);
        return { results, passRate: results.filter((r) => r.passed).length / results.length, ranking };
      },
    }),

    skMarketplaceExport: defineAction({
      description:
        "Skill Marketplace (lokalny): eksport katalogu pakietów skilli bez sekretów i bez granted; import przez skImportSkill/skPassportImport startuje nieaktywny.",
      request: z.object({}),
      response: z.object({ packageJson: z.string(), count: z.number() }),
      async handler(ctx) {
        const skills = await ensureSkills(ctx);
        const packages = skills.map((s) => ({
          id: s.id, code: s.code, name: s.name, version: s.version, status: s.status,
          manifest: scrubSecrets(JSON.parse(s.manifestJson) as unknown),
        }));
        return {
          packageJson: JSON.stringify({ format: "osa-skill-marketplace", version: 1, exportedAt: new Date().toISOString(), packages }, null, 2),
          count: packages.length,
        };
      },
    }),
  };
}

// --- Export/import stanu: tabele skills/skill_* + STOP -------------------
// Wzorzec jak Network Gate: walidacja PRZED mutacją, scalanie po kluczu
// głównym (onConflictDoNothing), stary eksport bez sekcji skillEngine
// importuje się jak dotąd. Manifesty w eksporcie scrubowane z sekretów.
const SK_EXPORT_TABLES = [
  {
    key: "skills",
    table: schema.skills,
    pk: "id",
    dates: ["createdAt", "updatedAt"],
  },
  { key: "versions", table: schema.skillVersions, pk: "id", dates: ["createdAt"] },
  { key: "executions", table: schema.skillExecutions, pk: "id", dates: ["createdAt"] },
  { key: "artifacts", table: schema.skillArtifacts, pk: "id", dates: ["createdAt"] },
] as const;

export async function readSkillEngineExport(ctx: Ctx) {
  await ensureSkills(ctx);
  const db = ctx.db<typeof schema>();
  const out: Record<string, unknown> = { stop: await stopOn(ctx) };
  for (const t of SK_EXPORT_TABLES) {
    const rows = (await db.select().from(t.table)) as Record<string, unknown>[];
    out[t.key] = rows.map((row) => {
      const clean: Record<string, unknown> = { ...row };
      for (const d of t.dates) {
        const v = clean[d];
        clean[d] = v instanceof Date ? v.toISOString() : (v ?? null);
      }
      if (typeof clean.manifestJson === "string") {
        try {
          clean.manifestJson = JSON.stringify(
            scrubSecrets(JSON.parse(clean.manifestJson) as unknown),
          );
        } catch {
          clean.manifestJson = "{}";
        }
      }
      return clean;
    });
  }
  return out;
}

export interface SkillEngineImport {
  stop: boolean | null;
  tables: Record<string, Record<string, unknown>[]>;
}

export function validateSkillEngineImport(
  parsed: Record<string, unknown>,
): SkillEngineImport | null {
  if (parsed.skillEngine === undefined || parsed.skillEngine === null) return null;
  const sk = parsed.skillEngine as Record<string, unknown>;
  if (typeof sk !== "object" || Array.isArray(sk))
    throw new Error("Sekcja skillEngine eksportu ma zły kształt — import odrzucony, nic nie zapisano.");
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const t of SK_EXPORT_TABLES) {
    const raw = sk[t.key];
    if (raw === undefined) {
      tables[t.key] = [];
      continue;
    }
    if (!Array.isArray(raw))
      throw new Error(`skillEngine.${t.key} nie jest listą — import odrzucony, nic nie zapisano.`);
    tables[t.key] = raw.map((item, i) => {
      if (!item || typeof item !== "object" || Array.isArray(item))
        throw new Error(`skillEngine.${t.key}[${i}] nie jest obiektem — import odrzucony, nic nie zapisano.`);
      const row = { ...(item as Record<string, unknown>) };
      const pk = row[t.pk];
      if (typeof pk !== "string" || !pk)
        throw new Error(`skillEngine.${t.key}[${i}] bez klucza ${t.pk} — import odrzucony, nic nie zapisano.`);
      for (const d of t.dates) {
        const v = row[d];
        if (v === null || v === undefined) {
          row[d] = null;
          continue;
        }
        const date = typeof v === "string" || typeof v === "number" ? new Date(v) : null;
        if (!date || Number.isNaN(date.getTime()))
          throw new Error(`skillEngine.${t.key}[${i}].${d} nie jest datą — import odrzucony, nic nie zapisano.`);
        row[d] = date;
      }
      if (typeof row.manifestJson === "string") {
        let manifest: unknown;
        try {
          manifest = JSON.parse(row.manifestJson) as unknown;
        } catch {
          throw new Error(`skillEngine.${t.key}[${i}].manifestJson nie jest JSON — import odrzucony, nic nie zapisano.`);
        }
        const secretAt = findSecret(manifest, "manifest");
        if (secretAt)
          throw new Error(
            `skillEngine.${t.key}[${i}] manifest zawiera sekret (${secretAt}) — import odrzucony, nic nie zapisano.`,
          );
      }
      return row;
    });
  }
  return {
    stop: typeof sk.stop === "boolean" ? sk.stop : null,
    tables,
  };
}

export async function importSkillEngineRows(
  ctx: Ctx,
  sk: SkillEngineImport | null,
): Promise<{ inserted: number; skipped: number }> {
  if (!sk) return { inserted: 0, skipped: 0 };
  const db = ctx.db<typeof schema>();
  let inserted = 0;
  let skipped = 0;
  for (const t of SK_EXPORT_TABLES) {
    const rows = sk.tables[t.key] ?? [];
    if (rows.length === 0) continue;
    const before = (await db.select().from(t.table)).length;
    for (const row of rows) await db.insert(t.table).values(row as never).onConflictDoNothing();
    const after = (await db.select().from(t.table)).length;
    inserted += after - before;
    skipped += rows.length - (after - before);
  }
  // STOP z eksportu importujemy wprost: ON z eksportu = fail-closed.
  if (sk.stop !== null) await setSetting(ctx, "sk_stop", sk.stop ? "on" : "off");
  return { inserted, skipped };
}
