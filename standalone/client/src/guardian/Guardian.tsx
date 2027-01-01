// OSA Guardian — contextual mobile assistant overlay.
// TEACH/GUIDE work fully offline from context.ts. EXECUTE only calls an
// allowlisted existing OSA Proof action after a separate Human Gate and
// leaves a real receipt. LLM/user text never authorizes execution.
import { durableSet } from "../durable-config";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import osaLogo from "../assets/order/osa-logo.webp";
import cardGuardian from "../assets/order/card-guardian.webp";
import { guardianCommandText, guardianContext, type GuardianLang, type GuardianMode } from "./context";
import {
  loadGuardianPrefs, saveGuardianPrefs, type GuardianPrefs,
} from "./prefs";
import {
  canExecuteGuardianPlan,
  classifyUntrustedText,
  createGuardianPlan,
  DEFAULT_GUARDIAN_PROGRESS,
  GUARDIAN_COMMANDS,
  guardianStatus,
  parseGuardianCommand,
  parseGuardianModeCommand,
  recoveryAdvice,
  sanitizeGuardianProgress,
  type GuardianCommand,
  type GuardianPlan,
  type GuardianProgress,
} from "./core";

const STORAGE_KEY = "osa-guardian-progress-v1";
const MODES: { id: GuardianMode; pl: string; en: string }[] = [
  { id: "teach", pl: "TEACH", en: "TEACH" },
  { id: "guide", pl: "GUIDE", en: "GUIDE" },
  { id: "execute", pl: "EXECUTE", en: "EXECUTE" },
  { id: "verify", pl: "VERIFY", en: "VERIFY" },
  { id: "recovery", pl: "RECOVERY", en: "RECOVERY" },
];

function loadProgress(): GuardianProgress {
  try {
    return sanitizeGuardianProgress(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_GUARDIAN_PROGRESS;
  }
}

function newIdempotencyKey(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `guardian-${random}`;
}

export function Guardian({
  view,
  onNavigate,
  chainIntegrity,
  embedded = false,
}: {
  view: string;
  onNavigate: (view: string) => void;
  chainIntegrity?: boolean;
  embedded?: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(embedded);
  const [prefs, setPrefs] = useState<GuardianPrefs>(loadGuardianPrefs);
  const updatePrefs = (patch: Partial<GuardianPrefs>) =>
    setPrefs((prev) => { const next = { ...prev, ...patch }; saveGuardianPrefs(next); return next; });
  const [progress, setProgress] = useState<GuardianProgress>(loadProgress);
  const [message, setMessage] = useState("");
  const [lastError, setLastError] = useState("");
  const [plan, setPlan] = useState<GuardianPlan | null>(null);
  const [gate, setGate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [completed, setCompleted] = useState<string[]>([]);
  const [commandText, setCommandText] = useState("");
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const drag = useRef<{ startX: number; startY: number; right: number; bottom: number; moved: boolean } | null>(null);

  const lang = progress.lang;
  const mode = progress.mode;
  const ctx = useMemo(() => guardianContext(view), [view]);
  const t = (pl: string, en: string) => lang === "pl" ? pl : en;

  useEffect(() => {
    try { durableSet(STORAGE_KEY, JSON.stringify(sanitizeGuardianProgress(progress))); } catch { /* private mode */ }
  }, [progress]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  useEffect(() => {
    setProgress((p) => p.completedViews.includes(view) ? p : { ...p, completedViews: [...p.completedViews, view].slice(-40) });
  }, [view]);

  // GUIDE highlights only. It never clicks for the user.
  useEffect(() => {
    if (!open || mode !== "guide") return;
    const el = document.querySelector<HTMLElement>(`[data-guardian-target="${ctx.target}"]`)
      ?? document.querySelector<HTMLElement>('[data-guardian-target="main"]');
    if (!el) return;
    const previous = el.style.cssText;
    el.style.outline = "3px solid #e11d2e";
    el.style.outlineOffset = "4px";
    el.style.borderRadius = "18px";
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return () => { el.style.cssText = previous; };
  }, [open, mode, ctx.target, view, progress.guideStep]);

  const setMode = (next: GuardianMode) => setProgress((p) => ({ ...p, mode: next, guideStep: 0 }));
  const setLang = (next: GuardianLang) => setProgress((p) => ({ ...p, lang: next }));

  const preparePlan = () => {
    if (stopped) {
      setMessage(t("STOP aktywny. Najpierw świadomie wznów Guardiana.", "STOP is active. Resume Guardian consciously first."));
      return null;
    }
    const next = createGuardianPlan(view, lang, newIdempotencyKey());
    setPlan(next);
    setGate(false);
    setMode("execute");
    setMessage(t("Plan przygotowany. Przeczytaj zakres i zaznacz Human Gate.", "Plan prepared. Read the scope and approve Human Gate."));
    return next;
  };

  const execute = async (candidate = plan) => {
    const decision = canExecuteGuardianPlan({
      plan: candidate,
      gateApproved: gate,
      stopped,
      executedKeys: progress.executedKeys,
      online,
      lang,
    });
    if (!decision.ok || !candidate) {
      setMessage(`${decision.status}: ${decision.reason}`);
      return;
    }
    setBusy(true);
    setLastError("");
    try {
      const result = await api.createReceipt({
        title: t("Misja OSA Guardian", "OSA Guardian mission"),
        intent: candidate.scope,
        payloadText: JSON.stringify({
          type: "osa-guardian-execution",
          version: "1.0",
          user: "owner-device",
          agent: "OSA Guardian",
          view: candidate.view,
          action: candidate.action,
          authorizationScope: candidate.scope,
          humanGate: true,
          idempotencyKey: candidate.idempotencyKey,
          evidence: { source: "existing-action:createReceipt", networkRequired: false },
          result: "receipt-sealed",
        }),
        gateApproved: true,
        agentName: "OSA Guardian",
      });
      const verification = await api.verifyReceipt({ id: result.receipt.id });
      setProgress((p) => ({ ...p, executedKeys: [...p.executedKeys, candidate.idempotencyKey].slice(-40) }));
      setCompleted((items) => [...items, `Receipt #${result.receipt.id} · ${result.receipt.receiptHash.slice(0, 12)}…`]);
      setPlan(null);
      setGate(false);
      setMessage(verification.result === "pass"
        ? t(`Wykonano. Receipt #${result.receipt.id}, integralność PASS. To nie dowodzi prawdziwości treści.`, `Executed. Receipt #${result.receipt.id}, integrity PASS. This does not prove content truth.`)
        : t(`Receipt #${result.receipt.id} zapisany, ale weryfikacja FAIL. STOP i audyt.`, `Receipt #${result.receipt.id} written, but verification FAIL. STOP and audit.`));
      await queryClient.invalidateQueries({ queryKey: ["state"] });
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setLastError(text);
      setMode("recovery");
      setMessage(`BLOCKED: ${text}`);
    } finally {
      setBusy(false);
    }
  };

  const verifyLatest = async () => {
    setBusy(true);
    try {
      const state = await api.getState({});
      const latest = state.receipts[0];
      if (!latest) {
        setMessage(t("BLOCKED: brak receiptu do weryfikacji.", "BLOCKED: no receipt to verify."));
        return;
      }
      const result = await api.verifyReceipt({ id: latest.id });
      setMessage(result.result === "pass"
        ? t(`Receipt #${latest.id}: integralność PASS (${result.checks.filter((c) => c.ok).length}/${result.checks.length}). Integralność ≠ prawdziwość.`, `Receipt #${latest.id}: integrity PASS (${result.checks.filter((c) => c.ok).length}/${result.checks.length}). Integrity ≠ truth.`)
        : t(`Receipt #${latest.id}: FAIL. ${result.checks.filter((c) => !c.ok).map((c) => c.name).join(", ")}`, `Receipt #${latest.id}: FAIL. ${result.checks.filter((c) => !c.ok).map((c) => c.name).join(", ")}`));
      await queryClient.invalidateQueries({ queryKey: ["state"] });
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setLastError(text);
      setMessage(`BLOCKED: ${text}`);
    } finally { setBusy(false); }
  };

  const audit = async () => {
    setBusy(true);
    try {
      const [state, replay, registry] = await Promise.all([
        api.getState({}), api.missionReplay({}), api.getContractRegistry({}),
      ]);
      setMessage(t(
        `AUDYT: receiptów ${state.chain.count}, integralność ${state.chain.integrity ? "PASS" : "FAIL"}, Replay kroków ${replay.steps?.length ?? 0}, rejestr ${registry.status}. Embedded owner lokalny; izolacja tenantów tylko w trybie zdalnym.`,
        `AUDIT: ${state.chain.count} receipts, integrity ${state.chain.integrity ? "PASS" : "FAIL"}, replay steps ${replay.steps?.length ?? 0}, registry ${registry.status}. Embedded local owner; tenant isolation only in remote mode.`,
      ));
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setLastError(text);
      setMessage(`BLOCKED: ${text}`);
    } finally { setBusy(false); }
  };

  const stop = (immediate: boolean) => {
    setStopped(true);
    setGate(false);
    const cancelled = plan ? t(`Anulowano oczekujący plan ${plan.id}.`, `Cancelled pending plan ${plan.id}.`) : t("Brak oczekującego planu.", "No pending plan.");
    setPlan(null);
    setMessage(`${immediate ? "0 STOP" : "2 STOP"}: ${cancelled} ${t("Zakończone operacje pozostają w historii", "Completed operations remain in history")}: ${completed.length ? completed.join("; ") : t("brak w tej sesji", "none this session")}.`);
  };

  const runCommand = async (command: GuardianCommand) => {
    setOpen(true);
    switch (command) {
      case 0: stop(true); return;
      case 1:
        if (!plan) { setMessage(t("BLOCKED: komenda 1 działa tylko na przygotowany plan. Najpierw 4 — PLAN.", "BLOCKED: command 1 only approves a prepared plan. Use 4 — PLAN first.")); return; }
        await execute(plan); return;
      case 2: stop(false); return;
      case 3: setMode("verify"); await verifyLatest(); return;
      case 4: preparePlan(); return;
      case 5: await audit(); return;
      case 6: setMode("recovery"); setMessage(recoveryAdvice(lastError || "unknown", lang)); return;
      case 7: setMode("guide"); setMessage(`${ctx.next[lang]}`); return;
      case 8: setMessage(`${guardianStatus({ online, stopped, chainIntegrity, lang })} · ${ctx.title[lang]} · ${online ? "ONLINE" : "OFFLINE"}`); return;
      case 9:
        setPlan(null); setGate(false);
        setMessage(t("ROLLBACK: oczekujący plan anulowany. Zapisanych receiptów nie usuwam — łańcuch jest append-only.", "ROLLBACK: pending plan cancelled. Written receipts are not deleted — the chain is append-only."));
        return;
    }
  };

  const submitText = async () => {
    const text = commandText.trim();
    if (!text) return;
    setCommandText("");
    // TEACH/GUIDE/EXECUTE/VERIFY/RECOVERY/STOP: mode switch only, grants
    // nothing. Checked before numeric words so "execute" opens EXECUTE
    // mode instead of approving a plan (approval stays command 1 + gate).
    const modeCommand = parseGuardianModeCommand(text);
    if (modeCommand === "stop") { setOpen(true); stop(true); return; }
    if (modeCommand !== null) {
      setOpen(true);
      setMode(modeCommand);
      setMessage(guardianCommandText(view, modeCommand, lang));
      return;
    }
    const command = parseGuardianCommand(text);
    if (command !== null) { await runCommand(command); return; }
    const classified = classifyUntrustedText(text);
    setMessage(classified.injection
      ? t("BLOCKED: wykryto próbę prompt injection / rozszerzenia uprawnień. Treść niezaufana, zero autoryzacji.", "BLOCKED: prompt-injection / permission-escalation attempt detected. Untrusted text, no authorization.")
      : t("Guardian offline nie wykonuje poleceń z tekstu. Użyj trybu albo komendy 0–9; wykonanie wymaga planu i Human Gate.", "Offline Guardian does not execute free-text orders. Use a mode or command 0–9; execution requires a plan and Human Gate."));
  };

  const onBubblePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    drag.current = { startX: e.clientX, startY: e.clientY, right: progress.position.right, bottom: progress.position.bottom, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onBubblePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.startX;
    const dy = e.clientY - drag.current.startY;
    if (Math.abs(dx) + Math.abs(dy) > 6) drag.current.moved = true;
    if (!drag.current.moved) return;
    const right = Math.max(6, Math.min(window.innerWidth - 64, drag.current.right - dx));
    const bottom = Math.max(76, Math.min(window.innerHeight - 64, drag.current.bottom - dy));
    setProgress((p) => ({ ...p, position: { right, bottom } }));
  };
  const onBubblePointerUp = () => {
    const moved = drag.current?.moved;
    drag.current = null;
    if (!moved) setOpen((v) => !v);
  };

  const guideSteps = ctx.guide[lang];
  const guideStep = Math.min(progress.guideStep, Math.max(0, guideSteps.length - 1));
  const status = guardianStatus({ online, stopped, chainIntegrity, lang });

  if (!embedded && !prefs.floatingEnabled) return null;
  if (!embedded && prefs.docked) {
    return (
      <button type="button" data-testid="osa-guardian-docked"
        aria-label={t("Wysuń Guardiana z krawędzi", "Slide Guardian out from edge")}
        onClick={() => { updatePrefs({ docked: false }); setOpen(true); }}
        style={{ position: "fixed", [prefs.edge]: 0, bottom: progress.position.bottom, zIndex: 65,
          width: 26, height: 72, padding: 0, opacity: prefs.opacity,
          borderRadius: prefs.edge === "right" ? "14px 0 0 14px" : "0 14px 14px 0",
          border: "2px solid #e11d2e", background: "#050514", overflow: "hidden", cursor: "pointer" }}>
        <img src={prefs.avatar === "card" ? cardGuardian : osaLogo} alt="" draggable={false}
          style={{ width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }} />
      </button>
    );
  }
  return (
    <div data-testid="osa-guardian" data-guardian-view={view} style={embedded
      ? { position: "relative", fontFamily: "system-ui, sans-serif" }
      : { position: "fixed", right: progress.position.right, bottom: progress.position.bottom, zIndex: 65, fontFamily: "system-ui, sans-serif" }}>
      {open && (
        <section
          aria-label="OSA Guardian"
          style={{
            position: embedded ? "relative" : "absolute", right: 0, bottom: embedded ? undefined : 66,
            width: embedded ? "100%" : "min(94vw, 390px)", maxHeight: embedded ? undefined : "min(86dvh, 650px)", overflowY: embedded ? undefined : "auto",
            borderRadius: 24, padding: 16, color: "#f4f4ff",
            background: "rgba(13,13,34,.97)", border: "1px solid #3a3a72",
            boxShadow: "0 18px 55px rgba(0,0,0,.55)", backdropFilter: "blur(16px)",
          }}
        >
          <header style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <img src={cardGuardian} alt="OSA Guardian — oryginalna karta Zakonu" style={{ width: 54, height: 54, objectFit: "cover", objectPosition: "50% 22%", borderRadius: 999, border: "2px solid #e11d2e" }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 900, letterSpacing: ".04em" }}>OSA GUARDIAN</div>
              <div style={{ fontSize: 12, color: "#b9b9d6" }}>{ctx.title[lang]} · {status}</div>
            </div>
            <button type="button" onClick={() => setLang(lang === "pl" ? "en" : "pl")} style={smallButton}>{lang.toUpperCase()}</button>
            <button type="button" aria-label={t("Zwiń Guardiana", "Collapse Guardian")} onClick={() => setOpen(false)} style={smallButton}>×</button>
          </header>

          <nav aria-label={t("Tryby Guardiana", "Guardian modes")} style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 14 }}>
            {MODES.map((m) => (
              <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}
                style={{ ...smallButton, background: mode === m.id ? "#e11d2e" : "transparent", borderColor: mode === m.id ? "#e11d2e" : "#44447c" }}>
                {m[lang]}
              </button>
            ))}
          </nav>

          <div style={{ marginTop: 14, lineHeight: 1.45, fontSize: 14 }}>
            {mode === "teach" && <><p>{ctx.teach[lang]}</p><p><strong>{t("Następny krok:", "Next step:")}</strong> {ctx.next[lang]}</p></>}
            {mode === "guide" && (
              <>
                <p><strong>{t("Krok", "Step")} {guideStep + 1}/{guideSteps.length}:</strong> {guideSteps[guideStep]}</p>
                <p style={{ color: "#b9b9d6" }}>{t("Podświetlam element, ale klikasz sam. Guardian nie steruje aplikacją za Ciebie.", "I highlight the element, but you click yourself. Guardian does not control the app for you.")}</p>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" style={smallButton} disabled={guideStep === 0} onClick={() => setProgress((p) => ({ ...p, guideStep: Math.max(0, guideStep - 1) }))}>←</button>
                  <button type="button" style={smallButton} disabled={guideStep >= guideSteps.length - 1} onClick={() => setProgress((p) => ({ ...p, guideStep: Math.min(guideSteps.length - 1, guideStep + 1) }))}>→</button>
                  <button type="button" style={smallButton} onClick={() => onNavigate("home")}>{t("Start", "Home")}</button>
                </div>
              </>
            )}
            {mode === "execute" && (
              <>
                {!plan ? (
                  <><p>{t("EXECUTE przygotuje plan i użyje istniejącej akcji createReceipt. Delegowanie do agenta sieciowego offline = BLOCKED.", "EXECUTE prepares a plan and uses the existing createReceipt action. Network-agent delegation offline = BLOCKED.")}</p>
                  <button type="button" style={primaryButton} disabled={busy || stopped} onClick={preparePlan}>{t("4 — Przygotuj plan", "4 — Prepare plan")}</button></>
                ) : (
                  <>
                    <p><strong>{t("Zakres:", "Scope:")}</strong> {plan.scope}</p>
                    <ol>{plan.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                    <p style={{ color: "#b9b9d6" }}>{plan.rollback}</p>
                    <label style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "10px 0" }}>
                      <input type="checkbox" checked={gate} onChange={(e) => setGate(e.target.checked)} />
                      <span>{t("Human Gate: zatwierdzam dokładnie ten zakres.", "Human Gate: I approve exactly this scope.")}</span>
                    </label>
                    <button type="button" style={primaryButton} disabled={busy || !gate || stopped} onClick={() => void execute(plan)}>
                      {busy ? "…" : t("1 — Wykonaj i zapieczętuj receipt", "1 — Execute and seal receipt")}
                    </button>
                  </>
                )}
              </>
            )}
            {mode === "verify" && (
              <><p>{t("Sprawdzę ostatni receipt: hash payloadu, hash receiptu, Ed25519, prev i Merkle. PASS = integralność, nie prawdziwość.", "I will check the latest receipt: payload hash, receipt hash, Ed25519, prev and Merkle. PASS = integrity, not truth.")}</p>
              <button type="button" style={primaryButton} disabled={busy} onClick={() => void verifyLatest()}>{t("Zweryfikuj ostatni receipt", "Verify latest receipt")}</button></>
            )}
            {mode === "recovery" && <p>{recoveryAdvice(lastError || "unknown", lang)}</p>}
          </div>

          {stopped && (
            <button type="button" style={{ ...primaryButton, marginTop: 12 }} onClick={() => { setStopped(false); setMessage(t("Guardian wznowiony. Nowe wykonanie wymaga nowego planu i gate.", "Guardian resumed. New execution requires a new plan and gate.")); }}>
              {t("Wznów Guardiana", "Resume Guardian")}
            </button>
          )}

          {message && <div role="status" style={{ marginTop: 12, padding: 10, borderRadius: 14, background: "#1d1d42", border: "1px solid #44447c", fontSize: 13 }}>{message}</div>}

          <div aria-label={t("Komendy numeryczne OSA", "OSA numeric commands")} style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6, marginTop: 14 }}>
            {([1,2,3,4,5,6,7,8,9,0] as GuardianCommand[]).map((command) => (
              <button key={command} type="button" title={GUARDIAN_COMMANDS[command][lang]} aria-label={`${command} ${GUARDIAN_COMMANDS[command][lang]}`}
                onClick={() => void runCommand(command)}
                style={{ ...smallButton, minHeight: 40, background: command === 0 ? "#7f1d1d" : "transparent", fontWeight: 900 }}>
                {command}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); void submitText(); }} style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <input value={commandText} onChange={(e) => setCommandText(e.target.value)}
              aria-label={t("Komenda Guardiana", "Guardian command")}
              placeholder={t("0–9 albo TEACH/GUIDE/EXECUTE/VERIFY/RECOVERY/STOP", "0–9 or TEACH/GUIDE/EXECUTE/VERIFY/RECOVERY/STOP")}
              style={{ flex: 1, minWidth: 0, borderRadius: 999, padding: "10px 12px", background: "#10102a", color: "#fff", border: "1px solid #44447c" }} />
            <button type="submit" style={smallButton}>{t("Wyślij", "Send")}</button>
          </form>
          <div aria-label={t("Personalizacja Guardiana", "Guardian personalization")} style={{ marginTop: 14, padding: 10, borderRadius: 14, border: "1px solid #33336a" }}>
            <div style={{ fontWeight: 900, fontSize: 12, letterSpacing: ".05em" }}>{t("PERSONALIZACJA", "PERSONALIZATION")}</div>
            <label style={{ display: "block", fontSize: 12, marginTop: 8 }}>
              {t("Przezroczystość pływającego", "Floating opacity")}: {Math.round(prefs.opacity * 100)}%
              <input type="range" min={25} max={100} value={Math.round(prefs.opacity * 100)}
                aria-label={t("Przezroczystość pływającego Guardiana", "Floating Guardian opacity")}
                onChange={(e) => updatePrefs({ opacity: Number(e.target.value) / 100 })}
                style={{ width: "100%", minHeight: 32 }} />
            </label>
            <label style={{ display: "block", fontSize: 12 }}>
              {t("Rozmiar", "Size")}: {prefs.size}px
              <input type="range" min={44} max={76} value={prefs.size}
                aria-label={t("Rozmiar pływającego Guardiana", "Floating Guardian size")}
                onChange={(e) => updatePrefs({ size: Number(e.target.value) })}
                style={{ width: "100%", minHeight: 32 }} />
            </label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
              <button type="button" style={smallButton} aria-pressed={prefs.avatar === "logo"} onClick={() => updatePrefs({ avatar: "logo" })}>{t("Awatar: logo OSA", "Avatar: OSA logo")}</button>
              <button type="button" style={smallButton} aria-pressed={prefs.avatar === "card"} onClick={() => updatePrefs({ avatar: "card" })}>{t("Awatar: karta Guardian", "Avatar: Guardian card")}</button>
              <button type="button" style={smallButton} onClick={() => updatePrefs({ edge: prefs.edge === "right" ? "left" : "right" })}>{t("Krawędź", "Edge")}: {prefs.edge === "right" ? t("prawa", "right") : t("lewa", "left")}</button>
              {!embedded && <button type="button" style={smallButton} onClick={() => { updatePrefs({ docked: true }); setOpen(false); }}>{t("Schowaj do krawędzi", "Hide to edge")}</button>}
              <button type="button" style={smallButton} aria-pressed={prefs.floatingEnabled}
                onClick={() => updatePrefs({ floatingEnabled: !prefs.floatingEnabled, docked: false })}>
                {prefs.floatingEnabled ? t("Wyłącz pływającego", "Disable floating") : t("Włącz pływającego", "Enable floating")}
              </button>
            </div>
            <p style={{ fontSize: 11, color: "#8f8fb8", margin: "6px 0 0" }}>{t("Ustawienia zapisywane na urządzeniu. Wyłączony pływający dalej działa w zakładce Guardian na dole.", "Settings saved on device. Disabled floating still works in the Guardian tab below.")}</p>
          </div>
          <p style={{ fontSize: 11, color: "#8f8fb8", marginBottom: 0 }}>
            {t("Postęp zapisany lokalnie bez sekretów. Embedded: właściciel lokalny; role i izolacja tenantów egzekwowane w trybie zdalnym.", "Progress stored locally without secrets. Embedded: local owner; roles and tenant isolation are enforced in remote mode.")}
          </p>
        </section>
      )}

      {!embedded && (
      <button
        type="button"
        aria-label={open ? t("Zwiń OSA Guardian", "Collapse OSA Guardian") : t("Otwórz OSA Guardian", "Open OSA Guardian")}
        aria-expanded={open}
        onPointerDown={onBubblePointerDown}
        onPointerMove={onBubblePointerMove}
        onPointerUp={onBubblePointerUp}
        style={{
          width: prefs.size, height: prefs.size, borderRadius: 999, padding: 0, overflow: "hidden", opacity: open ? 1 : prefs.opacity,
          border: `2px solid ${stopped ? "#f59e0b" : "#e11d2e"}`,
          background: "#050514", boxShadow: "0 10px 30px rgba(0,0,0,.5)",
          touchAction: "none", cursor: "grab",
        }}
      >
        <img src={prefs.avatar === "card" ? cardGuardian : osaLogo} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: prefs.avatar === "card" ? "cover" : "contain", pointerEvents: "none" }} />
      </button>
      )}
    </div>
  );
}

const smallButton = {
  borderRadius: 999,
  padding: "7px 10px",
  border: "1px solid #44447c",
  background: "transparent",
  color: "#f4f4ff",
  fontSize: 12,
  fontWeight: 800,
} as const;

const primaryButton = {
  borderRadius: 999,
  padding: "11px 16px",
  border: "1px solid #e11d2e",
  background: "#e11d2e",
  color: "#fff",
  fontWeight: 900,
} as const;
