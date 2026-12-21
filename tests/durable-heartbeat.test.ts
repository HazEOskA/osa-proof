import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileDurableJobStore } from "../packages/durable-execution/src";
import { handleScopedDurableRequest } from "../apps/api/src/durable";

const fs = require("node:fs/promises") as typeof import("node:fs/promises");
const scope = { organization_id: "org_heartbeat_test", identity_id: "idn_heartbeat_test", project_id: "osa-proof" };
const input = () => ({
  execution_id: "exec_" + randomUUID(), conversation_id: randomUUID(),
  kind: "model", agent: "jeverson", prompt: "Heartbeat acceptance check", history: [],
});

async function withStoreAndApi(
  fn: (store: FileDurableJobStore, post: () => Promise<{ status: number; code: string | null }>) => Promise<void>,
): Promise<void> {
  const root = await fs.mkdtemp(join(tmpdir(), "osa-heartbeat-"));
  const store = new FileDurableJobStore(root);
  // Real scoped handler and real filesystem. This function-level test does not
  // certify session authentication or invoke a model/worker executor.
  const env = { OSA_DURABLE_DIR: root, VERCEL: "" };
  const server = createServer((req, res) => {
    void handleScopedDurableRequest(req, res, scope, env).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const post = async () => {
    const response = await fetch(url + "/durable/jobs", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input()),
    });
    const body = await response.json() as { code?: string };
    return { status: response.status, code: body.code ?? null };
  };
  try { await fn(store, post); }
  finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await fs.rm(root, { recursive: true, force: true });
  }
}

test("durable heartbeat: a paused real write retains the last healthy publication and accepts a job", { timeout: 10000 }, async t => {
  await withStoreAndApi(async (store, post) => {
    await store.workerHeartbeat();
    assert.equal(await store.workerHealthy(), true);
    const heartbeat = join(store.root, "worker-heartbeat");
    const previous = await fs.readFile(heartbeat, "utf8");
    const originalOpen = fs.open;
    let reached!: () => void, resume!: () => void;
    const paused = new Promise<void>(resolve => { reached = resolve; });
    const released = new Promise<void>(resolve => { resume = resolve; });
    let intercepted = false;
    let publication: Promise<void> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    fs.open = async (...args) => {
      const file = await originalOpen(...args);
      const target = String(args[0]);
      // Control scheduling only: open/write/read/rename remain the real OS
      // operations, with the original code deciding where publication occurs.
      if (!intercepted && (target === heartbeat || target.startsWith(heartbeat + "."))) {
        intercepted = true;
        const write = file.writeFile.bind(file);
        file.writeFile = async (...data) => {
          reached();
          await released;
          return write(...data);
        };
      }
      return file;
    };
    try {
      publication = store.workerHeartbeat();
      await Promise.race([
        paused,
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error("HEARTBEAT_SCHEDULE_POINT_NOT_REACHED")), 2000); }),
      ]);
      if (timer) clearTimeout(timer);
      const visible = await fs.readFile(heartbeat, "utf8");
      const healthy = await store.workerHealthy();
      const response = await post();
      t.diagnostic(JSON.stringify({
        phase: "real-write-paused", visible_bytes: Buffer.byteLength(visible),
        previous_publication_preserved: visible === previous, healthy,
        http_status: response.status, code: response.code, provider_calls: 0,
      }));
      assert.deepEqual(
        { previousPublicationPreserved: visible === previous, healthy, status: response.status, code: response.code },
        { previousPublicationPreserved: true, healthy: true, status: 202, code: null },
      );
    } finally {
      if (timer) clearTimeout(timer);
      resume();
      try { await publication; }
      finally { fs.open = originalOpen; }
    }
    assert.equal(await store.workerHealthy(), true);
  });
});

test("durable heartbeat: missing, expired and invalid publications still reject new jobs", async () => {
  await withStoreAndApi(async (store, post) => {
    const heartbeat = join(store.root, "worker-heartbeat");
    for (const value of [null, String(Date.now() - 20000), "", "invalid"]) {
      if (value !== null) await fs.writeFile(heartbeat, value, { mode: 0o600 });
      assert.equal(await store.workerHealthy(), false);
      assert.deepEqual(await post(), { status: 503, code: "DURABLE_WORKER_UNAVAILABLE" });
    }
  });
});
