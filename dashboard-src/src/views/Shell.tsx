import NvidiaModels from "./NvidiaModels";
import { NVIDIA_RESOURCES } from "../lib/nvidia";
import DeliveryLab from "./DeliveryLab";
import JeversonChat from "./JeversonChat";
import OsaHelpDock from "./OsaHelpDock";
import Web3 from "./Web3";
import { useWeb3Data, type Web3Page } from "../data/web3";
import { useEffect, useState } from "react";
import { SocialLoginScreen, useSocialAuthStatus } from "./SocialLogin";
import { useOsa, type ViewId } from "../ctx";
import { HOME_ITEM, NAV, type NavItem } from "../nav";
import { ICON } from "../brand/icons";
import { Icon, Logo, Mono, Status, Empty, ThemeSwitch, OsaIcon } from "../ui/primitives";
import Palette from "./Palette";
import AccountControl from "./AccountControl";
import Home from "./Home";
import World from "./World";
import ControlPlane from "./ControlPlane";
import Missions from "./Missions";
import { pendingMissions } from "../data/projection";
import Trace from "./Trace";
import Proofs from "./Proofs";
import BuildWorkspace from "./BuildWorkspace";
import { BUILD_LABELS, type BuildPage } from "../build";
import Replay from "./Replay";
import Intelligence from "./Intelligence";
import { OPS_VIEWS } from "./Ops";
import { CONTROL_VIEWS } from "./Control";

const TITLES: Record<string, string> = { "nvidia:models": "NVIDIA · Modele", home: "Strona główna", "delivery-lab": "Laboratorium wdrożeń", "jeverson-chat": "Czat floty agentów", world: "Świat wiedzy", missions: "Misje", trace: "Śledzenie", proofs: "Dowody", replay: "Odtwarzanie" };

function NavList({ compact, onPick }: { compact: boolean; onPick?: () => void }) {
  const { view, go } = useOsa();
  const [closed, setClosed] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem("osa.nav.closed") ?? "[]")); } catch { return new Set(); }
  });
  const toggle = (t: string) => setClosed((c) => { const n = new Set(c); n.has(t) ? n.delete(t) : n.add(t); try { localStorage.setItem("osa.nav.closed", JSON.stringify([...n])); } catch { /* storage unavailable */ } return n; });
  const firstFor = new Map<string, string>(); for (const it of [HOME_ITEM, ...NAV.flatMap((g) => g.items)]) if (it.built && !firstFor.has(it.view)) firstFor.set(it.view, it.label);
  const item = (it: NavItem, k: string) => {
    const active = it.view === view && it.built && firstFor.get(view) === it.label;
    return (
      <button key={k} onClick={() => { go(it.view); onPick?.(); }} title={compact ? it.label : it.built ? undefined : `${it.label} · jeszcze niedostępne`} aria-current={active ? "page" : undefined}
        className={`osa-nav-item focus-ring group relative flex w-full items-center gap-3 rounded-md text-left text-[13.5px] ${compact ? "tap justify-center px-0" : "h-10 px-2.5"} ${active ? "is-active bg-raise text-fg sel-mark" : it.built ? "text-fg/85 hover:bg-raise/60 hover:text-fg" : "text-dim hover:bg-raise/40"}`}>
        <OsaIcon src={it.icon} size={compact ? 28 : 24} className={`osa-nav-icon ${it.built ? "" : "opacity-80"}`} />
        {!compact && <><span className="flex-1 truncate">{it.label}</span>{!it.built && <span className="text-[9px] font-medium uppercase tracking-[.14em] text-dim/70">wkrótce</span>}</>}
      </button>
    );
  };
  return (
    <nav className="flex-1 overflow-y-auto px-2 pb-4 pt-2" aria-label="Primary">
      {item(HOME_ITEM, "home")}
      <div className="mt-3">
        <button type="button" onClick={() => toggle("NVIDIA")} aria-expanded={compact || !closed.has("NVIDIA")} className="focus-ring label flex h-7 w-full items-center gap-2 rounded px-2.5" title="NVIDIA"><span className="flex-1 text-left">{compact ? "NV" : "NVIDIA"}</span><span>▾</span></button>
        {(compact || !closed.has("NVIDIA")) && <>
          {item({ label: "Modele", view: "nvidia:models", built: true, icon: ICON.minions }, "nvidia-models")}
          {NVIDIA_RESOURCES.filter(r => r.id !== "models").map(r => <a key={r.id} href={r.url} target="_blank" rel="noopener noreferrer" title={r.label} className={`osa-nav-item focus-ring flex items-center gap-3 rounded-md text-[13.5px] text-fg/85 hover:bg-raise ${compact ? "tap justify-center" : "h-10 px-2.5"}`}><OsaIcon src={ICON.tools} size={compact ? 28 : 24} className="osa-nav-icon" />{!compact && <><span className="flex-1">{r.label}</span><span aria-hidden="true">↗</span></>}</a>)}
        </>}
      </div>
      {NAV.map((g) => {
        const shut = !compact && closed.has(g.title);
        const hasActive = g.items.some((it) => it.view === view && it.built && firstFor.get(view) === it.label);
        return (
          <div key={g.title} className="mt-3">
            {compact ? <div className="mx-3 mb-1 h-px bg-line" /> : (
              <button type="button" onClick={() => toggle(g.title)} aria-expanded={!shut} className="focus-ring label flex h-7 w-full items-center gap-2 rounded px-2.5 hover:text-fg">
                <span className="flex-1 text-left">{g.title}</span>
                {shut && hasActive && <span className="h-1.5 w-1.5 rounded-full bg-brand" />}
                <span className="text-[10px] transition-transform" style={{ transform: shut ? "rotate(-90deg)" : "none" }}>▾</span>
              </button>
            )}
            {!shut && g.items.map((it, i) => item(it, `${g.title}${i}`))}
          </div>
        );
      })}
      <div className="mt-3">
        {compact ? <div className="mx-3 mb-1 h-px bg-line" /> : <div className="label flex h-7 items-center px-2.5">DOKUMENTACJA</div>}
        {/* Static documentation published next to the dashboard by scripts/build-dashboard.cjs. */}
        <a href="/docs" title={compact ? "Docs" : undefined}
          className={`osa-nav-item focus-ring flex w-full items-center gap-3 rounded-md text-left text-[13.5px] text-fg/85 hover:bg-raise/60 hover:text-fg ${compact ? "tap justify-center px-0" : "h-10 px-2.5"}`}>
          <OsaIcon src={ICON.knowledge} size={compact ? 28 : 24} className="osa-nav-icon" />
          {!compact && <span className="flex-1 truncate">Docs</span>}
        </a>
      </div>
    </nav>
  );
}

function LiveRail() {
  const { data, runId, source } = useOsa();
  const run = data.runs.find((r) => r.run_id === runId) ?? data.runs[0];
  const [open, setOpen] = useState<number | null>(null);
  if (source.kind !== "LIVE") return <aside className="hidden w-[210px] shrink-0 border-l border-line bg-ink p-4 text-[11px] text-dim xl:block" aria-label="Live system rail">Stan wykonania niepotwierdzony. {source.detail}</aside>;
  if (!run) return null;
  return (
    <aside className="hidden w-[210px] shrink-0 flex-col border-l border-line bg-ink xl:flex" aria-label="Live system rail">
      <div className="flex min-h-[72px] min-w-0 flex-col items-start justify-center gap-2 overflow-hidden border-b border-line px-3 py-2"><span className="label">Zdarzenia systemowe</span><Status v={run.verdict} /></div>
      <div className="mono border-b border-line px-3 py-1.5 text-[10px] text-dim">{run.proof.mission_id} · order by sequence (events carry no timestamps)</div>
      <ol className="flex-1 overflow-y-auto py-1">
        {run.events.map((e) => (
          <li key={e.event_id}>
            <button onClick={() => setOpen(open === e.sequence ? null : e.sequence)} className="focus-ring w-full px-3 py-1.5 text-left hover:bg-raise/50">
              <div className="mono text-[10px] text-dim">#{String(e.sequence).padStart(2, "0")}{e.agent_id ? ` · ${e.agent_id}` : ""}</div>
              <div className={`mono text-[11px] ${e.type.includes("FAILED") ? "text-bad" : e.type.includes("VERIFIED") || e.type === "VERIFICATION_PASSED" ? "text-ok" : "text-fg"}`}>{e.type}</div>
              {open === e.sequence && <pre className="mono mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-panel p-2 text-[10px] text-dim">{JSON.stringify(e.payload, null, 1)}</pre>}
            </button>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function ShellContent({ palette, closePalette }: { palette: boolean; closePalette: () => void }) {
  const { view, data, source, openPalette } = useOsa();
  const web3 = useWeb3Data();
  const [drawer, setDrawer] = useState(false);
  // Chat is the entry. The framework shell stays underneath and opens from the chat.
  if (view === "jeverson-chat") return <><div className="h-[100dvh] min-h-0 min-w-0 overflow-hidden bg-void"><JeversonChat /></div><OsaHelpDock /></>;
  let body;
  const v: ViewId = view;
  if (v === "nvidia:models") body = <NvidiaModels />;
  else if (v === "delivery-lab") body = <DeliveryLab />;
  else if (v === "home") body = <Home />;
  else if (v === "world") body = <World />;
  else if (v === "control-plane") body = <ControlPlane />;
  else if (v === "missions" && data.missions.length) body = <><section className="mx-auto max-w-4xl p-6">{pendingMissions(data).map(m=>{const team=data.teams?.find(t=>t.team_id===m.team_id&&t.version===m.team_version&&t.organization_id===m.organization_id&&t.project_id===m.project_id);return <article key={m.mission_id} className="mb-3 rounded-lg border border-line p-4"><div className="flex items-center gap-3"><strong>{m.mission_id}</strong><Status v={data.missionStates?.[m.mission_id]??"UNKNOWN"}/></div><p className="my-2">{m.objective}</p><p className="text-xs text-dim">Team Graph {m.team_id} · v{m.team_version} · {team?.agents.map(a=>a.role).join(" → ") || "role niepotwierdzone"}</p><p className="text-xs text-dim">Brak zapisanego wyniku i ProofReceipt.</p></article>})}</section>{data.runs.length>0&&<Missions/>}</>;
  else if (!data.runs.length && ["missions", "trace", "proofs", "replay", "ops:timeline"].includes(v)) body = <Empty title="BRAK WYKONAŃ" body={source.kind === "LIVE" ? "Brak zapisanych wykonań w dostępnym zakresie." : "Nie można potwierdzić stanu misji. Sprawdź połączenie z API."} />;
  else if (v === "missions") body = <Missions />;
  else if (v === "trace") body = <Trace />;
  else if (v === "proofs") body = <Proofs />;
  else if (v === "replay") body = <Replay />;
  else if (v.startsWith("web3:")) body = <Web3 page={v.slice(5) as Web3Page} />;
  else if (v.startsWith("build:")) body = <BuildWorkspace page={v.slice(6) as BuildPage} />;
  else if (v.startsWith("intel:")) body = <Intelligence id={v.slice(6)} />;
  else if (v.startsWith("ops:") && (OPS_VIEWS[v.slice(4)] || CONTROL_VIEWS[v.slice(4)])) { const View = OPS_VIEWS[v.slice(4)] ?? CONTROL_VIEWS[v.slice(4)]; body = <View />; }
  else {
    const name = v.replace("pending:", "");
    body = <Empty title={`${name.toUpperCase()} · W PRZYGOTOWANIU`} body={`${name} nie ma jeszcze gotowego widoku ani danych z API OSA Proof. Nie pokazujemy fikcyjnych wyników.`} steps={["Świat wiedzy", "Misje", "Śledzenie", "Dowody", "Odtwarzanie"].map((s) => `${s} is live`)} />;
  }
  const title = v.startsWith("web3:") ? `Web3 · ${v.slice(5)}` : v.startsWith("build:") ? BUILD_LABELS[v.slice(6) as BuildPage] : v.startsWith("intel:") ? `Intelligence · ${v.slice(6)}` : v.startsWith("ops:") ? v.slice(4) : TITLES[v] ?? v.replace("pending:", "");
  return (
    <div className="flex h-[100dvh] bg-void">
      <aside className="osa-sidebar hidden w-[252px] shrink-0 flex-col border-r border-line bg-ink lg:flex">
        <SidebarTop />
        <NavList compact={false} />
      </aside>
      <aside className="osa-sidebar hidden w-[64px] shrink-0 flex-col border-r border-line bg-ink md:flex lg:hidden">
        <div className="grid h-16 place-items-center border-b border-line"><Logo size={30} /></div>
        <NavList compact />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-ink px-3 md:px-5">
          <button className="focus-ring tap grid w-11 place-items-center text-dim md:hidden" aria-label="Otwórz nawigację" onClick={() => setDrawer(true)}><Icon d="M4 7h16M4 12h16M4 17h16" className="h-5 w-5" /></button>
          <h1 className="text-[13px] font-bold uppercase tracking-[.14em]">{title}</h1>
          <button onClick={openPalette} className="focus-ring tap glass ml-auto flex max-w-[380px] flex-1 items-center gap-2 rounded-md px-3 text-left text-[13px] text-dim hover:text-dim md:ml-6 md:mr-auto">
            <Icon d="M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.5-4.5" /><span className="hidden flex-1 truncate sm:inline">Szukaj agentów, misji i dowodów…</span><span className="flex-1 sm:hidden">Szukaj</span><kbd className="mono hidden rounded border border-line px-1.5 text-[10px] sm:inline">Ctrl K</kbd>
          </button>
          <div className="hidden md:block"><ThemeSwitch /></div><AccountControl />
          <div className="hidden text-right lg:block">{v.startsWith("web3:") ? <><span className="mono text-[10px] text-dim">{web3.status ? "WEB3 · READ ONLY" : "WEB3 · UNKNOWN"}</span><div className="mono text-[10px] text-dim">OSA API · chain assurance: RPC_VALIDATED</div></> : <><Status v={source.kind} /><div className="mono max-w-[240px] truncate text-[10px] text-dim">{source.detail}</div></>}</div>
        </header>
        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-y-auto" key={v}><div className="reveal h-full">{body}</div></main>
          {!v.startsWith("nvidia:") && !v.startsWith("build:") && !v.startsWith("web3:") && <LiveRail />}
        </div>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Nawigacja">
          <div className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} />
          <div className="slide-in absolute inset-y-0 left-0 flex w-[84vw] max-w-[320px] flex-col border-r border-line bg-ink">
            <SidebarTop />
            <div className="mx-3 mb-3 flex flex-col gap-2"><button onClick={() => { setDrawer(false); openPalette(); }} className="focus-ring tap glass rounded-md px-3 text-left text-[13px] text-dim">Szukaj / polecenia</button><ThemeSwitch /></div>
            <NavList compact={false} onPick={() => setDrawer(false)} />
          </div>
        </div>
      )}
      {palette && <Palette onClose={closePalette} />}
      <OsaHelpDock />
    </div>
  );
}

function SidebarTop() {
  const { data, view } = useOsa();
  const web3 = useWeb3Data();
  const scope = view.startsWith("web3:") ? { organization_id: web3.mission?.record.mission.organization_id ?? web3.status?.organization_id ?? "UNKNOWN", project_id: web3.mission?.record.mission.project_id ?? web3.status?.defaultProject ?? "UNKNOWN" } : data.team;
  return (
    <div className="border-b border-line p-3">
      <div className="mb-3 flex items-center gap-3"><Logo size={48} /><div className="leading-tight"><div className="font-display text-[13px] text-hero">OSA</div><div className="font-display text-[9px] text-dim">SYSTEM AGENTÓW</div></div></div>
      <div className="glass rounded-md px-2.5 py-1.5"><div className="label">Środowisko pracy</div><Mono className="text-[12px]">{scope.organization_id} / {scope.project_id}</Mono></div>
    </div>
  );
}

function SocialEntryGate({children}:{children:React.ReactNode}) {
  const {status} = useSocialAuthStatus();
  const [authMode,setAuthMode] = useState<"open"|"session"|null>(null);
  const [sessionChecked,setSessionChecked] = useState(false);
  const [hasSession,setHasSession] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    Promise.all([
      fetch("/api/build/status",{signal:controller.signal,credentials:"same-origin",cache:"no-store"}),
      fetch("/api/session",{signal:controller.signal,credentials:"same-origin",cache:"no-store"}),
    ]).then(async ([mode,session])=>{
      const config = mode.ok?await mode.json() as {auth_mode?:"open"|"session"}:null;
      if(!controller.signal.aborted){
        setAuthMode(config?.auth_mode??"open");
        setHasSession(session.ok);
        setSessionChecked(true);
      }
    }).catch(()=>{if(!controller.signal.aborted){setAuthMode("open");setSessionChecked(true);}});
    return ()=>controller.abort();
  },[]);
  if(authMode===null || !sessionChecked) return <div className="grid h-[100dvh] place-items-center bg-void text-sm text-dim" role="status">Sprawdzanie sesji OSA…</div>;
  if(authMode==="session" && !hasSession) return <SocialLoginScreen status={status}/>;
  return <>{children}</>;
}
export default function Shell(props:{palette:boolean;closePalette:()=>void}) {
  return <SocialEntryGate><ShellContent {...props}/></SocialEntryGate>;
}
