// Odtwarza binarne assety klienta (webp/jpg maskotki i kart Zakonu)
// oraz ikonę desktop z desktop/assets-bundle.json (base64 + SHA-256).
// Powód: snapshot do GitHuba jest UTF-8 only, więc binarki nie mogą
// jechać wprost w PR — bundle jest tekstowy i weryfikowalny hashem.
// Użycie: node desktop/scripts/restore-assets.mjs [--check] [--bundle <plik>]
//   --check: tylko weryfikacja, exit 1 gdy czegoś brak / hash zły.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const checkOnly = process.argv.includes("--check");
// --bundle <ścieżka względem standalone/> wybiera inny bundle (np. ikony Androida).
const flag = process.argv.indexOf("--bundle");
const bundlePath = flag === -1 ? "desktop/assets-bundle.json" : process.argv[flag + 1];
if (!bundlePath) {
  console.error("FAIL --bundle wymaga ścieżki");
  process.exit(1);
}
const bundle = JSON.parse(readFileSync(join(ROOT, bundlePath), "utf8"));

let restored = 0;
let ok = 0;
const bad = [];
for (const file of bundle.files) {
  const target = join(ROOT, file.path);
  const bytes = Buffer.from(file.b64, "base64");
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (hash !== file.sha256) {
    bad.push(`${file.path}: hash bundle nie zgadza się z manifestem`);
    continue;
  }
  if (existsSync(target)) {
    const current = createHash("sha256").update(readFileSync(target)).digest("hex");
    if (current === file.sha256) { ok++; continue; }
  }
  if (checkOnly) {
    bad.push(`${file.path}: brak albo inny hash na dysku`);
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
  restored++;
}
console.log(`assets: ok=${ok} restored=${restored} bad=${bad.length} total=${bundle.files.length}`);
for (const line of bad) console.error(`FAIL ${line}`);
if (bad.length) process.exit(1);
