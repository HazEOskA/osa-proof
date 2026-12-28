// Guardian UI v15: prefs, onboarding tips, tiles. Pure checks + source
// checks that bottom nav is Guardian (not Soon) and tiles hit real views.
import { readFileSync } from "node:fs";
import {
  DEFAULT_GUARDIAN_PREFS, GUARDIAN_TILES, ONBOARDING_TIPS, sanitizeGuardianPrefs,
} from "../client/src/guardian/prefs";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  ok ? pass++ : fail++;
};

const app = readFileSync(new URL("../client/src/App.tsx", import.meta.url), "utf8");
const guardian = readFileSync(new URL("../client/src/guardian/Guardian.tsx", import.meta.url), "utf8");

check("U01 bottom nav 4 = Guardian, Soon tab gone",
  app.includes('label: "Guardian"') && !app.includes('"soonTab"') && !app.includes('label: "Soon"'));
check("U02 tiles: 9, Karczma not Codex, Artefakty+Obrazy present",
  GUARDIAN_TILES.length === 9 &&
  GUARDIAN_TILES.some((t) => t.label === "Karczma" && t.view === "tavern") &&
  !GUARDIAN_TILES.some((t) => /codex/i.test(t.label)) &&
  GUARDIAN_TILES.some((t) => t.label === "Artefakty") &&
  GUARDIAN_TILES.some((t) => t.label === "Obrazy"));
check("U03 every tile view exists in App View union, status honest",
  GUARDIAN_TILES.every((t) => app.includes(`| "${t.view}"`) && ["WORKING", "BLOCKED", "SOON"].includes(t.status)));
check("U04 onboarding 4 tips: agent/memory/QR/gate, real views",
  ONBOARDING_TIPS.length === 4 &&
  ["agent", "memory", "qr", "gate"].every((id) => ONBOARDING_TIPS.some((t) => t.id === id)) &&
  ONBOARDING_TIPS.every((t) => app.includes(`| "${t.view}"`)));
check("U05 prefs sanitize clamps opacity/size, defaults safe",
  sanitizeGuardianPrefs({ opacity: 5, size: 999 }).opacity === 1 &&
  sanitizeGuardianPrefs({ opacity: 0, size: 1 }).opacity === 0.25 &&
  sanitizeGuardianPrefs(null).floatingEnabled === DEFAULT_GUARDIAN_PREFS.floatingEnabled &&
  sanitizeGuardianPrefs({ edge: "up" }).edge === "right");
check("U06 floating personalization wired: opacity slider, dock, disable, avatar",
  guardian.includes("Przezroczystość pływającego") && guardian.includes("docked") &&
  guardian.includes("floatingEnabled") && guardian.includes("osa-guardian-docked") &&
  guardian.includes("saveGuardianPrefs"));
check("U07 embedded Guardian panel; onboarding/overlay z drogi (P0 v44)",
  app.includes("embedded onNavigate") && !app.includes("GuardianOnboarding") &&
  app.includes("Czat z agentem"));

console.log(`\nGuardian UI: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
