"use strict";
// Invoked by the real cross-repo harness with its own synthetic Brain database.
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");

async function testMemoryDashboard({ origin, launchUrl, evidenceDir, secrets }) {
  const { chromium } = require(process.env.OSA_TEST_PLAYWRIGHT_MODULE || "playwright");
  let executablePath = process.env.OSA_TEST_CHROMIUM_PATH, args = [];
  if (process.env.OSA_TEST_CHROMIUM_MODULE) {
    const installed = (await import(pathToFileURL(process.env.OSA_TEST_CHROMIUM_MODULE).href)).default;
    executablePath = await installed.executablePath();
    // Packaged serverless Chromium defaults disable web security. Retain normal
    // Origin/SameSite behavior for a meaningful authentication/CSRF browser test.
    args = installed.args.filter(value => !["--disable-web-security", "--disable-site-isolation-trials", "--allow-running-insecure-content"].includes(value))
      .map(value => value.startsWith("--disable-features=")
        ? "--disable-features=" + value.slice("--disable-features=".length).split(",").filter(feature => !["IsolateOrigins", "site-per-process"].includes(feature)).join(",") : value);
  }
  const browser = await chromium.launch({ executablePath, args, headless: true });
  let page;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
    context.setDefaultTimeout(15000); context.setDefaultNavigationTimeout(20000);
    const external = [], errors = [], leaks = [];
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
      return route.continue();
    });
    page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", req => {
      if (secrets.some(value => [req.url(), req.postData() || "", JSON.stringify(req.headers())].some(item => item.includes(value)))) leaks.push("request");
    });
    assert.equal((await context.request.get(origin + "/api/memory/status")).status(), 403);
    await page.goto(launchUrl, { waitUntil: "domcontentloaded" });
    console.log("UI protected launch consumed");
    await page.getByText("Operator lokalny", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Pamięć", exact: true }).click();
    await page.getByTestId("local-memory-controls").waitFor();
    await page.getByText("Pamięć odpowiada", { exact: true }).waitFor();
    console.log("UI authenticated Memory view ready");
    const cookie = (await context.cookies()).find(item => item.name === "osa_local");
    assert.ok(cookie?.httpOnly); assert.equal(cookie.sameSite, "Strict");
    assert.equal(await page.evaluate(() => document.cookie), "");
    assert.equal((await context.request.get(launchUrl, { maxRedirects: 0 })).status(), 403);
    const marker = "OSA_UI_PROOF_" + randomBytes(12).toString("hex");
    const statement = "OSA_UI_NOTE " + marker + " — synthetic local browser write, not a fact approval.";
    await page.getByLabel("Notatka do pamięci", { exact: true }).fill(statement);
    const writeResponse = page.waitForResponse(response => response.url() === origin + "/api/memory/remember");
    await page.getByRole("button", { name: "Zapisz notatkę w NeurOSA", exact: true }).click();
    const write = await writeResponse;
    assert.equal(write.status(), 200, JSON.stringify({ response: await write.text(), origin: write.request().headers().origin,
      site: write.request().headers()["sec-fetch-site"], cookie_present: Boolean((await write.request().allHeaders()).cookie) }));
    const receipt = await write.json();
    await page.getByTestId("local-memory-saved").filter({ hasText: receipt.document_id }).waitFor();
    console.log("UI canonical note readback verified");
    // Reload removes the note and displayed receipt from React state. Recall
    // below has a new conversation ID and no previous source text in its query.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Pamięć", exact: true }).click();
    await page.getByTestId("local-memory-controls").waitFor();
    assert.equal(await page.getByLabel("Notatka do pamięci", { exact: true }).inputValue(), "");
    await page.getByLabel("Zapytanie HISTORY", { exact: true }).fill("OSA_UI_NOTE");
    const recallResponse = page.waitForResponse(response => response.url() === origin + "/api/memory/recall");
    await page.getByRole("button", { name: "Odczytaj HISTORY w nowej sesji", exact: true }).click();
    const recall = await recallResponse; assert.equal(recall.status(), 200); const recalled = await recall.json();
    assert.ok(recalled.text.includes(marker)); assert.ok(recalled.references.some(ref => ref.documentId === receipt.document_id));
    await page.getByTestId("local-memory-recalled").filter({ hasText: marker }).waitFor();
    console.log("UI recall after reload verified");
    const nativeText = "Native UI SHA-256 " + marker;
    await page.getByLabel("Tekst do SHA-256", { exact: true }).fill(nativeText);
    const executionResponse = page.waitForResponse(response => response.url() === origin + "/api/unified/execute");
    await page.getByRole("button", { name: "Oblicz SHA-256 i zapisz dowód", exact: true }).click();
    const executed = await executionResponse; assert.equal(executed.status(), 200); const execution = await executed.json();
    const expectedHash = createHash("sha256").update(nativeText).digest("hex");
    assert.equal(execution.run.final_output.sha256, expectedHash); assert.equal(execution.provider, "NONE");
    await page.getByTestId("local-memory-executed").filter({ hasText: expectedHash }).waitFor();
    const stored = await context.request.get(origin + "/api/memory/receipts/" + execution.memory_write.document_id);
    assert.equal(stored.status(), 200); const proof = await stored.json();
    assert.equal(proof.event.kind, "VERIFIED_RUNTIME"); assert.equal(proof.receipt.receipt_sha256, execution.memory_write.receipt_sha256);
    const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.ok(secrets.every(value => !storage.includes(value))); assert.deepEqual(leaks, []);
    // The existing dashboard references public Google font stylesheets. Those
    // static requests are blocked by this isolated test, recorded, and never
    // counted as a provider invocation. Any other remote destination fails.
    assert.ok(external.every(value => value === "https://fonts.googleapis.com"), "UNEXPECTED_EXTERNAL_DESTINATION");
    assert.deepEqual(errors, []);
    const screenshot = evidenceDir ? join(evidenceDir, "osa-memory-dashboard.png") : undefined;
    if (screenshot) {
      await page.getByTestId("local-memory-executed").scrollIntoViewIfNeeded();
      await page.screenshot({ path: screenshot, fullPage: true });
      await page.getByRole("heading", { name: "Pamięć NeurOSA", exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidenceDir, "osa-memory-dashboard-status.png"), fullPage: true });
    }
    return { status: "PASS", browser: browser.version(), page_errors: errors.length, external_asset_requests_blocked: external.length,
      external_asset_origins: [...new Set(external)], provider_requests: 0,
      operator_secret_exposed: false, cookie_http_only: true, one_time_ticket: true, reload_before_recall: true,
      statement_receipt: receipt, context_sha256: recalled.context_sha256, execution_receipt: execution.memory_write,
      native_sha256: expectedHash, screenshot: screenshot ? "osa-memory-dashboard.png" : null };
  } catch (error) {
    if (evidenceDir && page) {
      try { await page.screenshot({ path: join(evidenceDir, "osa-memory-dashboard-failure.png"), fullPage: true }); } catch { /* browser may already have exited */ }
    }
    throw error;
  } finally { await browser.close(); }
}
module.exports = { testMemoryDashboard };
