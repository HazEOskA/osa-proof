// Network Gate (APK v22) — koordynacja agentów w OSA Proof.
//
// Koncepcja inspirowana Network-AI (MIT, autor: Jovan Marinovic,
// github.com/Jovancoding/Network-AI): sygnalizacja agentów, budżety,
// kill switch i przepływ propose -> bramka -> commit. Implementacja
// w 100% własna OSA na lokalnej bazie SQLite apki — zero kodu upstream.
//
// Zasady (CLAIM ≠ PROOF, fail-closed):
// - Propose NIE commituje. Commit istnieje wyłącznie jako zatwierdzenie
//   bramki człowieka (ngDecideProposal z gateApproved=true) i pieczętuje
//   receipt Ed25519 w istniejącym łańcuchu OSA Proof (seal wstrzyknięty
//   z actions.ts — ten sam kod co createReceipt, bez duplikacji łańcucha).
// - Kill switch (globalny STOP) blokuje każdy commit; sygnał agenta
//   inny niż GO też blokuje commit; STOP blokuje nawet propose.
// - Budżety tokenów/kosztów per agent i globalny: commit, który by je
//   przekroczył, jest blokowany (budget-block). Budżet 0 = bez limitu.
//   Zużycie rośnie tylko przy udanym commicie, o estymatę z propozycji.
// - Każde zdarzenie (propose/approve/reject/commit/kill/budget-block/
//   signal-block oraz mutacje konfiguracji) ląduje w ng_audit.
// - Mutacje wymagają właściciela (embedded owner / rola owner);
//   ngGetState jest read-only (member w trybie zdalnym widzi stan).
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

export const NG_ATTRIBUTION =
  "Koncepcja koordynacji inspirowana Network-AI (MIT, Jovan Marinovic, github.com/Jovancoding/Network-AI); implementacja własna OSA Proof, bez kodu upstream.";

export type NgSignal = "GO" | "WAIT" | "STOP";
export type SealReceipt = (
  ctx: Ctx,
  args: { title: string; intent: string; payloadValue: unknown; agentName: string },
) => Promise<{ id: number; receiptHash: string }>;

type AgentRow = typeof schema.ngAgents.$inferSelect;
type ProposalRow = typeof schema.ngProposals.$inferSelect;

const signalEnum = z.enum(["GO", "WAIT", "STOP"]);
const agentOut = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  signal: signalEnum,
  tokenBudget: z.number(),
  costBudgetCents: z.number(),
  tokensUsed: z.number(),
  costUsedCents: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const proposalOut = z.object({
  id: z.string(),
  agentId: z.string(),
  agentName: z.string(),
  title: z.string(),
  intent: z.string(),
  payload: z.string(),
  estTokens: z.number(),
  estCostCents: z.number(),
  status: z.enum(["pending", "rejected", "committed"]),
  receiptId: z.number().nullable(),
  receiptHash: z.string().nullable(),
  decidedAt: z.string().nullable(),
  committedAt: z.string().nullable(),
  createdAt: z.string(),
});
const auditOut = z.object({
  id: z.number(),
  event: z.string(),
  agentId: z.string().nullable(),
  proposalId: z.string().nullable(),
  detail: z.string(),
  createdAt: z.string(),
});
const stateOut = z.object({
  killSwitch: z.boolean(),
  global: z.object({
    tokenBudget: z.number(),
    costBudgetCents: z.number(),
    tokensUsed: z.number(),
    costUsedCents: z.number(),
  }),
  agents: z.array(agentOut),
  proposals: z.array(proposalOut),
  audit: z.array(auditOut),
  pendingCount: z.number(),
  attribution: z.string(),
});

function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error(
      "GATED: Network Gate — mutacje wymagają właściciela (embedded owner / rola owner); viewer read-only.",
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

async function audit(
  ctx: Ctx,
  event: string,
  detail: string,
  agentId?: string | null,
  proposalId?: string | null,
): Promise<void> {
  await ctx.db<typeof schema>().insert(schema.ngAudit).values({
    event,
    detail: detail.slice(0, 500),
    agentId: agentId ?? null,
    proposalId: proposalId ?? null,
  });
}

/** Seed startowy przy pustej tabeli: ci sami agenci co rejestr kontraktu v0. */
async function ensureAgents(ctx: Ctx): Promise<AgentRow[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.ngAgents).orderBy(asc(schema.ngAgents.createdAt));
  if (rows.length > 0) return rows;
  const seed = [
    { id: "osman", name: "Osman", role: "orchestrator", signal: "GO" as NgSignal },
    { id: "osa-researcher", name: "OSA Researcher", role: "researcher", signal: "WAIT" as NgSignal },
    { id: "osa-reviewer", name: "OSA Reviewer", role: "reviewer", signal: "WAIT" as NgSignal },
  ];
  for (const s of seed)
    await db.insert(schema.ngAgents).values({ ...s, tokenBudget: 100_000, costBudgetCents: 500 });
  await audit(ctx, "agent", "Seed Network Gate: Osman (GO), OSA Researcher (WAIT), OSA Reviewer (WAIT).");
  return db.select().from(schema.ngAgents).orderBy(asc(schema.ngAgents.createdAt));
}

async function globalBudgets(ctx: Ctx): Promise<{ tokenBudget: number; costBudgetCents: number }> {
  const [tok, cost] = await Promise.all([
    getSetting(ctx, "ng_global_token_budget"),
    getSetting(ctx, "ng_global_cost_budget_cents"),
  ]);
  const num = (v: string | null, dflt: number) => {
    if (v === null) return dflt;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : dflt;
  };
  return { tokenBudget: num(tok, 250_000), costBudgetCents: num(cost, 1000) };
}

async function killSwitchOn(ctx: Ctx): Promise<boolean> {
  return (await getSetting(ctx, "ng_kill_switch")) === "on";
}

function agentToOut(a: AgentRow): z.infer<typeof agentOut> {
  return {
    id: a.id,
    name: a.name,
    role: a.role,
    signal: a.signal,
    tokenBudget: a.tokenBudget,
    costBudgetCents: a.costBudgetCents,
    tokensUsed: a.tokensUsed,
    costUsedCents: a.costUsedCents,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}
function proposalToOut(p: ProposalRow, agentName: string): z.infer<typeof proposalOut> {
  return {
    id: p.id,
    agentId: p.agentId,
    agentName,
    title: p.title,
    intent: p.intent,
    payload: p.payload,
    estTokens: p.estTokens,
    estCostCents: p.estCostCents,
    status: p.status,
    receiptId: p.receiptId,
    receiptHash: p.receiptHash,
    decidedAt: p.decidedAt ? p.decidedAt.toISOString() : null,
    committedAt: p.committedAt ? p.committedAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
  };
}

export async function readNetworkGateState(ctx: Ctx): Promise<z.infer<typeof stateOut>> {
  const db = ctx.db<typeof schema>();
  const agents = await ensureAgents(ctx);
  const nameById = new Map(agents.map((a) => [a.id, a.name]));
  const proposals = await db
    .select()
    .from(schema.ngProposals)
    .orderBy(desc(schema.ngProposals.createdAt))
    .limit(50);
  const auditRows = await db
    .select()
    .from(schema.ngAudit)
    .orderBy(desc(schema.ngAudit.id))
    .limit(100);
  const budgets = await globalBudgets(ctx);
  return {
    killSwitch: await killSwitchOn(ctx),
    global: {
      ...budgets,
      tokensUsed: agents.reduce((s, a) => s + a.tokensUsed, 0),
      costUsedCents: agents.reduce((s, a) => s + a.costUsedCents, 0),
    },
    agents: agents.map(agentToOut),
    proposals: proposals.map((p) => proposalToOut(p, nameById.get(p.agentId) ?? p.agentId)),
    audit: auditRows.map((r) => ({
      id: r.id,
      event: r.event,
      agentId: r.agentId,
      proposalId: r.proposalId,
      detail: r.detail,
      createdAt: r.createdAt.toISOString(),
    })),
    pendingCount: proposals.filter((p) => p.status === "pending").length,
    attribution: NG_ATTRIBUTION,
  };
}

function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || `agent-${Date.now().toString(36)}`;
}

const budgetIn = z.number().int().min(0).max(1_000_000_000);

export function networkGateActions(sealReceipt: SealReceipt) {
  return {
    ngGetState: defineAction({
      description:
        "Network Gate: agenci ze sygnalizacją GO/WAIT/STOP, budżety tokenów/kosztów per agent i globalny, kill switch, propozycje (pending/rejected/committed z receiptem) i audit log zdarzeń. Koncepcja inspirowana Network-AI (MIT, Jovan Marinovic), implementacja własna OSA.",
      request: z.object({}),
      response: stateOut,
      async handler(ctx) {
        return readNetworkGateState(ctx);
      },
    }),

    ngUpsertAgent: defineAction({
      description:
        "Network Gate: dodaje albo aktualizuje agenta (nazwa, rola, sygnał GO/WAIT/STOP, budżety tokenów/kosztów; 0 = bez limitu). Wymaga gate człowieka i właściciela.",
      request: z.object({
        id: z.string().trim().min(1).max(60).optional(),
        name: z.string().trim().min(1).max(60),
        role: z.string().trim().max(60).optional(),
        signal: signalEnum.optional(),
        tokenBudget: budgetIn.optional(),
        costBudgetCents: budgetIn.optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ agent: agentOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const agents = await ensureAgents(ctx);
        const id = args.id ?? slugify(args.name);
        const existing = agents.find((a) => a.id === id);
        if (existing) {
          const [row] = await db
            .update(schema.ngAgents)
            .set({
              name: args.name,
              role: args.role ?? existing.role,
              signal: args.signal ?? existing.signal,
              tokenBudget: args.tokenBudget ?? existing.tokenBudget,
              costBudgetCents: args.costBudgetCents ?? existing.costBudgetCents,
              updatedAt: new Date(),
            })
            .where(eq(schema.ngAgents.id, id))
            .returning();
          if (!row) throw new Error("Nie udało się zaktualizować agenta Network Gate.");
          await audit(ctx, "agent", `Agent ${row.name} zaktualizowany (sygnał ${row.signal}).`, row.id);
          ctx.invalidateQueries();
          return { agent: agentToOut(row) };
        }
        const [row] = await db
          .insert(schema.ngAgents)
          .values({
            id,
            name: args.name,
            role: args.role ?? "",
            signal: args.signal ?? "WAIT",
            tokenBudget: args.tokenBudget ?? 100_000,
            costBudgetCents: args.costBudgetCents ?? 500,
          })
          .returning();
        if (!row) throw new Error("Nie udało się dodać agenta Network Gate.");
        await audit(ctx, "agent", `Agent ${row.name} dodany (sygnał ${row.signal}).`, row.id);
        ctx.invalidateQueries();
        return { agent: agentToOut(row) };
      },
    }),

    ngSetSignal: defineAction({
      description:
        "Network Gate: ustawia sygnalizację agenta GO/WAIT/STOP. Commit wymaga GO; STOP blokuje też propose. Wymaga gate człowieka i właściciela.",
      request: z.object({
        agentId: z.string().trim().min(1).max(60),
        signal: signalEnum,
        gateApproved: z.literal(true),
      }),
      response: z.object({ agent: agentOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        await ensureAgents(ctx);
        const [row] = await db
          .update(schema.ngAgents)
          .set({ signal: args.signal, updatedAt: new Date() })
          .where(eq(schema.ngAgents.id, args.agentId))
          .returning();
        if (!row) throw new Error(`Nie ma agenta Network Gate o id ${args.agentId}.`);
        await audit(ctx, "signal", `Sygnał ${row.name}: ${args.signal}.`, row.id);
        ctx.invalidateQueries();
        return { agent: agentToOut(row) };
      },
    }),

    ngSetBudgets: defineAction({
      description:
        "Network Gate: ustawia budżety tokenów/kosztów per agent i/lub globalny (0 = bez limitu). Commit przekraczający budżet jest blokowany. Wymaga gate człowieka i właściciela.",
      request: z.object({
        agentId: z.string().trim().min(1).max(60).optional(),
        tokenBudget: budgetIn.optional(),
        costBudgetCents: budgetIn.optional(),
        globalTokenBudget: budgetIn.optional(),
        globalCostBudgetCents: budgetIn.optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ ok: z.boolean(), detail: z.string() }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const parts: string[] = [];
        if (args.agentId) {
          await ensureAgents(ctx);
          const rows = await db
            .select()
            .from(schema.ngAgents)
            .where(eq(schema.ngAgents.id, args.agentId));
          const agent = rows[0];
          if (!agent) throw new Error(`Nie ma agenta Network Gate o id ${args.agentId}.`);
          await db
            .update(schema.ngAgents)
            .set({
              tokenBudget: args.tokenBudget ?? agent.tokenBudget,
              costBudgetCents: args.costBudgetCents ?? agent.costBudgetCents,
              updatedAt: new Date(),
            })
            .where(eq(schema.ngAgents.id, agent.id));
          parts.push(`budżet ${agent.name}`);
          await audit(
            ctx,
            "budget",
            `Budżet ${agent.name}: tokeny ${args.tokenBudget ?? agent.tokenBudget}, koszt ${args.costBudgetCents ?? agent.costBudgetCents} centów (0 = bez limitu).`,
            agent.id,
          );
        }
        if (args.globalTokenBudget !== undefined || args.globalCostBudgetCents !== undefined) {
          const cur = await globalBudgets(ctx);
          const tok = args.globalTokenBudget ?? cur.tokenBudget;
          const cost = args.globalCostBudgetCents ?? cur.costBudgetCents;
          await setSetting(ctx, "ng_global_token_budget", String(tok));
          await setSetting(ctx, "ng_global_cost_budget_cents", String(cost));
          parts.push("budżet globalny");
          await audit(ctx, "budget", `Budżet globalny: tokeny ${tok}, koszt ${cost} centów (0 = bez limitu).`);
        }
        if (parts.length === 0) throw new Error("Brak budżetu do ustawienia.");
        ctx.invalidateQueries();
        return { ok: true, detail: `Ustawiono: ${parts.join(", ")}.` };
      },
    }),

    ngSetKillSwitch: defineAction({
      description:
        "Network Gate: globalny kill switch (STOP). Włączony blokuje każdy commit propozycji do czasu wyłączenia przez człowieka. Wymaga gate człowieka i właściciela.",
      request: z.object({ enabled: z.boolean(), gateApproved: z.literal(true) }),
      response: z.object({ killSwitch: z.boolean() }),
      async handler(ctx, args) {
        requireOwner(ctx);
        await setSetting(ctx, "ng_kill_switch", args.enabled ? "on" : "off");
        await audit(
          ctx,
          "kill",
          args.enabled
            ? "Kill switch WŁĄCZONY — globalny STOP, commity zablokowane."
            : "Kill switch wyłączony — commity znowu możliwe za bramką człowieka.",
        );
        ctx.invalidateQueries();
        return { killSwitch: args.enabled };
      },
    }),

    ngPropose: defineAction({
      description:
        "Network Gate: agent proponuje zmianę/akcję (tytuł, intencja, payload, estymata tokenów/kosztu). Propose NIE commituje i nie pieczętuje receiptu — czeka na bramkę człowieka. Agent ze sygnałem STOP nie może proponować.",
      request: z.object({
        agentId: z.string().trim().min(1).max(60),
        title: z.string().trim().min(1).max(120),
        intent: z.string().trim().min(1).max(300),
        payloadText: z.string().trim().min(1).max(20000),
        estTokens: z.number().int().min(0).max(1_000_000_000).default(0),
        estCostCents: z.number().int().min(0).max(1_000_000_000).default(0),
      }),
      response: z.object({ proposal: proposalOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const agents = await ensureAgents(ctx);
        const agent = agents.find((a) => a.id === args.agentId);
        if (!agent) throw new Error(`Nie ma agenta Network Gate o id ${args.agentId}.`);
        if (agent.signal === "STOP") {
          await audit(ctx, "signal-block", `Propose odrzucone: ${agent.name} ma sygnał STOP.`, agent.id);
          throw new Error(`Agent ${agent.name} ma sygnał STOP — propose zablokowane.`);
        }
        const id = `ngp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        const [row] = await db
          .insert(schema.ngProposals)
          .values({
            id,
            agentId: agent.id,
            title: args.title,
            intent: args.intent,
            payload: args.payloadText,
            estTokens: args.estTokens,
            estCostCents: args.estCostCents,
            status: "pending",
          })
          .returning();
        if (!row) throw new Error("Nie udało się zapisać propozycji Network Gate.");
        await audit(
          ctx,
          "propose",
          `${agent.name} proponuje: „${row.title}” (est. ${row.estTokens} tokenów, ${row.estCostCents} centów). Czeka na bramkę człowieka — bez commita.`,
          agent.id,
          row.id,
        );
        ctx.invalidateQueries();
        return { proposal: proposalToOut(row, agent.name) };
      },
    }),

    ngDecideProposal: defineAction({
      description:
        "Network Gate: bramka człowieka nad propozycją. approve = commit: sprawdza kill switch, sygnał GO i budżety (blokada = audit + propozycja zostaje pending), potem pieczętuje receipt Ed25519 w łańcuchu OSA Proof i obciąża budżety estymatą. reject = odrzucenie bez commita i bez receiptu. Bez gateApproved=true commit nie istnieje.",
      request: z.object({
        proposalId: z.string().trim().min(1).max(80),
        decision: z.enum(["approve", "reject"]),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        ok: z.boolean(),
        blocked: z.string().nullable(),
        detail: z.string(),
        proposal: proposalOut,
        receiptId: z.number().nullable(),
        receiptHash: z.string().nullable(),
      }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const agents = await ensureAgents(ctx);
        const rows = await db
          .select()
          .from(schema.ngProposals)
          .where(eq(schema.ngProposals.id, args.proposalId));
        const proposal = rows[0];
        if (!proposal) throw new Error(`Nie ma propozycji Network Gate o id ${args.proposalId}.`);
        const agent = agents.find((a) => a.id === proposal.agentId);
        const agentName = agent?.name ?? proposal.agentId;
        if (proposal.status !== "pending")
          throw new Error(
            `Propozycja „${proposal.title}” jest już rozstrzygnięta (${proposal.status}) — bramka nie działa wstecz.`,
          );

        if (args.decision === "reject") {
          const now = new Date();
          const [row] = await db
            .update(schema.ngProposals)
            .set({ status: "rejected", decidedAt: now, updatedAt: now })
            .where(eq(schema.ngProposals.id, proposal.id))
            .returning();
          await audit(
            ctx,
            "reject",
            `Człowiek odrzucił propozycję „${proposal.title}” agenta ${agentName} — bez commita, bez receiptu, bez obciążenia budżetu.`,
            proposal.agentId,
            proposal.id,
          );
          ctx.invalidateQueries();
          return {
            ok: true,
            blocked: null,
            detail: `Odrzucono „${proposal.title}”. Nic nie commitowano.`,
            proposal: proposalToOut(row ?? proposal, agentName),
            receiptId: null,
            receiptHash: null,
          };
        }

        // approve: bramka człowieka otwarta, ale twarde blokady dalej działają.
        const blocked = async (kind: string, event: string, detail: string) => {
          await audit(ctx, event, detail, proposal.agentId, proposal.id);
          ctx.invalidateQueries();
          return {
            ok: false,
            blocked: kind,
            detail,
            proposal: proposalToOut(proposal, agentName),
            receiptId: null,
            receiptHash: null,
          };
        };
        if (await killSwitchOn(ctx))
          return blocked(
            "kill-switch",
            "kill",
            `Commit „${proposal.title}” zablokowany: kill switch WŁĄCZONY (globalny STOP). Propozycja zostaje pending.`,
          );
        if (!agent)
          return blocked(
            "agent-missing",
            "signal-block",
            `Commit „${proposal.title}” zablokowany: agent ${proposal.agentId} nie istnieje w Network Gate.`,
          );
        if (agent.signal !== "GO")
          return blocked(
            "signal",
            "signal-block",
            `Commit „${proposal.title}” zablokowany: ${agentName} ma sygnał ${agent.signal}, commit wymaga GO. Propozycja zostaje pending.`,
          );
        const global = await globalBudgets(ctx);
        const globalTokensUsed = agents.reduce((s, a) => s + a.tokensUsed, 0);
        const globalCostUsed = agents.reduce((s, a) => s + a.costUsedCents, 0);
        const over = (used: number, est: number, budget: number) => budget > 0 && used + est > budget;
        if (
          over(agent.tokensUsed, proposal.estTokens, agent.tokenBudget) ||
          over(agent.costUsedCents, proposal.estCostCents, agent.costBudgetCents) ||
          over(globalTokensUsed, proposal.estTokens, global.tokenBudget) ||
          over(globalCostUsed, proposal.estCostCents, global.costBudgetCents)
        )
          return blocked(
            "budget",
            "budget-block",
            `Commit „${proposal.title}” zablokowany budżetem: est. ${proposal.estTokens} tokenów/${proposal.estCostCents} centów; ${agentName} zużył ${agent.tokensUsed}/${agent.tokenBudget || "∞"} tokenów i ${agent.costUsedCents}/${agent.costBudgetCents || "∞"} centów; globalnie ${globalTokensUsed}/${global.tokenBudget || "∞"} tokenów i ${globalCostUsed}/${global.costBudgetCents || "∞"} centów. Propozycja zostaje pending.`,
          );

        await audit(
          ctx,
          "approve",
          `Człowiek zatwierdził propozycję „${proposal.title}” agenta ${agentName} — commit.`,
          proposal.agentId,
          proposal.id,
        );
        let payloadValue: unknown;
        try {
          payloadValue = JSON.parse(proposal.payload) as unknown;
        } catch {
          payloadValue = { text: proposal.payload };
        }
        const receipt = await sealReceipt(ctx, {
          title: `Network Gate: ${proposal.title}`.slice(0, 120),
          intent: proposal.intent.slice(0, 300),
          payloadValue: {
            networkGate: {
              proposalId: proposal.id,
              agentId: proposal.agentId,
              agentName,
              estTokens: proposal.estTokens,
              estCostCents: proposal.estCostCents,
              attribution: NG_ATTRIBUTION,
            },
            payload: payloadValue,
          },
          agentName,
        });
        const now = new Date();
        const [row] = await db
          .update(schema.ngProposals)
          .set({
            status: "committed",
            receiptId: receipt.id,
            receiptHash: receipt.receiptHash,
            decidedAt: now,
            committedAt: now,
            updatedAt: now,
          })
          .where(eq(schema.ngProposals.id, proposal.id))
          .returning();
        await db
          .update(schema.ngAgents)
          .set({
            tokensUsed: agent.tokensUsed + proposal.estTokens,
            costUsedCents: agent.costUsedCents + proposal.estCostCents,
            updatedAt: now,
          })
          .where(eq(schema.ngAgents.id, agent.id));
        await audit(
          ctx,
          "commit",
          `Commit „${proposal.title}” (${agentName}) -> receipt #${receipt.id} ${receipt.receiptHash.slice(0, 16)}…; budżet obciążony ${proposal.estTokens} tokenów/${proposal.estCostCents} centów.`,
          proposal.agentId,
          proposal.id,
        );
        ctx.invalidateQueries();
        return {
          ok: true,
          blocked: null,
          detail: `Commit „${proposal.title}” zapieczętowany jako receipt #${receipt.id}.`,
          proposal: proposalToOut(row ?? proposal, agentName),
          receiptId: receipt.id,
          receiptHash: receipt.receiptHash,
        };
      },
    }),
  };
}

// --- Export/import stanu: tabele ng_* + ustawienia globalne -------------
// Wzorzec jak framework fw_*: walidacja PRZED mutacją, scalanie po kluczu
// głównym (onConflictDoNothing — istniejący wiersz nie jest nadpisywany),
// stary eksport bez sekcji networkGate importuje się jak dotąd.
const NG_EXPORT_TABLES = [
  { key: "agents", table: schema.ngAgents, pk: "id", dates: ["createdAt", "updatedAt"] },
  {
    key: "proposals",
    table: schema.ngProposals,
    pk: "id",
    dates: ["decidedAt", "committedAt", "createdAt", "updatedAt"],
  },
  { key: "audit", table: schema.ngAudit, pk: "id", dates: ["createdAt"] },
] as const;

export async function readNetworkGateExport(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const out: Record<string, unknown> = {
    killSwitch: await killSwitchOn(ctx),
    ...(await globalBudgets(ctx)),
  };
  for (const t of NG_EXPORT_TABLES) {
    const rows = (await db.select().from(t.table)) as Record<string, unknown>[];
    out[t.key] = rows.map((row) => {
      const clean: Record<string, unknown> = { ...row };
      for (const d of t.dates) {
        const v = clean[d];
        clean[d] = v instanceof Date ? v.toISOString() : (v ?? null);
      }
      return clean;
    });
  }
  return out;
}

export interface NetworkGateImport {
  killSwitch: boolean | null;
  tokenBudget: number | null;
  costBudgetCents: number | null;
  tables: Record<string, Record<string, unknown>[]>;
}

export function validateNetworkGateImport(
  parsed: Record<string, unknown>,
): NetworkGateImport | null {
  if (parsed.networkGate === undefined || parsed.networkGate === null) return null;
  const ng = parsed.networkGate as Record<string, unknown>;
  if (typeof ng !== "object" || Array.isArray(ng))
    throw new Error("Sekcja networkGate eksportu ma zły kształt — import odrzucony, nic nie zapisano.");
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const t of NG_EXPORT_TABLES) {
    const raw = ng[t.key];
    if (raw === undefined) {
      tables[t.key] = [];
      continue;
    }
    if (!Array.isArray(raw))
      throw new Error(`networkGate.${t.key} nie jest listą — import odrzucony, nic nie zapisano.`);
    tables[t.key] = raw.map((item, i) => {
      if (!item || typeof item !== "object" || Array.isArray(item))
        throw new Error(`networkGate.${t.key}[${i}] nie jest obiektem — import odrzucony, nic nie zapisano.`);
      const row = { ...(item as Record<string, unknown>) };
      const pk = row[t.pk];
      if (typeof pk !== "string" && typeof pk !== "number")
        throw new Error(`networkGate.${t.key}[${i}] bez klucza ${t.pk} — import odrzucony, nic nie zapisano.`);
      for (const d of t.dates) {
        const v = row[d];
        if (v === null || v === undefined) {
          row[d] = null;
          continue;
        }
        const date = typeof v === "string" || typeof v === "number" ? new Date(v) : null;
        if (!date || Number.isNaN(date.getTime()))
          throw new Error(`networkGate.${t.key}[${i}].${d} nie jest datą — import odrzucony, nic nie zapisano.`);
        row[d] = date;
      }
      return row;
    });
  }
  const numOrNull = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
  return {
    killSwitch: typeof ng.killSwitch === "boolean" ? ng.killSwitch : null,
    tokenBudget: numOrNull(ng.tokenBudget),
    costBudgetCents: numOrNull(ng.costBudgetCents),
    tables,
  };
}

export async function importNetworkGateRows(
  ctx: Ctx,
  ng: NetworkGateImport | null,
): Promise<{ inserted: number; skipped: number }> {
  if (!ng) return { inserted: 0, skipped: 0 };
  const db = ctx.db<typeof schema>();
  let inserted = 0;
  let skipped = 0;
  for (const t of NG_EXPORT_TABLES) {
    const rows = ng.tables[t.key] ?? [];
    if (rows.length === 0) continue;
    const before = (await db.select().from(t.table)).length;
    for (const row of rows) await db.insert(t.table).values(row as never).onConflictDoNothing();
    const after = (await db.select().from(t.table)).length;
    inserted += after - before;
    skipped += rows.length - (after - before);
  }
  if (ng.tokenBudget !== null) await setSetting(ctx, "ng_global_token_budget", String(ng.tokenBudget));
  if (ng.costBudgetCents !== null)
    await setSetting(ctx, "ng_global_cost_budget_cents", String(ng.costBudgetCents));
  // Kill switch z eksportu importujemy wprost: ON z eksportu = fail-closed.
  if (ng.killSwitch !== null) await setSetting(ctx, "ng_kill_switch", ng.killSwitch ? "on" : "off");
  return { inserted, skipped };
}
