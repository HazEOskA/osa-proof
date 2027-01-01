// First-run onboarding: 4 tipy prostym polskim. Pomijalne, po zamknięciu
// nie wraca (prefs.onboardingDone). Akcje prowadzą do prawdziwych modułów.
import { useState } from "react";
import cardGuardian from "../assets/order/card-guardian.webp";
import { loadGuardianPrefs, saveGuardianPrefs, ONBOARDING_TIPS } from "./prefs";

export function GuardianOnboarding({ onNavigate }: { onNavigate: (view: string) => void }) {
  const [done, setDone] = useState(() => loadGuardianPrefs().onboardingDone);
  const [step, setStep] = useState(0);
  if (done) return null;
  const tip = ONBOARDING_TIPS[step];
  const finish = () => {
    saveGuardianPrefs({ ...loadGuardianPrefs(), onboardingDone: true });
    setDone(true);
  };
  return (
    <div role="dialog" aria-label="Start z OSA Guardian"
      style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(3,3,12,.82)", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 14 }}>
      <section style={{ width: "min(94vw,430px)", borderRadius: 26, padding: 18, color: "#f4f4ff", background: "rgba(13,13,34,.98)", border: "1px solid #3a3a72", boxShadow: "0 18px 55px rgba(0,0,0,.6)" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <img src={cardGuardian} alt="OSA Guardian — oryginalna karta Zakonu" style={{ width: 52, height: 52, objectFit: "cover", objectPosition: "50% 22%", borderRadius: 999, border: "2px solid #e11d2e" }} />
          <div>
            <div style={{ fontWeight: 900, letterSpacing: ".04em" }}>OSA GUARDIAN NA START</div>
            <div style={{ fontSize: 12, color: "#b9b9d6" }}>Tip {step + 1} z {ONBOARDING_TIPS.length} · możesz pominąć</div>
          </div>
        </div>
        <h2 style={{ fontSize: 20, margin: "14px 0 6px" }}>{tip.title}</h2>
        <p style={{ lineHeight: 1.5, fontSize: 15, color: "#d8d8f2" }}>{tip.body}</p>
        <div style={{ display: "flex", gap: 6, margin: "12px 0" }} aria-hidden>
          {ONBOARDING_TIPS.map((t, i) => (
            <span key={t.id} style={{ height: 6, flex: 1, borderRadius: 999, background: i <= step ? "#e11d2e" : "#33336a" }} />
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" onClick={() => { finish(); onNavigate(tip.view); }}
            style={{ borderRadius: 999, padding: "11px 16px", border: "1px solid #e11d2e", background: "#e11d2e", color: "#fff", fontWeight: 900, minHeight: 48 }}>
            {tip.actionLabel}
          </button>
          {step < ONBOARDING_TIPS.length - 1 ? (
            <button type="button" onClick={() => setStep(step + 1)}
              style={{ borderRadius: 999, padding: "11px 16px", border: "1px solid #44447c", background: "transparent", color: "#f4f4ff", fontWeight: 800, minHeight: 48 }}>
              Dalej
            </button>
          ) : (
            <button type="button" onClick={finish}
              style={{ borderRadius: 999, padding: "11px 16px", border: "1px solid #44447c", background: "transparent", color: "#f4f4ff", fontWeight: 800, minHeight: 48 }}>
              Gotowe
            </button>
          )}
          <button type="button" onClick={finish}
            style={{ borderRadius: 999, padding: "11px 16px", border: "1px solid transparent", background: "transparent", color: "#b9b9d6", fontWeight: 800, minHeight: 48 }}>
            Pomiń
          </button>
        </div>
      </section>
    </div>
  );
}
