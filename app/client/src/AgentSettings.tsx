// Settings → Agent: OSA Proof to warstwa dowodowa pod DOWOLNEGO agenta.
// „Podepnij swojego agenta i nazwij go, jak chcesz": nazwa, persona i typ
// połączenia (wbudowany model / własny endpoint OpenAI-compatible / własny
// agent przez webhook). Klucz API zapisywany tylko server-side — UI widzi
// wyłącznie „klucz zapisany: tak/nie". Status połączenia pochodzi z
// prawdziwego testu; bez testu = NIEZWERYFIKOWANY.
import { useState, type ReactNode } from "react";
import { ArrowLeft, Check, Cpu, KeyRound, Plug, Server, X } from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import type { Settings, SettingsPatch } from "./LookFeel";

const FIELDS = actionFields<typeof Actions>();

export type AgentConnection = Settings["agentConnection"];
export type AgentStatus = Settings["agentStatus"];

export function connectionLabel(connection: AgentConnection): string {
  return connection === "openai"
    ? "Własny endpoint (OpenAI-compatible)"
    : connection === "webhook"
      ? "Własny agent (webhook)"
      : "Wbudowany model przestrzeni";
}

export function connectionShortLabel(connection: AgentConnection): string {
  return connection === "openai" ? "własny endpoint" : connection === "webhook" ? "webhook" : "wbudowany model";
}

export function agentStatusLabel(status: AgentStatus): "WORKING" | "FAIL" | "NIEZWERYFIKOWANY" {
  return status === "working" ? "WORKING" : status === "fail" ? "FAIL" : "NIEZWERYFIKOWANY";
}

export function agentStatusColor(status: AgentStatus): string {
  return status === "working" ? "var(--working)" : status === "fail" ? "var(--broken)" : "var(--soon)";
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

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AgentSettingsScreen({
  settings,
  onBack,
  onSave,
  onTest,
  saving,
  testing,
}: {
  settings: Settings;
  onBack: () => void;
  onSave: (patch: SettingsPatch) => Promise<void>;
  onTest: () => Promise<{ status: AgentStatus; detail: string; checkedAt: string; durationMs: number }>;
  saving: boolean;
  testing: boolean;
}) {
  const [name, setName] = useState(settings.agentName);
  const [persona, setPersona] = useState(settings.agentPersona || settings.agentPersonaDefault);
  const [connection, setConnection] = useState<AgentConnection>(settings.agentConnection);
  const [baseUrl, setBaseUrl] = useState(settings.agentBaseUrl);
  const [model, setModel] = useState(settings.agentModel);
  const [apiKey, setApiKey] = useState("");
  const [webhookUrl, setWebhookUrl] = useState(settings.agentWebhookUrl);
  const [error, setError] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const [testResult, setTestResult] = useState<{
    status: AgentStatus;
    detail: string;
    checkedAt: string;
    durationMs: number;
  } | null>(null);

  const dirty =
    name.trim() !== settings.agentName ||
    persona !== (settings.agentPersona || settings.agentPersonaDefault) ||
    connection !== settings.agentConnection ||
    baseUrl.trim() !== settings.agentBaseUrl ||
    model.trim() !== settings.agentModel ||
    webhookUrl.trim() !== settings.agentWebhookUrl ||
    apiKey.trim() !== "";

  function validate(): string {
    if (!name.trim()) return "Daj nazwę agenta — dowolną, jak chcesz.";
    if (connection === "openai") {
      if (!baseUrl.trim()) return "Własny endpoint potrzebuje base URL.";
      if (!model.trim()) return "Własny endpoint potrzebuje nazwy modelu.";
      try {
        new URL(baseUrl.trim());
      } catch {
        return "Base URL nie jest poprawnym adresem.";
      }
    }
    if (connection === "webhook") {
      if (!webhookUrl.trim()) return "Webhook potrzebuje URL Twojego agenta.";
      try {
        new URL(webhookUrl.trim());
      } catch {
        return "Webhook URL nie jest poprawnym adresem.";
      }
    }
    return "";
  }

  async function save(): Promise<boolean> {
    const problem = validate();
    if (problem) {
      setError(problem);
      return false;
    }
    setError("");
    try {
      await onSave({
        agentName: name.trim(),
        // Persona równa domyślnej zapisuje się jako pusta: regeneruje się
        // z nazwą agenta, dopóki nie napiszesz własnej.
        agentPersona: persona.trim() === settings.agentPersonaDefault.trim() ? "" : persona,
        agentConnection: connection,
        agentBaseUrl: baseUrl.trim(),
        agentModel: model.trim(),
        agentWebhookUrl: webhookUrl.trim(),
        ...(apiKey.trim() ? { agentApiKey: apiKey.trim() } : {}),
      });
      setApiKey("");
      setSavedNote("Zapisane server-side. Zmiana połączenia resetuje status — zrób Test połączenia.");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Zapis padł. Spróbuj jeszcze raz.");
      return false;
    }
  }

  async function saveAndTest() {
    setTestResult(null);
    if (dirty && !(await save())) return;
    try {
      const result = await onTest();
      setTestResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Test połączenia padł.");
    }
  }

  const status = testResult?.status ?? settings.agentStatus;
  const statusDetail = testResult?.detail ?? settings.agentStatusDetail;
  const statusCheckedAt = testResult?.checkedAt ?? settings.agentStatusCheckedAt;

  const connectionOptions: { id: AgentConnection; icon: ReactNode; title: string; sub: string }[] = [
    {
      id: "builtin",
      icon: <Cpu size={24} />,
      title: "Wbudowany model przestrzeni",
      sub: "Agent działa od razu, bez własnego endpointu. Persona i nazwa Twoje.",
    },
    {
      id: "openai",
      icon: <Server size={24} />,
      title: "Własny endpoint (OpenAI-compatible)",
      sub: "Base URL + model + klucz API. Np. Ollama, OpenRouter albo Twój serwer z /v1/chat/completions.",
    },
    {
      id: "webhook",
      icon: <Plug size={24} />,
      title: "Własny agent (webhook)",
      sub: "POST z wiadomością, historią i kontekstem łańcucha. Twój agent odpowiada JSON-em {reply, thought?}.",
    },
  ];

  return (
    <div className="pb-10">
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
        <h1 className="text-2xl font-extrabold">Agent</h1>
      </div>
      <p className="px-2 pb-2 font-semibold text-[var(--dim)]">
        OSA Proof to warstwa dowodowa pod dowolnego agenta — nie pod jeden konkretny. Podepnij swojego agenta i
        nazwij go, jak chcesz. Kontekst łańcucha, repo i portfela doklejany jest server-side przy każdej
        odpowiedzi, niezależnie od backendu.
      </p>

      <SectionLabel>Nazwa agenta</SectionLabel>
      <input
        aria-label="Nazwa agenta"
        {...FIELDS.updateSettings.agentName}
        placeholder="np. OSA, Jarvis, Kuba…"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={inputCls}
        style={inputStyle}
      />

      <SectionLabel>Persona (system prompt)</SectionLabel>
      <textarea
        aria-label="Persona agenta (system prompt)"
        {...FIELDS.updateSettings.agentPersona}
        value={persona}
        onChange={(e) => setPersona(e.target.value)}
        rows={9}
        className={`${inputCls} text-[15px] leading-relaxed`}
        style={inputStyle}
      />
      <p className="px-2 pt-2 text-sm font-semibold text-[var(--dim)]">
        Kontekst dowodowy (pełne hashe łańcucha, repo na żywo, portfel Devnet) i granice gate doklejane są
        server-side zawsze, niezależnie od persony. Klucz API nigdy nie trafia do kontekstu.
      </p>
      <button
        type="button"
        aria-label="Przywróć domyślną personę"
        onClick={() => setPersona(settings.agentPersonaDefault)}
        className="mt-3 rounded-full px-5 py-2.5 font-extrabold"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        Przywróć domyślną personę
      </button>

      <SectionLabel>Połączenie</SectionLabel>
      <div className="flex flex-col gap-3" role="radiogroup" aria-label="Typ połączenia agenta">
        {connectionOptions.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={connection === opt.id}
            aria-label={`Połączenie: ${opt.title}`}
            onClick={() => setConnection(opt.id)}
            className="flex items-start gap-3 rounded-[28px] px-5 py-4 text-left"
            style={{
              background: "var(--surface)",
              border: connection === opt.id ? "2.5px solid var(--accent)" : "1px solid var(--border)",
            }}
          >
            <span className="flex w-8 shrink-0 justify-center pt-0.5">{opt.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-extrabold">{opt.title}</span>
              <span className="block pt-0.5 text-sm leading-snug font-semibold text-[var(--dim)]">{opt.sub}</span>
            </span>
            {connection === opt.id && (
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white"
                style={{ background: "var(--accent)" }}
              >
                <Check size={15} strokeWidth={3.5} />
              </span>
            )}
          </button>
        ))}
      </div>

      {connection === "openai" && (
        <>
          <SectionLabel>Endpoint</SectionLabel>
          <div className="flex flex-col gap-3">
            <label className="block">
              <span className="px-2 pb-2 block font-extrabold">Base URL</span>
              <input
                aria-label="Base URL endpointu"
                {...FIELDS.updateSettings.agentBaseUrl}
                placeholder="https://twoj-agent.example.com/v1"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className={`${inputCls} mono text-sm`}
                style={inputStyle}
              />
            </label>
            <label className="block">
              <span className="px-2 pb-2 block font-extrabold">Model</span>
              <input
                aria-label="Nazwa modelu"
                {...FIELDS.updateSettings.agentModel}
                placeholder="np. hermes-3, llama3.1, gpt-4o-mini…"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className={`${inputCls} mono text-sm`}
                style={inputStyle}
              />
            </label>
            <label className="block">
              <span className="px-2 pb-2 block font-extrabold">
                Klucz API · klucz zapisany: {settings.agentApiKeySet ? "tak" : "nie"}
              </span>
              <input
                aria-label="Klucz API endpointu"
                {...FIELDS.updateSettings.agentApiKey}
                type="password"
                autoComplete="off"
                placeholder={
                  settings.agentApiKeySet
                    ? "Zapisany server-side — wpisz nowy, aby podmienić"
                    : "Wklej klucz (zapisze się tylko server-side)"
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className={`${inputCls} mono text-sm`}
                style={inputStyle}
              />
            </label>
            {settings.agentApiKeySet && (
              <button
                type="button"
                aria-label="Usuń zapisany klucz API"
                disabled={saving}
                onClick={() => {
                  void onSave({ clearAgentApiKey: true })
                    .then(() => setSavedNote("Klucz API usunięty. Status połączenia: NIEZWERYFIKOWANY."))
                    .catch((e: unknown) =>
                      setError(e instanceof Error ? e.message : "Nie udało się usunąć klucza."),
                    );
                }}
                className="self-start rounded-full px-5 py-2.5 font-extrabold disabled:opacity-40"
                style={{ background: "var(--surface)", border: "1px solid var(--broken)", color: "var(--broken)" }}
              >
                Usuń klucz API
              </button>
            )}
            <p className="px-2 text-sm font-semibold text-[var(--dim)]">
              Klucz żyje wyłącznie po stronie serwera: nie wraca do przeglądarki, nie trafia do kontekstu agenta
              ani do receiptów. Endpoint musi być osiągalny z internetu — localhost Twojego komputera stąd nie
              zadziała, wystaw go publicznie po HTTPS. Z kluczem API wymagane jest https:// — po plaintext HTTP klucz nie poleci.
            </p>
          </div>
        </>
      )}

      {connection === "webhook" && (
        <>
          <SectionLabel>Webhook</SectionLabel>
          <label className="block">
            <span className="px-2 pb-2 block font-extrabold">URL Twojego agenta</span>
            <input
              aria-label="URL webhooka agenta"
              {...FIELDS.updateSettings.agentWebhookUrl}
              placeholder="https://twoj-agent.example.com/osa-proof"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              className={`${inputCls} mono text-sm`}
              style={inputStyle}
            />
          </label>
          <Card>
            <div className="px-5 py-4">
              <p className="text-sm leading-relaxed font-semibold text-[var(--dim)]">
                OSA Proof wysyła POST JSON: <span className="mono">type</span> („message” albo „ping” przy
                teście), <span className="mono">agent.name/persona</span>, <span className="mono">message</span>,{" "}
                <span className="mono">history</span>, <span className="mono">system</span> i{" "}
                <span className="mono">context</span> (łańcuch z pełnymi hashami, repo, portfel). Twój agent
                odpowiada: <span className="mono">{"{\"reply\": \"...\", \"thought\": \"...\"}"}</span> — thought
                opcjonalny. URL musi być osiągalny z internetu.
              </p>
            </div>
          </Card>
        </>
      )}

      <SectionLabel>Status połączenia</SectionLabel>
      <Card>
        <div className="px-5 py-4">
          <p className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="h-3 w-3 shrink-0 rounded-full"
              style={{ background: agentStatusColor(status) }}
            />
            <span className="mono text-lg font-bold" style={{ color: agentStatusColor(status) }}>
              {agentStatusLabel(status)}
            </span>
            <span className="min-w-0 flex-1 truncate text-right font-bold text-[var(--dim)]">
              {connectionShortLabel(settings.agentConnection)}
              {settings.agentConnection === "openai" && settings.agentModel
                ? ` · ${settings.agentModel}`
                : ""}
            </span>
          </p>
          <p className="pt-2 text-sm leading-relaxed font-semibold break-words text-[var(--dim)]">
            {statusDetail ||
              "Brak testu. Bez dowodu status to NIEZWERYFIKOWANY, nie WORKING — kliknij Test połączenia."}
            {statusCheckedAt ? ` Sprawdzono ${fmtTime(statusCheckedAt)}.` : ""}
            {testResult ? ` Czas testu: ${Math.round(testResult.durationMs / 100) / 10} s.` : ""}
          </p>
          {settings.agentConnection === "openai" && (
            <p className="flex items-center gap-2 pt-2 text-sm font-bold text-[var(--dim)]">
              <KeyRound size={16} /> Klucz API zapisany: {settings.agentApiKeySet ? "tak" : "nie"}
            </p>
          )}
        </div>
      </Card>

      {error && (
        <p role="alert" className="px-2 pt-4 font-bold" style={{ color: "var(--broken)" }}>
          {error}
        </p>
      )}
      {savedNote && !error && (
        <p role="status" className="flex items-center gap-2 px-2 pt-4 font-bold" style={{ color: "var(--working)" }}>
          <Check size={18} /> {savedNote}
        </p>
      )}

      <div className="flex flex-col gap-3 pt-6">
        <button
          type="button"
          aria-label="Zapisz ustawienia agenta"
          disabled={saving || testing || !dirty}
          onClick={() => void save()}
          className="rounded-full py-4 text-lg font-extrabold text-[var(--on-accent)] disabled:opacity-40"
          style={{ background: "var(--accent)" }}
        >
          {saving ? "Zapisuję…" : dirty ? "Zapisz agenta" : "Zapisane"}
        </button>
        <button
          type="button"
          aria-label="Test połączenia agenta"
          disabled={saving || testing}
          onClick={() => void saveAndTest()}
          className="flex items-center justify-center gap-2 rounded-full py-4 text-lg font-extrabold disabled:opacity-40"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          {testing ? (
            "Pinguję agenta…"
          ) : (
            <>
              <Plug size={20} /> Test połączenia{dirty ? " (najpierw zapis)" : ""}
            </>
          )}
        </button>
        <p className="flex items-start gap-2 px-2 text-sm font-semibold text-[var(--dim)]">
          <X size={16} className="mt-0.5 shrink-0" aria-hidden />
          Gate bez zmian: agent nie pieczętuje receiptów ani nie wykonuje mutacji. Odpowiedź zapieczętujesz tylko
          Ty, przyciskiem pod wiadomością.
        </p>
      </div>
    </div>
  );
}
