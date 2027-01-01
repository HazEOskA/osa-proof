// Start OSA Remote Worker lokalnie: OSA_REMOTE_WORKER_TOKEN=... bun scripts/remote-worker.ts
// Token tylko z env server-side, nigdy w czacie/logach. Domyślnie 127.0.0.1:8790.
import { RemoteWorkerServer } from "../server/sandbox/remote-worker-server";

const token = process.env.OSA_REMOTE_WORKER_TOKEN ?? "";
const baseDir = process.env.OSA_REMOTE_WORKER_DIR ?? "./data/remote-worker";
const port = Number(process.env.OSA_REMOTE_WORKER_PORT ?? 8790);
const server = new RemoteWorkerServer({ token, baseDir });
const bound = await server.listen(port);
console.log(`OSA Remote Worker: http://127.0.0.1:${bound} (auth Bearer, dane: ${baseDir})`);
