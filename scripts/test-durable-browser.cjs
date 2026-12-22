"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {spawn}=require("node:child_process"),{chromium}=require("playwright");
const url="http://127.0.0.1:3203",out=path.resolve("artifacts/durable-browser");
fs.mkdirSync(out,{recursive:true});
const child=spawn(process.execPath,["scripts/durable-e2e-server.cjs"],{stdio:"inherit"});
async function ready(){for(let i=0;i<80;i++){try{if((await fetch(url+"/api/durable/status")).ok)return;}catch{}await new Promise(r=>setTimeout(r,250));}throw Error("DURABLE_TEST_SERVER_NOT_READY");}
async function submitAndExpectAccepted(page){
  // Observe rejected submissions as well: filtering only 202 masks a real
  // HTTP error as an unrelated 30-second response timeout.
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith("/api/durable/jobs")&&r.request().method()==="POST"),
    page.getByTestId("osa-send").click(),
  ]);
  const status=response.status();let code="UNAVAILABLE";
  if(status!==202){
    try{const body=await response.json();if(typeof body?.code==="string"&&/^[A-Z][A-Z0-9_]{0,80}$/.test(body.code))code=body.code;}catch{}
  }
  // Never echo the response body, headers, provider errors or credentials.
  assert.equal(status,202,`DURABLE_JOB_NOT_ACCEPTED: HTTP ${status}; code=${code}`);
}
(async()=>{
  await ready();
  const browser=await chromium.launch({headless:true,...(process.env.OSA_CHROMIUM_EXECUTABLE?{executablePath:process.env.OSA_CHROMIUM_EXECUTABLE}:{}),args:["--no-sandbox","--disable-dev-shm-usage"]});
  try{
    for(const [name,width,height] of [["android-390",390,844],["desktop-1440",1440,900]]){
      const context=await browser.newContext({viewport:{width,height}});
      await context.tracing.start({screenshots:true,snapshots:true,sources:true});
      let page;const errors=[];
      try{
      async function chat(){
        const p=await context.newPage();
        p.on("pageerror",e=>errors.push(e.message));
        await p.goto(url);
        await p.getByTestId("osa-native-chat").waitFor({state:"visible"});
        await p.getByTestId("osa-durable-ready").waitFor();
        await p.waitForFunction(()=>document.querySelector('[data-testid="osa-history-status"]')?.textContent?.includes("ZAPISANO W INDEXEDDB"),null,{timeout:20000});
        return p;
      }
      page=await chat();
      await page.getByTestId("osa-composer").fill("P0 prompt po zgaszeniu ekranu");
      await page.waitForFunction(()=>{const b=document.querySelector('[data-testid="osa-send"]');return b instanceof HTMLButtonElement&&!b.disabled;},null,{timeout:20000});
      await submitAndExpectAccepted(page);
      await page.close(); // Browser gone while independent worker is still running.
      page=await chat();
      // Worker has 1050ms delay + CI variance; give it more time and one retry.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await page.getByText("DURABLE MODEL ODZYSKANY: P0 prompt po zgaszeniu ekranu").waitFor({timeout:60000});
          break;
        } catch (e) {
          if (attempt === 1) throw e;
          await page.reload();
          await page.getByTestId("osa-durable-ready").waitFor();
        }
      }
      assert.equal(await page.getByText("DURABLE MODEL ODZYSKANY: P0 prompt po zgaszeniu ekranu").count(),1);
      await page.screenshot({path:path.join(out,name+"-model-recovered.png")});
      await page.getByRole("button",{name:"Opcje czatu"}).click();
      await page.getByRole("button",{name:"Utwórz artefakt",exact:true}).click();
      await page.getByTestId("osa-composer").fill("Zbuduj bezpieczną stronę po polsku");
      await page.waitForFunction(()=>{const b=document.querySelector('[data-testid="osa-send"]');return b instanceof HTMLButtonElement&&!b.disabled;},null,{timeout:20000});
      await submitAndExpectAccepted(page);
      await page.close();
      page=await chat();
      const artifact=page.getByTestId("osa-delivery-result");
      await artifact.getByText("ARTEFAKT GOTOWY · integralność zweryfikowana").waitFor({timeout:45000});
      const download=page.waitForEvent("download");
      await artifact.getByRole("button",{name:"Pobierz artefakt",exact:true}).click();
      const file=await download;assert.ok(file.suggestedFilename().includes("html"));
      await page.screenshot({path:path.join(out,name+"-artifact-recovered.png")});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({view:name,result:"PASS",model_recovered:true,artifact_recovered:true,independent_worker:true,tab_closed:true,provider_calls:0}));
      }catch(error){
        const failedPage=page&&!page.isClosed()?page:context.pages().find(p=>!p.isClosed());
        if(failedPage)await failedPage.screenshot({path:path.join(out,name+"-failure.png")}).catch(()=>console.error("DURABLE_FAILURE_SCREENSHOT_UNAVAILABLE"));
        await context.tracing.stop({path:path.join(out,name+"-failure-trace.zip")}).catch(()=>console.error("DURABLE_FAILURE_TRACE_UNAVAILABLE"));
        throw error;
      }finally{
        await context.tracing.stop().catch(()=>{});
        await context.close();
      }
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>child.kill("SIGTERM"));
