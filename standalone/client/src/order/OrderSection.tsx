// ZAKON / THE ORDER — szablony agentów OSA (v1, tor B: UI).
//
// Wpięcie przez koordynatora w App.tsx:
//   import { OrderSection } from "./order/OrderSection";
//   <OrderSection onNavigate={(v) => setView(v as View)} />
// onNavigate jest opcjonalne: bez niego akcje nawigacyjne pokazują uczciwe
// BLOCKED zamiast udawać, że coś otworzyły. Widoki używane przez sekcję:
// chat, cli, mcp, home, receipts, gate, code, fleet, contract, replay,
// integrations, agentSettings (wszystkie istnieją w View w App.tsx).
//
// Dane i typy pochodzą z toru A: ./templates (ORDER_TEMPLATES, 11 postaci)
// oraz ../../../shared/agent-dna (AgentDNA, validateAgentDNA,
// exportTemplate/importTemplate, instantiate, assembleOrder). Ta sekcja
// niczego nie wykonuje: Assemble the Order waliduje zespół prawdziwym
// assembleOrder(), ale delegowanie wykonania do executorów podpina
// koordynator — kroki READY mówią to wprost, gated/none = BLOCKED,
// zero udawanego PASS i zero pieczętowanych tu receiptów. Instancje
// startują z zerem grantów (szablon ≠ autoryzacja).
//
// Grafiki: oryginały Zakonu dostarczone przez Osę 22.12.2026 w
// assets/order/ (karty 01–10 wycięte 1:1 z planszy, koło Zakonu,
// logo, murale). avatar.asset wskazuje kartę postaci; własne szablony
// użytkownika dalej używają istniejących assetów maskotki.
import { durableSet } from "../durable-config";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Ban,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Crosshair,
  Download,
  Eye,
  GraduationCap,
  History,
  KeyRound,
  Lock,
  MessageSquare,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  assembleOrder,
  chainEdges,
  exportTemplate,
  importTemplate,
  instantiate,
  validateAgentDNA,
  type AgentDNA,
  type AgentKind,
  type OrderMember,
} from "../../../shared/agent-dna";
import { EXAMPLE_MISSION_TEMPLATE_IDS, ORDER_TEMPLATES } from "./templates";
import type { GuardianMode } from "../guardian/context";
import mascotIdle from "../assets/mascot-idle.jpg";
import cliGhostArtwork from "../assets/cli-ghost-artwork.webp";
import cliAvatar from "../assets/cli-avatar.webp";
import osatechArtwork from "../assets/osatech-artwork.webp";
import hoodedBg from "../assets/hooded-bg.webp";
import mascotAnalyzing from "../assets/mascot-analyzing.webp";
import mascotPlanning from "../assets/mascot-planning.webp";
import mascotSearching from "../assets/mascot-searching.webp";
import mascotThinking from "../assets/mascot-thinking.webp";
import mascotVerifying from "../assets/mascot-verifying.webp";
import mascotWorking from "../assets/mascot-working.webp";
// Oryginalne grafiki Zakonu dostarczone przez Osę 22.12.2026 (webp,
// karty wycięte 1:1 z planszy 10 kart, murale jako tła/galeria).
import cardOsa from "../assets/order/card-osa.webp";
import cardOsaGhost from "../assets/order/card-osa-ghost.webp";
import cardNeurosa from "../assets/order/card-neurosa-baba-jaga.webp";
import cardOldFriends from "../assets/order/card-old-friends.webp";
import cardHermes from "../assets/order/card-hermes.webp";
import cardOsaProof from "../assets/order/card-osa-proof.webp";
import cardOsaGate from "../assets/order/card-osa-gate.webp";
import cardSandbox from "../assets/order/card-sandbox.webp";
import cardOsaTower from "../assets/order/card-osa-tower.webp";
import cardGuardian from "../assets/order/card-guardian.webp";
import orderCircle from "../assets/order/order-circle.webp";
import osaLogo from "../assets/order/osa-logo.webp";
import muralGuardian from "../assets/order/mural-guardian.webp";
import neurosaCauldron from "../assets/order/neurosa-cauldron.webp";
import stainedRed from "../assets/order/stained-red.webp";
import orderWall from "../assets/order/wall.webp";
import orderPanels from "../assets/order/panels.webp";
import stainedCandles from "../assets/order/stained-candles.webp";

export interface OrderSectionProps {
  onNavigate?: (view: string) => void;
}

/** Klucz assetu z avatar.asset -> istniejący plik graficzny Osy. */
const ASSET_BY_KEY: Record<string, string> = {
  "mascot-idle": mascotIdle,
  "cli-ghost-artwork": cliGhostArtwork,
  "cli-avatar": cliAvatar,
  "osatech-artwork": osatechArtwork,
  "hooded-bg": hoodedBg,
  "mascot-analyzing": mascotAnalyzing,
  "mascot-planning": mascotPlanning,
  "mascot-searching": mascotSearching,
  "mascot-thinking": mascotThinking,
  "mascot-verifying": mascotVerifying,
  "mascot-working": mascotWorking,
  "order-card-osa": cardOsa,
  "order-card-osa-ghost": cardOsaGhost,
  "order-card-neurosa-baba-jaga": cardNeurosa,
  "order-card-old-friends": cardOldFriends,
  "order-card-hermes": cardHermes,
  "order-card-osa-proof": cardOsaProof,
  "order-card-osa-gate": cardOsaGate,
  "order-card-sandbox": cardSandbox,
  "order-card-osa-tower": cardOsaTower,
  "order-card-guardian": cardGuardian,
  "order-circle": orderCircle,
};

/** Murale Zakonu (oryginały Osy) — galeria sekcji. */
const ORDER_MURALS: { src: string; label: string }[] = [
  { src: muralGuardian, label: "Guardian — Defender of Human Will (ARAS × OSA)" },
  { src: orderCircle, label: "Koło Zakonu" },
  { src: orderWall, label: "Ściana The Order" },
  { src: stainedRed, label: "Witraż Zakonu" },
  { src: orderPanels, label: "Panele Zakonu" },
  { src: stainedCandles, label: "Witraż Guardian" },
  { src: neurosaCauldron, label: "Kocioł NeurOSA" },
];

const GROUPS: { kind: AgentKind; label: string; sub: string }[] = [
  { kind: "AGENT", label: "Agenci", sub: "Wykonawcy i przewodnicy Zakonu" },
  { kind: "SERVICE", label: "Usługi", sub: "Adaptery: pamięć, dowód, bramka, piaskownica, wieża" },
  { kind: "IDENTITY_SYSTEM", label: "Ekosystem", sub: "Zakon i Old Friends — tożsamość, nie executor" },
];

const GUARDIAN_MODE_LABEL: Record<GuardianMode, string> = {
  teach: "TEACH",
  guide: "GUIDE",
  execute: "EXECUTE",
  verify: "VERIFY",
  recovery: "RECOVERY",
};

/** Tryby Guardiana (guardian/context.ts) przypisane postaciom w UI. */
const GUARDIAN_MODES_BY_ID: Record<string, GuardianMode[]> = {
  osa: ["teach", "guide", "execute", "verify"],
  "osa-ghost": ["teach", "guide", "execute", "verify"],
  hermes: ["teach", "guide", "verify"],
  guardian: ["teach", "guide", "execute", "verify", "recovery"],
  "neurosa-baba-jaga": ["teach", "guide", "verify"],
  "osa-proof": ["teach", "execute", "verify", "recovery"],
  "osa-gate": ["teach", "guide", "execute"],
  sandbox: ["teach", "verify", "recovery"],
  "osa-tower": ["teach", "guide", "verify"],
  "zakon-osa": ["teach", "guide", "execute", "verify", "recovery"],
  "old-friends": ["teach"],
};

/** Widoki App.tsx dla akcji Rozmowa / Historia i dowody (decyzja UI toru B). */
const VIEWS_BY_ID: Record<string, { chat: string; evidence: string }> = {
  osa: { chat: "chat", evidence: "replay" },
  "osa-ghost": { chat: "cli", evidence: "receipts" },
  hermes: { chat: "mcp", evidence: "integrations" },
  guardian: { chat: "home", evidence: "receipts" },
  "neurosa-baba-jaga": { chat: "mcp", evidence: "contract" },
  "osa-proof": { chat: "receipts", evidence: "receipts" },
  "osa-gate": { chat: "gate", evidence: "gate" },
  sandbox: { chat: "code", evidence: "integrations" },
  "osa-tower": { chat: "home", evidence: "fleet" },
  "zakon-osa": { chat: "fleet", evidence: "contract" },
  "old-friends": { chat: "fleet", evidence: "contract" },
};

interface Character {
  dna: AgentDNA;
  custom: boolean;
  image?: string;
  guardianModes: GuardianMode[];
  chatView: string;
  evidenceView: string;
}

function toCharacter(dna: AgentDNA, custom: boolean): Character {
  const views = VIEWS_BY_ID[dna.template_id] ?? { chat: "chat", evidence: "receipts" };
  return {
    dna,
    custom,
    image: ASSET_BY_KEY[dna.avatar.asset],
    guardianModes: GUARDIAN_MODES_BY_ID[dna.template_id] ?? ["teach", "guide"],
    chatView: views.chat,
    evidenceView: views.evidence,
  };
}

const executorAvailable = (dna: AgentDNA) => dna.executor_availability === "available";

function executorReason(dna: AgentDNA): string {
  if (dna.kind === "IDENTITY_SYSTEM")
    return "Ekosystem nigdy nie jest executorem (executor_ref: null) — wykonują członkowie zespołu.";
  if (dna.executor_availability === "gated")
    return `Executor ${dna.executor_ref} jest GATED — etap misji BLOCKED, nigdy fake-PASS.`;
  return `Executor ${dna.executor_ref} dostępny wg szablonu; OrderSection v1 nie deleguje wykonania — podpina je koordynator za Human Gate i grantami człowieka.`;
}

/* ------------------------------------------- własne szablony / JSON v1 */

const STORAGE_KEY = "osa-order-custom-templates-v1";
const MAX_TEMPLATES = 24;

function loadCustomTemplates(): AgentDNA[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t) => validateAgentDNA(t).ok)
      .slice(0, MAX_TEMPLATES) as AgentDNA[];
  } catch {
    return [];
  }
}

/** Import: koperta exportTemplate, surowy AgentDNA, tablica albo {templates:[…]}. */
function parseImportedTemplates(text: string): { templates: AgentDNA[]; errors: string[] } {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { templates: [], errors: ["import nie jest poprawnym JSON"] }; }
  const items: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { templates?: unknown }).templates)
      ? (parsed as { templates: unknown[] }).templates
      : [parsed];
  const templates: AgentDNA[] = [];
  const errors: string[] = [];
  for (const item of items) {
    try {
      // Koperta osa-agent-dna idzie przez importTemplate (format + sekrety + walidacja).
      if (item && typeof item === "object" && (item as { format?: unknown }).format === "osa-agent-dna") {
        templates.push(importTemplate(JSON.stringify(item)));
        continue;
      }
      const result = validateAgentDNA(item);
      if (result.ok) templates.push(item as AgentDNA);
      else errors.push(result.errors.join("; "));
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  return { templates, errors };
}

const splitLines = (v: string) => v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);

/** Formularz podstawowy -> pełny, walidowalny AgentDNA (executor gated). */
function buildCustomTemplate(form: {
  name: string; kind: AgentKind; role: string; lore: string;
  capabilities: string; permissions: string; prohibitions: string; model: string;
}): AgentDNA {
  const slug = form.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "AGENT";
  const ecosystem = form.kind === "IDENTITY_SYSTEM";
  return {
    template_id: `custom-${slug}`,
    version: "1.0.0",
    kind: form.kind,
    name: form.name.trim(),
    description: form.role.trim() || "Własny szablon Zakonu",
    role: form.role.trim() || "custom",
    system_prompt: "Własny szablon Zakonu. Szablon nie jest autoryzacją: granty nadaje tylko człowiek przez OSA Gate, wykonanie tylko za Human Gate.",
    lore: form.lore.trim() || "Własna postać Zakonu — lore do uzupełnienia w eksporcie JSON.",
    personality: [],
    avatar: { asset: "mascot-idle", graphic_slot: `order/custom-${slug}`, graphic_provided: false },
    mascot_states: { idle: "mascot-idle", blocked: "mascot-idle", stopped: "mascot-idle" },
    capabilities: splitLines(form.capabilities),
    required_permissions: splitLines(form.permissions),
    forbidden_actions: [...new Set(["permissions:expand", "gate:approve-self", "secrets:expose", ...splitLines(form.prohibitions)])],
    executor_ref: ecosystem ? null : "adapter:custom",
    adapter: form.kind === "SERVICE",
    executor_availability: ecosystem ? "none" : "gated",
    model_ref: form.model.trim() || null,
    memory_policy: { mode: "isolated", shared_namespaces: [], retention: "project", write_requires_grant: true },
    project_scope: ["osa"],
    approval_policy: { human_gate: "every_stage", approver: "human", stop_anytime: true },
    proof_policy: { receipt_per_stage: true, hash_chain: true, anchor: "optional" },
    tutorial_steps: [{ id: `custom-${slug}-1`, title: "Poznaj postać", body: "Własny szablon: executor GATED do podpięcia, granty nadaje człowiek.", view: "order" }],
    handoff_contract: { consumes: [], produces: [], allowed_next: [] },
    recovery_policy: { on_blocked: "halt", on_failure: "halt", max_retries: 0 },
  };
}

/* ------------------------------------------------------------ UI helpers */

type DetailFocus = "lore" | "tutorial" | "capabilities" | "executor" | "model" | "history";

interface MissionStepResult {
  label: string;
  status: "PLAN" | "READY" | "BLOCKED" | "INVALID";
  detail: string;
}

function StatusChip({ dna }: { dna: AgentDNA }) {
  const ok = executorAvailable(dna);
  const color = ok ? "var(--working)" : "var(--broken)";
  const label = dna.kind === "IDENTITY_SYSTEM" ? "NIE EXECUTOR" : ok ? "EXECUTOR DOSTĘPNY" : "EXECUTOR BLOCKED";
  return (
    <span className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide" style={{ color, border: `1px solid ${color}` }}>
      {label}
    </span>
  );
}

function ActionBtn({ icon, label, onClick, active }: { icon: ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="flex min-h-10 items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-xs font-semibold text-[var(--text)]"
      style={{
        background: active ? "var(--accent)" : "var(--surface-2)",
        border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
        color: active ? "var(--on-accent)" : undefined,
      }}
    >
      {icon}
      <span className="min-w-0 break-words">{label}</span>
    </button>
  );
}

function SectionTitle({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <div className="min-w-0">
      <h3 className="break-words text-lg font-extrabold tracking-tight text-[var(--text)]">{children}</h3>
      {sub ? <p className="mt-0.5 break-words text-sm text-[var(--dim)]">{sub}</p> : null}
    </div>
  );
}

function BulletList({ title, items, icon }: { title: string; items: string[]; icon: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{icon}{title}</p>
      {items.length ? (
        <ul className="mt-1.5 space-y-1">
          {items.map((item, i) => (
            <li key={`${i}-${item}`} className="break-words text-sm leading-snug text-[var(--text)]">• {item}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-sm text-[var(--dim)]">Brak wpisów w szablonie.</p>
      )}
    </div>
  );
}

const inputStyle = { background: "var(--surface-2)", border: "1px solid var(--border)" } as const;
const inputClass = "w-full min-w-0 rounded-2xl px-3 py-2.5 text-sm text-[var(--text)] outline-none";
const focusStyle = (active: boolean) =>
  active ? { outline: "2px solid #e11d2e", outlineOffset: 6, borderRadius: 12 } : undefined;

/* -------------------------------------------------------------- komponent */

export function OrderSection({ onNavigate }: OrderSectionProps) {
  const [custom, setCustom] = useState<AgentDNA[]>(loadCustomTemplates);
  const [selectedId, setSelectedId] = useState<string>("osa");
  const [focus, setFocus] = useState<DetailFocus>("lore");
  const [notice, setNotice] = useState("");
  const [teamIds, setTeamIds] = useState<string[]>([...EXAMPLE_MISSION_TEMPLATE_IDS]);
  const [missionIds, setMissionIds] = useState<string[]>([...EXAMPLE_MISSION_TEMPLATE_IDS]);
  const [missionGoal, setMissionGoal] = useState("Przykładowa misja Zakonu: plan → wykonanie → test → dowód → monitoring → werdykt.");
  const [gate, setGate] = useState(false);
  const [results, setResults] = useState<MissionStepResult[]>([]);
  const [jsonText, setJsonText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const characters = useMemo<Character[]>(
    () => [...ORDER_TEMPLATES.map((d) => toCharacter(d, false)), ...custom.map((d) => toCharacter(d, true))],
    [custom],
  );
  const byId = useMemo(() => new Map(characters.map((c) => [c.dna.template_id, c])), [characters]);
  const selected = byId.get(selectedId) ?? characters[0];

  useEffect(() => {
    try { durableSet(STORAGE_KEY, JSON.stringify(custom)); } catch { /* private mode */ }
  }, [custom]);

  const navigate = (view: string, what: string) => {
    if (!onNavigate) {
      setNotice(`BLOCKED: koordynator nie wpiął onNavigate — nie mogę otworzyć widoku „${view}" (${what}).`);
      return;
    }
    onNavigate(view);
  };

  const openDetail = (c: Character, nextFocus: DetailFocus) => {
    setSelectedId(c.dna.template_id);
    setFocus(nextFocus);
    requestAnimationFrame(() =>
      document.getElementById("order-detail")?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const toggleTeam = (c: Character) => {
    const id = c.dna.template_id;
    const has = teamIds.includes(id);
    if (has) setMissionIds((m) => m.filter((x) => x !== id));
    setTeamIds(has ? teamIds.filter((x) => x !== id) : [...teamIds, id]);
    setResults([]);
    setNotice(has ? `${c.dna.name}: usunięto z zespołu (i z misji).` : `${c.dna.name}: dodano do zespołu.`);
  };

  const assignToMission = (c: Character) => {
    const id = c.dna.template_id;
    setTeamIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    if (missionIds.includes(id)) {
      setNotice(`${c.dna.name}: już jest w kolejności misji (krok ${missionIds.indexOf(id) + 1}).`);
    } else {
      setMissionIds([...missionIds, id]);
      setResults([]);
      setNotice(c.dna.kind === "IDENTITY_SYSTEM"
        ? `${c.dna.name}: przydzielono do planu, ale ekosystem nie może być etapem misji — assembleOrder oznaczy to jako błąd.`
        : `${c.dna.name}: przydzielono do misji jako krok ${missionIds.length + 1}.`);
    }
    requestAnimationFrame(() =>
      document.getElementById("order-assemble")?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const moveMissionStep = (index: number, delta: -1 | 1) => {
    const next = [...missionIds];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setMissionIds(next);
    setResults([]);
  };

  /**
   * Uruchomienie v1 = prawdziwa walidacja assembleOrder() na świeżych
   * instancjach (zero grantów) + uczciwy raport. Wykonania tu nie ma:
   * READY znaczy „executor dostępny wg szablonu", nie „wykonano".
   */
  const runMission = () => {
    if (!missionIds.length) { setNotice("BLOCKED: misja jest pusta — przydziel co najmniej jedną postać."); return; }
    if (!gate) { setNotice("BLOCKED: Human Gate niezatwierdzony."); return; }
    const steps: MissionStepResult[] = [{
      label: "PLAN (lokalnie)",
      status: "PLAN",
      detail: `Cel: ${missionGoal.trim() || "brak celu"} Kolejność: ${missionIds.map((id) => byId.get(id)?.dna.name ?? id).join(" → ")}.`,
    }];
    const members: OrderMember[] = [];
    for (const id of missionIds) {
      const c = byId.get(id);
      if (!c) { steps.push({ label: id, status: "INVALID", detail: "Postać nie istnieje w szablonach." }); continue; }
      try {
        members.push({ dna: c.dna, instance: instantiate(c.dna) });
      } catch (e) {
        steps.push({
          label: c.dna.name, status: "INVALID",
          detail: `${e instanceof Error ? e.message : String(e)} — ekosystem nie jest etapem misji.`,
        });
      }
    }
    if (members.length) {
      const assembled = assembleOrder(members, chainEdges(members));
      for (const error of assembled.errors)
        steps.push({ label: "Walidacja zespołu (assembleOrder)", status: "INVALID", detail: error });
      for (const stage of assembled.stages) {
        const c = byId.get(stage.template_id);
        steps.push(stage.status === "BLOCKED"
          ? { label: `${c?.dna.name ?? stage.template_id} — ${stage.executor_ref ?? "brak executora"}`, status: "BLOCKED", detail: stage.blocked_reason ?? "Executor niedostępny." }
          : {
              label: `${c?.dna.name ?? stage.template_id} — ${stage.executor_ref}`,
              status: "READY",
              detail: `Etap gotowy wg assembleOrder, ale OrderSection v1 nie deleguje wykonania i instancja ma zero grantów (wymagane: ${stage.required_permissions.join(", ") || "brak"} — grant nadaje człowiek przez OSA Gate). Nic nie wykonano, brak receiptu.`,
            });
      }
    }
    steps.push({
      label: "VERIFY + receipt (OSA Proof)",
      status: "BLOCKED",
      detail: "Brak wyniku wykonania, więc nie ma czego weryfikować i nie zapieczętowano receiptu. PASS dopiero po prawdziwym wykonaniu za Human Gate.",
    });
    setResults(steps);
    setNotice("Walidacja zespołu wykonana (assembleOrder). Wykonanie misji BLOCKED do podpięcia executorów i grantów przez koordynatora.");
  };

  /* --- własny szablon + JSON --- */
  const [form, setForm] = useState({
    name: "", kind: "AGENT" as AgentKind, role: "", lore: "",
    capabilities: "", permissions: "", prohibitions: "", model: "",
  });

  const addCustom = () => {
    if (!form.name.trim()) { setNotice("BLOCKED: podaj nazwę własnego szablonu."); return; }
    const template = buildCustomTemplate(form);
    const validation = validateAgentDNA(template);
    if (!validation.ok) { setNotice(`BLOCKED: szablon nie przechodzi walidacji AgentDNA: ${validation.errors.join("; ")}`); return; }
    if (byId.has(template.template_id)) { setNotice(`BLOCKED: szablon „${template.template_id}" już istnieje — zmień nazwę.`); return; }
    if (custom.length >= MAX_TEMPLATES) { setNotice(`BLOCKED: limit ${MAX_TEMPLATES} własnych szablonów.`); return; }
    setCustom([...custom, template]);
    setSelectedId(template.template_id);
    setForm({ name: "", kind: "AGENT", role: "", lore: "", capabilities: "", permissions: "", prohibitions: "", model: "" });
    setNotice(`${template.name}: dodano własny szablon (executor GATED do podpięcia, zero grantów).`);
  };

  const exportText = () => {
    const source = custom.length ? custom : [selected.dna];
    // Koperty osa-agent-dna z exportTemplate (walidacja + odrzucenie sekretów).
    return JSON.stringify(source.map((d) => JSON.parse(exportTemplate(d)) as unknown), null, 2);
  };

  const doExport = () => {
    try {
      setJsonText(exportText());
      setNotice(custom.length
        ? `Wyeksportowano ${custom.length} własnych szablonów (koperty osa-agent-dna, bez sekretów).`
        : `Brak własnych szablonów — wyeksportowano wybrany: ${selected.dna.name}.`);
    } catch (e) {
      setNotice(`BLOCKED: eksport odrzucony przez walidację: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const downloadJson = () => {
    const text = jsonText.trim() || exportText();
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "osa-order-templates.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const doImport = (text: string) => {
    const { templates, errors } = parseImportedTemplates(text);
    if (!templates.length) {
      setNotice(`BLOCKED: import odrzucony — ${errors[0] ?? "brak poprawnych szablonów AgentDNA"}. Nic nie zapisano.`);
      return;
    }
    const known = new Set(characters.map((c) => c.dna.template_id));
    const fresh = templates.filter((t) => !known.has(t.template_id)).slice(0, Math.max(0, MAX_TEMPLATES - custom.length));
    if (!fresh.length) { setNotice("BLOCKED: wszystkie importowane szablony już istnieją albo przekroczono limit."); return; }
    setCustom([...custom, ...fresh]);
    setNotice(`Zaimportowano ${fresh.length} szablonów AgentDNA${errors.length ? `; odrzucono ${errors.length} niepoprawnych` : ""}. Granty startują od zera.`);
  };

  const removeCustom = (c: Character) => {
    const id = c.dna.template_id;
    setCustom(custom.filter((t) => t.template_id !== id));
    setTeamIds(teamIds.filter((x) => x !== id));
    setMissionIds(missionIds.filter((x) => x !== id));
    if (selectedId === id) setSelectedId("osa");
    setNotice(`${c.dna.name}: usunięto własny szablon.`);
  };

  /* ---------------------------------------------------------------- render */

  return (
    <section className="w-full min-w-0 overflow-x-hidden" aria-label="Zakon — The Order">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-[28px]" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <img src={muralGuardian} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_20%] opacity-35" />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.88) 55%, rgba(0,0,0,0.96) 100%)" }} />
        <img src={osaLogo} alt="" aria-hidden className="pointer-events-none absolute -right-6 -top-6 h-40 w-40 object-contain opacity-20" />
        <div className="relative min-w-0 p-5">
          <div className="flex items-center gap-3"><img src={osaLogo} alt="Logo OSA" className="h-14 w-14 shrink-0 object-contain" /><p className="mono text-[11px] font-bold uppercase tracking-[0.25em]" style={{ color: "#e11d2e" }}>Zakon / The Order</p></div>
          <h2 className="mt-1 break-words text-3xl font-black tracking-tight text-white">Szablony agentów OSA</h2>
          <p className="mt-2 max-w-prose break-words text-sm leading-relaxed text-zinc-200">
            11 postaci: agenci, usługi i ekosystem. Poznaj rolę, uprawnienia i zakazy, złóż zespół,
            ustaw kolejność misji i zatwierdź Human Gate. CLAIM ≠ PROOF — szablon nie jest
            autoryzacją, a gdzie executor jest GATED, zobaczysz uczciwe BLOCKED.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {GROUPS.map((g) => (
              <span key={g.kind} className="mono rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide text-white" style={{ background: "rgba(0,0,0,0.65)", border: "1px solid rgba(255,255,255,0.35)" }}>
                {g.label.toUpperCase()}: {characters.filter((c) => c.dna.kind === g.kind).length}
              </span>
            ))}
            <span className="mono rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide" style={{ color: "#e11d2e", border: "1px solid #e11d2e" }}>
              HUMAN GATE WYMAGANY
            </span>
          </div>
        </div>
      </div>

      {notice ? (
        <p role="status" className="mt-3 break-words rounded-[20px] px-4 py-3 text-sm text-[var(--text)]" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          {notice}
        </p>
      ) : null}

      {/* Karty postaci wg grup */}
      {GROUPS.map((group) => (
        <div key={group.kind} className="mt-6 min-w-0">
          <SectionTitle sub={group.sub}>{group.label}</SectionTitle>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {characters.filter((c) => c.dna.kind === group.kind).map((c) => {
              const id = c.dna.template_id;
              const inTeam = teamIds.includes(id);
              const missionPos = missionIds.indexOf(id);
              return (
                <article
                  key={id}
                  className="min-w-0 overflow-hidden rounded-[28px]"
                  style={{ background: "var(--surface)", border: `1px solid ${selectedId === id ? "#e11d2e" : "var(--border)"}` }}
                >
                  {c.image ? (
                    <button type="button" onClick={() => openDetail(c, "lore")} aria-label={`Poznaj: ${c.dna.name}`} className="block w-full bg-black">
                      <img src={c.image} alt={`${c.dna.name} — oryginalna karta Zakonu`} className="aspect-[301/506] w-full object-contain" loading="lazy" />
                    </button>
                  ) : (
                    <div className="flex aspect-[301/506] w-full flex-col items-center justify-center gap-1 px-4 text-center" style={{ background: "var(--surface-2)" }}>
                      <span className="text-3xl font-black tracking-tight" style={{ color: "#e11d2e" }}>{c.dna.name.slice(0, 1)}</span>
                      <span className="break-words text-[11px] text-[var(--dim)]">brak assetu {c.dna.avatar.asset} — pusty slot {c.dna.avatar.graphic_slot}</span>
                    </div>
                  )}
                  <div className="min-w-0 p-2.5">
                    <div className="flex min-w-0 items-center justify-between gap-1.5">
                      <h4 className="min-w-0 truncate text-sm font-extrabold text-[var(--text)]">{c.dna.name}{c.custom ? " · własny" : ""}</h4>
                      <span aria-label={executorAvailable(c.dna) ? "executor dostępny" : "executor blocked"} title={executorAvailable(c.dna) ? "Executor dostępny" : "Executor BLOCKED"} className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: executorAvailable(c.dna) ? "var(--working)" : "var(--broken)" }} />
                    </div>
                    <p className="mono mt-0.5 truncate text-[10px] text-[var(--dim)]">
                      {inTeam ? "w zespole" : c.dna.kind === "IDENTITY_SYSTEM" ? "ekosystem" : executorAvailable(c.dna) ? "executor dostępny" : "executor BLOCKED"}
                      {missionPos >= 0 ? ` · misja ${missionPos + 1}` : ""}
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      <button type="button" onClick={() => openDetail(c, "lore")} className="flex min-h-9 items-center justify-center gap-1 rounded-full px-2 py-1.5 text-[11px] font-bold text-[var(--text)]" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                        <Eye size={13} /> Poznaj
                      </button>
                      <button type="button" onClick={() => toggleTeam(c)} aria-pressed={inTeam} className="flex min-h-9 items-center justify-center gap-1 rounded-full px-2 py-1.5 text-[11px] font-bold" style={inTeam ? { background: "var(--accent)", color: "var(--on-accent)", border: "1px solid var(--accent)" } : { background: "var(--surface-2)", color: "var(--text)", border: "1px solid var(--border)" }}>
                        {inTeam ? <Check size={13} /> : <Users size={13} />} {inTeam ? "W zespole" : "Do zespołu"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ))}

      {/* Panel szczegółów wybranej postaci */}
      <div id="order-detail" className="mt-6 min-w-0 scroll-mt-4 overflow-hidden rounded-[28px]" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        {selected.image ? (
          <img src={selected.image} alt={`${selected.dna.name} — grafika Osy (${selected.dna.avatar.asset})`} className="max-h-[480px] w-full bg-black object-contain" loading="lazy" />
        ) : null}
        <div className="min-w-0 p-5">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="mono text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: "#e11d2e" }}>
                {GROUPS.find((g) => g.kind === selected.dna.kind)?.label} · {selected.dna.template_id} · v{selected.dna.version}
              </p>
              <h3 className="mt-0.5 break-words text-2xl font-black tracking-tight text-[var(--text)]">{selected.dna.name}</h3>
              <p className="mt-0.5 break-words text-sm text-[var(--dim)]">{selected.dna.description}</p>
              <p className="mono mt-1 break-words text-[11px] text-[var(--dim)]">
                rola: {selected.dna.role}
                {selected.dna.personality.length ? ` · ${selected.dna.personality.join(" / ")}` : ""}
              </p>
            </div>
            <StatusChip dna={selected.dna} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Akcje postaci">
            <ActionBtn icon={<GraduationCap size={14} />} label="Samouczek" onClick={() => setFocus("tutorial")} />
            <ActionBtn icon={<MessageSquare size={14} />} label="Rozmowa" onClick={() => navigate(selected.chatView, `rozmowa z ${selected.dna.name}`)} />
            <ActionBtn icon={<Sparkles size={14} />} label="Capabilities" onClick={() => setFocus("capabilities")} />
            <ActionBtn icon={<Play size={14} />} label={`Executor: ${selected.dna.kind === "IDENTITY_SYSTEM" ? "brak" : executorAvailable(selected.dna) ? "dostępny" : "BLOCKED"}`} onClick={() => setFocus("executor")} />
            <ActionBtn icon={<Cpu size={14} />} label="Model" onClick={() => setFocus("model")} />
            <ActionBtn icon={teamIds.includes(selected.dna.template_id) ? <Check size={14} /> : <Users size={14} />} label={teamIds.includes(selected.dna.template_id) ? "W zespole — usuń" : "Dodaj do zespołu"} active={teamIds.includes(selected.dna.template_id)} onClick={() => toggleTeam(selected)} />
            <ActionBtn icon={<Crosshair size={14} />} label="Przydziel do misji" active={missionIds.includes(selected.dna.template_id)} onClick={() => assignToMission(selected)} />
            <ActionBtn icon={<History size={14} />} label="Historia i dowody" onClick={() => setFocus("history")} />
          </div>
          <p className="mt-2 break-words text-[11px] text-[var(--dim)]">
            Grafika: oryginał Osy „{selected.dna.avatar.asset}"; slot:{" "}
            {selected.dna.avatar.graphic_slot} ({selected.dna.avatar.graphic_provided ? "dostarczona 22.12.2026" : "jeszcze niedostarczona"}).
          </p>

          <div className="mt-4 space-y-5">
            <div className="min-w-0" style={focusStyle(focus === "lore")}>
              <BulletList title="Lore" icon={<BookOpen size={14} />} items={[selected.dna.lore]} />
            </div>
            <div className="min-w-0" style={focusStyle(focus === "tutorial")}>
              <BulletList
                title={`Samouczek (Guardian: ${selected.guardianModes.map((m) => GUARDIAN_MODE_LABEL[m]).join(" / ")})`}
                icon={<GraduationCap size={14} />}
                items={selected.dna.tutorial_steps.map((s) => `${s.title}: ${s.body}`)}
              />
            </div>
            <div className="min-w-0" style={focusStyle(focus === "capabilities")}>
              <BulletList title="Capabilities" icon={<Sparkles size={14} />} items={selected.dna.capabilities} />
            </div>
            <BulletList
              title="Uprawnienia wymagane (szablon ≠ grant; instancja startuje z zerem)"
              icon={<KeyRound size={14} />}
              items={selected.dna.required_permissions}
            />
            <BulletList title="Zakazy (forbidden_actions)" icon={<Ban size={14} />} items={selected.dna.forbidden_actions} />
            <div className="min-w-0" style={focusStyle(focus === "executor")}>
              <BulletList
                title="Executor"
                icon={<Play size={14} />}
                items={[
                  `${selected.dna.executor_ref ?? "brak (ekosystem)"} — ${selected.dna.executor_availability}${selected.dna.adapter ? " · adapter usługi" : ""}`,
                  executorReason(selected.dna),
                  `Human Gate: ${selected.dna.approval_policy.human_gate}, zatwierdza wyłącznie człowiek; STOP w każdej chwili: ${selected.dna.approval_policy.stop_anytime ? "tak" : "nie"}.`,
                  `Pamięć: ${selected.dna.memory_policy.mode}, retencja ${selected.dna.memory_policy.retention}, zapis wspólnej pamięci wymaga grantu: ${selected.dna.memory_policy.write_requires_grant ? "tak" : "nie"}.`,
                  `Dowód: receipt na etap ${selected.dna.proof_policy.receipt_per_stage ? "tak" : "nie"}, hash-chain ${selected.dna.proof_policy.hash_chain ? "tak" : "nie"}, anchor ${selected.dna.proof_policy.anchor}.`,
                ]}
              />
            </div>
            <div className="min-w-0" style={focusStyle(focus === "model")}>
              <BulletList
                title="Model"
                icon={<Cpu size={14} />}
                items={[
                  selected.dna.model_ref
                    ? `model_ref: ${selected.dna.model_ref} (zmiana modelu zachowuje tożsamość instancji)`
                    : "model_ref: brak (null) — model bierze się z ustawień agenta albo postać jest usługą/ekosystemem bez modelu. Kluczy nigdy nie wpisuje się do szablonu.",
                ]}
              />
              <div className="mt-2">
                <ActionBtn icon={<Cpu size={14} />} label="Ustawienia agenta / model" onClick={() => navigate("agentSettings", "ustawienia modelu")} />
              </div>
            </div>
            <div className="min-w-0" style={focusStyle(focus === "history")}>
              <BulletList
                title="Historia i dowody"
                icon={<History size={14} />}
                items={[
                  "Ta sekcja nie trzyma własnej historii — dowodem są receipti i Replay w aplikacji, nie deklaracje karty.",
                  `Źródło dowodów dla ${selected.dna.name}: widok „${selected.evidenceView}".`,
                  `Handoff: przyjmuje [${selected.dna.handoff_contract.consumes.join(", ") || "—"}], produkuje [${selected.dna.handoff_contract.produces.join(", ") || "—"}].`,
                ]}
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                <ActionBtn icon={<History size={14} />} label="Otwórz historię i dowody" onClick={() => navigate(selected.evidenceView, `historia ${selected.dna.name}`)} />
                <ActionBtn icon={<MessageSquare size={14} />} label="Rozmowa" onClick={() => navigate(selected.chatView, `rozmowa z ${selected.dna.name}`)} />
                {selected.custom ? (
                  <ActionBtn icon={<Trash2 size={14} />} label="Usuń własny szablon" onClick={() => removeCustom(selected)} />
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Murale Zakonu — oryginalne grafiki Osy */}
      <div className="mt-6 min-w-0">
        <SectionTitle sub="Oryginały dostarczone przez Osę 22.12.2026 — bez rekonstrukcji i zastępczych grafik.">Murale Zakonu</SectionTitle>
        <div className="mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2">
          {ORDER_MURALS.map((m) => (
            <figure key={m.label} className="w-[85%] shrink-0 snap-start overflow-hidden rounded-[24px] sm:w-[60%]" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
              <img src={m.src} alt={m.label} className="h-52 w-full object-cover" loading="lazy" />
              <figcaption className="break-words px-4 py-2.5 text-sm font-semibold text-[var(--text)]">{m.label}</figcaption>
            </figure>
          ))}
        </div>
      </div>

      {/* Assemble the Order */}
      <div id="order-assemble" className="mt-6 min-w-0 scroll-mt-4 rounded-[28px] p-5" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <SectionTitle sub="Wybierz zespół, ustaw kolejność misji, zatwierdź Human Gate. Walidacja idzie przez prawdziwe assembleOrder() z shared/agent-dna; wykonanie deleguje dopiero koordynator.">
          Assemble the Order
        </SectionTitle>

        <p className="mt-4 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Zespół</p>
        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {characters.map((c) => (
            <label key={c.dna.template_id} className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2.5" style={inputStyle}>
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-[#e11d2e]"
                checked={teamIds.includes(c.dna.template_id)}
                onChange={() => toggleTeam(c)}
              />
              <span className="min-w-0 flex-1 break-words text-sm font-semibold text-[var(--text)]">{c.dna.name}</span>
              <span className="mono shrink-0 text-[10px] font-bold" style={{ color: executorAvailable(c.dna) ? "var(--working)" : "var(--broken)" }}>
                {c.dna.kind === "IDENTITY_SYSTEM" ? "EKOSYSTEM" : executorAvailable(c.dna) ? "DOSTĘPNY" : "BLOCKED"}
              </span>
            </label>
          ))}
        </div>

        <label className="mt-4 block min-w-0">
          <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Cel przykładowej misji</span>
          <input
            className={`${inputClass} mt-1.5`}
            style={inputStyle}
            value={missionGoal}
            maxLength={240}
            onChange={(e) => { setMissionGoal(e.target.value); setResults([]); }}
          />
        </label>

        <p className="mt-4 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Kolejność misji</p>
        {missionIds.length ? (
          <ol className="mt-2 space-y-1.5">
            {missionIds.map((id, index) => {
              const c = byId.get(id);
              if (!c) return null;
              return (
                <li key={id} className="flex min-w-0 items-center gap-2 rounded-2xl px-3 py-2.5" style={inputStyle}>
                  <span className="mono shrink-0 text-xs font-black" style={{ color: "#e11d2e" }}>{index + 1}.</span>
                  <span className="min-w-0 flex-1 break-words text-sm font-semibold text-[var(--text)]">
                    {c.dna.name} <span className="font-normal text-[var(--dim)]">— {c.dna.executor_ref ?? "brak executora"}</span>
                  </span>
                  <button type="button" aria-label={`Przesuń ${c.dna.name} w górę`} disabled={index === 0} onClick={() => moveMissionStep(index, -1)} className="shrink-0 rounded-full p-1.5 text-[var(--text)] disabled:opacity-30" style={{ background: "var(--surface)" }}>
                    <ChevronUp size={16} />
                  </button>
                  <button type="button" aria-label={`Przesuń ${c.dna.name} w dół`} disabled={index === missionIds.length - 1} onClick={() => moveMissionStep(index, 1)} className="shrink-0 rounded-full p-1.5 text-[var(--text)] disabled:opacity-30" style={{ background: "var(--surface)" }}>
                    <ChevronDown size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Usuń ${c.dna.name} z misji`}
                    onClick={() => { setMissionIds(missionIds.filter((x) => x !== id)); setResults([]); }}
                    className="shrink-0 rounded-full p-1.5 text-[var(--text)]"
                    style={{ background: "var(--surface)" }}
                  >
                    <X size={16} />
                  </button>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-2 break-words text-sm text-[var(--dim)]">
            Misja jest pusta. Użyj „Przydziel do misji" na karcie postaci — przydział dokłada ją też do zespołu.
          </p>
        )}

        <label className="mt-4 flex min-w-0 cursor-pointer items-start gap-2.5 rounded-2xl px-3 py-3" style={{ background: "var(--surface-2)", border: "1px solid #e11d2e" }}>
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#e11d2e]" checked={gate} onChange={(e) => setGate(e.target.checked)} />
          <span className="min-w-0 break-words text-sm text-[var(--text)]">
            <strong>Human Gate:</strong> zatwierdzam dokładny zakres powyższego planu misji.
            Rozumiem, że v1 waliduje zespół przez assembleOrder(), ale nie deleguje wykonania
            ani nie nadaje grantów — kroki GATED zakończą się BLOCKED, żaden receipt nie zostanie
            zapieczętowany w tej sekcji.
          </span>
        </label>

        <button
          type="button"
          onClick={runMission}
          disabled={!gate || !missionIds.length}
          className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-4 py-3 text-sm font-extrabold disabled:opacity-40"
          style={{ background: "var(--accent)", color: "var(--on-accent)" }}
        >
          <Lock size={16} /> Uruchom misję za Human Gate
        </button>
        {!gate || !missionIds.length ? (
          <p className="mt-2 break-words text-center text-xs text-[var(--dim)]">
            {!missionIds.length ? "Najpierw przydziel postacie do misji." : "Przycisk odblokuje zaznaczenie Human Gate."}
          </p>
        ) : null}

        {results.length ? (
          <div className="mt-4 min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Wynik kroków</p>
            <ol className="mt-2 space-y-1.5">
              {results.map((step, index) => {
                const color = step.status === "BLOCKED" || step.status === "INVALID"
                  ? "var(--broken)"
                  : step.status === "READY" ? "var(--working)" : "var(--soon)";
                return (
                  <li key={`${step.label}-${index}`} className="min-w-0 rounded-2xl px-3 py-2.5" style={inputStyle}>
                    <p className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="min-w-0 break-words text-sm font-bold text-[var(--text)]">{index + 1}. {step.label}</span>
                      <span className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ color, border: `1px solid ${color}` }}>
                        {step.status}
                      </span>
                    </p>
                    <p className="mt-1 break-words text-sm leading-snug text-[var(--dim)]">{step.detail}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : null}
      </div>

      {/* Własny szablon + eksport/import JSON */}
      <div className="mt-6 min-w-0 rounded-[28px] p-5" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
        <SectionTitle sub="Formularz podstawowy buduje pełny AgentDNA (walidowany validateAgentDNA), zapis lokalny na urządzeniu, executor GATED, zero grantów. Nigdy nie wpisuj sekretów — eksport/import je odrzucają.">
          Własny szablon agenta
        </SectionTitle>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block min-w-0">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Nazwa *</span>
            <input className={`${inputClass} mt-1.5`} style={inputStyle} value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="np. Strażnik Archiwum" />
          </label>
          <label className="block min-w-0">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Grupa</span>
            <select className={`${inputClass} mt-1.5`} style={inputStyle} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as AgentKind })}>
              {GROUPS.map((g) => <option key={g.kind} value={g.kind}>{g.label}</option>)}
            </select>
          </label>
          <label className="block min-w-0 sm:col-span-2">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Rola / opis</span>
            <input className={`${inputClass} mt-1.5`} style={inputStyle} value={form.role} maxLength={200} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="Jedno zdanie: za co odpowiada" />
          </label>
          <label className="block min-w-0 sm:col-span-2">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Lore</span>
            <textarea className={`${inputClass} mt-1.5`} style={inputStyle} rows={3} maxLength={1200} value={form.lore} onChange={(e) => setForm({ ...form, lore: e.target.value })} placeholder="Kim jest, skąd się wziął, jak działa" />
          </label>
          <label className="block min-w-0">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Capabilities (po przecinku lub linii)</span>
            <textarea className={`${inputClass} mt-1.5`} style={inputStyle} rows={3} value={form.capabilities} onChange={(e) => setForm({ ...form, capabilities: e.target.value })} />
          </label>
          <label className="block min-w-0">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Uprawnienia wymagane (po przecinku lub linii)</span>
            <textarea className={`${inputClass} mt-1.5`} style={inputStyle} rows={3} value={form.permissions} onChange={(e) => setForm({ ...form, permissions: e.target.value })} placeholder="np. receipt:verify" />
          </label>
          <label className="block min-w-0">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Dodatkowe zakazy (po przecinku lub linii)</span>
            <textarea className={`${inputClass} mt-1.5`} style={inputStyle} rows={3} value={form.prohibitions} onChange={(e) => setForm({ ...form, prohibitions: e.target.value })} placeholder="permissions:expand i gate:approve-self są zawsze" />
          </label>
          <label className="block min-w-0">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Model (model_ref, nigdy klucz)</span>
            <input className={`${inputClass} mt-1.5`} style={inputStyle} value={form.model} maxLength={120} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="puste = model z ustawień agenta" />
          </label>
        </div>
        <button
          type="button"
          onClick={addCustom}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-4 py-3 text-sm font-extrabold"
          style={{ background: "var(--accent)", color: "var(--on-accent)" }}
        >
          <Plus size={16} /> Dodaj własny szablon
        </button>

        <p className="mt-6 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Eksport / import JSON (koperty osa-agent-dna, bez sekretów)</p>
        <textarea
          className={`${inputClass} mono mt-2`}
          style={inputStyle}
          rows={8}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          placeholder='[{"format":"osa-agent-dna","format_version":1,"template":{…}}]'
          aria-label="JSON szablonów agentów"
        />
        <div className="mt-3 flex flex-wrap gap-1.5">
          <ActionBtn icon={<Download size={14} />} label="Eksportuj do pola JSON" onClick={doExport} />
          <ActionBtn icon={<Download size={14} />} label="Pobierz plik JSON" onClick={downloadJson} />
          <ActionBtn icon={<Upload size={14} />} label="Importuj z pola JSON" onClick={() => doImport(jsonText)} />
          <ActionBtn icon={<Upload size={14} />} label="Importuj z pliku" onClick={() => fileRef.current?.click()} />
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Plik JSON szablonów"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 256_000) { setNotice("BLOCKED: plik importu większy niż 256 KB."); return; }
              void file.text().then(doImport).catch(() => setNotice("BLOCKED: nie udało się odczytać pliku importu."));
            }}
          />
        </div>
        <p className="mt-3 flex min-w-0 items-start gap-1.5 break-words text-xs leading-relaxed text-[var(--dim)]">
          <ShieldCheck size={14} className="mt-0.5 shrink-0" />
          <span>
            Eksport/import idą przez exportTemplate/importTemplate z shared/agent-dna:
            walidacja AgentDNA i odrzucenie pól sekretnych. Import przyjmuje kopertę,
            surowy AgentDNA, tablicę albo {"{templates:[…]}"}; duplikaty template_id są pomijane.
          </span>
        </p>
      </div>
    </section>
  );
}

export default OrderSection;
