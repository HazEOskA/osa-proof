// Panel Widget Engine (OSA-WIDGET-ENGINE-001 REV 1): katalog 10
// widgetów, rejestry, statusy ze źródłem/czasem, motywy, Gate 0,
// Komenda 0 ze stanem potwierdzeń, adaptery. Stan lokalny silnika TS
// trwały w localStorage; w APK dodatkowo natywny SQLite+Keystore
// przez plugin OsaWidgetEngine. Brak danych = UNKNOWN, nigdy ONLINE.
import { durableSet } from "../durable-config";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { ArrowLeft, LayoutGrid, OctagonX, Play, RefreshCw, ShieldCheck } from "lucide-react";
import {
  WidgetEngine, WIDGET_MANIFESTS, DOLINA_TEMPLATE, THEMES,
  migrateState, type ThemeId, type WidgetId,
} from "./engine";
import {
  nativeState, nativeGates, nativeDecideGate, nativeCommand0,
  nativeResume, nativeSync, type NativeGate, type NativeWidgetState,
} from "./bridge";

const LS_KEY = "osa-widget-engine-v1";
const fmtTime = (t: number | null) =>
  t === null ? "brak danych" : new Date(t).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const chipColor = (s: string) =>
  s === "ONLINE" || s === "CONFIRMED" || s === "APPROVED" ? "#30D158"
  : s === "GATED" || s === "STALE" || s === "PENDING" ? "#FF9F0A"
  : s === "OFFLINE" || s === "REJECTED" || s === "STOP" ? "#FF453A" : "#8E8E93";

function Chip({ label }: { label: string }) {
  const c = chipColor(label);
  return <span className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ color: c, border: `1px solid ${c}` }}>{label}</span>;
}

export function WidgetsScreen({ onBack }: { onBack: () => void }) {
  const engineRef = useRef<WidgetEngine | null>(null);
  if (!engineRef.current) {
    let raw: unknown = null;
    try { raw = JSON.parse(localStorage.getItem(LS_KEY) ?? "null"); } catch { raw = null; }
    engineRef.current = new WidgetEngine(migrateState(raw).state);
  }
  const engine = engineRef.current;
  const [, setTick] = useState(0);
  const [native, setNative] = useState<NativeWidgetState | null>(null);
  const [nGates, setNGates] = useState<NativeGate[] | null>(null);
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<WidgetId>("yard");

  const persist = () => {
    try { durableSet(LS_KEY, JSON.stringify(engine.state)); } catch { /* quota */ }
    setTick((t) => t + 1);
  };
  const refreshNative = async () => {
    setNative(await nativeState());
    setNGates(await nativeGates());
  };
  useEffect(() => {
    engine.heartbeat();
    engine.setOnline(navigator.onLine);
    persist();
    void refreshNative();
    const onNet = () => { engine.setOnline(navigator.onLine); persist(); };
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    return () => { window.removeEventListener("online", onNet); window.removeEventListener("offline", onNet); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const globalQ = useQuery({ queryKey: ["globalSettings"], queryFn: () => api.getGlobalSettings({}) });
  const gWidgets = globalQ.data?.settings.widgets;
  const overridesFor = (inst: { theme: string; projectId: string; agentId: string }) => {
    if (!gWidgets) return [];
    const out: string[] = [];
    if (inst.theme !== gWidgets.defaultTheme) out.push(`motyw ${inst.theme} ≠ globalny ${gWidgets.defaultTheme}`);
    if (inst.projectId !== gWidgets.defaultProject) out.push(`projekt ${inst.projectId} ≠ globalny ${gWidgets.defaultProject}`);
    if (inst.agentId !== gWidgets.defaultAgent) out.push(`agent ${inst.agentId} ≠ globalny ${gWidgets.defaultAgent}`);
    return out;
  };
  const pendingLocal = engine.state.gates.filter((g) => g.status === "PENDING");
  const lastCmd = engine.state.command0[engine.state.command0.length - 1];
  const sel = useMemo(() => WIDGET_MANIFESTS.find((m) => m.id === selected)!, [selected]);
  const selInst = engine.state.instances[`${selected}#panel`];
  const selStatus = engine.widgetStatus(selected);

  const runAction = (action: string, args: Record<string, unknown> = {}) => {
    try {
      const r = engine.dispatch(action, args, "app", `${selected}#panel`);
      setNotice(`${action}: ${JSON.stringify(r).slice(0, 220)}`);
    } catch (e) {
      setNotice(`${action}: ${e instanceof Error ? e.message : String(e)}`);
    }
    persist();
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10">
      <div className="flex items-center gap-3 py-4">
        <button type="button" onClick={onBack} aria-label="Wróć" className="rounded-full p-2" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-xl font-extrabold">Widget Engine</h1>
          <p className="text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
            OSA-WIDGET-ENGINE-001 · 10 widgetów · jeden lokalny runtime · {engine.state.online ? "sieć: jest" : "sieć: OFFLINE"}
          </p>
        </div>
        <button type="button" aria-label="Odśwież" className="ml-auto rounded-full p-2" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
          onClick={() => { engine.heartbeat(); engine.setOnline(navigator.onLine); persist(); void refreshNative(); }}>
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <p className="text-[13px] font-bold">Natywny silnik Android (SQLite + Keystore)</p>
        {native ? (
          <p className="pt-1 text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
            Źródło: {native.source} · akt. {fmtTime(native.updatedAt)} · zdarzeń {native.events} ·
            kolejka {native.queued} · Gate 0 pending {native.pendingGates} ·
            {native.stoppedLocal ? " STOP lokalny aktywny" : " runtime lokalny działa"} ·
            sieć {native.online ? "jest" : "OFFLINE"}
          </p>
        ) : (
          <p className="pt-1 text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
            UNKNOWN — panel poza APK albo plugin niedostępny. Widgety na pulpit dodajesz z launchera Androida (przytrzymaj pulpit → Widgety → OSA …).
          </p>
        )}
        <p className="pt-2 text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
          Warstwa Kotlin + Jetpack Glance + Room: GATED w tym buildzie (brak kotlinc w sandboxie, Gradle Worker Daemon pada) —
          działa natywny AppWidgetProvider + RemoteViews + SQLite. CLAIM ≠ PROOF.
        </p>
      </div>

      {notice && (
        <p className="mono mt-3 rounded-2xl px-3 py-2 text-[11px] font-semibold break-all" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>{notice}</p>
      )}

      <h2 className="pt-6 pb-2 text-[13px] font-extrabold tracking-wide" style={{ color: "var(--dim)" }}>KATALOG WIDGETÓW</h2>
      <div className="grid grid-cols-2 gap-2">
        {WIDGET_MANIFESTS.map((m) => {
          const inst = engine.state.instances[`${m.id}#panel`];
          const st = engine.widgetStatus(m.id);
          const theme = THEMES[inst.theme];
          return (
            <button key={m.id} type="button" onClick={() => setSelected(m.id)}
              className="rounded-3xl p-3 text-left"
              style={{ background: theme.bg, border: `2px solid ${selected === m.id ? theme.accent : "transparent"}` }}>
              <span className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-extrabold" style={{ color: theme.accent }}>{m.name}</span>
                <Chip label={st.status} />
              </span>
              <span className="block pt-1 text-[11px] font-semibold" style={{ color: theme.fg }}>{m.purpose}</span>
              <span className="block pt-1 text-[10px] font-semibold" style={{ color: theme.muted }}>
                {m.phase} · projekt {inst.projectId} · motyw {theme.name} · agent {inst.agentId}
              </span>
              <span className="block text-[10px] font-semibold" style={{ color: theme.muted }}>
                źródło: {st.source} · akt. {fmtTime(st.updatedAt)}
              </span>
              {overridesFor(inst).length > 0 && (
                <span className="block pt-1 text-[10px] font-extrabold" style={{ color: theme.accent }}>
                  NADPISANIE instancji: {overridesFor(inst).join("; ")}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="pt-2 text-[11px] font-semibold" style={{ color: "var(--dim)" }}>
        Szablon: {DOLINA_TEMPLATE.name} — {DOLINA_TEMPLATE.note}
      </p>

      <h2 className="pt-6 pb-2 text-[13px] font-extrabold tracking-wide" style={{ color: "var(--dim)" }}>
        KONFIGURACJA · {sel.name} ({sel.code}, {sel.phase})
      </h2>
      <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <p className="text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
          Status: <Chip label={selStatus.status} /> źródło {selStatus.source} · akt. {fmtTime(selStatus.updatedAt)} · {selStatus.detail}
        </p>
        <p className="pt-2 text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
          Akcje: {sel.actions.join(", ")} · widget może: {sel.permissions.widgetCan.join(", ") || "—"} ·
          tylko apka: {sel.permissions.appOnly.join(", ")}
        </p>
        <label className="block pt-3 text-[12px] font-bold">Projekt (izolacja danych)
          <input className="mt-1 w-full rounded-xl px-3 py-2 text-[14px] font-semibold"
            style={{ background: "var(--bg, transparent)", border: "1px solid var(--border)", color: "var(--text)" }}
            value={selInst.projectId}
            onChange={(e) => { engine.configureInstance(`${selected}#panel`, { projectId: e.target.value || "osa" }); persist(); }} />
        </label>
        <div className="flex flex-wrap gap-2 pt-3">
          {(Object.keys(THEMES) as ThemeId[]).map((t) => (
            <button key={t} type="button" className="rounded-full px-3 py-1.5 text-[12px] font-extrabold"
              style={{ background: THEMES[t].bg, color: THEMES[t].accent, border: `2px solid ${selInst.theme === t ? THEMES[t].accent : "transparent"}` }}
              onClick={() => { engine.configureInstance(`${selected}#panel`, { theme: t }); persist(); }}>
              {THEMES[t].name}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-3">
          {engine.state.agents.map((a) => (
            <button key={a.id} type="button" className="rounded-full px-3 py-1.5 text-[12px] font-bold"
              style={{ background: "var(--bg, transparent)", border: `1px solid ${selInst.agentId === a.id ? "var(--accent)" : "var(--border)"}`, color: "var(--text)" }}
              onClick={() => { engine.configureInstance(`${selected}#panel`, { agentId: a.id }); persist(); }}>
              {a.name} · {a.kind === "local" ? a.status : "GATED"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-4">
          {sel.actions.map((a) => (
            <button key={a} type="button" className="rounded-full px-3 py-2 text-[12px] font-extrabold"
              style={{ background: "var(--accent)", color: "#fff" }}
              onClick={() => runAction(a, defaultArgs(a))}>
              {a}
            </button>
          ))}
        </div>
      </div>

      <h2 className="pt-6 pb-2 text-[13px] font-extrabold tracking-wide" style={{ color: "var(--dim)" }}>GATE 0 — AUTORYZACJA CZŁOWIEKA</h2>
      <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <p className="flex items-center gap-2 text-[13px] font-bold"><ShieldCheck size={16} /> Widget ZERO tylko prowadzi tutaj. Decydujesz Ty, w aplikacji.</p>
        {pendingLocal.length === 0 && (!nGates || nGates.filter((g) => g.status === "PENDING").length === 0) && (
          <p className="pt-2 text-[12px] font-semibold" style={{ color: "var(--dim)" }}>Brak oczekujących żądań.</p>
        )}
        {pendingLocal.map((g) => (
          <div key={g.id} className="flex flex-wrap items-center gap-2 pt-3">
            <span className="text-[13px] font-bold">{g.title}</span>
            <Chip label="PENDING" />
            <span className="text-[11px] font-semibold" style={{ color: "var(--dim)" }}>{g.widgetId} · projekt {g.projectId} · od {g.requestedBy} · {fmtTime(g.createdAt)}</span>
            <button type="button" className="rounded-full px-3 py-1.5 text-[12px] font-extrabold" style={{ background: "#30D158", color: "#fff" }}
              onClick={() => { engine.decideGate(g.id, true, "app"); persist(); }}>Zatwierdź</button>
            <button type="button" className="rounded-full px-3 py-1.5 text-[12px] font-extrabold" style={{ background: "#FF453A", color: "#fff" }}
              onClick={() => { engine.decideGate(g.id, false, "app"); persist(); }}>Odrzuć</button>
          </div>
        ))}
        {(nGates ?? []).filter((g) => g.status === "PENDING").map((g) => (
          <div key={`n${g.id}`} className="flex flex-wrap items-center gap-2 pt-3">
            <span className="text-[13px] font-bold">{g.title} (natywny)</span>
            <Chip label="PENDING" />
            <span className="text-[11px] font-semibold" style={{ color: "var(--dim)" }}>{g.widgetId} · projekt {g.projectId} · od {g.requestedBy} · {fmtTime(g.createdAt)}</span>
            <button type="button" className="rounded-full px-3 py-1.5 text-[12px] font-extrabold" style={{ background: "#30D158", color: "#fff" }}
              onClick={async () => { await nativeDecideGate(g.id, true); await refreshNative(); }}>Zatwierdź</button>
            <button type="button" className="rounded-full px-3 py-1.5 text-[12px] font-extrabold" style={{ background: "#FF453A", color: "#fff" }}
              onClick={async () => { await nativeDecideGate(g.id, false); await refreshNative(); }}>Odrzuć</button>
          </div>
        ))}
        <button type="button" className="mt-3 rounded-full px-3 py-2 text-[12px] font-extrabold" style={{ background: "var(--bg, transparent)", border: "1px solid var(--border)", color: "var(--text)" }}
          onClick={() => { engine.requestGate(selected, `Autoryzacja: ${sel.name}`, "app"); persist(); }}>
          Nowe żądanie Gate 0 dla {sel.name}
        </button>
      </div>

      <h2 className="pt-6 pb-2 text-[13px] font-extrabold tracking-wide" style={{ color: "var(--dim)" }}>KOMENDA 0 — STOP RUNTIME'ÓW</h2>
      <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <p className="text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
          Potwierdzenie zatrzymania musi pochodzić z runtime'u. Zewnętrzny bez ack = PENDING / UNKNOWN, nigdy „zatrzymane”.
        </p>
        <div className="flex flex-wrap gap-2 pt-3">
          <button type="button" className="flex items-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-extrabold" style={{ background: "#FF453A", color: "#fff" }}
            onClick={async () => {
              engine.issueCommand0("app");
              const n = await nativeCommand0();
              setNotice(n ? `Komenda 0 natywna #${n.id}: ${n.confirmations.map((c) => `${c.runtimeId}=${c.state}`).join(", ")}` : "Komenda 0 lokalna; natywna UNKNOWN (poza APK)");
              persist(); await refreshNative();
            }}>
            <OctagonX size={16} /> Komenda 0
          </button>
          <button type="button" className="flex items-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-extrabold" style={{ background: "#30D158", color: "#fff" }}
            onClick={async () => { engine.resumeLocal("app"); await nativeResume(); persist(); await refreshNative(); }}>
            <Play size={16} /> Wznów lokalny
          </button>
          <button type="button" className="rounded-full px-4 py-2.5 text-[13px] font-extrabold" style={{ background: "var(--bg, transparent)", border: "1px solid var(--border)", color: "var(--text)" }}
            onClick={async () => {
              const synced = engine.syncQueue();
              const n = await nativeSync();
              setNotice(`Sync: lokalny ${synced}, natywny ${n ? `${n.synced} (kolejka ${n.queued}, sieć ${n.online ? "jest" : "OFFLINE"})` : "UNKNOWN poza APK"}`);
              persist(); await refreshNative();
            }}>
            Synchronizuj kolejkę ({engine.state.queue.filter((q) => q.state === "QUEUED").length} QUEUED)
          </button>
        </div>
        {lastCmd && (
          <div className="pt-3">
            <p className="text-[12px] font-bold">Ostatnia Komenda 0 · {fmtTime(lastCmd.issuedAt)} · od {lastCmd.issuedBy}</p>
            {lastCmd.confirmations.map((c) => (
              <p key={c.runtimeId} className="flex flex-wrap items-center gap-2 pt-1 text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
                {c.runtimeId} <Chip label={c.state} /> {c.source} · ack {fmtTime(c.ackAt)}
              </p>
            ))}
          </div>
        )}
      </div>

      <h2 className="pt-6 pb-2 text-[13px] font-extrabold tracking-wide" style={{ color: "var(--dim)" }}>REJESTR AGENTÓW / ADAPTERÓW</h2>
      <div className="rounded-3xl p-4" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        {engine.state.agents.map((a) => (
          <p key={a.id} className="flex flex-wrap items-center gap-2 py-1 text-[13px] font-bold">
            <LayoutGrid size={14} /> {a.name} <Chip label={a.kind === "local" ? (engine.state.online ? "ONLINE" : "OFFLINE") : "GATED"} />
            <span className="text-[11px] font-semibold" style={{ color: "var(--dim)" }}>źródło: {a.source} · akt. {fmtTime(a.updatedAt)}</span>
          </p>
        ))}
        <p className="pt-2 text-[11px] font-semibold" style={{ color: "var(--dim)" }}>
          Adaptery NeurOSA / APR / OSA Proof / MCP Gate bez żywego połączenia są GATED — podpięcie wymaga osobnej zgody i konfiguracji, zero fikcyjnych danych.
        </p>
      </div>
    </div>
  );
}

function defaultArgs(action: string): Record<string, unknown> {
  switch (action) {
    case "gate.request": return { title: "Autoryzacja z panelu" };
    case "tokyo.enqueue": return { title: "Nowa misja" };
    case "capsule.note": return { note: "Notatka z panelu" };
    case "capsule.ask": return { question: "Status?" };
    case "cashguard.setBudget": return { budgetCents: 10000, currency: "PLN" };
    case "cashguard.spend": return { amountCents: 100 };
    case "karczma.send": return { text: "Wiadomość z panelu" };
    case "brain.remember": return { text: "Fakt z panelu" };
    case "dojo.run": return { iterations: 500 };
    default: return {};
  }
}
