// Test transportu RPC Solana Devnet (v18): wybór transportu natywnego,
// fallback fetch, błędy HTTP/RPC i uczciwa klasyfikacja NOT FUNDED.
// Bez sieci i bez telefonu — transport wstrzykiwany mockiem.
import {
  DEVNET_RPC,
  rpcTransportKind,
  setRpcTransport,
  solanaRpc,
  walletFundingState,
} from "../server/src/devnetRpc";

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS ${name}`);
  } else {
    fail++;
    console.log(`FAIL ${name} ${detail}`);
  }
}

// 1. Domyślnie fetch (serwer Node / dev w przeglądarce).
check("default transport = fetch", rpcTransportKind() === "fetch");

// 2. Wstrzyknięty transport natywny (CapacitorHttp w APK) jest używany
//    i dostaje właściwy URL + payload JSON-RPC.
let seenUrl = "";
let seenPayload: unknown = null;
setRpcTransport(async (url, payload) => {
  seenUrl = url;
  seenPayload = payload;
  return { status: 200, body: { jsonrpc: "2.0", id: 1, result: { value: 10_000_000_000 } } };
});
check("native transport registered", rpcTransportKind() === "native");
const bal = (await solanaRpc("getBalance", ["HaFFkGP8DnU1v9Y1YEVKxfzF1T31hcfku7FrxF5vfVfg"])) as {
  value: number;
};
check("native transport result = 10 SOL", bal.value === 10_000_000_000);
check("native transport URL = devnet RPC", seenUrl === DEVNET_RPC, seenUrl);
check(
  "native transport payload JSON-RPC",
  (seenPayload as { method?: string }).method === "getBalance",
);

// 3. HTTP 403 (jak origin https://localhost na publicznym RPC) = błąd
//    z przyczyną, nigdy cichy PASS.
setRpcTransport(async () => ({
  status: 403,
  body: { jsonrpc: "2.0", error: { code: 403, message: "Access forbidden" }, id: 1 },
}));
let err403 = "";
try {
  await solanaRpc("getBalance", ["x"]);
} catch (e) {
  err403 = e instanceof Error ? e.message : String(e);
}
check("HTTP 403 -> error with reason", err403.includes("Access forbidden"), err403);

// 4. Błąd JSON-RPC bez result = błąd.
setRpcTransport(async () => ({
  status: 200,
  body: { jsonrpc: "2.0", error: { code: -32601, message: "Method not found" }, id: 1 },
}));
let errRpc = "";
try {
  await solanaRpc("nope");
} catch (e) {
  errRpc = e instanceof Error ? e.message : String(e);
}
check("RPC error -> error", errRpc.includes("Method not found"), errRpc);

// 5. Reset transportu wraca do fetch.
setRpcTransport(null);
check("transport reset = fetch", rpcTransportKind() === "fetch");

// 6. Klasyfikacja portfela: NOT FUNDED tylko po udanym odczycie salda.
check("funded 10 SOL", walletFundingState(true, 10_000_000_000, 10000) === "FUNDED");
check("not funded 0 SOL read ok", walletFundingState(true, 0, 10000) === "NOT_FUNDED");
check("rpc error -> UNKNOWN not NOT_FUNDED", walletFundingState(false, null, 10000) === "UNKNOWN");
check("null balance -> UNKNOWN", walletFundingState(true, null, 10000) === "UNKNOWN");

console.log(`\ndevnet-rpc: ${pass} PASS, ${fail} FAIL`);
if (fail > 0) process.exit(1);
