// Pulpit główny (v42, przebudowa v44 P0): czat główny na wejściu
// (ostatnie 12 wiadomości jako dymki + composer w miejscu), maskotka
// z potwierdzeniami/ruchami i decyzjami W SHEECIE, SOUL/MEMORY na
// wierzchu, View samouczek/dev, siatka 32 modułów po stronie klienta.
// Dane wyłącznie prawdziwe z embedded SQLite. CLAIM ≠ PROOF.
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
  next.source = "pulpit główny v44";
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
  // Czat główny na pulpicie: ostatnie 12 wiadomości przypiętego wątku
  // (albo najnowszego, gdy nic nie przypięte) jako dymki.
  mainConversationId: z.number().nullable(),
  mainMessages: z.array(z.object({
    id: z.number(), role: z.string(), content: z.string(), createdAt: z.string(),
  })),
  confirmations: z.array(z.object({
    id: z.string(), kind: z.string(), chip: z.string(), title: z.string(),
    detail: z.string(), at: z.string(), source: z.string(),
    // Decyzja w sheecie: refId = id encji w jej module (pomysł /
    // propozycja Network / bramka podpinki / sesja skillu),
    // verifierId tylko dla sesji skillu (Gate 0 weryfikatora).
    refId: z.string(), verifierId: z.string().nullable(),
  })),
  moves: z.array(z.object({
    id: z.string(), title: z.string(), detail: z.string(),
    at: z.string(), source: z.string(),
  })),
  chainCount: z.number(),
  chainIntegrity: z.boolean(),
  notificationsUnread: z.number(),
  // Pierwszy start przy pustej bazie: UI importu stanu przestrzeni.
  isEmpty: z.boolean(),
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
  const main = conversations.find((c) => c.pinned) ?? conversations[0] ?? null;
  const mainMessages = main
    ? msgs.filter((m) => m.conversationId === main.id).slice(-12).map((m) => ({
        id: m.id, role: m.role, content: m.content.slice(0, 2000),
        createdAt: m.createdAt.toISOString(),
      }))
    : [];

  const confirmations: z.infer<typeof desktopOut>["confirmations"] = [];
  const ideas = await db.select().from(schema.ideas).where(eq(schema.ideas.status, "new"))
    .orderBy(desc(schema.ideas.createdAt));
  for (const i of ideas.slice(0, 10)) confirmations.push({
    id: `idea-${i.id}`, kind: "pomysł", chip: "Pomysł", title: i.title,
    detail: i.description.slice(0, 120), at: i.createdAt.toISOString(),
    source: "ideas (SQLite)", refId: String(i.id), verifierId: null,
  });
  const props = await db.select().from(schema.ngProposals)
    .where(eq(schema.ngProposals.status, "pending"))
    .orderBy(desc(schema.ngProposals.createdAt));
  for (const p of props.slice(0, 10)) confirmations.push({
    id: `ng-${p.id}`, kind: "Network Gate", chip: "Network", title: p.title,
    detail: p.intent.slice(0, 120), at: p.createdAt.toISOString(),
    source: "ng_proposals (SQLite)", refId: p.id, verifierId: null,
  });
  // Pending Gate 0 podpinek z connect_gate_v1.
  const cgRows = await db.select().from(schema.settings)
    .where(eq(schema.settings.key, "connect_gate_v1"));
  try {
    const cg = JSON.parse(cgRows[0]?.value ?? "{}");
    for (const gate of Object.values<any>(cg.pendingGates ?? {})) {
      if (gate.status === "pending" && Date.parse(gate.expiresAt) > Date.now())
        confirmations.push({
          id: gate.gateId, kind: "podpinka", chip: "Podpinka", title: gate.question,
          detail: "Agent czeka na Zatwierdź/Odrzuć — decyzja w tym sheecie albo w czacie (Gate 0)",
          at: gate.createdAt, source: "connect_gate_v1",
          refId: gate.gateId, verifierId: null,
        });
    }
  } catch { /* brak pending = brak potwierdzeń, nie błąd */ }
  // Sesje skillu pending_gate (skill_sessions_v43) — chip Skill.
  const skRows = await db.select().from(schema.settings)
    .where(eq(schema.settings.key, "skill_sessions_v43"));
  try {
    const sessions = JSON.parse(skRows[0]?.value ?? "[]");
    if (Array.isArray(sessions)) {
      for (const s of sessions.filter((x: any) => x?.status === "pending_gate").slice(-10)) {
        confirmations.push({
          id: `skill-${s.id}`, kind: "skill", chip: "Skill",
          title: `Sesja skillu ${s.skillId} czeka na Gate 0`,
          detail: String(s.detail ?? "").slice(0, 160),
          at: String(s.createdAt ?? new Date().toISOString()),
          source: "skill_sessions_v43 (SQLite)",
          refId: String(s.id), verifierId: String(s.verifierId ?? "") || null,
        });
      }
    }
  } catch { /* brak sesji = brak potwierdzeń, nie błąd */ }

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

  // Integralność liczona z ogniw prev_hash (pełna weryfikacja podpisów
  // żyje w getState/verify; tu linia statusu pulpitu, nie werdykt).
  const chainRows = [...receipts].sort((a, b) => a.id - b.id);
  let chainIntegrity = true;
  for (let i = 1; i < chainRows.length; i++) {
    if (chainRows[i]!.prevHash !== chainRows[i - 1]!.receiptHash) { chainIntegrity = false; break; }
  }

  return {
    viewMode: g.appearance.viewMode, soul: g.agent.soul, memory: g.agent.memory,
    pinnedConversationId: pinned, conversations,
    mainConversationId: main?.id ?? null, mainMessages,
    confirmations: confirmations.slice(0, 20), moves: moves.slice(0, 20),
    chainCount: receipts.length, chainIntegrity,
    notificationsUnread: notifs.filter((n) => !n.readAt).length,
    isEmpty: receipts.length === 0 && convs.length === 0,
    source: "embedded SQLite + ustawienia globalne",
    updatedAt: new Date().toISOString(),
  };
}

export function mainDesktopActions() {
  return {
    getMainDesktop: defineAction({
      description: "Pulpit główny v44: View samouczek/dev, SOUL/MEMORY, czat główny (przypięty, ostatnie 12 wiadomości) + poboczne, potwierdzenia z chipami Gate 0/Network/Skill/Podpinka/Pomysł i decyzją w sheecie (pomysły/Network Gate/podpinki/sesje skillu pending), ruchy, licznik łańcucha i pusty start — z prawdziwych tabel, źródło+czas.",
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
      description: "View: tutorial = samouczek (wiersze z podpowiedziami, moduły dev schowane), dev = siatka ikona+1 napis. Zapis server-side.",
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
