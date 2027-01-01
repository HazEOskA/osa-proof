// Sieć agentów / garaż projektowy (v31, EXPERIMENTAL): połączenia,
// kontakty, wspólne cele i obserwowalność. Statusy ze źródłem i
// czasem, zero fikcyjnych ONLINE, udostępnianie za bramką Osy.
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, FlaskConical, Network } from "lucide-react";
import { api } from "./api";

export function AgentGarageScreen({ onBack }: { onBack: () => void }) {
  const q = useQuery({
    queryKey: ["agentNetworkGarage"],
    queryFn: () => api.agentNetworkGarage({}),
  });
  const d = q.data;
  const card = { background: "var(--surface)", border: "1px solid var(--border)" } as const;
  const dim = { color: "var(--dim)" } as const;
  const statusColor = (s: string) =>
    s === "WORKING" || s === "GO" ? "#30D158"
    : s === "FAIL" || s === "STOP" || s === "BLOCKED" ? "#FF453A"
    : s === "GATED" || s === "WAIT" ? "#FF9F0A" : "#8E8E93";

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10">
      <div className="flex items-center gap-3 py-4">
        <button type="button" onClick={onBack} aria-label="Wróć" className="rounded-full p-2" style={card}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-extrabold">
            <Network size={20} /> Sieć agentów — garaż projektowy
            <span className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold"
              style={{ background: "#FF9F0A", color: "#000" }}>
              <FlaskConical size={11} /> EXPERIMENTAL
            </span>
          </h1>
          <p className="text-[12px] font-semibold" style={dim}>
            Połączenia, wspólne cele, kontakty — obserwowalnie, rozwijane eksperymentalnie.
            {d ? ` Źródło: ${d.source} · ${new Date(d.generatedAt).toLocaleString("pl-PL")}` : " Ładowanie… (brak danych = UNKNOWN)"}
          </p>
        </div>
      </div>

      {!d ? (
        <p className="text-[13px] font-semibold" style={dim}>
          {q.isError ? `Błąd: ${q.error instanceof Error ? q.error.message : String(q.error)}` : "Ładowanie garażu…"}
        </p>
      ) : (
        <>
          <h2 className="pt-4 pb-2 text-[13px] font-extrabold tracking-wide" style={dim}>POŁĄCZENIA I KONTAKTY</h2>
          <div className="flex flex-col gap-2">
            {d.connections.map((c) => (
              <div key={c.id} className="rounded-3xl p-4" style={card}>
                <p className="flex flex-wrap items-center gap-2 text-[14px] font-extrabold">
                  {c.name}
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold"
                    style={{ background: statusColor(c.status), color: "#fff" }}>{c.status}</span>
                  <span className="text-[11px] font-semibold" style={dim}>{c.kind}</span>
                </p>
                <p className="pt-1 text-[12px] font-semibold">{c.role}</p>
                <p className="pt-1 text-[12px] font-semibold" style={dim}>{c.detail}</p>
                <p className="pt-1 text-[11px] font-semibold" style={dim}>
                  źródło: {c.source}
                  {c.updatedAt ? ` · akt. ${new Date(c.updatedAt).toLocaleString("pl-PL")}` : " · czas UNKNOWN"}
                  {` · udostępnianie: ${c.sharing}`}
                </p>
              </div>
            ))}
          </div>

          <h2 className="pt-6 pb-2 text-[13px] font-extrabold tracking-wide" style={dim}>WSPÓLNE CELE</h2>
          <div className="flex flex-col gap-2">
            {d.goals.map((g) => (
              <div key={g.id} className="rounded-3xl p-4" style={card}>
                <p className="flex flex-wrap items-center gap-2 text-[14px] font-extrabold">
                  {g.title}
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold"
                    style={{ background: statusColor(g.status), color: "#fff" }}>{g.status}</span>
                </p>
                <p className="pt-1 text-[12px] font-semibold">Postęp: {g.progress}</p>
                <p className="pt-1 text-[11px] font-semibold" style={dim}>
                  źródło: {g.source}
                  {g.updatedAt ? ` · akt. ${new Date(g.updatedAt).toLocaleString("pl-PL")}` : " · czas UNKNOWN"}
                </p>
              </div>
            ))}
          </div>

          <h2 className="pt-6 pb-2 text-[13px] font-extrabold tracking-wide" style={dim}>OBSERWOWALNOŚĆ</h2>
          <div className="rounded-3xl p-4" style={card}>
            <p className="text-[13px] font-bold">
              Receipti: {d.observability.receipts} (anchored: {d.observability.anchored}) ·
              bramki pending: propozycje {d.observability.pendingProposals}, pomysły {d.observability.pendingIdeas} ·
              zadania blocked: {d.observability.blockedTasks}
            </p>
            <div className="flex flex-col gap-1.5 pt-3">
              {d.observability.recent.length === 0 && (
                <p className="text-[12px] font-semibold" style={dim}>Brak zdarzeń w bazie — cisza, zero fikcji.</p>
              )}
              {d.observability.recent.map((r, i) => (
                <p key={`${r.at}-${i}`} className="text-[12px] font-semibold">
                  <span style={dim}>{new Date(r.at).toLocaleString("pl-PL")} · {r.who} · {r.source}:</span> {r.what}
                </p>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
