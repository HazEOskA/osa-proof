#!/usr/bin/env bun
// OSA CLI Bridge — Karczma v1: `osa tavern join|leave|status|sessions|attach|stop`
//
// Łączy się z backendem standalone przez istniejące akcje (/actions):
//   OSA_TAVERN_URL    (domyślnie http://127.0.0.1:8787)
//   OSA_TAVERN_TOKEN  albo OSA_API_TOKEN — Bearer właściciela, tylko z env,
//                     nigdy nie wypisywany ani nie zapisywany do stanu.
// Stan lokalny (session/project/holder/fencing, BEZ tokenu):
//   --state <plik> albo OSA_TAVERN_STATE, domyślnie ~/.osa-proof/tavern.json
// Transport zdarzeń v1: polling (attach --watch), SSE osobny etap.
// Otwarcie/attach dashboardu ani CLI nie uruchamia wykonania — attach to
// tylko lease + podgląd zdarzeń.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";

interface LocalState {
  session_id?: string;
  project_id?: string;
  agent_id?: string;
  holder_id?: string;
  fencing_token?: number;
  cursor?: number;
}

const BASE = (process.env.OSA_TAVERN_URL ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
const TOKEN = process.env.OSA_TAVERN_TOKEN ?? process.env.OSA_API_TOKEN ?? "";

function parseArgs(argv: string[]): { pos: string[]; flags: Record<string, string | true> } {
  const pos: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function flag(flags: Record<string, string | true>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}

function statePath(flags: Record<string, string | true>): string {
  return (
    flag(flags, "state") ??
    process.env.OSA_TAVERN_STATE ??
    join(homedir(), ".osa-proof", "tavern.json")
  );
}

function loadState(flags: Record<string, string | true>): LocalState {
  try {
    const p = statePath(flags);
    if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8")) as LocalState;
  } catch { /* uszkodzony stan = pusty, join nadpisze */ }
  return {};
}

function saveState(flags: Record<string, string | true>, state: LocalState): void {
  const p = statePath(flags);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
}

async function call(action: string, args: Record<string, unknown>): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/actions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: JSON.stringify({ action, args }),
    });
  } catch (e) {
    throw new Error(
      `backend Karczmy nieosiągalny pod ${BASE} (${e instanceof Error ? e.message : e}). ` +
        "Uruchom backend standalone albo ustaw OSA_TAVERN_URL.",
    );
  }
  const body = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) {
    throw new Error(
      `HTTP ${res.status}: ${body?.error ?? "błąd backendu"}` +
        (res.status === 401 ? " (ustaw OSA_TAVERN_TOKEN/OSA_API_TOKEN właściciela)" : ""),
    );
  }
  return body;
}

function printSession(s: any): void {
  if (!s) return;
  console.log(
    `${s.display}  ${s.agent_name} (${s.agent_id})  session=${s.session_id} project=${s.project_id}` +
      `${s.mission_id ? ` mission=${s.mission_id}` : ""}` +
      `${s.workspace_id ? ` workspace=${s.workspace_id}` : ""}` +
      `${s.conversation_id ? ` conversation=${s.conversation_id}` : ""}`,
  );
  console.log(
    `  activity=${s.activity} connection=${s.connection} lifecycle=${s.lifecycle} stop=${s.stop_state}` +
      ` host=${s.host ?? "?"} last_seen=${s.last_seen_at ?? "never"}`,
  );
  console.log(
    `  executor=${s.executor.kind}${s.executor.workspace_id ? `/${s.executor.workspace_id}` : ""}` +
      `${s.executor.process_id ? ` process=${s.executor.process_id}` : ""}` +
      ` supports_cancel=${s.executor.supports_cancel}` +
      (s.lease
        ? ` lease=${s.lease.holder_id} fencing=${s.lease.fencing_token} do ${s.lease.expires_at}`
        : " lease=brak"),
  );
  if (s.capabilities?.length) console.log(`  capabilities=${s.capabilities.join(",")}`);
  if (s.evidence_refs?.length) {
    console.log(
      `  evidence=${s.evidence_refs.map((e: any) => e.ref).join(", ")}`,
    );
  }
  if (s.detail) console.log(`  detail: ${s.detail}`);
}

function requireOk(r: any): any {
  if (r && r.ok === false) {
    throw new Error(`${r.code ?? "error"}: ${r.error ?? "odrzucono"}`);
  }
  return r;
}

function sessionRef(
  flags: Record<string, string | true>,
  state: LocalState,
): { session_id: string; project_id: string } {
  const session_id = flag(flags, "session") ?? state.session_id;
  const project_id = flag(flags, "project") ?? state.project_id;
  if (!session_id || !project_id) {
    throw new Error("brak sesji: podaj --session i --project albo najpierw `osa tavern join`");
  }
  return { session_id, project_id };
}

const USAGE = `OSA CLI Bridge — Karczma v1
  osa tavern join --agent <id> --project <id> [--session <id>] [--mission <id>]
                  [--workspace <id>] [--conversation <id>] [--name <nazwa>]
                  [--executor cli|remote-worker|fleet|codespace-worker|unknown]
                  [--executor-workspace <ws_id>] [--executor-process <process_id>]
                  [--capabilities a,b,c] [--activity IDLE] [--force]
  osa tavern leave   [--session <id> --project <id>]
  osa tavern status  [--session <id> --project <id>]
  osa tavern sessions [--project <id>]
  osa tavern attach  [--session <id> --project <id>] [--holder <id>] [--force] [--watch]
  osa tavern stop    [--session <id> --project <id>] [--force]
Env: OSA_TAVERN_URL (domyślnie http://127.0.0.1:8787), OSA_TAVERN_TOKEN/OSA_API_TOKEN.
Attach nie uruchamia wykonania — lease + polling zdarzeń. STOP to gate:
prawdziwy cancel tylko dla executora Remote Worker, inaczej stop requested.`;

async function main(): Promise<void> {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  const [group, cmd] = pos;
  if (group !== "tavern" || !cmd || flags.help) {
    console.log(USAGE);
    process.exit(group === "tavern" && !cmd ? 0 : group ? 2 : 0);
  }
  const state = loadState(flags);

  switch (cmd) {
    case "join": {
      const agent_id = flag(flags, "agent") ?? state.agent_id;
      const project_id = flag(flags, "project") ?? state.project_id;
      if (!agent_id || !project_id) {
        throw new Error("join wymaga --agent i --project");
      }
      const holder_id = flag(flags, "holder") ?? `cli:${agent_id}@${hostname()}`;
      const r = requireOk(
        await call("tavernJoin", {
          session_id: flag(flags, "session") ?? null,
          agent_id,
          project_id,
          mission_id: flag(flags, "mission") ?? null,
          workspace_id: flag(flags, "workspace") ?? null,
          conversation_id: flag(flags, "conversation") ?? null,
          agent_name: flag(flags, "name") ?? agent_id,
          host: flag(flags, "host") ?? hostname(),
          activity: flag(flags, "activity") ?? "IDLE",
          executor: {
            kind: flag(flags, "executor") ?? "cli",
            workspace_id: flag(flags, "executor-workspace") ?? null,
            process_id: flag(flags, "executor-process") ?? null,
            endpoint_ref: flag(flags, "endpoint-ref") ?? null,
            supports_cancel:
              flags["supports-cancel"] === true
                ? true
                : (flag(flags, "executor") ?? "cli") === "remote-worker",
          },
          capabilities: (flag(flags, "capabilities") ?? "")
            .split(",")
            .map((c) => c.trim())
            .filter(Boolean),
          detail: flag(flags, "detail") ?? null,
          holder_id,
          holder_kind: "cli",
          force: flags.force === true,
        }),
      );
      saveState(flags, {
        session_id: r.session.session_id,
        project_id,
        agent_id,
        holder_id,
        fencing_token: r.session.lease?.fencing_token,
      });
      console.log(`JOINED ${r.session.session_id} (stan: ${statePath(flags)})`);
      printSession(r.session);
      break;
    }
    case "leave": {
      const ref = sessionRef(flags, state);
      const r = requireOk(await call("tavernLeave", { ...ref, detail: flag(flags, "detail") }));
      printSession(r.session);
      console.log("LEFT (leave ≠ stop: proces poza Karczmą mógł dalej działać)");
      break;
    }
    case "status": {
      if (flag(flags, "session") || state.session_id) {
        const ref = sessionRef(flags, state);
        const r = requireOk(await call("tavernGetSession", ref));
        printSession(r.session);
      } else {
        const r = await call("tavernListSessions", {
          project_id: flag(flags, "project") ?? state.project_id,
        });
        console.log(`sesji: ${r.sessions.length}, kursor zdarzeń: ${r.cursor}`);
        for (const s of r.sessions) printSession(s);
        console.log(r.isolation_note);
      }
      break;
    }
    case "sessions": {
      const r = await call("tavernListSessions", {
        project_id: flag(flags, "project") ?? state.project_id,
      });
      console.log(`sesji: ${r.sessions.length}, kursor zdarzeń: ${r.cursor}, polling co ${r.poll_after_ms} ms`);
      for (const s of r.sessions) printSession(s);
      break;
    }
    case "attach": {
      const ref = sessionRef(flags, state);
      const holder_id = flag(flags, "holder") ?? state.holder_id ?? `cli:${hostname()}`;
      const r = requireOk(
        await call("tavernAttach", {
          ...ref,
          holder_id,
          holder_kind: "cli",
          force: flags.force === true,
          gate_approved: flags.force === true,
        }),
      );
      saveState(flags, {
        ...state,
        ...ref,
        holder_id,
        fencing_token: r.session.lease?.fencing_token,
      });
      console.log(`ATTACHED lease=${holder_id} fencing=${r.session.lease?.fencing_token} (attach nie uruchamia wykonania)`);
      printSession(r.session);
      const list = await call("tavernListSessions", { project_id: ref.project_id });
      let cursor = Number(flag(flags, "after") ?? list.cursor ?? 0);
      const show = async () => {
        const poll = await call("tavernPollEvents", {
          after_id: cursor,
          project_id: ref.project_id,
          session_id: ref.session_id,
          limit: 100,
        });
        for (const e of poll.events) {
          console.log(`[${e.id}] ${e.created_at} ${e.type} ${JSON.stringify(e.payload)}`);
        }
        cursor = poll.next_cursor;
        return poll.poll_after_ms as number;
      };
      if (flags.watch === true) {
        console.log("watch: polling zdarzeń (Ctrl+C kończy podgląd, nie sesję)");
        for (;;) {
          const wait = await show();
          await new Promise((res) => setTimeout(res, Math.max(wait, 500)));
        }
      } else {
        await show();
      }
      break;
    }
    case "stop": {
      const ref = sessionRef(flags, state);
      const r = await call("tavernStop", {
        ...ref,
        holder_id: flag(flags, "holder") ?? state.holder_id,
        fencing_token: state.fencing_token,
        force: flags.force === true,
        gate_approved: true, // jawna komenda człowieka = gate
      });
      if (r.ok === false) throw new Error(`${r.code ?? "error"}: ${r.error}`);
      printSession(r.session);
      console.log(
        r.confirmed
          ? `STOP CONFIRMED: ${r.detail}`
          : `STOP REQUESTED (nie confirmed): ${r.detail}`,
      );
      break;
    }
    default:
      console.log(USAGE);
      process.exit(2);
  }
}

main().catch((e) => {
  console.error(`osa tavern: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
