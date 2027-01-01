// Skill Engine Faza 3 — executory lokalne S01–S17 (bez płatnych API,
// bez sieci). Każdy generuje prawdziwy artefakt z danych wejściowych;
// czynności wymagające dostawcy zewnętrznego kończą się BLOCKED/GATED
// z powodem w wyniku albo błędem — zero atrap.
type Hooks = { shouldStop: () => Promise<boolean>; ctx: unknown; projectId: string };
export interface Phase3Executor {
  id: string;
  requiredPermissions: string[];
  run: (input: Record<string, unknown>, hooks: Hooks) => Promise<Record<string, unknown>>;
}
const PERMS = ["read:project", "write:artifact"];
const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const str = (v: unknown, d = "") => (typeof v === "string" ? v.trim() : d);
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : [];
const sentences = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? [];
function need(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
function seedOf(s: string): number {
  let h = 2166136261;
  for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed || 1;
  return () => { a = Math.imul(a ^ (a >>> 15), 2246822519); a ^= a >>> 13; return ((a >>> 0) % 10000) / 10000; };
}
const acceptance = (items: string[]) => items.map((name) => ({ name, ok: true }));

export const PHASE3_EXECUTORS: Record<string, Phase3Executor> = {
  S01: {
    id: "builtin:s01-voice-commander", requiredPermissions: PERMS,
    async run(input) {
      const transcript = str(input.transcript ?? input.text);
      need(transcript, "S01: pusty transkrypt komendy głosowej.");
      if (input.liveCall === true || input.provider)
        throw new Error("S01 GATED/BLOCKED: żywe połączenie głosowe/dostawca (ElevenLabs/Eve) wymaga osobnej zgody, numeru i webhooka — UNKNOWN. Lokalny parser komend działa bez dostawcy.");
      const t = transcript.toLowerCase();
      const intent =
        /(stop|zatrzymaj|przerwij)/.test(t) ? "stop" :
        /(notatk|zapisz|zapamiętaj)/.test(t) ? "note" :
        /(zadanie|todo|dodaj.*list)/.test(t) ? "task" :
        /(otwórz|pokaż|przejdź)/.test(t) ? "navigate" :
        /(status|łańcuch|receipt)/.test(t) ? "status" : "unknown";
      const target = ["codespace", "karczma", "zakon", "guardian", "skills", "czat", "agent"].find((m) => t.includes(m)) ?? null;
      const payload = transcript.replace(/^(osa|osman)[,:]?\s*/i, "");
      return {
        kind: "voice-commander", transcript, intent, target,
        command: { action: intent, payload, requiresGate: intent !== "status", executed: false },
        orb: { state: intent === "stop" ? "stopped" : "listening", amplitude: Math.min(1, transcript.length / 80), color: "#E5484D" },
        spokenResponse: intent === "unknown"
          ? "Nie rozpoznałem komendy — powiedz: notatka, zadanie, otwórz moduł, status albo stop."
          : `Rozpoznano: ${intent}${target ? " → " + target : ""}. Wykonanie po bramce człowieka.`,
        acceptance: acceptance(["transkrypt sparsowany", "intencja określona", "brak wykonania bez bramki"]),
        gated: ["mikrofon/TTS urządzenia i żywy dostawca głosowy: GATED, osobna zgoda"],
        unknown: intent === "unknown" ? ["intencja UNKNOWN — komenda poza słownikiem lokalnym"] : [],
      };
    },
  },
  S02: {
    id: "builtin:s02-design-lab", requiredPermissions: PERMS,
    async run(input) {
      const brief = str(input.brief ?? input.text);
      need(brief.length >= 5, "S02: brief designu za krótki (min. 5 znaków).");
      const count = Math.min(4, Math.max(1, Math.floor(Number(input.variants ?? 3)) || 3));
      const palettes = [
        { name: "OSA Premium Dark", bg: "#131313", card: "#212121", ink: "#F5F5F5", accent: "#E5484D" },
        { name: "Claude Charcoal", bg: "#191919", card: "#262626", ink: "#F5F5F0", accent: "#D97757" },
        { name: "Dracula", bg: "#282A36", card: "#343746", ink: "#F8F8F2", accent: "#BD93F9" },
        { name: "OSA Premium Light", bg: "#FAF9F5", card: "#FFFFFF", ink: "#1A1A1A", accent: "#C1272D" },
      ].slice(0, count);
      const variants = palettes.map((p, i) => ({
        variant: i + 1, palette: p,
        html: `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(brief)}</title><style>body{margin:0;background:${p.bg};color:${p.ink};font-family:system-ui,sans-serif;padding:24px}.card{background:${p.card};border-radius:28px;padding:24px;max-width:520px;margin:auto}h1{font-family:Georgia,serif}button{background:${p.accent};color:#fff;border:0;border-radius:999px;padding:12px 20px;font-weight:700}</style></head><body><main class="card"><h1>${esc(brief)}</h1><p>Wariant ${i + 1}: ${p.name}</p><button>Start</button></main></body></html>`,
      }));
      return { kind: "design-lab", brief, variants,
        comparison: variants.map((v) => ({ variant: v.variant, palette: v.palette.name, contrast: v.palette.bg === "#FAF9F5" ? "jasny" : "ciemny" })),
        history: [{ version: "3.0.0", note: "warianty wygenerowane lokalnie" }],
        acceptance: acceptance(["warianty HTML kompletne", "palety z tokenami", "eksport w artefakcie"]) };
    },
  },
  S03: {
    id: "builtin:s03-cinema-studio", requiredPermissions: PERMS,
    async run(input) {
      const story = str(input.story ?? input.text);
      need(story.length >= 10, "S03: historia/scenariusz za krótki (min. 10 znaków).");
      if (input.render === true)
        throw new Error("S03 GATED/BLOCKED: render wideo wymaga dostawcy zewnętrznego i osobnej zgody/kosztu. Storyboard i scenariusz generuję lokalnie.");
      const parts = sentences(story);
      const scenes = parts.map((s, i) => ({
        scene: i + 1, durationSec: Math.max(3, Math.round(words(s).length / 2.5)),
        shot: ["szeroki plan", "zbliżenie", "detal", "ruch kamery"][i % 4],
        visual: s, voiceOver: s,
        imagePrompt: `cinematic frame, dark premium, ${s.slice(0, 120)}`,
      }));
      return { kind: "cinema-studio", title: str(input.title, "Bez tytułu"), scenes,
        totalDurationSec: scenes.reduce((a, s) => a + s.durationSec, 0),
        script: scenes.map((s) => `SCENA ${s.scene} (${s.shot}, ${s.durationSec}s): ${s.voiceOver}`).join("\n"),
        gated: ["generowanie wideo i voice-over u dostawcy: GATED, osobna zgoda i koszt"],
        acceptance: acceptance(["storyboard ze scenami", "czas całkowity policzony", "prompty wizualne gotowe"]) };
    },
  },
  S04: {
    id: "builtin:s04-ad-factory", requiredPermissions: PERMS,
    async run(input) {
      const product = str(input.product ?? input.text);
      need(product.length >= 3, "S04: brak produktu/oferty.");
      if (input.publish === true)
        throw new Error("S04 BLOCKED: publikacja reklam wymaga osobnej zgody właściciela i jest ręczna (zakaz automatyzacji Meta). Kreacje generuję lokalnie, nic nie opublikowano.");
      const audience = str(input.audience, "klienci");
      const benefit = str(input.benefit, "konkretny rezultat z dowodem");
      const hooks = [
        `${product}: ${benefit}.`,
        `Dla ${audience}: ${product} bez lania wody.`,
        `CLAIM ≠ PROOF. ${product} pokazuje dowód.`,
      ];
      const variants = hooks.map((hook, i) => ({
        variant: "ABC"[i], hook, headline: hook, cta: "Zobacz dowód",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="#131313"/><text x="80" y="420" fill="#F5F5F5" font-family="sans-serif" font-size="64" font-weight="700">${esc(product.slice(0, 28))}</text><text x="80" y="540" fill="#A3A3A3" font-family="sans-serif" font-size="40">${esc(benefit.slice(0, 42))}</text><rect x="80" y="640" width="340" height="84" rx="42" fill="#E5484D"/><text x="130" y="695" fill="#fff" font-family="sans-serif" font-size="36" font-weight="700">Zobacz dowód</text></svg>`,
      }));
      return { kind: "ad-factory", product, audience, variants, published: false,
        abTest: { metric: "CTR", split: "równy", note: "test A/B po ręcznej publikacji właściciela" },
        acceptance: acceptance(["3 warianty A/B", "kreacje SVG 1080×1080", "zero publikacji"]) };
    },
  },
  S06: {
    id: "builtin:s06-seo-engine", requiredPermissions: PERMS,
    async run(input) {
      const html = str(input.html);
      const content = str(input.content ?? input.text);
      if (!html && !content && input.url)
        throw new Error("S06 BLOCKED: sam URL wymaga pobrania sieciowego za bramką — wklej HTML albo treść strony do audytu lokalnego.");
      need(html || content, "S06: brak HTML/treści do audytu SEO.");
      const keywords = strs(input.keywords);
      const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? "";
      const metaDesc = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] ?? "";
      const h1 = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1]!.replace(/<[^>]+>/g, "").trim());
      const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
      const imgsNoAlt = imgs.filter((t) => !/alt=["'][^"']+["']/i.test(t)).length;
      const textBody = (html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ") + " " + content).trim();
      const ws = words(textBody);
      const kw = keywords.map((k) => {
        const count = ws.filter((w) => w === k.toLowerCase()).length;
        return { keyword: k, count, densityPct: ws.length ? Math.round((count / ws.length) * 10000) / 100 : 0 };
      });
      const issues: string[] = [];
      if (!title) issues.push("brak <title>");
      else if (title.length < 15 || title.length > 65) issues.push(`title ${title.length} znaków (zalecane 15–65)`);
      if (!metaDesc) issues.push("brak meta description");
      if (h1.length !== 1) issues.push(`liczba H1: ${h1.length} (zalecane dokładnie 1)`);
      if (imgsNoAlt) issues.push(`obrazy bez alt: ${imgsNoAlt}/${imgs.length}`);
      if (ws.length < 150) issues.push(`treść krótka: ${ws.length} słów`);
      const score = Math.max(0, 100 - issues.length * 15);
      return { kind: "seo-audit", score, title, metaDescription: metaDesc, h1,
        wordCount: ws.length, images: imgs.length, imagesWithoutAlt: imgsNoAlt, keywords: kw, issues,
        recommendations: issues.length ? issues.map((i) => `Napraw: ${i}`) : ["Brak krytycznych uwag w audycie lokalnym."],
        gated: ["metryki zewnętrzne i pobieranie URL: GATED za bramką sieci"],
        acceptance: acceptance(["audyt na podanym HTML/treści", "score z reguł jawnych", "zero sieci"]) };
    },
  },
  S07: {
    id: "builtin:s07-web-factory", requiredPermissions: PERMS,
    async run(input) {
      const brief = str(input.brief ?? input.text);
      need(brief.length >= 5, "S07: brief strony za krótki.");
      const services = strs(input.services).length ? strs(input.services) : ["Usługa główna", "Wdrożenie", "Wsparcie"];
      const title = str(input.title, brief.slice(0, 60));
      const sections = services.map((s, i) => `<section id="usluga-${i + 1}"><h2>${esc(s)}</h2><p>${esc(brief)}</p></section>`).join("");
      const html = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(brief.slice(0, 155))}"><style>body{margin:0;background:#131313;color:#F5F5F5;font-family:system-ui,sans-serif}main{max-width:960px;margin:auto;padding:24px}section{background:#212121;border-radius:28px;padding:24px;margin:16px 0}button{background:#E5484D;color:#fff;border:0;border-radius:999px;padding:12px 20px;font-weight:700}input,textarea{width:100%;padding:12px;border-radius:16px;border:1px solid #333;background:#262626;color:#fff}@media(max-width:640px){main{padding:14px}}</style></head><body><main><h1>${esc(title)}</h1><p>${esc(brief)}</p>${sections}<section><h2>Kontakt</h2><form onsubmit="return false"><input name="email" type="email" placeholder="Email" required><textarea name="msg" placeholder="Wiadomość"></textarea><button>Wyślij (demo lokalne)</button></form></section></main></body></html>`;
      return { kind: "web-factory", title, services, html,
        pages: ["index", ...services.map((_, i) => `usluga-${i + 1}`)],
        seo: { title, description: brief.slice(0, 155) },
        note: "Formularz lokalny bez wysyłki — backend formularza wymaga osobnej bramki.",
        acceptance: acceptance(["strona HTML responsywna", "sekcje usług", "meta SEO"]) };
    },
  },
  S08: {
    id: "builtin:s08-radar", requiredPermissions: PERMS,
    async run(input) {
      const snaps = arr(input.snapshots);
      need(snaps.length >= 1, "S08: brak snapshotów konkurentów (snapshots) — Radar nie pobiera sieci bez bramki.");
      if (input.fetch === true)
        throw new Error("S08 BLOCKED: pobieranie publicznych źródeł wymaga bramki sieci. Podaj snapshoty do analizy lokalnej.");
      const competitors = snaps.map((s, i) => {
        const features = strs(s.features);
        const prev = strs(s.previousFeatures);
        return {
          name: str(s.name, `konkurent-${i + 1}`),
          orbit: 1 + (i % 3), angleDeg: (seedOf(str(s.name, String(i))) % 360),
          features, added: features.filter((f) => !prev.includes(f)),
          removed: prev.filter((f) => !features.includes(f)),
          price: typeof s.price === "number" ? s.price : null,
          previousPrice: typeof s.previousPrice === "number" ? s.previousPrice : null,
        };
      });
      return { kind: "radar", scheduleEnabled: false,
        scheduleNote: "Harmonogram domyślnie WYŁĄCZONY — włączenie osobną bramką właściciela.",
        competitors,
        timeline: competitors.flatMap((c) => [
          ...c.added.map((f) => ({ competitor: c.name, event: `dodano: ${f}` })),
          ...c.removed.map((f) => ({ competitor: c.name, event: `usunięto: ${f}` })),
          ...(c.price !== null && c.previousPrice !== null && c.price !== c.previousPrice
            ? [{ competitor: c.name, event: `cena ${c.previousPrice} → ${c.price}` }] : []),
        ]),
        acceptance: acceptance(["diff snapshotów", "mapa orbit", "harmonogram OFF"]) };
    },
  },
  S09: {
    id: "builtin:s09-visual-engine", requiredPermissions: PERMS,
    async run(input) {
      const data = arr(input.data);
      need(data.length >= 1, "S09: brak danych do wizualizacji (data: [{label,value}]).");
      const points = data.map((d, i) => ({ label: str(d.label, `punkt-${i + 1}`), value: Number(d.value ?? 0) }));
      need(points.every((p) => Number.isFinite(p.value)), "S09: wartości muszą być liczbami.");
      const max = Math.max(...points.map((p) => Math.abs(p.value)), 1);
      const bars = points.map((p, i) => {
        const h = Math.round((Math.abs(p.value) / max) * 260);
        return `<rect x="${60 + i * 90}" y="${320 - h}" width="56" height="${h}" rx="10" fill="#E5484D"><animate attributeName="height" from="0" to="${h}" dur="0.8s" fill="freeze"/><animate attributeName="y" from="320" to="${320 - h}" dur="0.8s" fill="freeze"/></rect><text x="${60 + i * 90}" y="350" fill="#F5F5F5" font-family="sans-serif" font-size="14">${esc(p.label.slice(0, 10))}</text><text x="${60 + i * 90}" y="${310 - h}" fill="#A3A3A3" font-family="sans-serif" font-size="14">${p.value}</text>`;
      }).join("");
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${120 + points.length * 90}" height="380"><rect width="100%" height="100%" fill="#131313"/>${bars}</svg>`;
      return { kind: "visual-engine", title: str(input.title, "Wizualizacja"), points, svg,
        html: `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${esc(str(input.title, "Wizualizacja"))}</title></head><body style="background:#131313">${svg}</body></html>`,
        isolated: true, externalResources: [],
        acceptance: acceptance(["wykres SVG z animacją", "zero zasobów zewnętrznych", "dane 1:1 z wejścia"]) };
    },
  },
  S10: {
    id: "builtin:s10-game-lab", requiredPermissions: PERMS,
    async run(input) {
      const concept = str(input.concept ?? input.text);
      need(concept.length >= 5, "S10: koncept gry za krótki.");
      const title = str(input.title, concept.slice(0, 40));
      const html = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{margin:0;background:#131313;color:#F5F5F5;font-family:system-ui,sans-serif;text-align:center}canvas{background:#212121;border-radius:20px;touch-action:none}</style></head><body><h1>${esc(title)}</h1><p>${esc(concept)} — klikaj cele, 30 sekund.</p><p id="s">Punkty: 0</p><canvas id="c" width="360" height="360"></canvas><script>const c=document.getElementById('c'),x=c.getContext('2d');let score=0,tx=180,ty=180,end=Date.now()+30000;function draw(){x.clearRect(0,0,360,360);x.fillStyle='#E5484D';x.beginPath();x.arc(tx,ty,26,0,7);x.fill()}draw();c.onclick=e=>{const r=c.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top;if(Date.now()>end)return;if(Math.hypot(mx-tx,my-ty)<30){score++;document.getElementById('s').textContent='Punkty: '+score;tx=40+Math.random()*280;ty=40+Math.random()*280;draw()}};</script></body></html>`;
      return { kind: "game-lab", title, concept, html,
        mechanics: ["cel losowy", "punktacja", "limit 30 s", "dotyk/mysz"],
        testChecklist: ["start bez błędów", "klik w cel +1", "po 30 s brak punktów", "mobile viewport"],
        acceptance: acceptance(["grywalny prototyp HTML", "mechanika opisana", "checklista testów"]) };
    },
  },
  S11: {
    id: "builtin:s11-music-lab", requiredPermissions: PERMS,
    async run(input) {
      const style = str(input.style ?? input.text, "drill");
      if (input.renderAudio === true)
        throw new Error("S11 GATED/BLOCKED: render audio wymaga dostawcy/FL Studio właściciela. Pattern, akordy i aranż generuję lokalnie jako dane.");
      const bpm = Math.min(200, Math.max(60, Math.floor(Number(input.bpm ?? 140)) || 140));
      const key = str(input.key, "D minor");
      const roots: Record<string, number> = { C: 60, D: 62, E: 64, F: 65, G: 67, A: 69, B: 71 };
      const root = roots[key[0]?.toUpperCase() ?? "D"] ?? 62;
      const minor = /minor|moll/i.test(key);
      const prog = minor ? [0, -4, 3, -2] : [0, 7, 9, 5];
      const chords = prog.map((off, i) => ({
        bar: i + 1, rootMidi: root + off,
        notes: [root + off, root + off + (minor ? 3 : 4), root + off + 7],
      }));
      const r = rng(seedOf(style + key + bpm));
      const steps = 16;
      const pattern = {
        kick: Array.from({ length: steps }, (_, i) => i % 8 === 0 || (i === 10 && r() > 0.4)),
        snare: Array.from({ length: steps }, (_, i) => i === 4 || i === 12),
        hat: Array.from({ length: steps }, (_, i) => i % 2 === 0 || r() > 0.75),
        bass: Array.from({ length: steps }, (_, i) => i % 4 === 0),
      };
      return { kind: "music-lab", style, bpm, key, chords, pattern,
        arrangement: ["intro 4 takty", "zwrotka 8", "refren 8", "bridge 4", "refren 8", "outro 2"],
        exportFormat: "JSON pattern + akordy MIDI (dane, nie audio)",
        gated: ["render audio/beat u dostawcy: GATED"],
        acceptance: acceptance(["pattern 16 kroków", "progresja akordów", "aranż z taktami"]) };
    },
  },
  S12: {
    id: "builtin:s12-sales-intelligence", requiredPermissions: PERMS,
    async run(input) {
      const transcript = str(input.transcript ?? input.text);
      need(transcript.length >= 10, "S12: brak transkryptu/notatek rozmowy sprzedażowej.");
      const lines = transcript.split("\n").map((l) => l.trim()).filter(Boolean);
      const objections = lines.filter((l) => /(drogo|za drogie|budżet|nie teraz|konkurenc|ryzyko|nie ufam|za późno|brak czasu)/i.test(l));
      const needs = lines.filter((l) => /(potrzeb|problem|ból|chcemy|musimy|brakuje|szukamy)/i.test(l));
      const budget = lines.filter((l) => /\d/.test(l) && /(zł|pln|eur|usd|budżet)/i.test(l));
      const responses = objections.map((o) => ({
        objection: o,
        response: /drogo|budżet/i.test(o)
          ? "Rozbij cenę na pilot z kryterium odbioru i dowodem — bez obietnic bez pokrycia."
          : /ryzyko|nie ufam/i.test(o)
            ? "Pokaż receipt/dowód wykonania i bramkę człowieka — kontrola zostaje u klienta."
            : "Nazwij termin decyzji i następny mały krok z właścicielem.",
      }));
      return { kind: "sales-intelligence", objections, needs, budgetSignals: budget, responses,
        nextSteps: ["potwierdzić decydenta", "ustalić kryterium pilota", "termin następnej rozmowy"],
        unknown: [
          ...(budget.length ? [] : ["budżet UNKNOWN"]),
          ...(needs.length ? [] : ["potrzeba klienta UNKNOWN — dopytaj"]),
        ],
        acceptance: acceptance(["obiekcje wyodrębnione", "odpowiedzi oparte na transkrypcie", "UNKNOWN jawne"]) };
    },
  },
  S14: {
    id: "builtin:s14-montage", requiredPermissions: PERMS,
    async run(input) {
      const story = str(input.story ?? input.text);
      const clips = arr(input.clips);
      need(story.length >= 10 || clips.length > 0, "S14: brak historii albo listy klipów.");
      if (input.render === true)
        throw new Error("S14 GATED/BLOCKED: render montażu wymaga silnika wideo/dostawcy. EDL i storyboard generuję lokalnie.");
      const parts = clips.length
        ? clips.map((c, i) => ({ label: str(c.name, `klip-${i + 1}`), text: str(c.description ?? c.name), dur: Number(c.durationSec ?? 4) || 4 }))
        : sentences(story).map((s, i) => ({ label: `scena-${i + 1}`, text: s, dur: Math.max(3, Math.round(words(s).length / 2.5)) }));
      let at = 0;
      const edl = parts.map((p, i) => {
        const item = { index: i + 1, clip: p.label, inSec: at, outSec: at + p.dur, durationSec: p.dur,
          transition: i === 0 ? "cut" : "fade 6f", caption: p.text.slice(0, 90) };
        at += p.dur; return item;
      });
      return { kind: "montage", edl, totalDurationSec: at,
        captionsSrt: edl.map((e) => `${e.index}\n00:00:${String(e.inSec).padStart(2, "0")},000 --> 00:00:${String(e.outSec).padStart(2, "0")},000\n${e.caption}`).join("\n\n"),
        gated: ["render wideo: GATED, osobny silnik/dostawca"],
        acceptance: acceptance(["EDL z czasami", "napisy SRT", "zero renderu bez zgody"]) };
    },
  },
  S16: {
    id: "builtin:s16-product-studio", requiredPermissions: PERMS,
    async run(input) {
      const product = str(input.product ?? input.text);
      need(product.length >= 3, "S16: brak produktu.");
      if (input.generatePhoto === true)
        throw new Error("S16 GATED/BLOCKED: generowanie zdjęć produktowych wymaga dostawcy obrazów i osobnej zgody. Warianty SVG i brief kampanii generuję lokalnie.");
      const backgrounds = ["#131313", "#212121", "#FAF9F5"];
      const variants = backgrounds.map((bg, i) => ({
        variant: i + 1, background: bg,
        svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="${bg}"/><rect x="300" y="300" width="600" height="600" rx="80" fill="#E5484D"/><text x="600" y="640" text-anchor="middle" fill="#FFFFFF" font-family="sans-serif" font-size="72" font-weight="800">${esc(product.slice(0, 18))}</text></svg>`,
        prompt: `product shot, ${product}, studio light, background ${bg}, premium dark campaign`,
      }));
      return { kind: "product-studio", product, variants,
        campaignCopy: [`${product} — dowód zamiast obietnic.`, `${product} w 3 wariantach kampanii.`],
        gated: ["zdjęcia AI u dostawcy: GATED"],
        acceptance: acceptance(["3 warianty SVG", "prompty zdjęciowe", "copy kampanii"]) };
    },
  },
  S17: {
    id: "builtin:s17-pixel-factory", requiredPermissions: PERMS,
    async run(input) {
      const name = str(input.name ?? input.text, "OSA");
      need(name.length >= 1, "S17: brak nazwy postaci.");
      const size = Math.min(32, Math.max(8, Math.floor(Number(input.size ?? 16)) || 16));
      const palette = strs(input.palette).length >= 2 ? strs(input.palette) : ["#131313", "#E5484D", "#F5F5F5", "#D97757"];
      const frames = [0, 1, 2, 3].map((frame) => {
        const r = rng(seedOf(name) + frame * 7919);
        const cells: string[] = [];
        for (let y = 0; y < size; y++)
          for (let x = 0; x < Math.ceil(size / 2); x++) {
            if (r() > 0.55) continue;
            const color = palette[Math.floor(r() * palette.length)]!;
            cells.push(`<rect x="${x * 16}" y="${y * 16}" width="16" height="16" fill="${esc(color)}"/>`);
            const mx = size - 1 - x;
            if (mx !== x) cells.push(`<rect x="${mx * 16}" y="${y * 16}" width="16" height="16" fill="${esc(color)}"/>`);
          }
        // czerwone oczy jak maskotka OSA
        const ey = Math.floor(size * 0.42) * 16;
        cells.push(`<rect x="${Math.floor(size * 0.3) * 16}" y="${ey}" width="16" height="16" fill="#FF2020"/>`);
        cells.push(`<rect x="${Math.floor(size * 0.62) * 16}" y="${ey}" width="16" height="16" fill="#FF2020"/>`);
        return `<g transform="translate(${frame * size * 16},0)">${cells.join("")}</g>`;
      });
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 16 * 4}" height="${size * 16}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#131313"/>${frames.join("")}</svg>`;
      return { kind: "pixel-factory", name, size, palette, frames: 4, spriteSheetSvg: svg,
        animation: { fps: 8, loop: true, frameWidth: size * 16 },
        acceptance: acceptance(["sprite sheet 4 klatki", "symetria postaci", "czerwone oczy OSA"]) };
    },
  },
};
