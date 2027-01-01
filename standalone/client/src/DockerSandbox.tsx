// Docker Sandbox (v33) — panel karty w Podpinkach + CodeSpace live.
// Kreator laika: 1) agent 2) username+PAT (wkleja tylko Osa w apce,
// pole password, nigdy czat/log) 3) test API -> receipt.
// Kredyt i zużycie UNKNOWN bez dowodu API (kwoty nie pokazujemy, v49). Sesja 1h z licznikiem,
// Start/Stop/Komenda 0, exec z receiptem. Sekcje panelu Docker:
// Sandboxes/Schedules/Triggers/Kits/MCP/Secrets/Policies.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Container, FlaskConical, MessageSquareText, Play, Plug, Square, Terminal, Unplug } from "lucide-react";
import { api } from "./api";
import { startAgentCommand } from "./connectAgent";

function color(s: string): string {
  if (s === "CONNECTED" || s === "PASS") return "#30D158";
  if (s === "GATED" || s === "UNKNOWN") return "#FF9F0A";
  if (s === "FAIL") return "#FF453A";
  return "#8E8E93";
}
function mmss(sec: number): string {
  const m = Math.floor(sec / 60); const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Wspólna linia kredytu (v49): jedna kopia tekstu dla panelu i widoku
 *  Sandbox. Kwota UNKNOWN — brak dowodu API, nie zgadujemy. */
export function DockerCreditLine({ detail }: { detail?: string }) {
  return (
    <>
      <span>Kredyt: <b>UNKNOWN</b> · zużycie: <b>UNKNOWN</b> (brak dowodu API)</span>
      {detail ? <div className="text-xs opacity-60">{detail}</div> : null}
    </>
  );
}

export function DockerSandboxPanel({ mode, onOpenSandbox, onOpenChat }: { mode: "connect" | "codespace" | "connect-compact"; onOpenSandbox?: () => void; onOpenChat?: () => void }) {
  const qc = useQueryClient();
  const state = useQuery({
    queryKey: ["dockerSandbox"],
    queryFn: () => api.dockerSandboxState({}),
    refetchInterval: 30_000,
  });
  const d = state.data;
  const [username, setUsername] = useState("");
  const [secret, setSecret] = useState("");
  const [agent, setAgent] = useState("shell");
  const [command, setCommand] = useState("echo osa-docker-live && uname -a");
  const [ghToken, setGhToken] = useState("");
  const [signKey, setSignKey] = useState("");
  const [notice, setNotice] = useState("");
  const [tick, setTick] = useState(0);
  const [agentBusy, setAgentBusy] = useState(false);

  useEffect(() => { if (d?.agent) setAgent(d.agent); }, [d?.agent]);
  useEffect(() => {
    if (!d?.session) return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [d?.session?.id]);
  void tick;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["dockerSandbox"] });
    qc.invalidateQueries({ queryKey: ["connectGate"] });
  };
  const onResult = (r: { detail: string; receiptHash: string }) => {
    setNotice(`${r.detail} Receipt #${r.receiptHash.slice(0, 12)}`);
    invalidate();
  };
  const onError = (e: unknown) =>
    setNotice(`UNKNOWN: ${e instanceof Error ? e.message : String(e)}`);
  const connect = useMutation({
    mutationFn: () => api.dockerSandboxConnect({
      username: username.trim(), secret: secret.trim(),
      agent: agent as never, gateApproved: true,
    }),
    onSuccess: (r) => { setSecret(""); onResult(r); },
    onError,
  });
  const test = useMutation({
    mutationFn: () => api.dockerSandboxTest({ gateApproved: true }),
    onSuccess: onResult, onError,
  });
  const disconnect = useMutation({
    mutationFn: () => api.dockerSandboxDisconnect({ gateApproved: true }),
    onSuccess: onResult, onError,
  });
  const setAgentMut = useMutation({
    mutationFn: (a: string) => api.dockerSandboxSetAgent({ agent: a as never, gateApproved: true }),
    onSuccess: onResult, onError,
  });
  const start = useMutation({
    mutationFn: () => api.dockerSandboxSessionStart({ agent: agent as never, gateApproved: true }),
    onSuccess: onResult, onError,
  });
  const stop = useMutation({
    mutationFn: () => api.dockerSandboxSessionStop({ gateApproved: true }),
    onSuccess: onResult, onError,
  });
  const exec = useMutation({
    mutationFn: () => api.dockerSandboxExec({ command: command.trim(), gateApproved: true }),
    onSuccess: (r) => {
      setNotice(`${r.status} exit=${r.exitCode ?? "—"} ${r.durationMs} ms · receipt #${r.receiptHash.slice(0, 12)} — ${r.detail}`);
      invalidate();
    },
    onError,
  });
  const saveSecret = useMutation({
    mutationFn: (args: { kind: "github-token" | "signing-key"; value: string }) =>
      api.dockerSandboxSetSecret({ ...args, gateApproved: true }),
    onSuccess: (r) => {
      setGhToken(""); setSignKey("");
      setNotice(`${r.kind}: ${r.set ? `ustawiony (fingerprint ${r.fingerprint})` : "usunięty"} · receipt #${r.receiptHash.slice(0, 12)}`);
      invalidate();
    },
    onError,
  });

  const remaining = d?.session
    ? Math.max(0, Math.floor((Date.parse(d.session.expiresAt) - Date.now()) / 1000))
    : null;
  const busy = connect.isPending || test.isPending || start.isPending
    || stop.isPending || exec.isPending || disconnect.isPending;

  return (
    <div className="rounded-2xl border border-sky-400/30 bg-sky-400/5 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 font-semibold">
            <Container size={18} /> Docker Sandbox
          </div>
          <div className="text-sm opacity-70">
            CodeSpace live w chmurze Docker · micro compute · sesja stop po 1h
          </div>
        </div>
        <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold"
          style={{ color: color(d?.status ?? "UNKNOWN"), border: `1px solid ${color(d?.status ?? "UNKNOWN")}` }}>
          {d?.statusPl ?? "UNKNOWN"}
        </span>
      </div>

      <div className="mt-2 text-sm">{d?.detail ?? "Ładuję status…"}</div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          className="flex items-center gap-1.5 rounded-full bg-violet-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          disabled={agentBusy}
          onClick={async () => {
            setAgentBusy(true);
            try { await startAgentCommand("docker-sandbox", onOpenChat); }
            catch (e) { setNotice(`UNKNOWN: polecenie dla agenta padło (${e instanceof Error ? e.message : String(e)})`); }
            finally { setAgentBusy(false); }
          }}>
          <MessageSquareText size={16} /> {agentBusy ? "Przygotowuję…" : "Polecenie dla agenta"}
        </button>
      </div>
      <div className="mt-1 text-xs opacity-60">
        Kopiuje ludzkie polecenie PL i otwiera czat z Gate 0. Token PAT wklejasz tylko tutaj, w apce — nigdy w czacie, nigdy surowy JSON.
      </div>
      {onOpenSandbox && (
        <button className="mt-2 flex items-center gap-1.5 rounded-full bg-sky-500 px-4 py-2 text-sm font-semibold text-black"
          onClick={onOpenSandbox}>
          <Container size={16} /> Otwórz widok Sandbox
        </button>
      )}
      {d && (
        <div className="mt-1 text-xs opacity-50">
          Źródło: {d.source} · {new Date(d.updatedAt).toLocaleString("pl-PL")}
        </div>
      )}
      <div className="mt-2 rounded-xl bg-black/30 p-3 text-sm">
        <DockerCreditLine detail={d?.creditDetail} />
      </div>

      {/* Kreator laika */}
      <div className="mt-3 grid gap-2">
        <label className="text-sm">
          1. Agent sandboxa
          <select className="mt-1 w-full rounded-xl border border-white/15 bg-neutral-900 p-2.5"
            value={agent}
            onChange={(e) => { setAgent(e.target.value); if (d?.tokenSet) setAgentMut.mutate(e.target.value); }}>
            {(d?.agents ?? ["shell"]).map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </label>
        <div className="text-xs opacity-50">Kit: oci://docker.io/sbx/{agent}:latest</div>
        {!d?.tokenSet && (
          <>
            <label className="text-sm">
              2. Nazwa użytkownika Docker Hub
              <input className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 p-2.5"
                value={username} onChange={(e) => setUsername(e.target.value)}
                autoComplete="username" placeholder="np. twoj-login" />
            </label>
            <label className="text-sm">
              3. Token PAT (scope: Allow Cloud Sandboxes access / sandbox:use)
              <input type="password" className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 p-2.5"
                value={secret} onChange={(e) => setSecret(e.target.value)}
                autoComplete="off" placeholder="Wklej tylko tutaj, w apce — nigdy w czacie" />
            </label>
            <div className="text-xs opacity-60">
              PAT tworzysz w Docker Hub → Account settings → Personal access tokens.
              Token zapisuje się tylko w tej apce i znika z pola po teście.
            </div>
          </>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {!d?.tokenSet ? (
          <button disabled={busy || !secret.trim()}
            className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
            onClick={() => { if (confirm("Podłączyć Docker Sandbox i zrobić prawdziwy test API?")) connect.mutate(); }}>
            <Plug size={16} /> Podłącz
          </button>
        ) : (
          <>
            <button disabled={busy}
              className="flex items-center gap-1.5 rounded-full border border-white/20 px-4 py-2 text-sm disabled:opacity-40"
              onClick={() => { if (confirm("Testować Docker Sandbox prawdziwym wywołaniem API?")) test.mutate(); }}>
              <FlaskConical size={16} /> Testuj
            </button>
            <button disabled={busy}
              className="flex items-center gap-1.5 rounded-full border border-red-400/40 px-4 py-2 text-sm text-red-300 disabled:opacity-40"
              onClick={() => { if (confirm("Odłączyć Docker Sandbox? Sesja zostanie zatrzymana, PAT usunięty z apki.")) disconnect.mutate(); }}>
              <Unplug size={16} /> Odłącz
            </button>
          </>
        )}
      </div>

      {/* Sesja + exec (CodeSpace live). W widoku Sandbox terminal jest
          kanoniczny, więc panel connect-compact nie dubluje formularza. */}
      {mode !== "connect-compact" && (
      <div className="mt-4 border-t border-white/10 pt-3">
        <div className="font-semibold">Sesja CodeSpace live</div>
        {d?.session ? (
          <div className="mt-1 text-sm">
            {d.session.id} · agent {d.session.agent} · status {d.session.status}
            <div className="text-xs opacity-60">
              Start {new Date(d.session.startedAt).toLocaleString("pl-PL")} ·
              stop po 1h: {new Date(d.session.expiresAt).toLocaleString("pl-PL")} ·
              zostało <b>{remaining !== null ? mmss(remaining) : "—"}</b>
            </div>
          </div>
        ) : (
          <div className="mt-1 text-sm opacity-70">
            Brak aktywnej sesji. {d?.tokenSet ? "Kliknij Start sesji." : "Najpierw Podłącz token powyżej — bez niego GATED, zero udawania."}
          </div>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          <button disabled={busy || !d?.tokenSet || Boolean(d?.session)}
            className="flex items-center gap-1.5 rounded-full bg-sky-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
            onClick={() => { if (confirm(`Start sesji ${agent} (micro, stop po 1h, kredyt UNKNOWN)?`)) start.mutate(); }}>
            <Play size={16} /> Start sesji
          </button>
          <button disabled={busy || !d?.session}
            className="flex items-center gap-1.5 rounded-full border border-red-400/40 px-4 py-2 text-sm text-red-300 disabled:opacity-40"
            onClick={() => { if (confirm("Komenda 0: zatrzymać sesję teraz?")) stop.mutate(); }}>
            <Square size={16} /> Stop / Komenda 0
          </button>
        </div>
        <label className="mt-3 block text-sm">
          Komenda w sandboxie (izolacja, receipt z hashem i exit code)
          <input className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 p-2.5 font-mono text-sm"
            value={command} onChange={(e) => setCommand(e.target.value)} />
        </label>
        <button disabled={busy || !command.trim()}
          className="mt-2 flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
          onClick={() => { if (confirm("Wykonać komendę w Docker Sandbox?")) exec.mutate(); }}>
          <Terminal size={16} /> Wykonaj
        </button>
        {(d?.execs ?? []).slice(0, 5).map((e) => (
          <div key={e.id} className="mt-2 rounded-xl bg-black/40 p-3 font-mono text-xs">
            <div style={{ color: color(e.exitCode === 0 ? "PASS" : "FAIL") }}>
              {e.id} · exit={e.exitCode ?? "—"} · {e.durationMs} ms · #{e.hash.slice(0, 12)} · {new Date(e.at).toLocaleString("pl-PL")}
            </div>
            <div className="opacity-70">$ {e.command}</div>
            {e.stdout && <pre className="whitespace-pre-wrap break-words">{e.stdout}</pre>}
            {e.stderr && <pre className="whitespace-pre-wrap break-words text-red-300">{e.stderr}</pre>}
          </div>
        ))}
      </div>

      )}
      {/* Sekcje panelu Docker drugiego rzędu */}
      <div className="mt-4 grid gap-2 border-t border-white/10 pt-3">
        {(d?.sections ?? []).map((s) => (
          <div key={s.id} className="flex items-start justify-between gap-3 text-sm">
            <div>
              <b>{s.name}</b>
              <div className="text-xs opacity-60">{s.detail}</div>
              <div className="text-[11px] opacity-40">Źródło: {s.source} · {new Date(s.updatedAt).toLocaleString("pl-PL")}</div>
            </div>
            <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold"
              style={{ color: color(s.status), border: `1px solid ${color(s.status)}` }}>
              {s.status === "CONNECTED" ? "POŁĄCZONE" : s.status === "NOT_CONNECTED" ? "NIE" : s.status}
            </span>
          </div>
        ))}
      </div>

      {/* Secrets drugiego rzędu */}
      <div className="mt-3 grid gap-2">
        <label className="text-sm">
          GitHub token {d?.secrets.githubTokenSet ? `(ustawiony, fingerprint ${d.secrets.githubFingerprint})` : "(brak)"}
          <input type="password" className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 p-2.5"
            value={ghToken} onChange={(e) => setGhToken(e.target.value)} autoComplete="off"
            placeholder="Wkleja tylko Osa w apce" />
        </label>
        <button disabled={busy || !ghToken.trim()}
          className="rounded-full border border-white/20 px-4 py-2 text-sm disabled:opacity-40"
          onClick={() => saveSecret.mutate({ kind: "github-token", value: ghToken.trim() })}>
          Zapisz GitHub token
        </button>
        <label className="text-sm">
          Signing key {d?.secrets.signingKeySet ? `(ustawiony, fingerprint ${d.secrets.signingFingerprint})` : "(brak)"}
          <input type="password" className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 p-2.5"
            value={signKey} onChange={(e) => setSignKey(e.target.value)} autoComplete="off"
            placeholder="Wkleja tylko Osa w apce" />
        </label>
        <button disabled={busy || !signKey.trim()}
          className="rounded-full border border-white/20 px-4 py-2 text-sm disabled:opacity-40"
          onClick={() => saveSecret.mutate({ kind: "signing-key", value: signKey.trim() })}>
          Zapisz signing key
        </button>
      </div>

      {notice && <div className="mt-3 rounded-xl bg-black/40 p-3 text-sm">{notice}</div>}
      {(d?.receipts ?? []).length > 0 && (
        <div className="mt-3 text-xs opacity-60">
          {(d?.receipts ?? []).slice(0, 5).map((r) => (
            <div key={r.id}>{r.id} · {r.action} → {r.result} · {new Date(r.at).toLocaleString("pl-PL")} · #{r.hash.slice(0, 12)}</div>
          ))}
        </div>
      )}
      {mode === "codespace" && (
        <div className="mt-2 text-xs opacity-50">
          Worker PC zostaje osobną drogą; Docker Sandbox to chmura Docker (kredyt UNKNOWN bez dowodu API).
        </div>
      )}
    </div>
  );
}
