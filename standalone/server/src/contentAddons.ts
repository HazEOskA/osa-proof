// Kącik contentowo-workflow + addons/plugins self-hosted (APK v40).
// Ból devów 2026: verification tax, brak zaufania do agentów, MCP
// podpinki = powierzchnia ataku, koszt nieprzewidywalny. OSA odpowiada:
// workflow z etapami i checklistą ręcznej publikacji (zero botów Meta),
// katalog dodatków self-hosted z ryzykiem nazwanym PRZED instalacją,
// instalacja zawsze nieaktywna/wyłączona i za Gate 0, zero obcego kodu.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

export const CONTENT_STAGES = ["brief", "script", "production", "review", "ready", "published_manual", "archived"] as const;
export const DEFAULT_CHECKLIST = [
  "Hook sprawdzony (pierwsze 3 sekundy)",
  "Napisy karaoke czytelne na telefonie",
  "Caption + hashtagi gotowe",
  "Zero twarzy / zero sekretów w kadrze",
  "Publikacja WYŁĄCZNIE ręczna przez Osę (zakaz botów Meta)",
];

function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error("GATED: mutacje content/addons wymagają właściciela i Gate 0.");
}

const itemOut = z.object({
  id: z.number(), ideaId: z.number().nullable(), title: z.string(),
  stage: z.enum(CONTENT_STAGES), hook: z.string(), caption: z.string(),
  checklist: z.array(z.object({ label: z.string(), done: z.boolean() })),
  sourceRef: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
});
type Row = typeof schema.contentItems.$inferSelect;
const toOut = (r: Row): z.infer<typeof itemOut> => {
  let checklist: { label: string; done: boolean }[] = [];
  try { checklist = JSON.parse(r.checklistJson); } catch { checklist = []; }
  return {
    id: r.id, ideaId: r.ideaId, title: r.title, stage: r.stage,
    hook: r.hook, caption: r.caption, checklist,
    sourceRef: r.sourceRef,
    createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
  };
};
const stateOut = z.object({
  items: z.array(itemOut),
  counts: z.record(z.string(), z.number()),
  source: z.string(), generatedAt: z.string(),
});
async function readState(ctx: Ctx) {
  const rows = await ctx.db<typeof schema>().select().from(schema.contentItems)
    .orderBy(desc(schema.contentItems.updatedAt));
  const counts: Record<string, number> = { total: rows.length };
  for (const s of CONTENT_STAGES) counts[s] = rows.filter((r) => r.stage === s).length;
  return {
    items: rows.map(toOut), counts,
    source: "content_items (embedded SQLite, migracja 0015)",
    generatedAt: new Date().toISOString(),
  };
}

// Katalog self-hosted: statyczny, hostowany przez Osę (eksport JSON),
// pozycje wskazują istniejące rejestry — zero nowego silnika,
// zero wykonywania obcego kodu. Ryzyko nazwane przed instalacją.
export const ADDON_CATALOG = [
  { id: "skill-s03-cinema", kind: "skill", name: "S03 Cinema — storyboard", risk: "lokalny executor, render GATED", reads: "brief contentu", writes: "artefakt storyboard + receipt", network: "brak", secrets: "brak", gate: "aktywacja Gate 0, granted ⊆ requested" },
  { id: "skill-s14-montage", kind: "skill", name: "S14 Montage — EDL/SRT", risk: "lokalny executor, render GATED", reads: "scenariusz/EDL", writes: "napisy SRT + receipt", network: "brak", secrets: "brak", gate: "aktywacja Gate 0" },
  { id: "skill-s04-ad", kind: "skill", name: "S04 Ad — copy/kreacje", risk: "publikacja BLOCKED (zakaz Meta)", reads: "brief", writes: "copy SVG + receipt", network: "brak", secrets: "brak", gate: "aktywacja Gate 0; publish=true odrzucane" },
  { id: "plugin-webhook-receipt", kind: "plugin", name: "Webhook receipt.sealed/anchored", risk: "wysyła zdarzenia na zewnątrz (HTTPS)", reads: "zdarzenia receiptów", writes: "POST na Twój endpoint", network: "HTTPS, fail-closed, example.com zakazany", secrets: "brak w payloadzie", gate: "włączenie Gate 0, WORKING dopiero po 2xx" },
  { id: "integration-docker-sandbox", kind: "integration", name: "Docker Sandbox (CodeSpace live)", risk: "exec kodu w chmurze, koszt $/hr", reads: "zadanie kodowe", writes: "sesja sandbox + receipt", network: "allowlista dev przez bramkę sieciową", secrets: "PAT tylko w apce, nigdy w czacie", gate: "podpinka Gate 0 + PAT Osy" },
  { id: "integration-neurosa-mcp", kind: "integration", name: "NeurOSA MCP — wspólna pamięć", risk: "pamięć agentów, PERSONAL_DATA za zgodą", reads: "fakty z gate", writes: "remember za bramką", network: "Tailscale/MCP Gate", secrets: "token tylko server-side", gate: "podpinka Gate 0" },
] as const;

export function contentAddonsActions() {
  return {
    contentList: defineAction({
      description: "Kącik contentowo-workflow: pozycje brief→scenariusz→produkcja→review→gotowe→opublikowane ręcznie, liczniki etapów, źródło SQLite.",
      request: z.object({}),
      response: stateOut,
      async handler(ctx) { return readState(ctx); },
    }),
    contentCreate: defineAction({
      description: "Tworzy pozycję contentu (z pomysłu albo ręcznie) za Gate 0, z domyślną checklistą ręcznej publikacji.",
      request: z.object({
        title: z.string().trim().min(1).max(200),
        ideaId: z.number().int().positive().optional(),
        hook: z.string().trim().max(500).default(""),
        gateApproved: z.literal(true),
      }),
      response: z.object({ item: itemOut, state: stateOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        if (args.ideaId) {
          const idea = (await db.select().from(schema.ideas).where(eq(schema.ideas.id, args.ideaId)))[0];
          if (!idea) throw new Error(`Nie ma pomysłu o id ${args.ideaId}.`);
        }
        const now = new Date();
        const inserted = await db.insert(schema.contentItems).values({
          ideaId: args.ideaId ?? null, title: args.title, stage: "brief",
          hook: args.hook, caption: "",
          checklistJson: JSON.stringify(DEFAULT_CHECKLIST.map((label) => ({ label, done: false }))),
          sourceRef: args.ideaId ? `idea:${args.ideaId}` : "manual",
          createdAt: now, updatedAt: now,
        }).returning();
        ctx.invalidateQueries();
        return { item: toOut(inserted[0]), state: await readState(ctx) };
      },
    }),
    contentUpdate: defineAction({
      description: "Zmiana etapu/hooka/caption/checklisty contentu za Gate 0. Etap published_manual wymaga kompletnej checklisty — publikacja ręczna Osy, zero botów.",
      request: z.object({
        id: z.number().int().positive(),
        stage: z.enum(CONTENT_STAGES).optional(),
        hook: z.string().trim().max(500).optional(),
        caption: z.string().trim().max(4000).optional(),
        checklistDone: z.array(z.number().int().min(0)).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ item: itemOut, state: stateOut }),
      async handler(ctx, args) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const existing = (await db.select().from(schema.contentItems)
          .where(eq(schema.contentItems.id, args.id)))[0];
        if (!existing) throw new Error(`Nie ma pozycji contentu o id ${args.id}.`);
        let checklist: { label: string; done: boolean }[] = [];
        try { checklist = JSON.parse(existing.checklistJson); } catch { checklist = []; }
        if (args.checklistDone) {
          const done = new Set(args.checklistDone);
          checklist = checklist.map((c, i) => ({ ...c, done: done.has(i) }));
        }
        if (args.stage === "published_manual" && checklist.some((c) => !c.done))
          throw new Error("BLOCKED: published_manual wymaga kompletnej checklisty (publikacja ręczna, zero botów Meta).");
        const updated = await db.update(schema.contentItems).set({
          stage: args.stage ?? existing.stage,
          hook: args.hook ?? existing.hook,
          caption: args.caption ?? existing.caption,
          checklistJson: JSON.stringify(checklist),
          updatedAt: new Date(),
        }).where(eq(schema.contentItems.id, args.id)).returning();
        ctx.invalidateQueries();
        return { item: toOut(updated[0]), state: await readState(ctx) };
      },
    }),
    contentExportPackage: defineAction({
      description: "Paczka do ręcznej publikacji: hook+caption+checklista+etap jako JSON osa-content-package.v1, bez sekretów.",
      request: z.object({ id: z.number().int().positive() }),
      response: z.object({ packageJson: z.string(), detail: z.string() }),
      async handler(ctx, args) {
        const row = (await ctx.db<typeof schema>().select().from(schema.contentItems)
          .where(eq(schema.contentItems.id, args.id)))[0];
        if (!row) throw new Error(`Nie ma pozycji contentu o id ${args.id}.`);
        const item = toOut(row);
        return {
          packageJson: JSON.stringify({ schema: "osa-content-package.v1", ...item, publish: "manual-only" }, null, 2),
          detail: "Paczka gotowa do ręcznej publikacji przez Osę. Zero automatycznej wysyłki na Meta.",
        };
      },
    }),
    addonsCatalog: defineAction({
      description: "Katalog dodatków self-hosted (skille/pluginy/integracje) z ryzykiem nazwanym przed instalacją + prawdziwe liczniki rejestrów z bazy.",
      request: z.object({}),
      response: z.object({
        catalog: z.array(z.object({
          id: z.string(), kind: z.string(), name: z.string(), risk: z.string(),
          reads: z.string(), writes: z.string(), network: z.string(),
          secrets: z.string(), gate: z.string(),
        })),
        counts: z.object({ skills: z.number(), skillsActive: z.number(), plugins: z.number(), pluginsEnabled: z.number() }),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler(ctx) {
        const db = ctx.db<typeof schema>();
        const skills = await db.select().from(schema.skills);
        const plugins = await db.select().from(schema.plugins);
        return {
          catalog: ADDON_CATALOG.map((c) => ({ ...c })),
          counts: {
            skills: skills.length, skillsActive: skills.filter((s) => s.active === 1).length,
            plugins: plugins.length, pluginsEnabled: plugins.filter((p) => p.enabled === 1).length,
          },
          source: "katalog statyczny self-hosted + tabele skills/plugins (SQLite)",
          generatedAt: new Date().toISOString(),
        };
      },
    }),
    addonsExportCatalog: defineAction({
      description: "Eksport katalogu dodatków jako JSON osa-addon-catalog.v1 do self-hostingu (GitHub raw/Vercel/Drive), bez sekretów.",
      request: z.object({}),
      response: z.object({ catalogJson: z.string(), detail: z.string() }),
      async handler() {
        return {
          catalogJson: JSON.stringify({ schema: "osa-addon-catalog.v1", items: ADDON_CATALOG }, null, 2),
          detail: "Hostuj ten JSON u siebie; instalacja zawsze nieaktywna/wyłączona i za Gate 0, zero obcego kodu.",
        };
      },
    }),
  };
}
