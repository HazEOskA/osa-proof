// OSA CONNECT GATE (v32) — stała bramka podpinek na klik.
// Rozkaz Osy 25.12.2026 14:58 CET: użytkownik nie robi technicznych
// rzeczy; wchodzi, klika Podłącz, skanuje QR albo loguje się, test
// połączenia i receipt podpinki. Statusy wyłącznie ze źródłem i
// czasem; zero fikcyjnych POŁĄCZONE. OAuth live i deploy generatora
// QR na Vercel GATED za bramką Osy. Meta: zero bot automatyzacji,
// publikacja wyłącznie ręczna Osy.
import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import { dockerSandboxSignal, scrubCreditAmount } from "./dockerSandbox";

export const CONNECT_CARDS = [
  { id: "github", name: "GitHub", hint: "Repozytoria i PR-y agenta", method: "login" },
  { id: "google", name: "Google", hint: "Dysk, Gmail i kalendarz", method: "login" },
  { id: "meta", name: "Instagram / Facebook", hint: "Tylko ręczna publikacja — zero botów", method: "login" },
  { id: "elevenlabs", name: "ElevenLabs / Eve", hint: "Agent głosowy Eve", method: "login" },
  { id: "shopify", name: "Shopify", hint: "Sklep z paragonem OSA PIN", method: "login" },
  { id: "mcp-neurosa", name: "MCP NeurOSA", hint: "Wspólna pamięć agentów", method: "qr" },
  { id: "mcp-gate", name: "MCP Gate", hint: "Bramka narzędzi z receiptem", method: "qr" },
  { id: "codespace", name: "CodeSpace worker", hint: "Twój komputer jako warsztat", method: "qr" },
  { id: "solana", name: "Solana Devnet", hint: "Anchory receiptów", method: "test" },
  { id: "webhooks", name: "Webhooki / pluginy", hint: "Powiadomienia do Twoich systemów", method: "test" },
  { id: "docker-sandbox", name: "Docker Sandbox", hint: "CodeSpace live w chmurze · kredyt UNKNOWN · sesja 1h", method: "token" },
] as const;
export type ConnectCardId = (typeof CONNECT_CARDS)[number]["id"];
const cardIdEnum = z.enum(CONNECT_CARDS.map((c) => c.id) as [ConnectCardId, ...ConnectCardId[]]);

const STATE_KEY = "connect_gate_v1";
const SESSION_TTL_MS = 10 * 60 * 1000;

type CardState = {
  status: "CONNECTED" | "NOT_CONNECTED" | "GATED" | "UNKNOWN" | "PENDING";
  detail: string; source: string; updatedAt: string;
};
type ConnectReceipt = {
  id: string; cardId: string; action: string; result: string;
  at: string; hash: string; signature?: string;
};
// v35: pending Gate 0 z czatu agenta. Polecenie ludzkim językiem PL,
// nigdy surowy JSON i nigdy sekret. Surowy payload parowania żyje
// wyłącznie w sekcji „dla deva” (connectGateQr / devPayload).
type PendingGate = {
  gateId: string; cardId: string; cardName: string; command: string;
  question: string; createdAt: string; expiresAt: string;
  status: "pending" | "approved" | "rejected" | "expired";
};
type GateState = {
  cards: Partial<Record<string, CardState>>;
  sessions: Record<string, { codeHash: string; expiresAt: number; method: string }>;
  receipts: ConnectReceipt[];
  pendingGates: Record<string, PendingGate>;
};

async function loadState(ctx: Ctx): Promise<GateState> {
  const rows = await ctx.db<typeof schema>().select().from(schema.settings)
    .where(eq(schema.settings.key, STATE_KEY));
  try {
    const p = JSON.parse(rows[0]?.value ?? "{}");
    const cards = p.cards ?? {};
    for (const c of Object.values(cards) as { detail?: string }[])
      if (c?.detail) c.detail = scrubCreditAmount(c.detail);
    return { cards, sessions: p.sessions ?? {}, receipts: p.receipts ?? [], pendingGates: p.pendingGates ?? {} };
  } catch { return { cards: {}, sessions: {}, receipts: [], pendingGates: {} }; }
}
async function saveState(ctx: Ctx, s: GateState): Promise<void> {
  const value = JSON.stringify(s);
  await ctx.db<typeof schema>().insert(schema.settings).values({ key: STATE_KEY, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}
function requireOwner(ctx: Ctx): void {
  if (ctx.viewer?.isOwner !== true)
    throw new Error("GATED: Podpinki — mutacje wymagają właściciela; viewer read-only.");
}
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function addReceipt(s: GateState, cardId: string, action: string, result: string, signature = ""): Promise<ConnectReceipt> {
  const at = new Date().toISOString();
  const prev = s.receipts[s.receipts.length - 1]?.hash ?? "genesis";
  const hash = await sha256Hex(`${prev}|${cardId}|${action}|${result}|${at}`);
  const r: ConnectReceipt = { id: `cg-${s.receipts.length + 1}`, cardId, action, result, at, hash, signature };
  s.receipts.push(r);
  return r;
}

// Pieczęć Ed25519 tym samym kluczem proof-core co receipty główne
// (settings signing_private_key/public_key). Klucz prywatny nigdy nie
// opuszcza backendu; zwracamy tylko podpis + fingerprint klucza.
function pemEncode(label: string, der: ArrayBuffer): string {
  const b64 = btoa(String.fromCharCode(...new Uint8Array(der)));
  return `-----BEGIN ${label}-----\n${b64.replace(/(.{64})/g, "$1\n")}\n-----END ${label}-----`;
}
function pemDecode(pem: string): Uint8Array {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
async function sealHash(ctx: Ctx, hash: string): Promise<{ signature: string; fingerprint: string }> {
  const db = ctx.db<typeof schema>();
  const get = async (k: string) =>
    (await db.select().from(schema.settings).where(eq(schema.settings.key, k)))[0]?.value ?? null;
  let priv = await get("signing_private_key");
  let pub = await get("signing_public_key");
  if (!priv || !pub) {
    const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    priv = pemEncode("PRIVATE KEY", await crypto.subtle.exportKey("pkcs8", pair.privateKey));
    pub = pemEncode("PUBLIC KEY", await crypto.subtle.exportKey("spki", pair.publicKey));
    for (const [key, value] of [["signing_private_key", priv], ["signing_public_key", pub]] as const)
      await db.insert(schema.settings).values({ key, value })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
  }
  const key = await crypto.subtle.importKey("pkcs8", pemDecode(priv) as BufferSource, { name: "Ed25519" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(hash));
  return {
    signature: btoa(String.fromCharCode(...new Uint8Array(sig))),
    fingerprint: (await sha256Hex(pub)).slice(0, 16),
  };
}

/** Polecenie dla agenta ludzkim językiem PL — zero JSON, zero sekretów. */
export function humanCommand(card: (typeof CONNECT_CARDS)[number]): string {
  const how = card.method === "qr"
    ? "przygotuj sesję parowania kodem QR i poczekaj na mój skan"
    : card.method === "token"
      ? "przygotuj sesję, a token wkleję tylko ja sam w apce (nigdy w czacie)"
      : card.method === "test"
        ? "sprawdź prawdziwy sygnał połączenia w bazie apki"
        : "przygotuj logowanie u dostawcy (OAuth live jest GATED, więc uczciwie powiedz, co czeka)";
  return `Podłącz ${card.name} (${card.hint}). Krok po kroku: ${how}, zapieczętuj klucze receiptem Ed25519 z hashem łańcuchowym, potem zrób test połączenia. Status POŁĄCZONE pokaż tylko po prawdziwym sygnale albo odpowiedzi 2xx; inaczej GATED/UNKNOWN z powodem. Żaden sekret nie może trafić do czatu ani logów. Najpierw zapytaj mnie w Gate 0, czy zatwierdzam tę podpinkę — bez mojego „Zatwierdzam” nic nie wykonuj.`;
}

/** Prawdziwe sygnały z lokalnej bazy — bez nich status UNKNOWN/NIE. */
async function derivedSignals(ctx: Ctx): Promise<Partial<Record<string, CardState>>> {
  const db = ctx.db<typeof schema>();
  const out: Partial<Record<string, CardState>> = {};
  const ghAt = await db.select().from(schema.settings)
    .where(eq(schema.settings.key, "github_cache_at"));
  if (ghAt[0]?.value) {
    const at = new Date(Number(ghAt[0].value) || Date.now()).toISOString();
    out.github = { status: "CONNECTED", detail: "Cache repo/PR pobrany w apce", source: "github_cache (SQLite embedded)", updatedAt: at };
  }
  const anchored = (await db.select().from(schema.receipts)
    .orderBy(desc(schema.receipts.id)).limit(200)).filter((r: any) => r.anchorStatus === "anchored");
  if (anchored.length) {
    out.solana = { status: "CONNECTED", detail: `${anchored.length} receiptów z anchorem Devnet`, source: "receipts (SQLite embedded)", updatedAt: new Date().toISOString() };
  }
  const plugs = await db.select().from(schema.plugins);
  const working = plugs.filter((p: any) => p.enabled && p.status === "working");
  if (working.length) {
    out.webhooks = { status: "CONNECTED", detail: `${working.length} pluginów WORKING`, source: "plugins (SQLite embedded)", updatedAt: new Date().toISOString() };
  } else if (plugs.length) {
    out.webhooks = { status: "UNKNOWN", detail: `${plugs.length} pluginów, żaden potwierdzony WORKING`, source: "plugins (SQLite embedded)", updatedAt: new Date().toISOString() };
  }
  // v33/v49: Docker Sandbox — status wyłącznie z prawdziwego testu API;
  // odczyt przez właściciela dockerSandbox.ts (helper, nie klucz wprost).
  const docker = await dockerSandboxSignal(ctx);
  if (docker) {
    out["docker-sandbox"] = {
      status: docker.status as CardState["status"], detail: docker.detail,
      source: docker.source, updatedAt: docker.updatedAt,
    };
  }
  const mcpToken = await db.select().from(schema.settings)
    .where(eq(schema.settings.key, "mcp_token"));
  if (mcpToken[0]?.value) {
    out["mcp-neurosa"] = { status: "CONNECTED", detail: "Token MCP zapisany po parowaniu QR (wartość ukryta)", source: "settings mcp_token (server-side)", updatedAt: new Date().toISOString() };
  }
  return out;
}

const cardOut = z.object({
  id: z.string(), name: z.string(), hint: z.string(), method: z.string(),
  status: z.enum(["CONNECTED", "NOT_CONNECTED", "GATED", "UNKNOWN", "PENDING"]),
  statusPl: z.string(), detail: z.string(), source: z.string(), updatedAt: z.string(),
  dev: z.string(),
});
const stateOut = z.object({
  cards: z.array(cardOut),
  receipts: z.array(z.object({
    id: z.string(), cardId: z.string(), action: z.string(),
    result: z.string(), at: z.string(), hash: z.string(), signature: z.string(),
  })),
  pendingGates: z.array(z.object({
    gateId: z.string(), cardId: z.string(), cardName: z.string(),
    command: z.string(), question: z.string(), createdAt: z.string(),
    expiresAt: z.string(), status: z.string(),
  })),
  generatedAt: z.string(),
});

async function buildState(ctx: Ctx) {
  const s = await loadState(ctx);
  const derived = await derivedSignals(ctx);
  const now = new Date().toISOString();
  const statusPl: Record<string, string> = {
    CONNECTED: "POŁĄCZONE", NOT_CONNECTED: "NIE", GATED: "GATED",
    UNKNOWN: "UNKNOWN", PENDING: "CZEKA NA SKAN",
  };
  const cards = CONNECT_CARDS.map((c) => {
    const stored = s.cards[c.id];
    const live = derived[c.id];
    const base: CardState = live ?? stored ?? {
      status: c.id === "meta" ? "GATED" : "NOT_CONNECTED",
      detail: c.id === "meta"
        ? "Publikacja wyłącznie ręczna Osy; zero bot automatyzacji Meta"
        : "Niepodpięte — kliknij Podłącz",
      source: "brak sygnału w bazie embedded",
      updatedAt: now,
    };
    return {
      id: c.id, name: c.name, hint: c.hint, method: c.method,
      status: base.status, statusPl: statusPl[base.status],
      detail: base.detail, source: base.source, updatedAt: base.updatedAt,
      dev: `metoda=${c.method} · sesja QR ważna 10 min · token nigdy w QR (szyfrowany RSA-OAEP-256 jak parowanie v7) · OAuth live GATED`,
    };
  });
  return {
    cards,
    receipts: s.receipts.slice(-20).reverse().map((r) => ({ ...r, signature: r.signature ?? "" })),
    pendingGates: Object.values(s.pendingGates)
      .filter((g) => g.status === "pending" && Date.parse(g.expiresAt) > Date.now())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    generatedAt: now,
  };
}


type AgentStep = { label: string; status: string; detail: string; at: string };
const agentGateOut = z.object({
  gateId: z.string(), cardId: z.string(), cardName: z.string(),
  status: z.string(), statusPl: z.string(), detail: z.string(),
  steps: z.array(z.object({
    label: z.string(), status: z.string(), detail: z.string(), at: z.string(),
  })),
  receiptHash: z.string(), signature: z.string(), keyFingerprint: z.string(),
  at: z.string(),
});
function agentResult(
  gate: PendingGate, status: string, detail: string,
  steps: AgentStep[], receipt: ConnectReceipt, keyFingerprint = "",
) {
  const statusPl: Record<string, string> = {
    CONNECTED: "POŁĄCZONE", NOT_CONNECTED: "NIE", GATED: "GATED",
    UNKNOWN: "UNKNOWN", PENDING: "CZEKA NA SKAN",
  };
  return {
    gateId: gate.gateId, cardId: gate.cardId, cardName: gate.cardName,
    status, statusPl: statusPl[status] ?? status, detail, steps,
    receiptHash: receipt.hash, signature: receipt.signature ?? "",
    keyFingerprint, at: new Date().toISOString(),
  };
}

export function connectGateActions() {
  return {
    connectGateState: defineAction({
      description: "OSA CONNECT GATE: karty podpinek (GitHub, Google, Meta, ElevenLabs/Eve, Shopify, MCP NeurOSA/Gate/CodeSpace, Solana, webhooki) ze statusem ze źródłem i czasem. Zero fikcyjnych POŁĄCZONE.",
      request: z.object({}),
      response: stateOut,
      async handler(ctx: Ctx) { return buildState(ctx); },
    }),
    connectGateConnect: defineAction({
      description: "Start podpinki jednym klikiem za bramką człowieka: tworzy sesję QR/login z jednorazowym kodem ważnym 10 min (QR niesie tylko adres+kod, token szyfrowany osobno) i receipt podpinki. OAuth live GATED — sesja uczciwie PENDING/GATED, nie POŁĄCZONE.",
      request: z.object({ id: cardIdEnum, gateApproved: z.literal(true) }),
      response: z.object({
        cardId: z.string(), method: z.string(), status: z.string(),
        qrPayload: z.string(), code: z.string(), expiresAt: z.string(),
        steps: z.array(z.string()), receiptHash: z.string(),
      }),
      async handler(ctx: Ctx, args: { id: ConnectCardId }) {
        requireOwner(ctx);
        const card = CONNECT_CARDS.find((c) => c.id === args.id)!;
        const s = await loadState(ctx);
        const code = String(Math.floor(100000 + Math.random() * 900000));
        const expiresAt = Date.now() + SESSION_TTL_MS;
        s.sessions[args.id] = { codeHash: await sha256Hex(code), expiresAt, method: card.method };
        s.cards[args.id] = {
          status: card.method === "login" ? "GATED" : "PENDING",
          detail: card.method === "login"
            ? "Login OAuth live GATED za bramką Osy — sesja przygotowana, nic nie wysłano"
            : "Zeskanuj kod QR drugim urządzeniem — ważny 10 minut",
          source: "connect_gate_v1 (sesja lokalna)",
          updatedAt: new Date().toISOString(),
        };
        const receipt = await addReceipt(s, args.id, "connect-start", s.cards[args.id]!.status);
        await saveState(ctx, s);
        return {
          cardId: args.id, method: card.method, status: s.cards[args.id]!.status,
          qrPayload: `osaproof://connect?card=${args.id}&code=${code}&exp=${expiresAt}`,
          code, expiresAt: new Date(expiresAt).toISOString(),
          steps: card.method === "qr"
            ? ["Zeskanuj kod QR", "Potwierdź na drugim urządzeniu", "Test połączenia zrobi się sam", "Receipt podpinki zapisany"]
            : ["Kliknij Podłącz", "Zaloguj się u dostawcy (OAuth live GATED)", "Test połączenia zrobi się sam", "Receipt podpinki zapisany"],
          receiptHash: receipt.hash,
        };
      },
    }),
    connectGateTest: defineAction({
      description: "Test podpinki z prawdziwych sygnałów lokalnej bazy (cache GitHub, anchory, pluginy, token MCP). Brak sygnału = UNKNOWN/GATED z powodem, nigdy fikcyjne POŁĄCZONE. Zapisuje receipt testu.",
      request: z.object({ id: cardIdEnum, gateApproved: z.literal(true) }),
      response: z.object({
        cardId: z.string(), status: z.string(), statusPl: z.string(),
        detail: z.string(), source: z.string(), at: z.string(), receiptHash: z.string(),
      }),
      async handler(ctx: Ctx, args: { id: ConnectCardId }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        const derived = await derivedSignals(ctx);
        const live = derived[args.id];
        const result: CardState = live ?? {
          status: args.id === "meta" ? "GATED" : "UNKNOWN",
          detail: args.id === "meta"
            ? "Meta: tylko ręczna publikacja Osy, test automatyzacji celowo GATED"
            : "Brak żywego sygnału w bazie — najpierw Podłącz (QR/login)",
          source: "test lokalny connect_gate_v1",
          updatedAt: new Date().toISOString(),
        };
        s.cards[args.id] = result;
        const receipt = await addReceipt(s, args.id, "test", result.status);
        await saveState(ctx, s);
        const statusPl: Record<string, string> = { CONNECTED: "POŁĄCZONE", NOT_CONNECTED: "NIE", GATED: "GATED", UNKNOWN: "UNKNOWN", PENDING: "CZEKA NA SKAN" };
        return { cardId: args.id, status: result.status, statusPl: statusPl[result.status], detail: result.detail, source: result.source, at: result.updatedAt, receiptHash: receipt.hash };
      },
    }),
    connectGateDisconnect: defineAction({
      description: "Odłączenie podpinki za bramką człowieka: kasuje sesję i status lokalny, zapisuje receipt. Nie kasuje danych usługi.",
      request: z.object({ id: cardIdEnum, gateApproved: z.literal(true) }),
      response: z.object({ cardId: z.string(), status: z.string(), receiptHash: z.string() }),
      async handler(ctx: Ctx, args: { id: ConnectCardId }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        delete s.sessions[args.id];
        s.cards[args.id] = { status: "NOT_CONNECTED", detail: "Odłączone przez Osę", source: "connect_gate_v1", updatedAt: new Date().toISOString() };
        const receipt = await addReceipt(s, args.id, "disconnect", "NOT_CONNECTED");
        await saveState(ctx, s);
        return { cardId: args.id, status: "NOT_CONNECTED", receiptHash: receipt.hash };
      },
    }),
    connectGateQr: defineAction({
      description: "Generator QR podpinki lokalnie w apce: payload osaproof://connect z adresem karty i jednorazowym kodem ważnym 10 min. Token nigdy w QR. Globalny generator WWW przygotowany do deployu na Vercel — deploy GATED za bramką Osy.",
      request: z.object({ id: cardIdEnum, gateApproved: z.literal(true) }),
      response: z.object({
        cardId: z.string(), qrPayload: z.string(), code: z.string(),
        expiresAt: z.string(), note: z.string(),
      }),
      async handler(ctx: Ctx, args: { id: ConnectCardId }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        const code = String(Math.floor(100000 + Math.random() * 900000));
        const expiresAt = Date.now() + SESSION_TTL_MS;
        s.sessions[args.id] = { codeHash: await sha256Hex(code), expiresAt, method: "qr" };
        await saveState(ctx, s);
        return {
          cardId: args.id,
          qrPayload: `osaproof://connect?card=${args.id}&code=${code}&exp=${expiresAt}`,
          code, expiresAt: new Date(expiresAt).toISOString(),
          note: "QR niesie tylko kartę+jednorazowy kod; token szyfrowany RSA-OAEP-256 jak parowanie MCP v7. Generator WWW: paczka osa-connect-qr gotowa, deploy Vercel GATED.",
        };
      },
    }),
    // --- v35: przepływ „Polecenie dla agenta” (rozkaz Osy 25.12.2026
    // 15:54 CET). Karta → ludzkie polecenie PL (nie surowy JSON) →
    // czat agenta → karta Gate 0 Zatwierdzam/Odrzucam → kroki z
    // postępem, pieczęć Ed25519, test, receipt. Sekret nigdy w
    // poleceniu/czacie/logach; surowy JSON tylko „dla deva”.
    connectGateAgentCommand: defineAction({
      description: "Polecenie dla agenta ludzkim językiem PL dla karty Podpinki + pending Gate 0 do czatu. Zwraca gotowe polecenie bez JSON i bez sekretów; nic nie wykonuje przed zatwierdzeniem w czacie. Owner-only.",
      request: z.object({ id: cardIdEnum }),
      response: z.object({
        gateId: z.string(), cardId: z.string(), cardName: z.string(),
        command: z.string(), question: z.string(), expiresAt: z.string(),
        receiptHash: z.string(), devNote: z.string(),
      }),
      async handler(ctx: Ctx, args: { id: ConnectCardId }) {
        requireOwner(ctx);
        const card = CONNECT_CARDS.find((c) => c.id === args.id)!;
        const s = await loadState(ctx);
        const gateId = `cg-gate-${crypto.randomUUID().slice(0, 8)}`;
        const command = humanCommand(card);
        const question = `Czy zatwierdzasz podpinkę ${card.name}?`;
        const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
        s.pendingGates[gateId] = {
          gateId, cardId: card.id, cardName: card.name, command, question,
          createdAt: new Date().toISOString(), expiresAt, status: "pending",
        };
        const receipt = await addReceipt(s, card.id, "agent-command", "PENDING_GATE0");
        const seal = await sealHash(ctx, receipt.hash);
        receipt.signature = seal.signature;
        await saveState(ctx, s);
        return {
          gateId, cardId: card.id, cardName: card.name, command, question,
          expiresAt, receiptHash: receipt.hash,
          devNote: "Surowy JSON parowania tylko w sekcji „dla deva” na karcie Podpinki — nigdy jako polecenie.",
        };
      },
    }),
    connectGateAgentApprove: defineAction({
      description: "Gate 0 Zatwierdzam z czatu agenta (gateApproved + owner-only): wykonuje podpinkę krok po kroku — przygotowanie sesji, pieczętowanie kluczy receiptem Ed25519/hash łańcuchowy, test połączenia. POŁĄCZONE tylko po prawdziwym sygnale/2xx, inaczej GATED/UNKNOWN z powodem. Sekret nigdy w outputach.",
      request: z.object({ gateId: z.string().min(1), gateApproved: z.literal(true) }),
      response: agentGateOut,
      async handler(ctx: Ctx, args: { gateId: string }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        const gate = s.pendingGates[args.gateId];
        const now = () => new Date().toISOString();
        if (!gate || gate.status !== "pending" || Date.parse(gate.expiresAt) <= Date.now()) {
          if (gate && gate.status === "pending") {
            gate.status = "expired";
            const r = await addReceipt(s, gate.cardId, "agent-approve", "GATED_EXPIRED");
            r.signature = (await sealHash(ctx, r.hash)).signature;
            await saveState(ctx, s);
            return agentResult(gate, "GATED", "Gate 0 wygasła (10 minut) — kliknij „Polecenie dla agenta” jeszcze raz. Nic nie wykonano.",
              [{ label: "Gate 0", status: "GATED", detail: "Bramka wygasła, stop przed wykonaniem", at: now() }], r);
          }
          throw new Error("GATED: brak oczekującej bramki Gate 0 o tym id (już rozstrzygnięta albo nie istnieje) — nic nie wykonano.");
        }
        const card = CONNECT_CARDS.find((c) => c.id === gate.cardId)!;
        const steps: AgentStep[] = [];
        // 1) Przygotowanie sesji: jednorazowy kod tylko jako hash,
        // wartość kodu nie wraca do czatu (QR/kod = sekcja „dla deva”).
        const code = String(Math.floor(100000 + Math.random() * 900000));
        s.sessions[card.id] = {
          codeHash: await sha256Hex(code),
          expiresAt: Date.now() + SESSION_TTL_MS, method: card.method,
        };
        steps.push({ label: "Przygotowanie sesji", status: "DONE",
          detail: `Sesja ${card.name} przygotowana na 10 minut (kod tylko jako hash, poza czatem)`, at: now() });
        // 2) Test prawdziwego sygnału PRZED werdyktem statusu.
        const derived = await derivedSignals(ctx);
        const live = derived[card.id];
        const result: CardState = live?.status === "CONNECTED" ? live : {
          status: card.id === "meta" || card.method === "login" || card.method === "token" ? "GATED" : "UNKNOWN",
          detail: card.id === "meta"
            ? "Meta: publikacja wyłącznie ręczna Osy, zero bot automatyzacji — podpinka celowo GATED"
            : card.method === "login"
              ? `Sesja gotowa, ale logowanie OAuth live ${card.name} jest GATED za bramką Osy — brak sygnału 2xx, więc nie POŁĄCZONE`
              : card.method === "token"
                ? `Sesja gotowa; token ${card.name} wkleja tylko Osa w apce (pole hasła na karcie), potem test API — bez 2xx nie POŁĄCZONE`
                : `Sesja gotowa; zeskanuj kod QR na karcie ${card.name} w Podpinkach — bez skanu/sygnału status UNKNOWN, nie POŁĄCZONE`,
          source: live?.source ?? "test agenta connect_gate_v1 (brak żywego sygnału)",
          updatedAt: now(),
        };
        // 3) Receipt łańcuchowy + pieczęć Ed25519 nad jego hashem.
        s.cards[card.id] = result;
        gate.status = "approved";
        const receipt = await addReceipt(s, card.id, "agent-approve", result.status);
        const seal = await sealHash(ctx, receipt.hash);
        receipt.signature = seal.signature;
        steps.push({ label: "Pieczętowanie kluczy", status: "DONE",
          detail: `Receipt #${receipt.hash.slice(0, 12)} podpisany Ed25519 (klucz ${seal.fingerprint}), hash łańcuchowy zapisany; sekret poza czatem i logami`, at: now() });
        steps.push({ label: "Test połączenia", status: result.status,
          detail: `${result.detail} Źródło: ${result.source}.`, at: now() });
        await saveState(ctx, s);
        return agentResult(gate, result.status, result.detail, steps, receipt, seal.fingerprint);
      },
    }),
    connectGateAgentReject: defineAction({
      description: "Gate 0 Odrzucam z czatu agenta (gateApproved + owner-only): twardy stop, nic nie wykonuje, zapisuje receipt odrzucenia podpisany Ed25519.",
      request: z.object({ gateId: z.string().min(1), gateApproved: z.literal(true) }),
      response: agentGateOut,
      async handler(ctx: Ctx, args: { gateId: string }) {
        requireOwner(ctx);
        const s = await loadState(ctx);
        const gate = s.pendingGates[args.gateId];
        if (!gate || gate.status !== "pending")
          throw new Error("GATED: brak oczekującej bramki Gate 0 o tym id — nic nie wykonano.");
        gate.status = "rejected";
        const receipt = await addReceipt(s, gate.cardId, "agent-reject", "REJECTED");
        const seal = await sealHash(ctx, receipt.hash);
        receipt.signature = seal.signature;
        await saveState(ctx, s);
        const cur = s.cards[gate.cardId]?.status ?? "NOT_CONNECTED";
        return agentResult(gate, cur,
          `Odrzuciłeś podpinkę ${gate.cardName} w Gate 0 — stop, agent nic nie wykonał. Receipt odrzucenia zapisany.`,
          [{ label: "Gate 0 — odrzucone", status: "STOP", detail: "Stop przed przygotowaniem sesji; zero zmian w usłudze", at: new Date().toISOString() }],
          receipt, seal.fingerprint);
      },
    }),

  };
}
