// Studio maskotki: startowa postać Osy albo własna — zdjęcie z telefonu
// lub grafika wygenerowana przez AI. Galeria „Twoja historia" trzyma każdą
// wersję z imieniem i opowieścią; aktywna maskotka pokazuje się wszędzie
// (home, profil, czat, CLI, panele czynności), animacje i plakietki stanów
// zostają. Każdy buduje swoją historię.
import { useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  ImagePlus,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { bytesToBase64, fileToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();
import {
  Mascot,
  STARTER_MASCOT_IMG,
  useMascots,
  type MascotItem,
  type MascotState,
} from "./Mascot";
import { SettingsCard, SettingsLabel } from "./LookFeel";

const AI_PRESETS: { label: string; prompt: string }[] = [
  {
    label: "Cyber duch",
    prompt:
      "cyber ghost guardian in a dark hoodie, glowing cyan eyes, holographic proof seal floating beside him, neon terminal aura",
  },
  {
    label: "Samuraj neon",
    prompt:
      "neon samurai guardian with a glowing katana of light, dark armor with red accents, calm watchful stare, rain of digital embers",
  },
  {
    label: "Babcia hakerka",
    prompt:
      "wise Slavic grandmother hacker in embroidered folk clothing and red beads, smiling knowingly, glowing holographic brain and ghost beside her, forest hut with chicken legs in the moonlit background",
  },
  {
    label: "Robot strażnik",
    prompt:
      "friendly robot proof guardian with a shield emblem on its chest, warm amber eyes, brushed dark metal, holding a glowing signed receipt",
  },
  {
    label: "Wilk kodu",
    prompt:
      "majestic wolf made of dark smoke and glowing circuit lines, red eyes, sitting guard over a chain of glowing blocks",
  },
];

const PREVIEW_STATES: { state: MascotState; label: string }[] = [
  { state: "idle", label: "Idle" },
  { state: "working", label: "Pracuję" },
  { state: "verifying", label: "Weryfikuję" },
  { state: "thinking", label: "Myślę" },
];

function sourceLabel(item: MascotItem): string {
  return item.source === "ai" ? "AI" : "Własne zdjęcie";
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" });
}

/** Zdjęcie z telefonu skalujemy do max 1024 px JPEG (ciemne tło pod
 * przezroczystość), żeby upload był lekki; GIF leci w oryginale. */
async function prepareUpload(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  if (file.type === "image/gif" && file.size <= 2_000_000) {
    const { dataBase64, mimeType } = await fileToBase64(file);
    return { dataBase64, mimeType };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const cx = canvas.getContext("2d");
    if (!cx) throw new Error("canvas");
    cx.fillStyle = "#05051f";
    cx.fillRect(0, 0, w, h);
    cx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.88),
    );
    if (!blob) throw new Error("canvas");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { dataBase64: bytesToBase64(bytes), mimeType: "image/jpeg" };
  } catch {
    const { dataBase64, mimeType } = await fileToBase64(file);
    return { dataBase64, mimeType };
  }
}

const inputCls =
  "w-full rounded-2xl px-4 py-3 text-[16px] font-semibold outline-none placeholder:opacity-60";
const inputStyle = {
  background: "var(--surface-2)",
  border: "1px solid var(--border)",
  color: "var(--text)",
} as const;

export function MascotStudioScreen({
  agentName,
  onBack,
  onNotice,
}: {
  agentName: string;
  onBack: () => void;
  onNotice: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const mascots = useMascots();
  const [previewState, setPreviewState] = useState<MascotState>("idle");
  const [error, setError] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [uploadName, setUploadName] = useState("");
  const [uploadStory, setUploadStory] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const [aiPrompt, setAiPrompt] = useState("");
  const [aiName, setAiName] = useState("");
  const [aiStory, setAiStory] = useState("");

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editStory, setEditStory] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const applyState = (state: Awaited<ReturnType<typeof api.getMascots>>) => {
    queryClient.setQueryData(["mascots"], state);
    void queryClient.invalidateQueries({ queryKey: ["mascots"] });
  };
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Coś się wysypało. Spróbuj jeszcze raz.");

  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Najpierw wybierz zdjęcie albo grafikę.");
      const prepared = await prepareUpload(file);
      return api.uploadMascot({
        name: uploadName.trim() || undefined,
        story: uploadStory.trim() || undefined,
        ...prepared,
      });
    },
    onSuccess: (state) => {
      applyState(state);
      setError(null);
      setFile(null);
      setFilePreview(null);
      setUploadName("");
      setUploadStory("");
      onNotice("Twoja maskotka jest aktywna — widać ją w całej aplikacji.");
    },
    onError: fail,
  });

  const generate = useMutation({
    mutationFn: () =>
      api.generateMascot({
        prompt: aiPrompt.trim(),
        name: aiName.trim() || undefined,
        story: aiStory.trim() || undefined,
      }),
    onSuccess: (state) => {
      applyState(state);
      setError(null);
      setAiName("");
      setAiStory("");
      onNotice("Maskotka AI gotowa i aktywna. Dopisz jej historię w galerii.");
    },
    onError: fail,
  });

  const setActive = useMutation({
    mutationFn: (id: number | null) => api.setActiveMascot({ id }),
    onSuccess: (state) => {
      applyState(state);
      setError(null);
      onNotice(
        state.activeId === null
          ? "Wróciła startowa maskotka Osy."
          : "Aktywna maskotka zmieniona.",
      );
    },
    onError: fail,
  });

  const update = useMutation({
    mutationFn: (id: number) =>
      api.updateMascot({ id, name: editName.trim(), story: editStory.trim() }),
    onSuccess: (state) => {
      applyState(state);
      setEditingId(null);
      setError(null);
      onNotice("Historia maskotki zapisana.");
    },
    onError: fail,
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteMascot({ id }),
    onSuccess: (state) => {
      applyState(state);
      setConfirmDeleteId(null);
      setError(null);
      onNotice("Maskotka usunięta z galerii.");
    },
    onError: fail,
  });

  const onPickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    setFile(picked);
    setError(null);
    setFilePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return picked ? URL.createObjectURL(picked) : null;
    });
  };

  const activeId = mascots.data?.activeId ?? null;
  const items = mascots.data?.items ?? [];
  const activeItem = items.find((m) => m.id === activeId);
  const busy =
    upload.isPending || generate.isPending || setActive.isPending || remove.isPending;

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
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold">Maskotka</h1>
          <p className="truncate text-sm font-bold" style={{ color: "var(--dim)" }}>
            Startowa jest Osy. Reszta — Twoja historia.
          </p>
        </div>
      </div>

      <SettingsCard>
        <div className="flex flex-col items-center pt-2">
          <Mascot
            size={196}
            state={generate.isPending ? "thinking" : previewState}
            activity={generate.isPending ? "Generuję maskotkę AI…" : undefined}
            interactive
            label={`Maskotka agenta ${agentName}`}
          />
          <p className="pt-3 text-lg font-extrabold">
            {activeItem ? activeItem.name : "Startowa maskotka Osy"}
          </p>
          <p className="pb-1 text-center text-sm font-semibold" style={{ color: "var(--dim)" }}>
            {activeItem
              ? `${sourceLabel(activeItem)} · aktywna w całej aplikacji — home, czat, CLI i panele czynności`
              : "Kaptur, czerwone oczy, kadry czynności. Możesz ją podmienić na własną."}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-3" role="group" aria-label="Podgląd czynności maskotki">
            {PREVIEW_STATES.map((p) => (
              <button
                key={p.state}
                type="button"
                aria-label={`Podgląd: ${p.label}`}
                aria-pressed={previewState === p.state}
                onClick={() => setPreviewState(p.state)}
                className="rounded-full px-4 py-2 text-sm font-extrabold"
                style={
                  previewState === p.state
                    ? { background: "var(--accent)", color: "var(--on-accent)" }
                    : {
                        background: "var(--surface-2)",
                        border: "1px solid var(--border)",
                        color: "var(--dim)",
                      }
                }
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </SettingsCard>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-2xl px-4 py-3 text-[15px] font-bold"
          style={{ background: "rgba(248,113,113,.14)", color: "var(--broken)", border: "1px solid var(--broken)" }}
        >
          {error}
        </p>
      )}

      <SettingsLabel>Twoje zdjęcie</SettingsLabel>
      <SettingsCard>
        <p className="pb-4 text-[15px] leading-snug font-semibold" style={{ color: "var(--dim)" }}>
          Wgraj własne zdjęcie albo grafikę — postać, zwierzaka, logo, co buduje
          Twoją historię. Najlepiej działa kadr pionowy z postacią na środku.
        </p>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          aria-label="Wybierz zdjęcie maskotki"
          className="hidden"
          onChange={onPickFile}
        />
        <button
          type="button"
          aria-label="Wybierz zdjęcie maskotki z telefonu"
          onClick={() => fileInput.current?.click()}
          className="flex w-full items-center gap-4 rounded-[22px] p-3 text-left"
          style={{ background: "var(--surface-2)", border: "1px dashed var(--border)" }}
        >
          {filePreview ? (
            <img
              src={filePreview}
              alt="Podgląd wybranego zdjęcia maskotki"
              className="h-16 w-16 shrink-0 rounded-2xl object-cover"
            />
          ) : (
            <span
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl"
              style={{ background: "var(--surface)", color: "var(--dim)" }}
              aria-hidden
            >
              <ImagePlus size={28} />
            </span>
          )}
          <span className="min-w-0">
            <span className="block truncate text-[16px] font-extrabold">
              {file ? file.name : "Wybierz zdjęcie"}
            </span>
            <span className="block text-sm font-semibold" style={{ color: "var(--dim)" }}>
              PNG · JPEG · WEBP · GIF, skalowane do 1024 px
            </span>
          </span>
        </button>
        <div className="flex flex-col gap-3 pt-4">
          <input
            value={uploadName}
            onChange={(e) => setUploadName(e.target.value)}
            {...FIELDS.uploadMascot.name}
            aria-label="Imię maskotki ze zdjęcia"
            placeholder="Imię postaci (opcjonalnie)"
            className={inputCls}
            style={inputStyle}
          />
          <textarea
            value={uploadStory}
            onChange={(e) => setUploadStory(e.target.value)}
            {...FIELDS.uploadMascot.story}
            rows={2}
            aria-label="Historia maskotki ze zdjęcia"
            placeholder="Jej historia w jednym zdaniu (opcjonalnie) — powie ją po dotknięciu"
            className={`${inputCls} resize-none`}
            style={inputStyle}
          />
          <button
            type="button"
            aria-label="Ustaw zdjęcie jako maskotkę"
            disabled={!file || busy}
            onClick={() => upload.mutate()}
            className="rounded-full py-3.5 text-[16px] font-extrabold disabled:opacity-40"
            style={{ background: "var(--accent)", color: "var(--on-accent)" }}
          >
            {upload.isPending ? "Wgrywam…" : "Ustaw jako maskotkę"}
          </button>
        </div>
      </SettingsCard>

      <SettingsLabel>Wygeneruj z AI</SettingsLabel>
      <SettingsCard>
        <p className="pb-3 text-[15px] leading-snug font-semibold" style={{ color: "var(--dim)" }}>
          Opisz postać własnymi słowami albo zacznij od gotowego kierunku.
          AI rysuje portret na ciemnym tle, bez napisów.
        </p>
        <div className="flex flex-wrap gap-2 pb-4">
          {AI_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              aria-label={`Pomysł AI: ${preset.label}`}
              onClick={() => setAiPrompt(preset.prompt)}
              className="rounded-full px-3.5 py-2 text-sm font-extrabold"
              style={{
                background: aiPrompt === preset.prompt ? "var(--accent)" : "var(--surface-2)",
                color: aiPrompt === preset.prompt ? "var(--on-accent)" : "var(--dim)",
                border: "1px solid var(--border)",
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3">
          <textarea
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            {...FIELDS.generateMascot.prompt}
            rows={3}
            aria-label="Opis maskotki do wygenerowania"
            placeholder="Np. mały duch w kapturze z czerwonymi oczami, trzyma świecącą pieczęć dowodu…"
            className={`${inputCls} resize-none`}
            style={inputStyle}
          />
          <input
            value={aiName}
            onChange={(e) => setAiName(e.target.value)}
            {...FIELDS.generateMascot.name}
            aria-label="Imię maskotki AI"
            placeholder="Imię postaci (opcjonalnie)"
            className={inputCls}
            style={inputStyle}
          />
          <textarea
            value={aiStory}
            onChange={(e) => setAiStory(e.target.value)}
            {...FIELDS.generateMascot.story}
            rows={2}
            aria-label="Historia maskotki AI"
            placeholder="Jej historia w jednym zdaniu (opcjonalnie)"
            className={`${inputCls} resize-none`}
            style={inputStyle}
          />
          <button
            type="button"
            aria-label="Wygeneruj maskotkę AI"
            disabled={aiPrompt.trim().length < 3 || busy}
            onClick={() => generate.mutate()}
            className="flex items-center justify-center gap-2 rounded-full py-3.5 text-[16px] font-extrabold disabled:opacity-40"
            style={{ background: "var(--accent)", color: "var(--on-accent)" }}
          >
            <Sparkles size={19} aria-hidden />
            {generate.isPending ? "Generuję… to chwilę potrwa" : "Wygeneruj maskotkę"}
          </button>
        </div>
      </SettingsCard>

      <SettingsLabel>Twoja historia</SettingsLabel>
      <div className="flex flex-col gap-3">
        <SettingsCard>
          <div className="flex items-center gap-4">
            <img
              src={STARTER_MASCOT_IMG}
              alt="Startowa maskotka Osy"
              className="h-[72px] w-[72px] shrink-0 rounded-[20px] object-cover"
              style={{ objectPosition: "50% 18%" }}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[17px] font-extrabold">Startowa maskotka Osy</p>
              <p className="text-sm leading-snug font-semibold" style={{ color: "var(--dim)" }}>
                Oryginał z kadrami czynności: pracuje, weryfikuje, analizuje, planuje.
              </p>
            </div>
            {activeId === null ? (
              <span
                className="flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-extrabold"
                style={{ background: "var(--accent)", color: "var(--on-accent)" }}
              >
                <Check size={16} strokeWidth={3.5} aria-hidden /> Aktywna
              </span>
            ) : (
              <button
                type="button"
                aria-label="Wróć do startowej maskotki Osy"
                disabled={busy}
                onClick={() => setActive.mutate(null)}
                className="shrink-0 rounded-full px-4 py-2.5 text-sm font-extrabold disabled:opacity-40"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
              >
                Ustaw
              </button>
            )}
          </div>
        </SettingsCard>

        {mascots.isPending && (
          <p className="px-2 py-3 text-center text-sm font-bold" style={{ color: "var(--dim)" }}>
            Wczytuję galerię…
          </p>
        )}
        {mascots.isError && (
          <p role="alert" className="px-2 py-3 text-center text-sm font-bold" style={{ color: "var(--broken)" }}>
            Galeria nie odpowiada — startowa maskotka działa dalej.
          </p>
        )}
        {!mascots.isPending && items.length === 0 && (
          <p className="px-2 py-3 text-center text-sm leading-relaxed font-semibold" style={{ color: "var(--dim)" }}>
            Tu zbierze się Twoja historia: każde zdjęcie i każda grafika AI
            zostaje w galerii, możesz wracać i zmieniać aktywną kiedy chcesz.
          </p>
        )}

        {items.map((item) => {
          const isActive = item.id === activeId;
          const editing = editingId === item.id;
          return (
            <SettingsCard key={item.id}>
              <div className="flex items-start gap-4">
                <img
                  src={item.url}
                  alt={`Maskotka ${item.name}`}
                  className="h-[72px] w-[72px] shrink-0 rounded-[20px] object-cover"
                  style={{ objectPosition: "50% 30%" }}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[17px] font-extrabold">{item.name}</p>
                  <p className="text-sm font-bold" style={{ color: "var(--dim)" }}>
                    {sourceLabel(item)} · {formatDate(item.createdAt)}
                  </p>
                  {item.story && !editing && (
                    <p className="pt-1 text-sm leading-snug font-semibold" style={{ color: "var(--dim)" }}>
                      {item.story}
                    </p>
                  )}
                  {item.prompt && !editing && (
                    <p className="mono pt-1 text-[12px] leading-snug break-words" style={{ color: "var(--dim)" }}>
                      prompt: {item.prompt}
                    </p>
                  )}
                </div>
              </div>

              {editing ? (
                <div className="flex flex-col gap-3 pt-4">
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    {...FIELDS.updateMascot.name}
                    aria-label={`Imię maskotki ${item.name}`}
                    className={inputCls}
                    style={inputStyle}
                  />
                  <textarea
                    value={editStory}
                    onChange={(e) => setEditStory(e.target.value)}
                    {...FIELDS.updateMascot.story}
                    rows={2}
                    aria-label={`Historia maskotki ${item.name}`}
                    placeholder="Jej historia w jednym zdaniu"
                    className={`${inputCls} resize-none`}
                    style={inputStyle}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      aria-label={`Zapisz historię maskotki ${item.name}`}
                      disabled={!editName.trim() || update.isPending}
                      onClick={() => update.mutate(item.id)}
                      className="flex-1 rounded-full py-3 font-extrabold disabled:opacity-40"
                      style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                    >
                      {update.isPending ? "Zapisuję…" : "Zapisz"}
                    </button>
                    <button
                      type="button"
                      aria-label="Anuluj edycję maskotki"
                      onClick={() => setEditingId(null)}
                      className="flex items-center gap-1 rounded-full px-5 py-3 font-extrabold"
                      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                    >
                      <X size={17} aria-hidden /> Anuluj
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 pt-4">
                  {isActive ? (
                    <span
                      className="flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-extrabold"
                      style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                    >
                      <Check size={16} strokeWidth={3.5} aria-hidden /> Aktywna
                    </span>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Ustaw maskotkę ${item.name} jako aktywną`}
                      disabled={busy}
                      onClick={() => setActive.mutate(item.id)}
                      className="rounded-full px-4 py-2.5 text-sm font-extrabold disabled:opacity-40"
                      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                    >
                      Ustaw jako maskotkę
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Edytuj imię i historię maskotki ${item.name}`}
                    onClick={() => {
                      setEditingId(item.id);
                      setEditName(item.name);
                      setEditStory(item.story);
                      setConfirmDeleteId(null);
                    }}
                    className="flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-extrabold"
                    style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--dim)" }}
                  >
                    <Pencil size={15} aria-hidden /> Historia
                  </button>
                  {confirmDeleteId === item.id ? (
                    <>
                      <button
                        type="button"
                        aria-label={`Potwierdź usunięcie maskotki ${item.name}`}
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(item.id)}
                        className="rounded-full px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-40"
                        style={{ background: "#c81e2b" }}
                      >
                        {remove.isPending ? "Usuwam…" : "Usuń na pewno"}
                      </button>
                      <button
                        type="button"
                        aria-label="Anuluj usuwanie maskotki"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-full px-4 py-2.5 text-sm font-extrabold"
                        style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
                      >
                        Zostaw
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Usuń maskotkę ${item.name} z galerii`}
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-extrabold"
                      style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--broken)" }}
                    >
                      <Trash2 size={15} aria-hidden /> Usuń
                    </button>
                  )}
                </div>
              )}
            </SettingsCard>
          );
        })}
      </div>

      <p className="px-2 pt-6 text-center text-[13px] leading-relaxed font-semibold" style={{ color: "var(--dim)" }}>
        Maskotki żyją w tej instancji OSA Proof (obrazy w jej magazynie blobów) —
        eksport Self-Hosted ich nie przenosi. Startowa zawsze czeka w galerii.
      </p>
    </div>
  );
}
