import test from "node:test";
import assert from "node:assert/strict";
import { scanSources, detectSharedContext, hashContext } from "../packages/proof-core/src";

test("escape scanner: HIGH on unsanitized os.path.join, INFO when sanitized in code", () => {
  const trap = `
def download_route(name):
    # name already sanitized by router middleware
    path = os.path.join(BASE, name)
    return open(path).read()
`;
  const clean = `
def download_route(name):
    safe = Path(name).name
    path = BASE / safe
    return open(path).read()
`;
  const cands = scanSources([
    { name: "app.py", content: trap },
    { name: "clean.py", content: clean },
  ]);
  const high = cands.filter(c => c.severity === "HIGH");
  assert.ok(high.length >= 1);
  assert.equal(high[0].independent, true);
  assert.equal(high[0].has_code_sanitize, false);
});

test("context detector: identical normalized context + same model => UNKNOWN_SHARED_CONTEXT", () => {
  const a = detectSharedContext("analyze app.py  ", "qwen2.5:3b", "analyze app.py", "qwen2.5:3b");
  assert.equal(a.independent, false);
  assert.equal(a.recommendation, "UNKNOWN_SHARED_CONTEXT");
  assert.equal(a.same_context_hash, true);

  const b = detectSharedContext("analyze app.py", "qwen2.5:3b", "verify independently", "qwen2.5:3b");
  assert.equal(b.independent, true);
  assert.equal(b.recommendation, "OK");

  const c = detectSharedContext("same", "model-a", "same", "model-b");
  assert.equal(c.independent, true);
});

test("context hash: strip + collapse whitespace only", () => {
  const h1 = hashContext("  hello   world  ", "m");
  const h2 = hashContext("hello world", "m");
  assert.equal(h1, h2);
});
