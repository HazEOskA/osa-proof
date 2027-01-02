// P0-04 (v51): SBOM + licencje zależności + inwentarz binarnych assetów.
// Zero nowych narzędzi: czyta package.json, bun.lock i node_modules.
// Wynik: docs/sbom.json + docs/THIRD-PARTY-LICENSES.md.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

type Dep = { name: string; version: string; license: string; scope: "prod" | "dev" };
const deps: Dep[] = [];
function collect(map: Record<string, string> | undefined, scope: "prod" | "dev") {
  for (const name of Object.keys(map ?? {}).sort()) {
    const p = join(ROOT, "node_modules", name, "package.json");
    let version = map![name];
    let license = "UNKNOWN (brak node_modules/package.json)";
    if (existsSync(p)) {
      try {
        const meta = JSON.parse(readFileSync(p, "utf8"));
        version = meta.version ?? version;
        license =
          typeof meta.license === "string"
            ? meta.license
            : Array.isArray(meta.licenses)
              ? meta.licenses.map((l: { type?: string }) => l.type ?? "?").join(" OR ")
              : "UNKNOWN (brak pola license)";
      } catch { /* UNKNOWN zostaje */ }
    }
    deps.push({ name, version, license, scope });
  }
}
collect(pkg.dependencies, "prod");
collect(pkg.devDependencies, "dev");

const BINARY_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".wasm", ".ttf", ".otf", ".woff", ".woff2", ".mp3", ".mp4", ".zip", ".apk", ".jks", ".keystore"]);
function inventory(dir: string, out: { path: string; bytes: number; sha256: string }[] = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "build" || entry.name === ".gradle") continue;
      inventory(full, out);
    } else {
      const ext = entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase();
      if (!BINARY_EXT.has(ext)) continue;
      const buf = readFileSync(full);
      out.push({
        path: relative(ROOT, full),
        bytes: buf.length,
        sha256: createHash("sha256").update(buf).digest("hex"),
      });
    }
  }
  return out;
}
const assets = [
  ...inventory(join(ROOT, "client/src/assets")),
  ...inventory(join(ROOT, "desktop")),
  ...inventory(join(ROOT, "android/app/src/main/res")),
].sort((a, b) => a.path.localeCompare(b.path));

const lockPath = join(ROOT, "bun.lock");
const sbom = {
  format: "osa-proof-sbom",
  version: 1,
  generatedAt: new Date().toISOString(),
  product: { name: pkg.name, version: pkg.version, applicationId: "dev.osatechgpt.osaproof", androidVersionCode: 51, androidVersionName: "1.49" },
  lockfile: existsSync(lockPath)
    ? { path: "bun.lock", bytes: statSync(lockPath).size, sha256: createHash("sha256").update(readFileSync(lockPath)).digest("hex") }
    : null,
  dependencies: deps,
  binaryAssets: assets,
  notes: [
    "Licencje czytane z node_modules/*/package.json w chwili generowania; UNKNOWN = brak danych, nie zgadywanie.",
    "Klucz podpisujący Android nie jest częścią SBOM ani repo (P0-01).",
  ],
};
writeFileSync(join(ROOT, "docs/sbom.json"), JSON.stringify(sbom, null, 2) + "\n");

const lines = [
  "# Licencje zależności (P0-04, generowane: scripts/gen-sbom.ts)",
  "",
  `Produkt: ${pkg.name} ${pkg.version} · wygenerowano ${sbom.generatedAt}`,
  "",
  "| Pakiet | Wersja | Licencja | Zakres |",
  "|---|---|---|---|",
  ...deps.map((d) => `| ${d.name} | ${d.version} | ${d.license} | ${d.scope} |`),
  "",
  `Binarne assety w repo: ${assets.length} (pełny inwentarz z SHA-256 w docs/sbom.json).`,
  "",
];
writeFileSync(join(ROOT, "docs/THIRD-PARTY-LICENSES.md"), lines.join("\n"));
console.log(`SBOM: ${deps.length} zależności, ${assets.length} binarnych assetów, lockfile ${sbom.lockfile ? "jest" : "BRAK"}`);
