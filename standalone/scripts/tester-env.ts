// OSA TESTER-ENV (v41) — środowisko testerskie agenta.
// Rozkaz: agent automatycznie przeklikuje każdą zmianę, Osman
// pilnuje, Osa tylko decyzje. Jedna komenda:
//   bun scripts/tester-env.ts            # build klienta + wszystko
//   bun scripts/tester-env.ts --no-build # bez Vite (bundle z dysku)
//   bun scripts/tester-env.ts --only coding   # suite'y z podciągiem
// Robi: (1) Vite build klienta (probe bundla), (2) wszystkie
// scripts/test-*.ts, (3) smoke akcji embedded read-only (sondy
// hubu + backend kodowania/bramka sieciowa), (4) probe stringów/
// statusów w bundlu, (5) liczniki hubu z rejestru + dowód per
// funkcja (suite'y z pola source wiersza).
// Raport JSON+MD: ~/workspace/proactivity/osa-tester-env/
// (tester-env-<czas>.json/.md + latest.json/latest.md).
// Exit 1 gdy cokolwiek FAIL. CLAIM ≠ PROOF: PASS tylko z exit 0.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import { Actions } from "../server/src/actions";
import * as schema from "../server/src/schema";
import { HUB_ROWS, hubCounts, hubRedLight } from "../client/src/testhub/registry";

const ROOT = join(import.meta.dir, "..");
const OUT_DIR = process.env.OSA_TESTER_ENV_DIR
  ?? join(ROOT, "..", "osa-tester-env");
const args = process.argv.slice(2);
const noBuild = args.includes("--no-build");
const onlyIdx = args.indexOf("--only");
const only = onlyIdx >= 0 ? (args[onlyIdx + 1] ?? "") : "";

const now = new Date();
const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
const checkedAt = now.toLocaleString("pl-PL", {
  timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit",
  year: "numeric", hour: "2-digit", minute: "2-digit",
}) + " CET";

function redact(text: string): string {
  return text
    .replace(/\bdckr_pat_[A-Za-z0-9_\-]+/g, "[REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._\-+/=]{8,}/gi, "Bearer [REDACTED]")
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}/g, "[REDACTED]")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{8,}/g, "[REDACTED]");
}

type SuiteResult = {
  suite: string; status: "PASS" | "FAIL"; exitCode: number | null;
  pass: number; fail: number; durationMs: number; evidence: string;
};

// --- 1. build klienta (probe bundla wymaga świeżego dist-client) ---
let buildResult: SuiteResult | null = null;
if (!noBuild && !only) {
  const t0 = Date.now();
  const r = spawnSync("bun", ["run", "build:client"], {
    cwd: ROOT, encoding: "utf8", timeout: 300_000,
  });
  const out = redact(`${r.stdout ?? ""}\n${r.stderr ?? ""}`);
  buildResult = {
    suite: "vite-build-client",
    status: r.status === 0 ? "PASS" : "FAIL",
    exitCode: r.status, pass: r.status === 0 ? 1 : 0,
    fail: r.status === 0 ? 0 : 1, durationMs: Date.now() - t0,
    evidence: out.trim().split("\n").slice(-5).join("\n"),
  };
  console.log(`${buildResult.status} vite-build-client (${buildResult.durationMs} ms)`);
}

// --- 2. wszystkie suite'y ---
const suiteFiles = readdirSync(join(ROOT, "scripts"))
  .filter((f) => /^test-.*\.ts$/.test(f))
  .filter((f) => !only || f.includes(only))
  .sort();
const suites: SuiteResult[] = [];
for (const file of suiteFiles) {
  const t0 = Date.now();
  const r = spawnSync("bun", [join("scripts", file)], {
    cwd: ROOT, encoding: "utf8", timeout: 240_000,
    env: { ...process.env },
  });
  const out = redact(`${r.stdout ?? ""}\n${r.stderr ?? ""}`);
  const passLines = (out.match(/^PASS /gm) ?? []).length;
  const failLines = (out.match(/^FAIL /gm) ?? []).length;
  const summary = out.match(/(\d+) PASS \/ (\d+) FAIL/g)?.at(-1);
  const [sumPass, sumFail] = summary
    ? summary.match(/(\d+) PASS \/ (\d+) FAIL/)!.slice(1).map(Number)
    : [passLines, failLines];
  const status = r.status === 0 && failLines === 0 ? "PASS" : "FAIL";
  const evidence = out.trim().split("\n")
    .filter((l) => /^(FAIL|actions=|hub rows=)/.test(l) || /PASS \/ \d+ FAIL/.test(l))
    .slice(-6).join("\n") || out.trim().split("\n").slice(-3).join("\n");
  suites.push({
    suite: file.replace(/\.ts$/, ""), status, exitCode: r.status,
    pass: Math.max(passLines, sumPass), fail: Math.max(failLines, sumFail),
    durationMs: Date.now() - t0, evidence,
  });
  console.log(`${status} ${file} pass=${suites.at(-1)!.pass} fail=${suites.at(-1)!.fail} (${suites.at(-1)!.durationMs} ms)`);
}

// --- 3. smoke akcji embedded read-only ---
type ProbeResult = { probe: string; status: "PASS" | "FAIL"; evidence: string };
const probes: ProbeResult[] = [];
{
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  sqlite.exec("PRAGMA foreign_keys=ON;");
  for (const file of readdirSync(join(ROOT, "drizzle"))
    .filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(ROOT, "drizzle", file), "utf8");
    for (const stmt of sql.split("--> statement-breakpoint")) {
      if (stmt.trim()) sqlite.exec(stmt.trim());
    }
  }
  const db = drizzle(sqlite, { schema });
  const blobStore = new Map<string, { bytes: Uint8Array; type: string }>();
  const ctx: any = {
    db: () => db,
    viewer: { isOwner: true, id: "owner" },
    invalidateQueries() {},
    async executePrivileged(contract: any) {
      const name = contract.__osaPrivilegedName;
      const gated = "GATED: panel Termux SSH wymaga backendu z proxy Tailscale (tryb zdalny S22); w APK wbudowanym niedostępny.";
      if (name === "termuxProbe") return contract.response.parse({ ok: false, banner: null, error: gated, durationMs: 0 });
      if (name === "termuxCommand") return contract.response.parse({ ok: false, exitCode: null, stdout: "", stderr: "", error: gated, durationMs: 0 });
      throw new Error(`GATED: privileged ${name ?? "?"}`);
    },
    inference: { async complete() { throw new Error("GATED: inference offline"); } },
    tool: { async generate_media() { throw new Error("GATED: media offline"); } },
    blobs: {
      async put(key: string, bytes: Uint8Array, opts?: any) {
        blobStore.set(key, { bytes, type: opts?.contentType ?? "application/octet-stream" });
      },
      async getUrl(key: string) {
        const row = blobStore.get(key);
        if (!row) throw new Error(`Brak bloba ${key}.`);
        return `data:${row.type};base64,${Buffer.from(row.bytes).toString("base64")}`;
      },
      async delete(key: string) { blobStore.delete(key); },
    },
  };
  const probeActions = [...new Set([
    ...HUB_ROWS.map((r) => r.probeAction).filter(Boolean) as string[],
    "codingBackendState", "agentNetState",
  ])];
  for (const name of probeActions) {
    const def = (Actions as Record<string, any>)[name];
    if (!def) {
      probes.push({ probe: name, status: "FAIL", evidence: "brak akcji" });
      continue;
    }
    try {
      const result = await def.handler(ctx, def.request.parse({}));
      const parsed = def.response.safeParse(result);
      if (!parsed.success) throw new Error("response schema mismatch");
      probes.push({
        probe: name, status: "PASS",
        evidence: redact(JSON.stringify(parsed.data)).slice(0, 220),
      });
    } catch (e) {
      probes.push({
        probe: name, status: "FAIL",
        evidence: redact(e instanceof Error ? e.message : String(e)).slice(0, 220),
      });
    }
  }
  console.log(`smoke embedded: ${probes.filter((p) => p.status === "PASS").length}/${probes.length} PASS`);
}

// --- 4. probe bundla (stringi/statusy) ---
const BUNDLE_MUST = [
  "Backend Mini IDE: Docker Sandbox (domyślny)",
  "Gate 0: zatwierdzam wykonanie",
  "BLOCKED — STOP nowe funkcje",
  "osa.mobile_docs.v1",
  "APK v50 / 1.48",
  "Ponów test połączenia",
  "Kredyt: UNKNOWN",
  "286 akcji",
  "OSA IDE + SDK",
  "osa-proof-sdk",
  "OSA Workspace — Loops",
  "Utwórz skill z mojego ostatniego zadania",
];
const bundleProbes: ProbeResult[] = [];
{
  const distDir = join(ROOT, "dist-client");
  let bundle = "";
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/\.(js|html|css)$/.test(entry.name)) bundle += readFileSync(p, "utf8");
    }
  };
  walk(distDir);
  const BUNDLE_MUST_NOT = ["50"+" USD", "taile"+"05309"];
  for (const needle of BUNDLE_MUST_NOT) {
    const found = bundle.includes(needle);
    bundleProbes.push({
      probe: `bundle-absent:${needle}`,
      status: !found && bundle ? "PASS" : "FAIL",
      evidence: found
        ? `string OBECNY w dist-client — ma go nie być (v49)`
        : bundle ? "string nieobecny w dist-client" : "brak dist-client — odpal bez --no-build",
    });
  }
  for (const needle of BUNDLE_MUST) {
    const found = bundle.includes(needle);
    bundleProbes.push({
      probe: `bundle:${needle}`,
      status: found ? "PASS" : "FAIL",
      evidence: found
        ? `string obecny w dist-client (${bundle.length} B)`
        : bundle ? "string NIEOBECNY w dist-client" : "brak dist-client — odpal bez --no-build",
    });
  }
  console.log(`probe bundla: ${bundleProbes.filter((p) => p.status === "PASS").length}/${bundleProbes.length} PASS`);
}

// --- 5. liczniki hubu + dowód per funkcja ---
const counts = hubCounts();
const suiteByName = new Map(suites.map((s) => [s.suite, s]));
const hubEvidence = HUB_ROWS.map((row) => {
  const mentioned = [...row.source.matchAll(/test-[a-z0-9-]+/g)].map((m) => m[0]);
  const unique = [...new Set(mentioned)];
  const results = unique.map((name) => suiteByName.get(name)).filter(Boolean) as SuiteResult[];
  const evidenceStatus = results.length === 0
    ? "BRAK-SUITE (status z rejestru/gap)"
    : results.every((r) => r.status === "PASS") ? "PASS" : "FAIL";
  return {
    id: row.id, version: row.version, module: row.module,
    status: row.status, gap: row.gap ?? "",
    suites: unique, evidenceStatus,
  };
});

// v50: baseline liczników hubu — regresja statusu ma wywalić werdykt.
const hubBaselineOk =
  HUB_ROWS.length === 76 && counts.WORKING === 56 && counts.GATED === 9 &&
  counts.BLOCKED === 2 && counts.UNKNOWN === 9;
const allFail = [
  ...(hubBaselineOk ? [] : ["hub-baseline-76-56/9/2/9"]),
  ...(buildResult && buildResult.status === "FAIL" ? [buildResult.suite] : []),
  ...suites.filter((s) => s.status === "FAIL").map((s) => s.suite),
  ...probes.filter((p) => p.status === "FAIL").map((p) => `smoke:${p.probe}`),
  ...bundleProbes.filter((p) => p.status === "FAIL").map((p) => p.probe),
];

const report = {
  format: "osa.tester_env.v1",
  checkedAt, generatedAt: now.toISOString(),
  actions: Object.keys(Actions).length,
  build: buildResult,
  suites,
  suitesPass: suites.filter((s) => s.status === "PASS").length,
  suitesTotal: suites.length,
  smoke: probes,
  bundle: bundleProbes,
  hub: {
    rows: HUB_ROWS.length, counts, redLight: hubRedLight(),
    evidence: hubEvidence,
  },
  verdict: allFail.length === 0 ? "PASS" : "FAIL",
  failures: allFail,
};

mkdirSync(OUT_DIR, { recursive: true });
const jsonPath = join(OUT_DIR, `tester-env-${stamp}.json`);
const mdPath = join(OUT_DIR, `tester-env-${stamp}.md`);
writeFileSync(jsonPath, JSON.stringify(report, null, 2));
writeFileSync(join(OUT_DIR, "latest.json"), JSON.stringify(report, null, 2));

const md = [
  `# OSA Tester-Env — raport ${checkedAt}`,
  "",
  `Werdykt: **${report.verdict}** · akcje embedded: ${report.actions} · ` +
    `suite'y ${report.suitesPass}/${report.suitesTotal} PASS · ` +
    `smoke ${probes.filter((p) => p.status === "PASS").length}/${probes.length} · ` +
    `bundle ${bundleProbes.filter((p) => p.status === "PASS").length}/${bundleProbes.length}`,
  "",
  `Hub: ${HUB_ROWS.length} funkcji — WORKING ${counts.WORKING} / GATED ${counts.GATED} / ` +
    `BLOCKED ${counts.BLOCKED} / UNKNOWN ${counts.UNKNOWN} · ` +
    (hubRedLight() ? "🔴 CZERWONE ŚWIATŁO AKTYWNE" : "🟢 zielone"),
  allFail.length ? `\nFAIL: ${allFail.join(", ")}` : "",
  "",
  "## Suite'y",
  "",
  "| Suite | Status | PASS | FAIL | Czas ms | Dowód |",
  "|---|---|---|---|---|---|",
  ...(buildResult ? [`| vite-build-client | ${buildResult.status} | ${buildResult.pass} | ${buildResult.fail} | ${buildResult.durationMs} | ${buildResult.evidence.replace(/\n/g, " ").slice(0, 120)} |`] : []),
  ...suites.map((s) =>
    `| ${s.suite} | ${s.status} | ${s.pass} | ${s.fail} | ${s.durationMs} | ${s.evidence.replace(/\|/g, "/").replace(/\n/g, " ").slice(0, 160)} |`),
  "",
  "## Smoke akcji embedded (read-only)",
  "",
  ...probes.map((p) => `- ${p.status} ${p.probe} — ${p.evidence}`),
  "",
  "## Probe bundla",
  "",
  ...bundleProbes.map((p) => `- ${p.status} ${p.probe} — ${p.evidence}`),
  "",
  "## Hub — dowód per funkcja",
  "",
  "| ID | Wersja | Status | Dowód suite | Moduł / gap |",
  "|---|---|---|---|---|",
  ...hubEvidence.map((h) =>
    `| ${h.id} | ${h.version} | ${h.status} | ${h.evidenceStatus}${h.suites.length ? ` (${h.suites.join(", ")})` : ""} | ${(h.module + (h.gap ? ` — GAP: ${h.gap}` : "")).replace(/\|/g, "/")} |`),
  "",
  "Uruchomienie: `bun scripts/tester-env.ts` (agent przy każdej zmianie; Osa tylko decyzje).",
  "",
].join("\n");
writeFileSync(mdPath, md);
writeFileSync(join(OUT_DIR, "latest.md"), md);

console.log(`\ntester-env: ${report.verdict} · hub WORKING ${counts.WORKING}/GATED ${counts.GATED}/BLOCKED ${counts.BLOCKED}/UNKNOWN ${counts.UNKNOWN} · czerwone=${hubRedLight()}`);
console.log(`raport JSON: ${jsonPath}`);
console.log(`raport MD:   ${mdPath}`);
process.exit(allFail.length ? 1 : 0);
