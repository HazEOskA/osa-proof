// Termux na S22 Osy — jedyne operacje hostowe tej przestrzeni.
//
// Kontrakt jest celowo wąski i read-only:
// - termuxProbe: HTTP CONNECT przez runtime proxy Tailscale do hosta
//   telefonu i odczyt bannera SSH (bez logowania),
// - termuxCommand: jedna komenda z twardej allowlisty przez SSH kluczem
//   panelu (para Ed25519 generowana server-side w akcji; prywatny przychodzi
//   wyłącznie tym kontraktem, ląduje w temp 0600 na czas ssh i jest kasowany),
//   tunel przez ten sam proxy (ProxyCommand), bez shella po stronie klienta
//   i bez dowolnych komend — enum w kontrakcie, dokładny string komendy
//   wybiera wyłącznie ten plik. Klucz hatch z hosta agenta tu nie istnieje:
//   probe przeszło 21.12.2026, a whoami padło na braku ~/.ssh/id_ed25519
//   w tym filesystemie — stąd własny klucz panelu.
// Żadnych komend zapisu. Host/user walidowane jeszcze raz tutaj, mimo
// walidacji w akcji, bo handler jest ostatnią bramką przed siecią.
//
// Dlaczego proxy (diagnoza 21.12.2026): sshd na S22 działał (SSHD_OK),
// a panel pokazywał connection refused, bo backend łączył się
// bezpośrednio do adresu 100.x, a zwykła sieć nie sięga tailnetu.
// Runtime proxy Tailscale osiąga telefon: adres bierzemy z env
// HTTPS_PROXY, port podmieniamy na 3130 i wysyłamy HTTP CONNECT
// z Proxy-Authorization z tego URL-a. Sekret z URL-a żyje wyłącznie
// w tym procesie (i w env dziecka ssh/helpera) — nigdy w kliencie,
// logach panelu ani komunikatach błędów.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";

export const TERMUX_COMMANDS = [
  "whoami",
  "uname -a",
  "df -h",
  "free -m",
  "uptime",
  "ps",
] as const;

// Kontrakt musi być samowystarczalny: build wycina samo wywołanie
// definePrivilegedContracts do .generated/privileged.contract.ts,
// więc schematy są inline, bez odwołań do stałych z tego pliku.
export const privileged = definePrivilegedContracts({
  termuxProbe: {
    request: z.object({
      host: z
        .string()
        .trim()
        .min(1)
        .max(253)
        .regex(/^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/, "Nieprawidłowy host."),
      port: z.number().int().min(1).max(65535),
    }),
    response: z.object({
      ok: z.boolean(),
      banner: z.string().nullable(),
      error: z.string().nullable(),
      durationMs: z.number(),
    }),
    timeoutMs: 20000,
  },
  termuxCommand: {
    request: z.object({
      host: z
        .string()
        .trim()
        .min(1)
        .max(253)
        .regex(/^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/, "Nieprawidłowy host."),
      port: z.number().int().min(1).max(65535),
      user: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[A-Za-z0-9._-]+$/, "Nieprawidłowy użytkownik SSH."),
      command: z.enum(["whoami", "uname -a", "df -h", "free -m", "uptime", "ps"]),
      // Sekret server-side z settings akcji; nigdy klient, log ani błąd.
      privateKeyPem: z.string().min(1).max(4096),
    }),
    response: z.object({
      ok: z.boolean(),
      exitCode: z.number().nullable(),
      stdout: z.string(),
      stderr: z.string(),
      error: z.string().nullable(),
      durationMs: z.number(),
    }),
    timeoutMs: 40000,
  },
});

const PROBE_TIMEOUT_MS = 8000;
const BANNER_WAIT_MS = 3000;
const COMMAND_TIMEOUT_MS = 20000;
const OUTPUT_CAP = 16000;
// Port runtime proxy Tailscale: ten sam host i poświadczenia co
// HTTPS_PROXY, ale port 3130 zamiast egressowego.
const TAILSCALE_PROXY_PORT = 3130;

type ProxyConfig = {
  host: string;
  port: number;
  authHeader: string | null;
  raw: string;
};

function tailscaleProxy(): ProxyConfig | null {
  const raw =
    process.env.HTTPS_PROXY ??
    process.env.https_proxy ??
    process.env.HTTP_PROXY ??
    process.env.http_proxy ??
    "";
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!url.hostname) return null;
    const user = decodeURIComponent(url.username);
    const pass = decodeURIComponent(url.password);
    const authHeader = user
      ? `Basic ${Buffer.from(`${user}:${pass}`, "utf8").toString("base64")}`
      : null;
    return { host: url.hostname, port: TAILSCALE_PROXY_PORT, authHeader, raw };
  } catch {
    return null;
  }
}

const PROXY_UNAVAILABLE =
  "Proxy Tailscale niedostępne: backend nie ma HTTPS_PROXY runtime'u albo nie dosięga proxy na porcie 3130 — bez proxy adres 100.x telefonu jest nieosiągalny bezpośrednio, sshd może działać.";

function connectRequest(proxy: ProxyConfig, host: string, port: number): string {
  const lines = [
    `CONNECT ${host}:${port} HTTP/1.1`,
    `Host: ${host}:${port}`,
  ];
  if (proxy.authHeader) lines.push(`Proxy-Authorization: ${proxy.authHeader}`);
  return `${lines.join("\r\n")}\r\n\r\n`;
}

type ProbeResult = {
  ok: boolean;
  banner: string | null;
  error: string | null;
  durationMs: number;
};

function probeViaProxy(host: string, port: number): Promise<ProbeResult> {
  const started = Date.now();
  const proxy = tailscaleProxy();
  if (!proxy) {
    return Promise.resolve({
      ok: false,
      banner: null,
      error: PROXY_UNAVAILABLE,
      durationMs: Date.now() - started,
    });
  }
  return new Promise((resolve) => {
    let settled = false;
    // Fazy: łączymy się z proxy -> czekamy na odpowiedź CONNECT ->
    // tunel stoi, czekamy na banner SSH. Komunikat FAIL zależy od fazy.
    let phase: "proxy" | "connect" | "banner" = "proxy";
    let buffer = Buffer.alloc(0);
    let bannerTimer: ReturnType<typeof setTimeout> | undefined;
    const socket: Socket = connect({ host: proxy.host, port: proxy.port });
    const done = (ok: boolean, banner: string | null, error: string | null) => {
      if (settled) return;
      settled = true;
      if (bannerTimer) clearTimeout(bannerTimer);
      socket.destroy();
      resolve({ ok, banner, error, durationMs: Date.now() - started });
    };
    const noBanner = (detail: string) =>
      done(
        false,
        null,
        `Brak bannera SSH: CONNECT przez proxy do ${host}:${port} przeszedł, ale ${detail} — sprawdź, czy sshd w Termuxie działa i słucha na tym porcie.`,
      );
    const judgeBanner = (chunk: Buffer) => {
      const firstLine = chunk.toString("utf8").split(/\r?\n/)[0]?.trim() ?? "";
      if (firstLine.startsWith("SSH-")) {
        done(true, firstLine.slice(0, 200), null);
      } else if (firstLine) {
        done(
          false,
          firstLine.slice(0, 200),
          `Brak bannera SSH: port ${host}:${port} odpowiada przez proxy, ale banner nie jest SSH („${firstLine.slice(0, 80)}") — to może nie być sshd Termuxa.`,
        );
      }
      // Pusty chunk: czekamy dalej, bannerTimer rozstrzygnie.
    };
    socket.setTimeout(PROBE_TIMEOUT_MS);
    socket.once("connect", () => {
      phase = "connect";
      socket.write(connectRequest(proxy, host, port));
    });
    socket.on("data", (chunk: Buffer) => {
      if (phase === "banner") {
        judgeBanner(chunk);
        return;
      }
      buffer = Buffer.concat([buffer, chunk]);
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) {
        if (buffer.length > 16384) {
          done(false, null, "CONNECT przez proxy odrzucony: odpowiedź proxy nie jest HTTP — tunel nie powstał.");
        }
        return;
      }
      const head = buffer.subarray(0, headerEnd).toString("latin1");
      const statusMatch = head.match(/^HTTP\/\d\.\d\s+(\d{3})/);
      const status = statusMatch ? Number(statusMatch[1]) : 0;
      if (status !== 200) {
        done(
          false,
          null,
          `CONNECT przez proxy odrzucony (HTTP ${status || "brak statusu"}) dla ${host}:${port} — proxy nie połączyło do telefonu; sprawdź, czy S22 jest online w Tailscale i sshd działa w Termuxie.`,
        );
        return;
      }
      phase = "banner";
      bannerTimer = setTimeout(
        () => noBanner("sshd nie wysłało bannera w 3 s"),
        BANNER_WAIT_MS,
      );
      const rest = buffer.subarray(headerEnd + 4);
      if (rest.length > 0) judgeBanner(rest);
    });
    socket.once("timeout", () => {
      if (phase === "banner") noBanner("timeout oczekiwania na banner");
      else if (phase === "connect") {
        done(
          false,
          null,
          `CONNECT przez proxy odrzucony: timeout odpowiedzi proxy dla ${host}:${port} — telefon może być offline w Tailscale.`,
        );
      } else done(false, null, PROXY_UNAVAILABLE);
    });
    socket.once("error", (err: NodeJS.ErrnoException) => {
      if (phase === "banner") noBanner(`połączenie padło (${err.code ?? "błąd"}) przed bannerem`);
      else if (phase === "connect") {
        done(
          false,
          null,
          `CONNECT przez proxy odrzucony: proxy zamknęło połączenie bez odpowiedzi dla ${host}:${port} (${err.code ?? err.message}).`,
        );
      } else done(false, null, PROXY_UNAVAILABLE);
    });
    socket.once("close", () => {
      if (settled) return;
      if (phase === "banner") noBanner("połączenie zamknięte przed bannerem");
      else if (phase === "connect") {
        done(
          false,
          null,
          `CONNECT przez proxy odrzucony: proxy zamknęło połączenie bez odpowiedzi dla ${host}:${port}.`,
        );
      } else done(false, null, PROXY_UNAVAILABLE);
    });
  });
}

// Helper ProxyCommand dla ssh: czyta HTTPS_PROXY z env (sekret nie
// występuje w argumentach procesu ani w pliku), robi CONNECT przez
// proxy Tailscale (port 3130) i pompuje stdin/stdout. Porażki oznacza
// markerami OSA_* na stderr, żeby handler rozróżnił przyczynę FAIL.
const PROXY_HELPER_SOURCE = `"use strict";
const net = require("net");
const host = process.argv[2];
const port = process.argv[3];
function fail(code, marker) {
  process.stderr.write(marker + "\\n");
  process.exit(code);
}
const raw =
  process.env.HTTPS_PROXY ||
  process.env.https_proxy ||
  process.env.HTTP_PROXY ||
  process.env.http_proxy ||
  "";
if (!raw || !host || !port) fail(2, "OSA_PROXY_UNAVAILABLE");
let url;
try {
  url = new URL(raw);
} catch {
  fail(2, "OSA_PROXY_UNAVAILABLE");
}
let auth = "";
try {
  const user = decodeURIComponent(url.username || "");
  const pass = decodeURIComponent(url.password || "");
  if (user) {
    auth =
      "Proxy-Authorization: Basic " +
      Buffer.from(user + ":" + pass, "utf8").toString("base64") +
      "\\r\\n";
  }
} catch {
  fail(2, "OSA_PROXY_UNAVAILABLE");
}
const socket = net.connect({ host: url.hostname, port: ${TAILSCALE_PROXY_PORT} });
let tunneled = false;
socket.setTimeout(8000, () => {
  if (!tunneled) fail(2, "OSA_PROXY_UNAVAILABLE");
  socket.destroy();
});
socket.on("error", () => {
  if (!tunneled) fail(2, "OSA_PROXY_UNAVAILABLE");
  process.exit(1);
});
socket.on("connect", () => {
  socket.write(
    "CONNECT " + host + ":" + port + " HTTP/1.1\\r\\n" +
      "Host: " + host + ":" + port + "\\r\\n" +
      auth +
      "\\r\\n",
  );
});
let buffer = Buffer.alloc(0);
socket.on("data", (chunk) => {
  if (tunneled) {
    process.stdout.write(chunk);
    return;
  }
  buffer = Buffer.concat([buffer, chunk]);
  const headerEnd = buffer.indexOf("\\r\\n\\r\\n");
  if (headerEnd === -1) {
    if (buffer.length > 16384) fail(3, "OSA_CONNECT_REJECTED bad-response");
    return;
  }
  const head = buffer.subarray(0, headerEnd).toString("latin1");
  const match = head.match(/^HTTP\\/\\d\\.\\d\\s+(\\d{3})/);
  const status = match ? Number(match[1]) : 0;
  if (status !== 200) fail(3, "OSA_CONNECT_REJECTED " + (status || "bad-response"));
  tunneled = true;
  socket.setTimeout(0);
  const rest = buffer.subarray(headerEnd + 4);
  if (rest.length > 0) process.stdout.write(rest);
  process.stdin.pipe(socket);
});
socket.on("end", () => {
  process.stdout.write("", () => process.exit(0));
});
`;

function runSshCommand(args: {
  host: string;
  port: number;
  user: string;
  command: (typeof TERMUX_COMMANDS)[number];
  privateKeyPem: string;
}): Promise<{
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error: string | null;
  durationMs: number;
}> {
  const started = Date.now();
  const fail = (error: string) =>
    Promise.resolve({
      ok: false,
      exitCode: null,
      stdout: "",
      stderr: "",
      error,
      durationMs: Date.now() - started,
    });
  const proxy = tailscaleProxy();
  if (!proxy) return fail(PROXY_UNAVAILABLE);
  if (!args.privateKeyPem.startsWith("-----BEGIN OPENSSH PRIVATE KEY-----")) {
    return fail(
      "GATED: klucz SSH panelu ma nieprawidłowy format server-side — komendy SSH zablokowane, probe przez proxy dalej działa. Rotacja klucza w panelu generuje nowy.",
    );
  }
  let helperDir: string;
  let keyPath: string;
  try {
    helperDir = mkdtempSync(join(tmpdir(), "osa-termux-proxy-"));
    writeFileSync(join(helperDir, "connect-proxy.cjs"), PROXY_HELPER_SOURCE, {
      mode: 0o600,
    });
    // Klucz prywatny panelu tylko na czas komendy: temp 0600, kasowany
    // razem z katalogiem helpera w done() niezależnie od wyniku.
    keyPath = join(helperDir, "id_ed25519");
    writeFileSync(keyPath, args.privateKeyPem, { mode: 0o600 });
  } catch {
    return fail("Proxy Tailscale niedostępne: backend nie mógł przygotować helpera CONNECT dla ssh.");
  }
  const helperPath = join(helperDir, "connect-proxy.cjs");
  const proxyCommand = `"${process.execPath}" "${helperPath}" %h %p`;
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    const child = spawn(
      "ssh",
      [
        "-p",
        String(args.port),
        "-i",
        keyPath,
        "-o",
        `ProxyCommand=${proxyCommand}`,
        "-o",
        "BatchMode=yes",
        "-o",
        "IdentitiesOnly=yes",
        "-o",
        "ConnectTimeout=10",
        "-o",
        "StrictHostKeyChecking=accept-new",
        "-o",
        "UserKnownHostsFile=/tmp/osa-termux-known_hosts",
        "-o",
        "ServerAliveInterval=5",
        "-o",
        "ServerAliveCountMax=2",
        `${args.user}@${args.host}`,
        args.command,
      ],
      {
        env: {
          PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
          HOME: homedir(),
          // Helper czyta poświadczenia proxy z env; sekret nie trafia
          // do argumentów ssh/helpera, klienta ani logów panelu.
          HTTPS_PROXY: proxy.raw,
          https_proxy: proxy.raw,
        },
      },
    );
    const done = (
      ok: boolean,
      exitCode: number | null,
      error: string | null,
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        rmSync(helperDir, { recursive: true, force: true });
      } catch {
        // Sprzątanie helpera nie może wywrócić wyniku komendy.
      }
      resolve({
        ok,
        exitCode,
        stdout: stdout.slice(0, OUTPUT_CAP),
        // Markery helpera to diagnostyka wewnętrzna — klient widzi
        // wyłącznie przetłumaczoną przyczynę w polu error.
        stderr: stderr
          .replace(/^OSA_(PROXY_UNAVAILABLE|CONNECT_REJECTED).*$/gm, "")
          .trim()
          .slice(0, OUTPUT_CAP),
        error,
        durationMs: Date.now() - started,
      });
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done(false, null, `Timeout komendy SSH (${COMMAND_TIMEOUT_MS / 1000} s) — połączenie ubite.`);
    }, COMMAND_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < OUTPUT_CAP) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < OUTPUT_CAP) stderr += chunk.toString("utf8");
    });
    child.once("error", (err: Error) => {
      done(false, null, `Nie udało się uruchomić klienta ssh na backendzie: ${err.message}`);
    });
    child.once("close", (code: number | null) => {
      if (code === 0) {
        done(true, 0, null);
        return;
      }
      const connectRejected = stderr.match(/OSA_CONNECT_REJECTED\s+(\S+)/);
      const hint = stderr.includes("OSA_PROXY_UNAVAILABLE")
        ? PROXY_UNAVAILABLE
        : connectRejected
          ? `CONNECT przez proxy odrzucony (HTTP ${connectRejected[1]}) dla ${args.host}:${args.port} — proxy nie połączyło do telefonu; sprawdź, czy S22 jest online w Tailscale i sshd działa w Termuxie.`
          : stderr.includes("Permission denied")
            ? "Permission denied: logowanie kluczem panelu odrzucone — dodaj klucz publiczny panelu (osa-proof-termux, sekcja NA S22 W TERMUXIE) do ~/.ssh/authorized_keys w Termuxie i sprawdź usera z `whoami`."
            : stderr.includes("kex_exchange_identification") ||
                stderr.includes("Connection closed") ||
                stderr.includes("banner")
              ? `Brak bannera SSH: tunel przez proxy do ${args.host}:${args.port} powstał, ale sshd nie odpowiedziało bannerem — sprawdź, czy sshd w Termuxie działa.`
              : stderr.includes("timed out") || stderr.includes("Connection timed out")
                ? `Timeout SSH przez proxy do ${args.host}:${args.port} — telefon może być offline w Tailscale.`
                : `ssh zakończył się kodem ${code ?? "?"} — szczegóły w stderr.`;
      done(false, code, hint);
    });
  });
}

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  termuxProbe: (args) => probeViaProxy(args.host, args.port),
  termuxCommand: (args) => runSshCommand(args),
});
