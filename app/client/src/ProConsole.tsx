// Pro / Console — panele na podstawie audytu technicznego READ_ONLY
// osa-proof main @08616e3d (19.12.2026). Jedna apka warstwowa: rdzeń
// mobilny bez zmian, ciężkie widoki tutaj. Dane przestrzeni (łańcuch,
// fleet, czat, dostawy) są prawdziwe i liczone na żywo; statusy repo
// pochodzą z audytu i są oznaczone jako migawka, nie LIVE. CLAIM ≠ PROOF.

import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Anchor,
  ArrowLeft,
  Brain,
  Check,
  ChevronRight,
  Coins,
  GitBranch,
  Layers,
  Lock,
  Network,
  Route,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { Mascot } from "./Mascot";
import { N8 } from "./n8";

type State = ApiResponse<typeof api, "getState">;
type Repo = ApiResponse<typeof api, "repoStatus">;
type Runtime = ApiResponse<typeof api, "runtimeStatus">;
type Wallet = ApiResponse<typeof api, "anchorWalletStatus">;
type Usage = ApiResponse<typeof api, "proConsole">["usage"];

export type ProTarget =
  | "fleet"
  | "mcp"
  | "plugins"
  | "repo"
  | "gate"
  | "chat"
  | "receipts"
  | "anchors"
  | "notifications"
  | "selfhosted"
  | "agentSettings";

type PanelId =
  | "graf"
  | "obserw"
  | "tokeny"
  | "routing"
  | "jev"
  | "cognitive"
  | "control"
  | "repo";

const PANELS: { id: PanelId; n: number; label: string; icon: ReactNode }[] = [
  { id: "graf", n: 1, label: "Graf dowodów", icon: <Network size={18} /> },
  { id: "obserw", n: 2, label: "Obserwowalność", icon: <Activity size={18} /> },
  { id: "tokeny", n: 3, label: "Tokenizacja", icon: <Coins size={18} /> },
  { id: "routing", n: 4, label: "Routing", icon: <Route size={18} /> },
  { id: "jev", n: 5, label: "Jev supervisor", icon: <ShieldCheck size={18} /> },
  { id: "cognitive", n: 6, label: "Cognitive layer", icon: <Brain size={18} /> },
  { id: "control", n: 7, label: "Control plane", icon: <SlidersHorizontal size={18} /> },
  { id: "repo", n: 8, label: "Warstwy repo", icon: <Layers size={18} /> },
];

function chipColor(status: string): string {
  if (status.startsWith("WORKING") || status === "PASS" || status === "VERIFIED" || status === "RELEASE")
    return "var(--working)";
  if (
    status.startsWith("SOON") ||
    status.startsWith("GATED") ||
    status.startsWith("UNKNOWN") ||
    status.startsWith("INCOMPLETE") ||
    status.startsWith("REPAIR") ||
    status.startsWith("NIEZWER") ||
    status.startsWith("NIEPOD") ||
    status.startsWith("PRE_DEPLOY") ||
    status.startsWith("PROCESS")
  )
    return "var(--soon)";
  return "var(--broken)";
}

function Chip({ status }: { status: string }) {
  const color = chipColor(status);
  return (
    <span
      className="mono shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
      style={{ color, border: `1px solid ${color}` }}
    >
      {status}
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

function Section({ children }: { children: ReactNode }) {
  return <h3 className="px-2 pt-6 pb-2 text-[15px] font-extrabold text-[var(--dim)]">{children}</h3>;
}

function PanelHead({
  title,
  status,
  proof,
  boundary,
}: {
  title: string;
  status: string;
  proof: string;
  boundary: string;
}) {
  return (
    <div className="pt-2">
      <div className="flex flex-col items-start gap-2 px-1 sm:flex-row sm:items-center sm:gap-3">
        <h2 className="min-w-0 flex-1 text-2xl font-extrabold break-words">{title}</h2>
        <Chip status={status} />
      </div>
      <div className="grid gap-3 pt-4 md:grid-cols-2">
        <div
          className="rounded-[24px] px-5 py-4"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <p className="text-xs font-black tracking-wide text-[var(--dim)] uppercase">Dowód (audyt)</p>
          <p className="pt-1.5 text-[15px] leading-snug font-semibold">{proof}</p>
        </div>
        <div
          className="rounded-[24px] px-5 py-4"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <p className="text-xs font-black tracking-wide text-[var(--dim)] uppercase">Granica</p>
          <p className="pt-1.5 text-[15px] leading-snug font-semibold">{boundary}</p>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div
      className="min-w-0 rounded-[24px] px-4 py-4"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
    >
      <p className="text-xs leading-tight font-black tracking-wide break-words text-[var(--dim)] uppercase">{label}</p>
      <p className="mono pt-1 text-xl font-bold break-all">{value}</p>
      {sub && <p className="pt-1 text-[13px] leading-snug font-semibold text-[var(--dim)]">{sub}</p>}
    </div>
  );
}

function Bar({ pct, label }: { pct: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div
      role="img"
      aria-label={label}
      className="h-2.5 w-full overflow-hidden rounded-full"
      style={{ background: "var(--border)" }}
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${clamped}%`,
          background: pct > 100 ? "var(--broken)" : "var(--accent)",
        }}
      />
    </div>
  );
}

function shortHash(h: string): string {
  return h.length > 20 ? `${h.slice(0, 10)}…${h.slice(-6)}` : h;
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtNum(n: number): string {
  return n.toLocaleString("pl-PL");
}

function agentChip(status: "unverified" | "working" | "fail"): string {
  return status === "working" ? "WORKING" : status === "fail" ? "FAIL" : "NIEZWERYFIKOWANY";
}

function NavButton({
  label,
  sub,
  onClick,
}: {
  label: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex w-full items-center gap-3 px-5 py-4 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-extrabold">{label}</span>
        <span className="block text-sm font-semibold text-[var(--dim)]">{sub}</span>
      </span>
      <ChevronRight size={20} className="shrink-0 text-[var(--dim)]" />
    </button>
  );
}

// --- Dane audytu (migawka main @08616e3d, 19.12.2026) ---

const INTELLIGENCE: { id: string; status: string; what: string }[] = [
  { id: "models", status: "WORKING", what: "skonfigurowane modele z env, walidacja fail-closed" },
  { id: "llm-gateway", status: "WORKING", what: "Anthropic/OpenAI/OpenRouter, retry wg SDK, próby jako evidence" },
  { id: "model-mesh", status: "WORKING", what: "uporządkowany fallback po wyczerpaniu retry, hop = evidence" },
  { id: "datasets", status: "WORKING", what: "wersjonowane przykłady misji, sha256, tagi, verify" },
  { id: "evaluators", status: "WORKING", what: "deterministyczne scoringi + etykiety człowieka; model judge odrzucany" },
  { id: "experiments", status: "WORKING", what: "dataset × wersja teamu, porównanie receiptów" },
  { id: "knowledge", status: "WORKING", what: "BM25, każdy hit cytuje chunk_sha256 i document_sha256" },
  { id: "memory", status: "SOON", what: `moduł Intelligence niezarejestrowany; NeurOSA to osobny adapter GATED, choć kontrakt HISTORY + Memory dashboard z PR #${N8.pr} N8 (${N8.commitShort}) jest już na mainie` },
  { id: "context-hub", status: "SOON", what: "niezarejestrowany; zależy od memory i knowledge" },
];

type Pkg = { name: string; loc: number; tests: number; status: string; proof: string };
const PACKAGES: Pkg[] = [
  { name: "access-control", loc: 128, tests: 1, status: "WORKING", proof: "enterLayer: School public, Dev po tożsamości, sektory GATED" },
  { name: "adapters", loc: 2202, tests: 15, status: "WORKING", proof: "model-routing estimateInput/chooseModels, mesh, retry, NeurOSA adapter; integracje zewn. GATED/UNKNOWN" },
  { name: "agent-registry", loc: 0, tests: 0, status: "MISSING", proof: "tylko README, brak src/eksportów" },
  { name: "benchmarks", loc: 39, tests: 1, status: "WORKING", proof: "scoring/wybór zapisanych wyników w pamięci, nie benchmark live" },
  { name: "brain", loc: 226, tests: 9, status: "WORKING", proof: "NativeBrainPlanner, BrainControlPlane, verifyRuntimePlan" },
  { name: "builder-core", loc: 1174, tests: 1, status: "SOON", proof: "bramki walidacji są; pełny przepływ z zewnętrznym repo niepotwierdzony" },
  { name: "capabilities", loc: 109, tests: 2, status: "WORKING", proof: "katalog grantów + McpHttpIntegration; zewn. MCP zależy od konfiguracji" },
  { name: "cli", loc: 0, tests: 0, status: "MISSING", proof: "pakiet pusty; CLI żyje w root bin/osa.cjs" },
  { name: "contracts", loc: 793, tests: 42, status: "WORKING", proof: "ToolCallRecord, ProofReceipt, Mission, ActionReceiptV1" },
  { name: "control", loc: 404, tests: 1, status: "WORKING", proof: "Deployment/Policy/OrganizationStore, PERMISSIONS 91 tras, JobQueue — stan w procesie" },
  { name: "datasets", loc: 271, tests: 3, status: "WORKING", proof: "DatasetStore, wersje/tagi, verifyDatasetVersion; pamięć procesu" },
  { name: "demo-team", loc: 300, tests: 5, status: "WORKING", proof: "Delivery Lab fixture, dziesięć ról; Docker/provider poza wynikiem" },
  { name: "deployment", loc: 228, tests: 3, status: "SOON", proof: "koordynacja i bramki; Azure/registry live UNKNOWN" },
  { name: "durable-execution", loc: 303, tests: 8, status: "WORKING", proof: "FileDurableJobStore: idempotencja, lease generation, UNKNOWN bez replay; hosting GATED" },
  { name: "evaluators", loc: 323, tests: 1, status: "WORKING", proof: "EvaluatorStore, obserwacje wiązane z proof_id; stan w pamięci" },
  { name: "events", loc: 46, tests: 2, status: "WORKING", proof: "MemoryEventStore + JsonlEventStore; nie centralna telemetria" },
  { name: "evidence", loc: 63, tests: 0, status: "WORKING", proof: "EvidenceCollector wiąże dowód z run/scope/sekwencją; dowód pośredni przez runtime" },
  { name: "experiments", loc: 173, tests: 1, status: "WORKING", proof: "ExperimentStore.run/compare w procesie, bez trwałego magazynu" },
  { name: "fleet", loc: 109, tests: 3, status: "WORKING", proof: "FleetQueue claim/complete/recover, lease i fencing lokalnie; zdalna flota nieudowodniona" },
  { name: "identity", loc: 301, tests: 7, status: "WORKING", proof: "lokalna tożsamość DEV, parseAiId, sign/verifyTrustPayload" },
  { name: "intelligence", loc: 660, tests: 3, status: "WORKING", proof: "katalog 9 modułów, 7 zarejestrowanych, memory/context-hub SOON" },
  { name: "knowledge", loc: 150, tests: 1, status: "WORKING", proof: "KnowledgeStore BM25 + cytaty sha256; magazyn lokalny" },
  { name: "platform", loc: 51, tests: 1, status: "WORKING", proof: "PlatformControlPlane: PRE_DEPLOY, PROCESS_MEMORY, deployment wyłączony" },
  { name: "policy-engine", loc: 0, tests: 0, status: "SOON", proof: "brak kodu; reguły żyją w control PolicyStore i MissionKernel" },
  { name: "proof-core", loc: 1354, tests: 34, status: "WORKING", proof: "DeterministicProofVerifier, Merkle, Attribution Gate, claim verification" },
  { name: "runtime", loc: 846, tests: 38, status: "WORKING", proof: "ExecutorRegistry/OsaRuntime, MissionKernel, ActionReceipt" },
  { name: "sdk", loc: 0, tests: 0, status: "SOON", proof: "brak kodu/manifestu; @osa/sdk nieopublikowany" },
  { name: "session", loc: 48, tests: 3, status: "WORKING", proof: "SessionStore TTL 8 h, magazyn Map procesu" },
  { name: "supervisor-adapter", loc: 340, tests: 2, status: "WORKING", proof: "reviewChatCandidate, sealSupervisorRelease; zdalny Hermes nieudowodniony" },
  { name: "team-graph", loc: 86, tests: 1, status: "WORKING", proof: "validateTeamGraph, liniowy handoff; cykle/rozgałęzienia odrzucane" },
  { name: "web3", loc: 1004, tests: 10, status: "WORKING", proof: "READ-first, proof-registry, genesis anchor; Devnet LIVE UNKNOWN" },
  { name: "workspace-runtime", loc: 739, tests: 6, status: "WORKING", proof: "Docker/Remote WorkspaceProvider w testach; worker LIVE UNKNOWN" },
  { name: "world-protocol", loc: 0, tests: 0, status: "SOON", proof: "brak implementacji; projekcja Web3 to nie ten protokół" },
];

const OPEN_PRS_AUDIT: { n: number; title: string; ci: string }[] = [
  { n: 81, title: "@solana/kit 8.5 → 8.6", ci: "8 PASS" },
  { n: 80, title: "@types/node 24 → 26", ci: "8 FAIL" },
  { n: 79, title: "TypeScript 5.9 → 7", ci: "8 FAIL" },
  { n: 75, title: "Link afiliacyjny w docs (draft)", ci: "8 PASS" },
  { n: 62, title: "Jarvis 3D i wywiad z leadem", ci: "8 PASS" },
  { n: 58, title: "NVIDIA live w durable workerze — decyzja kosztowa", ci: "UNKNOWN" },
  { n: 56, title: "Chat-first UI", ci: "8 PASS" },
  { n: 39, title: "Minimalny production worker read-only (draft)", ci: "6 PASS" },
  { n: 28, title: "Google/GitHub login, role owner i tenants (draft)", ci: "4 PASS" },
  { n: 23, title: "Broker OAuth Preview i sesje (draft)", ci: "3 PASS" },
  { n: 22, title: "Telemetria i opt-in Fleet executor (draft)", ci: "3 PASS" },
  { n: 18, title: "NVIDIA/durable RC (draft, baza release)", ci: "UNKNOWN" },
];

const DOCS_VS_CODE: { claim: string; code: string; verdict: string }[] = [
  { claim: "91 tras API", code: "PERMISSIONS ma 91 par metoda/ścieżka (60 session, 31 public), sync --check PASS", verdict: "PASS synchronizacji; nie komplet routingu ani 91 testów HTTP" },
  { claim: "Eksport osa.docs_export.v1", code: "verifiedSha czyta meta, build nie ustawia sha; 24 sekcje HTML", verdict: "SHA/freshness wdrożonego eksportu UNKNOWN" },
  { claim: "Manifest = cały runtime", code: "poza manifestem OAuth, Trust, builder, capabilities/MCP, GET /missions i inne", verdict: "nie generować SDK/RBAC z 91 wierszy" },
  { claim: "session = DEV bearer", code: "authenticatedSession obejmuje też cookies OAuth, Preview i open mode", verdict: "opis za wąski" },
  { claim: "public = zawsze dostępne", code: "globalne bramki tożsamości/pamięci mogą odmówić; zapisy datasets/evaluators bez sesji", verdict: "etykiety to nie pełny RBAC" },
  { claim: "Modele: Anthropic/OpenAI", code: "SUPPORTED_PROVIDERS zawiera też OpenRouter", verdict: "lista nieaktualna; nie dowodzi ceny/dostępności" },
  { claim: "Intelligence LIVE", code: "self-check wbudowanych implementacji, część na kontrolowanych danych", verdict: "stan bramki modułu, nie sprawdzenie providera" },
  { claim: "Console gotowa aplikacja", code: "apps/web/console to statyczna ilustracja; widoki żyją w dashboard-src", verdict: "nie portować makiety jako danych live" },
  { claim: "NeurOSA AVAILABLE", code: "MemoryService przy AVAILABLE raportuje persistence_verified:false", verdict: "dostępność ≠ trwałość; produkcja GATED" },
];

// --- Panel 1: Graf dowodów ---

function GrafPanel({
  data,
  onOpenReceipt,
  onNavigate,
}: {
  data: State;
  onOpenReceipt: (id: number) => void;
  onNavigate: (t: ProTarget) => void;
}) {
  const asc = useMemo(() => [...data.receipts].reverse(), [data.receipts]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = asc.find((r) => r.id === selectedId) ?? asc[asc.length - 1];
  const verdict =
    data.chain.count === 0
      ? "INCOMPLETE"
      : !data.chain.integrity
        ? "FAILED"
        : data.anchoredAnchors === data.chain.count
          ? "VERIFIED"
          : "VERIFIED · anchor INCOMPLETE";
  const lastVerify = data.verifications[0];
  return (
    <>
      <PanelHead
        title="Graf dowodów"
        status={data.chain.integrity ? "WORKING" : "FAILED"}
        proof="packages/proof-core (1354 linie, 34 pliki testów): DeterministicProofVerifier, createMerkleProofV1/verifyMerkleProofV1, attributeExternalClaims, ToolCallRecord. Świeży przebieg audytu: proof-integrity, source-attribution-22c, receipt-signing-validators PASS."
        boundary="Integralność ≠ prawdziwość treści. VERIFIED kwitu nie rozstrzyga tez odpowiedzi; lokalna integralność/atrybucja ≠ zapis on-chain. W repo podpis ProofReceipt V2 jest UNAVAILABLE, osobny ActionReceipt jest podpisany — w tej przestrzeni receipti podpisuje Ed25519 server-side."
      />
      <div className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
        <Stat label="Werdykt łańcucha" value={verdict} sub={`${data.chain.count} receiptów · integralność ${data.chain.integrity ? "PASS" : `FAIL przy #${data.chain.brokenAt ?? "?"}`}`} />
        <Stat label="Merkle root" value={shortHash(data.chain.merkleRoot)} sub="przeliczany z hashy receiptów przy odczycie" />
        <Stat label="Head" value={shortHash(data.chain.headHash)} sub={selected ? `ostatni węzeł #${asc[asc.length - 1]?.id ?? "—"}` : "łańcuch pusty"} />
        <Stat
          label="Anchory Devnet"
          value={`${data.anchoredAnchors} on-chain`}
          sub={`${data.queuedAnchors} w kolejce · ${data.chain.count - data.anchoredAnchors - data.queuedAnchors} bez anchora`}
        />
      </div>

      <Section>Węzły grafu · prev_hash → receipt → Merkle → anchor</Section>
      {asc.length === 0 ? (
        <Card>
          <div className="px-6 py-10 text-center">
            <p className="text-lg font-extrabold">Graf jest pusty — INCOMPLETE.</p>
            <p className="pt-2 font-semibold text-[var(--dim)]">
              Zero wymyślonych węzłów. Pierwszy receipt pieczętujesz gate'em człowieka, graf zbuduje się z niego.
            </p>
            <button
              type="button"
              onClick={() => onNavigate("receipts")}
              className="mt-6 rounded-full px-6 py-3 font-extrabold text-[var(--on-accent)]"
              style={{ background: "var(--accent)" }}
            >
              Idź do receiptów
            </button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <Card>
            <div className="px-4 py-3">
              {asc.map((r, i) => {
                const isSel = selected?.id === r.id;
                const broken = data.chain.brokenAt === r.id;
                return (
                  <div key={r.id} className="relative flex gap-3">
                    <div className="flex w-6 shrink-0 flex-col items-center" aria-hidden>
                      <span
                        className="mt-4 h-3.5 w-3.5 shrink-0 rounded-full"
                        style={{
                          background: broken
                            ? "var(--broken)"
                            : r.anchorStatus === "anchored"
                              ? "var(--working)"
                              : "var(--accent)",
                          boxShadow: isSel ? "0 0 0 4px var(--border)" : undefined,
                        }}
                      />
                      {i < asc.length - 1 && (
                        <span className="w-0.5 flex-1" style={{ background: "var(--border)" }} />
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Węzeł receipt #${r.id} ${r.title}`}
                      aria-pressed={isSel}
                      onClick={() => setSelectedId(r.id)}
                      className="mb-2 min-w-0 flex-1 rounded-[20px] px-4 py-3 text-left"
                      style={{
                        background: isSel ? "var(--surface-2)" : "transparent",
                        border: `1px solid ${isSel ? "var(--accent)" : "var(--border)"}`,
                      }}
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1 text-[15px] font-extrabold break-words">
                          #{r.id} {r.title}
                        </span>
                        <Chip
                          status={
                            broken
                              ? "FAILED"
                              : r.anchorStatus === "anchored"
                                ? "VERIFIED"
                                : r.anchorStatus === "queued"
                                  ? "INCOMPLETE"
                                  : "WORKING"
                          }
                        />
                      </span>
                      <span className="mono block truncate pt-1 text-xs text-[var(--dim)]">
                        prev {shortHash(r.prevHash)} → {shortHash(r.receiptHash)}
                      </span>
                      <span className="block pt-0.5 text-[13px] font-semibold text-[var(--dim)]">
                        {fmtTime(r.createdAt)} · agent-autor {r.agentName ?? "—"} · anchor{" "}
                        {r.anchorStatus === "anchored"
                          ? "on-chain"
                          : r.anchorStatus === "queued"
                            ? "w kolejce"
                            : "brak"}
                      </span>
                    </button>
                  </div>
                );
              })}
              <div className="flex items-center gap-3 px-1 pt-2 pb-1">
                <Anchor size={18} className="shrink-0 text-[var(--dim)]" />
                <p className="mono min-w-0 text-xs break-all text-[var(--dim)]">
                  Merkle root {data.chain.merkleRoot}
                </p>
              </div>
            </div>
          </Card>
          {selected && (
            <Card>
              <div className="px-5 py-4">
                <p className="text-lg font-extrabold break-words">
                  #{selected.id} {selected.title}
                </p>
                <p className="pt-1 font-semibold text-[var(--dim)]">{selected.intent}</p>
                <dl className="pt-4 text-sm">
                  {[
                    ["payload_hash", selected.payloadHash],
                    ["prev_hash", selected.prevHash],
                    ["receipt_hash", selected.receiptHash],
                    ["merkle_root (przy pieczęci)", selected.merkleRoot],
                    ["anchor tx", selected.anchorTx ?? "brak — INCOMPLETE on-chain"],
                  ].map(([k, v]) => (
                    <div key={k} className="pb-3">
                      <dt className="text-xs font-black tracking-wide text-[var(--dim)] uppercase">{k}</dt>
                      <dd className="mono pt-0.5 break-all">{v}</dd>
                    </div>
                  ))}
                </dl>
                <button
                  type="button"
                  aria-label={`Otwórz receipt #${selected.id}`}
                  onClick={() => onOpenReceipt(selected.id)}
                  className="mt-2 w-full rounded-full py-3.5 font-extrabold text-[var(--on-accent)]"
                  style={{ background: "var(--accent)" }}
                >
                  Otwórz receipt i zweryfikuj
                </button>
              </div>
            </Card>
          )}
        </div>
      )}

      <Section>Evidence · Attribution Gate · ToolCallRecord</Section>
      <div className="grid gap-3 md:grid-cols-2">
        {[
          {
            t: "Evidence records",
            s: "WORKING",
            d: "packages/evidence: EvidenceCollector wiąże dowód z execution_id, scope i sekwencją po stronie core; executor hash to claim, core liczy evidence_sha256.",
          },
          {
            t: "Attribution Gate v1",
            s: "WORKING",
            d: "attributeExternalClaims: rozpoznane claimy wiązane z odpowiedziami; w enforcement unsupported/contradicted może dać FAILED, w czacie REPORT_ONLY. Brak rozpoznanego claimu nie dowodzi wszystkich faktów.",
          },
          {
            t: "ToolCallRecord",
            s: "WORKING",
            d: "context.callTool() tworzy runtime record, którego agent nie podmieni własnym evidence; tool_call_refs/tool_call_root w kwicie. Egress NOT_ENFORCED.",
          },
          {
            t: "Ostatnia weryfikacja w przestrzeni",
            s: lastVerify ? lastVerify.result.toUpperCase() : "INCOMPLETE",
            d: lastVerify
              ? `${lastVerify.receiptId ? `Receipt #${lastVerify.receiptId}` : "Eksport zewnętrzny"} · ${fmtTime(lastVerify.createdAt)} · ${lastVerify.checks.filter((c) => c.ok).length}/${lastVerify.checks.length} sprawdzeń OK. Historia: ${data.verifications.length} wpisów.`
              : "Brak weryfikacji w historii. Zweryfikuj receipt — wynik zapisze się tutaj jako dowód, nie deklaracja.",
          },
        ].map((c) => (
          <div
            key={c.t}
            className="rounded-[24px] px-5 py-4"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
          >
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 font-extrabold">{c.t}</p>
              <Chip status={c.s} />
            </div>
            <p className="pt-2 text-[15px] leading-snug font-semibold text-[var(--dim)]">{c.d}</p>
          </div>
        ))}
      </div>
      <p className="px-2 pt-4 text-sm leading-snug font-bold text-[var(--dim)]">
        Werdykty repo: VERIFIED = wymagania spełnione przez evidence po binding/digest; FAILED = sprzeczność,
        integralność albo runtime failure; INCOMPLETE = wymaganego evidence nigdy nie wyprodukowano.
      </p>
    </>
  );
}

// --- Panel 2: Obserwowalność ---

type TimelineEvent = {
  key: string;
  kind: "sealed" | "anchored" | "verification" | "plugin" | "agent" | "notify";
  at: string;
  title: string;
  detail: string;
  ok: boolean | null;
  receiptId?: number;
};

const TIMELINE_FILTERS: { id: TimelineEvent["kind"] | "all"; label: string }[] = [
  { id: "all", label: "Wszystkie" },
  { id: "sealed", label: "Sealed" },
  { id: "anchored", label: "Anchored" },
  { id: "verification", label: "Verification" },
  { id: "plugin", label: "Plugin" },
  { id: "agent", label: "Agent" },
];

function ObserwPanel({
  data,
  usage,
  onOpenReceipt,
  onNavigate,
}: {
  data: State;
  usage: Usage | undefined;
  onOpenReceipt: (id: number) => void;
  onNavigate: (t: ProTarget) => void;
}) {
  const [filter, setFilter] = useState<TimelineEvent["kind"] | "all">("all");
  const events = useMemo<TimelineEvent[]>(() => {
    const out: TimelineEvent[] = [];
    for (const r of data.receipts) {
      out.push({
        key: `sealed-${r.id}`,
        kind: "sealed",
        at: r.createdAt,
        title: `Receipt #${r.id} zapieczętowany`,
        detail: `„${r.title}” · ${shortHash(r.receiptHash)} · agent-autor ${r.agentName ?? "—"}`,
        ok: true,
        receiptId: r.id,
      });
      if (r.anchorStatus === "anchored" && r.anchoredAt) {
        out.push({
          key: `anchored-${r.id}`,
          kind: "anchored",
          at: r.anchoredAt,
          title: `Receipt #${r.id} zakotwiczony on-chain`,
          detail: `tx ${r.anchorTx ? shortHash(r.anchorTx) : "?"} · Solana Devnet memo`,
          ok: true,
          receiptId: r.id,
        });
      }
    }
    for (const v of data.verifications) {
      out.push({
        key: `verify-${v.id}`,
        kind: "verification",
        at: v.createdAt,
        title: `Weryfikacja ${v.result.toUpperCase()}${v.receiptId ? ` · receipt #${v.receiptId}` : " · eksport"}`,
        detail: `${v.checks.filter((c) => c.ok).length}/${v.checks.length} sprawdzeń · ${shortHash(v.receiptHash)}`,
        ok: v.result === "pass",
        receiptId: v.receiptId ?? undefined,
      });
    }
    for (const d of data.plugins.deliveries) {
      out.push({
        key: `plugin-${d.id}`,
        kind: "plugin",
        at: d.createdAt,
        title: `Plugin ${d.pluginName} · ${d.event}`,
        detail: `${d.ok ? "dostarczono" : "FAIL"}${d.httpStatus ? ` · HTTP ${d.httpStatus}` : ""} · ${d.durationMs} ms${d.detail ? ` · ${d.detail}` : ""}`,
        ok: d.ok,
      });
    }
    for (const n of data.notifications.items) {
      const kind: TimelineEvent["kind"] =
        n.event === "agent.reply"
          ? "agent"
          : n.event === "receipt.sealed"
            ? "sealed"
            : n.event === "receipt.anchored"
              ? "anchored"
              : n.event === "verification.done"
                ? "verification"
                : "notify";
      // sealed/anchored/verification mają własne wpisy z łańcucha — nie dubluj.
      if (kind !== "agent" && kind !== "notify") continue;
      out.push({
        key: `notify-${n.id}`,
        kind,
        at: n.createdAt,
        title: n.title,
        detail: n.body || n.event,
        ok: kind === "agent" ? true : null,
        receiptId: n.receiptId ?? undefined,
      });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }, [data]);
  const shown = events.filter((e) => filter === "all" || e.kind === filter).slice(0, 40);
  const last = data.receipts[0];
  const trace: { step: string; status: string; detail: string }[] = last
    ? [
        { step: "Intent", status: "WORKING", detail: last.intent },
        { step: "Gate człowieka", status: "WORKING", detail: "pieczęć tylko po zatwierdzeniu mutacji" },
        { step: "Seal receipt", status: "WORKING", detail: `#${last.id} · ${fmtTime(last.createdAt)} · ${shortHash(last.receiptHash)}` },
        { step: "Merkle root", status: "WORKING", detail: shortHash(data.chain.merkleRoot) },
        {
          step: "Anchor Devnet",
          status: last.anchorStatus === "anchored" ? "VERIFIED" : "INCOMPLETE",
          detail:
            last.anchorStatus === "anchored"
              ? `tx ${last.anchorTx ? shortHash(last.anchorTx) : "?"}`
              : last.anchorStatus === "queued"
                ? "w kolejce — bez salda nie udajemy anchora"
                : "niezakotwiczony",
        },
        {
          step: "Verify",
          status: data.verifications[0] ? data.verifications[0].result.toUpperCase() : "INCOMPLETE",
          detail: data.verifications[0]
            ? `${fmtTime(data.verifications[0].createdAt)} · ${data.verifications[0].checks.filter((c) => c.ok).length}/${data.verifications[0].checks.length} sprawdzeń`
            : "brak wpisu w historii weryfikacji",
        },
      ]
    : [];
  return (
    <>
      <PanelHead
        title="Obserwowalność"
        status="WORKING"
        proof="packages/events (Memory/JsonlEventStore), timeline misji, trace-probe dla kontraktu OSA-TRACE-001, Intelligence: katalog 9 modułów, 7 zarejestrowanych. Testy audytu: intelligence, datasets, evaluators, experiments, knowledge PASS."
        boundary="Timeline poniżej to prawdziwe zdarzenia tej przestrzeni. Trace w repo jest ograniczonym probe (jeden kontrakt, lokalne cele), nie dowolnymi narzędziami. Etykieta LIVE Intelligence to self-check modułów, nie sprawdzenie providera."
      />
      <div className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
        <Stat label="Zdarzenia" value={fmtNum(events.length)} sub="sealed · anchored · verification · plugin · agent" />
        <Stat label="Weryfikacje" value={fmtNum(data.verifications.length)} sub={data.verifications[0] ? `ostatnia ${data.verifications[0].result.toUpperCase()} ${fmtTime(data.verifications[0].createdAt)}` : "brak — INCOMPLETE"} />
        <Stat label="Dostawy pluginów" value={`${data.plugins.okDeliveries}/${data.plugins.totalDeliveries}`} sub={`włączonych ${data.plugins.enabledCount}/${data.plugins.items.length}`} />
        <Stat
          label="Odpowiedzi agenta"
          value={usage ? fmtNum(usage.assistantMessages) : "…"}
          sub={usage?.avgDurationMs != null ? `śr. ${(usage.avgDurationMs / 1000).toFixed(1)} s · max ${((usage.maxDurationMs ?? 0) / 1000).toFixed(1)} s` : "brak pomiarów czasu"}
        />
      </div>

      <Section>Trace ostatniego przebiegu</Section>
      {trace.length === 0 ? (
        <Card>
          <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
            Brak przebiegu — łańcuch pusty. Trace pojawi się po pierwszej pieczęci.
          </p>
        </Card>
      ) : (
        <Card>
          {trace.map((t, i) => (
            <div
              key={t.step}
              className="flex items-center gap-3 px-5 py-3.5"
              style={i === trace.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
            >
              <span className="mono w-6 shrink-0 font-bold text-[var(--dim)]">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-extrabold">{t.step}</span>
                <span className="block truncate text-sm font-semibold text-[var(--dim)]">{t.detail}</span>
              </span>
              <Chip status={t.status} />
            </div>
          ))}
        </Card>
      )}

      <Section>Timeline zdarzeń przestrzeni</Section>
      <div className="flex flex-wrap gap-2 pb-3">
        {TIMELINE_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-label={`Filtr timeline: ${f.label}`}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className="rounded-full px-4 py-2 text-sm font-extrabold"
            style={{
              background: filter === f.id ? "var(--accent)" : "var(--surface)",
              color: filter === f.id ? "var(--on-accent)" : "var(--text)",
              border: "1px solid var(--border)",
            }}
          >
            {f.label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <Card>
          <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">
            Brak zdarzeń w tym filtrze. To uczciwy pusty stan, nie brakujący log.
          </p>
        </Card>
      ) : (
        <Card>
          {shown.map((e, i) => {
            const inner = (
              <>
                <span
                  className="flex w-8 shrink-0 justify-center"
                  style={{
                    color: e.ok === null ? "var(--dim)" : e.ok ? "var(--working)" : "var(--broken)",
                  }}
                >
                  {e.ok === false ? <X size={20} /> : <Check size={20} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] leading-snug font-extrabold break-words">{e.title}</span>
                  <span className="block text-sm font-semibold break-words text-[var(--dim)]">{e.detail}</span>
                </span>
                <span className="mono shrink-0 text-xs font-bold text-[var(--dim)]">
                  {e.kind} · {fmtTime(e.at)}
                </span>
              </>
            );
            const cls = "flex w-full items-center gap-2 px-4 py-3 text-left";
            const style = i === shown.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" };
            return e.receiptId ? (
              <button
                key={e.key}
                type="button"
                aria-label={`Zdarzenie: ${e.title}`}
                onClick={() => onOpenReceipt(e.receiptId as number)}
                className={cls}
                style={style}
              >
                {inner}
              </button>
            ) : (
              <div key={e.key} className={cls} style={style}>
                {inner}
              </div>
            );
          })}
        </Card>
      )}

      <Section>Intelligence · 9 modułów (7 zarejestrowanych, 2 SOON)</Section>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {INTELLIGENCE.map((m) => (
          <div
            key={m.id}
            className="rounded-[24px] px-5 py-4"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
          >
            <div className="flex items-center gap-2">
              <p className="mono min-w-0 flex-1 font-bold">{m.id}</p>
              <Chip status={m.status} />
            </div>
            <p className="pt-2 text-sm leading-snug font-semibold text-[var(--dim)]">{m.what}</p>
          </div>
        ))}
      </div>
      <Section>Evaluators · Datasets · Experiments · Knowledge</Section>
      <Card>
        {[
          ["Evaluators", "WORKING", "deterministyczne + human_label; model judge odrzucany jako claim, nie proof; fail-closed przy niezweryfikowanym kwicie"],
          ["Datasets", "WORKING", "wersje immutable, examples_root/version_sha256, tag prod, GET verify; stan w pamięci procesu"],
          ["Experiments", "WORKING", "każdy przykład jako misja, outcome_sha256, compare odrzuca różne wersje datasetu"],
          ["Knowledge", "WORKING", "BM25 deterministyczny, hity cytują digesty; hity nie są jeszcze doczepiane do run evidence — granica wprost"],
        ].map(([t, s, d], i, arr) => (
          <div
            key={t}
            className="flex items-center gap-3 px-5 py-4"
            style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
          >
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold">{t}</span>
              <span className="block text-sm font-semibold text-[var(--dim)]">{d}</span>
            </span>
            <Chip status={s ?? "UNKNOWN"} />
          </div>
        ))}
      </Card>
      <div className="pt-4">
        <Card>
          <NavButton label="Powiadomienia i inbox" sub={`${data.notifications.unread} nieprzeczytanych · kanał ${data.notifications.channelKind}`} onClick={() => onNavigate("notifications")} />
        </Card>
      </div>
    </>
  );
}

// --- Panel 3: Tokenizacja ---

const TOKEN_LIMITS: { id: string; label: string; chars: number; note: string }[] = [
  { id: "chat", label: "Wiadomość czatu przestrzeni", chars: 8000, note: "limit sendMessage w tej apce" },
  { id: "nvidia", label: "Prompt NVIDIA (repo)", chars: 8000, note: "fleetLimit: 8000 znaków, historia 8×1800, output 3072/8192" },
  { id: "durable-msg", label: "Wiadomość durable (repo)", chars: 4000, note: "worker: wiadomość 4000, historia 8×1800" },
  { id: "durable-in", label: "Wejście durable (repo)", chars: 24576, note: "24 KB wejścia, zero-cost, lokalny Ollama" },
];

function TokenyPanel({ data, usage }: { data: State; usage: Usage | undefined }) {
  const [text, setText] = useState("");
  const [limitId, setLimitId] = useState("chat");
  const limit = TOKEN_LIMITS.find((l) => l.id === limitId) ?? TOKEN_LIMITS[0];
  const chars = text.length;
  const est = chars === 0 ? 0 : Math.ceil(chars / 4);
  const pct = limit ? (chars / limit.chars) * 100 : 0;
  const fits = limit ? chars <= limit.chars : false;
  const maxAgentTokens = Math.max(1, ...(usage?.perAgent.map((a) => a.estTokensOut) ?? [1]));
  return (
    <>
      <PanelHead
        title="Tokenizacja"
        status="WORKING · billing MISSING"
        proof="packages/adapters/src/model-routing.ts: estimateInput liczy ~4 znaki/token i dokłada narzut, canHandle zostawia miejsce na odpowiedź. prepareNvidiaRequest egzekwuje zero-cost i cap odpowiedzi, enforceBrainPolicy pilnuje budżetu planu. Testy: model-routing, brain, llm-gateway PASS."
        boundary="Pełny billing = MISSING. Katalog cen/okien to deklaracja, nie rachunek providera. Estymacja 4 znaki/token to nie tokenizer modelu; tokenizacja BM25 w knowledge to osobna, leksykalna rzecz."
      />
      <div className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
        <Stat label="Tokeny in (est.)" value={usage ? fmtNum(usage.estTokensIn) : "…"} sub={usage ? `${fmtNum(usage.charsIn)} znaków · ${usage.userMessages} wiadomości` : "liczę z czatu"} />
        <Stat label="Tokeny out (est.)" value={usage ? fmtNum(usage.estTokensOut) : "…"} sub={usage ? `${fmtNum(usage.charsOut)} znaków · ${usage.assistantMessages} odpowiedzi` : "liczę z czatu"} />
        <Stat label="Thought (est.)" value={usage ? fmtNum(usage.estTokensThought) : "…"} sub={usage ? `${fmtNum(usage.thoughtChars)} znaków podsumowań podejścia` : ""} />
        <Stat label="Payloady receiptów" value={usage ? fmtNum(usage.receiptPayloadEstTokens) : "…"} sub={usage ? `${fmtNum(usage.receiptPayloadChars)} znaków canonical JSON · ${data.chain.count} receiptów` : ""} />
      </div>
      <p className="px-2 pt-3 text-sm font-bold text-[var(--dim)]">
        Liczniki z prawdziwych wywołań w tej przestrzeni
        {usage?.lastMessageAt ? ` · ostatnia wiadomość ${fmtTime(usage.lastMessageAt)}` : " · czat jeszcze pusty"}
        {usage?.avgContextMessages != null ? ` · śr. kontekst ${usage.avgContextMessages} wiadomości (cap 24)` : ""}.
        Koszt w walucie: UNKNOWN — brak rachunku providera, nie zgadujemy ceny.
      </p>

      <Section>Estymator · 4 znaki/token</Section>
      <Card>
        <div className="px-5 py-5">
          <label className="block">
            <span className="block pb-2 font-extrabold">Tekst do oszacowania</span>
            <textarea
              aria-label="Tekst do oszacowania tokenów"
              placeholder="Wklej prompt albo odpowiedź — policzę znaki i estymację tokenów…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              className="w-full rounded-3xl px-5 py-4 font-semibold outline-none"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            />
          </label>
          <div className="flex flex-wrap gap-2 pt-4">
            {TOKEN_LIMITS.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-label={`Limit: ${l.label}`}
                aria-pressed={limitId === l.id}
                onClick={() => setLimitId(l.id)}
                className="rounded-full px-4 py-2 text-sm font-extrabold"
                style={{
                  background: limitId === l.id ? "var(--accent)" : "var(--surface-2)",
                  color: limitId === l.id ? "var(--on-accent)" : "var(--text)",
                  border: "1px solid var(--border)",
                }}
              >
                {l.label} · {fmtNum(l.chars)}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 pt-5 text-center">
            <div>
              <p className="mono text-2xl font-bold">{fmtNum(chars)}</p>
              <p className="text-xs font-black tracking-wide text-[var(--dim)] uppercase">znaków</p>
            </div>
            <div>
              <p className="mono text-2xl font-bold">~{fmtNum(est)}</p>
              <p className="text-xs font-black tracking-wide text-[var(--dim)] uppercase">tokenów est.</p>
            </div>
            <div>
              <p className="mono text-2xl font-bold" style={{ color: fits ? "var(--working)" : "var(--broken)" }}>
                {fits ? "MIEŚCI" : "ZA DUŻO"}
              </p>
              <p className="text-xs font-black tracking-wide text-[var(--dim)] uppercase">canHandle</p>
            </div>
          </div>
          <div className="pt-4">
            <Bar pct={pct} label={`Wykorzystanie limitu ${Math.round(pct)} procent`} />
            <p className="pt-2 text-sm font-semibold text-[var(--dim)]">
              {Math.round(pct)}% limitu {limit ? fmtNum(limit.chars) : "?"} znaków · {limit?.note}. Zostaje{" "}
              {limit ? fmtNum(Math.max(0, limit.chars - chars)) : "?"} znaków
              {fits ? "" : ` — przekroczenie o ${limit ? fmtNum(chars - limit.chars) : "?"} znaków, runtime odrzuci albo przytnie kontekst`}.
            </p>
          </div>
        </div>
      </Card>

      <Section>Zużycie per agent / fleet</Section>
      <Card>
        {data.fleet.agents.map((a, i, arr) => {
          const u = usage?.perAgent.find((p) => p.agentName === a.name);
          const tokens = u?.estTokensOut ?? 0;
          return (
            <div
              key={a.id}
              className="px-5 py-4"
              style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 font-extrabold break-words">
                  {a.name}
                  {a.active ? " · aktywny" : ""}
                </p>
                <span className="mono text-sm font-bold">~{fmtNum(tokens)} tok. out</span>
                <Chip status={agentChip(a.status)} />
              </div>
              <div className="pt-2.5">
                <Bar pct={(tokens / maxAgentTokens) * 100} label={`Zużycie agenta ${a.name}: ${tokens} tokenów estymowanych`} />
              </div>
              <p className="pt-2 text-sm font-semibold text-[var(--dim)]">
                {u
                  ? `${u.replies} odpowiedzi · ${fmtNum(u.charsOut)} znaków${u.avgDurationMs != null ? ` · śr. ${(u.avgDurationMs / 1000).toFixed(1)} s` : ""}`
                  : "0 odpowiedzi w czacie — budżet nietknięty, nie zerowy koszt providera"}
                {" · "}
                {a.connection === "builtin"
                  ? "wbudowany model przestrzeni"
                  : a.connection === "openai"
                    ? `endpoint ${a.model || "bez modelu"}`
                    : "webhook własnego agenta"}
              </p>
            </div>
          );
        })}
        {(usage?.perAgent ?? [])
          .filter((p) => !data.fleet.agents.some((a) => a.name === p.agentName))
          .map((p) => (
            <div
              key={p.agentName}
              className="px-5 py-4"
              style={{ borderTop: "1px solid var(--border)" }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 font-extrabold break-words">{p.agentName}</p>
                <span className="mono text-sm font-bold">~{fmtNum(p.estTokensOut)} tok. out</span>
                <Chip status="UNKNOWN" />
              </div>
              <div className="pt-2.5">
                <Bar
                  pct={(p.estTokensOut / maxAgentTokens) * 100}
                  label={`Zużycie ${p.agentName}: ${p.estTokensOut} tokenów estymowanych`}
                />
              </div>
              <p className="pt-2 text-sm font-semibold text-[var(--dim)]">
                {p.replies} odpowiedzi sprzed przypisania do fleet · {fmtNum(p.charsOut)} znaków
                {p.avgDurationMs != null ? ` · śr. ${(p.avgDurationMs / 1000).toFixed(1)} s` : ""}. Nie
                przypisujemy ich wstecz do aktywnego agenta.
              </p>
            </div>
          ))}
      </Card>
      <Section>Limity i budżety z audytu</Section>
      <Card>
        {[
          ["NVIDIA fleet", "GATED", "8000 znaków promptu, historia 8×1800, output 3072/8192, deadline 180 s, 3/min i 30/h procesowo; brak gwarantowanego globalnego budżetu"],
          ["Durable worker", "GATED", "wejście 24 KB, wiadomość 4000, historia 8×1800, zero-cost wymuszony; brak płatnego fallbacku NVIDIA na main"],
          ["Brain plan", "WORKING", "enforceBrainPolicy: budżet planu sprawdzany przed wykonaniem, nie po rachunku"],
          ["Billing providera", "MISSING", "katalog cen ≠ faktura; free-tier acknowledgment to warunek konfiguracji, nie dowód kosztu 0"],
        ].map(([t, s, d], i, arr) => (
          <div
            key={t}
            className="flex items-center gap-3 px-5 py-4"
            style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
          >
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold">{t}</span>
              <span className="block text-sm font-semibold text-[var(--dim)]">{d}</span>
            </span>
            <Chip status={s ?? "UNKNOWN"} />
          </div>
        ))}
      </Card>
    </>
  );
}

// --- Panel 4: Routing ---

function RoutingPanel({
  data,
  usage,
  onNavigate,
}: {
  data: State;
  usage: Usage | undefined;
  onNavigate: (t: ProTarget) => void;
}) {
  const ordered = useMemo(() => {
    const active = data.fleet.agents.filter((a) => a.active);
    const rest = data.fleet.agents.filter((a) => !a.active);
    return [...active, ...rest];
  }, [data.fleet.agents]);
  const working = ordered.filter((a) => a.status === "working");
  return (
    <>
      <PanelHead
        title="Routing · model-mesh"
        status="WORKING lokalnie · upstream UNKNOWN"
        proof="packages/adapters/src/{provider,mesh,model-routing,retry}.ts + packages/fleet: estimateInput/canFallback/wybór modelu, ograniczone ponowienia, dowód prób. Testy audytu: model-mesh, model-routing, llm-gateway, fleet-http-integration PASS."
        boundary="Upstream live UNKNOWN — żaden provider nie ma tu aktualnego potwierdzenia LIVE. Fallback w repo: max 4 targety, duplikaty/malformed odrzucają start, tylko błędy providera przechodzą dalej, błędy programistyczne nigdy nie są połykane."
      />
      <div className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
        <Stat label="Targety fleet" value={fmtNum(ordered.length)} sub={`aktywny: ${data.settings.agentName}`} />
        <Stat label="Potwierdzone WORKING" value={fmtNum(working.length)} sub="tylko po teście połączenia albo prawdziwej odpowiedzi" />
        <Stat label="Odpowiedzi czatu" value={usage ? fmtNum(usage.assistantMessages) : "…"} sub="hopy zakończone odpowiedzią, zapisane w bazie" />
        <Stat label="Upstream live" value="UNKNOWN" sub="bez świeżego pinga nie twierdzimy LIVE" />
      </div>

      <Section>Trasa · primary → fallbacki (kolejność fleet)</Section>
      <Card>
        {ordered.map((a, i, arr) => {
          const u = usage?.perAgent.find((p) => p.agentName === a.name);
          return (
            <div
              key={a.id}
              className="flex gap-3 px-5 py-4"
              style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
            >
              <span
                className="mono flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold"
                style={{
                  background: i === 0 ? "var(--accent)" : "var(--surface-2)",
                  color: i === 0 ? "var(--on-accent)" : "var(--text)",
                  border: "1px solid var(--border)",
                }}
                aria-hidden
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold break-words">
                    {a.name}
                    {i === 0 ? " · primary" : ` · fallback ${i}`}
                  </span>
                  <Chip status={agentChip(a.status)} />
                </span>
                <span className="block pt-1 text-sm font-semibold break-words text-[var(--dim)]">
                  {a.connection === "builtin"
                    ? "wbudowany model przestrzeni (ctx.inference)"
                    : a.connection === "openai"
                      ? `endpoint OpenAI-compatible · model ${a.model || "nieustawiony"} · klucz ${a.apiKeySet ? "zapisany server-side" : "BRAK"}`
                      : `webhook własnego agenta · ${a.webhookUrl || "brak URL"}`}
                </span>
                <span className="block pt-1 text-sm font-semibold break-words text-[var(--dim)]">
                  Evidence hopa:{" "}
                  {a.statusDetail ||
                    "brak testu — hop NIEZWERYFIKOWANY, routing nie udaje, że target odpowiada"}
                  {a.statusCheckedAt ? ` Sprawdzono ${fmtTime(a.statusCheckedAt)}.` : ""}
                  {u ? ` Odpowiedzi: ${u.replies}, ~${fmtNum(u.estTokensOut)} tok. out.` : " Odpowiedzi: 0."}
                </span>
              </span>
            </div>
          );
        })}
      </Card>
      <p className="px-2 pt-3 text-sm leading-snug font-bold text-[var(--dim)]">
        W repo każdy hop ląduje w provider_call evidence (target, ok, attempts, zredagowany błąd); gdy wszystkie
        targety padną, run jest FAILED, a receipt.runtime_failure listuje hopy. W tej przestrzeni dowodem hopa jest
        status agenta z testu/odpowiedzi powyżej — bez testu UNKNOWN, nie PASS.
        {(usage?.perAgent ?? [])
          .filter((p) => !ordered.some((a) => a.name === p.agentName))
          .map(
            (p) =>
              ` ${p.replies} odpowiedzi sprzed fleet (${p.agentName}) nie przypisujemy wstecz do targetu.`,
          )
          .join("")}
      </p>

      <Section>Retry · llm-gateway</Section>
      <Card>
        {[
          ["Ponowienia", "408, 409, 429, 5xx i timeouty; nagłówek x-should-retry nadpisuje regułę statusu"],
          ["Nigdy", "pozostałe 4xx, niepełna/odrzucona odpowiedź, nieprawidłowe body"],
          ["Próby", "OSA_PROVIDER_MAX_RETRIES + 1 (domyślnie 2 retry, zakres 0–10)"],
          ["Opóźnienie", "retry-after do 60 s, inaczej baza 500 ms × 2^n, cap 8 s, do 25% jitter"],
          ["Mesh", "następny target dopiero po wyczerpaniu retry poprzedniego; max 4 fallbacki"],
        ].map(([t, d], i, arr) => (
          <div
            key={t}
            className="flex items-center gap-3 px-5 py-3.5"
            style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
          >
            <span className="w-28 shrink-0 font-extrabold">{t}</span>
            <span className="min-w-0 flex-1 text-sm font-semibold text-[var(--dim)]">{d}</span>
          </div>
        ))}
      </Card>
      <div className="grid gap-3 pt-4 md:grid-cols-2">
        <Card>
          <NavButton label="Fleet · zarządzaj targetami" sub="dodaj agenta, przełącz aktywnego, test per agent" onClick={() => onNavigate("fleet")} />
        </Card>
        <Card>
          <NavButton label="Agent · połączenie primary" sub={`${data.settings.agentName} · ${agentChip(data.settings.agentStatus)}`} onClick={() => onNavigate("agentSettings")} />
        </Card>
      </div>
    </>
  );
}

// --- Panel 5: Jev supervisor ---

type SupervisorCheck = { name: string; ok: boolean; detail: string; blocking?: boolean };

function reviewCandidate(text: string): { verdict: string; checks: SupervisorCheck[] } {
  const t = text.trim();
  const lower = t.toLowerCase();
  const secret =
    /(sk-[a-z0-9]{8,}|api[_-]?key\s*[:=]|private[_-]?key|seed phrase|hasło\s*[:=]|password\s*[:=]|bearer\s+[a-z0-9._-]{12,})/i.test(
      t,
    );
  const absolute =
    /\b(live|gwarantuj\w*|zawsze|nigdy nie|100\s?%|produkcyjnie gotow\w*|bez ryzyka|na pewno działa)\b/i.test(t);
  const claim = /\b(działa|working|pass|verified|zweryfikowan\w*|gotowe|wdrożone)\b/i.test(t);
  const evidence =
    /([0-9a-f]{16,}|#\d+|https?:\/\/|tx\s|receipt|merkle|test\w*\s+\d+\/\d+|slot\s+\d+|sha)/i.test(t);
  const unknownMarked = /\b(unknown|niezweryfikowan\w*|gated|soon|not working|brak dowodu)\b/i.test(t);
  const checks: SupervisorCheck[] = [
    {
      name: "Kandydat niepusty",
      ok: t.length > 0,
      detail: t.length ? `${t.length} znaków` : "pusty kandydat nie przechodzi review",
      blocking: true,
    },
    {
      name: "Brak sekretów w treści",
      ok: !secret,
      detail: secret
        ? "wykryto wzorzec sekretu — BLOCKED, usuń i rotuj, jeśli prawdziwy"
        : "brak wzorców klucza/tokenu/hasła",
      blocking: true,
    },
    {
      name: "Brak absolutnych claimów bez granicy",
      ok: !absolute || unknownMarked,
      detail: absolute
        ? unknownMarked
          ? "claim absolutny, ale granica UNKNOWN/GATED oznaczona"
          : "„LIVE/zawsze/100%” bez oznaczenia granicy — CLAIM ≠ PROOF"
        : "brak absolutnych sformułowań",
    },
    {
      name: "Claim ma dowód w treści",
      ok: !claim || evidence,
      detail: claim
        ? evidence
          ? "znaleziono odnośnik dowodowy (hash/id/tx/link/test)"
          : "twierdzisz, że działa, bez hasha, id, tx ani testu"
        : "brak claimu wymagającego dowodu",
    },
    {
      name: "Długość w limicie czatu",
      ok: t.length <= 8000,
      detail: `${t.length}/8000 znaków`,
    },
    {
      name: "Gate człowieka przed pieczęcią",
      ok: true,
      detail: "release nie pieczętuje sam — pieczęć wymaga Twojego gate w formularzu receiptu",
    },
  ];
  void lower;
  const blocked = checks.some((c) => c.blocking && !c.ok);
  const repair = checks.some((c) => !c.ok);
  return { verdict: blocked ? "BLOCKED" : repair ? "REPAIR" : "RELEASE", checks };
}

function JevPanel({
  data,
  onSealDraft,
}: {
  data: State;
  onSealDraft: (draft: { title: string; intent: string; payloadText: string }) => void;
}) {
  const [candidate, setCandidate] = useState("");
  const [reviewed, setReviewed] = useState<{ verdict: string; checks: SupervisorCheck[] } | null>(null);
  const attempts = reviewed ? 1 : 0;
  return (
    <>
      <PanelHead
        title="Jev supervisor"
        status="WORKING testowo · GATED live"
        proof="packages/supervisor-adapter/src/chat-supervisor.ts: reviewChatCandidate, supervisorRepairFeedback, sealSupervisorRelease — release wiązany z odpowiedzią, max 2 próby naprawy, runCognitiveChat wymaga evidence supervisor_release. Testy audytu: chat-supervisor, cognitive-chat-p0, durable-fencing-m1, durable-publication-gate PASS."
        boundary="To nie gwarancja dla każdego modelu i ścieżki wydania. Review poniżej to deterministyczny odpowiednik w tej przestrzeni (reguły claim/dowód/sekret), nie żywy Jeverson na Twojej maszynie — live pozostaje GATED. UNKNOWN nie jest pewnością treści."
      />
      <div className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
        <Stat label="Aktywny agent" value={data.settings.agentName} sub={`połączenie ${agentChip(data.settings.agentStatus)}`} />
        <Stat label="Próby naprawy" value={`${attempts}/2`} sub="limit supervisorRepairFeedback w repo" />
        <Stat label="Werdykt review" value={reviewed?.verdict ?? "—"} sub={reviewed ? "z reguł poniżej, nie z deklaracji" : "wklej kandydata i uruchom review"} />
        <Stat label="Fencing publikacji" value="GATED" sub="claim generation wiązany z opublikowanym wynikiem (durable)" />
      </div>

      <Section>Review kandydata przed pieczęcią</Section>
      <Card>
        <div className="px-5 py-5">
          <label className="block">
            <span className="block pb-2 font-extrabold">Kandydat do wydania (odpowiedź / claim / wynik)</span>
            <textarea
              aria-label="Kandydat do review supervisora"
              placeholder="np. Anchor działa LIVE, receipt #1, tx 5vnitW79… — supervisor sprawdzi claim, dowód i sekrety."
              value={candidate}
              onChange={(e) => {
                setCandidate(e.target.value);
                setReviewed(null);
              }}
              rows={5}
              className="w-full rounded-3xl px-5 py-4 font-semibold outline-none"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            />
          </label>
          <button
            type="button"
            aria-label="Uruchom review supervisora"
            onClick={() => setReviewed(reviewCandidate(candidate))}
            className="mt-4 w-full rounded-full py-4 text-lg font-extrabold text-[var(--on-accent)]"
            style={{ background: "var(--accent)" }}
          >
            Review kandydata
          </button>
          {reviewed && (
            <div className="pt-5">
              <div className="flex items-center gap-3">
                <p className="flex-1 text-lg font-extrabold">Werdykt supervisora</p>
                <Chip status={reviewed.verdict} />
              </div>
              <div className="pt-3">
                {reviewed.checks.map((c) => (
                  <div key={c.name} className="flex items-start gap-3 py-2">
                    <span
                      className="mt-0.5 shrink-0"
                      style={{ color: c.ok ? "var(--working)" : "var(--broken)" }}
                    >
                      {c.ok ? <Check size={20} /> : <X size={20} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-extrabold">
                        {c.name}
                        {c.blocking && !c.ok ? " · BLOCKING" : ""}
                      </span>
                      <span className="block text-sm font-semibold text-[var(--dim)]">{c.detail}</span>
                    </span>
                  </div>
                ))}
              </div>
              {reviewed.verdict === "REPAIR" && (
                <p className="pt-2 font-bold" style={{ color: "var(--soon)" }}>
                  Repair feedback: popraw punkty z X i uruchom review jeszcze raz (max 2 próby jak w repo). Bez
                  RELEASE nie ma pieczęci z tego panelu.
                </p>
              )}
              {reviewed.verdict === "BLOCKED" && (
                <p className="pt-2 font-bold" style={{ color: "var(--broken)" }}>
                  BLOCKED: kandydat nie idzie dalej. Sekret w treści = usuń i rotuj; pusty kandydat = napisz treść.
                </p>
              )}
              {reviewed.verdict === "RELEASE" && (
                <button
                  type="button"
                  aria-label="Zapieczętuj supervisor release jako receipt"
                  onClick={() =>
                    onSealDraft({
                      title: "Supervisor release",
                      intent: `Jev supervisor review kandydata agenta ${data.settings.agentName} — RELEASE przed pieczęcią, gate człowieka osobno`,
                      payloadText: JSON.stringify(
                        {
                          supervisor_release: {
                            verdict: reviewed.verdict,
                            checks: reviewed.checks.map((c) => ({ name: c.name, ok: c.ok })),
                            candidate: candidate.trim(),
                            boundary:
                              "deterministyczny review w przestrzeni OSA Proof; żywy Jeverson GATED, integralność ≠ prawdziwość treści",
                          },
                        },
                        null,
                        2,
                      ),
                    })
                  }
                  className="mt-4 w-full rounded-full py-4 font-extrabold"
                  style={{ background: "var(--surface-2)", border: "1px solid var(--accent)" }}
                >
                  Seal release jako receipt (gate człowieka dalej)
                </button>
              )}
            </div>
          )}
        </div>
      </Card>

      <Section>Fencing i release w repo</Section>
      <Card>
        {[
          ["sealSupervisorRelease", "WORKING", "release pieczętowany i wiązany z konkretną odpowiedzią; bez evidence supervisor_release cognitive chat nie wydaje wyniku"],
          ["Fencing publikacji", "WORKING", "durable-publication sprawdza aktualny claim generation i wiąże go z opublikowanym wynikiem; spóźniony wynik odrzucany"],
          ["Lease / generation", "WORKING", "FileDurableJobStore claim z generacją; jeden claim, niepewne RUNNING → UNKNOWN bez auto-replay"],
          ["Żywy Jeverson / Hermes", "GATED", "worker na maszynie właściciela, heartbeat i scope do potwierdzenia; dashboard zielony ≠ worker żywy"],
        ].map(([t, s, d], i, arr) => (
          <div
            key={t}
            className="flex items-center gap-3 px-5 py-4"
            style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
          >
            <span className="min-w-0 flex-1">
              <span className="mono block font-bold">{t}</span>
              <span className="block text-sm font-semibold text-[var(--dim)]">{d}</span>
            </span>
            <Chip status={s ?? "UNKNOWN"} />
          </div>
        ))}
      </Card>
    </>
  );
}

// --- Panel 6: Cognitive layer ---

function CognitivePanel({
  data,
  onSealDraft,
  onNavigate,
}: {
  data: State;
  onSealDraft: (draft: { title: string; intent: string; payloadText: string }) => void;
  onNavigate: (t: ProTarget) => void;
}) {
  const [objective, setObjective] = useState("");
  const [requirement, setRequirement] = useState("");
  const agents = data.fleet.agents;
  const planner = agents.find((a) => a.active) ?? agents[0];
  const builder = agents.find((a) => a.id !== planner?.id) ?? planner;
  const checks: SupervisorCheck[] = [
    {
      name: "Objective niepusty",
      ok: objective.trim().length >= 8,
      detail: objective.trim() ? `${objective.trim().length} znaków` : "misja bez objective jest odrzucana",
    },
    {
      name: "Wymaganie akceptacji (min. 1)",
      ok: requirement.trim().length >= 4,
      detail: requirement.trim()
        ? "requirement evidence_field_equals / jawny warunek"
        : "misja bez requirements jest odrzucana w contracts",
    },
    {
      name: "Team Graph: agenci istnieją",
      ok: Boolean(planner && builder),
      detail: planner
        ? `planner ${planner.name} → builder ${builder?.name ?? "?"} (liniowy handoff)`
        : "brak agentów fleet",
    },
    {
      name: "Graf liniowy, bez cykli",
      ok: true,
      detail: "validateTeamGraph odrzuca cykle i rozgałęzienia na ścieżce wykonania; ogólny DAG niezaimplementowany",
    },
    {
      name: "Budżet planu",
      ok: objective.length + requirement.length <= 8000,
      detail: `est. ~${Math.ceil((objective.length + requirement.length) / 4)} tokenów wejścia planu; enforceBrainPolicy przed wykonaniem`,
    },
  ];
  const valid = checks.every((c) => c.ok);
  const steps = [
    { role: "intake", agent: planner?.name ?? "—", what: "walidacja objective, scope i requirements (COGNITIVE_* przy braku sesji/scope)" },
    { role: "planner", agent: planner?.name ?? "—", what: "NativeBrainPlanner kompiluje graf; validateProposal + verifyRuntimePlan" },
    { role: "builder", agent: builder?.name ?? "—", what: "wykonanie przez ExecutorRegistry, evidence per krok, ToolCallRecord z runtime" },
    { role: "supervisor", agent: "Jev", what: "reviewChatCandidate → sealSupervisorRelease przed wydaniem" },
    { role: "verifier", agent: "proof-core", what: "DeterministicProofVerifier: binding, digesty, requirements → VERIFIED/FAILED/INCOMPLETE" },
    { role: "receipt", agent: "gate człowieka", what: "planning receipt + proof receipt; pieczęć tylko gate'em człowieka" },
  ];
  return (
    <>
      <PanelHead
        title="Cognitive layer"
        status="WORKING struktury · GATED live"
        proof="packages/brain (NativeBrainPlanner, BrainControlPlane, plan.ts: enforceBrainPolicy/verifyRuntimePlan), contracts/brain.ts, apps/api chat-cognitive. GET/POST /missions/:id/plan. Testy audytu: brain, brain-api, cognitive-chat-p0 PASS."
        boundary="Brak odrębnego eksportu Thought w kodzie repo — pokazujemy plan, decyzje i planning receipt, nie wewnętrzny tok rozumowania modelu. Domyślny planner kompiluje graf, nie wykonuje semantycznego planowania; planner modelowy i pamięć zależą od adaptera."
      />
      <Section>Plan misji · struktura, nie tok rozumowania</Section>
      <Card>
        <div className="flex flex-col gap-4 px-5 py-5">
          <label className="block">
            <span className="block pb-2 font-extrabold">Objective misji</span>
            <input
              aria-label="Objective misji cognitive"
              placeholder="np. Napisz copy landing page OSA Proof"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              className="w-full rounded-3xl px-5 py-4 font-semibold outline-none"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            />
          </label>
          <label className="block">
            <span className="block pb-2 font-extrabold">Wymaganie akceptacji (evidence)</span>
            <input
              aria-label="Wymaganie akceptacji misji"
              placeholder="np. artifact.status = built, evidence od buildera"
              value={requirement}
              onChange={(e) => setRequirement(e.target.value)}
              className="w-full rounded-3xl px-5 py-4 font-semibold outline-none"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            />
          </label>
          <div>
            {checks.map((c) => (
              <div key={c.name} className="flex items-start gap-3 py-1.5">
                <span className="mt-0.5 shrink-0" style={{ color: c.ok ? "var(--working)" : "var(--broken)" }}>
                  {c.ok ? <Check size={20} /> : <X size={20} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-extrabold">{c.name}</span>
                  <span className="block text-sm font-semibold text-[var(--dim)]">{c.detail}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Section>Kroki planu · liniowy handoff</Section>
      <Card>
        {steps.map((s, i, arr) => (
          <div
            key={s.role}
            className="flex gap-3 px-5 py-3.5"
            style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
          >
            <span className="mono w-6 shrink-0 pt-0.5 font-bold text-[var(--dim)]">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold">
                {s.role} <span className="font-semibold text-[var(--dim)]">· {s.agent}</span>
              </span>
              <span className="block text-sm font-semibold text-[var(--dim)]">{s.what}</span>
              {i < arr.length - 1 && (
                <span className="mono block pt-1 text-xs text-[var(--dim)]">
                  handoff {s.role} → {arr[i + 1]?.role}
                </span>
              )}
            </span>
          </div>
        ))}
      </Card>
      <button
        type="button"
        aria-label="Zapieczętuj planning receipt"
        disabled={!valid}
        onClick={() =>
          onSealDraft({
            title: "Planning receipt",
            intent: `Cognitive plan: ${objective.trim().slice(0, 160)}`,
            payloadText: JSON.stringify(
              {
                planning_receipt: {
                  objective: objective.trim(),
                  requirement: requirement.trim(),
                  team: [
                    { agent_id: "planner", role: "planner", name: planner?.name ?? null },
                    { agent_id: "builder", role: "builder", name: builder?.name ?? null },
                  ],
                  edges: [{ edge_id: "planner_to_builder", from: "planner", to: "builder", kind: "handoff" }],
                  steps: steps.map((s) => s.role),
                  validation: checks.map((c) => ({ name: c.name, ok: c.ok })),
                  boundary: "plan strukturalny NativeBrainPlanner; brak eksportu Thought; wykonanie wymaga gate człowieka",
                },
              },
              null,
              2,
            ),
          })
        }
        className="mt-4 w-full rounded-full py-4 text-lg font-extrabold text-[var(--on-accent)] disabled:opacity-50"
        style={{ background: "var(--accent)" }}
      >
        {valid ? "Seal planning receipt (gate człowieka)" : "Uzupełnij objective i wymaganie"}
      </button>
      <div className="grid gap-3 pt-4 md:grid-cols-2">
        <Card>
          <NavButton label="Czat z agentem" sub="Thought w czacie to podsumowanie podejścia, nie eksport repo" onClick={() => onNavigate("chat")} />
        </Card>
        <Card>
          <NavButton label="MCP · NeurOSA" sub={data.mcp.status === "working" ? `${data.mcp.tools.length} narzędzi, tools/call gate'em` : "NIEPODPIĘTY/GATED — wpisz URL i testuj"} onClick={() => onNavigate("mcp")} />
        </Card>
      </div>
    </>
  );
}

// --- Panel 7: Control plane ---

function ControlPanel({
  data,
  runtime,
  wallet,
  onNavigate,
}: {
  data: State;
  runtime: Runtime | undefined;
  wallet: Wallet | undefined;
  onNavigate: (t: ProTarget) => void;
}) {
  const layers = [
    { name: "School", status: "WORKING", d: "Academy, publiczny katalog; formularz nie wysyła zgłoszeń" },
    { name: "Dev", status: "WORKING", d: "Builder/Core po DEV login; org_dev_local to tożsamość lokalna, nie produkcyjna" },
    { name: "Bank", status: "GATED", d: "warstwa regulowana — karta informacyjna, zero operacji" },
    { name: "Financial", status: "GATED", d: "warstwa regulowana — karta informacyjna, zero operacji" },
    { name: "Cybersecurity", status: "GATED", d: "warstwa regulowana — karta informacyjna, zero operacji" },
    { name: "Army", status: "GATED", d: "warstwa regulowana — karta informacyjna, zero operacji" },
  ];
  return (
    <>
      <PanelHead
        title="Control plane"
        status="PROCESS_MEMORY · PRE_DEPLOY"
        proof="packages/control (DeploymentStore, PolicyStore, OrganizationStore, PERMISSIONS 91 tras, JobQueue) + packages/platform: describe zwraca PROCESS_MEMORY i deployment_execution_enabled:false. Test audytu: control PASS (deploy/rollback, POLICY_DENIED 403, drain kolejki)."
        boundary="Widok read-only. DeploymentStore wersjonuje graf, nie wdraża chmury; stan procesowy znika przy restarcie/serverless. Zapisy wieloklientowe dopiero po zasobowym RBAC, izolacji org/projektu, trwałości i idempotencji."
      />
      <div className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
        <Stat label="Kolejka anchorów" value={fmtNum(data.queuedAnchors)} sub={`${data.anchoredAnchors} on-chain · lokalny odpowiednik queue`} />
        <Stat label="Inbox powiadomień" value={fmtNum(data.notifications.unread)} sub={`${data.notifications.total} zdarzeń · kanał ${data.notifications.channelKind}`} />
        <Stat label="Pluginy włączone" value={`${data.plugins.enabledCount}/${data.plugins.items.length}`} sub={`dostawy ${data.plugins.okDeliveries}/${data.plugins.totalDeliveries}`} />
        <Stat label="Devnet RPC" value={runtime?.ok ? `slot ${runtime.slot ?? "?"}` : "UNKNOWN"} sub={wallet?.ok ? `portfel ${wallet.balanceSol ?? 0} SOL` : "saldo portfela UNKNOWN"} />
      </div>

      <Section>Deployments · Policies · Queue · Organizations (repo, read-only)</Section>
      <div className="grid gap-3 md:grid-cols-2">
        {[
          {
            t: "Deployments",
            s: "PRE_DEPLOY",
            d: "Pin wersji Team Graph (graph_sha256) do preview/production, supersede, rollback, promote. POST run zawsze na przypiętym grafie. To rekordy w procesie, nie wdrożenie chmurowe.",
          },
          {
            t: "Policies",
            s: "WORKING",
            d: "max_agents, allowed_executor_refs, min_requirements, forbidden_roles. Fail = 403 POLICY_DENIED przed runem deploymentu; nieznane typy reguł odrzucane.",
          },
          {
            t: "Queue / scheduler",
            s: "PROCESS_MEMORY",
            d: "Misja teraz albo run_at, opcjonalnie przez deployment. Brak workera w serverless: due jobs na POST /queue/drain (cron). Restart może zgubić stan.",
          },
          {
            t: "Organizations · Secrets · Permissions",
            s: "GATED",
            d: "Org zarejestrowane+obserwowane; sekrety tylko nazwy set/unset; tabela PERMISSIONS sprawdzana testem. Publiczny OAuth daje tożsamość, nie provisionuje tenanta.",
          },
        ].map((c) => (
          <div
            key={c.t}
            className="rounded-[24px] px-5 py-4"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
          >
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 font-extrabold">{c.t}</p>
              <Chip status={c.s} />
            </div>
            <p className="pt-2 text-[15px] leading-snug font-semibold text-[var(--dim)]">{c.d}</p>
          </div>
        ))}
      </div>

      <Section>Polityki działające w tej przestrzeni</Section>
      <Card>
        {[
          ["Gate człowieka", "WORKING", "pieczęć receiptu wymaga gateApproved; agent nie wykonuje mutacji"],
          ["Sekrety server-side", "WORKING", "klucze API fleet/MCP/pluginów nigdy nie wracają do klienta ani kontekstu agenta"],
          ["MCP tools/call", "WORKING", "wyłącznie gate'em człowieka, wynik do zapieczętowania jako receipt"],
          ["Anchor fail-closed", "WORKING", "bez salda Devnet status NOT FUNDED i kolejka, nigdy udawany anchor"],
          ["Secret-scan CI (repo)", "NOT WORKING", "nie włączony dla każdego PR; SECURITY.md mówi to wprost, gitleaks do dodania ręcznie"],
        ].map(([t, s, d], i, arr) => (
          <div
            key={t}
            className="flex items-center gap-3 px-5 py-4"
            style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
          >
            <span className="flex w-8 shrink-0 justify-center">
              <Lock size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold">{t}</span>
              <span className="block text-sm font-semibold text-[var(--dim)]">{d}</span>
            </span>
            <Chip status={s ?? "UNKNOWN"} />
          </div>
        ))}
      </Card>

      <Section>Backend operatora · durable i NeurOSA</Section>
      <div className="grid gap-3 md:grid-cols-2">
        <div
          className="rounded-[24px] px-5 py-4"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 font-extrabold">Durable runtime + Devnet registry</p>
            <Chip status="GATED" />
          </div>
          <p className="pt-2 text-[15px] leading-snug font-semibold text-[var(--dim)]">
            Store/lease/fencing WORKING lokalnie; most wymaga HTTPS, dokładnego scope, verified owner+operator,
            trwałego wolumenu i heartbeat — host UNKNOWN. Historyczny readback Devnet VERIFIED (slot 526906612,
            starszy kod), nowy live UNKNOWN. Panel operatora dopiero po odbiorze A/B z zamknięciem i ponownym
            otwarciem apki.
          </p>
        </div>
        <div
          className="rounded-[24px] px-5 py-4"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 font-extrabold">NeurOSA memory</p>
            <Chip status={data.mcp.status === "working" ? "WORKING" : "GATED"} />
          </div>
          <p className="pt-2 text-[15px] leading-snug font-semibold text-[var(--dim)]">
            Adapter status/recall/remember/observe z readbackiem; produkcja wymaga przypiętego prywatnego hosta,
            session, storage proof i zweryfikowanego ownera. /memory/status AVAILABLE nadal raportuje
            persistence_verified:false. PR #{N8.pr} N8 zmergowany do maina ({N8.commitShort}, {N8.diff},{" "}
            {N8.commits} commitów, {N8.checks} checks): jawny kontrakt HISTORY/projektu, osobny loopback-only
            profil osa-memory i lokalny Memory dashboard z receiptami SHA-256 — kontrakt w repo, nie dowód live
            native-host integracji. Kwalifikacja: {N8.qualification}.
            {data.mcp.status === "working"
              ? ` W tej przestrzeni MCP odpowiada: ${data.mcp.tools.length} narzędzi.`
              : " W tej przestrzeni MCP niepodpięte — Settings → MCP: URL/token i test."}
          </p>
        </div>
      </div>

      <Section>Warstwy dostępu · School / Dev / sektory</Section>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {layers.map((l) => (
          <div
            key={l.name}
            className="rounded-[24px] px-5 py-4"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
          >
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 font-extrabold">{l.name}</p>
              <Chip status={l.status} />
            </div>
            <p className="pt-2 text-sm leading-snug font-semibold text-[var(--dim)]">{l.d}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-3 pt-4 md:grid-cols-2">
        <Card>
          <NavButton label="Anchory i kolejka Devnet" sub={`${data.queuedAnchors} w kolejce · ${data.anchoredAnchors} on-chain`} onClick={() => onNavigate("anchors")} />
        </Card>
        <Card>
          <NavButton label="Self-Hosted · eksport/import" sub="stan bez sekretów, walidacja łańcucha, gate człowieka" onClick={() => onNavigate("selfhosted")} />
        </Card>
      </div>
    </>
  );
}

// --- Panel 8: Warstwy repo ---

function RepoPanel({
  repo,
  onNavigate,
}: {
  repo: Repo | undefined;
  onNavigate: (t: ProTarget) => void;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const filtered = PACKAGES.filter(
    (p) =>
      (statusFilter === "ALL" || p.status === statusFilter) &&
      (p.name.includes(query.trim().toLowerCase()) || p.proof.toLowerCase().includes(query.trim().toLowerCase())),
  );
  const counts = {
    working: PACKAGES.filter((p) => p.status === "WORKING").length,
    soon: PACKAGES.filter((p) => p.status === "SOON").length,
    missing: PACKAGES.filter((p) => p.status === "MISSING").length,
  };
  return (
    <>
      <PanelHead
        title="Warstwy repo · audyt READ_ONLY"
        status="migawka 08616e3d"
        proof="515 śledzonych plików, 33 pakiety (112 plików), 3 aplikacje, 91 docs, 12 workflow, 95 plików testów. Build PASS; świeży przebieg 25 plików / 164 PASS / 0 FAIL lokalnie (fixture, zero-cost). Docs export test 16/16 PASS."
        boundary="To migawka audytu, nie live. Odczyt bajtów i indeksowanie symboli ≠ ręczna analiza każdej linii. Frontend świeży build BLOCKED środowiskowo (DNS/pobieranie zależności), mobilne E2E nieuruchamiane. Nic nie sprzedajemy jako LIVE."
      />
      <div className="grid grid-cols-2 gap-3 pt-4 lg:grid-cols-4">
        <Stat label="Pakiety WORKING" value={`${counts.working}/33`} sub="w zakresie wskazanego testu/kontraktu" />
        <Stat label="SOON / MISSING" value={`${counts.soon} / ${counts.missing}`} sub="SOON: builder, deployment, policy, sdk, world · MISSING: agent-registry, cli" />
        <Stat label="Testy audytu" value="164 PASS" sub="25 plików lokalnie, nie pełne npm test, nie live" />
        <Stat
          label="Repo na żywo teraz"
          value={repo?.ok ? `main ${repo.mainSha?.slice(0, 7) ?? "?"}` : "UNKNOWN"}
          sub={repo?.ok ? `${repo.pulls.length} otwartych PR z GitHub API` : (repo?.error ?? "GitHub API milczy")}
        />
      </div>

      <Section>Tabela 33 pakietów</Section>
      <div
        className="mb-3 flex items-center gap-3 rounded-full px-5 py-1"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <Search size={20} className="shrink-0 text-[var(--dim)]" />
        <input
          aria-label="Szukaj pakietów repo"
          placeholder="Pakiet albo dowód…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-w-0 flex-1 bg-transparent py-3 font-semibold outline-none"
        />
      </div>
      <div className="flex flex-wrap gap-2 pb-3">
        {["ALL", "WORKING", "SOON", "MISSING"].map((s) => (
          <button
            key={s}
            type="button"
            aria-label={`Filtr pakietów: ${s}`}
            aria-pressed={statusFilter === s}
            onClick={() => setStatusFilter(s)}
            className="rounded-full px-4 py-2 text-sm font-extrabold"
            style={{
              background: statusFilter === s ? "var(--accent)" : "var(--surface)",
              color: statusFilter === s ? "var(--on-accent)" : "var(--text)",
              border: "1px solid var(--border)",
            }}
          >
            {s === "ALL" ? `Wszystkie (${PACKAGES.length})` : s}
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <Card>
          <p className="px-6 py-8 text-center font-bold text-[var(--dim)]">Żaden pakiet nie pasuje do filtra.</p>
        </Card>
      ) : (
        <Card>
          {filtered.map((p, i, arr) => (
            <div
              key={p.name}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3.5"
              style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
            >
              <span className="mono min-w-[150px] flex-1 basis-[40%] font-bold break-all">
                packages/{p.name}
              </span>
              <span className="mono shrink-0 text-xs font-bold text-[var(--dim)]">
                {fmtNum(p.loc)} linii · {p.tests} testów
              </span>
              <Chip status={p.status} />
              <span className="w-full text-sm font-semibold text-[var(--dim)]">{p.proof}</span>
            </div>
          ))}
        </Card>
      )}
      <p className="px-2 pt-3 text-sm font-bold text-[var(--dim)]">
        LOC = kod bez README. Liczba testów = pliki bezpośrednio importujące pakiet; nie sumować jako unikalnych
        plików. Wiersz bez świeżego przebiegu = dowód statyczny.
      </p>

      <Section>Branche i PR-y · migawka audytu vs żywe repo</Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="px-5 py-4">
            <div className="flex items-center gap-2">
              <GitBranch size={20} />
              <p className="flex-1 font-extrabold">Branche: 98 publicznych</p>
              <Chip status="UNKNOWN" />
            </div>
            <p className="pt-2 text-[15px] leading-snug font-semibold text-[var(--dim)]">
              1 main, 43 przodkowie main, 54 rozbieżne z unikatowymi commitami. Żaden branch poza main nie jest jego
              nadzbiorem; rozbieżnych nie klasyfikujemy jako gotowych do scalenia.
              feature/fleet-chat-orchestration-e2e jest już na main przez #72 (pusty unikatowy diff).
            </p>
            <p className="pt-2 text-[15px] leading-snug font-semibold text-[var(--dim)]">
              PR-y: 80/80 widocznych odczytanych (12 otwartych, 60 scalonych, 8 zamkniętych). Ostatnie scalone:
              #78/#77/#76 dependabot Actions, #74 docsy, #72 fleet chat, #71 podpisy kwitów.
            </p>
          </div>
        </Card>
        <Card>
          <div className="px-5 py-4">
            <p className="font-extrabold">Otwarte PR-y w migawce audytu (12)</p>
            <ul className="pt-2">
              {OPEN_PRS_AUDIT.map((p) => (
                <li key={p.n} className="flex items-baseline gap-2 py-1 text-sm font-semibold">
                  <span className="mono shrink-0 font-bold">#{p.n}</span>
                  <span className="min-w-0 flex-1 break-words">{p.title}</span>
                  <span
                    className="mono shrink-0 text-xs font-bold"
                    style={{
                      color: p.ci.includes("PASS")
                        ? "var(--working)"
                        : p.ci.includes("FAIL")
                          ? "var(--broken)"
                          : "var(--soon)",
                    }}
                  >
                    {p.ci}
                  </span>
                </li>
              ))}
            </ul>
            <p className="pt-2 text-sm font-semibold text-[var(--dim)]">
              CI na dokładnym headzie PR; Vercel success nie zastępuje Actions.
              {repo?.ok
                ? ` Żywe repo teraz: main ${repo.mainSha?.slice(0, 7) ?? "?"}, ${repo.pulls.length} otwartych PR — porównaj w zakładce Repo.`
                : " Żywe repo teraz UNKNOWN (GitHub API)."}
            </p>
          </div>
        </Card>
      </div>

      <Section>Docs vs kod · CLAIM ≠ PROOF</Section>
      <Card>
        {DOCS_VS_CODE.map((d, i, arr) => (
          <div
            key={d.claim}
            className="px-5 py-4"
            style={i === arr.length - 1 ? undefined : { borderBottom: "1px solid var(--border)" }}
          >
            <p className="font-extrabold">{d.claim}</p>
            <p className="pt-1 text-sm font-semibold text-[var(--dim)]">Kod: {d.code}</p>
            <p className="pt-1 text-sm font-bold">Wniosek: {d.verdict}</p>
          </div>
        ))}
      </Card>
      <div className="grid gap-3 pt-4 md:grid-cols-2">
        <Card>
          <NavButton label="Repo na żywo" sub="main, otwarte PR z CI, workflow runy z GitHub API" onClick={() => onNavigate("repo")} />
        </Card>
        <Card>
          <NavButton label="Bramka funkcji przestrzeni" sub="WORKING / NIEZWERYFIKOWANY / NOT WORKING z dowodem" onClick={() => onNavigate("gate")} />
        </Card>
      </div>
    </>
  );
}

// --- Ekran Pro / Console ---

export function ProConsoleScreen({
  data,
  repo,
  runtime,
  wallet,
  onBack,
  onOpenReceipt,
  onNavigate,
  onSealDraft,
}: {
  data: State;
  repo: Repo | undefined;
  runtime: Runtime | undefined;
  wallet: Wallet | undefined;
  onBack: () => void;
  onOpenReceipt: (id: number) => void;
  onNavigate: (t: ProTarget) => void;
  onSealDraft: (draft: { title: string; intent: string; payloadText: string }) => void;
}) {
  const [panel, setPanel] = useState<PanelId>("graf");
  const pro = useQuery({ queryKey: ["proConsole"], queryFn: () => api.proConsole({}) });
  const usage = pro.data?.usage;
  return (
    <>
      <div className="flex items-center gap-4 pt-2 pb-4">
        <button
          type="button"
          aria-label="Wróć"
          onClick={onBack}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
        >
          <ArrowLeft size={22} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold">Pro / Console</h1>
          <p className="text-sm leading-snug font-bold break-words text-[var(--dim)]">
            audyt READ_ONLY · main @08616e3d · 515 plików · 33 pakiety
          </p>
        </div>
        <Chip status="CLAIM ≠ PROOF" />
      </div>

      <div
        className="flex items-center gap-3 rounded-[28px] px-4 py-3"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <Mascot
          size={128}
          state={data.chain.integrity ? "analyzing" : "error"}
          activity=""
          label="Maskotka agenta analizuje panele Pro"
        />
        <div className="min-w-0 flex-1">
          <p className="leading-snug font-extrabold">
            Jedna apka warstwowa: rdzeń mobilny + ciężkie widoki Pro.
          </p>
          <p className="pt-1 text-sm leading-snug font-semibold text-[var(--dim)]">
            Dane przestrzeni liczone na żywo ({data.chain.count} receiptów, fleet {data.fleet.agents.length},
            integralność {data.chain.integrity ? "PASS" : "FAIL"}). Statusy repo to migawka audytu — nic tu nie
            sprzedajemy jako LIVE. Świeży przebieg testów audytu: 25 plików / 164 PASS lokalnie.
          </p>
          {pro.error && (
            <p role="alert" className="pt-1 text-sm font-bold" style={{ color: "var(--broken)" }}>
              Liczniki czatu niedostępne: {String(pro.error)}
            </p>
          )}
        </div>
      </div>

      <nav aria-label="Panele Pro" className="grid grid-cols-2 gap-2 pt-4 sm:grid-cols-4">
        {PANELS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-label={`Panel Pro ${p.n}: ${p.label}`}
            aria-pressed={panel === p.id}
            onClick={() => setPanel(p.id)}
            className="flex items-center gap-2 rounded-[20px] px-3.5 py-3 text-left"
            style={{
              background: panel === p.id ? "var(--accent)" : "var(--surface)",
              color: panel === p.id ? "var(--on-accent)" : "var(--text)",
              border: "1px solid var(--border)",
            }}
          >
            <span className="shrink-0" aria-hidden>
              {p.icon}
            </span>
            <span className="min-w-0">
              <span className="mono block text-[11px] font-bold opacity-80">0{p.n}</span>
              <span className="block truncate text-sm font-extrabold">{p.label}</span>
            </span>
          </button>
        ))}
      </nav>

      {panel === "graf" && (
        <GrafPanel data={data} onOpenReceipt={onOpenReceipt} onNavigate={onNavigate} />
      )}
      {panel === "obserw" && (
        <ObserwPanel data={data} usage={usage} onOpenReceipt={onOpenReceipt} onNavigate={onNavigate} />
      )}
      {panel === "tokeny" && <TokenyPanel data={data} usage={usage} />}
      {panel === "routing" && <RoutingPanel data={data} usage={usage} onNavigate={onNavigate} />}
      {panel === "jev" && <JevPanel data={data} onSealDraft={onSealDraft} />}
      {panel === "cognitive" && (
        <CognitivePanel data={data} onSealDraft={onSealDraft} onNavigate={onNavigate} />
      )}
      {panel === "control" && (
        <ControlPanel data={data} runtime={runtime} wallet={wallet} onNavigate={onNavigate} />
      )}
      {panel === "repo" && <RepoPanel repo={repo} onNavigate={onNavigate} />}

      <p className="px-2 pt-8 text-center text-sm font-bold text-[var(--dim)]">
        Agent działa. Dowód zostaje. Panel bez dowodu pokazuje granicę, nie marketing.
      </p>
    </>
  );
}
