// Pomysły + Aktualności (APK v30) — prawdziwe sekcje jak dolne
// sekcje Muse, koniec GATED atrapy z v29.
//
// Pomysły: trwała tabela `ideas` w embedded SQLite. Własne dodawane
// w apce (tytuł/opis), statusy nowy/w toku/odrzucony/zrobiony, każda
// mutacja za bramką człowieka (gateApproved=true, confirm w UI) i
// tylko właściciel. Import z kolejki wyłącznie z prawdziwych danych
// lokalnej bazy: propozycje agentów Network Gate (ng_proposals
// pending, w tym Researchera) i kolejka misji frameworku (fw_queue
// queued). Brak takich wierszy = jawny GATED/UNKNOWN z powodem —
// findings nie są wymyślane.
//
// Aktualności (Feed): zero fikcyjnych newsów i zero osobnej tabeli
// newsów. Wpisy składane server-side z prawdziwych zdarzeń istniejących
// tabel embedded: receipti, anchory, rejestr kontraktu (bundle
// w settings), PR-y/runy z cache GitHub (github_cache — feed NIE robi
// fetcha sieciowego; brak cache = źródło UNKNOWN z powodem), dostawy
// pluginów, weryfikacje, powiadomienia, pomysły, audit Network Gate,
// wykonania skilli, zadania Code, runy frameworku, zdarzenia Karczmy.
// Każdy wpis: kategoria, źródło (tabela/miejsce) i czas zdarzenia.
// Pusta baza = uczciwy pusty stan. Nieprzeczytane liczone od
// feed_last_seen_at w settings (badge tylko prawdziwy licznik).
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import {
  CONTENT_CONTRACT_ID, GLOBAL_SETTINGS_KEY, mergeGlobalSettings,
} from "./globalSettings";

export const IDEA_STATUSES = ["new", "in_progress", "rejected", "done"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];
export const FEED_CATEGORIES = [
  "receipts", "anchors", "contracts", "prs", "plugins",
  "verifications", "notifications", "ideas", "system",
] as const;
export type FeedCategory = (typeof FEED_CATEGORIES)[number];

const ideaOut = z.object({
  id: z.number(),
  title: z.string(),
  description: z.string(),
  status: z.enum(IDEA_STATUSES),
  source: z.string(),
  sourceRef: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const queueCandidateOut = z.object({
  source: z.string(),
  sourceRef: z.string(),
  title: z.string(),
  description: z.string(),
  at: z.string(),
  alreadyImported: z.boolean(),
});
const queueOut = z.object({
  status: z.enum(["WORKING", "GATED"]),
  detail: z.string(),
  candidates: z.array(queueCandidateOut),
});
const ideasStateOut = z.object({
  ideas: z.array(ideaOut),
  counts: z.object({
    total: z.number(), new: z.number(), in_progress: z.number(),
    rejected: z.number(), done: z.number(),
  }),
  queue: queueOut,
  source: z.string(),
  updatedAt: z.string(),
});
const feedEntryOut = z.object({
  id: z.string(),
  category: z.enum(FEED_CATEGORIES),
  title: z.string(),
  detail: z.string(),
  source: z.string(),
  at: z.string(),
  receiptId: z.number().nullable(),
  ideaId: z.number().nullable(),
  url: z.string().nullable(),
  unread: z.boolean(),
});
const feedOut = z.object({
  entries: z.array(feedEntryOut),
  total: z.number(),
  unread: z.number(),
  lastSeenAt: z.string().nullable(),
  counts: z.array(z.object({ category: z.enum(FEED_CATEGORIES), count: z.number() })),
  sources: z.array(z.object({
    id: z.string(), label: z.string(),
    status: z.enum(["WORKING", "UNKNOWN", "GATED"]),
    detail: z.string(), count: z.number(),
  })),
  generatedAt: z.string(),
});

type IdeaRow = typeof schema.ideas.$inferSelect;
const toIdeaOut = (r: IdeaRow): z.infer<typeof ideaOut> => ({
  id: r.id, title: r.title, description: r.description, status: r.status,
  source: r.source, sourceRef: r.sourceRef,
  createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
});

function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error(
      "GATED: Pomysły/Aktualności — mutacje wymagają właściciela (embedded owner / rola owner); viewer read-only.",
    );
}
async function getSetting(ctx: Ctx, key: string): Promise<string | null> {
  const rows = await ctx.db<typeof schema>().select().from(schema.settings)
    .where(eq(schema.settings.key, key));
  return rows[0]?.value ?? null;
}
async function setSetting(ctx: Ctx, key: string, value: string): Promise<void> {
  await ctx.db<typeof schema>().insert(schema.settings).values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}

/** Kandydaci importu z kolejki: tylko prawdziwe wiersze lokalnej bazy. */
export async function readQueueCandidates(ctx: Ctx): Promise<z.infer<typeof queueOut>> {
  const db = ctx.db<typeof schema>();
  const existing = new Set(
    (await db.select().from(schema.ideas)).map((i) => i.sourceRef).filter(Boolean),
  );
  const candidates: z.infer<typeof queueCandidateOut>[] = [];
  const proposals = await db.select().from(schema.ngProposals)
    .where(eq(schema.ngProposals.status, "pending"))
    .orderBy(desc(schema.ngProposals.id)).limit(50);
  for (const p of proposals) {
    const ref = `ng_proposal:${p.id}`;
    candidates.push({
      source: "queue:network-gate", sourceRef: ref,
      title: p.title.slice(0, 200),
      description: `Propozycja agenta ${p.agentId} (Network Gate, pending): ${p.intent}`.slice(0, 2000),
      at: p.createdAt.toISOString(), alreadyImported: existing.has(ref),
    });
  }
  const queued = await db.select().from(schema.fwQueue)
    .where(eq(schema.fwQueue.status, "queued"))
    .orderBy(desc(schema.fwQueue.createdAt)).limit(50);
  for (const q of queued) {
    const mission = (await db.select().from(schema.fwMissions)
      .where(eq(schema.fwMissions.missionId, q.missionId)))[0];
    const ref = `fw_queue:${q.jobId}`;
    candidates.push({
      source: "queue:framework", sourceRef: ref,
      title: (mission?.objective ?? `Misja ${q.missionId}`).slice(0, 200),
      description: `Zadanie w kolejce frameworku (fw_queue ${q.jobId}, misja ${q.missionId})`.slice(0, 2000),
      at: q.createdAt.toISOString(), alreadyImported: existing.has(ref),
    });
  }
  if (candidates.length === 0) {
    return {
      status: "GATED",
      detail:
        "Brak propozycji w lokalnej kolejce embedded (ng_proposals pending = 0, fw_queue queued = 0). " +
        "Findings Researcherów nie są wymyślane — import GATED do czasu prawdziwej propozycji w Network Gate albo zadania w kolejce frameworku. Pomysł możesz dodać ręcznie.",
      candidates,
    };
  }
  return {
    status: "WORKING",
    detail: `W lokalnej kolejce: ${candidates.length} propozycji (${proposals.length} Network Gate, ${queued.length} framework), już zaimportowanych: ${candidates.filter((c) => c.alreadyImported).length}. Import za Gate 0, dedup po sourceRef.`,
    candidates,
  };
}

export async function readIdeasState(
  ctx: Ctx, status?: IdeaStatus,
): Promise<z.infer<typeof ideasStateOut>> {
  const db = ctx.db<typeof schema>();
  const all = await db.select().from(schema.ideas).orderBy(desc(schema.ideas.updatedAt));
  const counts = {
    total: all.length,
    new: all.filter((i) => i.status === "new").length,
    in_progress: all.filter((i) => i.status === "in_progress").length,
    rejected: all.filter((i) => i.status === "rejected").length,
    done: all.filter((i) => i.status === "done").length,
  };
  return {
    ideas: (status ? all.filter((i) => i.status === status) : all).map(toIdeaOut),
    counts,
    queue: await readQueueCandidates(ctx),
    source: "ideas (SQLite embedded) + kolejka ng_proposals/fw_queue",
    updatedAt: new Date().toISOString(),
  };
}

type FeedEntry = z.infer<typeof feedEntryOut>;
type FeedSource = z.infer<typeof feedOut>["sources"][number];

/** Feed z prawdziwych zdarzeń embedded; bez fetcha sieciowego. */
export async function readFeed(ctx: Ctx): Promise<{
  entries: FeedEntry[]; sources: FeedSource[]; lastSeenAt: string | null;
}> {
  const db = ctx.db<typeof schema>();
  const lastSeenAt = await getSetting(ctx, "feed_last_seen_at");
  const lastSeenMs = lastSeenAt ? Date.parse(lastSeenAt) : null;
  const entries: FeedEntry[] = [];
  const sources: FeedSource[] = [];
  const push = (e: Omit<FeedEntry, "unread">) => {
    entries.push({ ...e, unread: lastSeenMs === null || Date.parse(e.at) > lastSeenMs });
  };
  const src = (id: string, label: string, count: number, detail: string,
    status: FeedSource["status"] = "WORKING") =>
    sources.push({ id, label, status, detail, count });

  const receipts = await db.select().from(schema.receipts)
    .orderBy(desc(schema.receipts.id)).limit(100);
  let anchorCount = 0;
  for (const r of receipts) {
    push({
      id: `receipt:${r.id}`, category: "receipts",
      title: r.title,
      detail: `Receipt #${r.id} zapieczętowany · ${r.intent} · hash ${r.receiptHash.slice(0, 16)}… · anchor: ${r.anchorStatus}${r.agentName ? ` · agent: ${r.agentName}` : ""}`,
      source: "receipts (SQLite embedded)", at: r.createdAt.toISOString(),
      receiptId: r.id, ideaId: null, url: null,
    });
    if (r.anchorStatus === "anchored" && r.anchoredAt) {
      anchorCount++;
      push({
        id: `anchor:${r.id}`, category: "anchors",
        title: `Anchor receiptu #${r.id} on-chain`,
        detail: `Solana Devnet · tx ${r.anchorTx ?? "UNKNOWN"} · ${r.title}`,
        source: "receipts.anchor_tx/anchored_at", at: r.anchoredAt.toISOString(),
        receiptId: r.id, ideaId: null,
        url: r.anchorTx ? `https://explorer.solana.com/tx/${r.anchorTx}?cluster=devnet` : null,
      });
    } else if (r.anchorStatus === "queued") {
      anchorCount++;
      push({
        id: `anchor-queued:${r.id}`, category: "anchors",
        title: `Anchor receiptu #${r.id} w kolejce`,
        detail: `Czeka na wysyłkę on-chain (gate człowieka / saldo portfela Devnet) · ${r.title}`,
        source: "receipts.anchor_status=queued", at: r.createdAt.toISOString(),
        receiptId: r.id, ideaId: null, url: null,
      });
    }
  }
  src("receipts", "Receipti", receipts.length,
    receipts.length ? `${receipts.length} receiptów z łańcucha embedded` : "Łańcuch pusty — brak receiptów w bazie");
  src("anchors", "Anchory Solana Devnet", anchorCount,
    anchorCount ? `${anchorCount} anchorów (zakotwiczone + kolejka)` : "Brak anchorów w kolejce i on-chain");

  const verifs = await db.select().from(schema.verifications)
    .orderBy(desc(schema.verifications.id)).limit(50);
  for (const v of verifs) {
    let checks = "";
    try {
      const parsed = JSON.parse(v.checks) as { name: string; ok: boolean }[];
      checks = parsed.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}`).join(" · ");
    } catch { checks = "szczegóły sprawdzeń UNKNOWN (uszkodzony JSON)"; }
    push({
      id: `verification:${v.id}`, category: "verifications",
      title: `Weryfikacja receiptu: ${v.result.toUpperCase()}`,
      detail: checks, source: "verifications (SQLite embedded)",
      at: v.createdAt.toISOString(), receiptId: v.receiptId, ideaId: null, url: null,
    });
  }
  src("verifications", "Weryfikacje", verifs.length,
    verifs.length ? `${verifs.length} weryfikacji w historii` : "Brak weryfikacji w bazie");

  const notifs = await db.select().from(schema.notifications)
    .orderBy(desc(schema.notifications.id)).limit(50);
  for (const n of notifs) {
    push({
      id: `notification:${n.id}`, category: "notifications",
      title: n.title,
      detail: `${n.body}${n.readAt ? " · przeczytane" : " · nieprzeczytane"}`,
      source: `notifications (zdarzenie ${n.event})`,
      at: n.createdAt.toISOString(), receiptId: n.receiptId, ideaId: null, url: null,
    });
  }
  src("notifications", "Powiadomienia (inbox)", notifs.length,
    notifs.length ? `${notifs.length} powiadomień, nieprzeczytanych ${notifs.filter((n) => !n.readAt).length}` : "Inbox pusty");

  const deliveries = await db.select().from(schema.pluginDeliveries)
    .orderBy(desc(schema.pluginDeliveries.id)).limit(50);
  for (const d of deliveries) {
    push({
      id: `plugin-delivery:${d.id}`, category: "plugins",
      title: `Plugin ${d.pluginName}: ${d.event} ${d.ok === 1 ? "OK" : "FAIL"}`,
      detail: `${d.detail}${d.httpStatus ? ` · HTTP ${d.httpStatus}` : ""} · ${d.durationMs} ms`,
      source: "plugin_deliveries (log dostaw webhooków)",
      at: d.createdAt.toISOString(), receiptId: null, ideaId: null, url: null,
    });
  }
  src("plugins", "Pluginy (dostawy)", deliveries.length,
    deliveries.length ? `${deliveries.length} dostaw w logu` : "Brak dostaw pluginów w logu");

  // Rejestr kontraktu: bundle JSON w settings (tylko jeśli zaimportowany).
  const bundleRaw = await getSetting(ctx, "contract_registry_bundle");
  let contractCount = 0;
  if (bundleRaw) {
    try {
      const bundle = JSON.parse(bundleRaw) as Record<string, unknown>;
      const cReceipts = Array.isArray(bundle.receipts) ? bundle.receipts : [];
      const evidence = Array.isArray(bundle.evidence) ? bundle.evidence : [];
      for (const raw of cReceipts) {
        const r = (raw ?? {}) as Record<string, unknown>;
        const at = typeof r.finished_at === "string" ? r.finished_at : null;
        if (!at || Number.isNaN(Date.parse(at))) continue;
        contractCount++;
        push({
          id: `contract-receipt:${String(r.receipt_id ?? contractCount)}`,
          category: "contracts",
          title: `Kontrakt ${String(r.task_id ?? "?")}: ${String(r.verification ?? "UNKNOWN")}`,
          detail: `Receipt kontraktu ${String(r.receipt_id ?? "?")} · decyzja człowieka: ${String(r.human_decision ?? "UNKNOWN")} · koszt ${typeof r.cost_usd === "number" ? r.cost_usd : "UNKNOWN"} USD`,
          source: "rejestr kontraktu v0 (bundle w settings)",
          at, receiptId: null, ideaId: null, url: null,
        });
      }
      for (const raw of evidence) {
        const e = (raw ?? {}) as Record<string, unknown>;
        const at = typeof e.created_at === "string" ? e.created_at : null;
        if (!at || Number.isNaN(Date.parse(at))) continue;
        contractCount++;
        const claims = Array.isArray(e.claims)
          ? e.claims.filter((c): c is string => typeof c === "string").join(" · ") : "";
        push({
          id: `contract-evidence:${String(e.evidence_id ?? contractCount)}`,
          category: "contracts",
          title: `Evidence kontraktu (${String(e.type ?? "?")}) od ${String(e.created_by ?? "?")}`,
          detail: claims || "Brak claims w evidence",
          source: "rejestr kontraktu v0 (evidence w bundle)",
          at, receiptId: null, ideaId: null, url: null,
        });
      }
      src("contracts", "Kontrakty (rejestr v0)", contractCount,
        contractCount ? `${contractCount} zdarzeń kontraktu z bundle` : "Bundle bez datowanych zdarzeń");
    } catch {
      src("contracts", "Kontrakty (rejestr v0)", 0,
        "Bundle rejestru kontraktu uszkodzony (JSON) — zdarzenia UNKNOWN", "UNKNOWN");
    }
  } else {
    src("contracts", "Kontrakty (rejestr v0)", 0,
      "Rejestr kontraktu niezaimportowany w tej bazie — brak zdarzeń kontraktów (UNKNOWN, nie fikcja)", "UNKNOWN");
  }

  // PR-y/runy: tylko cache GitHub zapisany przez widok Repo/Code.
  // Feed nie robi fetcha — offline i deterministyczny; świeżość = fetchedAt.
  const ghRaw = await getSetting(ctx, "github_cache");
  let prCount = 0;
  if (ghRaw) {
    try {
      const gh = JSON.parse(ghRaw) as Record<string, unknown>;
      const fetchedAt = typeof gh.fetchedAt === "string" ? gh.fetchedAt : null;
      const pulls = Array.isArray(gh.pulls) ? gh.pulls : [];
      const runs = Array.isArray(gh.runs) ? gh.runs : [];
      for (const raw of pulls) {
        const p = (raw ?? {}) as Record<string, unknown>;
        const at = typeof p.updatedAt === "string" ? p.updatedAt : fetchedAt;
        if (!at || Number.isNaN(Date.parse(at))) continue;
        prCount++;
        push({
          id: `pr:${String(p.number ?? prCount)}`, category: "prs",
          title: `PR #${String(p.number ?? "?")}: ${String(p.title ?? "")}`,
          detail: `${p.draft === true ? "draft · " : ""}CI: ${typeof p.ciStatus === "string" ? p.ciStatus : "UNKNOWN (brak runa)"} · head ${String(p.headRef ?? "?")} · cache GitHub z ${fetchedAt ?? "UNKNOWN"}`,
          source: "github_cache (HazEOskA/osa-proof, publiczne GitHub API)",
          at, receiptId: null, ideaId: null,
          url: typeof p.url === "string" && p.url.startsWith("https://github.com/") ? p.url : null,
        });
      }
      for (const raw of runs.slice(0, 10)) {
        const r = (raw ?? {}) as Record<string, unknown>;
        const at = typeof r.createdAt === "string" ? r.createdAt : fetchedAt;
        if (!at || Number.isNaN(Date.parse(at))) continue;
        prCount++;
        push({
          id: `run:${String(r.id ?? prCount)}`, category: "prs",
          title: `Workflow ${String(r.name ?? "?")}: ${String(r.conclusion ?? r.status ?? "UNKNOWN")}`,
          detail: `branch ${String(r.branch ?? "?")} · cache GitHub z ${fetchedAt ?? "UNKNOWN"}`,
          source: "github_cache (workflow runs)",
          at, receiptId: null, ideaId: null,
          url: typeof r.url === "string" && r.url.startsWith("https://github.com/") ? r.url : null,
        });
      }
      src("prs", "PR-y i workflow (GitHub)", prCount,
        `Z cache GitHub (pobrano ${fetchedAt ?? "UNKNOWN"}${gh.stale === true ? ", STALE" : ""}); feed nie pobiera z sieci — odśwież w Repo/Code`);
    } catch {
      src("prs", "PR-y i workflow (GitHub)", 0,
        "Cache GitHub uszkodzony (JSON) — PR-y UNKNOWN", "UNKNOWN");
    }
  } else {
    src("prs", "PR-y i workflow (GitHub)", 0,
      "Brak cache GitHub w bazie — otwórz Repo/Code, żeby pobrać PR-y; feed offline nie wymyśla PR-ów (UNKNOWN)", "UNKNOWN");
  }

  const ideas = await db.select().from(schema.ideas)
    .orderBy(desc(schema.ideas.updatedAt)).limit(50);
  const statusPl: Record<IdeaStatus, string> = {
    new: "nowy", in_progress: "w toku", rejected: "odrzucony", done: "zrobiony",
  };
  for (const i of ideas) {
    const changed = i.updatedAt.getTime() !== i.createdAt.getTime();
    push({
      id: `idea:${i.id}:${i.updatedAt.getTime()}`, category: "ideas",
      title: changed ? `Pomysł zaktualizowany: ${i.title}` : `Nowy pomysł: ${i.title}`,
      detail: `Status: ${statusPl[i.status]} · źródło: ${i.source}${i.description ? ` · ${i.description.slice(0, 200)}` : ""}`,
      source: "ideas (SQLite embedded)",
      at: i.updatedAt.toISOString(), receiptId: null, ideaId: i.id, url: null,
    });
  }
  src("ideas", "Pomysły", ideas.length,
    ideas.length ? `${ideas.length} pomysłów w bazie` : "Brak pomysłów — dodaj pierwszy w sekcji Pomysły");

  // System: audit Network Gate, wykonania skilli, zadania Code, runy
  // frameworku, zdarzenia Karczmy — prawdziwe wiersze, jedna kategoria.
  let systemCount = 0;
  const ngAudit = await db.select().from(schema.ngAudit)
    .orderBy(desc(schema.ngAudit.id)).limit(30);
  for (const a of ngAudit) {
    systemCount++;
    push({
      id: `ng-audit:${a.id}`, category: "system",
      title: `Network Gate: ${a.event}`,
      detail: a.detail, source: "ng_audit (Network Gate)",
      at: a.createdAt.toISOString(), receiptId: null, ideaId: null, url: null,
    });
  }
  const skillRuns = await db.select().from(schema.skillExecutions)
    .orderBy(desc(schema.skillExecutions.createdAt)).limit(30);
  for (const s of skillRuns) {
    systemCount++;
    push({
      id: `skill-run:${s.id}`, category: "system",
      title: `Skill ${s.skillId}: ${s.status}`,
      detail: `projekt ${s.projectId} · executor ${s.executorId}${s.error ? ` · błąd: ${s.error}` : ""}${s.receiptId ? ` · receipt #${s.receiptId}` : ""}`,
      source: "skill_executions (Skill Engine)",
      at: s.createdAt.toISOString(), receiptId: s.receiptId, ideaId: null, url: null,
    });
  }
  const tasks = await db.select().from(schema.codeTasks)
    .orderBy(desc(schema.codeTasks.updatedAt)).limit(30);
  for (const t of tasks) {
    systemCount++;
    push({
      id: `code-task:${t.id}:${t.updatedAt.getTime()}`, category: "system",
      title: `Zadanie Code: ${t.title}`,
      detail: `status: ${t.status} · repo ${t.repo} · model ${t.model}`,
      source: "code_tasks (kolejka Code)",
      at: t.updatedAt.toISOString(), receiptId: null, ideaId: null, url: null,
    });
  }
  const fwRuns = await db.select().from(schema.fwRuns)
    .orderBy(desc(schema.fwRuns.createdAt)).limit(20);
  for (const r of fwRuns) {
    systemCount++;
    push({
      id: `fw-run:${r.runId}`, category: "system",
      title: `Run frameworku: ${r.verdict}`,
      detail: `misja ${r.missionId} · proof ${r.proofId} · tryb ${r.executorMode}`,
      source: "fw_runs (OSA Framework)",
      at: r.createdAt.toISOString(), receiptId: null, ideaId: null, url: null,
    });
  }
  const tavern = await db.select().from(schema.tavernEvents)
    .orderBy(desc(schema.tavernEvents.id)).limit(20);
  for (const e of tavern) {
    systemCount++;
    push({
      id: `tavern:${e.id}`, category: "system",
      title: `Karczma: ${e.type}`,
      detail: `sesja ${e.sessionId} · projekt ${e.projectId}`,
      source: "tavern_events (Karczma)",
      at: e.createdAt.toISOString(), receiptId: null, ideaId: null, url: null,
    });
  }
  src("system", "System (Network Gate/skille/Code/framework/Karczma)", systemCount,
    systemCount ? `${systemCount} zdarzeń systemowych` : "Brak zdarzeń systemowych w bazie");

  entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { entries, sources, lastSeenAt };
}


// --- Kontrakt contentu W ŚRODKU apki (v31, OSA-CONTENT-CONTRACT-001):
// agent globalnie ma ustawione robić content z pracy — bez zewnętrznego
// crona. Generator działa przy odczycie feedu/badge'y (otwarcie apki /
// sekcji) i na żądanie z ustawień globalnych. Kandydaci pomysłów tylko
// z prawdziwych zdarzeń embedded; dedup sourceRef; limit pending
// (status new) z ustawień globalnych — nadmiar czeka, nie znika.
// Aktualności składane wg feedPrompt z ustawień (readFeed wyżej);
// brak zdarzeń = cisza (zero wpisów), OFF = zero generacji.
export interface ContentContractState {
  contractId: string; enabled: boolean; maxPendingIdeas: number;
  feedPrompt: string; pendingIdeas: number; waitingCandidates: number;
  createdLastRun: number; lastRunAt: string | null;
  status: "WORKING" | "OFF" | "UNKNOWN"; detail: string; source: string;
}

async function readContentContractConfig(ctx: Ctx) {
  const raw = await getSetting(ctx, GLOBAL_SETTINGS_KEY);
  let parsed: unknown = null;
  try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
  return mergeGlobalSettings(parsed).contentContract;
}

interface IdeaCandidate { title: string; description: string; source: string; sourceRef: string; at: string }

async function contentCandidates(ctx: Ctx): Promise<IdeaCandidate[]> {
  const db = ctx.db<typeof schema>();
  const out: IdeaCandidate[] = [];
  const queue = await readQueueCandidates(ctx);
  for (const c of queue.candidates) {
    if (!c.alreadyImported) out.push({
      title: c.title, description: c.description,
      source: `content-contract:${c.source}`, sourceRef: c.sourceRef, at: c.at,
    });
  }
  const blocked = await db.select().from(schema.codeTasks)
    .where(eq(schema.codeTasks.status, "blocked")).orderBy(desc(schema.codeTasks.updatedAt)).limit(20);
  for (const task of blocked) out.push({
    title: `Odblokuj zadanie Code: ${task.title}`.slice(0, 200),
    description: `Zadanie Code #${task.id} ma status blocked (repo ${task.repo}, model ${task.model}). Ruch: nazwij blokadę i zdecyduj Gate 0 — kontynuacja, zmiana trasy albo odrzucenie. Źródło: code_tasks, akt. ${task.updatedAt.toISOString()}.`,
    source: "content-contract:code_tasks",
    sourceRef: `code_task_blocked:${task.id}:${task.updatedAt.getTime()}`,
    at: task.updatedAt.toISOString(),
  });
  const queuedAnchors = await db.select().from(schema.receipts)
    .where(eq(schema.receipts.anchorStatus, "queued")).orderBy(desc(schema.receipts.id)).limit(20);
  for (const r of queuedAnchors) out.push({
    title: `Zakotwicz receipt #${r.id} on-chain`.slice(0, 200),
    description: `Receipt „${r.title}” czeka w kolejce anchorów Solana Devnet. Ruch: sprawdź saldo portfela i wyślij anchor bramką człowieka. Źródło: receipts.anchor_status=queued, ${r.createdAt.toISOString()}.`,
    source: "content-contract:receipts",
    sourceRef: `anchor_queued:${r.id}`, at: r.createdAt.toISOString(),
  });
  const failedPlugins = await db.select().from(schema.pluginDeliveries)
    .where(eq(schema.pluginDeliveries.ok, 0)).orderBy(desc(schema.pluginDeliveries.id)).limit(20);
  const seenPlugin = new Set<string>();
  for (const d of failedPlugins) {
    if (seenPlugin.has(d.pluginName)) continue;
    seenPlugin.add(d.pluginName);
    out.push({
      title: `Napraw plugin ${d.pluginName}: dostawa ${d.event} FAIL`.slice(0, 200),
      description: `Ostatnia porażka: ${d.detail}${d.httpStatus ? ` · HTTP ${d.httpStatus}` : ""}. Ruch: test pinga i popraw manifest/URL za Gate 0. Źródło: plugin_deliveries, ${d.createdAt.toISOString()}.`,
      source: "content-contract:plugin_deliveries",
      sourceRef: `plugin_failed:${d.id}`, at: d.createdAt.toISOString(),
    });
  }
  const failedVerifs = await db.select().from(schema.verifications)
    .where(eq(schema.verifications.result, "fail")).orderBy(desc(schema.verifications.id)).limit(10);
  for (const v of failedVerifs) out.push({
    title: `Wyjaśnij failed weryfikację receiptu${v.receiptId ? ` #${v.receiptId}` : ""}`.slice(0, 200),
    description: `Weryfikacja FAIL (${v.checks.slice(0, 300)}). Ruch: przelicz łańcuch i nazwij przyczynę, CLAIM ≠ PROOF. Źródło: verifications, ${v.createdAt.toISOString()}.`,
    source: "content-contract:verifications",
    sourceRef: `verification_fail:${v.id}`, at: v.createdAt.toISOString(),
  });
  const failedSkills = await db.select().from(schema.skillExecutions)
    .where(eq(schema.skillExecutions.status, "failed")).orderBy(desc(schema.skillExecutions.createdAt)).limit(10);
  for (const s of failedSkills) out.push({
    title: `Napraw skill ${s.skillId}: wykonanie failed`.slice(0, 200),
    description: `Executor ${s.executorId}${s.error ? ` · błąd: ${s.error}` : ""}. Ruch: replay sesji i decyzja Gate 0. Źródło: skill_executions, ${s.createdAt.toISOString()}.`,
    source: "content-contract:skill_executions",
    sourceRef: `skill_failed:${s.id}`, at: s.createdAt.toISOString(),
  });
  out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return out;
}

export async function runContentContract(ctx: Ctx): Promise<ContentContractState> {
  const cfg = await readContentContractConfig(ctx);
  const db = ctx.db<typeof schema>();
  const ideas = await db.select().from(schema.ideas);
  const pending = ideas.filter((i) => i.status === "new").length;
  const prevRaw = await getSetting(ctx, "content_contract_state");
  let prev: Record<string, unknown> = {};
  try { prev = prevRaw ? JSON.parse(prevRaw) : {}; } catch { prev = {}; }
  if (!cfg.enabled) {
    return {
      contractId: CONTENT_CONTRACT_ID, enabled: false,
      maxPendingIdeas: cfg.maxPendingIdeas, feedPrompt: cfg.feedPrompt,
      pendingIdeas: pending, waitingCandidates: 0, createdLastRun: 0,
      lastRunAt: typeof prev.lastRunAt === "string" ? prev.lastRunAt : null,
      status: "OFF",
      detail: "Kontrakt contentu wyłączony w ustawieniach globalnych — agent nie generuje pomysłów ani aktualności z pracy.",
      source: "ustawienia globalne (contentContract) + ideas (SQLite)",
    };
  }
  const existing = new Set(ideas.map((i) => i.sourceRef).filter(Boolean));
  const candidates = (await contentCandidates(ctx)).filter((c) => !existing.has(c.sourceRef));
  const room = Math.max(0, cfg.maxPendingIdeas - pending);
  const toCreate = candidates.slice(0, room);
  const now = new Date();
  for (const c of toCreate) {
    await db.insert(schema.ideas).values({
      title: c.title, description: c.description, status: "new",
      source: c.source, sourceRef: c.sourceRef, createdAt: now, updatedAt: now,
    });
  }
  const waiting = candidates.length - toCreate.length;
  const state = {
    lastRunAt: now.toISOString(), created: toCreate.length, waiting,
  };
  await setSetting(ctx, "content_contract_state", JSON.stringify(state));
  if (toCreate.length) ctx.invalidateQueries();
  return {
    contractId: CONTENT_CONTRACT_ID, enabled: true,
    maxPendingIdeas: cfg.maxPendingIdeas, feedPrompt: cfg.feedPrompt,
    pendingIdeas: pending + toCreate.length, waitingCandidates: waiting,
    createdLastRun: toCreate.length, lastRunAt: state.lastRunAt,
    status: "WORKING",
    detail: candidates.length === 0
      ? "Brak nowych zdarzeń pracy do zamiany w pomysły — cisza, zero fikcyjnego contentu. Aktualności wg promptu z ustawień globalnych."
      : `Z prawdziwej pracy: utworzono ${toCreate.length} pomysłów pending (limit ${cfg.maxPendingIdeas}), czeka ${waiting}. Statusy zmienia tylko Gate 0 Osy.`,
    source: "ustawienia globalne (contentContract) + zdarzenia embedded (ng_proposals/fw_queue/code_tasks/receipts/plugin_deliveries/verifications/skill_executions)",
  };
}

const contentContractOut = z.object({
  contractId: z.string(), enabled: z.boolean(), maxPendingIdeas: z.number(),
  feedPrompt: z.string(), pendingIdeas: z.number(), waitingCandidates: z.number(),
  createdLastRun: z.number(), lastRunAt: z.string().nullable(),
  status: z.enum(["WORKING", "OFF", "UNKNOWN"]), detail: z.string(), source: z.string(),
});

export function ideasFeedActions() {
  return {
    ideasList: defineAction({
      description:
        "Pomysły z embedded SQLite: lista (opcjonalny filtr statusu nowy/w toku/odrzucony/zrobiony), liczniki per status i stan importu z lokalnej kolejki propozycji (Network Gate/fw_queue; brak danych = GATED z powodem).",
      request: z.object({ status: z.enum(IDEA_STATUSES).optional() }),
      response: ideasStateOut,
      async handler(ctx, args) {
        return readIdeasState(ctx, args.status);
      },
    }),

    ideasCreate: defineAction({
      description:
        "Dodaje własny pomysł (tytuł/opis) do tabeli ideas. Mutacja właściciela za Gate 0 (gateApproved=true z confirm w apce); status startowy nowy, źródło manual.",
      request: z.object({
        title: z.string().trim().min(1).max(200),
        description: z.string().trim().max(2000).default(""),
        gateApproved: z.literal(true),
      }),
      response: z.object({ idea: ideaOut, state: ideasStateOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const now = new Date();
        const inserted = await db.insert(schema.ideas).values({
          title: args.title, description: args.description,
          status: "new", source: "manual", sourceRef: null,
          createdAt: now, updatedAt: now,
        }).returning();
        const row = inserted[0];
        if (!row) throw new Error("Nie udało się zapisać pomysłu.");
        ctx.invalidateQueries();
        return { idea: toIdeaOut(row), state: await readIdeasState(ctx) };
      },
    }),

    ideasUpdate: defineAction({
      description:
        "Zmiana pomysłu (tytuł/opis/status nowy/w toku/odrzucony/zrobiony) wyłącznie bramką człowieka Gate 0 (gateApproved=true) i tylko właściciel. Bez bramki status się nie zmienia.",
      request: z.object({
        id: z.number().int().positive(),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().max(2000).optional(),
        status: z.enum(IDEA_STATUSES).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ idea: ideaOut, state: ideasStateOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const existing = (await db.select().from(schema.ideas)
          .where(eq(schema.ideas.id, args.id)))[0];
        if (!existing) throw new Error(`Nie ma pomysłu o id ${args.id}.`);
        const updated = await db.update(schema.ideas).set({
          title: args.title ?? existing.title,
          description: args.description ?? existing.description,
          status: args.status ?? existing.status,
          updatedAt: new Date(),
        }).where(eq(schema.ideas.id, args.id)).returning();
        const row = updated[0];
        if (!row) throw new Error("Nie udało się zaktualizować pomysłu.");
        ctx.invalidateQueries();
        return { idea: toIdeaOut(row), state: await readIdeasState(ctx) };
      },
    }),

    ideasDelete: defineAction({
      description:
        "Usuwa pomysł z tabeli ideas wyłącznie bramką człowieka Gate 0 (gateApproved=true) i tylko właściciel.",
      request: z.object({
        id: z.number().int().positive(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ deleted: z.boolean(), state: ideasStateOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const existing = (await db.select().from(schema.ideas)
          .where(eq(schema.ideas.id, args.id)))[0];
        if (!existing) throw new Error(`Nie ma pomysłu o id ${args.id}.`);
        await db.delete(schema.ideas).where(eq(schema.ideas.id, args.id));
        ctx.invalidateQueries();
        return { deleted: true, state: await readIdeasState(ctx) };
      },
    }),

    ideasImportQueue: defineAction({
      description:
        "Import pomysłów z lokalnej kolejki propozycji (ng_proposals pending + fw_queue queued) za Gate 0, dedup po sourceRef. Brak prawdziwych propozycji w bazie = GATED z powodem, zero wymyślonych findings Researcherów.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: z.object({
        status: z.enum(["WORKING", "GATED"]),
        imported: z.number(), skipped: z.number(), detail: z.string(),
        state: ideasStateOut,
      }),
      async handler(ctx) {
        requireOwner(ctx);
        const queue = await readQueueCandidates(ctx);
        if (queue.status === "GATED") {
          return {
            status: "GATED" as const, imported: 0, skipped: 0,
            detail: queue.detail, state: await readIdeasState(ctx),
          };
        }
        const db = ctx.db<typeof schema>();
        let imported = 0;
        let skipped = 0;
        for (const c of queue.candidates) {
          if (c.alreadyImported) { skipped++; continue; }
          const now = new Date();
          await db.insert(schema.ideas).values({
            title: c.title, description: c.description, status: "new",
            source: c.source, sourceRef: c.sourceRef,
            createdAt: now, updatedAt: now,
          });
          imported++;
        }
        ctx.invalidateQueries();
        return {
          status: "WORKING" as const, imported, skipped,
          detail: `Zaimportowano ${imported} pomysłów z lokalnej kolejki, pominięto ${skipped} już obecnych (dedup sourceRef).`,
          state: await readIdeasState(ctx),
        };
      },
    }),

    feedList: defineAction({
      description:
        "Aktualności (Feed) z prawdziwych zdarzeń embedded backendu: receipti, anchory, kontrakty, PR-y z cache GitHub, pluginy, weryfikacje, powiadomienia, pomysły, system. Źródło+czas per wpis, liczniki kategorii, status źródeł (brak danych = UNKNOWN z powodem), nieprzeczytane od feed_last_seen_at. Zero fikcyjnych newsów, zero fetcha sieciowego.",
      request: z.object({
        category: z.enum(FEED_CATEGORIES).optional(),
        limit: z.number().int().min(1).max(300).default(100),
      }),
      response: feedOut,
      async handler(ctx, args) {
        await runContentContract(ctx);
        const { entries, sources, lastSeenAt } = await readFeed(ctx);
        const filtered = args.category
          ? entries.filter((e) => e.category === args.category) : entries;
        return {
          entries: filtered.slice(0, args.limit),
          total: filtered.length,
          unread: entries.filter((e) => e.unread).length,
          lastSeenAt,
          counts: FEED_CATEGORIES.map((category) => ({
            category, count: entries.filter((e) => e.category === category).length,
          })),
          sources,
          generatedAt: new Date().toISOString(),
        };
      },
    }),

    feedMarkRead: defineAction({
      description:
        "Oznacza Aktualności jako przeczytane (feed_last_seen_at = teraz w settings); badge nieprzeczytanych wraca do prawdziwego 0. Tylko właściciel.",
      request: z.object({}),
      response: z.object({ lastSeenAt: z.string(), unread: z.number() }),
      async handler(ctx) {
        requireOwner(ctx);
        const now = new Date().toISOString();
        await setSetting(ctx, "feed_last_seen_at", now);
        ctx.invalidateQueries();
        const { entries } = await readFeed(ctx);
        return { lastSeenAt: now, unread: entries.filter((e) => e.unread).length };
      },
    }),

    ideasFeedBadges: defineAction({
      description:
        "Prawdziwe liczniki badge'y docka: nowe pomysły (status new) i nieprzeczytane aktualności (zdarzenia po feed_last_seen_at). Zero fikcyjnych liczb.",
      request: z.object({}),
      response: z.object({
        newIdeas: z.number(), totalIdeas: z.number(),
        unreadFeed: z.number(), totalFeed: z.number(),
        source: z.string(), updatedAt: z.string(),
      }),
      async handler(ctx) {
        await runContentContract(ctx);
        const db = ctx.db<typeof schema>();
        const ideas = await db.select().from(schema.ideas);
        const { entries } = await readFeed(ctx);
        return {
          newIdeas: ideas.filter((i) => i.status === "new").length,
          totalIdeas: ideas.length,
          unreadFeed: entries.filter((e) => e.unread).length,
          totalFeed: entries.length,
          source: "ideas + feed zdarzeń embedded (SQLite)",
          updatedAt: new Date().toISOString(),
        };
      },
    }),

    contentContractStatus: defineAction({
      description:
        "Status kontraktu contentu OSA-CONTENT-CONTRACT-001 z ustawień globalnych: ON/OFF, limit pending, prompt feedu, pending/czekający kandydaci, ostatni przebieg generatora. Bez zewnętrznego crona — agent robi content z pracy w środku apki.",
      request: z.object({}),
      response: z.object({ contract: contentContractOut }),
      async handler(ctx) {
        return { contract: await runContentContract(ctx) };
      },
    }),

    contentContractRun: defineAction({
      description:
        "Ręczny przebieg generatora kontraktu contentu (właściciel): pomysły z prawdziwych zdarzeń pracy do limitu pending, dedup sourceRef, nadmiar czeka; OFF w ustawieniach = zero generacji. Statusy pomysłów dalej tylko Gate 0.",
      request: z.object({}),
      response: z.object({ contract: contentContractOut, state: ideasStateOut }),
      async handler(ctx) {
        requireOwner(ctx);
        const contract = await runContentContract(ctx);
        return { contract, state: await readIdeasState(ctx) };
      },
    }),
  };
}

// --- Eksport/import z konfiguracją (backup): sekcja ideasFeed
// w eksporcie stanu, walidacja przed zapisem, dedup bez nadpisywania.
export async function readIdeasFeedExport(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.ideas).orderBy(desc(schema.ideas.id));
  return {
    ideas: rows.map((r) => ({
      id: r.id, title: r.title, description: r.description, status: r.status,
      source: r.source, sourceRef: r.sourceRef,
      createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
    })),
    feedLastSeenAt: await getSetting(ctx, "feed_last_seen_at"),
  };
}

export interface IdeasFeedImport {
  ideas: {
    title: string; description: string; status: IdeaStatus;
    source: string; sourceRef: string | null;
    createdAt: Date; updatedAt: Date;
  }[];
  feedLastSeenAt: string | null;
}

export function validateIdeasFeedImport(
  parsed: Record<string, unknown>,
): IdeasFeedImport | null {
  if (parsed.ideasFeed === undefined || parsed.ideasFeed === null) return null;
  const section = parsed.ideasFeed as Record<string, unknown>;
  if (typeof section !== "object" || Array.isArray(section))
    throw new Error("Sekcja ideasFeed eksportu ma zły kształt — import odrzucony, nic nie zapisano.");
  const raw = section.ideas ?? [];
  if (!Array.isArray(raw))
    throw new Error("ideasFeed.ideas nie jest listą — import odrzucony, nic nie zapisano.");
  const ideas = raw.map((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new Error(`ideasFeed.ideas[${i}] nie jest obiektem — import odrzucony, nic nie zapisano.`);
    const r = item as Record<string, unknown>;
    const title = typeof r.title === "string" ? r.title.trim().slice(0, 200) : "";
    if (!title)
      throw new Error(`ideasFeed.ideas[${i}] bez tytułu — import odrzucony, nic nie zapisano.`);
    const status = (IDEA_STATUSES as readonly string[]).includes(r.status as string)
      ? (r.status as IdeaStatus) : "new";
    const dateOf = (v: unknown) => {
      const d = typeof v === "string" || typeof v === "number" ? new Date(v) : new Date();
      return Number.isNaN(d.getTime()) ? new Date() : d;
    };
    return {
      title,
      description: typeof r.description === "string" ? r.description.slice(0, 2000) : "",
      status,
      source: typeof r.source === "string" && r.source ? r.source.slice(0, 80) : "manual",
      sourceRef: typeof r.sourceRef === "string" && r.sourceRef ? r.sourceRef.slice(0, 200) : null,
      createdAt: dateOf(r.createdAt),
      updatedAt: dateOf(r.updatedAt),
    };
  });
  const feedLastSeenAt =
    typeof section.feedLastSeenAt === "string" &&
    !Number.isNaN(Date.parse(section.feedLastSeenAt))
      ? section.feedLastSeenAt : null;
  return { ideas, feedLastSeenAt };
}

export async function importIdeasFeedRows(
  ctx: Ctx, input: IdeasFeedImport | null,
): Promise<{ inserted: number; skipped: number }> {
  if (!input) return { inserted: 0, skipped: 0 };
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.ideas);
  const keys = new Set(existing.map((i) =>
    i.sourceRef ? `ref:${i.sourceRef}` : `t:${i.title}|${i.createdAt.toISOString()}`));
  let inserted = 0;
  let skipped = 0;
  for (const idea of input.ideas) {
    const key = idea.sourceRef
      ? `ref:${idea.sourceRef}` : `t:${idea.title}|${idea.createdAt.toISOString()}`;
    if (keys.has(key)) { skipped++; continue; }
    await db.insert(schema.ideas).values(idea);
    keys.add(key);
    inserted++;
  }
  if (input.feedLastSeenAt) {
    const current = await getSetting(ctx, "feed_last_seen_at");
    if (!current || Date.parse(input.feedLastSeenAt) > Date.parse(current))
      await setSetting(ctx, "feed_last_seen_at", input.feedLastSeenAt);
  }
  return { inserted, skipped };
}
