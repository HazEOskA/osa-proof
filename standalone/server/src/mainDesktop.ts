// Pulpit główny v42: czat główny na wejściu, maskotka z
// potwierdzeniami/ruchami, SOUL/MEMORY na wierzchu, View
// samouczek/dev. Dane wyłącznie prawdziwe z embedded SQLite.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import { GLOBAL_SETTINGS_KEY, mergeGlobalSettings } from "./globalSettings";

async function readGlobal(ctx: Ctx) {
  const rows = await ctx.db<typeof schema>().select().from(schema.settings)
    .where(eq(schema.settings.key, GLOBAL_SETTINGS_KEY));
  try { return mergeGlobalSettings(JSON.parse(rows[0]?.value ?? "{}")); }
  catch { return mergeGlobalSettings({}); }
}
async function writeGlobal(ctx: Ctx, next: ReturnType<typeof mergeGlobalSettings>) {
  next.updatedAt = new Date().toISOString();
  next.source = "pulpit główny v42";
  const value = JSON.stringify(next);
  await ctx.db<typeof schema>().insert(schema.settings)
    .values({ key: GLOBAL_SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
  ctx.invalidateQueries();
  return next;
}
function owner(ctx: Ctx) {
  if (ctx.viewer?.isOwner !== true) throw new Error("GATED: pulpit — mutacje wymagają właściciela.");
}

const desktopOut = z.object({
  viewMode: z.enum(["tutorial", "dev"]),
  soul: z.string(), memory: z.string(),
  pinnedConversationId: z.number().nullable(),
  conversations: z.array(z.object({
    id: z.number(), title: z.string(), preview: z.string(),
    updatedAt: z.string(), messageCount: z.number(), pinned: z.boolean(),
  })),
  confirmations: z.array(z.object({
    id: z.string(), kind: z.string(), title: z.string(),
    detail: z.string(), at: z.string(), source: z.string(),
  })),
  moves: z.array(z.object({
    id: z.string(), title: z.string(), detail: z.string(),
    at: z.string(), source: z.string(),
  })),
  source: z.string(), updatedAt: z.string(),
});

async function buildDesktop(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const g = await readGlobal(ctx);
  const convs = await db.select().from(schema.conversations)
    .orderBy(desc(schema.conversations.updatedAt));
  const msgs = await db.select().from(schema.messages).orderBy(asc(schema.messages.id));
  const pinned = g.agent.pinnedConversationId;
  const conversations = convs.map((c) => {
    const mine = msgs.filter((m) => m.conversationId === c.id);
    const last = mine[mine.length - 1];
    return {
      id: c.id, title: c.title,
      preview: last ? last.content.replace(/\s+/g, " ").slice(0, 90) : "Nowy wątek",
      updatedAt: c.updatedAt.toISOString(), messageCount: mine.length,
      pinned: c.id === pinned,
    };
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned));

  const confirmations: z.infer<typeof desktopOut>["confirmations"] = [];
  const ideas = await db.select().from(schema.ideas).where(eq(schema.ideas.status, "new"))
    .orderBy(desc(schema.ideas.createdAt));
  for (const i of ideas.slice(0, 10)) confirmations.push({
    id: `idea-${i.id}`, kind: "pomysł", title: i.title,
    detail: i.description.slice(0, 120), at: i.createdAt.toISOString(),
    source: "ideas (SQLite)",
  });
  const props = await db.select().from(schema.ngProposals)
    .where(eq(schema.ngProposals.status, "pending"))
    .orderBy(desc(schema.ngProposals.createdAt));
  for (const p of props.slice(0, 10)) confirmations.push({
    id: `ng-${p.id}`, kind: "Network Gate", title: p.title,
    detail: p.intent.slice(0, 120), at: p.createdAt.toISOString(),
    source: "ng_proposals (SQLite)",
  });
  // Pending Gate 0 podpinek z connect_gate_v1.
  const cgRows = await db.select().from(schema.settings)
    .where(eq(schema.settings.key, "connect_gate_v1"));
  try {
    const cg = JSON.parse(cgRows[0]?.value ?? "{}");
    for (const gate of Object.values<any>(cg.pendingGates ?? {})) {
      if (gate.status === "pending" && Date.parse(gate.expiresAt) > Date.now())
        confirmations.push({
          id: gate.gateId, kind: "podpinka", title: gate.question,
          detail: "Agent czeka na Zatwierdzam/Odrzucam w czacie",
          at: gate.createdAt, source: "connect_gate_v1",
        });
    }
  } catch { /* brak pending = brak potwierdzeń, nie błąd */ }

  const moves: z.infer<typeof desktopOut>["moves"] = [];
  const notifs = await db.select().from(schema.notifications)
    .orderBy(desc(schema.notifications.createdAt));
  for (const n of notifs.slice(0, 10)) moves.push({
    id: `notif-${n.id}`, title: n.title, detail: n.body.slice(0, 120),
    at: n.createdAt.toISOString(), source: "notifications (SQLite)",
  });
  const receipts = await db.select().from(schema.receipts)
    .orderBy(desc(schema.receipts.id));
  for (const r of receipts.slice(0, 10)) moves.push({
    id: `receipt-${r.id}`, title: `Receipt #${r.id} ${r.title}`,
    detail: `anchor=${r.anchorStatus} hash=${r.receiptHash.slice(0, 16)}`,
    at: r.createdAt.toISOString(), source: "receipts (SQLite)",
  });
  moves.sort((a, b) => b.at.localeCompare(a.at));

  return {
    viewMode: g.appearance.viewMode, soul: g.agent.soul, memory: g.agent.memory,
    pinnedConversationId: pinned, conversations,
    confirmations: confirmations.slice(0, 20), moves: moves.slice(0, 20),
    source: "embedded SQLite + ustawienia globalne",
    updatedAt: new Date().toISOString(),
  };
}

export function mainDesktopActions() {
  return {
    getMainDesktop: defineAction({
      description: "Pulpit główny v42: View samouczek/dev, SOUL/MEMORY, czat główny (przypięty) + poboczne, potwierdzenia (pomysły/Network Gate/podpinki pending) i ruchy (powiadomienia/receipti) z prawdziwych tabel, źródło+czas.",
      request: z.object({}), response: desktopOut,
      async handler(ctx: Ctx) { return buildDesktop(ctx); },
    }),
    updateSoulMemory: defineAction({
      description: "Zapis SOUL/MEMORY z pulpitu za Gate 0; wchodzą do promptu agenta. Startują puste — treść wpisuje właściciel.",
      request: z.object({
        soul: z.string().max(20000).optional(),
        memory: z.string().max(20000).optional(),
        gateApproved: z.literal(true),
      }),
      response: desktopOut,
      async handler(ctx: Ctx, args: { soul?: string; memory?: string }) {
        owner(ctx);
        const g = await readGlobal(ctx);
        if (args.soul !== undefined) g.agent.soul = args.soul;
        if (args.memory !== undefined) g.agent.memory = args.memory;
        await writeGlobal(ctx, g);
        return buildDesktop(ctx);
      },
    }),
    pinMainConversation: defineAction({
      description: "Przypina wątek jako czat główny pulpitu (null = odepnij) za Gate 0.",
      request: z.object({
        conversationId: z.number().int().positive().nullable(),
        gateApproved: z.literal(true),
      }),
      response: desktopOut,
      async handler(ctx: Ctx, args: { conversationId: number | null }) {
        owner(ctx);
        const g = await readGlobal(ctx);
        g.agent.pinnedConversationId = args.conversationId;
        await writeGlobal(ctx, g);
        return buildDesktop(ctx);
      },
    }),
    setViewMode: defineAction({
      description: "View: tutorial = samouczek (podpowiedzi, moduły dev schowane), dev = same ikony i moduły dev. Zapis server-side.",
      request: z.object({ mode: z.enum(["tutorial", "dev"]) }),
      response: desktopOut,
      async handler(ctx: Ctx, args: { mode: "tutorial" | "dev" }) {
        owner(ctx);
        const g = await readGlobal(ctx);
        g.appearance.viewMode = args.mode;
        await writeGlobal(ctx, g);
        return buildDesktop(ctx);
      },
    }),
  };
}
