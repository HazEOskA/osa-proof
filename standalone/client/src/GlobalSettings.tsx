// Panel Ustawienia globalne (v29): jedyne źródło prawdy dla modułów
// APK — motywy/home/dock/motion/czat/widgety/pluginy/framework Claude.
// Zapis server-side (global_settings_v1), write-through do modułów,
// reset za Gate 0. Claude: status GATED bez klucza/zgody, klucz tylko
// server-side (pole hasła, wartość nigdy nie wraca), budżet CASH GUARD.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Globe2, KeyRound, RotateCcw, ShieldCheck } from "lucide-react";
import { api } from "./api";

const THEMES = ["osa-premium-dark", "osa-premium-light", "absolutely", "ayu-dark", "catppuccin-mocha", "dracula", "everforest-dark", "github-dark", "gruvbox-dark", "linear-dark", "lobster"];
const DOCK = ["chat", "spaces", "ideas", "feed", "tasks", "agent", "code", "guardian", "tavern", "networkgate", "skills", "widgets", "map", "settings"];
const WIDGET_THEMES = ["graffiti", "tokyo", "industrial", "cyberpunk"];

export function GlobalSettingsScreen({ onBack }: { onBack: () => void }) {
  const qc = useQueryClient();
  const [notice, setNotice] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [prompt, setPrompt] = useState("");
  const [feedPrompt, setFeedPrompt] = useState<string | null>(null);
  const gs = useQuery({ queryKey: ["globalSettings"], queryFn: () => api.getGlobalSettings({}) });
  const claude = useQuery({ queryKey: ["claudeStatus"], queryFn: () => api.fwClaudeStatus({}) });
  const contract = useQuery({ queryKey: ["contentContract"], queryFn: () => api.contentContractStatus({}) });
  const runContract = useMutation({
    mutationFn: () => api.contentContractRun({}),
    onSuccess: (r) => { setNotice(r.contract.detail); invalidate(); },
    onError: (e) => setNotice(`Kontrakt contentu błąd: ${e instanceof Error ? e.message : String(e)}`),
  });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["globalSettings"] });
    void qc.invalidateQueries({ queryKey: ["claudeStatus"] });
    void qc.invalidateQueries({ queryKey: ["contentContract"] });
    void qc.invalidateQueries();
  };
  const update = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.updateGlobalSettings({ patch }),
    onSuccess: () => { setNotice("Zapisano globalnie — moduły widzą tę samą prawdę."); invalidate(); },
    onError: (e) => setNotice(`Błąd zapisu: ${e instanceof Error ? e.message : String(e)}`),
  });
  const reset = useMutation({
    mutationFn: () => api.resetGlobalSettings({ gateApproved: true }),
    onSuccess: () => { setNotice("Zresetowano do domyślnych v30 (historia kosztów Claude zachowana)."); invalidate(); },
  });
  const setKey = useMutation({
    mutationFn: () => api.fwClaudeSetKey({ apiKey, gateApproved: true }),
    onSuccess: (r) => { setApiKey(""); setNotice(r.hasKey ? "Klucz Claude zapisany server-side (nie wraca do UI)." : "Klucz Claude usunięty."); invalidate(); },
    onError: (e) => setNotice(`Błąd klucza: ${e instanceof Error ? e.message : String(e)}`),
  });
  const call = useMutation({
    mutationFn: () => api.fwClaudeCall({ prompt, gateApproved: true, paidConsent: true }),
    onSuccess: (r) => setNotice(r.ok
      ? `Claude ${r.model}: koszt ${r.costCents} gr, tokeny ${r.inputTokens}/${r.outputTokens}, receipt ${r.receipt?.promptSha256.slice(0, 12)}… Odpowiedź: ${(r.text ?? "").slice(0, 300)}`
      : `Claude ${r.status}: ${r.detail}`),
    onError: (e) => setNotice(`Claude błąd: ${e instanceof Error ? e.message : String(e)}`),
  });

  const s = gs.data?.settings;
  useEffect(() => {
    if (s && feedPrompt === null) setFeedPrompt(s.contentContract.feedPrompt);
  }, [s, feedPrompt]);
  const cst = claude.data?.status;
  const sel = "mt-1 w-full rounded-xl px-3 py-2 text-[14px] font-semibold";
  const selStyle = { background: "var(--bg, transparent)", border: "1px solid var(--border)", color: "var(--text)" } as const;
  const card = { background: "var(--surface)", border: "1px solid var(--border)" } as const;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10">
      <div className="flex items-center gap-3 py-4">
        <button type="button" onClick={onBack} aria-label="Wróć" className="rounded-full p-2" style={card}><ArrowLeft size={18} /></button>
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold"><Globe2 size={20} /> Ustawienia globalne</h1>
          <p className="text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
            Jedyne źródło prawdy modułów APK · źródło: {s?.source ?? "UNKNOWN"} · akt. {s?.updatedAt ? new Date(s.updatedAt).toLocaleString("pl-PL") : "brak danych"}
          </p>
        </div>
      </div>
      {notice && <p className="mono mb-3 rounded-2xl px-3 py-2 text-[11px] font-semibold break-all" style={card}>{notice}</p>}
      {!s ? <p className="text-[13px] font-semibold" style={{ color: "var(--dim)" }}>Ładowanie… (brak danych = UNKNOWN, nie fikcja)</p> : (
        <>
          <Section title="WYGLĄD / HOME / DOCK / MOTION">
            <div className="rounded-3xl p-4" style={card}>
              <Label t="Motyw globalny"><select className={sel} style={selStyle} value={s.appearance.themeId}
                onChange={(e) => update.mutate({ appearance: { themeId: e.target.value } })}>
                {THEMES.map((t) => <option key={t} value={t}>{t}</option>)}</select></Label>
              <Label t="Tryb ekranu głównego"><select className={sel} style={selStyle} value={s.appearance.homeMode}
                onChange={(e) => update.mutate({ appearance: { homeMode: e.target.value } })}>
                <option value="agent">1 · Agent</option><option value="code-dev">2 · Code Dev</option><option value="ai-chat">3 · AI Czat</option></select></Label>
              <Label t="Layout"><select className={sel} style={selStyle} value={s.appearance.layoutVariant}
                onChange={(e) => update.mutate({ appearance: { layoutVariant: e.target.value } })}>
                {["claude", "muse-dock", "osa-premium", "android-pulpit"].map((t) => <option key={t} value={t}>{t}</option>)}</select></Label>
              <p className="pt-3 text-[12px] font-bold">Dock (3–6, kolejność = wybór): {s.appearance.dockItems.join(", ")}</p>
              <div className="flex flex-wrap gap-1.5 pt-2">
                {DOCK.map((d) => {
                  const on = s.appearance.dockItems.includes(d);
                  return <button key={d} type="button" className="rounded-full px-2.5 py-1 text-[11px] font-extrabold"
                    style={{ background: on ? "var(--accent)" : "transparent", color: on ? "#fff" : "var(--text)", border: "1px solid var(--border)" }}
                    onClick={() => {
                      const next = on ? s.appearance.dockItems.filter((x) => x !== d) : [...s.appearance.dockItems, d].slice(0, 6);
                      if (next.length >= 3) update.mutate({ appearance: { dockItems: next } });
                      else setNotice("Dock musi mieć co najmniej 3 pozycje.");
                    }}>{d}</button>;
                })}
              </div>
              <Toggle label="Etykiety docka" value={s.appearance.dockLabels} onChange={(v) => update.mutate({ appearance: { dockLabels: v } })} />
              <Label t="Motion"><select className={sel} style={selStyle} value={s.appearance.motionIntensity}
                onChange={(e) => update.mutate({ appearance: { motionIntensity: e.target.value } })}>
                {["off", "subtle", "normal", "full"].map((t) => <option key={t} value={t}>{t}</option>)}</select></Label>
              <Toggle label="Reduced motion" value={s.appearance.reduceMotion} onChange={(v) => update.mutate({ appearance: { reduceMotion: v } })} />
            </div>
          </Section>

          <Section title="CZAT">
            <div className="rounded-3xl p-4" style={card}>
              <Label t="Tryb czatu"><select className={sel} style={selStyle} value={s.chat.chatMode}
                onChange={(e) => update.mutate({ chat: { chatMode: e.target.value } })}>
                <option value="standard">standard</option><option value="compact">compact</option></select></Label>
              <Toggle label="Streaming odpowiedzi" value={s.chat.chatStreamReplies} onChange={(v) => update.mutate({ chat: { chatStreamReplies: v } })} />
              <Toggle label="Pokaż tool calle" value={s.chat.chatShowToolCalls} onChange={(v) => update.mutate({ chat: { chatShowToolCalls: v } })} />
            </div>
          </Section>

          <Section title="WIDGETY (domyślne; instancja może jawnie nadpisać)">
            <div className="rounded-3xl p-4" style={card}>
              <Label t="Domyślny motyw widgetów"><select className={sel} style={selStyle} value={s.widgets.defaultTheme}
                onChange={(e) => update.mutate({ widgets: { defaultTheme: e.target.value } })}>
                {WIDGET_THEMES.map((t) => <option key={t} value={t}>{t}</option>)}</select></Label>
              <Label t="Domyślny projekt"><input className={sel} style={selStyle} value={s.widgets.defaultProject}
                onChange={(e) => update.mutate({ widgets: { defaultProject: e.target.value || "osa" } })} /></Label>
              <Label t="Domyślny agent"><select className={sel} style={selStyle} value={s.widgets.defaultAgent}
                onChange={(e) => update.mutate({ widgets: { defaultAgent: e.target.value } })}>
                {["osa-local", "neurosa", "apr", "osa-proof", "mcp-gate"].map((t) => <option key={t} value={t}>{t}{t === "osa-local" ? "" : " (GATED)"}</option>)}</select></Label>
              <p className="pt-2 text-[11px] font-semibold" style={{ color: "var(--dim)" }}>Nadpisanie per instancję widgetu jest widoczne w panelu Widget Engine jako nadpisanie względem tych wartości.</p>
            </div>
          </Section>

          <Section title="PLUGINY">
            <div className="rounded-3xl p-4" style={card}>
              <Toggle label="Pluginy globalnie włączone (wyłączone = zero wysyłek)" value={s.plugins.enabled}
                onChange={(v) => update.mutate({ plugins: { enabled: v } })} />
              <Toggle label="Wymagaj HTTPS (http tylko localhost)" value={s.plugins.requireHttps}
                onChange={(v) => update.mutate({ plugins: { requireHttps: v } })} />
              <Label t="Próby retry webhooka (1–5)"><input type="number" min={1} max={5} className={sel} style={selStyle} value={s.plugins.retryAttempts}
                onChange={(e) => update.mutate({ plugins: { retryAttempts: Number(e.target.value) } })} /></Label>
            </div>
          </Section>

          <Section title="ANSWER HARNESS / LIMIT">
            <div className="rounded-3xl p-4" style={card}>
              <Label t="Szczegółowość śladu harnessu w czacie"><select className={sel} style={selStyle} value={s.harness.detailLevel}
                onChange={(e) => update.mutate({ harness: { detailLevel: e.target.value } })}>
                <option value="off">off — bez panelu kroków</option>
                <option value="summary">summary — intencja/trasa/czas/bramka</option>
                <option value="full">full — wszystkie prawdziwe kroki + reasoning summary providera</option>
              </select></Label>
              <Label t="Limit odpowiedzi czatu / miesiąc (0 = bez limitu)"><input type="number" min={0} className={sel} style={selStyle} value={s.usage.limitMessages}
                onChange={(e) => update.mutate({ usage: { limitMessages: Number(e.target.value) } })} /></Label>
              <p className="pt-2 text-[11px] font-semibold" style={{ color: "var(--dim)" }}>
                Po limicie miękka bramka upgrade GATED — zero płatności bez osobnej zgody. Licznik prawdziwy z bazy wiadomości.
              </p>
            </div>
          </Section>

          <Section title="KONTRAKT CONTENTU · POMYSŁY / AKTUALNOŚCI (OSA-CONTENT-CONTRACT-001)">
            <div className="rounded-3xl p-4" style={card}>
              <p className="text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
                Agent globalnie ma ustawione robić content z prawdziwej pracy (receipti, anchory, kontrakty, PR-y,
                buildy, decyzje, blokady, research) — bez zewnętrznego crona. Prawdziwe zdarzenia ze źródłem i czasem,
                dedup, brak zdarzeń = cisza, offline = OFFLINE/UNKNOWN, nigdy fikcyjne ONLINE.
                Status: {contract.data?.contract.status ?? "UNKNOWN"} · pending {contract.data?.contract.pendingIdeas ?? "?"}
                / limit {s.contentContract.maxPendingIdeas} · czeka {contract.data?.contract.waitingCandidates ?? "?"}
                {contract.data?.contract.lastRunAt ? ` · ostatni przebieg ${new Date(contract.data.contract.lastRunAt).toLocaleString("pl-PL")}` : ""}
              </p>
              <Toggle label="Kontrakt contentu włączony (agent generuje Pomysły/Aktualności z pracy)"
                value={s.contentContract.enabled}
                onChange={(v) => update.mutate({ contentContract: { enabled: v } })} />
              <Label t="Limit pomysłów pending (nowe czekają w kolejce)"><input type="number" min={0} max={50} className={sel} style={selStyle}
                value={s.contentContract.maxPendingIdeas}
                onChange={(e) => update.mutate({ contentContract: { maxPendingIdeas: Number(e.target.value) } })} /></Label>
              <Label t="Instrukcje dotyczące aktualności (prompt feedu)">
                <textarea className={sel} style={selStyle} rows={7} value={feedPrompt ?? ""}
                  onChange={(e) => setFeedPrompt(e.target.value)} /></Label>
              <p className="pt-1 text-[11px] font-semibold" style={{ color: "var(--dim)" }}>
                Zmiany promptu stosowane do przyszłych postów; istniejące wpisy zostają jako dowód.
              </p>
              <div className="flex gap-2 pt-3">
                <button type="button" className="rounded-full px-4 py-2.5 text-[13px] font-extrabold"
                  style={{ border: "1px solid var(--border)", color: "var(--text)" }}
                  onClick={() => setFeedPrompt(s.contentContract.feedPrompt)}>Anuluj</button>
                <button type="button" className="rounded-full px-4 py-2.5 text-[13px] font-extrabold"
                  style={{ background: "var(--accent)", color: "#fff" }}
                  onClick={() => update.mutate({ contentContract: { feedPrompt: feedPrompt ?? "" } })}>Zapisz</button>
                <button type="button" disabled={runContract.isPending}
                  className="rounded-full px-4 py-2.5 text-[13px] font-extrabold disabled:opacity-40"
                  style={{ border: "1px solid var(--border)", color: "var(--text)" }}
                  onClick={() => runContract.mutate()}>Generuj teraz z pracy</button>
              </div>
              <p className="pt-2 text-[11px] font-semibold" style={{ color: "var(--dim)" }}>
                Mutacje statusów pomysłów tylko Gate 0. Dock jak Muse: czat / aktualności / pomysły / zadania / agent
                (konfiguracja docka wyżej, domyślna v31).
              </p>
            </div>
          </Section>

          <Section title="MAPA FUNKCJI · FALE WDRAŻANIA (v40)">
            <div className="rounded-3xl p-4" style={card}>
              <p className="text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
                Release 1 (Product Hunt): jedna pętla podpinka → bramka → receipt → weryfikacja.
                Reszta schowana za flagami modułów na update'y; dane i akcje zostają.
                Preset teraz: {s.releasePreset === "release1" ? "Release 1" : "Pełny"}.
              </p>
              <Toggle label="Preset Release 1 (schowaj Karczmę/Zakon/Framework/garaż na update'y)"
                value={s.releasePreset === "release1"}
                onChange={(v) => update.mutate(v
                  ? { releasePreset: "release1", modules: { tavern: false, order: false, framework: false, garage: false, widgets: false, guardian: false, skills: false, integrations: false, networkgate: false } }
                  : { releasePreset: "full", modules: { tavern: true, order: true, framework: true, garage: true, widgets: true, guardian: true, skills: true, integrations: true, networkgate: true } })} />
            </div>
          </Section>

          <Section title="FRAMEWORK · CLAUDE (ANTHROPIC)">
            <div className="rounded-3xl p-4" style={card}>
              <p className="flex flex-wrap items-center gap-2 text-[13px] font-bold">
                <ShieldCheck size={16} /> Status: {cst?.status ?? "UNKNOWN"}
                <span className="text-[11px] font-semibold" style={{ color: "var(--dim)" }}>
                  źródło: {cst?.source ?? "brak"} · akt. {cst?.updatedAt ? new Date(cst.updatedAt).toLocaleString("pl-PL") : "brak danych"} · {cst?.detail ?? ""}
                </span>
              </p>
              <p className="pt-1 text-[12px] font-semibold" style={{ color: "var(--dim)" }}>
                CASH GUARD: budżet {s.framework.claude.budgetCents} gr · wydano {s.framework.claude.spentCents} gr ·
                zostało {cst?.remainingCents ?? "UNKNOWN"} gr · klucz server-side: {cst?.hasKey ? "tak" : "nie"}
              </p>
              <Toggle label="Adapter Claude włączony" value={s.framework.claude.enabled}
                onChange={(v) => update.mutate({ framework: { claude: { enabled: v } } })} />
              <Label t="Model"><select className={sel} style={selStyle} value={s.framework.claude.model}
                onChange={(e) => update.mutate({ framework: { claude: { model: e.target.value } } })}>
                {(claude.data?.models ?? [{ id: s.framework.claude.model, name: s.framework.claude.model }]).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Label>
              <Label t="Budżet CASH GUARD (grosze)"><input type="number" min={0} className={sel} style={selStyle} value={s.framework.claude.budgetCents}
                onChange={(e) => update.mutate({ framework: { claude: { budgetCents: Number(e.target.value) } } })} /></Label>
              <Label t="Max tokenów odpowiedzi"><input type="number" min={1} max={64000} className={sel} style={selStyle} value={s.framework.claude.maxTokens}
                onChange={(e) => update.mutate({ framework: { claude: { maxTokens: Number(e.target.value) } } })} /></Label>
              <Label t="Klucz Anthropic (tylko server-side/Keystore, puste = usuń)">
                <span className="flex gap-2">
                  <input type="password" autoComplete="off" className={sel} style={selStyle} value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)} placeholder="sk-ant-…" />
                  <button type="button" className="mt-1 flex shrink-0 items-center gap-1 rounded-xl px-3 text-[12px] font-extrabold"
                    style={{ background: "var(--accent)", color: "#fff" }} onClick={() => setKey.mutate()}>
                    <KeyRound size={14} /> Zapisz
                  </button>
                </span></Label>
              <Label t="Testowe wywołanie (Gate 0 + zgoda na koszt + budżet)">
                <textarea className={sel} style={selStyle} rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Prompt do Claude…" /></Label>
              <button type="button" disabled={!prompt || call.isPending}
                className="mt-2 rounded-full px-4 py-2.5 text-[13px] font-extrabold disabled:opacity-40"
                style={{ background: "var(--accent)", color: "#fff" }} onClick={() => call.mutate()}>
                Wywołaj Claude (płatne, za bramką)
              </button>
              <p className="pt-2 text-[11px] font-semibold" style={{ color: "var(--dim)" }}>
                Mutacje/narzędzia wyłącznie przez MCP Gate; zdarzenia przez pluginy webhookowe. Bez klucza/zgody/budżetu status GATED i zero wywołań.
              </p>
            </div>
          </Section>

          <button type="button" className="mt-6 flex items-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-extrabold"
            style={{ background: "#FF453A", color: "#fff" }}
            onClick={() => { if (window.confirm("Reset ustawień globalnych do domyślnych v30?")) reset.mutate(); }}>
            <RotateCcw size={15} /> Reset do domyślnych (Gate 0)
          </button>
        </>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (<><h2 className="pt-6 pb-2 text-[13px] font-extrabold tracking-wide" style={{ color: "var(--dim)" }}>{title}</h2>{children}</>);
}
function Label({ t, children }: { t: string; children: React.ReactNode }) {
  return <label className="block pt-3 text-[12px] font-bold">{t}{children}</label>;
}
function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)}
      className="flex w-full items-center justify-between pt-3 text-left text-[13px] font-bold">
      {label}
      <span className="rounded-full px-2.5 py-1 text-[11px] font-extrabold"
        style={{ background: value ? "#30D158" : "var(--border)", color: value ? "#fff" : "var(--text)" }}>
        {value ? "ON" : "OFF"}
      </span>
    </button>
  );
}
