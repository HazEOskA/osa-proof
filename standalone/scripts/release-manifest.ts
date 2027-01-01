// P0-04 (v51): manifest artefaktów RC. Użycie:
//   bun scripts/release-manifest.ts --source-commit <sha> --out docs/release-01-manifest.json <plik...>
// Każdy artefakt: SHA-256, rozmiar, OS/arch z nazwy, podpis (wykrywany
// dla APK przez apksigner jeśli dostępny, inaczej jawnie UNKNOWN/brak).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const args = process.argv.slice(2);
let sourceCommit = "UNKNOWN";
let out = "docs/release-01-manifest.json";
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--source-commit") sourceCommit = args[++i];
  else if (args[i] === "--out") out = args[++i];
  else files.push(args[i]);
}
if (!files.length) {
  console.error("Podaj co najmniej jeden plik artefaktu.");
  process.exit(2);
}

function osArch(name: string): { os: string; arch: string } {
  const n = name.toLowerCase();
  const os = n.endsWith(".apk") ? "android" : n.includes("win") || n.endsWith(".exe") ? "windows"
    : n.includes("mac") || n.endsWith(".dmg") ? "macos" : n.includes("linux") || n.endsWith(".appimage") || n.endsWith(".deb") ? "linux" : "UNKNOWN";
  const arch = n.includes("arm64") ? "arm64" : n.includes("x64") || n.includes("x86_64") || n.includes("amd64") ? "x64" : n.endsWith(".apk") ? "universal" : "UNKNOWN";
  return { os, arch };
}

function apkSigning(path: string): string {
  for (const tool of ["apksigner", `${process.env.ANDROID_HOME ?? ""}/build-tools/35.0.0/apksigner`]) {
    try {
      const text = execFileSync(tool, ["verify", "--print-certs", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const dn = /Signer #1 certificate DN: (.+)/.exec(text)?.[1] ?? "podpisany (DN nieznany)";
      const digest = /Signer #1 certificate SHA-256 digest: ([0-9a-f]+)/.exec(text)?.[1] ?? "UNKNOWN";
      return `podpisany: ${dn}; cert SHA-256 ${digest}`;
    } catch (e) {
      const msg = String((e as { stderr?: Buffer }).stderr ?? e);
      if (/DOES NOT VERIFY/i.test(msg)) return "BRAK podpisu (unsigned)";
    }
  }
  return "UNKNOWN (apksigner niedostępny)";
}

const artifacts = files.map((path) => {
  const buf = readFileSync(path);
  const name = basename(path);
  return {
    file: name,
    bytes: statSync(path).size,
    sha256: createHash("sha256").update(buf).digest("hex"),
    ...osArch(name),
    signing: name.endsWith(".apk")
      ? apkSigning(path)
      : "brak podpisu kodu (Linux AppImage/deb bez podpisu; Win/macOS GATED do CI + decyzji właściciela)",
  };
});

const manifest = {
  format: "osa-proof-release-manifest",
  version: 1,
  release: "Release 01 RC (APK v51 / 1.49, Desktop 0.1.1)",
  generatedAt: new Date().toISOString(),
  sourceCommit,
  applicationId: "dev.osatechgpt.osaproof",
  buildLog: "tester-env + buildi lokalne; szczegóły w raporcie RC i README-v51",
  artifacts,
};
writeFileSync(out, JSON.stringify(manifest, null, 2) + "\n");
console.log(`Manifest: ${artifacts.length} artefaktów -> ${out}`);
for (const a of artifacts) console.log(`- ${a.file} ${a.bytes} B sha256=${a.sha256} ${a.os}/${a.arch} ${a.signing}`);
