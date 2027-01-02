// P0-02 (v51): test bezpiecznego magazynu sekretów.
// Logika migracji (client/src/secure-store.ts) z fake adapterami:
// migracja plaintext -> secure bez utraty, restart (ponowny odczyt z
// secure), fail-closed bez magazynu na platformie wymagającej secure,
// web memory-only, oraz asercje statyczne: brak plaintext czytelników,
// Android Keystore plugin, Electron safeStorage, allowBackup=false,
// eksport konfiguracji redaguje sekrety domyślnie.
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { migratePlaintextSecrets, type SecureAdapter } from "../client/src/secure-store";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${detail}`); }
}

function fakeSecure(available = true): SecureAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    kind: "fake-secure",
    store,
    available: async () => available,
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => { store.set(k, v); },
    remove: async (k) => { store.delete(k); },
  };
}

const KEYS = ["osa-proof-token", "osa-codespace-worker-token"] as const;

// 1. Migracja plaintext -> secure, kopie plaintext skasowane.
{
  const plain = new Map<string, string>([["osa-proof-token", "tok-1"], ["osa-codespace-worker-token", "tok-2"]]);
  const secure = fakeSecure();
  const r = await migratePlaintextSecrets({
    keys: KEYS,
    readPlain: async (k) => plain.get(k) ?? null,
    deletePlain: async (k) => { plain.delete(k); },
    secure,
    requireSecure: true,
  });
  check("migracja: wartości zachowane", r.values["osa-proof-token"] === "tok-1" && r.values["osa-codespace-worker-token"] === "tok-2");
  check("migracja: plaintext skasowany po weryfikacji", plain.size === 0 && r.plaintextRemoved === 2 && r.migrated === 2);
  check("migracja: secure trzyma wartości", secure.store.get("osa-proof-token") === "tok-1");

  // 2. Restart: plaintext już nie ma, odczyt z secure odtwarza cache.
  const r2 = await migratePlaintextSecrets({
    keys: KEYS,
    readPlain: async (k) => plain.get(k) ?? null,
    deletePlain: async (k) => { plain.delete(k); },
    secure,
    requireSecure: true,
  });
  check("restart: sekrety odtworzone z secure bez plaintext", r2.values["osa-proof-token"] === "tok-1" && r2.migrated === 0 && r2.mode === "secure");
}

// 3. Fail-closed: platforma wymaga secure, magazyn niedostępny.
{
  const plain = new Map<string, string>([["osa-proof-token", "tok-1"]]);
  let threw = "";
  try {
    await migratePlaintextSecrets({
      keys: KEYS,
      readPlain: async (k) => plain.get(k) ?? null,
      deletePlain: async (k) => { plain.delete(k); },
      secure: fakeSecure(false),
      requireSecure: true,
    });
  } catch (e) { threw = e instanceof Error ? e.message : String(e); }
  check("fail-closed: błąd PL, plaintext nietknięty (bez utraty)", threw.includes("fail-closed") && plain.get("osa-proof-token") === "tok-1", threw);
}

// 4. Web memory-only: wartość do pamięci, plaintext z dysku kasowany.
{
  const plain = new Map<string, string>([["osa-proof-token", "tok-web"]]);
  const r = await migratePlaintextSecrets({
    keys: KEYS,
    readPlain: async (k) => plain.get(k) ?? null,
    deletePlain: async (k) => { plain.delete(k); },
    secure: null,
    requireSecure: false,
  });
  check("web: memory-only, plaintext skasowany", r.mode === "memory-only" && r.values["osa-proof-token"] === "tok-web" && plain.size === 0);
}

// 5. Zapis secure padł weryfikacji -> plaintext zachowany, błąd.
{
  const plain = new Map<string, string>([["osa-proof-token", "tok-1"]]);
  const broken: SecureAdapter = {
    kind: "broken",
    available: async () => true,
    get: async () => null,
    set: async () => {},
    remove: async () => {},
  };
  let threw = false;
  try {
    await migratePlaintextSecrets({
      keys: KEYS,
      readPlain: async (k) => plain.get(k) ?? null,
      deletePlain: async (k) => { plain.delete(k); },
      secure: broken,
      requireSecure: true,
    });
  } catch { threw = true; }
  check("weryfikacja migracji: błąd = plaintext zachowany", threw && plain.get("osa-proof-token") === "tok-1");
}

// 6. Asercje statyczne kodu.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const durable = read("client/src/durable-config.ts");
check("durable: sekrety przez secure-store, eksport redaguje",
  durable.includes("migratePlaintextSecrets") && durable.includes("__REDACTED__") && durable.includes("getSecret"));
const readers = ["shim/space-sdk/client.tsx", "client/src/codespace/worker.ts", "client/src/embedded/runtime.ts", "client/src/Login.tsx"]
  .map(read).join("\n");
check("czytelnicy: zero plaintext localStorage dla sekretów",
  !/getItem\(TOKEN_KEY\)|getItem\(SESSION_KEY\)|getItem\("osa-inference"\)/.test(readers) && readers.includes("getSecret"));
const java = read("android/app/src/main/java/dev/osatechgpt/osaproof/SecureStorePlugin.java");
check("android: Keystore AES-GCM plugin, bez płatnych zależności",
  java.includes("AndroidKeyStore") && java.includes("AES/GCM/NoPadding") && java.includes('name = "OsaSecureStore"'));
check("android: plugin zarejestrowany w MainActivity",
  read("android/app/src/main/java/dev/osatechgpt/osaproof/MainActivity.java").includes("SecureStorePlugin.class"));
const main = read("desktop/main.cjs");
check("desktop: safeStorage + basic_text fail-closed",
  main.includes("safeStorage.encryptString") && main.includes("basic_text") && main.includes("osa:secure-set"));
const manifest = read("android/app/src/main/AndroidManifest.xml");
check("P0-03: allowBackup=false + reguły wykluczeń",
  manifest.includes('android:allowBackup="false"') && manifest.includes("dataExtractionRules"));
const gradle = read("android/app/build.gradle");
check("P0-01: release signing z env/pliku poza repo, debuggable false",
  gradle.includes("OSA_KEYSTORE_PATH") && gradle.includes("keystore.properties") && gradle.includes("debuggable false"));


// 7. P0 (odbiór PR #103): uszkodzony desktop secure-store.json.
// Korupcja -> STOP PL + kwarantanna bajtów, oryginał nietknięty,
// zapis zablokowany; świeży tylko przy braku pliku; normalny
// zapis/odczyt/restart PASS.
{
  const requireCjs = createRequire(import.meta.url);
  const store = requireCjs("../desktop/secure-store-file.cjs") as {
    readSecureFile: (p: string) => Record<string, string>;
    writeSecureFile: (p: string, d: Record<string, string>) => void;
  };
  const dir = mkdtempSync(join(tmpdir(), "osa-secure-store-"));
  const file = join(dir, "secure-store.json");

  check("secure-file: brak pliku = świeży pusty magazyn",
    Object.keys(store.readSecureFile(file)).length === 0 && !existsSync(file));
  store.writeSecureFile(file, { "token-a": "cipherA", "token-b": "cipherB" });
  check("secure-file: zapis+odczyt+restart zachowuje sekrety",
    store.readSecureFile(file)["token-a"] === "cipherA" &&
    store.readSecureFile(file)["token-b"] === "cipherB");

  const corrupt = '{"token-a":"cipherA","token-b":"cipherB"'; // ucięty JSON
  writeFileSync(file, corrupt);
  let readErr = "";
  try { store.readSecureFile(file); } catch (e) { readErr = e instanceof Error ? e.message : String(e); }
  check("secure-file P0: korupcja = STOP PL, nie pusty magazyn",
    readErr.includes("STOP") && readErr.includes("uszkodzony") && readErr.includes("NIE zostały skasowane"), readErr);
  check("secure-file P0: oryginał nietknięty po odczycie",
    readFileSync(file, "utf8") === corrupt);
  const quarantines = readdirSync(dir).filter((f) => f.includes(".corrupt-"));
  check("secure-file P0: kwarantanna z bajtami 1:1",
    quarantines.length >= 1 && readFileSync(join(dir, quarantines[0]), "utf8") === corrupt,
    quarantines.join(","));

  let writeErr = "";
  try { store.writeSecureFile(file, { "token-c": "cipherC" }); }
  catch (e) { writeErr = e instanceof Error ? e.message : String(e); }
  check("secure-file P0: zapis na uszkodzonym pliku zablokowany, zero nadpisania",
    writeErr.includes("STOP") && readFileSync(file, "utf8") === corrupt, writeErr);

  // Nie-obiekt / zły typ wartości też korupcja, nie pusty magazyn.
  writeFileSync(file, JSON.stringify({ "token-a": 123 }));
  let typeErr = "";
  try { store.readSecureFile(file); } catch (e) { typeErr = e instanceof Error ? e.message : String(e); }
  check("secure-file P0: zły typ wartości = STOP, plik nietknięty",
    typeErr.includes("STOP") && readFileSync(file, "utf8").includes("123"), typeErr);
}

// 8. „O programie”: wersja dynamiczna, zero hardcode 0.1.0/v50.
{
  const main = read("desktop/main.cjs");
  const versionCjs = read("desktop/version.cjs");
  const gradle = read("android/app/build.gradle");
  const pkg = JSON.parse(read("package.json")) as { version: string };
  check("about: app.getVersion() + APK_BASE_VERSION, bez hardcode 0.1.0/v50",
    main.includes("app.getVersion()") && main.includes("APK_BASE_VERSION") &&
    !main.includes("Desktop 0.1.0") && !main.includes("baza APK v50"));
  const vc = gradle.match(/versionCode (\d+)/)?.[1];
  const vn = gradle.match(/versionName "([\d.]+)"/)?.[1];
  check("about: APK_BASE_VERSION zgodna z gradle versionCode/versionName",
    !!vc && !!vn && versionCjs.includes(`APK_VERSION_CODE: ${vc}`) &&
    versionCjs.includes(`v${vc} / ${vn}`) && pkg.version === "0.1.1");
  check("builder: nowe moduły desktop w paczce asar",
    read("desktop/electron-builder.yml").includes("desktop/secure-store-file.cjs") &&
    read("desktop/electron-builder.yml").includes("desktop/version.cjs"));
}

// 9. Replay/graf: zero hardcoded status PASS w actions.
{
  const actions = read("server/src/actions.ts");
  check("replay/graf: zero status: \"PASS\" na sztywno, graf z weryfikacji",
    !actions.includes('status: "PASS"') && actions.includes("graphStatus"));
}

console.log(`\ntest-secure-store: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
