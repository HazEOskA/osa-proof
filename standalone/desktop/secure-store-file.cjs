// Plik szyfrogramów desktop secure-store (P0 naprawa po odbiorze PR #103).
// Zasada jak bramka bazy: uszkodzony/nieparsowalny plik NIGDY nie jest
// pustym magazynem. Świeży magazyn tylko przy udowodnionym braku pliku
// (ENOENT). Korupcja -> kwarantanna bajtów (kopia z timestampem,
// oryginał nietknięty) + STOP/fail-closed z komunikatem PL; zapis
// zablokowany do jawnej decyzji właściciela (ręczne usunięcie/przeniesienie
// uszkodzonego pliku po zabezpieczeniu kwarantanny).
// Zapis atomowy: tmp (0600) + fsync + rename + read-back z porównaniem.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function validateSecureData(data, filePath) {
  if (!isPlainObject(data)) {
    throw new Error(`secure-store: zawartość ${filePath} nie jest obiektem JSON`);
  }
  for (const [k, v] of Object.entries(data)) {
    if (typeof v !== "string") {
      throw new Error(`secure-store: wartość klucza "${k}" nie jest szyfrogramem (string)`);
    }
  }
  return data;
}

const sha256File = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

function quarantineSecureFile(filePath) {
  // Jedna kopia na unikalne bajty: kolejne odczyty i restarty wskazują
  // istniejącą kwarantannę zamiast mnożyć pliki.
  const dir = path.dirname(filePath);
  const prefix = `${path.basename(filePath)}.corrupt-`;
  const original = sha256File(filePath);
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith(prefix)) continue;
    const existing = path.join(dir, name);
    try {
      if (sha256File(existing) === original) return existing;
    } catch { /* nieczytelna stara kopia: zrób nową */ }
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const quarantinePath = `${filePath}.corrupt-${stamp}`;
  // Kopia bajtów 1:1; oryginał zostaje nietknięty. COPYFILE_EXCL: nigdy
  // nie nadpisuj wcześniejszej kwarantanny.
  fs.copyFileSync(filePath, quarantinePath, fs.constants.COPYFILE_EXCL);
  if (sha256File(quarantinePath) !== original) {
    throw new Error(`secure-store: kwarantanna ${quarantinePath} nie zgadza się z oryginałem (sha256)`);
  }
  return quarantinePath;
}

function corruptError(filePath, cause) {
  let quarantinePath = null;
  let quarantineNote = "";
  try {
    quarantinePath = quarantineSecureFile(filePath);
    quarantineNote = ` Uszkodzone bajty zabezpieczone w kwarantannie: ${quarantinePath} (oryginał nietknięty).`;
  } catch (e) {
    quarantineNote = ` Kwarantanna nieudana (${e instanceof Error ? e.message : String(e)}); oryginał nadal nietknięty.`;
  }
  const err = new Error(
    `STOP: plik bezpiecznego magazynu sekretów jest uszkodzony (${filePath}): ${cause}. ` +
    `Nie traktuję go jako pustego i nie nadpisuję — sekrety NIE zostały skasowane.${quarantineNote} ` +
    `Zapis zablokowany do jawnej decyzji: po sprawdzeniu kwarantanny ręcznie przenieś/usuń uszkodzony plik, ` +
    `dopiero wtedy powstanie świeży magazyn.`,
  );
  err.code = "OSA_SECURE_STORE_CORRUPT";
  err.quarantinePath = quarantinePath;
  return err;
}

function readSecureFile(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    if (e && e.code === "ENOENT") return {}; // udowodniony brak pliku = świeży magazyn
    throw corruptError(filePath, `błąd odczytu: ${e instanceof Error ? e.message : String(e)}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw corruptError(filePath, `nieparsowalny JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    return validateSecureData(parsed, filePath);
  } catch (e) {
    throw corruptError(filePath, e instanceof Error ? e.message : String(e));
  }
}

function writeSecureFile(filePath, data) {
  validateSecureData(data, filePath);
  // Bramka przed zapisem: istniejący uszkodzony plik blokuje zapis
  // (readSecureFile rzuca STOP), świeży tylko przy ENOENT.
  readSecureFile(filePath);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  const payload = JSON.stringify(data);
  const fd = fs.openSync(tmp, "w", 0o600);
  try {
    fs.writeFileSync(fd, payload, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, filePath);
  // Read-back: zapis uznajemy dopiero po odczycie i porównaniu bajtów.
  const back = fs.readFileSync(filePath, "utf8");
  if (back !== payload) {
    throw new Error(
      `STOP: read-back secure-store nie zgadza się z zapisem (${filePath}); ` +
      `nie claimuję zapisu sekretu.`,
    );
  }
  validateSecureData(JSON.parse(back), filePath);
}

module.exports = { readSecureFile, writeSecureFile, quarantineSecureFile, validateSecureData };
