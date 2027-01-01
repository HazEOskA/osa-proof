// Pomysły + Aktualności (v30): prawdziwe sekcje jak dolne sekcje
// Muse — koniec GATED atrapy Pomysłów z v29.
//
// Pomysły: własne dodawane w apce (tytuł/opis), statusy nowy/w toku/
// odrzucony/zrobiony, zmiana statusu i usunięcie za Gate 0 confirm,
// zapis trwały w embedded SQLite (tabela ideas), import z lokalnej
// kolejki propozycji tylko gdy prawdziwe dane istnieją (inaczej
// GATED z powodem z backendu). Eksport/import razem z konfiguracją
// (Settings → Self-Hosted, sekcja ideasFeed).
//
// Aktualności: wpisy wyłącznie z prawdziwych zdarzeń embedded
// backendu (feedList), źródło+czas per wpis, filtry kategorii,
// klik = szczegóły (+ przejście do receiptu/pomysłu/linku, gdy wpis
// ma taki odnośnik). Pusta baza = uczciwy pusty stan.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Anchor, ArrowLeft, Bell, Check, CheckCheck, ChevronRight, FileCheck2,
  GitPullRequest, Lightbulb, Newspaper, Pencil, Plug, Plus, Receipt,
  RefreshCw, ScrollText, ShieldCheck, Trash2, X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";

type IdeasState = ApiResponse<typeof api, "ideasList">;
type Idea = IdeasState["ideas"][number];
type IdeaStatus = Idea["status"];
type Feed = ApiResponse<typeof api, "feedList">;
type FeedEntry = Feed["entries"][number];
type FeedCategory = FeedEntry["category"];

const STATUS_PL: Record<IdeaStatus, string> = {
  new: "Nowy", in_progress: "W toku", rejected: "Odrzucony", done: "Zrobiony",
};
const STATUS_COLOR: Record<IdeaStatus, string> = {
  new: "#0A84FF", in_progress: "#FF9F0A", rejected: "#FF453A", done: "#30D158",
};
const CATEGORY_PL: Record<FeedCategory, string> = {
  receipts: "Receipti", anchors: "Anchory", contracts: "Kontrakty",
  prs: "PR-y", plugins: "Pluginy", verifications: "Weryfikacje",
  notifications: "Powiadomienia", ideas: "Pomysły", system: "System",
};

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}
function Card({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[28px] px-5 py-4"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
      {children}
    </div>
  );
}
function Header({ title, sub, onBack, right }: {
  title: string; sub: string; onBack: () => void; right?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 pt-2 pb-4">
      <button type="button" aria-label="Wróć" onClick={onBack}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--text)]"
        style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
        <ArrowLeft size={22} />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-extrabold">{title}</h1>
        <p className="text-[13px] font-semibold text-[var(--dim)]">{sub}</p>
      </div>
      {right}
    </div>
  );
}
function Chip({ label, active, count, onClick }: {
  label: string; active: boolean; count?: number; onClick: () => void;
}) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className="shrink-0 rounded-full px-3.5 py-2 text-[13px] font-extrabold whitespace-nowrap"
      style={active
        ? { background: "var(--text)", color: "var(--bg)" }
        : { background: "var(--surface-2)", color: "var(--dim)", border: "1px solid var(--border)" }}>
      {label}{count !== undefined ? ` · ${count}` : ""}
    </button>
  );
}
const inputCls = "w-full rounded-2xl px-4 py-3 text-[15px] font-semibold outline-none";
const inputStyle = {
  background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)",
} as const;

/* ---------------- Pomysły ---------------- */

export function IdeasScreen({ onBack, goFeed }: { onBack: () => void; goFeed: () => void }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<IdeaStatus | "all">("all");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");

  const q = useQuery({ queryKey: ["ideas"], queryFn: () => api.ideasList({}) });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["ideas"] });
    void qc.invalidateQueries({ queryKey: ["ideasFeedBadges"] });
    void qc.invalidateQueries({ queryKey: ["feed"] });
  };
  const fail = (e: unknown) =>
    setNotice(`Błąd: ${e instanceof Error ? e.message : String(e)}`);

  const create = useMutation({
    mutationFn: () => api.ideasCreate({
      title: title.trim(), description: description.trim(), gateApproved: true,
    }),
    onSuccess: (r) => {
      setTitle(""); setDescription("");
      setNotice(`Pomysł „${r.idea.title}” zapisany (status: nowy, źródło: manual).`);
      invalidate();
    },
    onError: fail,
  });
  const update = useMutation({
    mutationFn: (args: { id: number; status?: IdeaStatus; title?: string; description?: string }) =>
      api.ideasUpdate({ ...args, gateApproved: true }),
    onSuccess: (r) => {
      setEditing(null);
      setNotice(`Pomysł „${r.idea.title}”: ${STATUS_PL[r.idea.status]} (Gate 0).`);
      invalidate();
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.ideasDelete({ id, gateApproved: true }),
    onSuccess: () => { setNotice("Pomysł usunięty (Gate 0)."); invalidate(); },
    onError: fail,
  });
  const importQueue = useMutation({
    mutationFn: () => api.ideasImportQueue({ gateApproved: true }),
    onSuccess: (r) => { setNotice(r.detail); invalidate(); },
    onError: fail,
  });

  const data = q.data;
  const ideas = (data?.ideas ?? []).filter((i) => filter === "all" || i.status === filter);

  const changeStatus = (idea: Idea, status: IdeaStatus) => {
    if (idea.status === status) return;
    if (!window.confirm(
      `Gate 0: zmienić status pomysłu „${idea.title}” z „${STATUS_PL[idea.status]}” na „${STATUS_PL[status]}”?`,
    )) return;
    update.mutate({ id: idea.id, status });
  };

  return (
    <div className="pb-10">
      <Header title="Pomysły" onBack={onBack}
        sub={data
          ? `${data.counts.total} pomysłów · nowe ${data.counts.new} · w toku ${data.counts.in_progress} · zrobione ${data.counts.done} · odrzucone ${data.counts.rejected} · źródło: ${data.source}`
          : "Ładowanie z embedded bazy… (brak danych = UNKNOWN, nie fikcja)"}
        right={(
          <button type="button" aria-label="Aktualności" onClick={goFeed}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--text)]"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
            <Newspaper size={22} />
          </button>
        )} />
      {notice && (
        <p role="status" className="mb-3 rounded-2xl px-4 py-3 text-[14px] font-bold"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>{notice}</p>
      )}
      {q.isError && (
        <Card><p className="font-bold">Nie udało się wczytać pomysłów: {q.error instanceof Error ? q.error.message : "UNKNOWN"}</p></Card>
      )}

      <Card>
        <p className="flex items-center gap-2 text-[16px] font-extrabold">
          <Lightbulb size={20} /> Nowy pomysł
        </p>
        <div className="space-y-2 pt-3">
          <input aria-label="Tytuł pomysłu" placeholder="Tytuł pomysłu" maxLength={200}
            className={inputCls} style={inputStyle} value={title}
            onChange={(e) => setTitle(e.target.value)} />
          <textarea aria-label="Opis pomysłu" placeholder="Opis (opcjonalnie) — po co, dla kogo, pierwszy krok"
            maxLength={2000} rows={3} className={inputCls} style={inputStyle}
            value={description} onChange={(e) => setDescription(e.target.value)} />
          <button type="button" disabled={!title.trim() || create.isPending}
            onClick={() => create.mutate()}
            className="flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-[15px] font-extrabold disabled:opacity-40"
            style={{ background: "var(--text)", color: "var(--bg)" }}>
            <Plus size={18} /> Dodaj pomysł (Gate 0)
          </button>
          <p className="text-[12px] font-semibold text-[var(--dim)]">
            Zapis trwały w embedded SQLite (tabela ideas) — przeżywa restart i aktualizację APK.
            Backup razem z konfiguracją: Settings → Self-Hosted (eksport/import).
          </p>
        </div>
      </Card>

      <div className="flex gap-2 overflow-x-auto px-1 pt-5 pb-1" role="group" aria-label="Filtr statusu pomysłów">
        <Chip label="Wszystkie" count={data?.counts.total} active={filter === "all"} onClick={() => setFilter("all")} />
        {(Object.keys(STATUS_PL) as IdeaStatus[]).map((s) => (
          <Chip key={s} label={STATUS_PL[s]} count={data?.counts[s]}
            active={filter === s} onClick={() => setFilter(s)} />
        ))}
      </div>

      <div className="space-y-3 pt-3">
        {data && ideas.length === 0 && (
          <Card>
            <p className="text-[15px] font-bold">
              {data.counts.total === 0
                ? "Brak pomysłów w bazie — uczciwie pusto. Dodaj pierwszy powyżej albo zaimportuj z kolejki propozycji, gdy pojawią się prawdziwe dane."
                : `Brak pomysłów o statusie „${filter === "all" ? "" : STATUS_PL[filter]}”.`}
            </p>
          </Card>
        )}
        {ideas.map((idea) => (
          <Card key={idea.id}>
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                style={{ background: "var(--surface-2)", color: STATUS_COLOR[idea.status] }}>
                <Lightbulb size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[17px] leading-snug font-extrabold break-words">{idea.title}</p>
                {idea.description && (
                  <p className="pt-1 text-[14px] leading-snug font-semibold break-words text-[var(--dim)]">
                    {idea.description}
                  </p>
                )}
                <p className="pt-1.5 text-[12px] font-bold text-[var(--dim)]">
                  <span style={{ color: STATUS_COLOR[idea.status] }}>{STATUS_PL[idea.status]}</span>
                  {" · źródło: "}{idea.source}
                  {idea.sourceRef ? ` (${idea.sourceRef})` : ""}
                  {" · dodano "}{fmtTime(idea.createdAt)}
                  {idea.updatedAt !== idea.createdAt ? ` · akt. ${fmtTime(idea.updatedAt)}` : ""}
                </p>
              </div>
            </div>

            {editing === idea.id ? (
              <div className="space-y-2 pt-3">
                <input aria-label="Edytuj tytuł pomysłu" maxLength={200} className={inputCls}
                  style={inputStyle} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                <textarea aria-label="Edytuj opis pomysłu" maxLength={2000} rows={3}
                  className={inputCls} style={inputStyle} value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)} />
                <div className="flex gap-2">
                  <button type="button" disabled={!editTitle.trim() || update.isPending}
                    onClick={() => {
                      if (!window.confirm(`Gate 0: zapisać edycję pomysłu „${idea.title}”?`)) return;
                      update.mutate({ id: idea.id, title: editTitle.trim(), description: editDesc.trim() });
                    }}
                    className="flex flex-1 items-center justify-center gap-2 rounded-full py-3 text-[14px] font-extrabold disabled:opacity-40"
                    style={{ background: "var(--text)", color: "var(--bg)" }}>
                    <Check size={16} /> Zapisz (Gate 0)
                  </button>
                  <button type="button" onClick={() => setEditing(null)}
                    className="flex items-center justify-center gap-2 rounded-full px-5 py-3 text-[14px] font-extrabold"
                    style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                    <X size={16} /> Anuluj
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5 pt-3" role="group"
                  aria-label={`Status pomysłu ${idea.title}`}>
                  {(Object.keys(STATUS_PL) as IdeaStatus[]).map((s) => (
                    <button key={s} type="button" aria-pressed={idea.status === s}
                      disabled={update.isPending}
                      onClick={() => changeStatus(idea, s)}
                      className="rounded-full px-3 py-1.5 text-[12px] font-extrabold disabled:opacity-40"
                      style={idea.status === s
                        ? { background: STATUS_COLOR[s], color: "#fff" }
                        : { background: "transparent", color: "var(--dim)", border: "1px solid var(--border)" }}>
                      {STATUS_PL[s]}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2 pt-3">
                  <button type="button"
                    onClick={() => { setEditing(idea.id); setEditTitle(idea.title); setEditDesc(idea.description); }}
                    className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-extrabold"
                    style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                    <Pencil size={14} /> Edytuj
                  </button>
                  <button type="button" disabled={remove.isPending}
                    onClick={() => {
                      if (!window.confirm(`Gate 0: usunąć pomysł „${idea.title}” na stałe?`)) return;
                      remove.mutate(idea.id);
                    }}
                    className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-extrabold disabled:opacity-40"
                    style={{ background: "transparent", color: "#FF453A", border: "1px solid var(--border)" }}>
                    <Trash2 size={14} /> Usuń
                  </button>
                </div>
              </>
            )}
          </Card>
        ))}
      </div>

      <h2 className="px-2 pt-7 pb-2 text-[15px] font-extrabold text-[var(--dim)]">
        Import z kolejki propozycji
      </h2>
      <Card>
        {data ? (
          <>
            <p className="text-[14px] leading-snug font-semibold">
              <span className="font-extrabold"
                style={{ color: data.queue.status === "WORKING" ? "#30D158" : "#FF9F0A" }}>
                {data.queue.status}
              </span>{" — "}{data.queue.detail}
            </p>
            {data.queue.candidates.length > 0 && (
              <ul className="space-y-2 pt-3">
                {data.queue.candidates.map((c) => (
                  <li key={c.sourceRef} className="rounded-2xl px-4 py-3"
                    style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                    <p className="text-[14px] font-extrabold break-words">{c.title}</p>
                    <p className="pt-0.5 text-[12px] font-semibold break-words text-[var(--dim)]">
                      {c.description}
                    </p>
                    <p className="pt-0.5 text-[12px] font-bold text-[var(--dim)]">
                      źródło: {c.source} ({c.sourceRef}) · {fmtTime(c.at)}
                      {c.alreadyImported ? " · już zaimportowany" : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <button type="button"
              disabled={data.queue.status !== "WORKING" || importQueue.isPending}
              onClick={() => {
                if (!window.confirm("Gate 0: zaimportować propozycje z lokalnej kolejki jako nowe pomysły?")) return;
                importQueue.mutate();
              }}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-[15px] font-extrabold disabled:opacity-40"
              style={{ background: "var(--text)", color: "var(--bg)" }}>
              <RefreshCw size={18} /> Importuj z kolejki (Gate 0)
            </button>
          </>
        ) : (
          <p className="font-semibold text-[var(--dim)]">Sprawdzam lokalną kolejkę…</p>
        )}
      </Card>
    </div>
  );
}

/* ---------------- Aktualności ---------------- */

function categoryIcon(category: FeedCategory) {
  const size = 22;
  switch (category) {
    case "receipts": return <Receipt size={size} />;
    case "anchors": return <Anchor size={size} />;
    case "contracts": return <ScrollText size={size} />;
    case "prs": return <GitPullRequest size={size} />;
    case "plugins": return <Plug size={size} />;
    case "verifications": return <FileCheck2 size={size} />;
    case "notifications": return <Bell size={size} />;
    case "ideas": return <Lightbulb size={size} />;
    case "system": return <ShieldCheck size={size} />;
  }
}

export function FeedScreen({ onBack, openReceipt, goIdeas }: {
  onBack: () => void;
  openReceipt: (id: number) => void;
  goIdeas: () => void;
}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<FeedCategory | "all">("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [showSources, setShowSources] = useState(false);

  const q = useQuery({
    queryKey: ["feed", filter],
    queryFn: () => api.feedList(filter === "all" ? { limit: 150 } : { category: filter, limit: 150 }),
  });
  const markRead = useMutation({
    mutationFn: () => api.feedMarkRead({}),
    onSuccess: (r) => {
      setNotice(`Oznaczono jako przeczytane (${fmtTime(r.lastSeenAt)}). Nieprzeczytane: ${r.unread}.`);
      void qc.invalidateQueries({ queryKey: ["feed"] });
      void qc.invalidateQueries({ queryKey: ["ideasFeedBadges"] });
    },
    onError: (e) => setNotice(`Błąd: ${e instanceof Error ? e.message : String(e)}`),
  });

  const data = q.data;
  const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
  const today = (data?.entries ?? []).filter((e) => isToday(e.at));
  const older = (data?.entries ?? []).filter((e) => !isToday(e.at));

  const entryRow = (e: FeedEntry) => (
    <article key={e.id} className="flex gap-3 py-3"
      style={{ borderBottom: "1px solid var(--border)" }}>
      <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
        style={{ background: "var(--surface-2)", color: "var(--text)" }}>
        {categoryIcon(e.category)}
        {e.unread && (
          <span aria-label="nieprzeczytane"
            className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full"
            style={{ background: "#0A84FF", border: "2px solid var(--bg)" }} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <button type="button" className="w-full text-left"
          aria-expanded={expanded === e.id}
          onClick={() => setExpanded(expanded === e.id ? null : e.id)}>
          <span className="block text-[16px] leading-snug font-extrabold break-words">{e.title}</span>
          <span className="block pt-0.5 text-[14px] leading-snug font-semibold break-words text-[var(--dim)]">
            {e.detail}
          </span>
          <span className="block pt-1 text-[12px] font-bold text-[var(--dim)]">
            {CATEGORY_PL[e.category]} · {fmtTime(e.at)} · źródło: {e.source}
            {e.unread ? " · nieprzeczytane" : ""}
          </span>
        </button>
        {expanded === e.id && (
          <div className="flex flex-wrap gap-2 pt-2">
            <span className="w-full text-[12px] font-semibold text-[var(--dim)]">
              Szczegóły: {new Date(e.at).toLocaleString("pl-PL")} · id zdarzenia {e.id}
            </span>
            {e.receiptId !== null && (
              <button type="button" onClick={() => openReceipt(e.receiptId!)}
                className="flex items-center gap-1 rounded-full px-3.5 py-2 text-[13px] font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                Receipt #{e.receiptId} <ChevronRight size={14} />
              </button>
            )}
            {e.ideaId !== null && (
              <button type="button" onClick={goIdeas}
                className="flex items-center gap-1 rounded-full px-3.5 py-2 text-[13px] font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                Otwórz Pomysły <ChevronRight size={14} />
              </button>
            )}
            {e.url && (
              <button type="button" onClick={() => window.open(e.url!, "_blank", "noopener")}
                className="flex items-center gap-1 rounded-full px-3.5 py-2 text-[13px] font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                Otwórz link <ChevronRight size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );

  return (
    <div className="pb-10">
      <Header title="Aktualności" onBack={onBack}
        sub={data
          ? `${data.total} zdarzeń · nieprzeczytane ${data.unread} · tylko prawdziwe zdarzenia embedded, zero fikcyjnych newsów`
          : "Ładowanie zdarzeń z embedded bazy…"}
        right={(
          <button type="button" aria-label="Oznacz aktualności jako przeczytane"
            disabled={markRead.isPending || !data || data.unread === 0}
            onClick={() => markRead.mutate()}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--text)] disabled:opacity-40"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
            <CheckCheck size={22} />
          </button>
        )} />
      {notice && (
        <p role="status" className="mb-3 rounded-2xl px-4 py-3 text-[14px] font-bold"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>{notice}</p>
      )}
      {q.isError && (
        <Card><p className="font-bold">Nie udało się wczytać aktualności: {q.error instanceof Error ? q.error.message : "UNKNOWN"}</p></Card>
      )}

      <div className="flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Filtr kategorii aktualności">
        <Chip label="Wszystkie" active={filter === "all"} onClick={() => setFilter("all")} />
        {(data?.counts ?? []).map((c) => (
          <Chip key={c.category} label={CATEGORY_PL[c.category]} count={c.count}
            active={filter === c.category} onClick={() => setFilter(c.category)} />
        ))}
      </div>

      {data && data.entries.length === 0 && (
        <div className="pt-4">
          <Card>
            <p className="flex items-center gap-2 text-[16px] font-extrabold">
              <Newspaper size={20} /> Brak zdarzeń{filter !== "all" ? ` w kategorii ${CATEGORY_PL[filter]}` : ""}
            </p>
            <p className="pt-2 text-[14px] leading-snug font-semibold text-[var(--dim)]">
              Baza embedded nie ma jeszcze zdarzeń do pokazania — uczciwie pusto, zero wymyślonych
              newsów. Zapieczętuj receipt, dodaj pomysł albo otwórz Repo/Code (cache PR-ów),
              a wpisy pojawią się tu ze źródłem i czasem.
            </p>
            <button type="button" onClick={goIdeas}
              className="mt-3 flex items-center gap-2 rounded-full px-4 py-2.5 text-[14px] font-extrabold"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
              <Lightbulb size={16} /> Dodaj pomysł
            </button>
          </Card>
        </div>
      )}

      {today.length > 0 && (
        <>
          <h2 className="px-2 pt-6 pb-1 text-[17px] font-extrabold">Dziś</h2>
          <Card><div>{today.map(entryRow)}</div></Card>
        </>
      )}
      {older.length > 0 && (
        <>
          <h2 className="px-2 pt-6 pb-1 text-[17px] font-extrabold">Wcześniej</h2>
          <Card><div>{older.map(entryRow)}</div></Card>
        </>
      )}

      {data && (
        <>
          <button type="button" aria-expanded={showSources}
            onClick={() => setShowSources((v) => !v)}
            className="mt-6 w-full rounded-full py-3 text-[14px] font-extrabold"
            style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
            Źródła feedu ({data.sources.length}) — status i powód per źródło
          </button>
          {showSources && (
            <div className="space-y-2 pt-3">
              {data.sources.map((s) => (
                <Card key={s.id}>
                  <p className="text-[14px] font-extrabold">
                    {s.label}{" · "}
                    <span style={{ color: s.status === "WORKING" ? "#30D158" : "#FF9F0A" }}>
                      {s.status}
                    </span>
                    {" · "}{s.count} wpisów
                  </p>
                  <p className="pt-1 text-[13px] leading-snug font-semibold text-[var(--dim)]">{s.detail}</p>
                </Card>
              ))}
              <p className="px-2 text-[12px] font-semibold text-[var(--dim)]">
                Feed wygenerowany {fmtTime(data.generatedAt)} z lokalnej bazy; ostatnie
                przeczytanie: {data.lastSeenAt ? fmtTime(data.lastSeenAt) : "nigdy (wszystko nieprzeczytane)"}.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
