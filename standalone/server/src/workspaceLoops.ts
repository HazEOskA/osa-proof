// Workspace Loops (APK v41) — przebudowa CodeSpace Mini IDE na
// Workspace 1:1 wygląd Google Stitch Loop demo (ciemny panel,
// przełącznik workspace, zakładki Loops/Context/Skills, karty loopów
// ze sparkline, szczegóły loopa z wykresem i zakładkami
// Tasks/Skills/Activity, czat z chipem kontekstu).
// CLAIM ≠ PROOF: statusy, metryki, zadania i aktywność liczone przy
// odczycie z prawdziwych tabel embedded (receipti, weryfikacje,
// pluginy+dostawy, zadania Code, content, pomysły) ze źródłem i
// czasem; brak danych = uczciwy pusty stan / UNKNOWN / GATED, nigdy
// fikcyjna metryka ani ONLINE. Mutacje: właściciel + Gate 0
// (gateApproved=true) + receipt Ed25519 w łańcuchu OSA Proof.
// Sekrety: nigdy nie czytamy wartości sekretów do odpowiedzi —
// dla Docker Sandbox sprawdzamy wyłącznie obecność PAT (boolean).
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import type { SealReceipt } from "./networkGate";

export const LOOP_KINDS = [
  "hub-testowy", "podpinki-connect", "docker-sandbox",
  "content-workflow", "sprzedaz-voice-gate", "receipti-anchor",
] as const;
export type LoopKind = (typeof LOOP_KINDS)[number];
type Status = "WORKING" | "GATED" | "BLOCKED" | "UNKNOWN";

const DEFAULT_WS = "osa-workspace";

function skillMd(name: string, code: string, body: string): string {
  return `# ${name} (${code})\n\n${body}\n\n## Zasady\n- CLAIM ≠ PROOF: status tylko z dowodu (źródło + czas).\n- Mutacja = Gate 0 człowieka + receipt Ed25519.\n- Zero fikcyjnych metryk, zero udawanego ONLINE.\n- Sekrety tylko w apce, nigdy w czacie/logach.\n`;
}

export const LOOP_TEMPLATES: {
  slug: string; kind: LoopKind; name: string; description: string; skillCode: string; skillMd: string;
}[] = [
  { slug: "hub-testowy", kind: "hub-testowy", name: "Hub testowy", skillCode: "S18",
    description: "Czerwone światło hubu: funkcje WORKING/GATED/BLOCKED/UNKNOWN, sondy read-only i suite'y tester-env.",
    skillMd: skillMd("Hub testowy", "S18", "Przeklikaj każdą zmianę: tester-env, sondy hubu, dowód per funkcja. GATED nie udaje PASS, UNKNOWN nie udaje WORKING.") },
  { slug: "podpinki-connect", kind: "podpinki-connect", name: "Podpinki / Connect Gate", skillCode: "S05",
    description: "Podpinki na klik: polecenie dla agenta → Gate 0 → pieczęć kluczy → test połączenia → receipt.",
    skillMd: skillMd("Podpinki / Connect Gate", "S05", "Karta podpinki → ludzkie polecenie PL → karta Gate 0 w czacie → kroki z postępem. POŁĄCZONE tylko po prawdziwym sygnale/2xx.") },
  { slug: "docker-sandbox", kind: "docker-sandbox", name: "Docker Sandbox", skillCode: "S05",
    description: "Domyślny backend CodeSpace: sesja micro, exec z receiptem, Komenda 0, bramka sieciowa allowlisty dev.",
    skillMd: skillMd("Docker Sandbox", "S05", "Zadanie → Skill Engine S05 → Answer Harness → Gate 0 → exec w sandboxie → receipt. Bez PAT uczciwe GATED.") },
  { slug: "content-workflow", kind: "content-workflow", name: "Content workflow", skillCode: "S03",
    description: "Brief → scenariusz → produkcja → review → gotowe → opublikowane ręcznie. Zero botów Meta.",
    skillMd: skillMd("Content workflow", "S03", "Jedna idea, analogia, warstwa po warstwie. Publikacja wyłącznie ręczna przez Osę po kompletnej checkliście.") },
  { slug: "sprzedaz-voice-gate", kind: "sprzedaz-voice-gate", name: "Sprzedaż / Voice Gate", skillCode: "S12",
    description: "AI recepcjonistki głosowe (jawnie AI) i sprzedaż z researchu: maks. 3 firmy, zero maili na jedno kopyto.",
    skillMd: skillMd("Sprzedaż / Voice Gate", "S12", "Research firmy i niszy przed mailem. Rekruterka do większych agencji pracy, nie pojedynczych drukarni. Zero cold-calli/deepfake'ów.") },
  { slug: "receipti-anchor", kind: "receipti-anchor", name: "Receipti / Anchor", skillCode: "S18",
    description: "Łańcuch receiptów Ed25519, Merkle, weryfikacja offline i kotwica Solana Devnet.",
    skillMd: skillMd("Receipti / Anchor", "S18", "Każda mutacja kończy się receiptem: hash, podpis Ed25519, ogniwo prev_hash, Merkle. Weryfikacja przelicza, nie ufa statusowi.") },
];

export const CONTEXT_TEMPLATES: { name: string; kind: string; source: string; content: string }[] = [
  { name: "product.md", kind: "md", source: "seed v41 (prawdziwy opis produktu)",
    content: "# OSA Proof — product.md\n\nWarstwa dowodowa pod dowolnego agenta AI: bramka człowieka (Gate 0) przed mutacją, receipt Ed25519 z hash-chain i Merkle, kotwica Solana Devnet, weryfikacja offline.\n\n- APK Android z backendem w środku (SQLite/WASM + IndexedDB), „na klik”.\n- CLAIM ≠ PROOF: WORKING tylko z dowodem, GATED/BLOCKED/UNKNOWN nazywane wprost.\n- Release 1 (Product Hunt): jedna pętla podpinka → Gate 0 → receipt → weryfikacja; reszta schowana na update'y.\n- Budżet 0 na nowe narzędzia; sekrety tylko w apce.\n" },
  { name: "OSA-CONTENT-CONTRACT-001.md", kind: "md", source: "kontrakt contentu v31 (ustawienia globalne)",
    content: "# OSA-CONTENT-CONTRACT-001\n\nAgent robi Pomysły/Aktualności wyłącznie z prawdziwej pracy (receipti, anchory, kontrakty, PR-y, pluginy, weryfikacje).\n\n- Limit pending: 3. Dedup. Cisza bez zdarzeń.\n- Content: polski explainer, zero twarzy, publikacja WYŁĄCZNIE ręczna przez Osę.\n- Żadnych botowych automatyzacji na Instagramie/Facebooku/Meta.\n" },
  { name: "mapa-funkcji-v1-v41.md", kind: "md", source: "mapa funkcji (osa-apk-releases)",
    content: "# Mapa funkcji v1 → v41\n\nPełna mapa: `osa-proof-mapa-funkcji-v1-v41.md` w folderze release'ów „Osa apk”.\n\n- v36: hub testowy + czerwone światło (STOP nowe funkcje).\n- v39: tester-env + Mini IDE samo-spięcie (Docker Sandbox domyślny).\n- v40: feature flags / preset Release 1, content workflow, addons self-hosted.\n- v41: Workspace Loops (Loops/Context/Skills) zamiast Mini IDE.\n" },
  { name: "gate-0.md", kind: "md", source: "zasada pracy Osy",
    content: "# Gate 0\n\nPrzed mutacją: TARGET / SCOPE / ACTION → zatwierdzenie człowieka.\n\n- Domyślnie READ_ONLY, nie rozszerzać zakresu.\n- Merge na main w osa-proof: tylko Osa.\n- Publikacja Meta: tylko ręcznie Osa.\n- Receipt po każdej mutacji; brak dowodu = UNKNOWN.\n" },
];

function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error("GATED: mutacje Workspace Loops wymagają właściciela i Gate 0.");
}
const uid = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

async function getSetting(ctx: Ctx, key: string): Promise<string> {
  const rows = await ctx.db<typeof schema>().select().from(schema.settings)
    .where(eq(schema.settings.key, key));
  return rows[0]?.value ?? "";
}
async function setSetting(ctx: Ctx, key: string, value: string): Promise<void> {
  await ctx.db<typeof schema>().insert(schema.settings).values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}

async function seedWorkspace(ctx: Ctx, wsId: string, name: string, description: string,
  isDefault: boolean, includeLoops: boolean, includeContext: boolean) {
  const db = ctx.db<typeof schema>();
  const now = new Date();
  await db.insert(schema.workspaces).values({
    id: wsId, name, description, isDefault: isDefault ? 1 : 0, createdAt: now, updatedAt: now,
  }).onConflictDoNothing();
  if (includeLoops) {
    for (const [i, t] of LOOP_TEMPLATES.entries()) {
      await db.insert(schema.workspaceLoops).values({
        id: `${wsId}:${t.slug}`, workspaceId: wsId, slug: t.slug, name: t.name,
        description: t.description, kind: t.kind, skillCode: t.skillCode,
        skillMd: t.skillMd, sort: i, createdAt: now, updatedAt: now,
      }).onConflictDoNothing();
    }
  }
  if (includeContext) {
    for (const c of CONTEXT_TEMPLATES) {
      await db.insert(schema.workspaceContext).values({
        id: `${wsId}:${c.name}`, workspaceId: wsId, name: c.name, kind: c.kind,
        content: c.content, source: c.source, createdAt: now, updatedAt: now,
      }).onConflictDoNothing();
    }
  }
}

async function ensureDefault(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.workspaces);
  if (!rows.some((r) => r.id === DEFAULT_WS)) {
    await seedWorkspace(ctx, DEFAULT_WS, "OSA Workspace",
      "Domyślny workspace OSA Proof: loopy, kontekst i skille z prawdziwych danych embedded.",
      true, true, true);
  }
}

// --- prawdziwe dane pochodne per rodzaj loopa ---
type Task = { id: string; title: string; status: "open" | "done" | "blocked"; source: string; createdAt: string | null; ref: string };
type Activity = { id: string; title: string; detail: string; source: string; at: string | null; receiptHash: string | null };
type Derived = {
  status: Status; statusReason: string; source: string; lastRunAt: string | null;
  metricLabel: string; metricValue: number; series: { day: string; value: number }[];
  emptyReason: string | null; tasks: Task[]; activity: Activity[];
};

function dailySeries(dates: Date[]): { day: string; value: number }[] {
  if (dates.length === 0) return [];
  const out: { day: string; value: number }[] = [];
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const day = d.toISOString().slice(0, 10);
    out.push({ day, value: dates.filter((x) => x.toISOString().slice(0, 10) === day).length });
  }
  return out;
}
const maxIso = (ds: (Date | null)[]) => {
  const v = ds.filter(Boolean).map((d) => (d as Date).getTime());
  return v.length ? new Date(Math.max(...v)).toISOString() : null;
};

async function derive(ctx: Ctx, kind: string): Promise<Derived> {
  const db = ctx.db<typeof schema>();
  if (kind === "hub-testowy") {
    const v = await db.select().from(schema.verifications).orderBy(desc(schema.verifications.createdAt));
    const pass = v.filter((r) => r.result === "pass").length;
    return {
      status: v.length ? "WORKING" : "UNKNOWN",
      statusReason: v.length ? `${pass}/${v.length} weryfikacji PASS w bazie` : "Brak weryfikacji w bazie — uruchom hub testowy (sondy read-only).",
      source: "tabela verifications (embedded SQLite)", lastRunAt: maxIso(v.map((r) => r.createdAt)),
      metricLabel: "weryfikacje PASS", metricValue: pass,
      series: dailySeries(v.filter((r) => r.result === "pass").map((r) => r.createdAt)),
      emptyReason: v.length ? null : "Pusty stan: zero weryfikacji w bazie, wykresu nie wymyślamy.",
      tasks: v.filter((r) => r.result === "fail").slice(0, 20).map((r) => ({
        id: `verification:${r.id}`, title: `Weryfikacja FAIL receiptu ${r.receiptHash.slice(0, 12)}…`,
        status: "blocked" as const, source: "verifications", createdAt: iso(r.createdAt), ref: `verification:${r.id}`,
      })),
      activity: v.slice(0, 20).map((r) => ({
        id: `verification:${r.id}`, title: `Weryfikacja ${r.result.toUpperCase()}`,
        detail: r.checks.slice(0, 160), source: "verifications", at: iso(r.createdAt), receiptHash: r.receiptHash,
      })),
    };
  }
  if (kind === "podpinki-connect") {
    const plugins = await db.select().from(schema.plugins);
    const deliveries = await db.select().from(schema.pluginDeliveries)
      .orderBy(desc(schema.pluginDeliveries.createdAt));
    const working = plugins.filter((p) => p.status === "working" && p.enabled === 1).length;
    const ok = deliveries.filter((d) => d.ok === 1);
    return {
      status: working > 0 ? "WORKING" : "GATED",
      statusReason: working > 0 ? `${working} plugin(ów) WORKING po 2xx` : "Żaden plugin nie ma statusu WORKING — podpinka/test za Gate 0.",
      source: "tabele plugins + plugin_deliveries (SQLite)",
      lastRunAt: maxIso([...deliveries.map((d) => d.createdAt), ...plugins.map((p) => p.statusCheckedAt)]),
      metricLabel: "dostawy webhooków OK", metricValue: ok.length,
      series: dailySeries(ok.map((d) => d.createdAt)),
      emptyReason: ok.length ? null : "Pusty stan: zero udanych dostaw w bazie.",
      tasks: plugins.filter((p) => p.isExample !== 1 && p.status !== "working").map((p) => ({
        id: `plugin:${p.id}`, title: `Plugin „${p.name}”: ${p.status}${p.enabled ? "" : " (wyłączony)"}`,
        status: "open" as const, source: "plugins", createdAt: iso(p.createdAt), ref: `plugin:${p.id}`,
      })),
      activity: deliveries.slice(0, 20).map((d) => ({
        id: `delivery:${d.id}`, title: `Dostawa ${d.ok ? "OK" : "FAIL"} (${d.event})`,
        detail: d.detail.slice(0, 160), source: "plugin_deliveries", at: iso(d.createdAt), receiptHash: null,
      })),
    };
  }
  if (kind === "docker-sandbox") {
    const tasks = await db.select().from(schema.codeTasks).orderBy(desc(schema.codeTasks.createdAt));
    const patSet = (await getSetting(ctx, "docker_sandbox_pat")).length > 0; // tylko obecność, nie wartość
    const done = tasks.filter((t) => t.status === "done").length;
    return {
      status: !patSet ? "GATED" : done > 0 ? "WORKING" : "UNKNOWN",
      statusReason: !patSet ? "Brak PAT Docker Sandbox w apce — podpinka za Gate 0 (PAT wkleja tylko Osa w apce)."
        : done > 0 ? `${done} zadań Code ukończonych` : "PAT obecny, ale zero ukończonych zadań Code w bazie.",
      source: "tabela code_tasks + obecność PAT (boolean, bez wartości)",
      lastRunAt: maxIso(tasks.map((t) => t.updatedAt)),
      metricLabel: "zadania Code utworzone", metricValue: tasks.length,
      series: dailySeries(tasks.map((t) => t.createdAt)),
      emptyReason: tasks.length ? null : "Pusty stan: zero zadań Code w bazie.",
      tasks: tasks.slice(0, 30).map((t) => ({
        id: `code-task:${t.id}`, title: t.title,
        status: t.status === "done" ? "done" as const : t.status === "blocked" ? "blocked" as const : "open" as const,
        source: `code_tasks · ${t.repo} · ${t.model}`, createdAt: iso(t.createdAt), ref: `code-task:${t.id}`,
      })),
      activity: tasks.slice(0, 20).map((t) => ({
        id: `code-task:${t.id}`, title: `Zadanie Code: ${t.title}`,
        detail: `status ${t.status} · repo ${t.repo}`, source: "code_tasks", at: iso(t.updatedAt), receiptHash: null,
      })),
    };
  }
  if (kind === "content-workflow") {
    const items = await db.select().from(schema.contentItems).orderBy(desc(schema.contentItems.updatedAt));
    const published = items.filter((i) => i.stage === "published_manual").length;
    return {
      status: items.length ? "WORKING" : "UNKNOWN",
      statusReason: items.length ? `${items.length} pozycji, ${published} opublikowanych ręcznie` : "Brak pozycji contentu — dodaj pierwszą w kąciku contentowym.",
      source: "tabela content_items (migracja 0015)", lastRunAt: maxIso(items.map((i) => i.updatedAt)),
      metricLabel: "pozycje contentu", metricValue: items.length,
      series: dailySeries(items.map((i) => i.createdAt)),
      emptyReason: items.length ? null : "Pusty stan: zero pozycji contentu w bazie.",
      tasks: items.filter((i) => i.stage !== "published_manual" && i.stage !== "archived").map((i) => ({
        id: `content:${i.id}`, title: `${i.title} — etap ${i.stage}`,
        status: "open" as const, source: "content_items", createdAt: iso(i.createdAt), ref: `content:${i.id}`,
      })),
      activity: items.slice(0, 20).map((i) => ({
        id: `content:${i.id}`, title: i.title, detail: `etap ${i.stage}`,
        source: "content_items", at: iso(i.updatedAt), receiptHash: null,
      })),
    };
  }
  if (kind === "sprzedaz-voice-gate") {
    const ideas = await db.select().from(schema.ideas).orderBy(desc(schema.ideas.updatedAt));
    const open = ideas.filter((i) => i.status === "new" || i.status === "in_progress");
    return {
      status: "GATED",
      statusReason: "Brak tabeli sprzedaży/Voice Gate w embedded — loop pokazuje prawdziwe pomysły jako zadania, sprzedaż za research + Gate 0.",
      source: "tabela ideas (zadania pochodne); sprzedaż/Voice Gate: brak źródła w bazie",
      lastRunAt: maxIso(ideas.map((i) => i.updatedAt)),
      metricLabel: "pomysły (zadania pochodne)", metricValue: ideas.length,
      series: dailySeries(ideas.map((i) => i.createdAt)),
      emptyReason: ideas.length ? null : "Pusty stan: zero pomysłów w bazie.",
      tasks: open.slice(0, 30).map((i) => ({
        id: `idea:${i.id}`, title: i.title, status: "open" as const,
        source: `ideas · ${i.source}`, createdAt: iso(i.createdAt), ref: `idea:${i.id}`,
      })),
      activity: ideas.slice(0, 20).map((i) => ({
        id: `idea:${i.id}`, title: i.title, detail: `status ${i.status}`,
        source: "ideas", at: iso(i.updatedAt), receiptHash: null,
      })),
    };
  }
  // receipti-anchor
  const receipts = await db.select().from(schema.receipts).orderBy(desc(schema.receipts.createdAt));
  const anchored = receipts.filter((r) => r.anchorStatus === "anchored").length;
  return {
    status: receipts.length ? "WORKING" : "UNKNOWN",
    statusReason: receipts.length ? `${receipts.length} receiptów, ${anchored} zakotwiczonych (Solana Devnet)` : "Brak receiptów w łańcuchu.",
    source: "tabela receipts (łańcuch Ed25519)", lastRunAt: maxIso(receipts.map((r) => r.createdAt)),
    metricLabel: "receipti w łańcuchu", metricValue: receipts.length,
    series: dailySeries(receipts.map((r) => r.createdAt)),
    emptyReason: receipts.length ? null : "Pusty stan: zero receiptów, wykresu nie wymyślamy.",
    tasks: receipts.filter((r) => r.anchorStatus !== "anchored").slice(0, 30).map((r) => ({
      id: `receipt:${r.id}`, title: `Receipt #${r.id} „${r.title}” — anchor ${r.anchorStatus}`,
      status: "open" as const, source: "receipts", createdAt: iso(r.createdAt), ref: `receipt:${r.id}`,
    })),
    activity: receipts.slice(0, 20).map((r) => ({
      id: `receipt:${r.id}`, title: `Receipt #${r.id}: ${r.title}`,
      detail: `anchor ${r.anchorStatus}${r.anchorTx ? ` · tx ${r.anchorTx.slice(0, 16)}…` : ""}`,
      source: "receipts", at: iso(r.createdAt), receiptHash: r.receiptHash,
    })),
  };
}

const workspaceOut = z.object({
  id: z.string(), name: z.string(), description: z.string(), isDefault: z.boolean(),
  loops: z.number(), contextFiles: z.number(), createdAt: z.string(), updatedAt: z.string(),
});
const taskOut = z.object({
  id: z.string(), title: z.string(), status: z.enum(["open", "done", "blocked"]),
  source: z.string(), createdAt: z.string().nullable(), ref: z.string(),
});
const loopOut = z.object({
  id: z.string(), workspaceId: z.string(), slug: z.string(), name: z.string(),
  description: z.string(), kind: z.string(), skillCode: z.string(),
  status: z.enum(["WORKING", "GATED", "BLOCKED", "UNKNOWN"]), statusReason: z.string(),
  source: z.string(), lastRunAt: z.string().nullable(),
  metricLabel: z.string(), metricValue: z.number(),
  delta7: z.number(), deltaPct: z.number().nullable(),
  series: z.array(z.object({ day: z.string(), value: z.number() })),
  emptyReason: z.string().nullable(),
  taskCounts: z.object({ open: z.number(), done: z.number(), blocked: z.number(), total: z.number() }),
  tasks: z.array(taskOut),
});
type LoopRow = typeof schema.workspaceLoops.$inferSelect;

async function loopToOut(ctx: Ctx, row: LoopRow): Promise<z.infer<typeof loopOut>> {
  const d = await derive(ctx, row.kind);
  const manual = await ctx.db<typeof schema>().select().from(schema.workspaceLoopTasks)
    .where(eq(schema.workspaceLoopTasks.loopId, row.id));
  const tasks: Task[] = [
    ...manual.map((t) => ({
      id: t.id, title: t.title, status: t.status,
      source: `workspace_loop_tasks${t.sourceRef ? ` · ${t.sourceRef}` : ""}`,
      createdAt: iso(t.createdAt), ref: t.sourceRef ?? t.id,
    })),
    ...d.tasks,
  ];
  const last7 = d.series.slice(-7).reduce((s, p) => s + p.value, 0);
  const prev7 = d.series.slice(0, 7).reduce((s, p) => s + p.value, 0);
  return {
    id: row.id, workspaceId: row.workspaceId, slug: row.slug, name: row.name,
    description: row.description, kind: row.kind, skillCode: row.skillCode,
    status: d.status, statusReason: d.statusReason, source: d.source,
    lastRunAt: d.lastRunAt, metricLabel: d.metricLabel, metricValue: d.metricValue,
    delta7: last7 - prev7, deltaPct: prev7 > 0 ? Math.round(((last7 - prev7) / prev7) * 100) : null,
    series: d.series, emptyReason: d.emptyReason,
    taskCounts: {
      open: tasks.filter((t) => t.status === "open").length,
      done: tasks.filter((t) => t.status === "done").length,
      blocked: tasks.filter((t) => t.status === "blocked").length,
      total: tasks.length,
    },
    tasks,
  };
}

async function listWorkspaces(ctx: Ctx) {
  await ensureDefault(ctx);
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.workspaces).orderBy(asc(schema.workspaces.createdAt));
  const loops = await db.select().from(schema.workspaceLoops);
  const ctxFiles = await db.select().from(schema.workspaceContext);
  const activeId = (await getSetting(ctx, "workspace_active_id")) || DEFAULT_WS;
  return {
    workspaces: rows.map((r) => ({
      id: r.id, name: r.name, description: r.description, isDefault: r.isDefault === 1,
      loops: loops.filter((l) => l.workspaceId === r.id).length,
      contextFiles: ctxFiles.filter((c) => c.workspaceId === r.id).length,
      createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
    })),
    activeWorkspaceId: rows.some((r) => r.id === activeId) ? activeId : DEFAULT_WS,
    source: "tabele workspaces/workspace_loops/workspace_context (migracja 0016)",
    generatedAt: new Date().toISOString(),
  };
}

async function resolveWorkspace(ctx: Ctx, workspaceId?: string): Promise<string> {
  await ensureDefault(ctx);
  const db = ctx.db<typeof schema>();
  const id = workspaceId || (await getSetting(ctx, "workspace_active_id")) || DEFAULT_WS;
  const row = (await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, id)))[0];
  if (!row) throw new Error(`Nie ma workspace o id ${id}.`);
  return id;
}

export async function readWorkspaceExport(ctx: Ctx) {
  await ensureDefault(ctx);
  const db = ctx.db<typeof schema>();
  const strip = <T extends { createdAt: Date; updatedAt: Date }>(r: T) => ({
    ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
  });
  return {
    format: "osa-workspace-loops.v1",
    workspaces: (await db.select().from(schema.workspaces)).map(strip),
    loops: (await db.select().from(schema.workspaceLoops)).map(strip),
    context: (await db.select().from(schema.workspaceContext)).map(strip),
    loopTasks: (await db.select().from(schema.workspaceLoopTasks)).map(strip),
    loopSkills: (await db.select().from(schema.workspaceLoopSkills)).map(strip),
  };
}

export function validateWorkspaceImport(parsed: Record<string, unknown>) {
  const raw = parsed.workspaceLoops as Record<string, unknown> | undefined;
  if (!raw || raw.format !== "osa-workspace-loops.v1") return null;
  const arr = (k: string) => (Array.isArray(raw[k]) ? raw[k] as Record<string, unknown>[] : []);
  return { workspaces: arr("workspaces"), loops: arr("loops"), context: arr("context"),
    loopTasks: arr("loopTasks"), loopSkills: arr("loopSkills") };
}

export async function importWorkspaceRows(ctx: Ctx,
  data: ReturnType<typeof validateWorkspaceImport>) {
  if (!data) return { inserted: 0, skipped: 0 };
  const db = ctx.db<typeof schema>();
  let inserted = 0, skipped = 0;
  const tables = [
    [schema.workspaces, data.workspaces], [schema.workspaceLoops, data.loops],
    [schema.workspaceContext, data.context], [schema.workspaceLoopTasks, data.loopTasks],
    [schema.workspaceLoopSkills, data.loopSkills],
  ] as const;
  for (const [table, rows] of tables) {
    for (const raw of rows) {
      if (typeof raw.id !== "string") { skipped++; continue; }
      const row: Record<string, unknown> = { ...raw };
      for (const k of ["createdAt", "updatedAt"])
        if (typeof row[k] === "string") row[k] = new Date(row[k] as string);
      const before = (await db.select().from(table as never)).length;
      await db.insert(table as never).values(row as never).onConflictDoNothing();
      const after = (await db.select().from(table as never)).length;
      if (after > before) inserted++; else skipped++;
    }
  }
  return { inserted, skipped };
}

export function workspaceLoopsActions(sealReceipt: SealReceipt) {
  const receiptOut = z.object({ id: z.number(), receiptHash: z.string(), title: z.string() });
  const seal = async (ctx: Ctx, title: string, intent: string, payload: unknown) => {
    const r = await sealReceipt(ctx, { title, intent, payloadValue: payload });
    return { id: r.id, receiptHash: r.receiptHash, title: r.title };
  };
  return {
    workspaceList: defineAction({
      description: "Workspace Loops: lista workspace'ów (domyślny OSA Workspace seedowany idempotentnie), aktywny workspace, liczniki loopów/kontekstu ze źródła SQLite.",
      request: z.object({}),
      response: z.object({
        workspaces: z.array(workspaceOut), activeWorkspaceId: z.string(),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler(ctx) { return listWorkspaces(ctx); },
    }),
    workspaceCreate: defineAction({
      description: "Tworzy nowy workspace (nazwa, opcjonalnie szablony Loops/Context) za Gate 0 właściciela + receipt Ed25519.",
      request: z.object({
        name: z.string().trim().min(1).max(80),
        description: z.string().trim().max(400).default(""),
        includeLoops: z.boolean().default(true),
        includeContext: z.boolean().default(true),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        workspace: workspaceOut, receipt: receiptOut,
        state: z.object({ workspaces: z.array(workspaceOut), activeWorkspaceId: z.string(), source: z.string(), generatedAt: z.string() }),
      }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const id = uid("ws");
        await seedWorkspace(ctx, id, args.name, args.description, false, args.includeLoops, args.includeContext);
        await setSetting(ctx, "workspace_active_id", id);
        const receipt = await seal(ctx, `Workspace utworzony: ${args.name}`, "workspace.create",
          { workspaceId: id, name: args.name, includeLoops: args.includeLoops, includeContext: args.includeContext });
        ctx.invalidateQueries();
        const state = await listWorkspaces(ctx);
        return { workspace: state.workspaces.find((w) => w.id === id)!, receipt, state };
      },
    }),
    workspaceSelect: defineAction({
      description: "Ustawia aktywny workspace (preferencja UI właściciela, trwała w settings; bez receiptu — to nie mutacja danych loopów).",
      request: z.object({ workspaceId: z.string().min(1) }),
      response: z.object({ activeWorkspaceId: z.string(), source: z.string(), generatedAt: z.string() }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const id = await resolveWorkspace(ctx, args.workspaceId);
        await setSetting(ctx, "workspace_active_id", id);
        ctx.invalidateQueries();
        return { activeWorkspaceId: id, source: "settings.workspace_active_id", generatedAt: new Date().toISOString() };
      },
    }),
    loopsList: defineAction({
      description: "Loopy workspace'a z prawdziwych danych: status+powód, sparkline 14 dni z prawdziwych metryk (lub uczciwy pusty stan), zadania per loop z licznikami, last run, źródło+czas.",
      request: z.object({ workspaceId: z.string().optional() }),
      response: z.object({
        workspaceId: z.string(), loops: z.array(loopOut),
        loopSkills: z.array(z.object({
          id: z.string(), loopId: z.string().nullable(), name: z.string(),
          status: z.string(), sourceRef: z.string().nullable(), createdAt: z.string(),
        })),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler(ctx, args) {
        const wsId = await resolveWorkspace(ctx, args.workspaceId);
        const db = ctx.db<typeof schema>();
        const rows = await db.select().from(schema.workspaceLoops)
          .where(eq(schema.workspaceLoops.workspaceId, wsId)).orderBy(asc(schema.workspaceLoops.sort));
        const drafts = await db.select().from(schema.workspaceLoopSkills)
          .where(eq(schema.workspaceLoopSkills.workspaceId, wsId));
        return {
          workspaceId: wsId,
          loops: await Promise.all(rows.map((r) => loopToOut(ctx, r))),
          loopSkills: drafts.map((s) => ({
            id: s.id, loopId: s.loopId, name: s.name, status: s.status,
            sourceRef: s.sourceRef, createdAt: s.createdAt.toISOString(),
          })),
          source: "workspace_loops + prawdziwe tabele per kind (receipti/weryfikacje/pluginy/code_tasks/content_items/ideas)",
          generatedAt: new Date().toISOString(),
        };
      },
    }),
    loopDetail: defineAction({
      description: "Szczegóły loopa: nagłówek, last run, metryki z serią 14 dni i deltą 7d, zadania, skill .md podpięty do loopa, aktywność z prawdziwych zdarzeń/receiptów.",
      request: z.object({ loopId: z.string().min(1) }),
      response: z.object({
        loop: loopOut,
        skillMd: z.string(), skillFileName: z.string(),
        activity: z.array(z.object({
          id: z.string(), title: z.string(), detail: z.string(), source: z.string(),
          at: z.string().nullable(), receiptHash: z.string().nullable(),
        })),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler(ctx, args) {
        await ensureDefault(ctx);
        const db = ctx.db<typeof schema>();
        const row = (await db.select().from(schema.workspaceLoops)
          .where(eq(schema.workspaceLoops.id, args.loopId)))[0];
        if (!row) throw new Error(`Nie ma loopa o id ${args.loopId}.`);
        const d = await derive(ctx, row.kind);
        // Aktywność z receiptów mutacji tego loopa dokładamy na górę.
        const receipts = await db.select().from(schema.receipts)
          .orderBy(desc(schema.receipts.createdAt));
        const loopReceipts = receipts
          .filter((r) => r.payload.includes(row.id) || r.payload.includes(row.slug))
          .slice(0, 10)
          .map((r) => ({
            id: `receipt:${r.id}`, title: `Receipt #${r.id}: ${r.title}`,
            detail: `intent ${r.intent} · anchor ${r.anchorStatus}`,
            source: "receipts", at: iso(r.createdAt), receiptHash: r.receiptHash,
          }));
        return {
          loop: await loopToOut(ctx, row),
          skillMd: row.skillMd, skillFileName: `${row.slug}.skill.md`,
          activity: [...loopReceipts, ...d.activity].slice(0, 30),
          source: d.source, generatedAt: new Date().toISOString(),
        };
      },
    }),
    contextList: defineAction({
      description: "Pliki kontekstu workspace'a (product.md, OSA-CONTENT-CONTRACT-001, mapa funkcji, gate-0 + własne) z treścią, źródłem i czasem.",
      request: z.object({ workspaceId: z.string().optional() }),
      response: z.object({
        workspaceId: z.string(),
        files: z.array(z.object({
          id: z.string(), name: z.string(), kind: z.string(), content: z.string(),
          source: z.string(), createdAt: z.string(), updatedAt: z.string(),
        })),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler(ctx, args) {
        const wsId = await resolveWorkspace(ctx, args.workspaceId);
        const rows = await ctx.db<typeof schema>().select().from(schema.workspaceContext)
          .where(eq(schema.workspaceContext.workspaceId, wsId)).orderBy(asc(schema.workspaceContext.name));
        return {
          workspaceId: wsId,
          files: rows.map((r) => ({
            id: r.id, name: r.name, kind: r.kind, content: r.content, source: r.source,
            createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
          })),
          source: "tabela workspace_context (migracja 0016)", generatedAt: new Date().toISOString(),
        };
      },
    }),
    contextUpsert: defineAction({
      description: "Dodaje/edytuje plik kontekstu workspace'a za Gate 0 + receipt. Treść bez sekretów (walidacja wzorców kluczy).",
      request: z.object({
        workspaceId: z.string().optional(),
        name: z.string().trim().min(1).max(80),
        content: z.string().max(20000),
        gateApproved: z.literal(true),
      }),
      response: z.object({ fileId: z.string(), receipt: receiptOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        if (/(dckr_pat_|ghp_|github_pat_|sk-[A-Za-z0-9]{16,}|BEGIN [A-Z ]*PRIVATE KEY)/.test(args.content))
          throw new Error("BLOCKED: treść wygląda na sekret — sekrety tylko w apce, nie w kontekście.");
        const wsId = await resolveWorkspace(ctx, args.workspaceId);
        const db = ctx.db<typeof schema>();
        const id = `${wsId}:${args.name}`;
        const now = new Date();
        await db.insert(schema.workspaceContext).values({
          id, workspaceId: wsId, name: args.name, kind: "md", content: args.content,
          source: "manual (Gate 0)", createdAt: now, updatedAt: now,
        }).onConflictDoUpdate({
          target: schema.workspaceContext.id,
          set: { content: args.content, source: "manual (Gate 0)", updatedAt: now },
        });
        const receipt = await seal(ctx, `Kontekst zapisany: ${args.name}`, "workspace.context.upsert",
          { workspaceId: wsId, name: args.name, chars: args.content.length });
        ctx.invalidateQueries();
        return { fileId: id, receipt };
      },
    }),
    loopTaskCreate: defineAction({
      description: "Dodaje ręczne zadanie do loopa za Gate 0 + receipt (zadania pochodne z tabel zostają read-only).",
      request: z.object({
        loopId: z.string().min(1), title: z.string().trim().min(1).max(200),
        gateApproved: z.literal(true),
      }),
      response: z.object({ task: taskOut, receipt: receiptOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        await ensureDefault(ctx);
        const db = ctx.db<typeof schema>();
        const loop = (await db.select().from(schema.workspaceLoops)
          .where(eq(schema.workspaceLoops.id, args.loopId)))[0];
        if (!loop) throw new Error(`Nie ma loopa o id ${args.loopId}.`);
        const now = new Date();
        const id = uid("task");
        await db.insert(schema.workspaceLoopTasks).values({
          id, workspaceId: loop.workspaceId, loopId: loop.id, title: args.title,
          status: "open", sourceRef: "manual", createdAt: now, updatedAt: now,
        });
        const receipt = await seal(ctx, `Zadanie loopa: ${args.title}`, "workspace.loop.task.create",
          { loopId: loop.id, slug: loop.slug, taskId: id, title: args.title });
        ctx.invalidateQueries();
        return {
          task: { id, title: args.title, status: "open", source: "workspace_loop_tasks · manual", createdAt: now.toISOString(), ref: "manual" },
          receipt,
        };
      },
    }),
    loopTaskUpdate: defineAction({
      description: "Zmienia status ręcznego zadania loopa (open/done/blocked) za Gate 0 + receipt.",
      request: z.object({
        taskId: z.string().min(1), status: z.enum(["open", "done", "blocked"]),
        gateApproved: z.literal(true),
      }),
      response: z.object({ task: taskOut, receipt: receiptOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const row = (await db.select().from(schema.workspaceLoopTasks)
          .where(eq(schema.workspaceLoopTasks.id, args.taskId)))[0];
        if (!row) throw new Error("Zadanie pochodne jest read-only — status zmienia się u źródła, nie w loopie.");
        const now = new Date();
        await db.update(schema.workspaceLoopTasks)
          .set({ status: args.status, updatedAt: now })
          .where(eq(schema.workspaceLoopTasks.id, args.taskId));
        const receipt = await seal(ctx, `Zadanie loopa → ${args.status}: ${row.title}`, "workspace.loop.task.update",
          { loopId: row.loopId, taskId: row.id, status: args.status });
        ctx.invalidateQueries();
        return {
          task: { id: row.id, title: row.title, status: args.status, source: "workspace_loop_tasks", createdAt: iso(row.createdAt), ref: row.sourceRef ?? row.id },
          receipt,
        };
      },
    }),
    skillFromTask: defineAction({
      description: "„Utwórz skill z ostatniego zadania”: draft skillu .md (nieaktywny, bez uprawnień) z zadania loopa za Gate 0 + receipt. Aktywacja osobno w Skill Engine.",
      request: z.object({
        workspaceId: z.string().optional(), loopId: z.string().optional(),
        taskTitle: z.string().trim().min(1).max(200),
        taskRef: z.string().trim().max(120).default(""),
        name: z.string().trim().max(80).default(""),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        skill: z.object({
          id: z.string(), name: z.string(), status: z.string(),
          fileName: z.string(), contentMd: z.string(), sourceRef: z.string().nullable(),
        }),
        receipt: receiptOut,
      }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const wsId = await resolveWorkspace(ctx, args.workspaceId);
        const name = args.name || `Skill: ${args.taskTitle.slice(0, 60)}`;
        const contentMd = skillMd(name, "DRAFT",
          `Powstał z zadania: „${args.taskTitle}”${args.taskRef ? ` (ref: ${args.taskRef})` : ""}.\n\n## Kroki\n1. Zweryfikuj dane u źródła (źródło + czas).\n2. Zaproponuj działanie, poczekaj na Gate 0.\n3. Wykonaj i zapieczętuj receipt.\n\nStatus: DRAFT nieaktywny — aktywacja tylko bramką właściciela w Skill Engine, granted ⊆ requested.`);
        const id = uid("loop-skill");
        const now = new Date();
        await ctx.db<typeof schema>().insert(schema.workspaceLoopSkills).values({
          id, workspaceId: wsId, loopId: args.loopId ?? null, name, contentMd,
          status: "draft", sourceRef: args.taskRef || args.taskTitle, createdAt: now, updatedAt: now,
        });
        const receipt = await seal(ctx, `Draft skillu z zadania: ${name}`, "workspace.skill.from_task",
          { workspaceId: wsId, loopId: args.loopId ?? null, skillId: id, taskRef: args.taskRef || null });
        ctx.invalidateQueries();
        return {
          skill: { id, name, status: "draft", fileName: `${id}.skill.md`, contentMd, sourceRef: args.taskRef || args.taskTitle },
          receipt,
        };
      },
    }),
    workspaceExport: defineAction({
      description: "Eksport workspace'ów/loopów/kontekstu/zadań/draftów skilli jako JSON osa-workspace-loops.v1, bez sekretów.",
      request: z.object({}),
      response: z.object({ exportJson: z.string(), detail: z.string() }),
      async handler(ctx) {
        const data = await readWorkspaceExport(ctx);
        return {
          exportJson: JSON.stringify(data, null, 2),
          detail: `Eksport ${data.workspaces.length} workspace'ów, ${data.loops.length} loopów, ${data.context.length} plików kontekstu. Bez sekretów.`,
        };
      },
    }),
    workspaceImport: defineAction({
      description: "Import JSON osa-workspace-loops.v1 za Gate 0 + receipt; istniejące id pomijane (bez nadpisywania).",
      request: z.object({ json: z.string().trim().min(2).max(1_000_000), gateApproved: z.literal(true) }),
      response: z.object({ inserted: z.number(), skipped: z.number(), receipt: receiptOut, detail: z.string() }),
      async handler(ctx, args) {
        requireOwner(ctx);
        let parsed: Record<string, unknown>;
        try { parsed = JSON.parse(args.json) as Record<string, unknown>; }
        catch { throw new Error("To nie jest poprawny JSON eksportu workspace."); }
        const data = validateWorkspaceImport(
          parsed.format === "osa-workspace-loops.v1" ? { workspaceLoops: parsed } : parsed);
        if (!data) throw new Error("Brak formatu osa-workspace-loops.v1 — import odrzucony, nic nie zapisano.");
        const r = await importWorkspaceRows(ctx, data);
        const receipt = await seal(ctx, "Import Workspace Loops", "workspace.import", r);
        ctx.invalidateQueries();
        return { ...r, receipt, detail: `Zaimportowano +${r.inserted} wierszy, pominięto istniejących ${r.skipped}.` };
      },
    }),
  };
}
