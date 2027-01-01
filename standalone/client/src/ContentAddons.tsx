// Kącik contentowo-workflow + Dodatki self-hosted (APK v40).
// Content: brief→scenariusz→produkcja→review→gotowe→opublikowane
// ręcznie, checklista, paczka do ręcznej publikacji (zero botów Meta).
// Dodatki: katalog self-hosted z ryzykiem przed instalacją, liczniki
// prawdziwych rejestrów skills/plugins.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy, Plus, Puzzle, Sparkles } from "lucide-react";
import { api, type ApiResponse } from "./api";

type Item = ApiResponse<typeof api, "contentList">["items"][number];
const STAGE_PL: Record<Item["stage"], string> = {
  brief: "Brief", script: "Scenariusz", production: "Produkcja",
  review: "Review", ready: "Gotowe", published_manual: "Opublikowane ręcznie",
  archived: "Archiwum",
};
const NEXT: Partial<Record<Item["stage"], Item["stage"]>> = {
  brief: "script", script: "production", production: "review",
  review: "ready", ready: "published_manual",
};
function Card({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-[28px] px-5 py-4"
    style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>{children}</div>;
}
export function ContentAddonsScreen({ onBack }: { onBack: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [hook, setHook] = useState("");
  const [msg, setMsg] = useState("");
  const content = useQuery({ queryKey: ["contentList"], queryFn: () => api.contentList({}) });
  const addons = useQuery({ queryKey: ["addonsCatalog"], queryFn: () => api.addonsCatalog({}) });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["contentList"] });
    qc.invalidateQueries({ queryKey: ["addonsCatalog"] });
  };
  const create = useMutation({
    mutationFn: () => api.contentCreate({ title: title.trim(), hook: hook.trim(), gateApproved: true }),
    onSuccess: () => { setTitle(""); setHook(""); setMsg("Pozycja contentu utworzona (brief)."); invalidate(); },
    onError: (e) => setMsg(e instanceof Error ? e.message : String(e)),
  });
  const update = useMutation({
    mutationFn: (args: Parameters<typeof api.contentUpdate>[0]) => api.contentUpdate(args),
    onSuccess: () => { setMsg("Zapisano za Gate 0."); invalidate(); },
    onError: (e) => setMsg(e instanceof Error ? e.message : String(e)),
  });
  const inputCls = "w-full rounded-2xl px-4 py-3 text-[15px] font-semibold outline-none";
  const inputStyle = { background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text)" } as const;
  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center gap-4 pt-2">
        <button type="button" aria-label="Wróć" onClick={onBack}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--text)]"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
          <ArrowLeft size={22} />
        </button>
        <div>
          <h1 className="text-2xl font-extrabold">Content + Dodatki</h1>
          <p className="text-[13px] font-semibold text-[var(--dim)]">
            Workflow contentu i katalog self-hosted · publikacja tylko ręczna
          </p>
        </div>
      </div>
      {msg && <Card><p className="text-sm font-bold">{msg}</p></Card>}
      <Card>
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Sparkles size={20} /> Nowy content</h2>
        <div className="mt-3 space-y-2">
          <input className={inputCls} style={inputStyle} value={title}
            onChange={(e) => setTitle(e.target.value)} placeholder="Tytuł / temat" />
          <input className={inputCls} style={inputStyle} value={hook}
            onChange={(e) => setHook(e.target.value)} placeholder="Hook (pierwsze 3 sekundy)" />
          <button type="button" disabled={!title.trim() || create.isPending}
            onClick={() => { if (window.confirm("Gate 0: utworzyć pozycję contentu?")) create.mutate(); }}
            className="flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold disabled:opacity-40"
            style={{ background: "var(--text)", color: "var(--bg)" }}>
            <Plus size={16} /> Dodaj (brief)
          </button>
        </div>
      </Card>
      {(content.data?.items ?? []).map((item) => (
        <Card key={item.id}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-extrabold">{item.title}</p>
              <p className="text-[13px] font-semibold text-[var(--dim)]">
                {STAGE_PL[item.stage]}{item.hook ? ` · hook: ${item.hook}` : ""}
              </p>
            </div>
            {NEXT[item.stage] && (
              <button type="button" className="shrink-0 rounded-full px-3 py-2 text-[13px] font-extrabold"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                onClick={() => {
                  if (window.confirm(`Gate 0: przenieść do etapu ${STAGE_PL[NEXT[item.stage]!]}?`))
                    update.mutate({ id: item.id, stage: NEXT[item.stage], gateApproved: true });
                }}>
                → {STAGE_PL[NEXT[item.stage]!]}
              </button>
            )}
          </div>
          <div className="mt-3 space-y-1.5">
            {item.checklist.map((c, i) => (
              <button key={i} type="button" className="flex w-full items-center gap-2 text-left text-sm font-semibold"
                onClick={() => {
                  const done = item.checklist.map((x, j) => (x.done || j === i) && !(j === i && x.done) ? j : -1).filter((j) => j >= 0);
                  if (window.confirm("Gate 0: zapisać checklistę?"))
                    update.mutate({ id: item.id, checklistDone: done, gateApproved: true });
                }}>
                <span className="flex h-6 w-6 items-center justify-center rounded-full"
                  style={{ background: c.done ? "#30D158" : "var(--surface-2)", border: "1px solid var(--border)" }}>
                  {c.done && <Check size={14} color="#fff" />}
                </span>{c.label}
              </button>
            ))}
          </div>
          <button type="button" className="mt-3 flex items-center gap-2 rounded-full px-3 py-2 text-[13px] font-extrabold"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            onClick={async () => {
              const r = await api.contentExportPackage({ id: item.id });
              await navigator.clipboard?.writeText(r.packageJson).catch(() => {});
              setMsg(r.detail);
            }}>
            <Copy size={15} /> Kopiuj paczkę publikacji
          </button>
        </Card>
      ))}
      {content.data && content.data.items.length === 0 && (
        <Card><p className="text-sm font-semibold text-[var(--dim)]">
          Brak pozycji contentu — dodaj pierwszą albo zrób content z Pomysłu. Zero fikcyjnych wpisów.
        </p></Card>
      )}
      <Card>
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Puzzle size={20} /> Dodatki self-hosted</h2>
        <p className="mt-1 text-[13px] font-semibold text-[var(--dim)]">
          Skille {addons.data?.counts.skillsActive ?? "…"}/{addons.data?.counts.skills ?? "…"} aktywne ·
          pluginy {addons.data?.counts.pluginsEnabled ?? "…"}/{addons.data?.counts.plugins ?? "…"} włączone.
          Ryzyko nazwane przed instalacją, instalacja nieaktywna i za Gate 0, zero obcego kodu.
        </p>
        <div className="mt-3 space-y-3">
          {(addons.data?.catalog ?? []).map((a) => (
            <div key={a.id} className="rounded-2xl px-4 py-3"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
              <p className="font-extrabold">{a.name} <span className="text-[12px] text-[var(--dim)]">· {a.kind}</span></p>
              <p className="text-[13px] font-semibold text-[var(--dim)]">
                Ryzyko: {a.risk} · czyta: {a.reads} · pisze: {a.writes} · sieć: {a.network} · sekrety: {a.secrets} · bramka: {a.gate}
              </p>
            </div>
          ))}
        </div>
        <button type="button" className="mt-3 flex items-center gap-2 rounded-full px-3 py-2 text-[13px] font-extrabold"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
          onClick={async () => {
            const r = await api.addonsExportCatalog({});
            await navigator.clipboard?.writeText(r.catalogJson).catch(() => {});
            setMsg(r.detail);
          }}>
          <Copy size={15} /> Kopiuj katalog JSON (self-hosting)
        </button>
      </Card>
    </div>
  );
}
