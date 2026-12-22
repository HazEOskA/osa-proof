// OSA Order Agent Templates v1 — mission tests.
// Pure engine tests (no network/LLM). Executors are test doubles and are
// labeled as such; gated real executors (Sandbox, NeurOSA MCP) must surface
// as BLOCKED. Run: bun scripts/test-order.ts
import {
  assembleOrder, canAccessMemory, canAccessProject, canPerform, chainEdges,
  changeModel, exportTemplate, grantPermission, importTemplate, instantiate,
  OrderRunController, runOrderMission, validateAgentDNA, verifyReceiptChain,
  type AgentDNA, type OrderMember,
} from "../shared/agent-dna";
import {
  EXAMPLE_MISSION_TEMPLATE_IDS, ORDER_AGENTS, ORDER_ECOSYSTEM, ORDER_SERVICES,
  ORDER_TEMPLATES, templateById,
} from "../client/src/order/templates";

let pass = 0, fail = 0;
const failures: string[] = [];
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
async function check(id: string, fn: () => Promise<string> | string) {
  try {
    const evidence = await fn();
    pass++; console.log(`PASS ${id} ${evidence}`);
  } catch (e) {
    fail++; const m = e instanceof Error ? e.message : String(e);
    failures.push(`${id}: ${m}`); console.log(`FAIL ${id} ${m}`);
  }
}

const member = (id: string): OrderMember => {
  const dna = templateById(id)!;
  return { dna, instance: instantiate(dna) };
};
/** Human grants every required permission (the only legal path). */
function grantAll(m: OrderMember): OrderMember {
  let inst = m.instance;
  for (const p of m.dna.required_permissions) {
    const r = grantPermission(inst, m.dna, p, { type: "human" });
    assert(r.decision.ok, `grant ${p}: ${r.decision.reason}`);
    inst = r.instance;
  }
  return { dna: m.dna, instance: inst };
}
const echoExecutor = async (stage: any, input: unknown) =>
  ({ stage: stage.template_id, artifact: stage.produces[0] ?? "out", from: input });

await check("O01 roster: 11 templates, classification 4/5/2, all valid DNA", () => {
  assert(ORDER_TEMPLATES.length === 11, `count=${ORDER_TEMPLATES.length}`);
  assert(ORDER_AGENTS.length === 4 && ORDER_SERVICES.length === 5 && ORDER_ECOSYSTEM.length === 2,
    `agents=${ORDER_AGENTS.length} services=${ORDER_SERVICES.length} eco=${ORDER_ECOSYSTEM.length}`);
  for (const t of ORDER_TEMPLATES) {
    const v = validateAgentDNA(t);
    assert(v.ok, `${t.template_id}: ${v.errors.join("; ")}`);
    assert(t.avatar.graphic_slot.startsWith("order/") && t.avatar.graphic_provided === true,
      `${t.template_id}: original graphic provided by Osa`);
    if (t.kind === "SERVICE") assert(t.adapter === true, `${t.template_id} adapter`);
    if (t.kind === "IDENTITY_SYSTEM") assert(t.executor_ref === null, `${t.template_id} non-executable`);
  }
  return ORDER_TEMPLATES.map((t) => t.template_id).join(",");
});

await check("O02 instantiate all executable; ecosystem refused; zero grants", () => {
  for (const t of ORDER_TEMPLATES) {
    if (t.kind === "IDENTITY_SYSTEM") {
      let threw = false;
      try { instantiate(t); } catch { threw = true; }
      assert(threw, `${t.template_id} must not instantiate`);
    } else {
      const inst = instantiate(t);
      assert(inst.grants.length === 0, `${t.template_id} starts with grants`);
      assert(inst.template_id === t.template_id && inst.identity_id !== inst.instance_id, "identity");
    }
  }
  return "9 instances, 2 ecosystem refused, all grants=[]";
});

await check("O03 unique identity: 200 instances of same template, no collisions", () => {
  const ids = new Set<string>(), identities = new Set<string>(), ns = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const inst = instantiate(templateById("osa-ghost")!);
    ids.add(inst.instance_id); identities.add(inst.identity_id); ns.add(inst.memory_namespace);
  }
  assert(ids.size === 200 && identities.size === 200 && ns.size === 200,
    `${ids.size}/${identities.size}/${ns.size}`);
  return "200/200 unique instance+identity+namespace";
});

await check("O04 model change keeps identity, grants, namespace", () => {
  const m = grantAll(member("osa"));
  const next = changeModel(m.instance, "model:other-v2");
  assert(next.identity_id === m.instance.identity_id, "identity changed");
  assert(next.instance_id === m.instance.instance_id, "instance changed");
  assert(next.memory_namespace === m.instance.memory_namespace, "namespace changed");
  assert(next.grants.length === m.instance.grants.length, "grants lost");
  assert(next.model_ref === "model:other-v2" && next.model_history.length === 2, "history");
  return `identity stable across model swap, history=${next.model_history.length}`;
});

await check("O05 authorization: no grant = DENIED; agent self-grant = DENIED; forbidden wins", () => {
  const m = member("osa-ghost");
  assert(!canPerform(m.instance, m.dna, "termux:run").ok, "performed without grant");
  const self = grantPermission(m.instance, m.dna, "termux:run", { type: "AGENT", instance_id: m.instance.instance_id });
  assert(!self.decision.ok && self.instance.grants.length === 0, "agent expanded own permissions");
  const other = grantPermission(m.instance, m.dna, "termux:run", { type: "AGENT", instance_id: "inst_someone-else" });
  assert(!other.decision.ok, "agent granted another agent");
  const forb = grantPermission(m.instance, m.dna, "git:merge-main", { type: "human" });
  assert(!forb.decision.ok, "human granted forbidden action");
  const ok = grantPermission(m.instance, m.dna, "termux:run", { type: "human" });
  assert(ok.decision.ok && canPerform(ok.instance, m.dna, "termux:run").ok, "human grant failed");
  return "template≠authorization enforced";
});

await check("O06 isolation: memory namespace + project scope (logical)", () => {
  const a = member("osa"), b = member("hermes");
  assert(canAccessMemory(a.instance, a.dna, a.instance.memory_namespace, "write").ok, "own ns denied");
  assert(!canAccessMemory(a.instance, a.dna, b.instance.memory_namespace, "read").ok, "foreign ns read");
  assert(!canAccessMemory(a.instance, a.dna, b.instance.memory_namespace, "write").ok, "foreign ns write");
  assert(canAccessProject(a.instance, "osa").ok, "own project denied");
  assert(!canAccessProject(a.instance, "other-project").ok, "foreign project allowed");
  const wild = instantiate(a.dna, { projectScope: ["*"] });
  assert(!canAccessProject(wild, "anything").ok, "wildcard scope without grant allowed");
  return "logical isolation holds (not tenant isolation)";
});

await check("O07 graph validation: cycle / branch / disconnect / ecosystem stage rejected", () => {
  const [a, b, c] = [member("osa"), member("osa-ghost"), member("hermes")];
  const cycle = assembleOrder([a, b], [
    { from: a.instance.instance_id, to: b.instance.instance_id },
    { from: b.instance.instance_id, to: a.instance.instance_id },
  ]);
  assert(!cycle.ok, "cycle accepted");
  const branch = assembleOrder([a, b, c], [
    { from: a.instance.instance_id, to: b.instance.instance_id },
    { from: a.instance.instance_id, to: c.instance.instance_id },
  ]);
  assert(!branch.ok, "branch accepted");
  const disconnected = assembleOrder([a, b, c], chainEdges([a, b]));
  assert(!disconnected.ok, "disconnected accepted");
  const ecoDna = templateById("zakon-osa")!;
  const ecoMember: OrderMember = {
    dna: ecoDna,
    instance: { ...a.instance, instance_id: "inst_eco", template_id: ecoDna.template_id },
  };
  assert(!assembleOrder([ecoMember], []).ok, "ecosystem stage accepted");
  const good = assembleOrder([a, b, c], chainEdges([a, b, c]));
  assert(good.ok && good.stages.map((s) => s.template_id).join(">") === "osa>osa-ghost>hermes",
    `linear order: ${good.errors.join(";")}`);
  return "cycle/branch/disconnect/ecosystem rejected, linear chain ok";
});

await check("O08 handoff contract mismatch rejected", () => {
  const proof = member("osa-proof"), osa = member("osa"); // receipt -> goal? osa consumes goal only
  const r = assembleOrder([proof, osa], chainEdges([proof, osa]));
  assert(!r.ok && r.errors.some((e) => e.includes("artifact")), JSON.stringify(r.errors));
  return r.errors.join("; ");
});

await check("O09 example mission honest BLOCKED at gated Sandbox (real templates)", async () => {
  const members = EXAMPLE_MISSION_TEMPLATE_IDS.map((id) => grantAll(member(id)));
  const order = assembleOrder(members, chainEdges(members));
  assert(order.ok, order.errors.join("; "));
  const sandbox = order.stages.find((s) => s.template_id === "sandbox")!;
  assert(sandbox.status === "BLOCKED", "sandbox not BLOCKED");
  const run = await runOrderMission(order, members, { goal: "test" },
    { gateApproved: () => true, execute: echoExecutor });
  assert(run.status === "BLOCKED" && run.stopped_at === sandbox.index, JSON.stringify(run.status));
  assert(run.receipts.length === sandbox.index, `receipts before block=${run.receipts.length}`);
  const v = await verifyReceiptChain(run.receipts);
  assert(v.ok, v.reason);
  return `BLOCKED at stage ${sandbox.index} sandbox, ${run.receipts.length} receipts verified`;
});

await check("O10 full mission DONE with labeled sandbox executor double + receipt chain", async () => {
  // Test double ONLY: clone sandbox template with an available executor to
  // prove engine end-to-end. Real template stays gated (O09).
  const members = EXAMPLE_MISSION_TEMPLATE_IDS.map((id) => {
    const m = member(id);
    const dna: AgentDNA = id === "sandbox"
      ? { ...m.dna, executor_availability: "available" } : m.dna;
    return grantAll({ dna, instance: m.instance });
  });
  const order = assembleOrder(members, chainEdges(members));
  assert(order.ok && order.stages.every((s) => s.status === "READY"), order.errors.join("; "));
  let gates = 0;
  const run = await runOrderMission(order, members, { goal: "ship" }, {
    gateApproved: () => { gates++; return true; },
    execute: echoExecutor,
  });
  assert(run.status === "DONE", `${run.status} ${run.reason}`);
  assert(gates === 7, `gate calls=${gates} (every stage)`);
  assert(run.receipts.length === 7, `receipts=${run.receipts.length}`);
  assert(run.outputs.length === 7 && (run.outputs[6] as any).stage === "guardian", "handoff chain");
  const v = await verifyReceiptChain(run.receipts);
  assert(v.ok, v.reason);
  return `DONE 7 stages, 7 gates, chain: ${run.receipts[6].receipt_hash.slice(0, 12)}…`;
});

await check("O11 receipt tamper detected by independent verification", async () => {
  const members = [grantAll(member("osa")), grantAll(member("osa-ghost"))];
  const order = assembleOrder(members, chainEdges(members));
  const run = await runOrderMission(order, members, { goal: "x" },
    { gateApproved: () => true, execute: echoExecutor });
  assert(run.status === "DONE", run.reason);
  const tampered = structuredClone(run.receipts);
  tampered[0].output_hash = "0".repeat(64);
  const v = await verifyReceiptChain(tampered);
  assert(!v.ok, "tamper not detected");
  return v.reason;
});

await check("O12 Human Gate refusal + missing grant = DENIED, zero execution", async () => {
  let executed = 0;
  const exec = async (s: any, i: unknown) => { executed++; return echoExecutor(s, i); };
  const granted = [grantAll(member("osa"))];
  const r1 = await runOrderMission(assembleOrder(granted, []), granted, {},
    { gateApproved: () => false, execute: exec });
  assert(r1.status === "DENIED" && executed === 0 && r1.receipts.length === 0, JSON.stringify(r1.status));
  const ungranted = [member("osa")]; // template ≠ authorization
  const r2 = await runOrderMission(assembleOrder(ungranted, []), ungranted, {},
    { gateApproved: () => true, execute: exec });
  assert(r2.status === "DENIED" && executed === 0, JSON.stringify(r2));
  return "gate refusal and missing grant both halt before execute";
});

await check("O13 STOP halts mid-mission, receipts only for completed stages", async () => {
  const members = ["osa", "osa-ghost", "hermes"].map((id) => grantAll(member(id)));
  const order = assembleOrder(members, chainEdges(members));
  const controller = new OrderRunController();
  const run = await runOrderMission(order, members, { goal: "x" }, {
    gateApproved: () => true,
    controller,
    execute: async (stage, input) => {
      const out = await echoExecutor(stage, input);
      if (stage.index === 0) controller.stop();
      return out;
    },
  });
  assert(run.status === "STOPPED" && run.stopped_at === 1, JSON.stringify(run.status));
  assert(run.receipts.length === 1, `receipts=${run.receipts.length}`);
  return "STOPPED at stage 1, 1 receipt";
});

await check("O14 unavailable executor in runtime = BLOCKED stage", () => {
  const members = [member("osa-ghost")];
  const order = assembleOrder(members, [], { availableExecutors: new Set(["actions:sendMessage"]) });
  assert(order.ok && order.stages[0].status === "BLOCKED", JSON.stringify(order.stages[0]));
  return order.stages[0].blocked_reason!;
});

await check("O15 export/import roundtrip all 11; secrets + bad version rejected", () => {
  for (const t of ORDER_TEMPLATES) {
    const json = exportTemplate(t);
    assert(!/secret|token|api[_-]?key/i.test(json.replace(/secrets:expose/g, "")), `${t.template_id} export leaks secret field`);
    const back = importTemplate(json);
    assert(back.template_id === t.template_id && back.version === t.version, `${t.template_id} roundtrip`);
  }
  const poisoned = JSON.parse(exportTemplate(templateById("osa")!));
  poisoned.template.api_key = "sk-live-xxx";
  let threw = false;
  try { importTemplate(JSON.stringify(poisoned)); } catch { threw = true; }
  assert(threw, "secret field import accepted");
  const nested = JSON.parse(exportTemplate(templateById("osa")!));
  nested.template.memory_policy.token = "abc";
  threw = false;
  try { importTemplate(JSON.stringify(nested)); } catch { threw = true; }
  assert(threw, "nested secret accepted");
  const future = JSON.parse(exportTemplate(templateById("osa")!));
  future.format_version = 99;
  threw = false;
  try { importTemplate(JSON.stringify(future)); } catch { threw = true; }
  assert(threw, "future format_version accepted");
  return "11/11 roundtrip, secret/nested/future rejected";
});

await check("O16 validation regression: broken templates rejected", () => {
  const good = templateById("osa")!;
  const cases: [string, unknown][] = [
    ["missing name", { ...good, name: "" }],
    ["bad version", { ...good, version: "v1" }],
    ["bad kind", { ...good, kind: "robot" }],
    ["ecosystem with executor", { ...templateById("zakon-osa")!, executor_ref: "actions:sendMessage", executor_availability: "available" }],
    ["service without adapter", { ...templateById("osa-proof")!, adapter: false }],
    ["agent approver", { ...good, approval_policy: { ...good.approval_policy, approver: "AGENT" } }],
    ["required∩forbidden", { ...good, forbidden_actions: [...good.forbidden_actions, "chat:send"] }],
    ["secret field", { ...good, client_secret: "x" }],
    ["null", null],
    ["array", []],
  ];
  for (const [name, input] of cases) {
    const v = validateAgentDNA(input);
    assert(!v.ok, `${name} accepted`);
  }
  return `${cases.length}/${cases.length} broken templates rejected`;
});

console.log(`\nORDER TESTS: ${pass} PASS, ${fail} FAIL (${pass + fail} total)`);
if (failures.length) { console.log(failures.join("\n")); process.exit(1); }
