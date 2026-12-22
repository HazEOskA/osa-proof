// Biblioteka integracji OSA Proof (20.12.2026): pluginy, skille,
// konektory, MCP, harnessy i modele w jednym katalogu z backendu.
// Statusy WORKING/GATED/UNKNOWN/SOON liczy serwer z prawdziwego stanu;
// włączenie/wyłączenie i zapis sekretu tylko gate'em człowieka, sekrety
// wyłącznie server-side (UI widzi tylko „zapisany: tak/nie", redacted).
// 3 ustawienia globalne: model, harness, profil MCP. Desktop Commander
// Remote MCP: nazwana integracja GATED READ_ONLY zamiast generycznego
// tunelu URL/token; allowlista startuje pusta, etapy zatwierdza człowiek.
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  Cpu,
  KeyRound,
  Lock,
  Network,
  Plug,
  Puzzle,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { MascotActivityRow } from "./Mascot";

const FIELDS = actionFields<typeof Actions>();

type IntegrationsState = ApiResponse<typeof api, "getIntegrations">;
type IntegrationItem = IntegrationsState["items"][number];
type IntegrationId = Parameters<typeof api.setIntegrationEnabled>[0]["id"];
type Category = IntegrationItem["category"];
type Status = IntegrationItem["status"];

const CATEGORIES: { id: Category | "all"; label: string }[] = [
  { id: "all", label: "Wszystkie" },
  { id: "plugin", label: "Pluginy" },
  { id: "skill", label: "Skille" },
  { id: "connector", label: "Konektory" },
  { id: "mcp", label: "MCP" },
  { id: "harness", label: "Harnessy" },
  { id: "model", label: "Modele" },
];

const CATEGORY_LABEL: Record<Category, string> = {
  plugin: "Plugin",
  skill: "Skill",
  connector: "Konektor",
  mcp: "MCP",
  harness: "Harness",
  model: "Model",
};

const AUTH_LABEL: Record<IntegrationItem["auth"], string> = {
  none: "bez klucza",
  oauth: "OAuth właściciela",
  api_key: "klucz API server-side",
  token: "token server-side",
  webhook: "webhook",
};

const TARGET_LABEL: Record<string, string> = {
  code: "Otwórz sekcję Code",
  mcp: "Otwórz Settings → MCP",
  plugins: "Otwórz Plugins",
  notifications: "Otwórz Powiadomienia",
  anchors: "Otwórz Anchory",
  fleet: "Otwórz Fleet",
  create: "Zapieczętuj receipt (gate)",
  receipts: "Otwórz Receipti",
  chat: "Otwórz Czat",
};

export const MCP_PROFILE_LABEL: Record<string, string> = {
  neurosa: "NeurOSA MCP",
  quanticdata: "QuanticData MCP (GATED)",
  "desktop-commander": "Desktop Commander Remote MCP (GATED)",
  off: "Wyłączony",
};

function statusColor(status: Status): string {
  return status === "WORKING"
    ? "var(--working)"
    : status === "UNKNOWN"
      ? "var(--dim)"
      : "var(--soon)";
}

export function IntegrationStatusChip({ status }: { status: Status }) {
  const color = statusColor(status);
  return (
    <span
      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
      style={{ color, border: `1px solid ${color}` }}
    >
      {status}
    </span>
  );
}

function CategoryIcon({ category }: { category: Category }) {
  if (category === "plugin") return <Puzzle size={22} />;
  if (category === "skill") return <Sparkles size={22} />;
  if (category === "connector") return <Network size={22} />;
  if (category === "mcp") return <Plug size={22} />;
  if (category === "harness") return <Terminal size={22} />;
  return <Bot size={22} />;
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

const inputCls = "w-full rounded-3xl px-5 py-4 font-semibold outline-none";
const inputStyle = { background: "var(--surface)", border: "1px solid var(--border)" };
const selectStyle = { background: "var(--surface-2)", border: "1px solid var(--border)" };

function useIntegrationsInvalidate() {
  const qc = useQueryClient();
  return (state?: IntegrationsState) => {
    if (state) qc.setQueryData(["integrations"], state);
    void qc.invalidateQueries({ queryKey: ["integrations"] });
    void qc.invalidateQueries({ queryKey: ["codeGlobals"] });
    void qc.invalidateQueries({ queryKey: ["state"] });
  };
}

/* ===== 3 ustawienia globalne: model / harness / profil MCP ===== */

export function GlobalSettingsPanel({
  compact = false,
  notice,
}: {
  compact?: boolean;
  notice?: (msg: string) => void;
}) {
  const invalidate = useIntegrationsInvalidate();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const globalsQuery = useQuery({
    queryKey: ["codeGlobals"],
    queryFn: () => api.getCodeGlobals({}),
  });

  const save = useMutation({
    mutationFn: (patch: Parameters<typeof api.updateGlobalSettings>[0]) =>
      api.updateGlobalSettings(patch),
    onSuccess: (state) => {
      const g = state.globals;
      const msg = `Globalne zapisane server-side: model ${g.model} · harness ${g.harness} · profil MCP ${MCP_PROFILE_LABEL[g.mcpProfile] ?? g.mcpProfile}.`;
      setError("");
      setNote(msg);
      notice?.(msg);
      invalidate(state);
    },
    onError: (e) => {
      setNote("");
      setError(e instanceof Error ? e.message : "Nie udało się zapisać ustawień globalnych.");
    },
  });

  const data = globalsQuery.data;
  const modelOptions = data
    ? [...new Set([data.globals.model, ...data.models])]
    : [];
  const harnessOptions = data
    ? [...new Set([data.globals.harness, ...data.harnesses])]
    : [];

  const selectCls = compact
    ? "min-w-0 flex-1 rounded-full px-3.5 py-2.5 text-sm font-bold outline-none"
    : "w-full rounded-3xl px-5 py-4 font-bold outline-none";

  return (
    <div
      className={compact ? "rounded-3xl px-4 py-4" : "rounded-[28px] px-5 py-4"}
      style={{
        background: compact ? "color-mix(in srgb, var(--surface) 72%, black)" : "var(--surface)",
        border: "1px solid var(--border)",
      }}
    >
      <p className="flex items-center gap-2 font-extrabold">
        <Cpu size={20} /> 3 ustawienia globalne
        {save.isPending && <span className="text-sm font-bold text-[var(--dim)]">zapisuję…</span>}
      </p>
      <p className="pt-1 text-sm leading-snug font-semibold text-[var(--dim)]">
        Globalny model i harness są domyślnym wyborem zadania w Code, globalny profil MCP wskazuje
        domyślny serwer MCP agenta. Zapis wyłącznie w backendzie tej przestrzeni.
      </p>
      {globalsQuery.isPending ? (
        <p className="pt-3 font-semibold text-[var(--dim)]">Ładuję ustawienia globalne z backendu…</p>
      ) : globalsQuery.isError || !data ? (
        <p role="alert" className="pt-3 font-bold" style={{ color: "var(--broken)" }}>
          Nie udało się pobrać ustawień globalnych z backendu. Status UNKNOWN, nie zgadujemy wartości.
        </p>
      ) : (
        <div className={compact ? "grid gap-2.5 pt-3" : "grid gap-3 pt-3"}>
          <label className={compact ? "flex items-center gap-2" : "block"}>
            <span className={compact ? "w-28 shrink-0 text-sm font-extrabold" : "px-2 pb-2 block font-extrabold"}>
              Globalny model
            </span>
            <select
              aria-label="Globalny model"
              value={data.globals.model}
              disabled={save.isPending}
              onChange={(e) =>
                save.mutate({ model: e.target.value as IntegrationsState["globals"]["model"] })
              }
              className={selectCls}
              style={selectStyle}
            >
              {modelOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className={compact ? "flex items-center gap-2" : "block"}>
            <span className={compact ? "w-28 shrink-0 text-sm font-extrabold" : "px-2 pb-2 block font-extrabold"}>
              Globalny harness
            </span>
            <select
              aria-label="Globalny harness"
              value={data.globals.harness}
              disabled={save.isPending}
              onChange={(e) =>
                save.mutate({ harness: e.target.value as IntegrationsState["globals"]["harness"] })
              }
              className={selectCls}
              style={selectStyle}
            >
              {harnessOptions.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
          <label className={compact ? "flex items-center gap-2" : "block"}>
            <span className={compact ? "w-28 shrink-0 text-sm font-extrabold" : "px-2 pb-2 block font-extrabold"}>
              Globalny profil MCP
            </span>
            <select
              aria-label="Globalny profil MCP"
              value={data.globals.mcpProfile}
              disabled={save.isPending}
              onChange={(e) =>
                save.mutate({
                  mcpProfile: e.target.value as IntegrationsState["globals"]["mcpProfile"],
                })
              }
              className={selectCls}
              style={selectStyle}
            >
              {Object.entries(MCP_PROFILE_LABEL).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="pt-2 text-sm font-bold break-words" style={{ color: "var(--broken)" }}>
          {error}
        </p>
      )}
      {note && !error && !notice && (
        <p role="status" className="pt-2 text-sm font-bold break-words" style={{ color: "var(--working)" }}>
          {note}
        </p>
      )}
    </div>
  );
}

/* ===== Desktop Commander Remote MCP (GATED, READ_ONLY) ===== */

export function DesktopCommanderPanel({ notice }: { notice?: (msg: string) => void }) {
  const invalidate = useIntegrationsInvalidate();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [gate, setGate] = useState(false);
  const query = useQuery({
    queryKey: ["integrations"],
    queryFn: () => api.getIntegrations({}),
  });
  const dc = query.data?.desktopCommander;

  const ok = (msg: string) => {
    setError("");
    setNote(msg);
    notice?.(msg);
  };
  const fail = (e: unknown) => {
    setNote("");
    setError(e instanceof Error ? e.message : "Coś padło przy Desktop Commanderze.");
  };

  const setApproval = useMutation({
    mutationFn: (args: { stage: "list_devices" | "get_config"; approved: boolean }) =>
      api.setDesktopCommanderApproval({ ...args, gateApproved: true }),
    onSuccess: (state, args) => {
      setGate(false);
      const allowlist = state.desktopCommander.allowlist;
      ok(
        args.approved
          ? `Etap ${args.stage} zatwierdzony gate'em człowieka. Allowlista READ_ONLY: ${allowlist.join(", ") || "pusta"}. To tylko decyzja w backendzie — osobny OAuth nadal niepodpięty, żadne wywołanie nie poszło, status dalej GATED / połączenie UNKNOWN.`
          : `Zatwierdzenie etapu ${args.stage} cofnięte gate'em człowieka. Allowlista READ_ONLY: ${allowlist.join(", ") || "pusta"}. Status dalej GATED / połączenie UNKNOWN.`,
      );
      invalidate(state);
    },
    onError: fail,
  });
  const busy = setApproval.isPending;

  const stageRow = (
    stage: "list_devices" | "get_config",
    title: string,
    description: string,
    approved: boolean,
    approvedAt: string | null,
    blockedReason: string,
  ) => (
    <div
      className="rounded-3xl px-4 py-4"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      <p className="flex flex-wrap items-center gap-2">
        <span className="mono font-extrabold">{stage}</span>
        <span
          className="mono rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
          style={
            approved
              ? { color: "var(--working)", border: "1px solid var(--working)" }
              : { color: "var(--soon)", border: "1px solid var(--soon)" }
          }
        >
          {approved ? "NA ALLOWLIŚCIE" : "POZA ALLOWLISTĄ"}
        </span>
      </p>
      <p className="pt-1.5 font-extrabold">{title}</p>
      <p className="pt-1 text-sm leading-relaxed font-semibold text-[var(--dim)]">{description}</p>
      {approved && approvedAt && (
        <p className="pt-1.5 text-sm font-bold text-[var(--dim)]">
          Zatwierdzono{" "}
          {new Date(approvedAt).toLocaleString("pl-PL", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
          .
        </p>
      )}
      {!approved && blockedReason && (
        <p className="pt-1.5 text-sm font-bold text-[var(--dim)]">{blockedReason}</p>
      )}
      <button
        type="button"
        aria-label={
          approved
            ? `Cofnij zatwierdzenie etapu ${stage} Desktop Commander, gate człowieka`
            : `Zatwierdź etap ${stage} Desktop Commander, gate człowieka`
        }
        disabled={busy || !gate || (!approved && blockedReason !== "")}
        onClick={() => {
          if (!gate) return fail(new Error("Gate: zaznacz zatwierdzenie jako człowiek."));
          setApproval.mutate({ stage, approved: !approved });
        }}
        className="mt-3 inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 font-extrabold disabled:opacity-40"
        style={
          approved
            ? { background: "var(--surface)", border: "1px solid var(--broken)", color: "var(--broken)" }
            : { background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)" }
        }
      >
        <ShieldCheck size={17} />
        {busy
          ? "Zapisuję decyzję…"
          : approved
            ? `Cofnij ${stage} (gate)`
            : `Zatwierdź ${stage} (gate)`}
      </button>
    </div>
  );

  return (
    <Card>
      <div className="px-5 py-4">
        <p className="flex flex-wrap items-center gap-2.5">
          <Terminal size={22} />
          <span className="text-lg font-extrabold">Desktop Commander Remote MCP</span>
          <IntegrationStatusChip status="GATED" />
          <IntegrationStatusChip status="UNKNOWN" />
        </p>
        <p className="mono pt-2 text-sm font-bold break-all text-[var(--dim)]">
          https://mcp.desktopcommander.app/mcp
        </p>
        <p className="pt-2 text-sm leading-relaxed font-semibold text-[var(--dim)]">
          Nazwana integracja domowego PC zamiast generycznego tunelu: nie wystawiasz własnego tunelu
          z PowerShella i nie wklejasz URL-a ani tokenu. Desktop Commander działa jako Remote MCP z
          OAuth, urządzenie <strong>OSA</strong>, a PowerShell jest domyślną powłoką urządzenia. Na
          start wyłącznie odczyt (READ_ONLY).
        </p>
        <ul className="list-disc space-y-1.5 pt-3 pl-5 text-sm leading-relaxed font-semibold text-[var(--dim)]">
          <li>
            Kontrakt <strong>GATED</strong>, połączenie dziś <strong>UNKNOWN</strong>. Ostatni twardy
            dowód: 12.12.2026 <span className="mono">list-tools</span> PASS.
          </li>
          <li>
            Każde żądanie wymaga nagłówka <span className="mono">User-Agent: MuseAgent</span> — bez
            niego serwer zwraca HTTP 403 nawet przy ważnym OAuth.
          </li>
          <li>
            Backend tej przestrzeni potrzebuje <strong>osobnego OAuth</strong> do Desktop Commandera.
            Credential Muse nie jest kopiowany ani wpisywany tutaj; bez osobnego backendu OAuth nie
            ma wywołań i nie udajemy WORKING.
          </li>
          <li>
            Allowlista startuje <strong>pusta</strong>. Etap 1 to wyłącznie{" "}
            <span className="mono">list_devices</span>; <span className="mono">get_config</span>{" "}
            wymaga osobnego zatwierdzenia po etapie 1.
          </li>
          <li>
            Zapisy i komendy PowerShella są <strong>poza scope</strong>. Każde przyszłe wywołanie
            wyłącznie gate'em człowieka i z receiptem bez sekretów (wynik redacted przed
            zapieczętowaniem).
          </li>
        </ul>

        {query.isPending ? (
          <p className="pt-4 font-semibold text-[var(--dim)]">
            Ładuję kontrakt Desktop Commander z backendu…
          </p>
        ) : query.isError || !dc ? (
          <p role="alert" className="pt-4 font-bold" style={{ color: "var(--broken)" }}>
            Nie udało się pobrać kontraktu Desktop Commander z backendu. Status UNKNOWN.
          </p>
        ) : (
          <>
            <p className="pt-3 text-sm leading-relaxed font-bold break-words text-[var(--dim)]">
              {dc.detail}
            </p>
            <p className="flex flex-wrap items-center gap-2 pt-3" aria-label="Allowlista Desktop Commander">
              <span className="font-extrabold">Allowlista READ_ONLY:</span>
              {dc.allowlist.length === 0 ? (
                <span
                  className="mono rounded-full px-3 py-1 text-xs font-bold"
                  style={{ background: "rgba(251,191,36,.12)", color: "var(--soon)", border: "1px solid var(--soon)" }}
                >
                  pusta (start)
                </span>
              ) : (
                dc.allowlist.map((stage) => (
                  <span
                    key={stage}
                    className="mono rounded-full px-3 py-1 text-xs font-bold"
                    style={{ background: "rgba(52,211,153,.16)", color: "var(--working)", border: "1px solid var(--working)" }}
                  >
                    {stage}
                  </span>
                ))
              )}
            </p>

            <label
              className="mt-4 flex cursor-pointer items-center gap-4 rounded-3xl px-5 py-4"
              style={inputStyle}
            >
              <input
                type="checkbox"
                aria-label="Gate: zatwierdzam zmianę allowlisty Desktop Commander jako człowiek"
                checked={gate}
                onChange={(e) => setGate(e.target.checked)}
                className="h-6 w-6 shrink-0"
                style={{ accentColor: "var(--accent)" }}
              />
              <span className="font-bold">
                Gate: zatwierdzam jako człowiek
                <span className="block text-sm font-semibold text-[var(--dim)]">
                  Każde zatwierdzenie etapu jest osobną decyzją zapisywaną w backendzie. Agent sam
                  allowlisty nie zmienia, a zatwierdzenie nie wykonuje wywołania.
                </span>
              </span>
            </label>

            <div className="flex flex-col gap-3 pt-4">
              {stageRow(
                "list_devices",
                "Etap 1 · tylko list_devices",
                "Pierwszy i jedyny odczyt na start: lista urządzeń Desktop Commandera, żeby potwierdzić urządzenie OSA. Nic więcej nie wchodzi na allowlistę tym zatwierdzeniem.",
                dc.approvals.listDevices,
                dc.approvals.listDevicesApprovedAt,
                "",
              )}
              {stageRow(
                "get_config",
                "Etap 2 · get_config osobno",
                "Konfiguracja urządzenia dopiero po etapie 1 i tylko osobnym zatwierdzeniem. Wynik przed receiptem redacted — bez tokenów, kluczy i sekretów.",
                dc.approvals.getConfig,
                dc.approvals.getConfigApprovedAt,
                dc.approvals.listDevices
                  ? ""
                  : "Zablokowane do zatwierdzenia etapu 1 (list_devices).",
              )}
            </div>
            <p className="px-1 pt-3 text-sm leading-relaxed font-semibold text-[var(--dim)]">
              W backendzie tej przestrzeni nie ma jeszcze akcji tools/call dla Desktop Commandera:
              najpierw osobny OAuth, potem wywołanie z allowlisty gate'em człowieka i receipt.
              Zatwierdzenie etapu powyżej nie zmienia statusu na WORKING.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="pt-3 font-bold break-words" style={{ color: "var(--broken)" }}>
            {error}
          </p>
        )}
        {note && !error && !notice && (
          <p role="status" className="flex items-start gap-2 pt-3 font-bold break-words" style={{ color: "var(--working)" }}>
            <Check size={18} className="mt-0.5 shrink-0" /> <span>{note}</span>
          </p>
        )}
      </div>
    </Card>
  );
}

/* ===== Ekran biblioteki ===== */

export function IntegrationsScreen({
  onBack,
  go,
}: {
  onBack: () => void;
  go: (view: string) => void;
}) {
  const invalidate = useIntegrationsInvalidate();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [statusFilter, setStatusFilter] = useState<Status | "all">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [gate, setGate] = useState(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const query = useQuery({
    queryKey: ["integrations"],
    queryFn: () => api.getIntegrations({}),
  });
  const items = useMemo(() => query.data?.items ?? [], [query.data]);

  const ok = (msg: string) => {
    setError("");
    setNote(msg);
  };
  const fail = (e: unknown) => {
    setNote("");
    setError(e instanceof Error ? e.message : "Coś padło w bibliotece integracji.");
  };

  const setEnabled = useMutation({
    mutationFn: (args: { item: IntegrationItem; enabled: boolean }) =>
      api.setIntegrationEnabled({
        id: args.item.id as IntegrationId,
        enabled: args.enabled,
        gateApproved: true,
      }),
    onSuccess: (state, args) => {
      setGate(false);
      ok(
        args.enabled
          ? `${args.item.name} włączone w bibliotece (gate człowieka). Status ${args.item.status} bez zmian — WORKING tylko z dowodu.`
          : `${args.item.name} wyłączone w bibliotece (gate człowieka). Trasa znika z pickera Code, jeśli to model/harness.`,
      );
      invalidate(state);
    },
    onError: fail,
  });
  const saveSecret = useMutation({
    mutationFn: (item: IntegrationItem) =>
      api.saveIntegrationSecret({
        id: item.id as IntegrationId,
        secret: secret.trim(),
        gateApproved: true,
      }),
    onSuccess: (state, item) => {
      setSecret("");
      setGate(false);
      ok(`Sekret dla ${item.name} zapisany wyłącznie server-side (redacted). Status dalej ${item.status} do dowodu.`);
      invalidate(state);
    },
    onError: fail,
  });
  const clearSecret = useMutation({
    mutationFn: (item: IntegrationItem) =>
      api.clearIntegrationSecret({ id: item.id as IntegrationId, gateApproved: true }),
    onSuccess: (state, item) => {
      setGate(false);
      ok(`Sekret dla ${item.name} usunięty z backendu.`);
      invalidate(state);
    },
    onError: fail,
  });
  const busy = setEnabled.isPending || saveSecret.isPending || clearSecret.isPending;

  const filtered = items.filter((i) => {
    if (category !== "all" && i.category !== category) return false;
    if (statusFilter !== "all" && i.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [i.name, i.description, i.scope, ...i.tags].join(" ").toLowerCase().includes(q);
  });

  const counts = {
    working: items.filter((i) => i.status === "WORKING").length,
    gated: items.filter((i) => i.status === "GATED").length,
    unknown: items.filter((i) => i.status === "UNKNOWN").length,
    soon: items.filter((i) => i.status === "SOON").length,
    enabled: items.filter((i) => i.enabled).length,
  };

  return (
    <div className="pb-10">
      <div className="flex items-center gap-4 pt-2 pb-4">
        <button
          type="button"
          aria-label="Wróć"
          onClick={onBack}
          className="flex h-12 w-12 items-center justify-center rounded-full"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-2xl font-extrabold">Integracje</h1>
      </div>
      <p className="px-2 pb-2 font-semibold text-[var(--dim)]">
        Biblioteka wtyczek, skilli, pluginów, konektorów, MCP, harnessów i modeli. Katalog, statusy
        i sekrety żyją w backendzie — klient widzi tylko status, scope i „sekret zapisany: tak/nie".
        Włączenie i zapis sekretu wymagają Twojego gate'u człowieka; włączenie pozycji GATED/SOON
        nie robi z niej WORKING bez dowodu.
      </p>
      {error && (
        <p role="alert" className="px-2 pt-2 font-bold break-words" style={{ color: "var(--broken)" }}>
          {error}
        </p>
      )}
      {note && !error && (
        <p role="status" className="flex items-start gap-2 px-2 pt-2 font-bold break-words" style={{ color: "var(--working)" }}>
          <Check size={18} className="mt-0.5 shrink-0" /> <span>{note}</span>
        </p>
      )}
      {(query.isPending || busy) && (
        <div className="pt-3">
          <MascotActivityRow
            state="analyzing"
            activity={busy ? "Zapisuję integrację w backendzie…" : "Analizuję bibliotekę integracji…"}
            detail="statusy z prawdziwego stanu · sekrety server-side"
          />
        </div>
      )}

      <SectionLabel>Ustawienia globalne</SectionLabel>
      <GlobalSettingsPanel />

      <SectionLabel>Desktop Commander · domowy PC (GATED)</SectionLabel>
      <DesktopCommanderPanel />

      <SectionLabel>
        Katalog ({filtered.length}/{items.length}) · WORKING {counts.working} · GATED {counts.gated} ·
        UNKNOWN {counts.unknown} · SOON {counts.soon} · włączonych {counts.enabled}
      </SectionLabel>

      <label className="relative block">
        <span className="sr-only">Szukaj w bibliotece integracji</span>
        <Search size={20} className="pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-[var(--dim)]" />
        <input
          aria-label="Szukaj w bibliotece integracji"
          placeholder="Szukaj: deepseek, mcp, plugin, github…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputCls} pl-12`}
          style={inputStyle}
        />
      </label>

      <div className="flex flex-wrap gap-2 pt-3" role="group" aria-label="Kategorie integracji">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-label={`Kategoria integracji: ${c.label}`}
            aria-pressed={category === c.id}
            onClick={() => setCategory(c.id)}
            className="rounded-full px-4 py-2 text-sm font-extrabold"
            style={
              category === c.id
                ? { background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)" }
                : { background: "var(--surface)", border: "1px solid var(--border)" }
            }
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 pt-2" role="group" aria-label="Statusy integracji">
        {(["all", "WORKING", "GATED", "UNKNOWN", "SOON"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-label={`Filtr statusu integracji: ${s === "all" ? "wszystkie" : s}`}
            aria-pressed={statusFilter === s}
            onClick={() => setStatusFilter(s)}
            className="mono rounded-full px-3.5 py-1.5 text-xs font-bold"
            style={
              statusFilter === s
                ? { background: "var(--surface-2)", border: "1px solid var(--text)" }
                : { background: "var(--surface)", border: "1px solid var(--border)", color: "var(--dim)" }
            }
          >
            {s === "all" ? "STATUS: WSZYSTKIE" : s}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 pt-4">
        {query.isPending ? (
          <Card>
            <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
              Ładuję katalog integracji z backendu…
            </p>
          </Card>
        ) : query.isError ? (
          <Card>
            <p className="px-6 py-8 text-center font-bold" style={{ color: "var(--broken)" }}>
              Nie udało się pobrać katalogu integracji z backendu. Status UNKNOWN — spróbuj ponownie.
            </p>
          </Card>
        ) : filtered.length === 0 ? (
          <Card>
            <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
              Nic nie pasuje do szukajki/filtrów. Wyczyść szukajkę albo wybierz inną kategorię.
            </p>
          </Card>
        ) : (
          filtered.map((item) => {
            const open = openId === item.id;
            return (
              <Card key={item.id}>
                <div className="px-5 py-4">
                  <button
                    type="button"
                    aria-label={`${open ? "Zwiń" : "Rozwiń"} integrację ${item.name}, status ${item.status}, ${item.enabled ? "włączona" : "wyłączona"}`}
                    aria-expanded={open}
                    onClick={() => {
                      setOpenId(open ? null : item.id);
                      setGate(false);
                      setSecret("");
                    }}
                    className="flex w-full items-start gap-3 text-left"
                  >
                    <span className="flex w-8 shrink-0 justify-center pt-0.5">
                      <CategoryIcon category={item.category} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] leading-snug font-extrabold break-words">
                        {item.name}
                      </span>
                      <span className="block pt-0.5 text-sm leading-snug font-semibold text-[var(--dim)]">
                        {CATEGORY_LABEL[item.category]} · {item.enabled ? "włączona" : "wyłączona"} ·{" "}
                        {AUTH_LABEL[item.auth]}
                        {item.secretLabel ? ` · sekret: ${item.secretSet ? "zapisany" : "brak"}` : ""}
                      </span>
                    </span>
                    <IntegrationStatusChip status={item.status} />
                    <ChevronDown
                      size={19}
                      className={`mt-1 shrink-0 text-[var(--dim)] ${open ? "rotate-180 transition-transform" : "transition-transform"}`}
                    />
                  </button>
                  <p className="pt-2 pl-11 text-sm leading-relaxed font-semibold text-[var(--dim)]">
                    {item.description}
                  </p>

                  {open && (
                    <div className="pt-3 pl-11">
                      <p className="text-sm leading-relaxed font-bold break-words text-[var(--dim)]">
                        {item.statusDetail}
                      </p>
                      <p className="pt-1.5 text-sm font-semibold text-[var(--dim)]">
                        Scope: {item.scope}
                      </p>
                      {item.secretLabel && (
                        <p className="flex items-center gap-1.5 pt-1.5 text-sm font-bold text-[var(--dim)]">
                          <Lock size={15} /> {item.secretLabel}:{" "}
                          {item.secretSet ? "zapisany server-side (redacted)" : "brak — wpisz poniżej"}
                        </p>
                      )}

                      <label
                        className="mt-4 flex cursor-pointer items-center gap-4 rounded-3xl px-5 py-4"
                        style={inputStyle}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Gate: zatwierdzam zmianę integracji ${item.name} jako człowiek`}
                          checked={gate}
                          onChange={(e) => setGate(e.target.checked)}
                          className="h-6 w-6 shrink-0"
                          style={{ accentColor: "var(--accent)" }}
                        />
                        <span className="font-bold">
                          Gate: zatwierdzam jako człowiek
                          <span className="block text-sm font-semibold text-[var(--dim)]">
                            Włączenie/wyłączenie i sekret zapisują się w backendzie. Agent sam tego
                            nie zmienia.
                          </span>
                        </span>
                      </label>

                      <div className="flex flex-wrap gap-2 pt-3">
                        <button
                          type="button"
                          aria-label={`${item.enabled ? "Wyłącz" : "Włącz"} integrację ${item.name}, gate człowieka`}
                          disabled={busy || !gate}
                          onClick={() => {
                            if (!gate)
                              return fail(new Error("Gate: zaznacz zatwierdzenie jako człowiek."));
                            setEnabled.mutate({ item, enabled: !item.enabled });
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 font-extrabold text-[var(--on-accent)] disabled:opacity-40"
                          style={{ background: "var(--accent)" }}
                        >
                          <ShieldCheck size={17} />
                          {item.enabled ? "Wyłącz (gate)" : "Włącz (gate)"}
                        </button>
                        {item.target && TARGET_LABEL[item.target] && (
                          <button
                            type="button"
                            aria-label={`${TARGET_LABEL[item.target]} — ${item.name}`}
                            onClick={() => go(item.target)}
                            className="rounded-full px-5 py-2.5 font-extrabold"
                            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                          >
                            {TARGET_LABEL[item.target]}
                          </button>
                        )}
                      </div>

                      {item.secretLabel && (
                        <div className="flex flex-col gap-2.5 pt-4">
                          <label className="block">
                            <span className="px-2 pb-2 block font-extrabold">{item.secretLabel}</span>
                            <input
                              aria-label={`${item.secretLabel} dla ${item.name}`}
                              {...FIELDS.saveIntegrationSecret.secret}
                              type="password"
                              autoComplete="off"
                              placeholder={
                                item.secretSet
                                  ? "Zapisany server-side — wpisz nowy, aby podmienić"
                                  : "Wklej sekret — trafi tylko do backendu"
                              }
                              value={secret}
                              onChange={(e) => setSecret(e.target.value)}
                              className={`${inputCls} mono text-sm`}
                              style={inputStyle}
                            />
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              aria-label={`Zapisz sekret integracji ${item.name} server-side, gate człowieka`}
                              disabled={busy || !gate || !secret.trim()}
                              onClick={() => {
                                if (!gate)
                                  return fail(new Error("Gate: zaznacz zatwierdzenie jako człowiek."));
                                if (!secret.trim())
                                  return fail(new Error("Wpisz sekret przed zapisem."));
                                saveSecret.mutate(item);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 font-extrabold disabled:opacity-40"
                              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                            >
                              <KeyRound size={17} /> Zapisz sekret (gate)
                            </button>
                            {item.secretSet && (
                              <button
                                type="button"
                                aria-label={`Usuń sekret integracji ${item.name}, gate człowieka`}
                                disabled={busy || !gate}
                                onClick={() => {
                                  if (!gate)
                                    return fail(new Error("Gate: zaznacz zatwierdzenie jako człowiek."));
                                  clearSecret.mutate(item);
                                }}
                                className="rounded-full px-5 py-2.5 font-extrabold disabled:opacity-40"
                                style={{
                                  background: "var(--surface)",
                                  border: "1px solid var(--broken)",
                                  color: "var(--broken)",
                                }}
                              >
                                Usuń sekret (gate)
                              </button>
                            )}
                          </div>
                          <p className="text-sm font-semibold text-[var(--dim)]">
                            Sekret nigdy nie wraca do klienta ani do kontekstu agenta. Po zapisie
                            pole się czyści, zostaje tylko „zapisany: tak".
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
