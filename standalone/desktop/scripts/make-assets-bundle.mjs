// Generuje desktop/assets-bundle.json z lokalnych binarek klienta.
// Uruchamiać po zmianie grafik: node desktop/scripts/make-assets-bundle.mjs
// Ikona: desktop/build/icon.png (512×512 z assets-logo-osa.png).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const files = [];
function walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else files.push(relative(ROOT, full));
  }
}
walk(join(ROOT, "client", "src", "assets"));
files.push("desktop/build/icon.png");

const bundle = {
  note: "Binarki klienta OSA Proof (maskotka, karty Zakonu, ikona desktop) jako base64+SHA-256, bo snapshot GitHub jest UTF-8 only. Odtwarzanie: desktop/scripts/restore-assets.mjs",
  generatedFrom: "APK v50 / desktop 0.1.0",
  files: files.map((path) => {
    const bytes = readFileSync(join(ROOT, path));
    return {
      path,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      b64: bytes.toString("base64"),
    };
  }),
};
writeFileSync(join(ROOT, "desktop", "assets-bundle.json"), JSON.stringify(bundle));
const total = bundle.files.reduce((sum, f) => sum + f.bytes, 0);
console.log(`bundle: ${bundle.files.length} plików, ${total} B binarek`);
