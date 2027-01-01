// Odblokowane SOON-y (19.12.2026): Fleet (model-mesh), MCP (NeurOSA),
// Plugins, Push notifications (inbox + webhook/ntfy), Self-Hosted
// (eksport/import stanu bez sekretów + instrukcja docker-compose/env). Każdy ekran pokazuje status z dowodu: WORKING dopiero po
// prawdziwym teście/dostawie, bez konfiguracji NIEPODPIĘTY, bez testu
// NIEZWERYFIKOWANY. Sekrety (klucze API, token MCP) tylko server-side.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Info,
  MessageSquare,
  Plug,
  Plus,
  QrCode,
  RefreshCw,
  Puzzle,
  Receipt,
  Server,
  Stamp,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { agentStatusLabel, connectionLabel, connectionShortLabel } from "./AgentSettings";
import { MascotActivityRow } from "./Mascot";
import { DesktopCommanderPanel } from "./Integrations";
import { N8 } from "./n8";
import { encodeQr } from "./qr";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
export type FleetAgent = State["fleet"]["agents"][number];
export type McpState = State["mcp"];
export type PluginsState = State["plugins"];
type Plugin = PluginsState["items"][number];
type PluginEvent = Plugin["events"][number];

export const PLUGIN_EVENTS: { id: PluginEvent; label: string }[] = [
  { id: "receipt.sealed", label: "receipt.sealed — po zapieczętowaniu" },
  { id: "receipt.anchored", label: "receipt.anchored — po zakotwiczeniu on-chain" },
  { id: "verification.done", label: "verification.done — po weryfikacji" },
];

export function mcpStatusLabel(status: McpState["status"]): "WORKING" | "FAIL" | "NIEZWERYFIKOWANY" | "NIEPODPIĘTY" {
  return status === "working"
    ? "WORKING"
    : status === "fail"
      ? "FAIL"
      : status === "unconnected"
        ? "NIEPODPIĘTY"
        : "NIEZWERYFIKOWANY";
}

function statusColor(label: string): string {
  return label === "WORKING" ? "var(--working)" : label === "FAIL" ? "var(--broken)" : "var(--soon)";
}

export function StatusChip({ label }: { label: string }) {
  const color = statusColor(label);
  return (
    <span
      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
      style={{ color, border: `1px solid ${color}` }}
    >
      {label}
    </span>
  );
}

function Card({ children }: { children: ReactNode }) {
  return (
    <div
      className="overflow-hidden rounded-[28px]"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
    >
      {children}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="px-2 pt-6 pb-2 text-[15px] font-extrabold text-[var(--dim)]">{children}</h2>;
}

function Header({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-4 pt-2 pb-4">
      <button
        type="button"
        aria-label="Wróć do ustawień"
        onClick={onBack}
        className="flex h-12 w-12 items-center justify-center rounded-full"
        style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
      >
        <ArrowLeft size={22} />
      </button>
      <h1 className="text-2xl font-extrabold">{title}</h1>
    </div>
  );
}

const inputCls = "w-full rounded-3xl px-5 py-4 font-semibold outline-none";
const inputStyle = { background: "var(--surface)", border: "1px solid var(--border)" };
const primaryBtn =
  "rounded-full py-4 text-lg font-extrabold text-[var(--on-accent)] disabled:opacity-40";
const ghostBtn = "rounded-full px-5 py-2.5 font-extrabold disabled:opacity-40";
const ghostStyle = { background: "var(--surface-2)", border: "1px solid var(--border)" };

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["state"] });
    void qc.invalidateQueries({ queryKey: ["conversations"] });
    void qc.invalidateQueries({ queryKey: ["thread"] });
  };
}

function Notice({ error, note }: { error: string; note: string }) {
  return (
    <>
      {error && (
        <p role="alert" className="px-2 pt-4 font-bold break-words" style={{ color: "var(--broken)" }}>
          {error}
        </p>
      )}
      {note && !error && (
        <p role="status" className="flex items-start gap-2 px-2 pt-4 font-bold break-words" style={{ color: "var(--working)" }}>
          <Check size={18} className="mt-0.5 shrink-0" /> <span>{note}</span>
        </p>
      )}
    </>
  );
}

/* ================= Fleet (model-mesh) ================= */

type AgentFormValues = {
  name: string;
  persona: string;
  connection: FleetAgent["connection"];
  baseUrl: string;
  model: string;
  apiKey: string;
  webhookUrl: string;
};

function AgentFields({
  values,
  setValues,
  apiKeySet,
  idPrefix,
}: {
  values: AgentFormValues;
  setValues: (v: AgentFormValues) => void;
  apiKeySet: boolean;
  idPrefix: string;
}) {
  const set = (patch: Partial<AgentFormValues>) => setValues({ ...values, ...patch });
  return (
    <div className="flex flex-col gap-3">
      <label className="block">
        <span className="px-2 pb-2 block font-extrabold">Nazwa agenta</span>
        <input
          aria-label={`${idPrefix}: nazwa agenta`}
          {...FIELDS.addAgent.name}
          placeholder="np. OSA, Researcher, Kuba…"
          value={values.name}
          onChange={(e) => set({ name: e.target.value })}
          className={inputCls}
          style={inputStyle}
        />
      </label>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label={`${idPrefix}: typ połączenia`}>
        {(["builtin", "openai", "webhook"] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={values.connection === c}
            aria-label={`${idPrefix}: połączenie ${connectionLabel(c)}`}
            onClick={() => set({ connection: c })}
            className="flex items-center gap-3 rounded-3xl px-5 py-3.5 text-left font-extrabold"
            style={{
              background: "var(--surface)",
              border: values.connection === c ? "2.5px solid var(--accent)" : "1px solid var(--border)",
            }}
          >
            <span className="flex-1">{connectionLabel(c)}</span>
            {values.connection === c && <Check size={18} style={{ color: "var(--accent)" }} />}
          </button>
        ))}
      </div>
      {values.connection === "openai" && (
        <>
          <label className="block">
            <span className="px-2 pb-2 block font-extrabold">Base URL</span>
            <input
              aria-label={`${idPrefix}: base URL endpointu`}
              {...FIELDS.addAgent.baseUrl}
              placeholder="https://twoj-agent.example.com/v1"
              value={values.baseUrl}
              onChange={(e) => set({ baseUrl: e.target.value })}
              className={`${inputCls} mono text-sm`}
              style={inputStyle}
            />
          </label>
          <label className="block">
            <span className="px-2 pb-2 block font-extrabold">Model</span>
            <input
              aria-label={`${idPrefix}: nazwa modelu`}
              {...FIELDS.addAgent.model}
              placeholder="np. hermes-3, llama3.1…"
              value={values.model}
              onChange={(e) => set({ model: e.target.value })}
              className={`${inputCls} mono text-sm`}
              style={inputStyle}
            />
          </label>
          <label className="block">
            <span className="px-2 pb-2 block font-extrabold">
              Klucz API · zapisany: {apiKeySet ? "tak" : "nie"}
            </span>
            <input
              aria-label={`${idPrefix}: klucz API`}
              {...FIELDS.addAgent.apiKey}
              type="password"
              autoComplete="off"
              placeholder={apiKeySet ? "Zapisany server-side — wpisz nowy, aby podmienić" : "Wklej klucz (tylko server-side)"}
              value={values.apiKey}
              onChange={(e) => set({ apiKey: e.target.value })}
              className={`${inputCls} mono text-sm`}
              style={inputStyle}
            />
          </label>
        </>
      )}
      {values.connection === "webhook" && (
        <label className="block">
          <span className="px-2 pb-2 block font-extrabold">URL webhooka agenta</span>
          <input
            aria-label={`${idPrefix}: URL webhooka`}
            {...FIELDS.addAgent.webhookUrl}
            placeholder="https://twoj-agent.example.com/osa-proof"
            value={values.webhookUrl}
            onChange={(e) => set({ webhookUrl: e.target.value })}
            className={`${inputCls} mono text-sm`}
            style={inputStyle}
          />
        </label>
      )}
      <label className="block">
        <span className="px-2 pb-2 block font-extrabold">Persona (opcjonalnie)</span>
        <textarea
          aria-label={`${idPrefix}: persona agenta`}
          {...FIELDS.addAgent.persona}
          placeholder="Pusta = domyślna persona z nazwą agenta. Kontekst dowodowy doklejany jest zawsze server-side."
          value={values.persona}
          onChange={(e) => set({ persona: e.target.value })}
          rows={4}
          className={`${inputCls} text-[15px] leading-relaxed`}
          style={inputStyle}
        />
      </label>
    </div>
  );
}

function validateAgentForm(v: AgentFormValues): string {
  if (!v.name.trim()) return "Daj nazwę agenta.";
  if (v.connection === "openai") {
    if (!v.baseUrl.trim()) return "Własny endpoint potrzebuje base URL.";
    if (!v.model.trim()) return "Własny endpoint potrzebuje nazwy modelu.";
  }
  if (v.connection === "webhook" && !v.webhookUrl.trim()) return "Webhook potrzebuje URL agenta.";
  return "";
}

export function FleetScreen({
  fleet,
  onBack,
  onOpenChat,
}: {
  fleet: State["fleet"];
  onBack: () => void;
  onOpenChat: () => void;
}) {
  const invalidate = useInvalidate();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValues, setEditValues] = useState<AgentFormValues | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [addValues, setAddValues] = useState<AgentFormValues>({
    name: "",
    persona: "",
    connection: "builtin",
    baseUrl: "",
    model: "",
    apiKey: "",
    webhookUrl: "",
  });
  const [makeActive, setMakeActive] = useState(false);

  const fail = (e: unknown) => {
    setNote("");
    setError(e instanceof Error ? e.message : "Coś padło. Spróbuj jeszcze raz.");
  };
  const ok = (msg: string) => {
    setError("");
    setNote(msg);
  };

  const setActive = useMutation({
    mutationFn: (id: number) => api.setActiveAgent({ id }),
    onSuccess: (r) => ok(`Aktywny agent: ${r.name}. Nowe wątki czatu pójdą do niego.`),
    onError: fail,
    onSettled: invalidate,
  });
  const test = useMutation({
    mutationFn: (id: number) => api.testFleetAgent({ id }),
    onSuccess: (r) =>
      r.status === "working" ? ok(`Test WORKING. ${r.detail}`) : fail(new Error(`Test FAIL. ${r.detail}`)),
    onError: fail,
    onSettled: invalidate,
  });
  const add = useMutation({
    mutationFn: () =>
      api.addAgent({
        name: addValues.name.trim(),
        persona: addValues.persona,
        connection: addValues.connection,
        baseUrl: addValues.baseUrl.trim(),
        model: addValues.model.trim(),
        webhookUrl: addValues.webhookUrl.trim(),
        ...(addValues.apiKey.trim() ? { apiKey: addValues.apiKey.trim() } : {}),
        makeActive,
      }),
    onSuccess: ({ agent }) => {
      ok(`Agent ${agent.name} dodany do fleet. Status NIEZWERYFIKOWANY — zrób Test połączenia.`);
      setShowAdd(false);
      setAddValues({ name: "", persona: "", connection: "builtin", baseUrl: "", model: "", apiKey: "", webhookUrl: "" });
      setMakeActive(false);
    },
    onError: fail,
    onSettled: invalidate,
  });
  const update = useMutation({
    mutationFn: (id: number) => {
      const v = editValues as AgentFormValues;
      return api.updateAgent({
        id,
        name: v.name.trim(),
        persona: v.persona,
        connection: v.connection,
        baseUrl: v.baseUrl.trim(),
        model: v.model.trim(),
        webhookUrl: v.webhookUrl.trim(),
        ...(v.apiKey.trim() ? { apiKey: v.apiKey.trim() } : {}),
      });
    },
    onSuccess: ({ agent }) => {
      ok(`Agent ${agent.name} zapisany. Zmiana połączenia resetuje status — zrób test.`);
      setEditingId(null);
      setEditValues(null);
    },
    onError: fail,
    onSettled: invalidate,
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteAgent({ id }),
    onSuccess: () => {
      ok("Agent usunięty z fleet. Jego wątki i receipti zostają jako dowód.");
      setConfirmDelete(null);
    },
    onError: fail,
    onSettled: invalidate,
  });
  const busy = setActive.isPending || test.isPending || add.isPending || update.isPending || del.isPending;

  return (
    <div className="pb-10">
      <Header title="Fleet" onBack={onBack} />
      <p className="px-2 pb-2 font-semibold text-[var(--dim)]">
        Model-mesh: wielu agentów obok siebie, każdy z własnym połączeniem. Aktywnego wybierasz tu albo w czacie;
        każdy wątek jest przypisany do swojego agenta, a receipt zapisuje nazwę agenta-autora.
      </p>
      <Notice error={error} note={note} />
      {busy && (
        <div className="pt-3">
          <MascotActivityRow
            state="analyzing"
            activity={test.isPending ? "Testuję połączenie agenta…" : "Analizuję fleet…"}
            detail="prawdziwy ping backendu, status dopiero z dowodu"
          />
        </div>
      )}

      <SectionLabel>Agenci ({fleet.agents.length})</SectionLabel>
      <div className="flex flex-col gap-4">
        {fleet.agents.map((a) => (
          <Card key={a.id}>
            <div className="px-5 py-4">
              <div className="flex items-center gap-2">
                <Users size={22} className="shrink-0" />
                <p className="min-w-0 flex-1 truncate text-[17px] font-extrabold">{a.name}</p>
                {a.active && (
                  <span
                    className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide text-[var(--on-accent)]"
                    style={{ background: "var(--accent)" }}
                  >
                    AKTYWNY
                  </span>
                )}
                <StatusChip label={agentStatusLabel(a.status)} />
              </div>
              <p className="pt-1.5 text-sm leading-snug font-semibold break-words text-[var(--dim)]">
                {connectionLabel(a.connection)}
                {a.connection === "openai" && a.model ? ` · ${a.model}` : ""}
                {a.connection === "openai" ? ` · klucz API: ${a.apiKeySet ? "tak" : "nie"}` : ""}
              </p>
              <p className="pt-1 text-sm leading-snug font-semibold break-words text-[var(--dim)]">
                {a.statusDetail || "Brak testu połączenia — status NIEZWERYFIKOWANY, nie WORKING."}
                {a.statusCheckedAt ? ` Sprawdzono ${fmtTime(a.statusCheckedAt)}.` : ""}
              </p>
              <div className="flex flex-wrap gap-2.5 pt-4">
                {!a.active && (
                  <button
                    type="button"
                    aria-label={`Ustaw ${a.name} jako aktywnego agenta`}
                    disabled={busy}
                    onClick={() => setActive.mutate(a.id)}
                    className={ghostBtn}
                    style={ghostStyle}
                  >
                    Ustaw aktywnego
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Test połączenia agenta ${a.name}`}
                  disabled={busy}
                  onClick={() => test.mutate(a.id)}
                  className={ghostBtn}
                  style={ghostStyle}
                >
                  {test.isPending && test.variables === a.id ? "Pinguję…" : "Test połączenia"}
                </button>
                <button
                  type="button"
                  aria-label={`Edytuj agenta ${a.name}`}
                  disabled={busy}
                  onClick={() => {
                    if (editingId === a.id) {
                      setEditingId(null);
                      setEditValues(null);
                    } else {
                      setEditingId(a.id);
                      setEditValues({
                        name: a.name,
                        persona: a.persona,
                        connection: a.connection,
                        baseUrl: a.baseUrl,
                        model: a.model,
                        apiKey: "",
                        webhookUrl: a.webhookUrl,
                      });
                    }
                  }}
                  className={ghostBtn}
                  style={ghostStyle}
                >
                  {editingId === a.id ? "Zwiń edycję" : "Edytuj"}
                </button>
                {fleet.agents.length > 1 &&
                  (confirmDelete === a.id ? (
                    <button
                      type="button"
                      aria-label={`Potwierdź usunięcie agenta ${a.name}`}
                      disabled={busy}
                      onClick={() => del.mutate(a.id)}
                      className={ghostBtn}
                      style={{ background: "var(--surface-2)", border: "1px solid var(--broken)", color: "var(--broken)" }}
                    >
                      Na pewno usuń {a.name}
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Usuń agenta ${a.name}`}
                      disabled={busy}
                      onClick={() => setConfirmDelete(a.id)}
                      className={ghostBtn}
                      style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--broken)" }}
                    >
                      <Trash2 size={16} className="inline" /> Usuń
                    </button>
                  ))}
              </div>
              {editingId === a.id && editValues && (
                <div className="pt-5">
                  <AgentFields
                    values={editValues}
                    setValues={setEditValues}
                    apiKeySet={a.apiKeySet}
                    idPrefix={`Edycja ${a.name}`}
                  />
                  <button
                    type="button"
                    aria-label={`Zapisz agenta ${a.name}`}
                    disabled={busy}
                    onClick={() => {
                      const problem = validateAgentForm(editValues);
                      if (problem) return fail(new Error(problem));
                      update.mutate(a.id);
                    }}
                    className={`${primaryBtn} mt-4 w-full`}
                    style={{ background: "var(--accent)" }}
                  >
                    {update.isPending ? "Zapisuję…" : `Zapisz ${a.name}`}
                  </button>
                </div>
              )}
            </div>
          </Card>
        ))}
      </div>

      <SectionLabel>Dodaj agenta</SectionLabel>
      {!showAdd ? (
        <button
          type="button"
          aria-label="Dodaj kolejnego agenta do fleet"
          onClick={() => setShowAdd(true)}
          className="flex w-full items-center justify-center gap-2 rounded-full py-4 text-lg font-extrabold"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <Plus size={22} /> Dodaj agenta do fleet
        </button>
      ) : (
        <Card>
          <div className="px-5 py-5">
            <AgentFields values={addValues} setValues={setAddValues} apiKeySet={false} idPrefix="Nowy agent" />
            <label className="flex cursor-pointer items-center gap-3 pt-4 font-bold">
              <input
                type="checkbox"
                aria-label="Ustaw nowego agenta jako aktywnego"
                checked={makeActive}
                onChange={(e) => setMakeActive(e.target.checked)}
                className="h-6 w-6 shrink-0"
                style={{ accentColor: "var(--accent)" }}
              />
              Ustaw jako aktywnego po dodaniu
            </label>
            <div className="flex gap-3 pt-5">
              <button
                type="button"
                aria-label="Anuluj dodawanie agenta"
                onClick={() => setShowAdd(false)}
                className={`${ghostBtn} flex-1 py-3.5`}
                style={ghostStyle}
              >
                Anuluj
              </button>
              <button
                type="button"
                aria-label="Zapisz nowego agenta"
                disabled={busy}
                onClick={() => {
                  const problem = validateAgentForm(addValues);
                  if (problem) return fail(new Error(problem));
                  add.mutate();
                }}
                className={`${primaryBtn} flex-1 py-3.5`}
                style={{ background: "var(--accent)" }}
              >
                {add.isPending ? "Dodaję…" : "Dodaj agenta"}
              </button>
            </div>
          </div>
        </Card>
      )}

      <button
        type="button"
        aria-label="Otwórz czat z aktywnym agentem"
        onClick={onOpenChat}
        className="mt-6 w-full rounded-full py-4 text-lg font-extrabold"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        Czat z aktywnym agentem
      </button>
      <p className="px-2 pt-4 text-sm font-semibold text-[var(--dim)]">
        Gate bez zmian: żaden agent z fleet nie pieczętuje receiptów ani nie wykonuje mutacji. Odpowiedź
        zapieczętujesz tylko Ty, a receipt zapisze nazwę agenta-autora.
      </p>
    </div>
  );
}

/* ================= MCP (NeurOSA) ================= */


/** Kod QR rysowany lokalnie (SVG) — dane parowania nie lecą do serwisu QR. */
function QrSvg({ value }: { value: string }) {
  const qr = useMemo(() => {
    try {
      return encodeQr(value);
    } catch {
      return null;
    }
  }, [value]);
  if (!qr) {
    return (
      <p className="px-4 py-8 text-center font-bold" style={{ color: "var(--broken)" }}>
        Nie udało się narysować kodu QR. Użyj linku poniżej.
      </p>
    );
  }
  const size = qr.modules.length;
  let d = "";
  qr.modules.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) d += `M${x} ${y}h1v1h-1z`;
    });
  });
  return (
    <svg
      role="img"
      aria-label="Kod QR z danymi połączenia dla agenta albo aplikacji na komputerze"
      viewBox={`-4 -4 ${size + 8} ${size + 8}`}
      className="h-64 w-64 max-w-full rounded-3xl"
      style={{ background: "#ffffff" }}
    >
      <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#ffffff" />
      <path d={d} fill="#000000" />
    </svg>
  );
}

type PairPhase = "idle" | "waiting" | "connecting" | "done" | "failed" | "expired";

export function McpScreen({
  mcp,
  activeAgentName,
  onBack,
  onOpenReceipt,
}: {
  mcp: McpState;
  activeAgentName: string;
  onBack: () => void;
  onOpenReceipt: (id: number) => void;
}) {
  const invalidate = useInvalidate();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [url, setUrl] = useState(mcp.url);
  const [token, setToken] = useState("");
  const [toolName, setToolName] = useState("");
  const [toolArgs, setToolArgs] = useState("{}");
  const [gate, setGate] = useState(false);
  const [result, setResult] = useState<{
    toolName: string;
    args: string;
    text: string;
    isError: boolean;
    durationMs: number;
  } | null>(null);
  const [pairingGate, setPairingGate] = useState(false);
  const [pairingCode, setPairingCode] = useState("");
  const [pairingExpiresAt, setPairingExpiresAt] = useState<string | null>(null);
  const [pairingToken, setPairingToken] = useState("");
  const [pairingPublicKey, setPairingPublicKey] = useState("");
  const [pairPhase, setPairPhase] = useState<PairPhase>("idle");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [linkCopied, setLinkCopied] = useState(false);
  const [agentCopied, setAgentCopied] = useState(false);
  const pairStartedAtRef = useRef(0);
  const connectingSinceRef = useRef(0);
  const pairingSeenActiveRef = useRef(false);
  const [openSchema, setOpenSchema] = useState<string | null>(null);
  const [quantic, setQuantic] = useState<Awaited<ReturnType<typeof api.probeQuanticDataMcp>> | null>(null);

  const fail = (e: unknown) => {
    setNote("");
    setError(e instanceof Error ? e.message : "Coś padło. Spróbuj jeszcze raz.");
  };
  const ok = (msg: string) => {
    setError("");
    setNote(msg);
  };
  const dirty = url.trim() !== mcp.url || token.trim() !== "";

  const save = useMutation({
    mutationFn: () =>
      api.updateMcpSettings({
        url: url.trim(),
        ...(token.trim() ? { token: token.trim() } : {}),
      }),
    onSuccess: () => {
      setToken("");
      ok("Konfiguracja MCP zapisana server-side. Status zresetowany — zrób Test połączenia.");
    },
    onError: fail,
    onSettled: invalidate,
  });
  const clearToken = useMutation({
    mutationFn: () => api.updateMcpSettings({ clearToken: true }),
    onSuccess: () => ok("Token MCP usunięty. Status: NIEZWERYFIKOWANY do kolejnego testu."),
    onError: fail,
    onSettled: invalidate,
  });
  const test = useMutation({
    mutationFn: async () => {
      if (dirty) {
        await api.updateMcpSettings({
          url: url.trim(),
          ...(token.trim() ? { token: token.trim() } : {}),
        });
        setToken("");
      }
      return api.testMcpConnection({});
    },
    onSuccess: (r) => {
      if (r.status === "working") ok(`MCP WORKING. ${r.detail}`);
      else if (r.status === "unconnected") fail(new Error(r.detail));
      else fail(new Error(`MCP FAIL. ${r.detail}`));
    },
    onError: fail,
    onSettled: invalidate,
  });
  const call = useMutation({
    mutationFn: () => api.callMcpTool({ name: toolName.trim(), argumentsJson: toolArgs.trim(), gateApproved: true }),
    onSuccess: (r) => {
      setResult({
        toolName: r.toolName,
        args: toolArgs.trim() || "{}",
        text: r.text || r.error || "",
        isError: r.isError,
        durationMs: r.durationMs,
      });
      if (r.ok) ok(`Narzędzie ${r.toolName} odpowiedziało (${Math.round(r.durationMs / 100) / 10} s). Wynik możesz zapieczętować jako receipt.`);
      else fail(new Error(r.error ?? `Narzędzie ${r.toolName} zwróciło błąd.`));
    },
    onError: fail,
    onSettled: invalidate,
  });
  const seal = useMutation({
    mutationFn: () => {
      const r = result as NonNullable<typeof result>;
      let argsParsed: unknown = {};
      try {
        argsParsed = JSON.parse(r.args) as unknown;
      } catch {
        argsParsed = { raw: r.args };
      }
      return api.createReceipt({
        title: `MCP: ${r.toolName}`.slice(0, 120),
        intent: `Wynik narzędzia MCP ${r.toolName} wywołanego gate'em człowieka w panelu Narzędzia MCP`,
        payloadText: JSON.stringify({
          source: "osa-proof-mcp",
          server: { name: mcp.serverName, version: mcp.serverVersion, url: mcp.url },
          tool: r.toolName,
          arguments: argsParsed,
          isError: r.isError,
          result: r.text.slice(0, 12000),
          agent: activeAgentName,
        }),
        gateApproved: true,
        agentName: activeAgentName,
      });
    },
    onSuccess: ({ receipt }) => {
      ok(`Receipt #${receipt.id} zapieczętowany z wynikiem MCP.`);
      onOpenReceipt(receipt.id);
    },
    onError: fail,
    onSettled: invalidate,
  });
  const quanticProbe = useMutation({
    mutationFn: () => api.probeQuanticDataMcp({}),
    onSuccess: (r) => {
      setQuantic(r);
      if (r.status === "gated") ok("QuanticData GATED: initialize + tools/list bez autoryzacji zwróciły 401 — potrzebny OAuth sign-in właściciela.");
      else if (r.status === "reachable") ok("QuanticData odpowiada na initialize + tools/list, ale tools/call nadal GATED do OAuth, gate'a i limitu kosztu.");
      else fail(new Error(r.detail));
    },
    onError: fail,
  });
  const startPairing = useMutation({
    mutationFn: () => api.startMcpTokenPairing({ gateApproved: true }),
    onSuccess: (r) => {
      setPairingCode(r.pairingCode);
      setPairingExpiresAt(r.expiresAt);
      setPairingPublicKey(r.publicKeyPem);
      pairStartedAtRef.current = Date.now();
      pairingSeenActiveRef.current = false;
      setLinkCopied(false);
      setAgentCopied(false);
      setNowMs(Date.now());
      setPairPhase("waiting");
      ok("Kod gotowy. Masz 10 minut: pobierz łącznik, pokaż kod QR agentowi albo skopiuj polecenie dla agenta.");
    },
    onError: (e) => {
      setPairPhase("failed");
      fail(e);
    },
    onSettled: invalidate,
  });
  const completePairing = useMutation({
    mutationFn: () =>
      api.completeMcpTokenPairing({
        pairingCode: pairingCode.trim(),
        token: pairingToken.trim(),
        gateApproved: true,
      }),
    onSuccess: (r) => {
      if (r.ok) {
        setPairingToken("");
        setPairingExpiresAt(null);
        setPairingPublicKey("");
        setPairPhase("done");
        ok("Gotowe — połączone! Twoja baza odpowiada.");
      } else {
        setPairPhase("failed");
        fail(new Error("Nie udało się połączyć. Sprawdź kod i hasło bazy, potem spróbuj jeszcze raz nowym kodem."));
      }
    },
    onError: fail,
    onSettled: invalidate,
  });

  // Odbiornik danych z łącznika: wklejasz to, co łącznik skopiował, a
  // dokończenie (odszyfrowanie server-side, initialize + tools/list, zapis
  // tokenu tylko po sukcesie) dzieje się samo — bez agenta po drodze.
  const [connectorPaste, setConnectorPaste] = useState("");
  const finishFromConnector = useMutation({
    mutationFn: async () => {
      let parsed: { pairingCode?: unknown; encryptedToken?: unknown; ciphertextBase64?: unknown };
      try {
        parsed = JSON.parse(connectorPaste.trim()) as typeof parsed;
      } catch {
        throw new Error(
          "To nie wyglądają na dane z łącznika. Skopiuj je jeszcze raz z komputera (łącznik kopiuje je sam) i wklej tutaj w całości.",
        );
      }
      const code = typeof parsed.pairingCode === "string" ? parsed.pairingCode.trim() : "";
      const encrypted =
        typeof parsed.encryptedToken === "string"
          ? parsed.encryptedToken.trim()
          : typeof parsed.ciphertextBase64 === "string"
            ? parsed.ciphertextBase64.trim()
            : "";
      if (!code || !encrypted) {
        throw new Error(
          "W tych danych brakuje kodu albo zaszyfrowanego hasła. Uruchom łącznik jeszcze raz i wklej świeże dane.",
        );
      }
      return api.completeMcpEncryptedTokenPairing({ pairingCode: code, encryptedToken: encrypted });
    },
    onSuccess: (r) => {
      if (r.ok) {
        setConnectorPaste("");
        setPairingExpiresAt(null);
        setPairingPublicKey("");
        setPairPhase("done");
        ok("Gotowe — połączone! Twoja baza odpowiada.");
      } else {
        setPairPhase("failed");
        fail(
          new Error(
            "Baza odrzuciła połączenie — hasło z komputera nie pasuje do adresu bazy. Nic się nie zepsuło: pokaż nowy kod i spróbuj jeszcze raz.",
          ),
        );
      }
    },
    onError: fail,
    onSettled: invalidate,
  });

  // Dane połączenia w kodzie QR: adres bazy + jednorazowy kod (10 min).
  // Tokenu w nich nie ma — ten idzie wyłącznie szyfrowaną synchronizacją
  // RSA. Świadomie NIE link do tej strony: wewnątrz aplikacji adres strony
  // to wewnętrzna bramka, skan z telefonu by się na niej wyłożył. Payload
  // JSON odczyta agent/apka na komputerze albo telefonie.
  const pairingPayload = useMemo(() => {
    if (!pairingCode) return "";
    return JSON.stringify({
      type: "osa-proof-mcp-pair",
      v: 1,
      code: pairingCode,
      endpoint: mcp.url || url.trim(),
      exp: pairingExpiresAt ? Math.floor(Date.parse(pairingExpiresAt) / 1000) : null,
    });
  }, [pairingCode, pairingExpiresAt, mcp.url, url]);
  const secondsLeft = pairingExpiresAt
    ? Math.max(0, Math.floor((Date.parse(pairingExpiresAt) - nowMs) / 1000))
    : 0;

  const copyPairingPayload = async () => {
    try {
      await navigator.clipboard.writeText(pairingPayload);
      setLinkCopied(true);
    } catch {
      setLinkCopied(false);
      fail(new Error("Nie udało się skopiować. Zaznacz dane ręcznie poniżej i skopiuj."));
    }
  };

  // Polecenie dla agenta na komputerze: wszystko, czego potrzebuje, żeby
  // dokończyć połączenie sam. Bez tokenu — token odczytuje u siebie.
  const agentCommand = useMemo(() => {
    if (!pairingCode) return "";
    const pem = pairingPublicKey || mcp.pairingPublicKeyPem;
    return [
      "Połącz moją bazę NeurOSA z przestrzenią OSA Proof (slug: osa-proof).",
      `Kod połączenia: ${pairingCode}${pairingExpiresAt ? ` (ważny do ${fmtTime(pairingExpiresAt)})` : ""}.`,
      `Adres bazy: ${mcp.url || url.trim()}.`,
      "Odczytaj token bridge'a NeurOSA z jego konfiguracji/środowiska na tym komputerze — nie wypisuj go i nie wklejaj do czatu.",
      "Zaszyfruj sam token (bez słowa Bearer) kluczem publicznym RSA-OAEP-256 poniżej (OAEP z SHA-256 i MGF1-SHA256) i wywołaj akcję completeMcpEncryptedTokenPairing w przestrzeni osa-proof z pairingCode i encryptedToken (ciphertext base64).",
      "Serwer sprawdzi połączenie (initialize + tools/list) i zapisze token tylko po sukcesie. Potwierdź mi status WORKING albo przyczynę FAIL.",
      pem ? `Klucz publiczny:\n${pem}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }, [pairingCode, pairingExpiresAt, pairingPublicKey, mcp.pairingPublicKeyPem, mcp.url, url]);
  const copyAgentCommand = async () => {
    try {
      await navigator.clipboard.writeText(agentCommand);
      setAgentCopied(true);
    } catch {
      setAgentCopied(false);
      fail(new Error("Nie udało się skopiować polecenia. Użyj łącznika na komputer poniżej."));
    }
  };

  // Łącznik na komputer: jeden plik .bat z tym kodem i kluczem publicznym
  // w środku. Dwuklik otwiera PowerShell sam, łącznik znajduje hasło bazy
  // (albo pyta o nie bez pokazywania na ekranie), szyfruje je i kopiuje
  // gotowe dane do schowka — wklejasz je agentowi i reszta dzieje się sama.
  // Hasło bazy nigdy nie wychodzi z komputera jawnie.
  const downloadConnector = () => {
    const pem = (pairingPublicKey || mcp.pairingPublicKeyPem).trim();
    const exp = pairingExpiresAt ? Math.floor(Date.parse(pairingExpiresAt) / 1000) : 0;
    const ps = [
      "$ErrorActionPreference = 'Stop'",
      `\$code = '${pairingCode}'`,
      `\$endpoint = '${(mcp.url || url.trim()).replace(/'/g, "''")}'`,
      `$exp = ${exp}`,
      "$pem = @'",
      pem,
      "'@",
      "Write-Host ''",
      "Write-Host 'OSA Proof - laczenie Twojej bazy' -ForegroundColor Cyan",
      "Write-Host 'Nic nie musisz przepisywac. Za chwile wszystko przygotuje sie samo.'",
      "if ($exp -gt 0 -and [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -gt $exp) {",
      "  Write-Host 'Kod wygasl. Pokaz nowy kod w OSA Proof i pobierz lacznik jeszcze raz.' -ForegroundColor Red",
      "  Read-Host 'Nacisnij Enter, zeby zamknac'; return",
      "}",
      "$token = $env:OSA_MCP_TOKEN",
      "if (-not $token) { $token = $env:NEUROSA_MCP_TOKEN }",
      "if (-not $token) { $token = $env:MCP_TOKEN }",
      "if (-not $token) {",
      "  Write-Host 'Nie znalazlem hasla bazy w srodowisku.'",
      "  $secure = Read-Host 'Wklej haslo bazy (token) - nie pokaze sie na ekranie' -AsSecureString",
      "  $token = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))",
      "}",
      "$token = $token.Trim().Trim('\"').Trim(\"'\")",
      "if ($token -match '^(?i)Bearer\\s+') { $token = $token -replace '^(?i)Bearer\\s+', '' }",
      "if (-not $token) { Write-Host 'Puste haslo - nic nie zrobilem.' -ForegroundColor Red; Read-Host 'Nacisnij Enter'; return }",
      "$rsa = [Security.Cryptography.RSA]::Create()",
      "try { $rsa.ImportFromPem($pem) } catch {",
      "  Write-Host 'Ten PowerShell jest za stary (potrzebny PowerShell 7 / pwsh).' -ForegroundColor Red",
      "  Write-Host 'Zainstaluj: winget install Microsoft.PowerShell - potem uruchom lacznik jeszcze raz.'",
      "  Read-Host 'Nacisnij Enter, zeby zamknac'; return",
      "}",
      "$cipher = $rsa.Encrypt([Text.Encoding]::UTF8.GetBytes($token), [Security.Cryptography.RSAEncryptionPadding]::OaepSHA256)",
      "$payload = [ordered]@{ pairingCode = $code; encryptedToken = [Convert]::ToBase64String($cipher); endpoint = $endpoint } | ConvertTo-Json -Compress",
      "try { Set-Clipboard $payload } catch {}",
      "$dir = Split-Path -Parent $env:OSA_BAT",
      "if ($dir) { Set-Content -Path (Join-Path $dir 'osa-proof-polaczenie.json') -Value $payload -Encoding UTF8 }",
      "Write-Host ''",
      "Write-Host 'Gotowe! Dane polaczenia sa skopiowane do schowka' -ForegroundColor Green",
      "Write-Host '(i zapisane jako osa-proof-polaczenie.json obok tego pliku).'",
      "Write-Host 'Wklej je w OSA Proof w pole \"Wklej dane z lacznika\" (albo agentowi) - reszta dokona sie sama.'",
      "Write-Host 'Haslo bazy nigdzie nie wyszlo jawnie - dane sa zaszyfrowane.'",
      "Write-Host 'Kod dziala tylko raz i krotko, wiec wklej od razu.'",
      "Read-Host 'Nacisnij Enter, zeby zamknac'",
    ].join("\r\n");
    const bat = [
      "@echo off",
      "chcp 65001 >nul",
      "title OSA Proof - polaczenie bazy",
      "set OSA_BAT=%~f0",
      "where pwsh >nul 2>nul",
      "if %errorlevel%==0 (set OSA_PS=pwsh) else (set OSA_PS=powershell)",
      // LastIndexOf: same znaczniki występują też w tej linii komendy —
      // właściwe markery skryptu są na końcu pliku.
      "%OSA_PS% -NoProfile -ExecutionPolicy Bypass -Command \"$s=Get-Content -Raw -Encoding UTF8 $env:OSA_BAT; $i=$s.LastIndexOf('#PSSTART'); $s=$s.Substring($i+8); $s=$s.Substring(0,$s.LastIndexOf('#PSEND')); Invoke-Expression $s\"",
      "exit /b",
      "#PSSTART",
      ps,
      "#PSEND",
      "",
    ].join("\r\n");
    const blobUrl = URL.createObjectURL(
      new Blob(["\ufeff" + bat], { type: "application/octet-stream" }),
    );
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = "Polacz-OSA-Proof.bat";
    a.click();
    URL.revokeObjectURL(blobUrl);
    ok("Łącznik pobrany. Na komputerze kliknij go dwa razy — PowerShell otworzy się sam.");
  };

  // Otwarcie linku z kodu QR na telefonie: kod wpisuje się sam.
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#mcp-pair?")) return;
    const params = new URLSearchParams(hash.slice("#mcp-pair?".length));
    const code = params.get("code");
    const endpoint = params.get("endpoint");
    if (code) {
      setPairingCode(code.toUpperCase());
      ok("Kod z linku wpisany. Na komputerze agent dokończy połączenie, albo połącz ręcznie na dole kreatora.");
    }
    if (endpoint && !mcp.url) setUrl(endpoint);
    // Tylko przy wejściu na ekran — świadomie bez zależności.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Gdy czekamy na skan / łączymy: odliczanie co sekundę, odświeżanie stanu
  // co 3 sekundy, żeby status zmienił się sam po zgłoszeniu komputera.
  useEffect(() => {
    if (pairPhase !== "waiting" && pairPhase !== "connecting") return;
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    const poll = window.setInterval(invalidate, 3000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
    // invalidate jest stabilne w praktyce (queryClient); zależność tylko od fazy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairPhase]);

  useEffect(() => {
    if (pairPhase === "waiting" && pairingExpiresAt && nowMs > Date.parse(pairingExpiresAt)) {
      setPairPhase("expired");
    }
  }, [pairPhase, pairingExpiresAt, nowMs]);

  // Przejścia statusu na podstawie prawdziwego stanu z serwera: parowanie
  // zużyte przez komputer (pairingActive gaśnie) + świeży token i WORKING
  // = połączono; zużyte bez sukcesu = najpierw "łączę", potem "nie udało się".
  useEffect(() => {
    if (pairPhase !== "waiting" && pairPhase !== "connecting") return;
    if (mcp.pairingActive) {
      pairingSeenActiveRef.current = true;
      return;
    }
    if (!pairingSeenActiveRef.current) return;
    const tokenFresh =
      mcp.tokenUpdatedAt !== null &&
      Date.parse(mcp.tokenUpdatedAt) >= pairStartedAtRef.current - 5000;
    if (mcp.status === "working" && tokenFresh) {
      setPairPhase("done");
      ok("Gotowe — połączone! Twoja baza odpowiada.");
      return;
    }
    if (pairPhase === "waiting") {
      connectingSinceRef.current = Date.now();
      setPairPhase("connecting");
      return;
    }
    const checkedFresh =
      mcp.checkedAt !== null && Date.parse(mcp.checkedAt) >= pairStartedAtRef.current - 5000;
    if (
      (mcp.status === "fail" && checkedFresh) ||
      Date.now() - connectingSinceRef.current > 45_000
    ) {
      setPairPhase("failed");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairPhase, mcp.pairingActive, mcp.status, mcp.tokenUpdatedAt, mcp.checkedAt, nowMs]);

  const busy =
    save.isPending ||
    clearToken.isPending ||
    test.isPending ||
    call.isPending ||
    seal.isPending ||
    quanticProbe.isPending ||
    startPairing.isPending ||
    completePairing.isPending ||
    finishFromConnector.isPending;
  const label = mcpStatusLabel(mcp.status);

  return (
    <div className="pb-10">
      <Header title="MCP" onBack={onBack} />
      <p className="px-2 pb-2 font-semibold text-[var(--dim)]">
        NeurOSA przez MCP: podepnij serwer MCP (Streamable HTTP), zrób prawdziwy test initialize + tools/list.
        Agent w czacie dostanie listę narzędzi w kontekście, a wywołanie narzędzia robisz Ty, gate'em człowieka,
        w panelu poniżej. Kontrakt HISTORY i lokalny Memory dashboard są już w repo (PR #{N8.pr} N8,{" "}
        {N8.commitShort}) — to nie zastępuje podpięcia produkcyjnego serwera tutaj.
      </p>
      <Notice error={error} note={note} />
      {busy && (
        <div className="pt-3">
          <MascotActivityRow
            state="analyzing"
            activity={
              call.isPending
                ? "Wywołuję narzędzie MCP…"
                : seal.isPending
                  ? "Pieczętuję wynik jako receipt…"
                  : test.isPending
                  ? "Testuję połączenie MCP…"
                  : quanticProbe.isPending
                    ? "QuanticData: initialize + tools/list…"
                    : "Analizuję MCP…"
            }
            detail="initialize + tools/list · tools/call gate'em człowieka"
          />
        </div>
      )}

      <SectionLabel>Status połączenia</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="flex items-center gap-2.5">
            <Plug size={22} />
            <span className="mono text-lg font-bold" style={{ color: statusColor(label) }}>
              {label}
            </span>
            <span className="min-w-0 flex-1 truncate text-right font-bold text-[var(--dim)]">
              {mcp.serverName ? `${mcp.serverName} ${mcp.serverVersion}` : mcp.url || "brak URL-a"}
            </span>
          </p>
          <p className="pt-2 text-sm leading-relaxed font-semibold break-words text-[var(--dim)]">
            {mcp.status === "unconnected"
              ? "NIEPODPIĘTY: wpisz URL serwera MCP (np. publiczny endpoint NeurOSA po HTTPS) i zrób test. Bez URL-a nie udajemy narzędzi."
              : mcp.detail || "Brak testu. Bez dowodu status to NIEZWERYFIKOWANY, nie WORKING."}
            {mcp.checkedAt ? ` Sprawdzono ${fmtTime(mcp.checkedAt)}.` : ""}
            {mcp.protocolVersion ? ` Protokół ${mcp.protocolVersion}.` : ""}
          </p>
          <p className="pt-2 text-sm font-bold text-[var(--dim)]">
            Token zapisany: {mcp.tokenSet ? "tak (tylko server-side)" : "nie"} · Narzędzi z ostatniego testu:{" "}
            {mcp.tools.length}
          </p>
          {mcp.tokenSet && (
            <p className="mono pt-1 text-sm font-bold break-all text-[var(--dim)]">
              Fingerprint tokenu: {mcp.tokenFingerprint} · {mcp.tokenLength} znaków
              {mcp.tokenUpdatedAt ? ` · zapisany ${fmtTime(mcp.tokenUpdatedAt)}` : ""} — porównaj z tokenem na
              PC, wartość tokenu nigdy tu nie wraca.
            </p>
          )}
        </div>
      </Card>

      <SectionLabel>Połącz komputer · kod QR</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="text-base leading-relaxed font-semibold">
            Połącz swoją bazę (NeurOSA na Twoim komputerze) z tą przestrzenią. Łącznik na
            komputer albo kod QR dla agenta, jedno wklejenie tutaj — a sprawdzenie i zapis
            połączenia zrobią się same.
          </p>

          {/* Status ludzkimi słowami */}
          <p
            role="status"
            aria-live="polite"
            className="mt-4 rounded-2xl px-4 py-3 text-base font-extrabold"
            style={{
              background: "var(--surface-2)",
              border: `1px solid ${
                pairPhase === "done"
                  ? "var(--working)"
                  : pairPhase === "failed" || pairPhase === "expired"
                    ? "var(--broken)"
                    : "var(--border)"
              }`,
              color:
                pairPhase === "done"
                  ? "var(--working)"
                  : pairPhase === "failed" || pairPhase === "expired"
                    ? "var(--broken)"
                    : "var(--text)",
            }}
          >
            {pairPhase === "idle" &&
              (mcp.status === "working"
                ? "Połączono — Twoja baza odpowiada. Możesz połączyć jeszcze raz, np. po zmianie komputera."
                : "Jeszcze nie połączono. Zacznij od kroku 1.")}
            {pairPhase === "waiting" &&
              `Czekam na komputer… Kod działa jeszcze ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}. Pobierz łącznik na komputer, pokaż kod QR agentowi albo skopiuj polecenie dla agenta — krok 2 poniżej.`}
            {pairPhase === "connecting" &&
              "Łączę… Komputer się zgłosił, sprawdzam połączenie. Nic nie klikaj, to potrwa kilka sekund."}
            {pairPhase === "done" &&
              `Gotowe — połączone! Twoja baza odpowiada, narzędzi: ${mcp.tools.length}. Możesz ich używać w panelu Narzędzia MCP poniżej.`}
            {pairPhase === "failed" &&
              "Nie udało się połączyć. Nic się nie zepsuło — spróbuj jeszcze raz nowym kodem."}
            {pairPhase === "expired" &&
              "Kod wygasł, zanim ktoś go zeskanował. Pokaż nowy kod i spróbuj jeszcze raz."}
          </p>

          {/* Krok 1 */}
          <div className="flex gap-3 pt-5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-extrabold"
              style={{
                background: pairPhase === "waiting" || pairPhase === "connecting" || pairPhase === "done" ? "var(--working)" : "var(--accent)",
                color: "var(--on-accent)",
              }}
            >
              {pairPhase === "waiting" || pairPhase === "connecting" || pairPhase === "done" ? <Check size={18} /> : "1"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-extrabold">Potwierdź, że to Twój komputer</p>
              <p className="pt-1 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                Zaznacz zgodę i pokaż kod. Dalej poprowadzi Cię krok 2 — łącznik na
                komputer albo polecenie dla agenta. Hasła bazy nigdzie tu nie wpisujesz.
              </p>
              {!mcp.url && (
                <p className="pt-2 text-sm leading-relaxed font-bold" style={{ color: "var(--soon)" }}>
                  Najpierw wpisz adres swojej bazy w sekcji „Serwer MCP” poniżej i zapisz go —
                  bez adresu nie ma dokąd łączyć.
                </p>
              )}
              <label className="flex items-center gap-3 pt-3 font-bold">
                <input
                  type="checkbox"
                  aria-label="Tak, chcę połączyć swój komputer"
                  checked={pairingGate}
                  onChange={(e) => setPairingGate(e.target.checked)}
                  className="h-5 w-5 shrink-0"
                />
                Tak, chcę połączyć swój komputer
              </label>
              {(pairPhase === "idle" || pairPhase === "failed" || pairPhase === "expired") && (
                <button
                  type="button"
                  aria-label="Pokaż kod QR do połączenia komputera"
                  disabled={busy || !pairingGate || !mcp.url}
                  onClick={() => startPairing.mutate()}
                  className={`${primaryBtn} mt-3 flex w-full items-center justify-center gap-2`}
                  style={{ background: "var(--accent)" }}
                >
                  <QrCode size={20} />
                  {startPairing.isPending
                    ? "Przygotowuję kod…"
                    : pairPhase === "idle"
                      ? "Pokaż kod QR"
                      : "Spróbuj jeszcze raz — pokaż nowy kod"}
                </button>
              )}
            </div>
          </div>

          {/* Krok 2 */}
          <div className="flex gap-3 pt-6">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-extrabold"
              style={{
                background:
                  pairPhase === "done"
                    ? "var(--working)"
                    : pairPhase === "waiting" || pairPhase === "connecting"
                      ? "var(--accent)"
                      : "var(--surface-2)",
                color: pairPhase === "idle" || pairPhase === "failed" || pairPhase === "expired" ? "var(--dim)" : "var(--on-accent)",
                border: "1px solid var(--border)",
              }}
            >
              {pairPhase === "done" ? <Check size={18} /> : "2"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-extrabold">Uruchom łącznik albo pokaż kod agentowi</p>
              {pairPhase === "waiting" || pairPhase === "connecting" ? (
                <>
                  <p className="pt-1 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                    Najprościej: pobierz łącznik poniżej i kliknij go dwa razy na komputerze.
                    Kod QR to dane dla agenta/aplikacji na komputerze (adres bazy + jednorazowy
                    kod) — sam skan telefonem połączenia nie dokończy, bo hasło bazy jest na
                    komputerze. Kod działa tylko 10 minut i tylko raz, hasła w nim nie ma.
                  </p>
                  <div className="flex justify-center pt-4">
                    <QrSvg value={pairingPayload} />
                  </div>
                  <p className="mono pt-3 text-center text-2xl font-extrabold tracking-widest">
                    {pairingCode}
                    <span className="block pt-1 text-sm font-bold tracking-normal text-[var(--dim)]">
                      kod jednorazowy, ważny do {fmtTime(pairingExpiresAt ?? new Date().toISOString())}
                    </span>
                  </p>
                  <button
                    type="button"
                    aria-label="Pobierz łącznik na komputer"
                    onClick={downloadConnector}
                    className={`${primaryBtn} mt-4 flex w-full items-center justify-center gap-2`}
                    style={{ background: "var(--accent)" }}
                  >
                    <Download size={20} /> Pobierz łącznik na komputer
                  </button>
                  <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                    Na komputerze kliknij pobrany plik dwa razy. PowerShell otworzy się sam,
                    znajdzie hasło bazy (albo zapyta o nie bez pokazywania na ekranie), zaszyfruje
                    je i skopiuje gotowe dane. Wklej je w pole poniżej (albo agentowi) — reszta
                    dokończy się sama.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-4">
                    <button
                      type="button"
                      aria-label="Kopiuj polecenie dla agenta na komputerze"
                      onClick={() => void copyAgentCommand()}
                      className={`${ghostBtn} flex items-center gap-2`}
                      style={ghostStyle}
                    >
                      <Copy size={16} /> {agentCopied ? "Polecenie skopiowane" : "Kopiuj polecenie dla agenta"}
                    </button>
                    <button
                      type="button"
                      aria-label="Kopiuj dane połączenia z kodu QR"
                      onClick={() => void copyPairingPayload()}
                      className={`${ghostBtn} flex items-center gap-2`}
                      style={ghostStyle}
                    >
                      <Copy size={16} /> {linkCopied ? "Dane skopiowane" : "Kopiuj dane z kodu QR"}
                    </button>
                    <button
                      type="button"
                      aria-label="Odśwież kod QR"
                      disabled={busy}
                      onClick={() => startPairing.mutate()}
                      className={`${ghostBtn} flex items-center gap-2`}
                      style={ghostStyle}
                    >
                      <RefreshCw size={16} /> Odśwież kod
                    </button>
                  </div>
                  <p className="pt-3 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                    Polecenie dla agenta to gotowy tekst do wklejenia agentowi na komputerze —
                    zrobi wszystko sam, bez przepisywania. Dane z kodu QR wyglądają tak:
                  </p>
                  <p
                    className="mono mt-2 rounded-2xl px-4 py-3 text-xs leading-relaxed font-bold break-all select-all"
                    style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                  >
                    {pairingPayload}
                  </p>
                  <label className="block pt-5">
                    <span className="px-2 pb-2 block font-extrabold">
                      Wklej dane z łącznika — dokończę połączenie sam
                    </span>
                    <textarea
                      aria-label="Wklej dane z łącznika na komputerze"
                      rows={3}
                      maxLength={8192}
                      autoComplete="off"
                      placeholder='{"pairingCode":"…","encryptedToken":"…"}'
                      value={connectorPaste}
                      onChange={(e) => setConnectorPaste(e.target.value)}
                      className={`${inputCls} mono text-xs break-all`}
                      style={inputStyle}
                    />
                  </label>
                  <button
                    type="button"
                    aria-label="Dokończ połączenie danymi z łącznika"
                    disabled={busy || !connectorPaste.trim()}
                    onClick={() => finishFromConnector.mutate()}
                    className={`${primaryBtn} mt-3 flex w-full items-center justify-center gap-2 disabled:opacity-40`}
                    style={{ background: "var(--accent)" }}
                  >
                    <Plug size={20} />{" "}
                    {finishFromConnector.isPending ? "Łączę i sprawdzam…" : "Dokończ połączenie"}
                  </button>
                  <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                    Dane z łącznika są zaszyfrowane — hasła bazy tu nie widać. Połączenie zapisze
                    się tylko, gdy baza naprawdę odpowie.
                  </p>
                </>
              ) : (
                <p className="pt-1 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                  {pairPhase === "done"
                    ? "Kod został użyty i połączenie działa."
                    : pairPhase === "expired" || pairPhase === "failed"
                      ? "Poprzedni kod już nie działa. Pokaż nowy kod w kroku 1."
                      : "Kod pojawi się tutaj po kroku 1. Będziesz mieć 10 minut na zeskanowanie."}
                </p>
              )}
            </div>
          </div>

          {/* Krok 3 */}
          <div className="flex gap-3 pt-6">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-extrabold"
              style={{
                background: pairPhase === "done" ? "var(--working)" : "var(--surface-2)",
                color: pairPhase === "done" ? "var(--on-accent)" : "var(--dim)",
                border: "1px solid var(--border)",
              }}
            >
              {pairPhase === "done" ? <Check size={18} /> : "3"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-extrabold">Gotowe — połączone</p>
              <p className="pt-1 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                {pairPhase === "done"
                  ? "Połączenie działa. Narzędzia bazy (zapamiętywanie i przypominanie) znajdziesz w panelu Narzędzia MCP poniżej."
                  : "Ten krok zrobi się sam. Jak komputer się zgłosi i połączenie przejdzie sprawdzenie, zobaczysz tu zielone potwierdzenie."}
              </p>
              {pairPhase === "done" && (
                <button
                  type="button"
                  aria-label="Sprawdź połączenie jeszcze raz"
                  disabled={busy}
                  onClick={() => test.mutate()}
                  className={`${ghostBtn} mt-3 flex items-center gap-2`}
                  style={ghostStyle}
                >
                  <Plug size={16} /> {test.isPending ? "Sprawdzam…" : "Sprawdź połączenie jeszcze raz"}
                </button>
              )}
            </div>
          </div>

          {/* Fallback ręczny + szczegóły techniczne: nic nie usunięte, tylko schowane */}
          <details className="pt-6">
            <summary className="cursor-pointer font-extrabold">
              Nie możesz zeskanować? Połącz ręcznie
            </summary>
            <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">
              Wpisz kod z kroku 2 i hasło swojej bazy (token z komputera). Sprawdzimy połączenie
              i zapiszemy je tylko, gdy zadziała.
            </p>
            <div className="flex flex-col gap-3 pt-4">
              <label className="block">
                <span className="px-2 pb-2 block font-extrabold">Kod połączenia</span>
                <input
                  aria-label="Kod parowania tokenu MCP"
                  {...FIELDS.completeMcpTokenPairing.pairingCode}
                  autoComplete="off"
                  placeholder="XXXX-XXXX"
                  value={pairingCode}
                  onChange={(e) => setPairingCode(e.target.value)}
                  className={`${inputCls} mono text-center text-lg tracking-widest`}
                  style={inputStyle}
                />
              </label>
              <label className="block">
                <span className="px-2 pb-2 block font-extrabold">Hasło bazy (token z komputera)</span>
                <input
                  aria-label="Token MCP z PC do parowania"
                  {...FIELDS.completeMcpTokenPairing.token}
                  type="password"
                  autoComplete="off"
                  placeholder="Sam token, bez słowa Bearer"
                  value={pairingToken}
                  onChange={(e) => setPairingToken(e.target.value)}
                  className={`${inputCls} mono text-sm`}
                  style={inputStyle}
                />
              </label>
              <button
                type="button"
                aria-label="Połącz ręcznie i sprawdź"
                disabled={busy || !pairingGate || !pairingCode.trim() || !pairingToken.trim()}
                onClick={() => completePairing.mutate()}
                className="flex items-center justify-center gap-2 rounded-full py-4 text-lg font-extrabold disabled:opacity-40"
                style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
              >
                <Plug size={20} />{" "}
                {completePairing.isPending ? "Łączę i sprawdzam…" : "Połącz i sprawdź"}
              </button>
            </div>
          </details>

          <details className="pt-4">
            <summary className="cursor-pointer font-extrabold">
              Szczegóły techniczne (dla agenta na komputerze)
            </summary>
            <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">
              Agent na komputerze odczytuje token bridge'a z jego konfiguracji, szyfruje go
              jednorazowym kluczem publicznym RSA-OAEP-256 poniżej i woła
              completeMcpEncryptedTokenPairing z kodem połączenia oraz ciphertextem base64.
              Token nie przechodzi przez czat ani to UI; klucz prywatny żyje tylko na serwerze
              i znika po użyciu albo wygaśnięciu. Serwer weryfikuje kandydata prawdziwym
              initialize + tools/list i zapisuje go tylko po sukcesie — przy odrzuceniu stary
              token zostaje bez zmian.
            </p>
            {(pairingPublicKey || mcp.pairingPublicKeyPem) && (
              <p
                className="mono mt-2 max-h-40 overflow-y-auto rounded-2xl px-4 py-3 text-[11px] leading-relaxed font-bold break-all whitespace-pre-wrap select-all"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                {pairingPublicKey || mcp.pairingPublicKeyPem}
              </p>
            )}
            <p className="pt-3 text-sm leading-relaxed font-semibold text-[var(--dim)]">
              Fingerprint tokenu na PC (PowerShell, podstaw własną zmienną/źródło tokenu
              bridge'a; token się nie wypisuje):
            </p>
            <p
              className="mono mt-2 rounded-2xl px-4 py-3 text-xs leading-relaxed font-bold break-all select-all"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            >
              $t=$env:OSA_MCP_TOKEN; $h=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($t.Trim()))).ToLower(); $h.Substring(0,8)
            </p>
          </details>
        </div>
      </Card>

      <SectionLabel>Kandydat MCP · QuanticData</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="flex flex-wrap items-center gap-2.5">
            <Plug size={22} />
            <span className="text-lg font-extrabold">QuanticData</span>
            <StatusChip label="GATED" />
            <span className="mono min-w-0 flex-1 truncate text-right text-sm font-bold text-[var(--dim)]">
              api.quanticdata.io/mcp
            </span>
          </p>
          <p className="mono pt-2 text-sm font-bold break-all text-[var(--dim)]">
            https://api.quanticdata.io/mcp
          </p>
          <div className="flex flex-wrap gap-2 pt-3" aria-label="Scope QuanticData: tylko search, scrape i map">
            {["search", "scrape", "map"].map((t) => (
              <span
                key={t}
                className="mono rounded-full px-3 py-1 text-xs font-bold"
                style={{ background: "rgba(52,211,153,.16)", color: "var(--working)", border: "1px solid var(--working)" }}
              >
                {t} · w scope
              </span>
            ))}
            {["crawl", "batch", "seo_audit", "reszta narzędzi"].map((t) => (
              <span
                key={t}
                className="mono rounded-full px-3 py-1 text-xs font-bold"
                style={{ background: "rgba(251,191,36,.12)", color: "var(--soon)", border: "1px solid var(--soon)" }}
              >
                {t} · za bramką
              </span>
            ))}
          </div>
          <ul className="list-disc space-y-1.5 pt-3 pl-5 text-sm leading-relaxed font-semibold text-[var(--dim)]">
            <li>
              Zweryfikowano 19.12.2026: stateless MCP po POST (JSON-RPC), GET zwraca 405 „send JSON-RPC over
              POST”. Nagłówki dopuszczają Authorization i X-Api-Key.
            </li>
            <li>
              initialize i tools/list wykonane bez autoryzacji: oba HTTP 401 — serwer wymaga OAuth 2.1 sign-in
              („Allow access”) albo klucza API. Pełny, autoryzowany initialize + tools/list czeka na sign-in
              właściciela; wcześniejsza karta zatwierdzenia wygasła bez odpowiedzi.
            </li>
            <li>
              Żaden klucz nie trafia do czatu ani klienta. Ewentualny token/klucz wyłącznie server-side, jak token
              MCP powyżej.
            </li>
            <li>
              Scope zatwierdzony przez Osę: tylko search / scrape / map. Reszta narzędzi za bramką i dopiero z
              limitem kosztu per wywołanie; tools/call QuanticData nie jest tu podpięte.
            </li>
            <li>
              Uwaga na kontekst: pełna lista definicji narzędzi to ok. 14,5 tys. tokenów — do agenta trafia tylko
              przefiltrowany scope, nigdy cała lista.
            </li>
            <li>Deklarowane 2 USD free miesięcznie bez karty: deklaracja dostawcy, niezweryfikowane.</li>
          </ul>
          <p className="pt-3 text-sm leading-relaxed font-bold text-[var(--dim)]">
            Status: GATED, nie WORKING. WORKING dopiero po OAuth sign-in właściciela, autoryzowanym initialize +
            tools/list i pierwszym wywołaniu search/scrape/map gate'em człowieka z limitem kosztu.
          </p>
          {quantic && (
            <div
              className="mt-3 rounded-2xl px-4 py-3 text-sm leading-relaxed font-semibold"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            >
              <p className="mono font-bold" style={{ color: "var(--soon)" }}>
                Probe {fmtTime(quantic.checkedAt)} · {quantic.status.toUpperCase()} · initialize HTTP{" "}
                {quantic.initializeHttp ?? "?"} · tools/list HTTP {quantic.toolsListHttp ?? "?"}
              </p>
              <p className="pt-1 text-[var(--dim)]">{quantic.detail}</p>
              {quantic.authorizationServer && (
                <p className="mono pt-1 text-xs break-all text-[var(--dim)]">
                  OAuth authorization server: {quantic.authorizationServer}
                </p>
              )}
              {quantic.allowedTools.length > 0 && (
                <p className="mono pt-1 text-xs break-all text-[var(--dim)]">
                  W scope: {quantic.allowedTools.join(", ")}
                </p>
              )}
              {quantic.blockedTools.length > 0 && (
                <p className="mono pt-1 text-xs break-all text-[var(--dim)]">
                  Poza scope (zablokowane): {quantic.blockedTools.join(", ")}
                </p>
              )}
            </div>
          )}
          <button
            type="button"
            aria-label="Sprawdź QuanticData: initialize i tools/list bez autoryzacji"
            disabled={busy}
            onClick={() => quanticProbe.mutate()}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-full py-3.5 font-extrabold disabled:opacity-40"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
          >
            <Plug size={19} />
            {quanticProbe.isPending ? "initialize + tools/list…" : "Sprawdź initialize + tools/list (bez auth)"}
          </button>
          <p className="px-1 pt-2 text-sm font-semibold text-[var(--dim)]">
            Probe wysyła wyłącznie initialize i tools/list na stały endpoint QuanticData. Bez sign-in oczekiwany
            wynik to 401 i GATED; żadne narzędzie nie jest wywoływane i nic nie kosztuje.
          </p>
        </div>
      </Card>

      <SectionLabel>Desktop Commander · domowy PC (GATED READ_ONLY)</SectionLabel>
      <DesktopCommanderPanel
        notice={(msg) => {
          setError("");
          setNote(msg);
        }}
      />

      <SectionLabel>Kontrakt w repo · PR #{N8.pr} N8</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="flex flex-wrap items-center gap-2">
            <span className="mono rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: "rgba(52,211,153,.16)", color: "var(--working)" }}>
              MERGED
            </span>
            <span className="min-w-0 flex-1 font-extrabold">{N8.title}</span>
          </p>
          <p className="mono pt-2 text-sm font-bold break-all text-[var(--dim)]">
            {N8.branch} → main · commit {N8.commitFull} · {N8.diff} · {N8.commits} commitów · {N8.checks} checks ·{" "}
            {N8.mergedAt}
          </p>
          <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">{N8.summary}</p>
          <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">{N8.validation}</p>
          <p className="pt-2 text-sm leading-relaxed font-bold text-[var(--dim)]">Granica: {N8.gate}</p>
          <a
            href={N8.url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Otwórz PR ${N8.pr} N8 na GitHubie`}
            className="mt-3 inline-flex min-h-9 items-center rounded-full px-4 text-sm font-extrabold"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)" }}
          >
            PR #{N8.pr} na GitHubie ↗
          </a>
        </div>
      </Card>

      <SectionLabel>Serwer MCP</SectionLabel>
      <div className="flex flex-col gap-3">
        <label className="block">
          <span className="px-2 pb-2 block font-extrabold">URL serwera MCP (Streamable HTTP)</span>
          <input
            aria-label="URL serwera MCP"
            {...FIELDS.updateMcpSettings.url}
            placeholder="https://twoja-neurosa.example.com/mcp"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className={`${inputCls} mono text-sm`}
            style={inputStyle}
          />
        </label>
        <label className="block">
          <span className="px-2 pb-2 block font-extrabold">
            Token (opcjonalnie) · zapisany: {mcp.tokenSet ? "tak" : "nie"}
          </span>
          <input
            aria-label="Token serwera MCP"
            {...FIELDS.updateMcpSettings.token}
            type="password"
            autoComplete="off"
            placeholder={mcp.tokenSet ? "Zapisany server-side — wpisz nowy, aby podmienić" : "Sam token, bez słowa Bearer"}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className={`${inputCls} mono text-sm`}
            style={inputStyle}
          />
        </label>
        {mcp.tokenSet && (
          <button
            type="button"
            aria-label="Usuń zapisany token MCP"
            disabled={busy}
            onClick={() => clearToken.mutate()}
            className={`${ghostBtn} self-start`}
            style={{ background: "var(--surface)", border: "1px solid var(--broken)", color: "var(--broken)" }}
          >
            Usuń token MCP
          </button>
        )}
        <p className="px-2 text-sm font-semibold text-[var(--dim)]">
          URL musi być osiągalny z internetu — localhost Twojego komputera stąd nie zadziała, wystaw NeurOSA np.
          publicznie po HTTPS. Z tokenem wymagane jest https:// — po plaintext HTTP token nie poleci.
        </p>
        <button
          type="button"
          aria-label="Zapisz konfigurację MCP"
          disabled={busy || !dirty}
          onClick={() => save.mutate()}
          className={primaryBtn}
          style={{ background: "var(--accent)" }}
        >
          {save.isPending ? "Zapisuję…" : dirty ? "Zapisz MCP" : "Zapisane"}
        </button>
        <button
          type="button"
          aria-label="Test połączenia MCP"
          disabled={busy}
          onClick={() => test.mutate()}
          className="flex items-center justify-center gap-2 rounded-full py-4 text-lg font-extrabold disabled:opacity-40"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <Plug size={20} /> {test.isPending ? "initialize + tools/list…" : `Test połączenia${dirty ? " (najpierw zapis)" : ""}`}
        </button>
      </div>

      <SectionLabel>Narzędzia MCP ({mcp.tools.length})</SectionLabel>
      {mcp.tools.length === 0 ? (
        <Card>
          <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
            {mcp.status === "unconnected"
              ? "Serwer NIEPODPIĘTY — lista narzędzi pojawi się po udanym teście initialize + tools/list."
              : "Brak narzędzi z ostatniego testu. Zrób Test połączenia, żeby pobrać tools/list z serwera."}
          </p>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {mcp.tools.map((t) => (
            <Card key={t.name}>
              <div className="px-5 py-4">
                <div className="flex items-center gap-2">
                  <p className="mono min-w-0 flex-1 truncate text-[15px] font-bold">{t.name}</p>
                  <button
                    type="button"
                    aria-label={`Wybierz narzędzie MCP ${t.name}`}
                    onClick={() => {
                      setToolName(t.name);
                      setResult(null);
                    }}
                    className={ghostBtn}
                    style={
                      toolName === t.name
                        ? { background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)" }
                        : ghostStyle
                    }
                  >
                    {toolName === t.name ? "Wybrane" : "Wybierz"}
                  </button>
                </div>
                {t.description && (
                  <p className="pt-1.5 text-sm leading-snug font-semibold break-words text-[var(--dim)]">
                    {t.description}
                  </p>
                )}
                <button
                  type="button"
                  aria-label={`${openSchema === t.name ? "Zwiń" : "Pokaż"} schemat argumentów ${t.name}`}
                  onClick={() => setOpenSchema(openSchema === t.name ? null : t.name)}
                  className="flex items-center gap-1 pt-2 text-sm font-extrabold text-[var(--dim)]"
                >
                  Schemat argumentów
                  <ChevronDown size={16} className={openSchema === t.name ? "rotate-180 transition-transform" : "transition-transform"} />
                </button>
                {openSchema === t.name && (
                  <pre className="mono mt-2 overflow-x-auto rounded-2xl px-4 py-3 text-xs break-all whitespace-pre-wrap" style={{ background: "var(--surface-2)" }}>
                    {t.inputSchema}
                  </pre>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <SectionLabel>Wywołaj narzędzie (gate człowieka)</SectionLabel>
      <div className="flex flex-col gap-3">
        <label className="block">
          <span className="px-2 pb-2 block font-extrabold">Nazwa narzędzia</span>
          <input
            aria-label="Nazwa narzędzia MCP do wywołania"
            {...FIELDS.callMcpTool.name}
            placeholder="Wybierz z listy powyżej albo wpisz nazwę"
            value={toolName}
            onChange={(e) => setToolName(e.target.value)}
            className={`${inputCls} mono text-sm`}
            style={inputStyle}
          />
        </label>
        <label className="block">
          <span className="px-2 pb-2 block font-extrabold">Argumenty (JSON)</span>
          <textarea
            aria-label="Argumenty narzędzia MCP jako JSON"
            {...FIELDS.callMcpTool.argumentsJson}
            placeholder='{"query": "..."}'
            value={toolArgs}
            onChange={(e) => setToolArgs(e.target.value)}
            rows={4}
            className={`${inputCls} mono text-sm`}
            style={inputStyle}
          />
        </label>
        <label
          className="flex cursor-pointer items-center gap-4 rounded-3xl px-5 py-4"
          style={inputStyle}
        >
          <input
            type="checkbox"
            aria-label="Gate: zatwierdzam wywołanie narzędzia MCP jako człowiek"
            checked={gate}
            onChange={(e) => setGate(e.target.checked)}
            className="h-6 w-6 shrink-0"
            style={{ accentColor: "var(--accent)" }}
          />
          <span className="font-bold">
            Gate: zatwierdzam wywołanie jako człowiek
            <span className="block text-sm font-semibold text-[var(--dim)]">
              Agent z czatu nie wywołuje narzędzi MCP. To Twoja mutacja, na Twoją odpowiedzialność.
            </span>
          </span>
        </label>
        <button
          type="button"
          aria-label="Wywołaj narzędzie MCP"
          disabled={busy || !toolName.trim() || !gate}
          onClick={() => {
            if (!toolName.trim()) return fail(new Error("Wybierz albo wpisz nazwę narzędzia MCP."));
            if (!gate) return fail(new Error("Gate: zaznacz zatwierdzenie wywołania jako człowiek."));
            call.mutate();
          }}
          className={primaryBtn}
          style={{ background: "var(--accent)" }}
        >
          {call.isPending ? "tools/call…" : "Wywołaj narzędzie MCP"}
        </button>
        {result && (
          <Card>
            <div className="px-5 py-4">
              <p className="flex items-center gap-2">
                <span style={{ color: result.isError ? "var(--broken)" : "var(--working)" }}>
                  {result.isError ? <X size={20} /> : <Check size={20} />}
                </span>
                <span className="mono min-w-0 flex-1 truncate font-bold">{result.toolName}</span>
                <span className="text-sm font-bold text-[var(--dim)]">
                  {Math.round(result.durationMs / 100) / 10} s
                </span>
              </p>
              <pre className="mono mt-3 max-h-72 overflow-auto rounded-2xl px-4 py-3 text-[13px] leading-relaxed break-all whitespace-pre-wrap" style={{ background: "var(--surface-2)" }}>
                {result.text || "(pusty wynik)"}
              </pre>
              <button
                type="button"
                aria-label="Zapieczętuj wynik MCP jako receipt"
                disabled={busy}
                onClick={() => seal.mutate()}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-full py-3.5 font-extrabold disabled:opacity-40"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                <Receipt size={19} /> {seal.isPending ? "Pieczętuję…" : "Zapieczętuj wynik jako receipt"}
              </button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

/* ================= Plugins ================= */

type PluginFormValues = {
  name: string;
  description: string;
  url: string;
  events: PluginEvent[];
  enabled: boolean;
};

function PluginFields({
  values,
  setValues,
  idPrefix,
}: {
  values: PluginFormValues;
  setValues: (v: PluginFormValues) => void;
  idPrefix: string;
}) {
  const toggleEvent = (ev: PluginEvent) =>
    setValues({
      ...values,
      events: values.events.includes(ev)
        ? values.events.filter((e) => e !== ev)
        : [...values.events, ev],
    });
  return (
    <div className="flex flex-col gap-3">
      <label className="block">
        <span className="px-2 pb-2 block font-extrabold">Nazwa pluginu</span>
        <input
          aria-label={`${idPrefix}: nazwa pluginu`}
          {...FIELDS.addPlugin.name}
          placeholder="np. Powiadomienia zespołu"
          value={values.name}
          onChange={(e) => setValues({ ...values, name: e.target.value })}
          className={inputCls}
          style={inputStyle}
        />
      </label>
      <label className="block">
        <span className="px-2 pb-2 block font-extrabold">Opis</span>
        <input
          aria-label={`${idPrefix}: opis pluginu`}
          {...FIELDS.addPlugin.description}
          placeholder="Co ten plugin robi ze zdarzeniami"
          value={values.description}
          onChange={(e) => setValues({ ...values, description: e.target.value })}
          className={inputCls}
          style={inputStyle}
        />
      </label>
      <label className="block">
        <span className="px-2 pb-2 block font-extrabold">URL webhooka</span>
        <input
          aria-label={`${idPrefix}: URL webhooka pluginu`}
          {...FIELDS.addPlugin.url}
          placeholder="https://twoj-serwer.example.com/osa-proof"
          value={values.url}
          onChange={(e) => setValues({ ...values, url: e.target.value })}
          className={`${inputCls} mono text-sm`}
          style={inputStyle}
        />
      </label>
      <div>
        <span className="px-2 pb-2 block font-extrabold">Zdarzenia</span>
        <div className="flex flex-col gap-2">
          {PLUGIN_EVENTS.map((ev) => (
            <label
              key={ev.id}
              className="flex cursor-pointer items-center gap-3 rounded-3xl px-5 py-3 font-bold"
              style={inputStyle}
            >
              <input
                type="checkbox"
                aria-label={`${idPrefix}: zdarzenie ${ev.id}`}
                checked={values.events.includes(ev.id)}
                onChange={() => toggleEvent(ev.id)}
                className="h-6 w-6 shrink-0"
                style={{ accentColor: "var(--accent)" }}
              />
              <span className="mono text-sm">{ev.label}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

function validatePluginForm(v: PluginFormValues): string {
  if (!v.name.trim()) return "Daj nazwę pluginu.";
  if (!v.url.trim()) return "Plugin potrzebuje URL webhooka.";
  if (v.events.length === 0) return "Wybierz co najmniej jedno zdarzenie.";
  return "";
}

export function PluginsScreen({ plugins, onBack }: { plugins: PluginsState; onBack: () => void }) {
  const invalidate = useInvalidate();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValues, setEditValues] = useState<PluginFormValues | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [addValues, setAddValues] = useState<PluginFormValues>({
    name: "",
    description: "",
    url: "",
    events: ["receipt.sealed", "receipt.anchored", "verification.done"],
    enabled: false,
  });

  const fail = (e: unknown) => {
    setNote("");
    setError(e instanceof Error ? e.message : "Coś padło. Spróbuj jeszcze raz.");
  };
  const ok = (msg: string) => {
    setError("");
    setNote(msg);
  };

  const toggle = useMutation({
    mutationFn: (p: Plugin) => api.updatePlugin({ id: p.id, enabled: !p.enabled }),
    onSuccess: ({ plugin }) =>
      ok(plugin.enabled ? `Plugin ${plugin.name} włączony — zdarzenia będą wysyłane.` : `Plugin ${plugin.name} wyłączony.`),
    onError: fail,
    onSettled: invalidate,
  });
  const test = useMutation({
    mutationFn: (id: number) => api.testPlugin({ id }),
    onSuccess: (r) =>
      r.ok
        ? ok(`Test pinga WORKING. ${r.detail} (${Math.round(r.durationMs / 100) / 10} s)`)
        : fail(new Error(`Test pinga FAIL. ${r.detail}`)),
    onError: fail,
    onSettled: invalidate,
  });
  const add = useMutation({
    mutationFn: () =>
      api.addPlugin({
        name: addValues.name.trim(),
        description: addValues.description.trim(),
        url: addValues.url.trim(),
        events: addValues.events,
        enabled: addValues.enabled,
      }),
    onSuccess: ({ plugin }) => {
      ok(`Plugin ${plugin.name} dodany. Status NIEZWERYFIKOWANY — zrób test pinga manifestu.`);
      setShowAdd(false);
      setAddValues({ name: "", description: "", url: "", events: ["receipt.sealed"], enabled: false });
    },
    onError: fail,
    onSettled: invalidate,
  });
  const update = useMutation({
    mutationFn: (id: number) => {
      const v = editValues as PluginFormValues;
      return api.updatePlugin({
        id,
        name: v.name.trim(),
        description: v.description.trim(),
        url: v.url.trim(),
        events: v.events,
      });
    },
    onSuccess: ({ plugin }) => {
      ok(`Manifest pluginu ${plugin.name} zapisany.`);
      setEditingId(null);
      setEditValues(null);
    },
    onError: fail,
    onSettled: invalidate,
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deletePlugin({ id }),
    onSuccess: () => {
      ok("Plugin usunięty. Log jego dostaw zostaje.");
      setConfirmDelete(null);
    },
    onError: fail,
    onSettled: invalidate,
  });
  const busy = toggle.isPending || test.isPending || add.isPending || update.isPending || del.isPending;
  const overall = agentStatusLabel(plugins.status);

  return (
    <div className="pb-10">
      <Header title="Plugins" onBack={onBack} />
      <p className="px-2 pb-2 font-semibold text-[var(--dim)]">
        Kontrakt pluginów OSA Proof: webhook z manifestem. Serwer wysyła zdarzenia po zapieczętowaniu,
        zakotwiczeniu i weryfikacji; każda dostawa ląduje w logu ze statusem HTTP i czasem.
      </p>
      <Notice error={error} note={note} />
      {busy && (
        <div className="pt-3">
          <MascotActivityRow
            state="analyzing"
            activity={test.isPending ? "Testuję ping pluginu…" : "Analizuję pluginy…"}
            detail="dostawa webhooka ze statusem HTTP i czasem w logu"
          />
        </div>
      )}

      <SectionLabel>Status</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="flex items-center gap-2.5">
            <Puzzle size={22} />
            <span className="mono text-lg font-bold" style={{ color: statusColor(overall) }}>
              {overall}
            </span>
            <span className="min-w-0 flex-1 text-right font-bold text-[var(--dim)]">
              włączonych {plugins.enabledCount}/{plugins.items.length}
            </span>
          </p>
          <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">
            {plugins.status === "working"
              ? `Udanych dostaw w logu: ${plugins.okDeliveries}/${plugins.totalDeliveries}. Kontrakt działa z dowodem, nie z deklaracji.`
              : "WORKING dopiero po pierwszym udanym teście pinga albo dostawie zdarzenia. Do tego czasu NIEZWERYFIKOWANY."}
          </p>
          <p className="mono pt-2 text-xs leading-relaxed break-all text-[var(--dim)]">
            POST {"{type, event, source: \"osa-proof\", occurredAt, plugin, data}"} · test: type=plugin.ping z
            manifestem · oczekiwana odpowiedź 2xx
          </p>
        </div>
      </Card>

      <SectionLabel>Manifest pluginów ({plugins.items.length})</SectionLabel>
      <div className="flex flex-col gap-4">
        {plugins.items.map((p) => (
          <Card key={p.id}>
            <div className="px-5 py-4">
              <div className="flex items-center gap-2">
                <Puzzle size={22} className="shrink-0" />
                <p className="min-w-0 flex-1 truncate text-[17px] font-extrabold">{p.name}</p>
                {p.isExample && (
                  <span className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                    PRZYKŁAD
                  </span>
                )}
                <StatusChip label={agentStatusLabel(p.status)} />
              </div>
              {p.description && (
                <p className="pt-1.5 text-sm leading-snug font-semibold break-words text-[var(--dim)]">{p.description}</p>
              )}
              <p className="mono pt-1.5 text-xs break-all text-[var(--dim)]">{p.url}</p>
              <div className="flex flex-wrap gap-1.5 pt-2.5">
                {p.events.map((ev) => (
                  <span key={ev} className="mono rounded-full px-2 py-0.5 text-[11px] font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                    {ev}
                  </span>
                ))}
              </div>
              <p className="pt-2 text-sm leading-snug font-semibold break-words text-[var(--dim)]">
                {p.statusDetail || "Brak testu pinga — status NIEZWERYFIKOWANY."}
                {p.statusCheckedAt ? ` Sprawdzono ${fmtTime(p.statusCheckedAt)}.` : ""}
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-4">
                <button
                  type="button"
                  role="switch"
                  aria-checked={p.enabled}
                  aria-label={`${p.enabled ? "Wyłącz" : "Włącz"} plugin ${p.name}`}
                  disabled={busy}
                  onClick={() => toggle.mutate(p)}
                  className="relative h-8 w-14 shrink-0 rounded-full disabled:opacity-40"
                  style={{ background: p.enabled ? "var(--accent)" : "var(--border)" }}
                >
                  <span
                    className="absolute top-1 h-6 w-6 rounded-full bg-white transition-all"
                    style={{ left: p.enabled ? 26 : 4 }}
                  />
                </button>
                <span className="font-extrabold">{p.enabled ? "Włączony" : "Wyłączony"}</span>
                <button
                  type="button"
                  aria-label={`Test pinga pluginu ${p.name}`}
                  disabled={busy}
                  onClick={() => test.mutate(p.id)}
                  className={ghostBtn}
                  style={ghostStyle}
                >
                  {test.isPending && test.variables === p.id ? "Pinguję…" : "Test pinga"}
                </button>
                <button
                  type="button"
                  aria-label={`Edytuj plugin ${p.name}`}
                  disabled={busy}
                  onClick={() => {
                    if (editingId === p.id) {
                      setEditingId(null);
                      setEditValues(null);
                    } else {
                      setEditingId(p.id);
                      setEditValues({
                        name: p.name,
                        description: p.description,
                        url: p.url,
                        events: p.events,
                        enabled: p.enabled,
                      });
                    }
                  }}
                  className={ghostBtn}
                  style={ghostStyle}
                >
                  {editingId === p.id ? "Zwiń edycję" : "Edytuj"}
                </button>
                {confirmDelete === p.id ? (
                  <button
                    type="button"
                    aria-label={`Potwierdź usunięcie pluginu ${p.name}`}
                    disabled={busy}
                    onClick={() => del.mutate(p.id)}
                    className={ghostBtn}
                    style={{ background: "var(--surface-2)", border: "1px solid var(--broken)", color: "var(--broken)" }}
                  >
                    Na pewno usuń
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={`Usuń plugin ${p.name}`}
                    disabled={busy}
                    onClick={() => setConfirmDelete(p.id)}
                    className={ghostBtn}
                    style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--broken)" }}
                  >
                    <Trash2 size={16} className="inline" /> Usuń
                  </button>
                )}
              </div>
              {editingId === p.id && editValues && (
                <div className="pt-5">
                  <PluginFields values={editValues} setValues={setEditValues} idPrefix={`Edycja ${p.name}`} />
                  <button
                    type="button"
                    aria-label={`Zapisz plugin ${p.name}`}
                    disabled={busy}
                    onClick={() => {
                      const problem = validatePluginForm(editValues);
                      if (problem) return fail(new Error(problem));
                      update.mutate(p.id);
                    }}
                    className={`${primaryBtn} mt-4 w-full`}
                    style={{ background: "var(--accent)" }}
                  >
                    {update.isPending ? "Zapisuję…" : `Zapisz ${p.name}`}
                  </button>
                </div>
              )}
            </div>
          </Card>
        ))}
      </div>

      <SectionLabel>Dodaj plugin</SectionLabel>
      {!showAdd ? (
        <button
          type="button"
          aria-label="Dodaj plugin do manifestu"
          onClick={() => setShowAdd(true)}
          className="flex w-full items-center justify-center gap-2 rounded-full py-4 text-lg font-extrabold"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <Plus size={22} /> Dodaj plugin
        </button>
      ) : (
        <Card>
          <div className="px-5 py-5">
            <PluginFields values={addValues} setValues={setAddValues} idPrefix="Nowy plugin" />
            <label className="flex cursor-pointer items-center gap-3 pt-4 font-bold">
              <input
                type="checkbox"
                aria-label="Włącz nowy plugin od razu"
                checked={addValues.enabled}
                onChange={(e) => setAddValues({ ...addValues, enabled: e.target.checked })}
                className="h-6 w-6 shrink-0"
                style={{ accentColor: "var(--accent)" }}
              />
              Włącz od razu (zdarzenia będą wysyłane)
            </label>
            <div className="flex gap-3 pt-5">
              <button
                type="button"
                aria-label="Anuluj dodawanie pluginu"
                onClick={() => setShowAdd(false)}
                className={`${ghostBtn} flex-1 py-3.5`}
                style={ghostStyle}
              >
                Anuluj
              </button>
              <button
                type="button"
                aria-label="Zapisz nowy plugin"
                disabled={busy}
                onClick={() => {
                  const problem = validatePluginForm(addValues);
                  if (problem) return fail(new Error(problem));
                  add.mutate();
                }}
                className={`${primaryBtn} flex-1 py-3.5`}
                style={{ background: "var(--accent)" }}
              >
                {add.isPending ? "Dodaję…" : "Dodaj plugin"}
              </button>
            </div>
          </div>
        </Card>
      )}

      <SectionLabel>Log dostaw ({plugins.deliveries.length})</SectionLabel>
      {plugins.deliveries.length === 0 ? (
        <Card>
          <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
            Zero dostaw. Zrób test pinga albo włącz plugin i zapieczętuj receipt — dostawa pojawi się tu ze
            statusem HTTP i czasem.
          </p>
        </Card>
      ) : (
        <Card>
          {plugins.deliveries.map((d, i) => (
            <div
              key={d.id}
              className="flex items-start gap-3 px-5 py-3.5"
              style={i === plugins.deliveries.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
            >
              <span className="mt-0.5 shrink-0" style={{ color: d.ok ? "var(--working)" : "var(--broken)" }}>
                {d.ok ? <Check size={20} /> : <X size={20} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="mono block truncate text-sm font-bold">
                  {d.event} → {d.pluginName}
                </span>
                <span className="block text-sm font-semibold break-words text-[var(--dim)]">
                  {fmtTime(d.createdAt)} · {d.httpStatus != null ? `HTTP ${d.httpStatus}` : "brak HTTP"} ·{" "}
                  {Math.round(d.durationMs / 100) / 10} s · {d.detail}
                </span>
              </span>
            </div>
          ))}
        </Card>
      )}
      <p className="px-2 pt-4 text-sm font-semibold text-[var(--dim)]">
        Plugin dostaje tylko zdarzenie i metadane receiptu (hash, Merkle root, tx) — nigdy kluczy, tokenów ani
        payloadu. Porażka dostawy nie cofa pieczęci ani anchora, ale zostaje w logu.
      </p>
    </div>
  );
}

/* ================= Push notifications: inbox + webhook/ntfy ================= */

export type NotificationsState = State["notifications"];
export type SelfHostState = State["selfHost"];
type NotifyEventId = NotificationsState["events"][number];

export type NotifyCategoryId = NotificationsState["categories"][number]["id"];

// Kolor + ikona per kategoria powiadomień. Kolejność kategorii i etykiety
// liczy serwer (priorytet: wymaga reakcji → zatwierdzone → wykonane →
// agent → system); tu tylko wygląd, żeby kropka/badge mówiły, co to jest,
// zanim otworzysz inbox.
export const NOTIFY_CATEGORY_META: Record<
  NotifyCategoryId,
  { color: string; bg: string; badgeText: string; Icon: typeof Bell }
> = {
  action: { color: "#f87171", bg: "rgba(248,113,113,.16)", badgeText: "#fff", Icon: AlertTriangle },
  approval: { color: "#fbbf24", bg: "rgba(251,191,36,.16)", badgeText: "#000", Icon: Stamp },
  done: { color: "#34d399", bg: "rgba(52,211,153,.16)", badgeText: "#000", Icon: CheckCircle2 },
  agent: { color: "#38bdf8", bg: "rgba(56,189,248,.16)", badgeText: "#000", Icon: MessageSquare },
  system: { color: "#9a9ac0", bg: "rgba(154,154,192,.16)", badgeText: "#000", Icon: Info },
};

/** Kolor licznika nieprzeczytanych = kolor najpilniejszej kategorii z nieprzeczytanymi. */
export function notifyBadgeStyle(categories: NotificationsState["categories"]): {
  background: string;
  color: string;
} {
  const top = categories.find((c) => c.unread > 0);
  if (!top) return { background: "var(--accent)", color: "#fff" };
  const meta = NOTIFY_CATEGORY_META[top.id];
  return { background: meta.color, color: meta.badgeText };
}

export const NOTIFY_EVENTS: { id: NotifyEventId; label: string; categories: NotifyCategoryId[] }[] = [
  { id: "receipt.sealed", label: "receipt.sealed — po zapieczętowaniu receiptu", categories: ["approval"] },
  { id: "receipt.anchored", label: "receipt.anchored — po zakotwiczeniu on-chain", categories: ["done"] },
  {
    id: "verification.done",
    label: "verification.done — PASS do Wykonane, FAIL do Wymaga reakcji",
    categories: ["done", "action"],
  },
  { id: "plugin.failed", label: "plugin.failed — gdy dostawa pluginu padnie", categories: ["action"] },
  { id: "agent.reply", label: "agent.reply — gdy agent odpowie w czacie", categories: ["agent"] },
];

function SwitchRow({
  label,
  sub,
  checked,
  disabled,
  onToggle,
}: {
  label: string;
  sub: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex w-full items-center gap-3 px-5 py-4" style={{ borderBottom: "1px solid var(--border)" }}>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-extrabold">{label}</span>
        <span className="block text-sm font-semibold text-[var(--dim)]">{sub}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={onToggle}
        className="relative h-8 w-14 shrink-0 rounded-full disabled:opacity-40"
        style={{ background: checked ? "var(--accent)" : "var(--border)" }}
      >
        <span
          className="absolute top-1 h-6 w-6 rounded-full bg-white transition-all"
          style={{ left: checked ? 26 : 4 }}
        />
      </button>
    </div>
  );
}

export function NotificationsScreen({
  notifications: n,
  onBack,
  onOpenReceipt,
  onOpenChat,
}: {
  notifications: NotificationsState;
  onBack: () => void;
  onOpenReceipt: (id: number) => void;
  onOpenChat: () => void;
}) {
  const invalidate = useInvalidate();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [url, setUrl] = useState(n.webhookUrl);
  const [filter, setFilter] = useState<"all" | NotifyCategoryId>("all");
  const fail = (e: unknown) => {
    setNote("");
    setError(e instanceof Error ? e.message : "Nie udało się. Spróbuj jeszcze raz.");
  };
  const ok = (msg: string) => {
    setError("");
    setNote(msg);
  };
  const save = useMutation({
    mutationFn: (patch: Parameters<typeof api.updateNotificationSettings>[0]) =>
      api.updateNotificationSettings(patch),
    onSuccess: () => invalidate(),
    onError: fail,
  });
  const test = useMutation({
    mutationFn: () => api.testNotification({}),
    onSuccess: (r) => {
      if (r.ok) ok(`Testowe powiadomienie dostarczone (${r.delivered.join(" + ")}). ${r.detail}`);
      else fail(new Error(r.detail));
      invalidate();
    },
    onError: fail,
  });
  const markRead = useMutation({
    mutationFn: (args: Parameters<typeof api.markNotificationsRead>[0]) =>
      api.markNotificationsRead(args),
    onSuccess: () => invalidate(),
    onError: fail,
  });
  const clearRead = useMutation({
    mutationFn: () => api.clearReadNotifications({}),
    onSuccess: () => {
      ok("Przeczytane powiadomienia usunięte z inboxa. Log dostaw zostaje.");
      invalidate();
    },
    onError: fail,
  });
  const busy = save.isPending || test.isPending || markRead.isPending || clearRead.isPending;
  const statusLabel = agentStatusLabel(n.status);
  const channelText = !n.enabled
    ? "wyłączone przełącznikiem głównym"
    : `inbox ${n.inApp ? "włączony" : "wyłączony"} · kanał zewnętrzny ${
        n.channelKind === "none" ? "niepodpięty" : n.channelKind
      }`;

  return (
    <div className="pb-10">
      <Header title="Powiadomienia" onBack={onBack} />
      <p className="px-2 pb-2 font-semibold text-[var(--dim)]">
        Inbox jest pogrupowany kolorami w kolejności priorytetu:{" "}
        <span style={{ color: NOTIFY_CATEGORY_META.action.color }}>czerwone = wymaga reakcji</span>,{" "}
        <span style={{ color: NOTIFY_CATEGORY_META.approval.color }}>żółte = zatwierdzone przez Ciebie</span>,{" "}
        <span style={{ color: NOTIFY_CATEGORY_META.done.color }}>zielone = wykonane</span>,{" "}
        <span style={{ color: NOTIFY_CATEGORY_META.agent.color }}>niebieskie = agent/czat</span>,{" "}
        <span style={{ color: NOTIFY_CATEGORY_META.system.color }}>szare = system</span>. Licznik na dzwonku i
        w dolnej nawigacji ma kolor najpilniejszej kategorii z nieprzeczytanymi. Kanał zewnętrzny webhook/ntfy
        idzie server-side z logiem dostaw; powiadomień systemowych powłoki nie udajemy.
      </p>
      <Notice error={error} note={note} />
      {busy && (
        <div className="pt-3">
          <MascotActivityRow
            state="analyzing"
            activity={test.isPending ? "Wysyłam testowe powiadomienie…" : "Analizuję powiadomienia…"}
            detail={channelText}
          />
        </div>
      )}

      <SectionLabel>Status</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="flex items-center gap-2.5">
            <Bell size={22} />
            <span className="mono text-lg font-bold" style={{ color: statusColor(statusLabel) }}>
              {statusLabel}
            </span>
            <span className="min-w-0 flex-1 truncate text-right font-bold text-[var(--dim)]">
              {n.unread} nieprzeczytanych · dostaw {n.okDeliveries}/{n.totalDeliveries}
            </span>
          </p>
          <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">
            {n.detail}
            {n.checkedAt ? ` Sprawdzono ${fmtTime(n.checkedAt)}.` : ""}
          </p>
          <p className="pt-1 text-sm font-semibold text-[var(--dim)]">Podpięte kanały: {channelText}.</p>
        </div>
      </Card>

      <SectionLabel>Kanały</SectionLabel>
      <Card>
        <SwitchRow
          label="Powiadomienia"
          sub="przełącznik główny — rządzi inboxem i kanałem zewnętrznym"
          checked={n.enabled}
          disabled={busy}
          onToggle={() => save.mutate({ enabled: !n.enabled })}
        />
        <SwitchRow
          label="Inbox w aplikacji"
          sub="wpisy w tej liście + licznik nieprzeczytanych na home"
          checked={n.inApp}
          disabled={busy || !n.enabled}
          onToggle={() => save.mutate({ inApp: !n.inApp })}
        />
        <SwitchRow
          label="Kanał zewnętrzny webhook/ntfy"
          sub={
            n.channelKind === "ntfy"
              ? "wykryto ntfy — POST tekstowy z nagłówkiem Title"
              : "POST JSON server-side na Twój URL (ntfy wykrywane po hoście)"
          }
          checked={n.external}
          disabled={busy || !n.enabled}
          onToggle={() => save.mutate({ external: !n.external })}
        />
        <div className="px-5 py-4">
          <label className="block">
            <span className="block pb-2 font-extrabold">URL kanału webhook/ntfy</span>
            <input
              aria-label="URL kanału powiadomień webhook albo ntfy"
              {...FIELDS.updateNotificationSettings.webhookUrl}
              placeholder="https://ntfy.sh/twoj-temat albo https://twoj-serwer/osa-proof-notify"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className={inputCls}
              style={inputStyle}
            />
          </label>
          <div className="flex flex-wrap gap-3 pt-4">
            <button
              type="button"
              disabled={busy || url.trim() === n.webhookUrl}
              onClick={() => save.mutate({ webhookUrl: url.trim() })}
              className={primaryBtn + " px-6"}
              style={{ background: "var(--accent)" }}
            >
              {save.isPending ? "Zapisuję…" : "Zapisz URL kanału"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => test.mutate()}
              className={ghostBtn}
              style={ghostStyle}
            >
              {test.isPending ? "Wysyłam…" : "Testowe powiadomienie"}
            </button>
          </div>
          <p className="pt-3 text-sm font-semibold text-[var(--dim)]">
            Bez URL-a kanał zewnętrzny jest niepodpięty i działa tylko inbox — status mówi to wprost. Zmiana
            URL-a resetuje status do NIEZWERYFIKOWANY do testowego powiadomienia.
          </p>
        </div>
      </Card>

      <SectionLabel>Zdarzenia</SectionLabel>
      <Card>
        {NOTIFY_EVENTS.map((ev, i) => {
          const checked = n.events.includes(ev.id);
          return (
            <label
              key={ev.id}
              className="flex cursor-pointer items-center gap-4 px-5 py-3.5"
              style={i === NOTIFY_EVENTS.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
            >
              <input
                type="checkbox"
                aria-label={`Powiadomienie: ${ev.label}`}
                checked={checked}
                disabled={busy}
                onChange={() =>
                  save.mutate({
                    events: checked ? n.events.filter((e) => e !== ev.id) : [...n.events, ev.id],
                  })
                }
                className="h-6 w-6 shrink-0"
                style={{ accentColor: "var(--accent)" }}
              />
              <span className="flex shrink-0 gap-1" aria-hidden>
                {ev.categories.map((cat) => (
                  <span
                    key={cat}
                    className="h-3 w-3 rounded-full"
                    style={{ background: NOTIFY_CATEGORY_META[cat].color }}
                  />
                ))}
              </span>
              <span className="mono text-sm font-bold">{ev.label}</span>
            </label>
          );
        })}
      </Card>

      <SectionLabel>
        Inbox ({n.total}){n.unread > 0 ? ` · ${n.unread} nieprzeczytanych` : " · wszystko przeczytane"}
      </SectionLabel>
      {n.items.length === 0 ? (
        <Card>
          <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
            Inbox pusty. Pierwsze powiadomienie przyjdzie po pieczęci, anchorze, weryfikacji, odpowiedzi agenta
            albo teście kanału.
          </p>
        </Card>
      ) : (
        <>
          {/* Filtry kategorii: kolor = rodzaj sprawy, licznik = nieprzeczytane. */}
          <div className="flex flex-wrap gap-2 pb-3" role="group" aria-label="Filtr kategorii powiadomień">
            <button
              type="button"
              aria-pressed={filter === "all"}
              onClick={() => setFilter("all")}
              className="flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-extrabold"
              style={
                filter === "all"
                  ? { background: "var(--text)", color: "var(--bg)" }
                  : { background: "var(--surface-2)", color: "var(--dim)", border: "1px solid var(--border)" }
              }
            >
              Wszystkie
              {n.unread > 0 && <span className="mono text-xs">{n.unread}</span>}
            </button>
            {n.categories.map((cat) => {
              const meta = NOTIFY_CATEGORY_META[cat.id];
              const active = filter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Kategoria ${cat.label}, nieprzeczytanych ${cat.unread} z ${cat.total}`}
                  onClick={() => setFilter(active ? "all" : cat.id)}
                  className="flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-extrabold"
                  style={
                    active
                      ? { background: meta.color, color: meta.badgeText }
                      : {
                          background: meta.bg,
                          color: meta.color,
                          border: `1px solid ${meta.color}`,
                          opacity: cat.total === 0 ? 0.45 : 1,
                        }
                  }
                >
                  <meta.Icon size={15} aria-hidden />
                  {cat.label}
                  {cat.unread > 0 && <span className="mono text-xs">{cat.unread}</span>}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-3 pb-3">
            <button
              type="button"
              disabled={busy || n.unread === 0}
              onClick={() => markRead.mutate({ all: true })}
              className={ghostBtn}
              style={ghostStyle}
            >
              Oznacz wszystkie jako przeczytane
            </button>
            <button
              type="button"
              disabled={busy || n.items.every((x) => !x.read)}
              onClick={() => clearRead.mutate()}
              className={ghostBtn}
              style={ghostStyle}
            >
              Wyczyść przeczytane
            </button>
          </div>
          {/* Grupy w kolejności priorytetu: najpierw to, co wymaga reakcji
              i zatwierdzenia, potem wykonane, na dole czat i system. */}
          {n.categories
            .filter((cat) => filter === "all" || filter === cat.id)
            .map((cat) => {
              const meta = NOTIFY_CATEGORY_META[cat.id];
              const items = n.items.filter((x) => x.category === cat.id);
              if (items.length === 0 && filter === "all") return null;
              return (
                <div key={cat.id} className="pb-4">
                  <div className="flex items-center gap-2.5 px-1 pb-2">
                    <span
                      aria-hidden
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                      style={{ background: meta.bg, color: meta.color }}
                    >
                      <meta.Icon size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-extrabold" style={{ color: meta.color }}>
                        {cat.label}
                        {cat.unread > 0 ? ` · ${cat.unread} nowych` : ""}
                      </span>
                      <span className="block text-xs font-semibold text-[var(--dim)]">{cat.hint}</span>
                    </span>
                    {cat.unread > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Oznacz kategorię ${cat.label} jako przeczytaną`}
                        onClick={() => markRead.mutate({ category: cat.id })}
                        className="shrink-0 rounded-full px-3 py-1.5 text-xs font-extrabold"
                        style={{ background: meta.bg, color: meta.color, border: `1px solid ${meta.color}` }}
                      >
                        Przeczytane ✓
                      </button>
                    )}
                  </div>
                  {items.length === 0 ? (
                    <Card>
                      <p className="px-6 py-6 text-center font-bold text-[var(--dim)]">
                        Brak powiadomień w kategorii {cat.label}.
                      </p>
                    </Card>
                  ) : (
                    <Card>
                      {items.map((item, i) => (
                        <button
                          key={item.id}
                          type="button"
                          aria-label={`Powiadomienie (${cat.label}): ${item.title}`}
                          onClick={() => {
                            if (!item.read) markRead.mutate({ ids: [item.id] });
                            if (item.receiptId != null) onOpenReceipt(item.receiptId);
                            else if (item.conversationId != null) onOpenChat();
                          }}
                          className="flex w-full items-start gap-3 px-4 py-3.5 text-left"
                          style={{
                            ...(i === items.length - 1
                              ? {}
                              : { borderBottom: "1px solid var(--border)" }),
                            ...(item.read ? {} : { background: meta.bg }),
                          }}
                        >
                          <span
                            aria-hidden
                            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                            style={{
                              background: item.read ? "var(--surface-2)" : meta.color,
                              color: item.read ? meta.color : meta.badgeText,
                              opacity: item.read ? 0.55 : 1,
                            }}
                          >
                            <meta.Icon size={18} />
                          </span>
                          <span className={`min-w-0 flex-1 ${item.read ? "opacity-70" : ""}`}>
                            <span className={`block ${item.read ? "font-bold" : "font-extrabold"}`}>
                              {item.title}
                            </span>
                            <span className="block text-sm font-semibold break-words text-[var(--dim)]">
                              {item.body}
                            </span>
                            <span className="mono block pt-0.5 text-xs font-bold text-[var(--dim)]">
                              <span style={{ color: meta.color }}>{cat.label}</span> · {item.event} ·{" "}
                              {fmtTime(item.createdAt)}
                              {item.read ? " · przeczytane" : " · NOWE"}
                            </span>
                          </span>
                        </button>
                      ))}
                    </Card>
                  )}
                </div>
              );
            })}
        </>
      )}

      {n.deliveries.length > 0 && (
        <>
          <SectionLabel>Log dostaw</SectionLabel>
          <Card>
            {n.deliveries.map((d, i) => (
              <div
                key={d.id}
                className="flex items-start gap-3 px-5 py-3.5"
                style={i === n.deliveries.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
              >
                <span className="mt-0.5 shrink-0" style={{ color: d.ok ? "var(--working)" : "var(--broken)" }}>
                  {d.ok ? <Check size={20} /> : <X size={20} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="mono block truncate text-sm font-bold">
                    {d.event} → {d.channel}
                  </span>
                  <span className="block text-sm font-semibold break-words text-[var(--dim)]">
                    {fmtTime(d.createdAt)} · {d.httpStatus != null ? `HTTP ${d.httpStatus}` : "bez HTTP"} ·{" "}
                    {Math.round(d.durationMs / 100) / 10} s · {d.detail}
                  </span>
                </span>
              </div>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}

/* ================= Self-Hosted: eksport/import + instrukcja ================= */

export function SelfHostedScreen({
  selfHost: sh,
  onBack,
}: {
  selfHost: SelfHostState;
  onBack: () => void;
}) {
  const invalidate = useInvalidate();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [importJson, setImportJson] = useState("");
  const [gate, setGate] = useState(false);
  const fail = (e: unknown) => {
    setNote("");
    setError(e instanceof Error ? e.message : "Nie udało się. Spróbuj jeszcze raz.");
  };
  const ok = (msg: string) => {
    setError("");
    setNote(msg);
  };
  const exportMut = useMutation({
    mutationFn: () => api.exportState({}),
    onSuccess: (r) => {
      const blobUrl = URL.createObjectURL(new Blob([r.json], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = r.filename;
      a.click();
      URL.revokeObjectURL(blobUrl);
      ok(`${r.detail} Plik ${r.filename} pobrany.`);
      invalidate();
    },
    onError: fail,
  });
  const importMut = useMutation({
    mutationFn: () => api.importState({ json: importJson.trim(), gateApproved: true }),
    onSuccess: (r) => {
      if (r.ok) {
        ok(r.detail);
        setImportJson("");
        setGate(false);
      } else {
        fail(new Error(r.detail));
      }
      invalidate();
    },
    onError: fail,
  });
  const busy = exportMut.isPending || importMut.isPending;
  const statusLabel = agentStatusLabel(sh.status);
  const copy = (label: string, text: string) =>
    void navigator.clipboard
      ?.writeText(text)
      .then(() => ok(`${label} skopiowane.`))
      .catch(() => fail(new Error("Kopiowanie niedostępne w tej przeglądarce.")));

  return (
    <div className="pb-10">
      <Header title="Self-Hosted" onBack={onBack} />
      <p className="px-2 pb-2 font-semibold text-[var(--dim)]">
        Eksport całego stanu bez sekretów, import z walidacją łańcucha i instrukcja postawienia własnej
        instancji. Runtime na AWS to Twoja osobna instancja — ta przestrzeń nie deployuje za Ciebie i nie udaje
        deployu.
      </p>
      <Notice error={error} note={note} />
      {busy && (
        <div className="pt-3">
          <MascotActivityRow
            state="analyzing"
            activity={exportMut.isPending ? "Eksportuję i weryfikuję stan…" : "Waliduję łańcuch z importu…"}
            detail="hashe · ogniwa prev_hash · podpisy Ed25519 · Merkle root"
          />
        </div>
      )}

      <SectionLabel>Status</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="flex items-center gap-2.5">
            <Server size={22} />
            <span className="mono text-lg font-bold" style={{ color: statusColor(statusLabel) }}>
              {statusLabel}
            </span>
            <span className="min-w-0 flex-1 truncate text-right font-bold text-[var(--dim)]">
              {sh.receipts} receiptów
            </span>
          </p>
          <p className="pt-2 text-sm leading-relaxed font-semibold break-words text-[var(--dim)]">
            {sh.detail}
            {sh.checkedAt ? ` Sprawdzono ${fmtTime(sh.checkedAt)}.` : ""}
          </p>
          <p className="mono pt-2 text-xs font-bold break-all text-[var(--dim)]">
            Merkle root {sh.merkleRoot}
            <br />
            fingerprint klucza {sh.keyFingerprint} · portfel anchorujący {sh.anchorWalletAddress}
          </p>
        </div>
      </Card>

      <SectionLabel>Eksport stanu</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="text-sm leading-relaxed font-semibold text-[var(--dim)]">
            JSON z receiptami i dowodem łańcucha, ustawieniami, fleet bez kluczy API, pluginami, MCP bez tokenu
            i powiadomieniami bez URL-a kanału. Przed eksportem serwer przelicza łańcuch; status WORKING po
            zweryfikowanym eksporcie.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => exportMut.mutate()}
            className={primaryBtn + " mt-4 flex items-center gap-2 px-6"}
            style={{ background: "var(--accent)" }}
          >
            <Download size={20} /> {exportMut.isPending ? "Eksportuję…" : "Eksportuj stan (JSON)"}
          </button>
        </div>
      </Card>

      <SectionLabel>Import stanu</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="pb-3 text-sm leading-relaxed font-semibold text-[var(--dim)]">
            Wgraj eksport z innej instancji. Serwer najpierw waliduje łańcuch z pliku (hashe, ogniwa, podpisy
            Ed25519, Merkle) i dopiero potem scala: receipti append-only, fleet bez kluczy, pluginy, MCP bez
            tokenu. Rozjechany łańcuch = odrzucenie bez zapisu.
          </p>
          <label className="block pb-3">
            <span className="block pb-2 font-extrabold">Plik eksportu JSON</span>
            <input
              type="file"
              accept="application/json,.json"
              aria-label="Wybierz plik eksportu OSA Proof JSON"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                void f
                  .text()
                  .then((t) => {
                    setImportJson(t);
                    ok(`Plik ${f.name} wczytany (${Math.round(t.length / 102.4) / 10} KB). Zaznacz gate i importuj.`);
                  })
                  .catch(() => fail(new Error("Nie udało się odczytać pliku.")));
              }}
              className="w-full rounded-3xl px-5 py-3 font-semibold"
              style={inputStyle}
            />
          </label>
          <label className="block">
            <span className="block pb-2 font-extrabold">Albo wklej eksport JSON</span>
            <textarea
              aria-label="Eksport OSA Proof JSON do importu"
              {...FIELDS.importState.json}
              placeholder='{"format":"osa-proof-export",…}'
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              rows={6}
              className={`${inputCls} mono text-sm`}
              style={inputStyle}
            />
          </label>
          <label className="mt-4 flex cursor-pointer items-center gap-4 rounded-3xl px-5 py-4" style={inputStyle}>
            <input
              type="checkbox"
              aria-label="Gate: zatwierdzam import stanu jako człowiek"
              checked={gate}
              onChange={(e) => setGate(e.target.checked)}
              className="h-6 w-6 shrink-0"
              style={{ accentColor: "var(--accent)" }}
            />
            <span className="font-bold">
              Gate: zatwierdzam import jako człowiek
              <span className="block text-sm font-semibold text-[var(--dim)]">
                TARGET / SCOPE / ACTION — bez gate import nie ruszy.
              </span>
            </span>
          </label>
          <button
            type="button"
            disabled={busy || !gate || !importJson.trim()}
            onClick={() => importMut.mutate()}
            className={primaryBtn + " mt-4 flex items-center gap-2 px-6"}
            style={{ background: "var(--accent)" }}
          >
            <Upload size={20} /> {importMut.isPending ? "Waliduję i importuję…" : "Importuj stan"}
          </button>
        </div>
      </Card>

      <SectionLabel>Instrukcja self-hostingu</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed font-semibold text-[var(--dim)]">
            {sh.instructions.map((step) => (
              <li key={step.slice(0, 24)}>{step.replace(/^\d+\.\s*/, "")}</li>
            ))}
          </ol>
        </div>
      </Card>

      <SectionLabel>docker-compose.yml</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <pre className="mono overflow-x-auto text-xs leading-relaxed whitespace-pre">{sh.compose}</pre>
          <button
            type="button"
            onClick={() => copy("docker-compose.yml", sh.compose)}
            className={ghostBtn + " mt-4 flex items-center gap-2"}
            style={ghostStyle}
          >
            <Copy size={18} /> Kopiuj docker-compose.yml
          </button>
        </div>
      </Card>

      <SectionLabel>Zmienne środowiskowe (.env)</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <pre className="mono overflow-x-auto text-xs leading-relaxed whitespace-pre">{sh.envSpec}</pre>
          <button
            type="button"
            onClick={() => copy("Specyfikacja .env", sh.envSpec)}
            className={ghostBtn + " mt-4 flex items-center gap-2"}
            style={ghostStyle}
          >
            <Copy size={18} /> Kopiuj specyfikację .env
          </button>
          <p className="pt-3 text-sm font-semibold text-[var(--dim)]">
            Wartości bez sekretów pochodzą z bieżącej konfiguracji. Sekrety (klucz prywatny proof-core, klucz
            portfela, klucze API, token MCP) wpisz sam na maszynie docelowej — eksport ich nie zawiera.
          </p>
        </div>
      </Card>
    </div>
  );
}

export { connectionShortLabel };
