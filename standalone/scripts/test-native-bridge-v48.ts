// Test naprawy anchora v48: "o.nativePromise is not a function".
// Przyczyna: scripts/finish-apk.py pakował tylko assety apki, bez
// assets/native-bridge.js z @capacitor/android (Gradle scala assety
// bibliotek, ręczny packager nie). Bez tego pliku BridgeActivity nie
// definiuje Capacitor.nativePromise/toNative i KAŻDE wywołanie
// pluginu pada: CapacitorHttp (wallet/anchor Solana), Preferences,
// App, widgety. Dowód: APK v43 i v47 nie mają assets/native-bridge.js.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS ${name}`);
  } else {
    fail++;
    console.log(`FAIL ${name} ${detail}`);
  }
}

const finishApk = readFileSync(join(ROOT, "scripts/finish-apk.py"), "utf8");
check(
  "finish-apk pakuje assety bibliotek Capacitora",
  finishApk.includes("@capacitor/android/capacitor/src/main/assets"),
);
check(
  "finish-apk fail-closed bez native-bridge.js",
  finishApk.includes('"assets/native-bridge.js" not in apk.namelist()'),
);

const bridgePath = join(
  ROOT,
  "node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js",
);
check("native-bridge.js istnieje w @capacitor/android", existsSync(bridgePath));
if (existsSync(bridgePath)) {
  const bridge = readFileSync(bridgePath, "utf8");
  check(
    "native-bridge.js definiuje cap.nativePromise",
    bridge.includes("cap.nativePromise ="),
  );
}

const runtime = readFileSync(
  join(ROOT, "client/src/embedded/runtime.ts"),
  "utf8",
);
check(
  "runtime czeka na most i nazywa brak nativePromise wprost",
  runtime.includes("ensureNativeBridge") &&
    runtime.includes("brak nativePromise"),
);
check(
  "guard przed CapacitorHttp.post i .request",
  (runtime.match(/await ensureNativeBridge\(\)/g) ?? []).length >= 2,
);

// Jeśli APK v48 już zbudowany — most musi być w środku. Brak APK
// przed buildem to nie FAIL suite'a (tester-env buduje klienta,
// nie APK); obecny APK bez mostu to twardy FAIL.
const apkPath = join(
  ROOT,
  "android/app/build/outputs/apk/debug/app-debug.apk",
);
const apkFresh =
  existsSync(apkPath) &&
  statSync(apkPath).mtimeMs >=
    statSync(join(ROOT, "scripts/finish-apk.py")).mtimeMs;
if (existsSync(apkPath) && !apkFresh) {
  console.log(
    "SKIP istniejący APK sprzed naprawy finish-apk.py (stary build bez mostu) — check po rebuildzie v48",
  );
} else if (existsSync(apkPath)) {
  const { execFileSync } = await import("node:child_process");
  const listing = execFileSync("python3", [
    "-c",
    "import zipfile,sys; print('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))",
    apkPath,
  ]).toString();
  check(
    "zbudowany APK zawiera assets/native-bridge.js",
    listing.split("\n").includes("assets/native-bridge.js"),
  );
} else {
  console.log("SKIP APK niezbudowany — check mostu w APK po buildzie v48");
}

console.log(`\nnative-bridge-v48: ${pass} PASS, ${fail} FAIL`);
if (fail > 0) process.exit(1);
