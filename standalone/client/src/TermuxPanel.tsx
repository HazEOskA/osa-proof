// Panel Termux w CLI Agent (zatwierdzony przez Osę 21.12.2026):
// Termux sshd na S22 przez Tailscale, logowanie własnym kluczem panelu
// (Ed25519 generowany server-side; klucz hatch hosta nie istnieje
// w filesystemie privileged backendu — whoami FAIL 21.12.2026).
// Probe i SSH idą przez runtime proxy Tailscale (HTTP CONNECT) —
// bezpośrednie połączenie do adresu 100.x wracało connection refused
// mimo działającego sshd (diagnoza 21.12.2026). Najpierw read-only
// probe (CONNECT + banner SSH), potem komendy wyłącznie
// z twardej allowlisty, każda osobno za gate'em człowieka, wynik w logu
// i do zapieczętowania jako receipt. Bez hosta panel startuje GATED —
// konfigurację wpisuje Osa, zapisuje się server-side, sekretów tu nie ma.
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Play, Receipt, ShieldCheck, Smartphone, Terminal } from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { api, type ApiResponse } from "./api";
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();

type TermuxState = ApiResponse<typeof api, "getTermuxStatus">;
type LogEntry = TermuxState["log"][number];
type AllowlistCommand = "whoami" | "uname -a" | "df -h" | "free -m" | "uptime" | "ps";

const STATUS_STYLE: Record<TermuxState["status"], { label: string; color: string; border: string }> = {
  working: { label: "WORKING", color: "#34d399", border: "#065f46" },
  fail: { label: "FAIL", color: "#f87171", border: "#7f1d1d" },
  unknown: { label: "UNKNOWN", color: "#fbbf24", border: "#92400e" },
  gated: { label: "GATED", color: "#fbbf24", border: "#92400e" },
};

const SETUP_COMMANDS = `pkg install openssh
sshd
whoami
tailscale ip -4`;

function StatusPill({ status }: { status: TermuxState["status"] }) {
  const s = STATUS_STYLE[status];
  return (
    <span
      className="rounded-md border px-2 py-0.5 text-[11px] font-black tracking-widest"
      style={{ color: s.color, borderColor: s.border }}
    >
      {s.label}
    </span>
  );
}

export function TermuxPanel() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["termux"],
    queryFn: () => api.getTermuxStatus({}),
  });
  const data = query.data;

  const [host, setHost] = useState<string | null>(null);
  const [port, setPort] = useState<string | null>(null);
  const [user, setUser] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingCommand, setPendingCommand] = useState<AllowlistCommand | null>(null);
  const [lastResult, setLastResult] = useState<LogEntry | null>(null);
  const [sealedId, setSealedId] = useState<number | null>(null);
  const [pendingRotate, setPendingRotate] = useState(false);
  const [copied, setCopied] = useState("");

  const applyState = (state: TermuxState) => {
    qc.setQueryData(["termux"], state);
  };

  const save = useMutation({
    mutationFn: (args: { host: string; port: number; user: string }) =>
      api.saveTermuxConfig({ ...args, gateApproved: true }),
    onSuccess: (state) => {
      applyState(state);
      setHost(null);
      setPort(null);
      setUser(null);
      setFormError("");
      setNotice(
        state.configured
          ? "Konfiguracja zapisana server-side. Teraz Probe — CONNECT przez proxy Tailscale + banner SSH."
          : "Konfiguracja wyczyszczona. Panel wraca do GATED.",
      );
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Nie udało się zapisać konfiguracji."),
  });

  const probe = useMutation({
    mutationFn: () => api.probeTermux({ gateApproved: true }),
    onSuccess: (state) => {
      applyState(state);
      setNotice(state.statusDetail);
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Probe nie doszło do skutku."),
  });

  const run = useMutation({
    mutationFn: (command: AllowlistCommand) => api.runTermuxCommand({ command, gateApproved: true }),
    onSuccess: ({ result, state }) => {
      applyState(state);
      setLastResult(result);
      setSealedId(null);
      setPendingCommand(null);
      setNotice(
        result.ok
          ? `\`${result.command}\` przeszło przez SSH (${result.durationMs} ms). Wynik w logu — możesz zapieczętować jako receipt.`
          : (result.error ?? "Komenda nie przeszła."),
      );
    },
    onError: (e) => {
      setPendingCommand(null);
      setNotice(e instanceof Error ? e.message : "Komenda nie doszła do skutku.");
    },
  });

  const rotate = useMutation({
    mutationFn: () => api.rotateTermuxKey({ gateApproved: true }),
    onSuccess: (state) => {
      applyState(state);
      setPendingRotate(false);
      setLastResult(null);
      setNotice(
        "Nowy klucz panelu wygenerowany server-side. Dodaj jego klucz publiczny do authorized_keys w Termuxie (sekcja NA S22 W TERMUXIE) — stary klucz przestał działać po stronie panelu.",
      );
    },
    onError: (e) => {
      setPendingRotate(false);
      setNotice(e instanceof Error ? e.message : "Rotacja klucza nie doszła do skutku.");
    },
  });

  const seal = useMutation({
    mutationFn: (entry: LogEntry) =>
      api.createReceipt({
        title: `Termux S22 · ${entry.command}`,
        intent: "Wynik komendy read-only z allowlisty przez SSH do Termuxa na S22, wykonanej gate'em człowieka",
        payloadText: JSON.stringify({
          source: "termux-ssh-allowlist",
          host: entry.host,
          command: entry.command,
          ok: entry.ok,
          exitCode: entry.exitCode,
          output: entry.output,
          error: entry.error,
          durationMs: entry.durationMs,
          at: entry.at,
        }),
        gateApproved: true,
      }),
    onSuccess: ({ receipt }) => {
      setSealedId(receipt.id);
      void qc.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "Nie udało się zapieczętować receiptu."),
  });

  const submitConfig = (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const hostValue = (host ?? data.host).trim();
    const portValue = Number(port ?? String(data.port));
    const userValue = (user ?? data.user).trim();
    if (hostValue && !/^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(hostValue)) {
      setFormError("Host: adres Tailscale (100.x) albo nazwa MagicDNS — bez spacji, schematu i portu.");
      return;
    }
    if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
      setFormError("Port: liczba 1–65535 (Termux sshd domyślnie 8022).");
      return;
    }
    if (userValue && !/^[A-Za-z0-9._-]+$/.test(userValue)) {
      setFormError("User SSH: wynik `whoami` z Termuxa, bez spacji.");
      return;
    }
    setFormError("");
    save.mutate({ host: hostValue, port: portValue, user: userValue });
  };

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied("");
    }
  };

  if (query.isPending) {
    return (
      <div className="rounded-xl border border-cyan-900 bg-black/50 px-4 py-6 text-center font-bold text-slate-400">
        Ładuję panel Termux…
      </div>
    );
  }
  if (query.isError || !data) {
    return (
      <div className="rounded-xl border border-red-900 bg-black/50 px-4 py-5">
        <p className="font-extrabold text-red-300">Panel Termux niedostępny</p>
        <p className="pt-1 text-sm font-semibold text-slate-400">
          {query.error instanceof Error ? query.error.message : "Backend nie zwrócił statusu Termuxa."}
        </p>
        <button
          type="button"
          aria-label="Spróbuj ponownie załadować panel Termux"
          onClick={() => void query.refetch()}
          className="mt-3 rounded-full border border-cyan-700 px-4 py-2 text-sm font-extrabold text-cyan-300"
        >
          Spróbuj ponownie
        </button>
      </div>
    );
  }

  const busy = save.isPending || probe.isPending || run.isPending || rotate.isPending;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Smartphone size={20} className="text-cyan-300" aria-hidden />
        <h3 className="text-lg font-black text-cyan-300">Termux · S22 przez Tailscale</h3>
        <StatusPill status={data.status} />
        <span className="text-[11px] font-black tracking-widest text-slate-500">READ-ONLY</span>
      </div>
      <p className="pt-1.5 text-sm leading-snug font-semibold text-slate-400">
        sshd w Termuxie na Twoim S22, backend łączy się przez runtime proxy Tailscale
        (HTTP CONNECT) i loguje własnym kluczem panelu (osa-proof-termux, generowanym
        server-side). Najpierw probe (CONNECT + banner SSH,
        bez logowania), potem komendy wyłącznie z allowlisty,
        każda za Twoim gate'em. Żadnych komend zapisu, żadnego dowolnego shella.
      </p>
      <p className="pt-2 text-sm leading-snug font-bold text-slate-200" role="status">
        {data.statusDetail}
      </p>
      {data.checkedAt && (
        <p className="mono pt-1 text-[12px] text-slate-500">
          ostatnie probe: {new Date(data.checkedAt).toLocaleString("pl-PL")}
          {data.banner ? ` · ${data.banner}` : ""}
        </p>
      )}

      {/* Konfiguracja server-side */}
      <form onSubmit={submitConfig} className="mt-4 rounded-xl border border-cyan-900 bg-black/50 px-4 py-4">
        <p className="text-sm font-black tracking-wider text-cyan-200">POŁĄCZENIE (server-side)</p>
        <div className="grid gap-3 pt-3 sm:grid-cols-[minmax(0,1fr)_110px_minmax(0,1fr)]">
          <label className="block">
            <span className="text-[12px] font-extrabold text-slate-400">Host Tailscale</span>
            <input
              aria-label="Host Tailscale S22"
              value={host ?? data.host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="100.x.x.x albo telefon.tailXXXX.ts.net"
              {...FIELDS.saveTermuxConfig.host}
              autoComplete="off"
              autoCapitalize="none"
              className="mono mt-1 w-full rounded-xl border border-cyan-950 bg-black/70 px-3 py-2.5 text-[14px] text-cyan-100 outline-none placeholder:text-slate-600 focus:border-cyan-700"
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-extrabold text-slate-400">Port sshd</span>
            <input
              aria-label="Port sshd Termuxa"
              value={port ?? String(data.port)}
              onChange={(e) => setPort(e.target.value)}
              inputMode="numeric"
              {...FIELDS.saveTermuxConfig.port}
              autoComplete="off"
              className="mono mt-1 w-full rounded-xl border border-cyan-950 bg-black/70 px-3 py-2.5 text-[14px] text-cyan-100 outline-none placeholder:text-slate-600 focus:border-cyan-700"
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-extrabold text-slate-400">User (whoami)</span>
            <input
              aria-label="Użytkownik SSH Termuxa"
              value={user ?? data.user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="u0_a123"
              {...FIELDS.saveTermuxConfig.user}
              autoComplete="off"
              autoCapitalize="none"
              className="mono mt-1 w-full rounded-xl border border-cyan-950 bg-black/70 px-3 py-2.5 text-[14px] text-cyan-100 outline-none placeholder:text-slate-600 focus:border-cyan-700"
            />
          </label>
        </div>
        {formError && (
          <p className="pt-2 text-sm font-bold text-red-300" role="alert">
            {formError}
          </p>
        )}
        <div className="flex flex-wrap gap-2 pt-3.5">
          <button
            type="submit"
            aria-label="Zapisz konfigurację Termuxa gate człowieka"
            disabled={busy}
            className="rounded-full bg-cyan-400 px-5 py-2.5 text-sm font-extrabold text-black disabled:opacity-50"
          >
            {save.isPending ? "Zapisuję…" : "Zapisz konfigurację (gate)"}
          </button>
          <button
            type="button"
            aria-label="Probe CONNECT SSH do Termuxa gate człowieka"
            disabled={busy || !data.configured}
            onClick={() => probe.mutate()}
            className="rounded-full border border-cyan-600 px-5 py-2.5 text-sm font-extrabold text-cyan-300 disabled:opacity-40"
          >
            {probe.isPending ? "Probe w toku…" : "Probe CONNECT/SSH (gate)"}
          </button>
        </div>
        <p className="pt-2 text-[12px] leading-snug font-semibold text-slate-500">
          Host/port/user zapisują się tylko po stronie serwera tej przestrzeni. Klucz prywatny
          panelu też żyje wyłącznie server-side i nigdy nie trafia do klienta — przy SSH używa
          go backend, a Ty dodajesz tylko klucz publiczny do Termuxa.
        </p>
      </form>

      {/* Allowlista read-only */}
      <div className="mt-4 rounded-xl border border-cyan-900 bg-black/50 px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Terminal size={17} className="text-cyan-300" aria-hidden />
          <p className="text-sm font-black tracking-wider text-cyan-200">KOMENDY READ-ONLY · ALLOWLISTA</p>
          <StatusPill status={data.commandsStatus} />
        </div>
        <p className="pt-1.5 text-sm leading-snug font-semibold text-slate-400">{data.commandsDetail}</p>
        <div className="flex flex-wrap gap-2 pt-3">
          {data.allowlist.map((command) => (
            <button
              key={command}
              type="button"
              aria-label={`Komenda Termux ${command}`}
              aria-pressed={pendingCommand === command}
              disabled={busy || data.commandsStatus === "gated"}
              onClick={() => setPendingCommand(command as AllowlistCommand)}
              className="mono rounded-full border px-4 py-2 text-[13px] font-bold disabled:opacity-40"
              style={
                pendingCommand === command
                  ? { borderColor: "#22d3ee", color: "#67e8f9", background: "rgba(8,145,178,.16)" }
                  : { borderColor: "#164e63", color: "#e2e8f0" }
              }
            >
              {command}
            </button>
          ))}
        </div>

        {pendingCommand && (
          <div className="mt-3.5 rounded-xl border border-amber-800 bg-amber-950/30 px-4 py-3.5" role="alertdialog" aria-label="Gate człowieka komendy Termux">
            <p className="flex items-start gap-2 text-sm leading-snug font-bold text-amber-200">
              <ShieldCheck size={17} className="mt-0.5 shrink-0" aria-hidden />
              Gate człowieka: wykonać <span className="mono">`{pendingCommand}`</span> przez SSH na{" "}
              {data.user}@{data.host}:{data.port}? Komenda jest read-only z allowlisty, wynik trafi do logu panelu.
            </p>
            <div className="flex flex-wrap gap-2 pt-3">
              <button
                type="button"
                aria-label={`Zatwierdzam wykonanie komendy ${pendingCommand} na Termuxie`}
                disabled={run.isPending}
                onClick={() => run.mutate(pendingCommand)}
                className="flex items-center gap-1.5 rounded-full bg-amber-400 px-5 py-2.5 text-sm font-extrabold text-black disabled:opacity-50"
              >
                <Play size={15} aria-hidden />
                {run.isPending ? "Wykonuję…" : "Zatwierdzam — wykonaj"}
              </button>
              <button
                type="button"
                aria-label="Anuluj komendę Termux"
                disabled={run.isPending}
                onClick={() => setPendingCommand(null)}
                className="rounded-full border border-slate-600 px-5 py-2.5 text-sm font-extrabold text-slate-200 disabled:opacity-50"
              >
                Anuluj
              </button>
            </div>
          </div>
        )}

        {notice && (
          <p className="pt-3 text-sm leading-snug font-bold text-slate-200" role="status">
            {notice}
          </p>
        )}

        {lastResult && (
          <div className="mt-3 rounded-xl border border-cyan-950 bg-black/70 px-4 py-3">
            <p className="mono text-[13px] font-bold" style={{ color: lastResult.ok ? "#34d399" : "#f87171" }}>
              $ {lastResult.command} · {lastResult.ok ? "OK" : "FAIL"}
              {lastResult.exitCode !== null ? ` · exit ${lastResult.exitCode}` : ""} · {lastResult.durationMs} ms
            </p>
            {lastResult.output && (
              <pre className="mono max-h-56 overflow-auto pt-2 text-[12.5px] leading-relaxed break-words whitespace-pre-wrap text-slate-200">
                {lastResult.output}
              </pre>
            )}
            {lastResult.error && <p className="pt-2 text-sm font-bold text-red-300">{lastResult.error}</p>}
            <div className="flex flex-wrap items-center gap-2 pt-3">
              <button
                type="button"
                aria-label="Zapieczętuj wynik komendy Termux jako receipt gate człowieka"
                disabled={seal.isPending || sealedId !== null}
                onClick={() => seal.mutate(lastResult)}
                className="flex items-center gap-1.5 rounded-full border border-cyan-700 px-4 py-2 text-sm font-extrabold text-cyan-300 disabled:opacity-50"
              >
                <Receipt size={15} aria-hidden />
                {sealedId !== null
                  ? `Zapieczętowane · receipt #${sealedId}`
                  : seal.isPending
                    ? "Pieczętuję…"
                    : "Zapieczętuj wynik jako receipt (gate)"}
              </button>
            </div>
          </div>
        )}

        {data.log.length > 0 && (
          <div className="pt-4">
            <p className="text-[12px] font-black tracking-wider text-slate-500">LOG KOMEND (server-side)</p>
            <ul className="mono space-y-1 pt-2 text-[12.5px] text-slate-400">
              {data.log.map((entry, i) => (
                <li key={`${entry.at}-${i}`} className="flex flex-wrap gap-x-2">
                  <span style={{ color: entry.ok ? "#34d399" : "#f87171" }}>{entry.ok ? "OK" : "FAIL"}</span>
                  <span className="font-bold text-slate-200">{entry.command}</span>
                  <span>
                    {entry.host} · {new Date(entry.at).toLocaleString("pl-PL")} · {entry.durationMs} ms
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Instrukcja na telefonie */}
      <div className="mt-4 rounded-xl border border-cyan-900 bg-black/50 px-4 py-4">
        <p className="text-sm font-black tracking-wider text-cyan-200">NA S22 W TERMUXIE</p>
        <ol className="list-decimal space-y-1.5 pt-2 pl-5 text-sm leading-snug font-semibold text-slate-300">
          <li>Zainstaluj OpenSSH i uruchom sshd (port 8022):</li>
        </ol>
        <pre className="mono mt-2 overflow-x-auto rounded-xl border border-cyan-950 bg-black/70 px-4 py-3 text-[13px] leading-relaxed text-slate-100">
          {SETUP_COMMANDS}
        </pre>
        <button
          type="button"
          aria-label="Kopiuj komendy startowe Termuxa"
          onClick={() => void copyText("setup", SETUP_COMMANDS)}
          className="mt-2 flex items-center gap-1.5 rounded-full border border-cyan-800 px-3.5 py-1.5 text-[12px] font-extrabold text-cyan-300"
        >
          <Copy size={13} aria-hidden /> {copied === "setup" ? "Skopiowane" : "Kopiuj komendy"}
        </button>
        <ol className="list-decimal space-y-1.5 pt-3 pl-5 text-sm leading-snug font-semibold text-slate-300" start={2}>
          <li>
            Wpisz wyżej host z <span className="mono">tailscale ip -4</span> (albo nazwę MagicDNS),
            port 8022 i usera z <span className="mono">whoami</span>, zapisz i kliknij Probe.
          </li>
          <li>
            Dodaj klucz publiczny panelu (osa-proof-termux) do authorized_keys w Termuxie —
            to nim loguje się backend. Wcześniej dodany klucz hatch panelowi nie służy,
            możesz go usunąć z authorized_keys:
          </li>
        </ol>
        {data.publicKey ? (
          <>
            <pre className="mono mt-2 overflow-x-auto rounded-xl border border-cyan-950 bg-black/70 px-4 py-3 text-[12px] leading-relaxed break-all whitespace-pre-wrap text-slate-100">
              {`mkdir -p ~/.ssh && chmod 700 ~/.ssh\ngrep -qxF '${data.publicKey}' ~/.ssh/authorized_keys 2>/dev/null || echo '${data.publicKey}' >> ~/.ssh/authorized_keys\nchmod 600 ~/.ssh/authorized_keys; echo KEY_OK`}
            </pre>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                aria-label="Kopiuj klucz publiczny panelu Termux"
                onClick={() => void copyText("key", data.publicKey)}
                className="flex items-center gap-1.5 rounded-full border border-cyan-800 px-3.5 py-1.5 text-[12px] font-extrabold text-cyan-300"
              >
                <KeyRound size={13} aria-hidden /> {copied === "key" ? "Skopiowane" : "Kopiuj klucz publiczny"}
              </button>
              <button
                type="button"
                aria-label="Kopiuj komendę dodania klucza panelu do authorized_keys"
                onClick={() =>
                  void copyText(
                    "authkeys",
                    `mkdir -p ~/.ssh && chmod 700 ~/.ssh && grep -qxF '${data.publicKey}' ~/.ssh/authorized_keys 2>/dev/null || echo '${data.publicKey}' >> ~/.ssh/authorized_keys; chmod 600 ~/.ssh/authorized_keys; echo KEY_OK`,
                  )
                }
                className="flex items-center gap-1.5 rounded-full border border-cyan-800 px-3.5 py-1.5 text-[12px] font-extrabold text-cyan-300"
              >
                <Copy size={13} aria-hidden /> {copied === "authkeys" ? "Skopiowane" : "Kopiuj całą komendę"}
              </button>
              <button
                type="button"
                aria-label="Wygeneruj nowy klucz panelu Termux gate człowieka"
                disabled={busy}
                onClick={() => setPendingRotate(true)}
                className="flex items-center gap-1.5 rounded-full border border-amber-800 px-3.5 py-1.5 text-[12px] font-extrabold text-amber-300 disabled:opacity-40"
              >
                <KeyRound size={13} aria-hidden /> Nowy klucz panelu (gate)
              </button>
            </div>
            {pendingRotate && (
              <div className="mt-3 rounded-xl border border-amber-800 bg-amber-950/30 px-4 py-3.5" role="alertdialog" aria-label="Gate człowieka rotacji klucza panelu Termux">
                <p className="flex items-start gap-2 text-sm leading-snug font-bold text-amber-200">
                  <ShieldCheck size={17} className="mt-0.5 shrink-0" aria-hidden />
                  Gate człowieka: wygenerować nowy klucz panelu? Obecny przestanie działać
                  po stronie panelu — nowy klucz publiczny trzeba dodać do authorized_keys
                  w Termuxie przed kolejną komendą.
                </p>
                <div className="flex flex-wrap gap-2 pt-3">
                  <button
                    type="button"
                    aria-label="Zatwierdzam rotację klucza panelu Termux"
                    disabled={rotate.isPending}
                    onClick={() => rotate.mutate()}
                    className="rounded-full bg-amber-400 px-5 py-2.5 text-sm font-extrabold text-black disabled:opacity-50"
                  >
                    {rotate.isPending ? "Generuję…" : "Zatwierdzam — nowy klucz"}
                  </button>
                  <button
                    type="button"
                    aria-label="Anuluj rotację klucza panelu Termux"
                    disabled={rotate.isPending}
                    onClick={() => setPendingRotate(false)}
                    className="rounded-full border border-slate-600 px-5 py-2.5 text-sm font-extrabold text-slate-200 disabled:opacity-50"
                  >
                    Anuluj
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="pt-2 text-sm font-bold text-slate-400">
            GATED: klucz publiczny panelu widzi tylko właściciel przestrzeni.
          </p>
        )}
        <p className="pt-3 text-[12.5px] leading-snug font-semibold text-slate-500">
          Diagnoza 21.12.2026: probe przez runtime proxy Tailscale przeszło (banner
          SSH-2.0-OpenSSH_10.3, WORKING), a pierwsza komenda `whoami` padła, bo backend
          nie ma klucza prywatnego hatch z maszyny agenta — inny filesystem. Dlatego
          panel ma teraz własną parę kluczy Ed25519 generowaną server-side: prywatny
          wyłącznie w backendzie, publiczny dodajesz wyżej do Termuxa. Żywy dowód to
          `whoami` po dodaniu klucza; jak padnie, komunikat rozróżni przyczynę: proxy
          niedostępne / CONNECT odrzucony / brak bannera SSH / permission denied,
          bez udawanego PASS.
        </p>
      </div>
    </div>
  );
}
