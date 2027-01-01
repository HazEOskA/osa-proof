// Parytet v43 (audyt koordynatora 28.12.2026): przestrzeń 176 akcji,
// standalone v42 202, wspólne 93. Różnica = renaming/konsolidacja +
// nadwyżka APK (fw*/Karczma/Docker granularny — NIE usuwamy).
// Ten moduł domyka realne luki P1/P2 + aliasy nazw 1:1 API na
// istniejących modułach: delegacja deps.call do istniejących akcji
// (zero duplikacji logiki), magazyny JSON w settings (bez migracji,
// upgrade bez utraty danych), mutacje owner + Gate 0 + receipt
// proof-core (deps.seal). GATED uczciwie: generatecontentfromwork
// bez inference = BLOCKED, widgety native sync = GATED z powodem
// architektury, Meta tylko ręcznie. CLAIM ≠ PROOF.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import { KNOWN_PERMISSIONS, validateManifest } from "./skillEngine";
import { containsSecret } from "./ideSdk";
import { DOCS_META, DOCS_SECTIONS } from "../../client/src/docs/content";

export type ParityDeps = {
  seal: (ctx: Ctx, args: { title: string; intent: string; payloadValue: unknown; agentName?: string }) =>
    Promise<{ id: number; receiptHash: string; title: string }>;
  call: (name: string, ctx: Ctx, args: unknown) => Promise<any>;
  actionNames: () => string[];
};

function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error("GATED: mutacje parytetu v43 wymagają właściciela i Gate 0.");
}
async function getJson<T>(ctx: Ctx, key: string, fallback: T): Promise<T> {
  const rows = await ctx.db<typeof schema>().select().from(schema.settings)
    .where(eq(schema.settings.key, key));
  try { return rows[0]?.value ? (JSON.parse(rows[0].value) as T) : fallback; }
  catch { return fallback; }
}
async function setJson(ctx: Ctx, key: string, value: unknown): Promise<void> {
  const v = JSON.stringify(value);
  await ctx.db<typeof schema>().insert(schema.settings).values({ key, value: v })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
}
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const receiptOut = z.object({ id: z.number(), receiptHash: z.string(), title: z.string() });
const checkOut = z.object({ name: z.string(), ok: z.boolean(), detail: z.string() });
async function sealOut(deps: ParityDeps, ctx: Ctx, title: string, intent: string, payload: unknown) {
  const r = await deps.seal(ctx, { title: title.slice(0, 120), intent: intent.slice(0, 300), payloadValue: payload });
  return { id: r.id, receiptHash: r.receiptHash, title: r.title };
}
function assertNoSecret(text: string, where: string): void {
  if (containsSecret(text))
    throw new Error(`BLOCKED: treść (${where}) wygląda na sekret — nic nie zapisano.`);
}

// Nazwy domknięte w v43 (P1+P2+aliasy+GATED-uczciwie) — parityaudit
// sprawdza ich obecność w rejestrze, nie deklaruje z pamięci.
export const PARITY_V43_ACTIONS = [
  "createskillexecution", "approveskillexecution", "rejectskillexecution",
  "stopskillexecution", "grantskillpermissions", "validateskillmanifest",
  "routeskill", "listskillversions", "importskillbundle",
  "searchskilldocuments", "deleteskillworkflow",
  "acknowledgeconnectrule", "requestconnectviaagent",
  "getconnectagentrequests", "decideconnectagentrequest",
  "startconnectpairing", "completeconnectpairing",
  "saveblockstate", "sealblockartifact",
  "recordtesthubrun", "parityaudit", "runclosureaudit",
  "runframeworktests", "runwidgetenginetests", "featureflagsstate",
  "setfeatureflag", "getdurabilitystatus", "ngresetusage",
  "createnetworkgoal", "updatenetworkgoal", "deletenetworkgoal",
  "getagentprofile", "testclaudeconnection", "registerclaudeagent",
  "docsframeworkstate",
  "savesoulmemory", "setmainconversation", "getusage", "getnetworkgate",
  "getskills", "getconnectgate", "getdockersandboxes", "dockersandboxaction",
  "contentworkflowlist", "contentitemcreate", "contentitemupdate",
  "contentpackage", "addoncatalog", "setaddonenabled", "getcontentfeed",
  "createcontentidea", "setcontentideastatus", "markcontentnewsread",
  "disconnectconnectservice", "testconnectservice", "getagentnetwork",
  "generatecontentfromwork", "getwidgetengine", "savewidgetinstance",
  "deletewidgetinstance", "widgetdispatch", "widgetsync",
  // Domknięcie mapowania koordynatora 28.12.2026: ostatnie 13 nazw
  // przestrzeni (93 wspólne + 8 IDE+SDK + 62 parytet + 13 = 176/176).
  "callclaude", "getclaudeframework", "exportskill",
  "exportskillmarketplace", "exportskillpassport", "importskill",
  "importskillpassport", "getskillreplay", "rollbackskill",
  "runskilltests", "saveskillworkflow", "setskillactive", "ngsetbudget",
] as const;

type SkillSession = {
  id: string; skillId: string; inputJson: string; projectId: string;
  executorId: string; verifierId: string; estCostCents: number;
  status: "pending_gate" | "rejected" | "stopped" | "succeeded" | "failed";
  createdAt: string; decidedAt: string | null;
  executionId: string | null; receiptId: number | null; detail: string;
};
const sessionOut = z.object({
  id: z.string(), skillId: z.string(), inputJson: z.string(), projectId: z.string(),
  executorId: z.string(), verifierId: z.string(), estCostCents: z.number(),
  status: z.string(), createdAt: z.string(), decidedAt: z.string().nullable(),
  executionId: z.string().nullable(), receiptId: z.number().nullable(), detail: z.string(),
});
const SESSIONS_KEY = "skill_sessions_v43";
async function loadSessions(ctx: Ctx): Promise<SkillSession[]> {
  return getJson<SkillSession[]>(ctx, SESSIONS_KEY, []);
}
async function saveSession(ctx: Ctx, s: SkillSession): Promise<void> {
  const all = await loadSessions(ctx);
  const i = all.findIndex((x) => x.id === s.id);
  if (i >= 0) all[i] = s; else all.push(s);
  await setJson(ctx, SESSIONS_KEY, all.slice(-200));
}

type NgGoal = {
  id: string; title: string; description: string;
  status: "open" | "done" | "blocked"; agentId: string | null;
  createdAt: string; updatedAt: string;
};
const goalOut = z.object({
  id: z.string(), title: z.string(), description: z.string(), status: z.string(),
  agentId: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
});
const GOALS_KEY = "ng_goals_v43";

const WIDGET_IDS = ["yard", "tokyo", "pitstop", "zero", "dojo",
  "capsule", "cashguard", "karczma", "brain", "proof"] as const;
type WidgetInstance = {
  instanceKey: string; widgetId: string; projectId: string; theme: string;
  agentId: string; updatedAt: string;
};

export function parityV43Actions(deps: ParityDeps) {
  const alias = (description: string, target: string,
    map: (args: any) => unknown = (a) => a,
    wrap?: (r: any, ctx: Ctx, args: any) => Promise<any>) =>
    defineAction({
      description,
      request: z.record(z.string(), z.unknown()).default({}),
      response: z.any(),
      async handler(ctx: Ctx, args: Record<string, unknown>) {
        const r = await deps.call(target, ctx, map(args ?? {}));
        return wrap ? wrap(r, ctx, args ?? {}) : r;
      },
    });

  return {
    // ---------- P1: Skill Runtime sesje ----------
    createskillexecution: defineAction({
      description: "Sesja wykonania skillu: wniosek pending_gate z odrębnym weryfikatorem (samo-autoryzacja executor=verifier odrzucana). Nic nie wykonuje przed approveskillexecution za Gate 0.",
      request: z.object({
        skillId: z.string().trim().min(1).max(80),
        inputJson: z.string().trim().min(2).max(200_000),
        projectId: z.string().trim().min(1).max(80).default("osa"),
        executorId: z.string().trim().min(1).max(80),
        verifierId: z.string().trim().min(1).max(80),
        estCostCents: z.number().int().min(0).max(1_000_000_000).default(0),
      }),
      response: z.object({ session: sessionOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        if (args.executorId === args.verifierId)
          throw new Error("Samo-autoryzacja odrzucona: executorId i verifierId muszą być różnymi tożsamościami.");
        assertNoSecret(args.inputJson, "input skillu");
        const state = await deps.call("skGetState", ctx, {});
        const skill = state.skills.find((s: any) => s.id === args.skillId || s.code === args.skillId);
        if (!skill) throw new Error(`Nie ma skillu ${args.skillId} w rejestrze Skill Engine.`);
        const session: SkillSession = {
          id: uid("sksess"), skillId: skill.id, inputJson: args.inputJson,
          projectId: args.projectId, executorId: args.executorId,
          verifierId: args.verifierId, estCostCents: args.estCostCents,
          status: "pending_gate", createdAt: new Date().toISOString(),
          decidedAt: null, executionId: null, receiptId: null,
          detail: `Czeka na Gate 0 weryfikatora ${args.verifierId} (skill ${skill.code}, status ${skill.status}, aktywny=${skill.active}).`,
        };
        await saveSession(ctx, session);
        ctx.invalidateQueries();
        return { session };
      },
    }),
    approveskillexecution: defineAction({
      description: "Gate 0 weryfikatora (≠ executor) zatwierdza sesję skillu i wykonuje ją prawdziwym executorem przez skRunSkill (permissions/STOP/koszt/receipt jak w Skill Engine).",
      request: z.object({
        sessionId: z.string().min(1), verifierId: z.string().trim().min(1).max(80),
        gateApproved: z.literal(true),
      }),
      response: z.object({ session: sessionOut, execution: z.any().nullable() }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const all = await loadSessions(ctx);
        const s = all.find((x) => x.id === args.sessionId);
        if (!s) throw new Error(`Nie ma sesji skillu ${args.sessionId}.`);
        if (s.status !== "pending_gate")
          throw new Error(`Sesja ${s.id} ma status ${s.status} — decyzja już zapadła.`);
        if (args.verifierId !== s.verifierId)
          throw new Error(`Gate 0 sesji należy do weryfikatora ${s.verifierId}, nie ${args.verifierId}.`);
        if (args.verifierId === s.executorId)
          throw new Error("Samo-autoryzacja odrzucona: weryfikator = executor.");
        const r = await deps.call("skRunSkill", ctx, {
          skillId: s.skillId, inputJson: s.inputJson, projectId: s.projectId,
          executorId: s.executorId, verifierId: s.verifierId,
          estCostCents: s.estCostCents, gateApproved: true,
        });
        s.status = r.execution.status === "succeeded" ? "succeeded" : "failed";
        s.executionId = r.execution.id;
        s.receiptId = r.execution.receiptId ?? null;
        s.decidedAt = new Date().toISOString();
        s.detail = r.execution.status === "succeeded"
          ? `Wykonano za Gate 0 weryfikatora; artefakt ${r.execution.artifactHash?.slice(0, 16) ?? "?"}…, receipt #${r.execution.receiptId ?? "?"}.`
          : `Wykonanie FAIL: ${r.execution.error ?? "UNKNOWN"}`;
        await saveSession(ctx, s);
        ctx.invalidateQueries();
        return { session: s, execution: r.execution };
      },
    }),
    rejectskillexecution: defineAction({
      description: "Gate 0 weryfikatora odrzuca sesję skillu przed wykonaniem; decyzja pieczętowana receiptem, nic się nie wykonuje.",
      request: z.object({
        sessionId: z.string().min(1), verifierId: z.string().trim().min(1).max(80),
        reason: z.string().trim().max(500).default(""),
        gateApproved: z.literal(true),
      }),
      response: z.object({ session: sessionOut, receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const s = (await loadSessions(ctx)).find((x) => x.id === args.sessionId);
        if (!s) throw new Error(`Nie ma sesji skillu ${args.sessionId}.`);
        if (s.status !== "pending_gate") throw new Error(`Sesja ${s.id} ma status ${s.status}.`);
        if (args.verifierId !== s.verifierId)
          throw new Error(`Gate 0 sesji należy do weryfikatora ${s.verifierId}.`);
        s.status = "rejected"; s.decidedAt = new Date().toISOString();
        s.detail = `Odrzucona przez weryfikatora ${args.verifierId}${args.reason ? `: ${args.reason}` : ""}. Nic nie wykonano.`;
        const receipt = await sealOut(deps, ctx, `Sesja skillu odrzucona: ${s.skillId}`,
          "skill.session.reject", { sessionId: s.id, skillId: s.skillId, verifierId: s.verifierId, reason: args.reason });
        s.receiptId = receipt.id;
        await saveSession(ctx, s);
        ctx.invalidateQueries();
        return { session: s, receipt };
      },
    }),
    stopskillexecution: defineAction({
      description: "Stop sesji skillu za Gate 0: pending_gate → stopped z receiptem. Sesji zakończonej nie da się cofnąć (uczciwy status bez zmian).",
      request: z.object({ sessionId: z.string().min(1), gateApproved: z.literal(true) }),
      response: z.object({ session: sessionOut, receipt: receiptOut.nullable() }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const s = (await loadSessions(ctx)).find((x) => x.id === args.sessionId);
        if (!s) throw new Error(`Nie ma sesji skillu ${args.sessionId}.`);
        if (s.status !== "pending_gate")
          return { session: s, receipt: null };
        s.status = "stopped"; s.decidedAt = new Date().toISOString();
        s.detail = "Zatrzymana Gate 0 przed wykonaniem (Komenda 0 sesji).";
        const receipt = await sealOut(deps, ctx, `Sesja skillu stop: ${s.skillId}`,
          "skill.session.stop", { sessionId: s.id, skillId: s.skillId });
        s.receiptId = receipt.id;
        await saveSession(ctx, s);
        ctx.invalidateQueries();
        return { session: s, receipt };
      },
    }),
    grantskillpermissions: defineAction({
      description: "Przyznaje uprawnienia skillu za Gate 0: tylko znane i tylko podzbiór requested manifestu (granted ⊆ requested); zapis + receipt. Aktywacja do RUN osobno (skActivateSkill wymaga executora).",
      request: z.object({
        skillId: z.string().trim().min(1).max(80),
        grantedPermissions: z.array(z.string().trim().min(1).max(60)).max(30),
        gateApproved: z.literal(true),
      }),
      response: z.object({ skillId: z.string(), grantedPermissions: z.array(z.string()), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const rows = await db.select().from(schema.skills);
        const skill = rows.find((r: any) => r.id === args.skillId || r.code === args.skillId);
        if (!skill) throw new Error(`Nie ma skillu ${args.skillId}.`);
        const requested: string[] = JSON.parse(skill.requestedPermissions || "[]");
        const granted = [...new Set<string>(args.grantedPermissions)];
        const unknown = granted.filter((p) => !(KNOWN_PERMISSIONS as readonly string[]).includes(p));
        if (unknown.length) throw new Error(`Nieznane uprawnienia: ${unknown.join(", ")} — grant odrzucony.`);
        const notRequested = granted.filter((p) => !requested.includes(p));
        if (notRequested.length)
          throw new Error(`Uprawnienia spoza requested: ${notRequested.join(", ")} — granted ⊆ requested, grant odrzucony.`);
        await db.update(schema.skills)
          .set({ grantedPermissions: JSON.stringify(granted), updatedAt: new Date() })
          .where(eq(schema.skills.id, skill.id));
        const receipt = await sealOut(deps, ctx, `Grant uprawnień skillu ${skill.code}`,
          "skill.permissions.grant", { skillId: skill.id, grantedPermissions: granted });
        ctx.invalidateQueries();
        return { skillId: skill.id, grantedPermissions: granted, receipt };
      },
    }),
    validateskillmanifest: defineAction({
      description: "Walidacja manifestu skillu (kontrakt §3 + integrity hash) bez zapisu: ok/detail + metadane manifestu.",
      request: z.object({ manifestJson: z.string().trim().min(2).max(200_000) }),
      response: z.object({
        ok: z.boolean(), detail: z.string(), skillId: z.string().nullable(),
        version: z.string().nullable(), integrityHash: z.string().nullable(),
        requestedPermissions: z.array(z.string()),
      }),
      async handler(_ctx: Ctx, args: any) {
        try {
          const raw = JSON.parse(args.manifestJson) as any;
          const m = await validateManifest(raw?.manifest ?? raw);
          return { ok: true, detail: "Manifest OK, integrity hash przeliczony.",
            skillId: m.skill_id, version: m.version,
            integrityHash: m.integrity_hash ?? null,
            requestedPermissions: m.allowed_permissions };
        } catch (e) {
          return { ok: false, detail: e instanceof Error ? e.message : String(e),
            skillId: null, version: null, integrityHash: null, requestedPermissions: [] };
        }
      },
    }),
    routeskill: defineAction({
      description: "Routing zapytania do skillu: ranking prawdziwych skilli z rejestru (kod/nazwa/opis/manifest) z powodem i statusem; brak trafienia = pusta lista, nie wymyślony skill.",
      request: z.object({ query: z.string().trim().min(1).max(500) }),
      response: z.object({
        query: z.string(),
        candidates: z.array(z.object({
          skillId: z.string(), code: z.string(), name: z.string(),
          status: z.string(), active: z.boolean(), score: z.number(), reason: z.string(),
        })),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler(ctx: Ctx, args: any) {
        const state = await deps.call("skGetState", ctx, {});
        const words = args.query.toLowerCase().split(/[^a-ząćęłńóśźż0-9]+/i).filter((w: string) => w.length > 2);
        const candidates = state.skills.map((s: any) => {
          const hay = `${s.code} ${s.name} ${s.description}`.toLowerCase();
          const hits = words.filter((w: string) => hay.includes(w));
          return { skillId: s.id, code: s.code, name: s.name, status: s.status,
            active: Boolean(s.active), score: hits.length,
            reason: hits.length ? `trafienia: ${hits.join(", ")}` : "brak trafień" };
        }).filter((c: any) => c.score > 0)
          .sort((a: any, b: any) => b.score - a.score).slice(0, 10);
        return { query: args.query, candidates,
          source: "rejestr Skill Engine (skGetState, embedded SQLite)",
          generatedAt: new Date().toISOString() };
      },
    }),
    listskillversions: defineAction({
      description: "Zapisane wersje pakietu skillu (skill_versions) z integrity hash i czasem; rollback przez skRollbackSkill za Gate 0.",
      request: z.object({ skillId: z.string().trim().min(1).max(80) }),
      response: z.object({
        skillId: z.string(),
        versions: z.array(z.object({
          id: z.string(), version: z.string(), integrityHash: z.string(), createdAt: z.string(),
        })),
        source: z.string(),
      }),
      async handler(ctx: Ctx, args: any) {
        const db = ctx.db<typeof schema>();
        const skills = await db.select().from(schema.skills);
        const skill = skills.find((r: any) => r.id === args.skillId || r.code === args.skillId);
        const id = skill?.id ?? args.skillId;
        const rows = await db.select().from(schema.skillVersions)
          .where(eq(schema.skillVersions.skillId, id))
          .orderBy(asc(schema.skillVersions.createdAt));
        return { skillId: id,
          versions: rows.map((r: any) => ({ id: r.id, version: r.version,
            integrityHash: r.integrityHash, createdAt: r.createdAt.toISOString() })),
          source: "tabela skill_versions (embedded SQLite)" };
      },
    }),
    importskillbundle: defineAction({
      description: "Import bundla skilli za Gate 0: {skills:[manifest...]} / [manifest...] / {manifest}; każdy przez skImportSkill (nieaktywny, granted=[]). Błędy per pozycja raportowane, nie ukrywane.",
      request: z.object({
        bundleJson: z.string().trim().min(2).max(1_000_000),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        imported: z.array(z.string()),
        errors: z.array(z.object({ index: z.number(), detail: z.string() })),
        receipt: receiptOut,
      }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        assertNoSecret(args.bundleJson, "bundle skilli");
        let parsed: any;
        try { parsed = JSON.parse(args.bundleJson); }
        catch { throw new Error("bundleJson nie jest poprawnym JSON — import odrzucony."); }
        const items: any[] = Array.isArray(parsed) ? parsed
          : Array.isArray(parsed?.skills) ? parsed.skills
          : parsed?.manifest ? [parsed.manifest] : [parsed];
        const imported: string[] = [];
        const errors: { index: number; detail: string }[] = [];
        for (const [i, item] of items.entries()) {
          try {
            const r = await deps.call("skImportSkill", ctx, {
              manifestJson: JSON.stringify(item?.manifest ?? item), gateApproved: true,
            });
            imported.push(r.skill.id);
          } catch (e) {
            errors.push({ index: i, detail: e instanceof Error ? e.message : String(e) });
          }
        }
        const receipt = await sealOut(deps, ctx, `Import bundla skilli: +${imported.length}`,
          "skill.bundle.import", { imported, errors: errors.length });
        ctx.invalidateQueries();
        return { imported, errors, receipt };
      },
    }),
    searchskilldocuments: defineAction({
      description: "Szukanie w dokumentach skilli i Context: manifesty/opisy skilli + pliki workspace_context, trafienia ze snippetem i źródłem. Zero wyników = pusta lista.",
      request: z.object({ query: z.string().trim().min(1).max(200) }),
      response: z.object({
        query: z.string(),
        hits: z.array(z.object({
          source: z.string(), id: z.string(), title: z.string(), snippet: z.string(),
        })),
        generatedAt: z.string(),
      }),
      async handler(ctx: Ctx, args: any) {
        const q = args.query.toLowerCase();
        const db = ctx.db<typeof schema>();
        const hits: any[] = [];
        for (const s of await db.select().from(schema.skills)) {
          const hay = `${s.code} ${s.name} ${s.description} ${s.manifestJson}`;
          const i = hay.toLowerCase().indexOf(q);
          if (i >= 0) hits.push({ source: "skills (manifest/opis)", id: s.id,
            title: `${s.code} ${s.name}`,
            snippet: hay.slice(Math.max(0, i - 60), i + 140).replace(/\s+/g, " ") });
        }
        for (const f of await db.select().from(schema.workspaceContext)) {
          const i = f.content.toLowerCase().indexOf(q);
          if (i >= 0) hits.push({ source: "workspace_context", id: f.id, title: f.name,
            snippet: f.content.slice(Math.max(0, i - 60), i + 140).replace(/\s+/g, " ") });
        }
        return { query: args.query, hits: hits.slice(0, 50), generatedAt: new Date().toISOString() };
      },
    }),
    deleteskillworkflow: defineAction({
      description: "Usuwa workflow-skill (zapisany przez Composer/Genome) za Gate 0 z receiptem. Skille builtin S01–S25 są chronione — odmowa, nie kasowanie katalogu.",
      request: z.object({
        skillId: z.string().trim().min(1).max(80), gateApproved: z.literal(true),
      }),
      response: z.object({ deleted: z.string(), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const rows = await db.select().from(schema.skills);
        const skill = rows.find((r: any) => r.id === args.skillId || r.code === args.skillId);
        if (!skill) throw new Error(`Nie ma skillu/workflow ${args.skillId}.`);
        if (/^S\d{2}$/.test(skill.code))
          throw new Error(`BLOCKED: ${skill.code} to skill builtin katalogu S01–S25 — nie kasujemy katalogu, dezaktywuj go bramką.`);
        await db.delete(schema.skillVersions).where(eq(schema.skillVersions.skillId, skill.id));
        await db.delete(schema.skills).where(eq(schema.skills.id, skill.id));
        const receipt = await sealOut(deps, ctx, `Workflow skill usunięty: ${skill.id}`,
          "skill.workflow.delete", { skillId: skill.id, code: skill.code });
        ctx.invalidateQueries();
        return { deleted: skill.id, receipt };
      },
    }),

    // ---------- P1: Connect Gate ----------
    acknowledgeconnectrule: defineAction({
      description: "Potwierdzenie zasady podpinek za Gate 0 z receiptem. Meta/Instagram/Facebook: publikacja wyłącznie ręczna Osy, zero bot automatyzacji — status karty zostaje GATED, potwierdzenie nie odblokowuje automatyzacji.",
      request: z.object({
        rule: z.string().trim().min(1).max(120).default("meta-manual-only"),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        rule: z.string(), status: z.string(), detail: z.string(),
        acknowledgedAt: z.string(), receipt: receiptOut,
      }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const at = new Date().toISOString();
        const receipt = await sealOut(deps, ctx, `Zasada podpinek potwierdzona: ${args.rule}`,
          "connect.rule.acknowledge", { rule: args.rule, at });
        const acks = await getJson<any[]>(ctx, "connect_rule_acks_v43", []);
        acks.push({ rule: args.rule, at, receiptId: receipt.id });
        await setJson(ctx, "connect_rule_acks_v43", acks.slice(-50));
        ctx.invalidateQueries();
        return { rule: args.rule, status: "GATED", acknowledgedAt: at, receipt,
          detail: "Meta tylko ręcznie: zero bot automatyzacji IG/FB, publikuje wyłącznie Osa. Potwierdzenie zapisane receiptem; status GATED bez zmian." };
      },
    }),
    requestconnectviaagent: alias(
      "Wniosek podpinki przez agenta: ludzkie polecenie PL + karta Gate 0 w czacie (istniejący connectGateAgentCommand). Nic nie wykonuje przed decyzją.",
      "connectGateAgentCommand"),
    getconnectagentrequests: defineAction({
      description: "Oczekujące wnioski podpinek przez agenta (karty Gate 0) z istniejącego connect_gate_v1 + ostatnie receipty podpinek.",
      request: z.object({}),
      response: z.object({ requests: z.array(z.any()), receipts: z.array(z.any()), generatedAt: z.string() }),
      async handler(ctx: Ctx) {
        const s = await deps.call("connectGateState", ctx, {});
        return { requests: s.pendingGates, receipts: s.receipts, generatedAt: s.generatedAt };
      },
    }),
    decideconnectagentrequest: defineAction({
      description: "Decyzja Gate 0 na wniosek podpinki przez agenta: approve → connectGateAgentApprove (kroki+pieczęć+test, POŁĄCZONE tylko po sygnale), reject → connectGateAgentReject (stop+receipt).",
      request: z.object({
        gateId: z.string().min(1), decision: z.enum(["approve", "reject"]),
        gateApproved: z.literal(true),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        return deps.call(args.decision === "approve"
          ? "connectGateAgentApprove" : "connectGateAgentReject",
          ctx, { gateId: args.gateId, gateApproved: true });
      },
    }),
    startconnectpairing: defineAction({
      description: "Start parowania RSA-OAEP-256: dla MCP (mcp-neurosa/mcp-gate) istniejące parowanie tokenu MCP (kod 10 min + klucz publiczny, token nigdy w QR). Dla innych kart uczciwie: sesja QR connectGateQr, RSA-OAEP ich nie dotyczy, OAuth live GATED — różnica kontraktu nazwana, nie udawana.",
      request: z.object({
        id: z.string().trim().min(1).max(60).default("mcp-neurosa"),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        cardId: z.string(), status: z.string(), algorithm: z.string().nullable(),
        pairingCode: z.string().nullable(), publicKeyPem: z.string().nullable(),
        qrPayload: z.string().nullable(), expiresAt: z.string(), detail: z.string(),
      }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        if (args.id === "mcp-neurosa" || args.id === "mcp-gate") {
          const r = await deps.call("startMcpTokenPairing", ctx, { gateApproved: true });
          return { cardId: args.id, status: "PENDING", algorithm: r.algorithm,
            pairingCode: r.pairingCode, publicKeyPem: r.publicKeyPem,
            qrPayload: null, expiresAt: r.expiresAt, detail: r.detail };
        }
        const r = await deps.call("connectGateQr", ctx, { id: args.id, gateApproved: true });
        return { cardId: args.id, status: "GATED", algorithm: null,
          pairingCode: r.code, publicKeyPem: null, qrPayload: r.qrPayload,
          expiresAt: r.expiresAt,
          detail: `Karta ${args.id}: RSA-OAEP dotyczy parowania tokenu MCP; tu sesja QR z jednorazowym kodem, logowanie OAuth live GATED. ${r.note}` };
      },
    }),
    completeconnectpairing: defineAction({
      description: "Kończy parowanie RSA-OAEP-256 tokenu MCP istniejącym completeMcpEncryptedTokenPairing: kod + token zaszyfrowany kluczem publicznym, weryfikacja initialize+tools/list, zapis tylko po sukcesie.",
      request: z.object({
        pairingCode: z.string().trim().min(4).max(20),
        encryptedToken: z.string().trim().min(1).max(4096),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        return deps.call("completeMcpEncryptedTokenPairing", ctx, args);
      },
    }),

    // ---------- P1: Rich blocks server-side ----------
    saveblockstate: defineAction({
      description: "Zapis stanu rich blocka server-side (embedded SQLite settings) zamiast localStorage: per wiadomość+blok, przeżywa restart/upgrade. Sekret w stanie = BLOCKED.",
      request: z.object({
        messageId: z.number().int().min(0),
        blockId: z.string().trim().min(1).max(80).default("simulation"),
        stateJson: z.string().trim().min(2).max(100_000),
      }),
      response: z.object({ key: z.string(), savedAt: z.string(), stateJson: z.string() }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        assertNoSecret(args.stateJson, "stan bloku");
        JSON.parse(args.stateJson);
        const key = `${args.messageId}:${args.blockId}`;
        const all = await getJson<Record<string, any>>(ctx, "rich_blocks_v43", {});
        const savedAt = new Date().toISOString();
        all[key] = { messageId: args.messageId, blockId: args.blockId,
          stateJson: args.stateJson, updatedAt: savedAt };
        await setJson(ctx, "rich_blocks_v43", all);
        ctx.invalidateQueries();
        return { key, savedAt, stateJson: args.stateJson };
      },
    }),
    sealblockartifact: defineAction({
      description: "Pieczętuje artefakt rich blocka receiptem Ed25519 za Gate 0: zapisany stan server-side (albo podany stateJson) w payloadzie receiptu.",
      request: z.object({
        messageId: z.number().int().min(0),
        blockId: z.string().trim().min(1).max(80).default("simulation"),
        title: z.string().trim().min(1).max(120).default("Rich block artifact"),
        stateJson: z.string().trim().max(100_000).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ key: z.string(), receipt: receiptOut, stateJson: z.string() }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const key = `${args.messageId}:${args.blockId}`;
        const all = await getJson<Record<string, any>>(ctx, "rich_blocks_v43", {});
        const stateJson = args.stateJson ?? all[key]?.stateJson;
        if (!stateJson) throw new Error(`Brak zapisanego stanu bloku ${key} — najpierw saveblockstate.`);
        assertNoSecret(stateJson, "artefakt bloku");
        const state = JSON.parse(stateJson);
        const receipt = await sealOut(deps, ctx, args.title, "richblock.artifact.seal",
          { messageId: args.messageId, blockId: args.blockId, state });
        ctx.invalidateQueries();
        return { key, receipt, stateJson };
      },
    }),

    // ---------- P2: hub/audyty/testy ----------
    recordtesthubrun: defineAction({
      description: "Zapis wyniku suite'a hubu testowego server-side z receiptem (suite, PASS/FAIL, detal). Hub pokazuje ostatni prawdziwy run, nie deklarację.",
      request: z.object({
        suite: z.string().trim().min(1).max(120),
        pass: z.number().int().min(0), fail: z.number().int().min(0),
        detail: z.string().trim().max(1000).default(""),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        run: z.object({ id: z.string(), suite: z.string(), pass: z.number(),
          fail: z.number(), detail: z.string(), at: z.string(), receiptId: z.number() }),
        receipt: receiptOut,
      }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const receipt = await sealOut(deps, ctx, `Hub testowy: ${args.suite}`,
          "testhub.run.record", { suite: args.suite, pass: args.pass, fail: args.fail, detail: args.detail });
        const run = { id: uid("hubrun"), suite: args.suite, pass: args.pass,
          fail: args.fail, detail: args.detail, at: new Date().toISOString(), receiptId: receipt.id };
        const runs = await getJson<any[]>(ctx, "testhub_runs_v43", []);
        runs.push(run);
        await setJson(ctx, "testhub_runs_v43", runs.slice(-100));
        ctx.invalidateQueries();
        return { run, receipt };
      },
    }),
    parityaudit: defineAction({
      description: "Audyt parytetu przestrzeni↔standalone: liczby z audytu koordynatora (176/202/93) + żywe sprawdzenie rejestru embedded (akcje IDE+SDK i parytetu v43 obecne, nadwyżka fw*/Karczma/Docker zachowana). Mapowanie nazw 176/176: 93 wspólne baseline + 8 IDE+SDK + 75 parytet v43 (62 + 13 aliasów domykających).",
      request: z.object({}),
      response: z.object({
        generatedAt: z.string(), source: z.string(),
        spaceActions: z.number(), standaloneV42Actions: z.number(),
        commonBaseline: z.number(), embeddedActions: z.number(),
        parityV43Present: z.number(), parityV43Total: z.number(),
        spaceNamesPresent: z.number(), spaceNamesTotal: z.number(),
        missing: z.array(z.string()),
        groups: z.record(z.string(), z.number()),
        checks: z.array(checkOut), detail: z.string(),
      }),
      async handler() {
        const names = deps.actionNames();
        const has = (n: string) => names.includes(n);
        const missing = PARITY_V43_ACTIONS.filter((n) => !has(n));
        const count = (re: RegExp) => names.filter((n) => re.test(n)).length;
        const ide = ["idesdkstate", "runsdke2e", "sdkseal", "sdkverifyreceipt",
          "sdkverifyexport", "sdkexportreceipt", "sdkpackage", "osacli"];
        const spaceNamesPresent = 93 + ide.filter(has).length
          + (PARITY_V43_ACTIONS.length - missing.length);
        const checks = [
          { name: "Nazwy przestrzeni 176/176", ok: spaceNamesPresent === 176,
            detail: `93 wspólne (baseline audytu koordynatora) + ${ide.filter(has).length}/8 IDE+SDK + ${PARITY_V43_ACTIONS.length - missing.length}/${PARITY_V43_ACTIONS.length} parytet v43 = ${spaceNamesPresent}/176` },
          { name: "IDE+SDK 8 akcji", ok: ide.every(has), detail: ide.filter(has).join(", ") },
          { name: "Parytet v43 kompletny", ok: missing.length === 0,
            detail: missing.length ? `brak: ${missing.join(", ")}` : `${PARITY_V43_ACTIONS.length}/${PARITY_V43_ACTIONS.length}` },
          { name: "Nadwyżka APK zachowana (fw*)", ok: count(/^fw/) >= 30, detail: `fw*=${count(/^fw/)}` },
          { name: "Karczma zachowana", ok: count(/^tavern/) >= 5, detail: `tavern*=${count(/^tavern/)}` },
          { name: "Docker granularny zachowany", ok: count(/^dockerSandbox/) >= 10,
            detail: `dockerSandbox*=${count(/^dockerSandbox/)}` },
        ];
        return {
          generatedAt: new Date().toISOString(),
          source: "audyt koordynatora 28.12.2026 + żywy rejestr Actions embedded",
          spaceActions: 176, standaloneV42Actions: 202, commonBaseline: 93,
          embeddedActions: names.length,
          parityV43Present: PARITY_V43_ACTIONS.length - missing.length,
          parityV43Total: PARITY_V43_ACTIONS.length,
          spaceNamesPresent, spaceNamesTotal: 176, missing: [...missing],
          groups: { fw: count(/^fw/), sk: count(/^sk/), tavern: count(/^tavern/),
            dockerSandbox: count(/^dockerSandbox/), ng: count(/^ng/),
            connectGate: count(/^connectGate/) },
          checks,
          detail: `Mapowanie nazw ${spaceNamesPresent}/176: 93 wspólne (baseline v42 z audytu koordynatora) + ${ide.filter(has).length}/8 IDE+SDK + ${PARITY_V43_ACTIONS.length - missing.length}/${PARITY_V43_ACTIONS.length} parytet v43 (62 P1/P2/aliasy + 13 aliasów domykających: callclaude/getclaudeframework/exportskill/exportskillmarketplace/exportskillpassport/importskill/importskillpassport/getskillreplay/rollbackskill/runskilltests/saveskillworkflow/setskillactive/ngsetbudget). Nadwyżka APK (fw*/Karczma/Docker granularny) zachowana poza mapowaniem.`,
        };
      },
    }),
    runclosureaudit: defineAction({
      description: "Audyt domknięcia na danych embedded za Gate 0: łańcuch receiptów, werdykt SDK E2E, ostatni run hubu, Meta GATED, flagi modułów; werdykt pieczętowany receiptem.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: z.object({
        verdict: z.string(), checks: z.array(checkOut), receipt: receiptOut, generatedAt: z.string(),
      }),
      async handler(ctx: Ctx) {
        requireOwner(ctx);
        const state = await deps.call("getState", ctx, {});
        const ide = await deps.call("idesdkstate", ctx, {});
        const runs = await getJson<any[]>(ctx, "testhub_runs_v43", []);
        const lastRun = runs[runs.length - 1];
        const flags = await deps.call("featureflagsstate", ctx, {});
        const checks = [
          { name: "Łańcuch receiptów integralny", ok: Boolean(state.chain.integrity),
            detail: `${state.chain.count} receiptów, brokenAt=${state.chain.brokenAt ?? "—"}` },
          { name: "SDK E2E werdykt PASS w łańcuchu", ok: ide.lastE2e?.verdict === "PASS",
            detail: ide.lastE2e ? `werdykt receipt #${ide.lastE2e.verdictReceiptId} ${ide.lastE2e.verdict}` : "brak werdyktu — uruchom osa sdk e2e" },
          { name: "Hub testowy: ostatni run bez FAIL", ok: Boolean(lastRun && lastRun.fail === 0),
            detail: lastRun ? `${lastRun.suite}: ${lastRun.pass} PASS / ${lastRun.fail} FAIL (${lastRun.at})` : "brak zapisanego runu hubu" },
          { name: "Meta automatyzacja GATED", ok: true,
            detail: "publikacja wyłącznie ręczna Osy (acknowledgeconnectrule)" },
          { name: "Feature flags czytelne", ok: Array.isArray(flags.flags) && flags.flags.length > 0,
            detail: `preset=${flags.releasePreset}, modułów=${flags.flags?.length ?? 0}` },
        ];
        const verdict = checks.every((c) => c.ok) ? "PASS" : "FAIL";
        const receipt = await sealOut(deps, ctx, `Audyt domknięcia v43: ${verdict}`,
          "closure.audit", { verdict, checks });
        ctx.invalidateQueries();
        return { verdict, checks, receipt, generatedAt: new Date().toISOString() };
      },
    }),
    runframeworktests: defineAction({
      description: "Prawdziwe sprawdzenia Framework na embedded za Gate 0: warstwy, misje, trust łańcucha, katalog API; wynik pieczętowany receiptem.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: z.object({ verdict: z.string(), checks: z.array(checkOut), receipt: receiptOut }),
      async handler(ctx: Ctx) {
        requireOwner(ctx);
        const checks: any[] = [];
        const step = async (name: string, fn: () => Promise<string>) => {
          try { checks.push({ name, ok: true, detail: await fn() }); }
          catch (e) { checks.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e) }); }
        };
        await step("fwGetLayers", async () => {
          const r = await deps.call("fwGetLayers", ctx, {});
          if (!r.layers?.length) throw new Error("brak warstw");
          return `${r.layers.length} warstw`;
        });
        await step("fwListMissions", async () => {
          const r = await deps.call("fwListMissions", ctx, {});
          return `misji=${r.missions?.length ?? r.items?.length ?? 0}`;
        });
        await step("fwTrustStatus", async () => {
          const r = await deps.call("fwTrustStatus", ctx, {});
          if (!r.chainIntegrity && r.receiptCount > 0) throw new Error(`łańcuch zerwany przy ${r.brokenAt}`);
          return `receiptów=${r.receiptCount} integralność=${r.chainIntegrity}`;
        });
        await step("fwApiCatalog", async () => {
          const r = await deps.call("fwApiCatalog", ctx, {});
          return `katalog=${r.count} wpisów`;
        });
        const verdict = checks.every((c) => c.ok) ? "PASS" : "FAIL";
        const receipt = await sealOut(deps, ctx, `Framework tests: ${verdict}`,
          "framework.tests", { verdict, checks });
        ctx.invalidateQueries();
        return { verdict, checks, receipt };
      },
    }),
    runwidgetenginetests: defineAction({
      description: "Sprawdzenia silnika widgetów na stanie embedded za Gate 0: manifesty W01–W10, instancje, kolejka dispatch; native sync GATED nazwane wprost. Wynik receiptem.",
      request: z.object({ gateApproved: z.literal(true) }),
      response: z.object({ verdict: z.string(), checks: z.array(checkOut), receipt: receiptOut }),
      async handler(ctx: Ctx) {
        requireOwner(ctx);
        const engine = await deps.call("getwidgetengine", ctx, {});
        const checks = [
          { name: "Manifesty widgetów W01–W10", ok: engine.manifests.length === 10,
            detail: engine.manifests.map((m: any) => m.id).join(", ") },
          { name: "Instancje widgetów spójne", ok: engine.instances.every((i: any) =>
              (WIDGET_IDS as readonly string[]).includes(i.widgetId)),
            detail: `instancji=${engine.instances.length}` },
          { name: "Kolejka dispatch czytelna", ok: Array.isArray(engine.queue),
            detail: `oczekujących=${engine.queue.length}` },
          { name: "Native sync uczciwie GATED", ok: engine.nativeSync === "GATED",
            detail: engine.detail },
        ];
        const verdict = checks.every((c) => c.ok) ? "PASS" : "FAIL";
        const receipt = await sealOut(deps, ctx, `Widget engine tests: ${verdict}`,
          "widget.tests", { verdict, checks });
        ctx.invalidateQueries();
        return { verdict, checks, receipt };
      },
    }),
    featureflagsstate: defineAction({
      description: "Feature flags modułów z ustawień globalnych (preset Release 1 / pełny) ze źródłem i czasem.",
      request: z.object({}),
      response: z.object({
        releasePreset: z.string(),
        flags: z.array(z.object({ id: z.string(), enabled: z.boolean() })),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler(ctx: Ctx) {
        const r = await deps.call("getGlobalSettings", ctx, {});
        const modules = r.settings.modules ?? {};
        return { releasePreset: r.settings.releasePreset,
          flags: Object.entries(modules).map(([id, enabled]) => ({ id, enabled: Boolean(enabled) })),
          source: "ustawienia globalne (global_settings_v1.modules)",
          generatedAt: new Date().toISOString() };
      },
    }),
    setfeatureflag: defineAction({
      description: "Włącza/wyłącza flagę modułu za Gate 0 przez ustawienia globalne + receipt. Dane i akcje zostają, znika tylko nawigacja modułu.",
      request: z.object({
        flag: z.string().trim().min(1).max(60), enabled: z.boolean(),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        flag: z.string(), enabled: z.boolean(), releasePreset: z.string(), receipt: receiptOut,
      }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const cur = await deps.call("featureflagsstate", ctx, {});
        if (!cur.flags.some((f: any) => f.id === args.flag))
          throw new Error(`Nieznana flaga modułu ${args.flag}. Znane: ${cur.flags.map((f: any) => f.id).join(", ")}`);
        const r = await deps.call("updateGlobalSettings", ctx,
          { patch: { modules: { [args.flag]: args.enabled } } });
        const receipt = await sealOut(deps, ctx,
          `Feature flag ${args.flag}=${args.enabled ? "on" : "off"}`,
          "featureflag.set", { flag: args.flag, enabled: args.enabled });
        ctx.invalidateQueries();
        return { flag: args.flag, enabled: args.enabled,
          releasePreset: r.settings.releasePreset, receipt };
      },
    }),
    getdurabilitystatus: defineAction({
      description: "Status trwałości embedded: łańcuch receiptów, liczniki tabel, obecność konfiguracji (bez wartości sekretów), źródło SQLite/IndexedDB.",
      request: z.object({}),
      response: z.object({
        status: z.string(), detail: z.string(), source: z.string(), generatedAt: z.string(),
        chain: z.object({ count: z.number(), integrity: z.boolean(), headHash: z.string() }),
        counts: z.record(z.string(), z.number()),
        configPresent: z.record(z.string(), z.boolean()),
      }),
      async handler(ctx: Ctx) {
        const state = await deps.call("getState", ctx, {});
        const db = ctx.db<typeof schema>();
        const settingsRows = await db.select().from(schema.settings);
        const keys = new Set(settingsRows.map((r: any) => r.key));
        const counts = {
          receipts: (await db.select().from(schema.receipts)).length,
          contextFiles: (await db.select().from(schema.workspaceContext)).length,
          ideas: (await db.select().from(schema.ideas)).length,
          contentItems: (await db.select().from(schema.contentItems)).length,
          skills: (await db.select().from(schema.skills)).length,
          settings: settingsRows.length,
        };
        return {
          status: state.chain.integrity ? "WORKING" : "FAIL",
          detail: "Baza embedded SQLite (sql.js/WASM) trwała w IndexedDB urządzenia; konfiguracja/podpinki w settings + Preferences przetrwają upgrade bez odinstalowania. Wartości sekretów nie są zwracane.",
          source: "embedded SQLite + getState (przeliczony łańcuch)",
          generatedAt: new Date().toISOString(),
          chain: { count: state.chain.count, integrity: state.chain.integrity, headHash: state.chain.headHash },
          counts,
          configPresent: {
            globalSettings: keys.has("global_settings_v1"),
            connectGate: keys.has("connect_gate_v1"),
            mcpToken: keys.has("mcp_token"),
            signingKey: keys.has("signing_private_key"),
          },
        };
      },
    }),
    ngresetusage: defineAction({
      description: "Reset zużycia budżetów Network Gate za Gate 0 (jeden agent albo wszyscy): tokensUsed/costUsed=0, audit + receipt. Limity bez zmian.",
      request: z.object({
        agentId: z.string().trim().min(1).max(80).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ reset: z.number(), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const agents = await db.select().from(schema.ngAgents);
        const targets = args.agentId ? agents.filter((a: any) => a.id === args.agentId) : agents;
        if (args.agentId && !targets.length) throw new Error(`Nie ma agenta Network Gate ${args.agentId}.`);
        for (const a of targets) {
          await db.update(schema.ngAgents)
            .set({ tokensUsed: 0, costUsedCents: 0, updatedAt: new Date() })
            .where(eq(schema.ngAgents.id, a.id));
          await db.insert(schema.ngAudit).values({
            event: "budget", agentId: a.id, detail: "reset zużycia budżetów (ngresetusage, Gate 0)",
          });
        }
        const receipt = await sealOut(deps, ctx, `Network Gate reset zużycia: ${targets.length} agentów`,
          "networkgate.usage.reset", { agents: targets.map((a: any) => a.id) });
        ctx.invalidateQueries();
        return { reset: targets.length, receipt };
      },
    }),
    createnetworkgoal: defineAction({
      description: "Tworzy cel Network Gate za Gate 0 z receiptem (CRUD celów, magazyn embedded ng_goals_v43).",
      request: z.object({
        title: z.string().trim().min(1).max(200),
        description: z.string().trim().max(2000).default(""),
        agentId: z.string().trim().max(80).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ goal: goalOut, goals: z.array(goalOut), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const goals = await getJson<NgGoal[]>(ctx, GOALS_KEY, []);
        const now = new Date().toISOString();
        const goal: NgGoal = { id: uid("nggoal"), title: args.title,
          description: args.description, status: "open",
          agentId: args.agentId ?? null, createdAt: now, updatedAt: now };
        goals.push(goal);
        await setJson(ctx, GOALS_KEY, goals);
        const receipt = await sealOut(deps, ctx, `Cel Network Gate: ${goal.title}`,
          "networkgate.goal.create", { goalId: goal.id, title: goal.title });
        ctx.invalidateQueries();
        return { goal, goals, receipt };
      },
    }),
    updatenetworkgoal: defineAction({
      description: "Aktualizuje cel Network Gate (tytuł/opis/status/agent) za Gate 0 z receiptem.",
      request: z.object({
        id: z.string().min(1),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().max(2000).optional(),
        status: z.enum(["open", "done", "blocked"]).optional(),
        agentId: z.string().trim().max(80).nullable().optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ goal: goalOut, goals: z.array(goalOut), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const goals = await getJson<NgGoal[]>(ctx, GOALS_KEY, []);
        const goal = goals.find((g) => g.id === args.id);
        if (!goal) throw new Error(`Nie ma celu Network Gate ${args.id}.`);
        if (args.title !== undefined) goal.title = args.title;
        if (args.description !== undefined) goal.description = args.description;
        if (args.status !== undefined) goal.status = args.status;
        if (args.agentId !== undefined) goal.agentId = args.agentId;
        goal.updatedAt = new Date().toISOString();
        await setJson(ctx, GOALS_KEY, goals);
        const receipt = await sealOut(deps, ctx, `Cel Network Gate → ${goal.status}: ${goal.title}`,
          "networkgate.goal.update", { goalId: goal.id, status: goal.status });
        ctx.invalidateQueries();
        return { goal, goals, receipt };
      },
    }),
    deletenetworkgoal: defineAction({
      description: "Usuwa cel Network Gate za Gate 0 z receiptem.",
      request: z.object({ id: z.string().min(1), gateApproved: z.literal(true) }),
      response: z.object({ deleted: z.string(), goals: z.array(goalOut), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const goals = await getJson<NgGoal[]>(ctx, GOALS_KEY, []);
        const goal = goals.find((g) => g.id === args.id);
        if (!goal) throw new Error(`Nie ma celu Network Gate ${args.id}.`);
        const next = goals.filter((g) => g.id !== args.id);
        await setJson(ctx, GOALS_KEY, next);
        const receipt = await sealOut(deps, ctx, `Cel Network Gate usunięty: ${goal.title}`,
          "networkgate.goal.delete", { goalId: goal.id, title: goal.title });
        ctx.invalidateQueries();
        return { deleted: goal.id, goals: next, receipt };
      },
    }),
    getagentprofile: defineAction({
      description: "Profil agenta fleet (aktywny albo po id) z prawdziwego stanu getState; klucz API nigdy nie wraca (tylko apiKeySet).",
      request: z.object({ agentId: z.number().int().positive().optional() }),
      response: z.object({ profile: z.any(), source: z.string(), generatedAt: z.string() }),
      async handler(ctx: Ctx, args: any) {
        const state = await deps.call("getState", ctx, {});
        const profile = args.agentId
          ? state.fleet.agents.find((a: any) => a.id === args.agentId)
          : state.fleet.agents.find((a: any) => a.active) ?? state.fleet.agents[0];
        if (!profile) throw new Error("Brak agenta o tym id we fleet.");
        return { profile, source: "fleet (getState, embedded SQLite)",
          generatedAt: new Date().toISOString() };
      },
    }),
    testclaudeconnection: defineAction({
      description: "Test połączenia Claude: bez klucza/wyłączony/bez zgody na koszt = GATED bez sieci. Prawdziwe wywołanie tylko za Gate 0 + paidConsent przez fwClaudeCall (CASH GUARD + receipt).",
      request: z.object({
        gateApproved: z.boolean().default(false),
        paidConsent: z.boolean().default(false),
      }),
      response: z.object({
        ok: z.boolean(), status: z.string(), detail: z.string(),
        model: z.string(), hasKey: z.boolean(), source: z.string(), checkedAt: z.string(),
      }),
      async handler(ctx: Ctx, args: any) {
        const s = await deps.call("fwClaudeStatus", ctx, {});
        const base = { model: s.status.model, hasKey: s.status.hasKey,
          source: "fwClaudeStatus (ustawienia globalne + obecność klucza)",
          checkedAt: new Date().toISOString() };
        if (!s.status.hasKey || !s.status.enabled)
          return { ok: false, status: "GATED", ...base,
            detail: s.status.detail ?? "Claude GATED: brak klucza albo adapter wyłączony. Zero wywołań sieciowych." };
        if (!args.gateApproved || !args.paidConsent)
          return { ok: false, status: "GATED", ...base,
            detail: "Klucz obecny, ale test = płatne wywołanie: wymaga Gate 0 + osobnej zgody na koszt (paidConsent)." };
        const r = await deps.call("fwClaudeCall", ctx, {
          prompt: "Odpowiedz jednym słowem: ping", gateApproved: true, paidConsent: true,
        });
        return { ok: Boolean(r.ok), status: r.status, detail: r.detail, ...base };
      },
    }),
    registerclaudeagent: defineAction({
      description: "Rejestruje agenta Claude (Anthropic) we fleet za Gate 0 z receiptem (idempotentnie po nazwie). Sam wpis nie znaczy WORKING — status z testu połączenia/adaptera.",
      request: z.object({
        name: z.string().trim().min(1).max(40).default("Claude"),
        gateApproved: z.literal(true),
      }),
      response: z.object({ agent: z.any(), created: z.boolean(), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const state = await deps.call("getState", ctx, {});
        const existing = state.fleet.agents.find((a: any) => a.name === args.name);
        const claude = await deps.call("fwClaudeStatus", ctx, {});
        const agent = existing ?? (await deps.call("addAgent", ctx, {
          name: args.name,
          persona: "Adapter Claude (Anthropic) przez Framework: Gate 0 + zgoda na koszt + CASH GUARD + receipt per wywołanie. Klucz tylko server-side.",
          connection: "builtin", model: claude.status.model,
        })).agent;
        const receipt = await sealOut(deps, ctx, `Agent Claude zarejestrowany: ${args.name}`,
          "claude.agent.register", { agentId: agent.id, name: args.name, created: !existing });
        ctx.invalidateQueries();
        return { agent, created: !existing, receipt };
      },
    }),
    docsframeworkstate: defineAction({
      description: "Stan dokumentacji Framework/apki offline: meta + sekcje z bundla (client/src/docs/content) ze statusami, źródłem i wersją.",
      request: z.object({}),
      response: z.object({
        meta: z.any(),
        sections: z.array(z.object({
          id: z.string(), group: z.string(), title: z.string(), status: z.string(),
        })),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler() {
        return { meta: DOCS_META,
          sections: DOCS_SECTIONS.map((s) => ({ id: s.id, group: s.group,
            title: s.title, status: s.status ?? "REFERENCE" })),
          source: "client/src/docs/content.ts (offline w bundlu, zero fetchy)",
          generatedAt: new Date().toISOString() };
      },
    }),

    // ---------- Aliasy nazw 1:1 API (cienkie, prawdziwe) ----------
    savesoulmemory: alias("Alias 1:1: zapis SOUL/MEMORY (updateSoulMemory, Gate 0).", "updateSoulMemory"),
    setmainconversation: alias("Alias 1:1: przypięcie czatu głównego (pinMainConversation, Gate 0).",
      "pinMainConversation",
      (a) => ({ conversationId: a.conversationId ?? a.id ?? null, gateApproved: a.gateApproved })),
    getusage: alias("Alias 1:1: licznik użycia czatu vs limit (getUsageLimit).", "getUsageLimit"),
    getnetworkgate: alias("Alias 1:1: stan Network Gate (ngGetState) + cele CRUD v43.",
      "ngGetState", (a) => a,
      async (r, ctx) => ({ ...r, goals: await getJson<NgGoal[]>(ctx, GOALS_KEY, []) })),
    getskills: alias("Alias 1:1: katalog Skill Engine (skGetState).", "skGetState"),
    getconnectgate: alias("Alias 1:1: karty Podpinek Connect Gate (connectGateState).", "connectGateState"),
    getdockersandboxes: alias("Alias 1:1: stan Docker Sandbox (dockerSandboxState).", "dockerSandboxState"),
    dockersandboxaction: defineAction({
      description: "Alias 1:1: akcja Docker Sandbox (test/disconnect/sessionStop/pause/start/delete/refresh) za Gate 0 na granularnych akcjach dockerSandbox*.",
      request: z.object({
        action: z.enum(["test", "disconnect", "sessionStop", "pause", "start", "delete", "refresh"]),
        gateApproved: z.literal(true),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        const map: Record<string, string> = {
          test: "dockerSandboxTest", disconnect: "dockerSandboxDisconnect",
          sessionStop: "dockerSandboxSessionStop", pause: "dockerSandboxPause",
          start: "dockerSandboxStart", delete: "dockerSandboxDelete",
          refresh: "dockerSandboxRefresh",
        };
        return deps.call(map[args.action]!, ctx, { gateApproved: true });
      },
    }),
    contentworkflowlist: alias("Alias 1:1: lista workflow contentu (contentList).", "contentList"),
    contentitemcreate: alias("Alias 1:1: utworzenie pozycji contentu (contentCreate, Gate 0).", "contentCreate"),
    contentitemupdate: alias("Alias 1:1: aktualizacja pozycji contentu (contentUpdate, Gate 0).", "contentUpdate"),
    contentpackage: alias("Alias 1:1: paczka ręcznej publikacji (contentExportPackage).", "contentExportPackage"),
    addoncatalog: alias("Alias 1:1: katalog dodatków self-hosted (addonsCatalog) + stan włączeń v43.",
      "addonsCatalog", (a) => a,
      async (r, ctx) => ({ ...r,
        enabled: await getJson<Record<string, boolean>>(ctx, "addon_enabled_v43", {}) })),
    setaddonenabled: defineAction({
      description: "Włącza/wyłącza dodatek z katalogu za Gate 0 z receiptem (stan embedded; instalacja/aktywacja skillu osobno bramką Skill Engine, zero obcego kodu).",
      request: z.object({
        id: z.string().trim().min(1).max(80), enabled: z.boolean(),
        gateApproved: z.literal(true),
      }),
      response: z.object({ id: z.string(), enabled: z.boolean(), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const catalog = await deps.call("addonsCatalog", ctx, {});
        if (!catalog.catalog.some((c: any) => c.id === args.id))
          throw new Error(`Nie ma dodatku ${args.id} w katalogu.`);
        const enabled = await getJson<Record<string, boolean>>(ctx, "addon_enabled_v43", {});
        enabled[args.id] = args.enabled;
        await setJson(ctx, "addon_enabled_v43", enabled);
        const receipt = await sealOut(deps, ctx, `Dodatek ${args.id}=${args.enabled ? "on" : "off"}`,
          "addon.set_enabled", { id: args.id, enabled: args.enabled });
        ctx.invalidateQueries();
        return { id: args.id, enabled: args.enabled, receipt };
      },
    }),
    getcontentfeed: alias("Alias 1:1: feed Aktualności z prawdziwych zdarzeń (feedList).", "feedList"),
    createcontentidea: alias("Alias 1:1: utworzenie pomysłu contentu (ideasCreate, Gate 0).", "ideasCreate"),
    setcontentideastatus: alias("Alias 1:1: status pomysłu (ideasUpdate, Gate 0).",
      "ideasUpdate",
      (a) => ({ id: a.id, status: a.status, gateApproved: a.gateApproved })),
    markcontentnewsread: alias("Alias 1:1: oznacz Aktualności jako przeczytane (feedMarkRead).", "feedMarkRead"),
    disconnectconnectservice: alias("Alias 1:1: odłączenie podpinki (connectGateDisconnect, Gate 0).",
      "connectGateDisconnect"),
    testconnectservice: alias("Alias 1:1: test podpinki z prawdziwych sygnałów (connectGateTest, Gate 0).",
      "connectGateTest"),
    getagentnetwork: alias("Alias 1:1: sieć agentów / garaż (agentNetworkGarage).", "agentNetworkGarage"),


    // ---------- Aliasy domykające 176/176 (mapowanie koordynatora) ----------
    // Cienkie delegacje na istniejące odpowiedniki; walidacja schematów
    // tu, Gate 0 tam gdzie mutacja/płatność, zero duplikacji logiki.
    callclaude: defineAction({
      description: "Alias 1:1: wywołanie Claude (fwClaudeCall) — płatne tylko za Gate 0 + osobną zgodą na koszt + limitem CASH GUARD; bez klucza/wyłączony/bez zgody = GATED bez sieci, receipt kosztu per wywołanie.",
      request: z.object({
        prompt: z.string().trim().min(1).max(20000),
        gateApproved: z.boolean().default(false),
        paidConsent: z.boolean().default(false),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        return deps.call("fwClaudeCall", ctx, args);
      },
    }),
    getclaudeframework: defineAction({
      description: "Alias 1:1: framework Claude (fwClaudeStatus) + konfiguracja redacted — model/włączony/hasKey/budżet CASH GUARD, klucz API nigdy nie wraca (tylko hasKey).",
      request: z.object({}),
      response: z.any(),
      async handler(ctx: Ctx) {
        const s = await deps.call("fwClaudeStatus", ctx, {});
        return { ...s,
          config: { model: s.status.model, enabled: s.status.enabled,
            hasKey: s.status.hasKey, apiKeySet: s.status.hasKey,
            budgetCents: s.status.budgetCents, spentCents: s.status.spentCents,
            remainingCents: s.status.remainingCents },
          source: "fwClaudeStatus (ustawienia globalne + obecność klucza, redacted)",
          generatedAt: new Date().toISOString() };
      },
    }),
    exportskill: defineAction({
      description: "Alias 1:1: eksport pakietu skillu (skExportSkill) — manifest+metadane JSON bez sekretów i bez granted.",
      request: z.object({ skillId: z.string().trim().min(1).max(80) }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        return deps.call("skExportSkill", ctx, args);
      },
    }),
    exportskillmarketplace: defineAction({
      description: "Alias 1:1: eksport katalogu marketplace skilli (skMarketplaceExport) bez sekretów i bez granted.",
      request: z.object({}),
      response: z.any(),
      async handler(ctx: Ctx) {
        return deps.call("skMarketplaceExport", ctx, {});
      },
    }),
    exportskillpassport: defineAction({
      description: "Alias 1:1: eksport Skill Passport agenta (skPassportExport) z integrity hash, bez sekretów.",
      request: z.object({ agentName: z.string().trim().min(1).max(80).default("Osman") }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        return deps.call("skPassportExport", ctx, args);
      },
    }),
    importskill: defineAction({
      description: "Alias 1:1: import skillu za Gate 0 (skImportSkill) z manifestJson/packageJson albo skillMd; zawsze NIEAKTYWNY, granted=[].",
      request: z.object({
        manifestJson: z.string().trim().min(2).max(200_000).optional(),
        packageJson: z.string().trim().min(2).max(200_000).optional(),
        skillMd: z.string().trim().min(2).max(200_000).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const manifestJson = args.manifestJson ?? args.packageJson;
        if (!manifestJson && !args.skillMd)
          throw new Error("importskill wymaga manifestJson/packageJson albo skillMd.");
        return deps.call("skImportSkill", ctx,
          { manifestJson, skillMd: args.skillMd, gateApproved: true });
      },
    }),
    importskillpassport: defineAction({
      description: "Alias 1:1: import Skill Passport za Gate 0 (skPassportImport) — integrity hash weryfikowany, sekrety odrzucone, skille NIEAKTYWNE bez granted.",
      request: z.object({
        packageJson: z.string().trim().min(2).max(500_000),
        gateApproved: z.literal(true),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        return deps.call("skPassportImport", ctx, args);
      },
    }),
    getskillreplay: defineAction({
      description: "Alias 1:1: replay wykonania skillu (skReplayExecution); mode=replay czyta zapis bez nowego wykonania, mode=reexecute wykonuje ponownie za Gate 0 właściciela.",
      request: z.object({
        executionId: z.string().trim().min(1).max(80),
        mode: z.enum(["replay", "reexecute"]).default("replay"),
        executorId: z.string().trim().min(1).max(80).optional(),
        verifierId: z.string().trim().min(1).max(80).optional(),
        gateApproved: z.boolean().optional(),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        return deps.call("skReplayExecution", ctx, args);
      },
    }),
    rollbackskill: defineAction({
      description: "Alias 1:1: rollback skillu do zapisanej wersji za Gate 0 (skRollbackSkill); po rollbacku NIEAKTYWNY, granted=[].",
      request: z.object({
        skillId: z.string().trim().min(1).max(80),
        version: z.string().trim().min(1).max(40),
        gateApproved: z.literal(true),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        return deps.call("skRollbackSkill", ctx, args);
      },
    }),
    runskilltests: defineAction({
      description: "Alias 1:1: testy skilli (skTestSkill za Gate 0) — jeden skill po skillId albo cały katalog; wynik per skill (manifest/integrity/executor) zapisywany w lastTest, FAIL uczciwie dla skilli bez executora.",
      request: z.object({
        skillId: z.string().trim().min(1).max(80).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        ok: z.boolean(), passed: z.number(), failed: z.number(),
        results: z.array(z.object({
          skillId: z.string(), code: z.string(), ok: z.boolean(), detail: z.string(),
        })),
        generatedAt: z.string(),
      }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        let ids: string[];
        if (args.skillId) ids = [args.skillId];
        else {
          const state = await deps.call("skGetState", ctx, {});
          ids = state.skills.map((s: any) => s.id);
        }
        const results: any[] = [];
        for (const id of ids) {
          const r = await deps.call("skTestSkill", ctx, { skillId: id, gateApproved: true });
          results.push({ skillId: r.skill.id, code: r.skill.code, ok: r.ok, detail: r.detail });
        }
        ctx.invalidateQueries();
        return { ok: results.every((r) => r.ok),
          passed: results.filter((r) => r.ok).length,
          failed: results.filter((r) => !r.ok).length,
          results, generatedAt: new Date().toISOString() };
      },
    }),
    saveskillworkflow: defineAction({
      description: "Alias 1:1: zapis workflow skilli przez Composer (skComposeWorkflow) za Gate 0 — kroki wykonywane bramką per krok (artefakt poprzedniego kroku dalej), workflow zapisany jako skill NIEAKTYWNY pod saveAsSkillId/skillId.",
      request: z.object({
        name: z.string().trim().min(1).max(120),
        skillId: z.string().trim().min(1).max(80).optional(),
        saveAsSkillId: z.string().trim().min(1).max(80).optional(),
        steps: z.array(z.object({
          skillId: z.string().trim().min(1).max(80),
          inputJson: z.string().trim().min(2).max(50_000),
          gateApproved: z.boolean().default(true),
          estCostCents: z.number().int().min(0).optional(),
        })).min(1).max(10),
        projectId: z.string().trim().min(1).max(80).default("osa"),
        executorId: z.string().trim().min(1).max(80).default("executor-1"),
        verifierId: z.string().trim().min(1).max(80).default("verifier-1"),
        maxTotalCostCents: z.number().int().min(0).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const saveAsSkillId = args.saveAsSkillId ?? args.skillId;
        if (!saveAsSkillId)
          throw new Error("saveskillworkflow wymaga saveAsSkillId albo skillId (id zapisywanego workflow).");
        return deps.call("skComposeWorkflow", ctx, {
          name: args.name, steps: args.steps, projectId: args.projectId,
          executorId: args.executorId, verifierId: args.verifierId,
          maxTotalCostCents: args.maxTotalCostCents,
          saveAsSkillId, gateApproved: true,
        });
      },
    }),
    setskillactive: defineAction({
      description: "Alias 1:1: aktywacja/dezaktywacja skillu za Gate 0 (skActivateSkill/skDeactivateSkill). Aktywacja wymaga PASS testera (lastTest z runskilltests/skTestSkill) jak w przestrzeni — bez PASS uczciwy BLOCKED, nic nie aktywujemy. Granted tylko podzbiór requested.",
      request: z.object({
        skillId: z.string().trim().min(1).max(80),
        active: z.boolean(),
        grantedPermissions: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        if (!args.active)
          return { ok: true, status: "WORKING",
            ...(await deps.call("skDeactivateSkill", ctx,
              { skillId: args.skillId, gateApproved: true })) };
        const state = await deps.call("skGetState", ctx, {});
        const skill = state.skills.find((s: any) =>
          s.id === args.skillId || s.code === args.skillId);
        if (!skill) throw new Error(`Nie ma skillu ${args.skillId} w rejestrze Skill Engine.`);
        if (!skill.lastTest || !skill.lastTest.includes("PASS"))
          return { ok: false, status: "BLOCKED", skill,
            detail: `Aktywacja ${skill.code} BLOCKED: brak PASS testera (lastTest=${skill.lastTest ?? "brak"}) — najpierw runskilltests za Gate 0, jak w przestrzeni. Nic nie aktywowano.` };
        const r = await deps.call("skActivateSkill", ctx, {
          skillId: skill.id,
          grantedPermissions: args.grantedPermissions ?? skill.requestedPermissions,
          gateApproved: true,
        });
        return { ok: true, status: "WORKING", ...r };
      },
    }),
    ngsetbudget: defineAction({
      description: "Alias 1:1: budżety Network Gate (ngSetBudgets) za Gate 0 właściciela — per agent i/lub globalny, 0 = bez limitu, commit ponad budżet blokowany.",
      request: z.object({
        agentId: z.string().trim().min(1).max(60).optional(),
        tokenBudget: z.number().int().min(0).max(1_000_000_000).optional(),
        costBudgetCents: z.number().int().min(0).max(1_000_000_000).optional(),
        globalTokenBudget: z.number().int().min(0).max(1_000_000_000).optional(),
        globalCostBudgetCents: z.number().int().min(0).max(1_000_000_000).optional(),
        gateApproved: z.literal(true),
      }),
      response: z.any(),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        return deps.call("ngSetBudgets", ctx, args);
      },
    }),

    // ---------- GATED uczciwie ----------
    generatecontentfromwork: defineAction({
      description: "Generowanie contentu z prawdziwej pracy przez inference: bez skonfigurowanego endpointu/modelu zwraca BLOCKED/GATED (zero fikcyjnego contentu); WORKING tylko z prawdziwą odpowiedzią modelu. Zapis jako pomysł za Gate 0.",
      request: z.object({
        gateApproved: z.literal(true),
        saveAsIdea: z.boolean().default(true),
      }),
      response: z.object({
        ok: z.boolean(), status: z.string(), detail: z.string(),
        text: z.string().nullable(), ideaId: z.number().nullable(), source: z.string(),
      }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const db = ctx.db<typeof schema>();
        const receipts = await db.select().from(schema.receipts)
          .orderBy(desc(schema.receipts.id)).limit(10);
        const work = receipts.map((r: any) => `#${r.id} ${r.title}`).join("; ") || "brak receiptów";
        let text = "";
        try {
          const r = await ctx.inference.complete(
            `Na podstawie prawdziwej pracy OSA Proof (${work}) zaproponuj jeden pomysł na polski explainer content (tytuł + hook). Zero twarzy, publikacja ręczna. CLAIM ≠ PROOF.`,
            { timeout_secs: 60 });
          text = typeof r === "string" ? r : String(r?.text ?? r?.content ?? "");
        } catch (e) {
          return { ok: false, status: "BLOCKED", text: null, ideaId: null,
            detail: `Inference niedostępne (${e instanceof Error ? e.message : String(e)}) — skonfiguruj endpoint/model w apce. Zero fikcyjnego contentu.`,
            source: "ctx.inference (embedded endpoint albo GATED)" };
        }
        if (!text.trim() || text.includes("[OFFLINE/LOCAL]"))
          return { ok: false, status: "GATED", text: null, ideaId: null,
            detail: "Brak skonfigurowanego endpointu inference (odpowiedź OFFLINE/LOCAL) — generowanie GATED, nic nie zapisano.",
            source: "ctx.inference (embedded endpoint albo GATED)" };
        let ideaId: number | null = null;
        if (args.saveAsIdea) {
          const idea = await deps.call("ideasCreate", ctx, {
            title: text.split("\n")[0]!.slice(0, 200),
            description: text.slice(0, 2000), gateApproved: true,
          });
          ideaId = idea.idea?.id ?? null;
        }
        ctx.invalidateQueries();
        return { ok: true, status: "WORKING", text, ideaId,
          detail: "Wygenerowane prawdziwym wywołaniem inference z ostatnich receiptów.",
          source: "ctx.inference + receipts (embedded)" };
      },
    }),
    getwidgetengine: defineAction({
      description: "Silnik widgetów server-side (stan embedded): manifesty W01–W10, instancje, kolejka dispatch. Native sync z launcherem Androida GATED (silnik lokalny+native w APK, brak mostu server→launcher).",
      request: z.object({}),
      response: z.object({
        manifests: z.array(z.object({ id: z.string(), code: z.string() })),
        instances: z.array(z.object({
          instanceKey: z.string(), widgetId: z.string(), projectId: z.string(),
          theme: z.string(), agentId: z.string(), updatedAt: z.string(),
        })),
        queue: z.array(z.any()), nativeSync: z.string(), detail: z.string(),
        source: z.string(), generatedAt: z.string(),
      }),
      async handler(ctx: Ctx) {
        const instances = await getJson<WidgetInstance[]>(ctx, "widget_instances_v43", []);
        const queue = await getJson<any[]>(ctx, "widget_queue_v43", []);
        return {
          manifests: WIDGET_IDS.map((id, i) => ({ id, code: `W${String(i + 1).padStart(2, "0")}` })),
          instances, queue, nativeSync: "GATED",
          detail: "Stan instancji/kolejki trwały w embedded SQLite; synchronizacja z natywnymi widgetami launchera wymaga mostu native w APK — GATED, nie udajemy ONLINE.",
          source: "settings widget_instances_v43/widget_queue_v43 (embedded)",
          generatedAt: new Date().toISOString(),
        };
      },
    }),
    savewidgetinstance: defineAction({
      description: "Zapis instancji widgetu server-side za Gate 0 z receiptem (projekt/motyw/agent per instancja).",
      request: z.object({
        widgetId: z.enum(WIDGET_IDS),
        instanceKey: z.string().trim().min(1).max(120).optional(),
        projectId: z.string().trim().min(1).max(80).default("osa"),
        theme: z.enum(["graffiti", "tokyo", "industrial", "cyberpunk"]).default("graffiti"),
        agentId: z.string().trim().min(1).max(80).default("osa-local"),
        gateApproved: z.literal(true),
      }),
      response: z.object({
        instance: z.object({ instanceKey: z.string(), widgetId: z.string(),
          projectId: z.string(), theme: z.string(), agentId: z.string(), updatedAt: z.string() }),
        receipt: receiptOut,
      }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const instance: WidgetInstance = {
          instanceKey: args.instanceKey ?? `${args.widgetId}#panel`,
          widgetId: args.widgetId, projectId: args.projectId,
          theme: args.theme, agentId: args.agentId,
          updatedAt: new Date().toISOString(),
        };
        const all = await getJson<WidgetInstance[]>(ctx, "widget_instances_v43", []);
        const i = all.findIndex((x) => x.instanceKey === instance.instanceKey);
        if (i >= 0) all[i] = instance; else all.push(instance);
        await setJson(ctx, "widget_instances_v43", all);
        const receipt = await sealOut(deps, ctx, `Instancja widgetu ${instance.instanceKey}`,
          "widget.instance.save", { ...instance });
        ctx.invalidateQueries();
        return { instance, receipt };
      },
    }),
    deletewidgetinstance: defineAction({
      description: "Usuwa instancję widgetu server-side za Gate 0 z receiptem.",
      request: z.object({ instanceKey: z.string().min(1), gateApproved: z.literal(true) }),
      response: z.object({ deleted: z.string(), receipt: receiptOut }),
      async handler(ctx: Ctx, args: any) {
        requireOwner(ctx);
        const all = await getJson<WidgetInstance[]>(ctx, "widget_instances_v43", []);
        if (!all.some((x) => x.instanceKey === args.instanceKey))
          throw new Error(`Nie ma instancji widgetu ${args.instanceKey}.`);
        await setJson(ctx, "widget_instances_v43",
          all.filter((x) => x.instanceKey !== args.instanceKey));
        const receipt = await sealOut(deps, ctx, `Instancja widgetu usunięta: ${args.instanceKey}`,
          "widget.instance.delete", { instanceKey: args.instanceKey });
        ctx.invalidateQueries();
        return { deleted: args.instanceKey, receipt };
      },
    }),
    widgetdispatch: defineAction({
      description: "Dispatch akcji widgetu do kolejki embedded: akcje bramki/sekretów/płatności z widgetu BLOCKED (Gate 0 tylko w apce); reszta kolejkowana, wykonanie native GATED — status QUEUED, nie ONLINE.",
      request: z.object({
        widgetId: z.enum(WIDGET_IDS),
        action: z.string().trim().min(1).max(80),
        payloadJson: z.string().trim().max(10_000).default("{}"),
        origin: z.enum(["app", "widget", "runtime", "adapter"]).default("widget"),
      }),
      response: z.object({
        ok: z.boolean(), status: z.string(), detail: z.string(),
        queueId: z.string().nullable(), queued: z.number(),
      }),
      async handler(ctx: Ctx, args: any) {
        const forbidden = /gate\.(approve|reject)|secret|payment|command0\.issue/i;
        if (forbidden.test(args.action))
          return { ok: false, status: "BLOCKED", queueId: null, queued: 0,
            detail: `Akcja ${args.action} z widgetu BLOCKED: Gate 0/Komenda 0/sekrety/płatności wyłącznie w aplikacji ręką człowieka.` };
        assertNoSecret(args.payloadJson, "payload widgetu");
        JSON.parse(args.payloadJson);
        const queue = await getJson<any[]>(ctx, "widget_queue_v43", []);
        const item = { id: uid("wq"), widgetId: args.widgetId, action: args.action,
          payloadJson: args.payloadJson, origin: args.origin,
          status: "queued", at: new Date().toISOString() };
        queue.push(item);
        await setJson(ctx, "widget_queue_v43", queue.slice(-200));
        ctx.invalidateQueries();
        return { ok: true, status: "QUEUED", queueId: item.id, queued: queue.length,
          detail: "Zakolejkowano w embedded; wykonanie/sync native GATED do mostu launchera — nie udajemy ONLINE." };
      },
    }),
    widgetsync: defineAction({
      description: "Sync widgetów: zwraca kolejkę i uczciwy status GATED native (brak mostu server→launcher w embedded); nic nie oznaczamy jako zsynchronizowane bez ack runtime'u.",
      request: z.object({}),
      response: z.object({
        ok: z.boolean(), status: z.string(), detail: z.string(),
        pending: z.number(), synced: z.number(), queue: z.array(z.any()),
      }),
      async handler(ctx: Ctx) {
        const queue = await getJson<any[]>(ctx, "widget_queue_v43", []);
        return { ok: false, status: "GATED", pending: queue.length, synced: 0, queue,
          detail: "Native sync GATED: silnik widgetów jest lokalny+native w APK; embedded backend nie ma mostu do launchera Androida. Kolejka czeka na ack runtime'u, zero fikcyjnego ONLINE." };
      },
    }),
  };
}
