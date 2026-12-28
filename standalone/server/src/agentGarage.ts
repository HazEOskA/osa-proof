// Sieć agentów / garaż projektowy (v31, EXPERIMENTAL) — decyzja Osy
// 25.12.2026: przestrzeń jako sieć agentów (połączenia, wspólne cele,
// kontakty), obserwowalny garaż rozwijany eksperymentalnie.
// Statusy wyłącznie ze źródłem i czasem; zero fikcyjnych ONLINE —
// brak żywego sprawdzenia = UNKNOWN, udostępnianie = GATED bramką Osy
// (zakres dla Arka nieokreślony, nic nie jest wysyłane).
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const connOut = z.object({
  id: z.string(), name: z.string(), kind: z.string(), role: z.string(),
  status: z.enum(["WORKING", "UNKNOWN", "GATED", "FAIL", "WAIT", "GO", "STOP"]),
  detail: z.string(), source: z.string(), updatedAt: z.string().nullable(),
  sharing: z.string(),
});
const goalOut = z.object({
  id: z.string(), title: z.string(), progress: z.string(),
  status: z.string(), source: z.string(), updatedAt: z.string().nullable(),
});
const garageOut = z.object({
  badge: z.literal("EXPERIMENTAL"),
  connections: z.array(connOut),
  goals: z.array(goalOut),
  observability: z.object({
    receipts: z.number(), anchored: z.number(),
    pendingProposals: z.number(), pendingIdeas: z.number(),
    blockedTasks: z.number(),
    recent: z.array(z.object({
      at: z.string(), who: z.string(), what: z.string(), source: z.string(),
    })),
  }),
  generatedAt: z.string(),
  source: z.string(),
});

export function agentGarageActions() {
  return {
    agentNetworkGarage: defineAction({
      description:
        "Sieć agentów / garaż projektowy EXPERIMENTAL: połączenia i kontakty (Arek/Pikselek, ChatGPT Execution Manager, Eve, agenci OSA fleet/Network Gate) ze statusem ze źródłem i czasem, wspólne cele z postępem (misje frameworku, zadania Code, pomysły), obserwowalność (receipti, bramki pending, ostatnie zdarzenia). Zero fikcyjnych ONLINE; udostępnianie tylko bramką Osy, zakres dla Arka GATED/nieokreślony.",
      request: z.object({}),
      response: garageOut,
      async handler(ctx: Ctx) {
        const db = ctx.db<typeof schema>();
        const connections: z.infer<typeof connOut>[] = [
          {
            id: "arek-pikselek", name: "Arek Biesiada / Pikselek", kind: "kontakt (Muse Network)",
            role: "współzałożyciel OSA — operacje i wdrożenia",
            status: "UNKNOWN",
            detail: "Połączenie potwierdzone 22.12.2026; zero wiadomości i zero reguł udostępniania. Zakres udostępniania nieokreślony — nic nie wysyłamy.",
            source: "pamięć Osy / Muse Network (stan 25.12.2026)",
            updatedAt: "2026-12-22T00:00:00.000Z",
            sharing: "GATED — tylko za bramką Osy, zakres nieokreślony",
          },
          {
            id: "chatgpt-execution-manager", name: "ChatGPT Execution Manager", kind: "agent zewnętrzny",
            role: "jedyny orkiestrator wg KARCZMA-COORD-001 (Osman: intake/rejestr/dedup)",
            status: "UNKNOWN",
            detail: "Podział ról przyjęty 23.12.2026 w rozmowie nadzorowanej przez Osę; brak żywego kanału w apce — status nie ONLINE.",
            source: "kontrakt KARCZMA-COORD-001 rev 1 (ACK 23.12.2026)",
            updatedAt: "2026-12-23T00:00:00.000Z",
            sharing: "GATED — rejestr Wieży 2 tylko za bramką Osy",
          },
          {
            id: "eve-voice-gate", name: "Eve (OSA Voice Gate)", kind: "agent głosowy",
            role: "rekruterka operatorów, jawne AI, eskalacja do człowieka",
            status: "UNKNOWN",
            detail: "Agent ElevenLabs agent_5601magtymh6e2yrsyy5hgmkm6h2; test pułapek 11/12, żywe połączenie niezweryfikowane w apce.",
            source: "ElevenLabs (dowód 23.12.2026, ~/workspace/proactivity/osa-voice-gate-rekruterka-2026-12-23.md)",
            updatedAt: "2026-12-23T00:00:00.000Z",
            sharing: "GATED — zero sprzedaży przed 12/12 i testem głosowym Osy",
          },
        ];

        const fleet = await db.select().from(schema.fleetAgents)
          .orderBy(desc(schema.fleetAgents.updatedAt)).limit(30);
        for (const a of fleet) {
          connections.push({
            id: `fleet:${a.id}`, name: a.name, kind: `agent OSA (${a.connection})`,
            role: a.persona.slice(0, 160) || "agent fleet",
            status: a.status === "working" ? "WORKING" : a.status === "fail" ? "FAIL" : "UNKNOWN",
            detail: a.statusDetail || (a.status === "unverified"
              ? "NIEZWERYFIKOWANY — brak testu połączenia, status nie ONLINE" : a.status),
            source: "fleet_agents (SQLite embedded)",
            updatedAt: (a.statusCheckedAt ?? a.updatedAt).toISOString(),
            sharing: "lokalny — sekrety server-side, nigdy do UI",
          });
        }
        const ng = await db.select().from(schema.ngAgents)
          .orderBy(desc(schema.ngAgents.updatedAt)).limit(30);
        for (const a of ng) {
          connections.push({
            id: `ng:${a.id}`, name: a.name, kind: "agent Network Gate",
            role: a.role || "agent fleet Network Gate",
            status: a.signal,
            detail: `sygnał ${a.signal} · tokeny ${a.tokensUsed}/${a.tokenBudget || "∞"} · koszt ${a.costUsedCents}/${a.costBudgetCents || "∞"} gr`,
            source: "ng_agents (Network Gate)",
            updatedAt: a.updatedAt.toISOString(),
            sharing: "commit tylko bramką człowieka Gate 0",
          });
        }

        const goals: z.infer<typeof goalOut>[] = [];
        const missions = await db.select().from(schema.fwMissions)
          .orderBy(desc(schema.fwMissions.createdAt)).limit(10);
        const runs = await db.select().from(schema.fwRuns)
          .orderBy(desc(schema.fwRuns.createdAt)).limit(50);
        for (const m of missions) {
          const mr = runs.filter((r) => r.missionId === m.missionId);
          const verified = mr.filter((r) => r.verdict === "VERIFIED").length;
          goals.push({
            id: `mission:${m.missionId}`, title: m.objective.slice(0, 200),
            progress: mr.length ? `${verified}/${mr.length} runów VERIFIED` : "brak runów",
            status: mr.length ? (verified ? "WORKING" : "UNKNOWN") : "UNKNOWN",
            source: "fw_missions + fw_runs (OSA Framework)",
            updatedAt: (mr[0]?.createdAt ?? m.createdAt).toISOString(),
          });
        }
        const tasks = await db.select().from(schema.codeTasks)
          .orderBy(desc(schema.codeTasks.updatedAt)).limit(50);
        if (tasks.length) {
          const done = tasks.filter((t) => t.status === "done").length;
          const blocked = tasks.filter((t) => t.status === "blocked").length;
          goals.push({
            id: "code-tasks", title: "Kolejka zadań Code (wspólny cel wykonawczy)",
            progress: `${done}/${tasks.length} done, ${blocked} blocked`,
            status: blocked ? "BLOCKED" : "WORKING",
            source: "code_tasks (SQLite embedded)",
            updatedAt: tasks[0]?.updatedAt.toISOString() ?? null,
          });
        }
        const ideas = await db.select().from(schema.ideas)
          .orderBy(desc(schema.ideas.updatedAt)).limit(100);
        if (ideas.length) {
          const done = ideas.filter((i) => i.status === "done").length;
          goals.push({
            id: "ideas", title: "Pomysły z pracy (kontrakt contentu)",
            progress: `${done}/${ideas.length} zrobionych, ${ideas.filter((i) => i.status === "new").length} pending`,
            status: "WORKING", source: "ideas (SQLite embedded)",
            updatedAt: ideas[0]?.updatedAt.toISOString() ?? null,
          });
        }
        if (!goals.length) {
          goals.push({
            id: "none", title: "Brak wspólnych celów w lokalnej bazie",
            progress: "0 misji, 0 zadań Code, 0 pomysłów",
            status: "UNKNOWN", source: "fw_missions/code_tasks/ideas (puste)",
            updatedAt: null,
          });
        }

        const receipts = await db.select().from(schema.receipts)
          .orderBy(desc(schema.receipts.id)).limit(100);
        const proposals = await db.select().from(schema.ngProposals)
          .where(eq(schema.ngProposals.status, "pending"));
        const audit = await db.select().from(schema.ngAudit)
          .orderBy(desc(schema.ngAudit.id)).limit(10);
        const recent = [
          ...receipts.slice(0, 5).map((r) => ({
            at: r.createdAt.toISOString(), who: r.agentName ?? "OSA Proof",
            what: `receipt #${r.id}: ${r.title} (anchor: ${r.anchorStatus})`,
            source: "receipts",
          })),
          ...audit.map((a) => ({
            at: a.createdAt.toISOString(), who: a.agentId ?? "Network Gate",
            what: `${a.event}: ${a.detail}`.slice(0, 200), source: "ng_audit",
          })),
        ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 12);

        return {
          badge: "EXPERIMENTAL" as const,
          connections, goals,
          observability: {
            receipts: receipts.length,
            anchored: receipts.filter((r) => r.anchorStatus === "anchored").length,
            pendingProposals: proposals.length,
            pendingIdeas: ideas.filter((i) => i.status === "new").length,
            blockedTasks: tasks.filter((t) => t.status === "blocked").length,
            recent,
          },
          generatedAt: new Date().toISOString(),
          source: "fleet_agents + ng_agents + fw_missions/code_tasks/ideas + receipts/ng_audit (SQLite embedded) + kontakty z pamięci Osy",
        };
      },
    }),
  };
}
