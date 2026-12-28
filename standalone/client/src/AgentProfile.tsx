// Profil agenta 1:1 jak screen Muse (25.12.2026): ciemne tło, X,
// udostępnianie, duży okrągły awatar z ołówkiem, nazwa + szary status
// aktywności z prawdziwego runtime'u, piguła 5 zakładek, Aktualności
// („N zaplanowane zadania”, „Dziś”) z prawdziwych zdarzeń.
// Tożsamość OSA + motywy globalne zachowane; brak danych = UNKNOWN/GATED.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown, ChevronUp, Fingerprint, ListChecks, Loader2, Mail,
  Monitor, Pencil, Share, ShieldCheck, X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import mascotIdle from "./assets/mascot-idle.jpg";
import { nativeGates, nativeState } from "./widgets/bridge";

type State = ApiResponse<typeof api, "getState">;
type Tab = "tasks" | "shield" | "monitor" | "identity" | "mail";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export function AgentProfileScreen({ data, agentId, onBack, go, openReceipt }: {
  data: State;
  agentId: number | null;
  onBack: () => void;
  go: (view: string) => void;
  openReceipt: (id: number) => void;
}) {
  const [tab, setTab] = useState<Tab>("tasks");
  const [scheduledOpen, setScheduledOpen] = useState(true);
  const [todayOpen, setTodayOpen] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const agent = data.fleet.agents.find((a) => a.id === agentId)
    ?? data.fleet.agents.find((a) => a.id === data.fleet.activeAgentId)
    ?? data.fleet.agents[0];
  const contracts = useQuery({ queryKey: ["contract-registry"], queryFn: () => api.getContractRegistry({}) });
  const nativeQ = useQuery({ queryKey: ["nativeWidgetState"], queryFn: () => nativeState() });
  const gatesQ = useQuery({ queryKey: ["nativeGates"], queryFn: () => nativeGates() });
  const claudeQ = useQuery({ queryKey: ["claudeStatus"], queryFn: () => api.fwClaudeStatus({}) });
  const usageQ = useQuery({ queryKey: ["usageLimit"], queryFn: () => api.getUsageLimit({}) });

  const activity = agent?.statusDetail
    ? agent.statusDetail.slice(0, 80)
    : "Status aktywności UNKNOWN — brak raportu runtime'u";

  type Entry = { key: string; title: string; desc: string; at: string; kind: string; receiptId?: number | null; running?: boolean };
  const entries: Entry[] = useMemo(() => {
    const out: Entry[] = [];
    for (const n of data.notifications.items ?? []) {
      out.push({ key: `n${n.id}`, title: n.title, desc: n.body, at: n.createdAt, kind: n.event, receiptId: n.receiptId });
    }
    for (const r of data.receipts.slice(0, 30)) {
      out.push({
        key: `r${r.id}`, title: r.title,
        desc: `Receipt #${r.id} zapieczętowany · anchor: ${r.anchorStatus} · ${r.intent}`,
        at: r.createdAt, kind: "receipt", receiptId: r.id,
        running: r.anchorStatus === "queued",
      });
    }
    for (const d of data.plugins.deliveries.slice(0, 20)) {
      out.push({
        key: `p${d.id}`, title: `Plugin ${d.pluginName}: ${d.event}`,
        desc: d.detail, at: d.createdAt, kind: "plugin",
      });
    }
    for (const v of data.verifications.slice(0, 10)) {
      out.push({
        key: `v${v.id}`, title: `Weryfikacja receiptu: ${v.result.toUpperCase()}`,
        desc: v.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}`).join(" · "),
        at: v.createdAt, kind: "verification", receiptId: v.receiptId,
      });
    }
    return out.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }, [data]);

  const today = entries.filter((e) => isToday(e.at));
  const scheduledCount = data.queuedAnchors
    + (data.notifications.items ?? []).filter((n) => !n.read && (n.category === "action" || n.category === "approval")).length
    + (gatesQ.data ?? []).filter((g) => g.status === "PENDING").length;

  const share = async () => {
    const text = `${agent?.name ?? "Agent OSA"} — profil w OSA Proof (status: ${agent?.status ?? "UNKNOWN"})`;
    try {
      if (navigator.share) await navigator.share({ title: "Agent OSA", text });
      else { await navigator.clipboard.writeText(text); setNotice("Skopiowano opis profilu (udostępnianie systemowe niedostępne)."); }
    } catch { setNotice("Udostępnianie anulowane."); }
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "tasks", label: "Zadania i aktualności", icon: <ListChecks size={24} /> },
    { id: "shield", label: "Uprawnienia i Gate 0", icon: <ShieldCheck size={24} /> },
    { id: "monitor", label: "Runtime i komputer", icon: <Monitor size={24} /> },
    { id: "identity", label: "Tożsamość i klucze", icon: <Fingerprint size={24} /> },
    { id: "mail", label: "Mail i kontrakty", icon: <Mail size={24} /> },
  ];

  return (
    <div className="min-h-full px-4 pb-10 text-white" style={{ background: "#000" }}>
      <div className="relative flex items-start justify-between pt-3">
        <button type="button" aria-label="Zamknij profil" onClick={onBack}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-[#2a2a2a] text-white">
          <X size={26} />
        </button>
        <div className="relative">
          <img src={mascotIdle} alt={`Awatar agenta ${agent?.name ?? ""}`}
            className="h-28 w-28 rounded-full object-cover" />
          <button type="button" aria-label="Edytuj agenta" onClick={() => go("agentSettings")}
            className="absolute right-0 bottom-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#2a2a2a] text-white ring-2 ring-black">
            <Pencil size={16} />
          </button>
        </div>
        <button type="button" aria-label="Udostępnij profil" onClick={() => void share()}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-[#2a2a2a] text-white">
          <Share size={24} />
        </button>
      </div>

      <h1 className="pt-4 text-center text-[28px] font-extrabold">{agent?.name ?? "Agent UNKNOWN"}</h1>
      <p className="px-6 text-center text-[17px] font-bold text-[#8e8e93]">{activity}</p>
      <p className="pt-1 text-center text-[12px] font-semibold text-[#636366]">
        status: {agent?.status ?? "UNKNOWN"} · połączenie: {agent?.connection ?? "UNKNOWN"}
        {agent?.model ? ` · model: ${agent.model}` : ""}
        {agent?.statusCheckedAt ? ` · akt. ${time(agent.statusCheckedAt)}` : " · brak czasu sprawdzenia"}
      </p>
      {notice && <p role="status" className="pt-2 text-center text-[13px] font-bold text-[#2ee06f]">{notice}</p>}

      <nav aria-label="Zakładki profilu agenta"
        className="mt-6 flex items-center justify-between rounded-full bg-[#1c1c1e] p-1.5">
        {tabs.map((t) => (
          <button key={t.id} type="button" aria-label={t.label} aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className="flex flex-1 items-center justify-center rounded-full py-3.5 text-white"
            style={{ background: tab === t.id ? "#2c2c2e" : "transparent" }}>
            {t.icon}
          </button>
        ))}
      </nav>

      {tab === "tasks" && (
        <section aria-label="Aktualności" className="pt-7">
          <button type="button" onClick={() => setScheduledOpen((v) => !v)}
            className="flex w-full items-center justify-between text-left" aria-expanded={scheduledOpen}>
            <span className="text-[19px] font-extrabold">{scheduledCount} zaplanowane zadania</span>
            {scheduledOpen ? <ChevronUp size={20} className="text-[#8e8e93]" /> : <ChevronDown size={20} className="text-[#8e8e93]" />}
          </button>
          {scheduledOpen && (
            <div className="pt-2 text-[14px] font-semibold text-[#8e8e93]">
              <p>Anchory w kolejce: {data.queuedAnchors} · powiadomienia wymagające reakcji/zatwierdzenia: {(data.notifications.items ?? []).filter((n) => !n.read && (n.category === "action" || n.category === "approval")).length}
                · Gate 0 pending (natywny): {gatesQ.data ? gatesQ.data.filter((g) => g.status === "PENDING").length : "UNKNOWN poza APK"}</p>
              <button type="button" className="mt-2 rounded-full bg-[#2c2c2e] px-4 py-2 text-[13px] font-extrabold text-white" onClick={() => go("widgets")}>
                Otwórz Widget Engine / Gate 0
              </button>
              <button type="button" className="mt-2 ml-2 rounded-full bg-[#2c2c2e] px-4 py-2 text-[13px] font-extrabold text-white" onClick={() => go("feed")}>
                Pełne Aktualności
              </button>
              <button type="button" className="mt-2 ml-2 rounded-full bg-[#2c2c2e] px-4 py-2 text-[13px] font-extrabold text-white" onClick={() => go("ideas")}>
                Pomysły
              </button>
            </div>
          )}

          <button type="button" onClick={() => setTodayOpen((v) => !v)}
            className="mt-7 flex w-full items-center justify-between text-left" aria-expanded={todayOpen}>
            <span className="text-[19px] font-extrabold">Dziś</span>
            {todayOpen ? <ChevronUp size={20} className="text-[#8e8e93]" /> : <ChevronDown size={20} className="text-[#8e8e93]" />}
          </button>
          {todayOpen && (
            <div className="pt-3">
              {today.length === 0 && (
                <p className="text-[15px] font-semibold text-[#8e8e93]">
                  Brak zdarzeń dziś w bazie apki (receipti/pluginy/powiadomienia) — UNKNOWN, nie wymyślona aktywność.
                </p>
              )}
              {today.map((e) => (
                <article key={e.key} className="flex gap-4 py-3">
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#3a3a4a] text-white">
                    {e.running ? <Loader2 size={24} className="animate-spin" /> : <span aria-hidden className="text-[20px]">⌘</span>}
                  </span>
                  <button type="button" className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      if (e.receiptId) openReceipt(e.receiptId);
                      else setExpanded(expanded === e.key ? null : e.key);
                    }}>
                    <span className="block text-[18px] leading-snug font-extrabold">{e.title}</span>
                    <span className="block pt-0.5 text-[16px] leading-snug font-semibold text-[#8e8e93]">{e.desc}</span>
                    <span className="block pt-0.5 text-[15px] font-semibold text-[#636366]">{time(e.at)} · {e.kind}</span>
                    {expanded === e.key && (
                      <span className="block pt-1 text-[13px] font-semibold text-[#aeaeb2]">
                        Szczegóły: źródło zdarzenia {e.kind}, czas {new Date(e.at).toLocaleString("pl-PL")}.
                        {e.kind === "plugin" ? " Pełny log: Ustawienia → Pluginy." : ""}
                      </span>
                    )}
                  </button>
                </article>
              ))}
              {entries.length > today.length && (
                <p className="pt-2 text-[13px] font-semibold text-[#636366]">
                  Starsze zdarzenia: {entries.length - today.length} (receipti/powiadomienia w swoich widokach).
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {tab === "shield" && (
        <section aria-label="Uprawnienia i Gate 0" className="pt-7 space-y-3">
          <Row title="Gate 0" desc={gatesQ.data
            ? `${gatesQ.data.filter((g) => g.status === "PENDING").length} oczekujących żądań natywnych — decyzja tylko w aplikacji`
            : "UNKNOWN poza APK — natywne żądania Gate 0 widoczne w aplikacji Android"}
            action="Widget Engine" onAction={() => go("widgets")} />
          <Row title="Pluginy" desc={`${data.plugins.enabledCount} włączonych · dostawy ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries} OK · uprawnienia fail-closed (secret.read zakazane)`}
            action="Pluginy" onAction={() => go("plugins")} />
          <Row title="Claude (framework)" desc={claudeQ.data
            ? `${claudeQ.data.status.status}: ${claudeQ.data.status.detail} · budżet ${claudeQ.data.status.budgetCents} gr, wydano ${claudeQ.data.status.spentCents} gr`
            : "UNKNOWN — brak statusu adaptera"}
            action="Ustawienia globalne" onAction={() => go("globalsettings")} />
          <Row title="Mutacje agenta" desc="Agent nie wykonuje mutacji z czatu; pieczęć receiptu i płatne wywołania za bramką człowieka. Narzędzia MCP przez MCP Gate."
            action="Network Gate" onAction={() => go("networkgate")} />
        </section>
      )}

      {tab === "monitor" && (
        <section aria-label="Runtime i komputer" className="pt-7 space-y-3">
          <Row title="Runtime lokalny" desc={nativeQ.data
            ? `natywny SQLite+Keystore · zdarzeń ${nativeQ.data.events} · kolejka ${nativeQ.data.queued} · ${nativeQ.data.stoppedLocal ? "STOP (Komenda 0)" : "działa"} · sieć ${nativeQ.data.online ? "jest" : "OFFLINE"}`
            : "UNKNOWN poza APK — natywny runtime widgetów działa w aplikacji Android"}
            action="Widgety" onAction={() => go("widgets")} />
          <Row title="MCP" desc={`${data.mcp.status ?? "UNKNOWN"}: ${data.mcp.statusDetail ?? "brak szczegółów"}`}
            action="MCP" onAction={() => go("mcp")} />
          <Row title="Limit czatu" desc={usageQ.data
            ? `${usageQ.data.used}/${usageQ.data.limit || "∞"} odpowiedzi w miesiącu · ${usageQ.data.status} · ${usageQ.data.detail}`
            : "UNKNOWN — brak licznika"}
            action="Ustawienia globalne" onAction={() => go("globalsettings")} />
          <Row title="Komputer / CodeSpace" desc="Worker PC przez Tailscale: połączenie UNKNOWN do potwierdzenia na urządzeniu (token z pliku na PC)."
            action="Code" onAction={() => go("codespace")} />
        </section>
      )}

      {tab === "identity" && (
        <section aria-label="Tożsamość i klucze" className="pt-7 space-y-3">
          <Row title="Fingerprint klucza" desc={data.keyFingerprint || "UNKNOWN"} />
          <Row title="Łańcuch dowodowy" desc={`${data.chain.count} receiptów · integralność ${data.chain.integrity ? "PASS" : "FAIL"} · Merkle ${data.chain.merkleRoot.slice(0, 16)}…`}
            action="Receipti" onAction={() => go("receipts")} />
          <Row title="Android Keystore" desc={nativeQ.data
            ? "Zdarzenia widgetów podpisywane HMAC z Android Keystore (klucz nie opuszcza Keystore)"
            : "UNKNOWN poza APK — podpis Keystore działa w aplikacji Android"} />
          <Row title="Klucz API agenta" desc={agent?.apiKeySet ? "Zapisany server-side (wartość nigdy w UI)" : "Brak klucza — wywołania zewnętrzne GATED"}
            action="Edytuj agenta" onAction={() => go("agentSettings")} />
        </section>
      )}

      {tab === "mail" && (
        <section aria-label="Mail i kontrakty" className="pt-7 space-y-3">
          <Row title="Kontrakty agenta" desc={contracts.data
            ? `Rejestr kontraktu v0: ${contracts.data.receipts.length} receiptów kontraktu · ${contracts.data.passports.length} paszportów agentów · status ${contracts.data.status}`
            : "UNKNOWN — rejestr kontraktu niedostępny"}
            action="Rejestr kontraktu" onAction={() => go("contract")} />
          {(contracts.data?.receipts ?? []).slice(0, 8).map((r) => (
            <Row key={r.receiptId} title={`Kontrakt ${r.taskId}`}
              desc={`${r.verification} · decyzja człowieka: ${r.humanDecision} · koszt ${r.costUsd} USD · ${new Date(r.finishedAt).toLocaleString("pl-PL")}`}
              action="Szczegóły" onAction={() => go("contract")} />
          ))}
          <Row title="Mail" desc="GATED — skrzynka agenta nie jest podpięta w APK; kontrakty przez rejestr i bramkę człowieka, zero fikcyjnych wiadomości." />
          <Row title="Powiadomienia" desc={`${data.notifications.unread} nieprzeczytanych · kanał zewnętrzny ${data.notifications.external ? "włączony" : "wyłączony"}`}
            action="Powiadomienia" onAction={() => go("notifications")} />
        </section>
      )}
    </div>
  );
}

function Row({ title, desc, action, onAction }: {
  title: string; desc: string; action?: string; onAction?: () => void;
}) {
  return (
    <div className="rounded-[24px] bg-[#1c1c1e] px-5 py-4">
      <p className="text-[17px] font-extrabold text-white">{title}</p>
      <p className="pt-1 text-[15px] leading-snug font-semibold text-[#8e8e93]">{desc}</p>
      {action && onAction && (
        <button type="button" onClick={onAction}
          className="mt-3 rounded-full bg-[#2c2c2e] px-4 py-2 text-[13px] font-extrabold text-white">
          {action}
        </button>
      )}
    </div>
  );
}
