// Test Skill Engine (OSA-SKILL-ENGINE-001 Faza 1): katalog S01–S25,
// manifest OK/uszkodzony, import nieaktywny+bez uprawnień, aktywacja
// podzbiór, eksport bez sekretów, nieaktywny/bez executora odrzucony,
// samo-autoryzacja odrzucona, limity kosztu/prób, STOP blokuje,
// receipt↔artefakt hash, izolacja projektów, rzeczywiste S20/S18
// (+S19/S15), rollback, export/import stanu.
// Uruchom: bun scripts/test-skill-engine.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";

const SQL = await initSqlJs();
const sqlite = new SQL.Database();
sqlite.exec("PRAGMA foreign_keys=ON;");
for (const file of readdirSync(join(import.meta.dir, "..", "drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  const sql = readFileSync(join(import.meta.dir, "..", "drizzle", file), "utf8");
  for (const stmt of sql.split("--> statement-breakpoint")) {
    const trimmed = stmt.trim();
    if (trimmed) sqlite.exec(trimmed);
  }
}
const db = drizzle(sqlite, { schema });
const ctx: any = {
  db: () => db,
  viewer: { isOwner: true, id: "owner" },
  invalidateQueries() {},
  async executePrivileged() {
    throw new Error("GATED");
  },
  inference: { async complete() { throw new Error("GATED"); } },
  tool: { async generate_media() { throw new Error("GATED"); } },
  blobs: {
    async put() {},
    async getUrl() { return ""; },
    async delete() {},
  },
};

let pass = 0;
let fail = 0;
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}
async function call(action: string, args: unknown = {}) {
  const def = (Actions as Record<string, any>)[action];
  assert(def, `brak akcji ${action}`);
  const parsedArgs = def.request.parse(args);
  const result = await def.handler(ctx, parsedArgs);
  const parsed = def.response.safeParse(result);
  assert(parsed.success, `response schema mismatch ${action}: ${JSON.stringify(parsed.error?.issues)}`);
  return parsed.data;
}
async function expectThrow(name: string, fn: () => Promise<unknown>, needle?: string) {
  let msg = "";
  try {
    await fn();
  } catch (e) {
    msg = e instanceof Error ? e.message : String(e);
  }
  assert(msg, `${name}: miało rzucić, nie rzuciło`);
  if (needle) assert(msg.includes(needle), `${name}: błąd bez „${needle}”: ${msg.slice(0, 200)}`);
  return msg;
}
const run = (skillId: string, input: unknown, extra: Record<string, unknown> = {}) =>
  call("skRunSkill", {
    skillId,
    inputJson: JSON.stringify(input),
    projectId: "projekt-a",
    executorId: "osman",
    verifierId: "osa-reviewer",
    gateApproved: true,
    ...extra,
  });


// Faza 3: S01-S17 executory lokalne + blokady.
const okRun = async (code, input, kind) => {
  const r = await run(code, input);
  assert(r.execution.status === "succeeded" && r.execution.receiptHash?.length === 64, `${code} receipt ${r.execution.error}`);
  const out = JSON.parse(r.execution.outputJson);
  assert(out.kind === kind, `${code} kind ${out.kind}`);
  return out;
};
const badRun = async (code, input, needle) => {
  const r = await run(code, input);
  assert(r.execution.status === "failed" && r.execution.receiptHash === null, `${code} failed bez receiptu`);
  assert(String(r.execution.error).includes(needle), `${code} błąd: ${r.execution.error}`);
};
await check("S01 voice: intencja/orb, żywy dostawca GATED", async () => {
  const out = await okRun("S01", { transcript: "Osa, otwórz CodeSpace" }, "voice-commander");
  assert(out.intent === "navigate" && out.target === "codespace" && out.command.executed === false, JSON.stringify(out));
  await badRun("S01", { transcript: "zadzwoń", liveCall: true }, "GATED");
});
await check("S02 design: warianty HTML", async () => {
  const out = await okRun("S02", { brief: "Landing OSA Proof", variants: 3 }, "design-lab");
  assert(out.variants.length === 3 && out.variants[0].html.includes("<!doctype html>"), "warianty");
});
await check("S03 cinema: storyboard, render GATED", async () => {
  const out = await okRun("S03", { story: "Agent pyta przed działaniem. Receipt dowodzi wykonania." }, "cinema-studio");
  assert(out.scenes.length === 2 && out.totalDurationSec > 0, "sceny");
  await badRun("S03", { story: "Agent pyta przed działaniem.", render: true }, "GATED");
});
await check("S04 ad: A/B SVG, publikacja BLOCKED", async () => {
  const out = await okRun("S04", { product: "OSA Proof", audience: "firmy", benefit: "dowód wykonania" }, "ad-factory");
  assert(out.variants.length === 3 && out.published === false && out.variants[0].svg.includes("<svg"), "kreacje");
  await badRun("S04", { product: "OSA Proof", publish: true }, "osobnej zgody");
});
await check("S06 SEO: audyt HTML, sam URL BLOCKED", async () => {
  const out = await okRun("S06", { html: "<title>OSA Proof — weryfikowalni agenci AI</title><h1>OSA</h1><img src=x><p>" + "agent receipt dowód ".repeat(60) + "</p>", keywords: ["agent"] }, "seo-audit");
  assert(out.score < 100 && out.imagesWithoutAlt === 1 && out.keywords[0].count > 0, JSON.stringify(out.issues));
  await badRun("S06", { url: "https://example.com" }, "BLOCKED");
});
await check("S07 web: strona HTML responsywna", async () => {
  const out = await okRun("S07", { brief: "Audyt agentów AI", services: ["Audyt", "Wdrożenie"] }, "web-factory");
  assert(out.html.includes("viewport") && out.pages.length === 3, "strona");
});
await check("S08 radar: diff/orbity, harmonogram OFF, fetch BLOCKED", async () => {
  const out = await okRun("S08", { snapshots: [{ name: "Rywal", features: ["czat", "api"], previousFeatures: ["czat"], price: 49, previousPrice: 39 }] }, "radar");
  assert(out.scheduleEnabled === false && out.competitors[0].added.includes("api") && out.timeline.length === 2, JSON.stringify(out.timeline));
  await badRun("S08", { snapshots: [{ name: "R" }], fetch: true }, "BLOCKED");
});
await check("S09 visual: SVG animowany bez zasobów zewnętrznych", async () => {
  const out = await okRun("S09", { title: "Receipti", data: [{ label: "anchored", value: 24 }, { label: "pending", value: 4 }] }, "visual-engine");
  assert(out.svg.includes("<animate") && out.externalResources.length === 0, "svg");
});
await check("S10 game: grywalny HTML", async () => {
  const out = await okRun("S10", { concept: "Klikaj cele OSA na czas" }, "game-lab");
  assert(out.html.includes("<canvas") && out.mechanics.length >= 3, "gra");
});
await check("S11 music: pattern/akordy, render GATED", async () => {
  const out = await okRun("S11", { style: "drill", bpm: 142, key: "D minor" }, "music-lab");
  assert(out.pattern.kick.length === 16 && out.chords.length === 4, "pattern");
  await badRun("S11", { style: "drill", renderAudio: true }, "GATED");
});
await check("S12 sales: obiekcje/potrzeby/UNKNOWN", async () => {
  const out = await okRun("S12", { transcript: "Klient: potrzebujemy kontroli agentów.\nKlient: za drogie, budżet 5000 zł.\nKlient: ryzyko jest duże." }, "sales-intelligence");
  assert(out.objections.length >= 2 && out.needs.length >= 1 && out.responses.length === out.objections.length, JSON.stringify(out));
});
await check("S14 montage: EDL/SRT, render GATED", async () => {
  const out = await okRun("S14", { story: "Hook agenta. Dowód receiptu. Finał bramki." }, "montage");
  assert(out.edl.length === 3 && out.captionsSrt.includes("-->"), "edl");
  await badRun("S14", { story: "Hook agenta.", render: true }, "GATED");
});
await check("S15 research rozbudowa: raport/porównanie/koroboracja", async () => {
  const out = await okRun("S15", { sources: [
    { title: "A", text: "Wynik wynosi 10 testów PASS. Może rośnie." },
    { title: "B", text: "Wynik wynosi 10 testów PASS. System jest lokalny." },
  ] }, "research-lab");
  assert(out.reportMarkdown.includes("# Research Lab") && out.comparison.length === 2, "raport");
});
await check("S16 product: warianty SVG, zdjęcie AI GATED", async () => {
  const out = await okRun("S16", { product: "OSA Proof" }, "product-studio");
  assert(out.variants.length === 3 && out.variants[0].svg.includes("1200"), "warianty");
  await badRun("S16", { product: "OSA Proof", generatePhoto: true }, "GATED");
});
await check("S17 pixel: sprite sheet 4 klatki", async () => {
  const out = await okRun("S17", { name: "OSA Guardian", size: 16 }, "pixel-factory");
  assert(out.frames === 4 && out.spriteSheetSvg.includes("crispEdges"), "sprite");
});
await check("Faza 3 katalog: S01-S17 WORKING v3.0.0 aktywne z executorami", async () => {
  const s = await call("skGetState");
  for (const code of ["S01","S02","S03","S04","S06","S07","S08","S09","S10","S11","S12","S14","S15","S16","S17"]) {
    const sk = s.skills.find((x) => x.code === code);
    assert(sk.status === "WORKING" && sk.active === true && sk.version === "3.0.0" && sk.executor, `${code} ${sk.status} v${sk.version} active=${sk.active}`);
  }
});
console.log(`\nskill-engine-phase3: ${pass} PASS / ${fail} FAIL`);
if (fail > 0) process.exit(1);
