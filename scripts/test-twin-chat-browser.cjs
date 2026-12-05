"use strict";
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const {createHash}=require("node:crypto");
const {chromium}=require(process.env.OSA_PLAYWRIGHT_MODULE||"playwright");
const base=process.env.OSA_TWIN_TEST_URL||"http://127.0.0.1:5184";
const server=process.env.OSA_TWIN_TEST_URL?null:spawn(process.execPath,["node_modules/vite/bin/vite.js","preview","--host","127.0.0.1","--port","5184","--strictPort"],{cwd:"dashboard-src",stdio:"ignore"});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function glb(remote=false) {
  const pos=Buffer.alloc(36);
  [-1,0,0,1,0,0,0,2,0].forEach((value,i)=>pos.writeFloatLE(value,i*4));
  const content=Buffer.from(JSON.stringify({
    asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],materials:[{doubleSided:true,emissiveFactor:[1,0,0]}],
    buffers:[{byteLength:36,...(remote?{uri:"https://example.invalid/twin.bin"}:{})}],
    bufferViews:[{buffer:0,byteLength:36,target:34962}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",min:[-1,0,0],max:[1,2,0]}]
  }));
  const json=Buffer.alloc((content.length+3)&~3,0x20);content.copy(json);
  const bytes=Buffer.alloc(28+json.length+pos.length);
  bytes.writeUInt32LE(0x46546c67,0);bytes.writeUInt32LE(2,4);bytes.writeUInt32LE(bytes.length,8);
  bytes.writeUInt32LE(json.length,12);bytes.writeUInt32LE(0x4e4f534a,16);json.copy(bytes,20);
  bytes.writeUInt32LE(pos.length,20+json.length);bytes.writeUInt32LE(0x004e4942,24+json.length);pos.copy(bytes,28+json.length);return bytes;
}
async function run(){
  for(let i=0;i<60;i++) {
    try{if((await fetch(base)).ok)break;}catch{}
    if(i===59)throw Error("Server not ready"); await pause(250);
  }
  const exe=process.env.OSA_CHROMIUM_EXECUTABLE;
  const browser=await chromium.launch({headless:true,...(exe?{executablePath:exe}:{}),
    args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const open=async page=>{
    await page.goto(base,{waitUntil:"domcontentloaded"});
    await page.locator('section[aria-label="Uruchamianie"]').getByRole("button",{name:"Czat floty agentów",exact:true}).click();
    await page.getByTestId("osa-native-chat").waitFor();
  };
  try {
    for(const width of [1440,390]) {
      const context=await browser.newContext({viewport:{width,height:900},reducedMotion:"reduce"});
      const page=await context.newPage(),errors=[],external=[],chunks=[];
      page.on("pageerror",error=>errors.push(error.message));
      page.on("request",request=>{
        const url=request.url();
        if(/^https?:/.test(url)&&new URL(url).origin!==new URL(base).origin&&!["fonts.googleapis.com","fonts.gstatic.com"].includes(new URL(url).hostname))external.push(url);
        if(/\/assets\/TwinViewport-.*\.js/.test(url))chunks.push(url);
      });
      const controlled=process.env.OSA_TWIN_LIVE_UI!=="1";
      let received,release;
      const inFlight=new Promise(resolve=>{received=resolve;});
      const drain=new Promise(resolve=>{release=resolve;});
      if(controlled) {
        await page.route("**/api/nvidia/status",r=>r.fulfill({json:{provider:"NVIDIA",configured:true,model:"controlled-test"}}));
        await page.route("**/api/nvidia/fleet-live",async r=>{
          const {execution_id,conversation_id}=r.request().postDataJSON(); received();
          await drain;
          const identity={execution_id,conversation_id};
          await r.fulfill({status:200,contentType:"text/event-stream",body:[
            ["accepted",identity],["complete",{...identity,text:"Twin nie przerwał odpowiedzi",status:"PROVIDER_RESPONSE",
              model:"controlled-test",provider_model:"controlled-test",request_id:"fixture",provider_response_id:"fixture-response",latency_ms:1}]
          ].map(([t,d])=>"event: "+t+"\ndata: "+JSON.stringify(d)+"\n\n").join("")});
        });
      }
      await open(page);
      const toggle=page.getByTestId("osa-twin-toggle");
      const composer=page.getByTestId("osa-composer");
      const canvas=page.getByTestId("osa-twin-canvas");
      await composer.fill("Wątek pozostaje ten sam.");
      assert.equal(await canvas.count(),0);assert.deepEqual(chunks,[]);
      await toggle.click();await canvas.waitFor();
      const shot=async()=>createHash("sha256").update(await canvas.screenshot({animations:"disabled"})).digest("hex");
      await pause(120);
      const before=await shot();
      const upload=page.getByLabel("Wybierz model GLB");
      await upload.setInputFiles({name:"remote.glb",mimeType:"model/gltf-binary",buffer:glb(true)});
      await page.getByText("GLB musi zawierać wszystkie tekstury i dane w jednym pliku.").waitFor();
      assert.equal(await page.getByTestId("osa-twin-model").innerText(),"OSA Sentinel");
      await upload.setInputFiles({name:"Klin.glb",mimeType:"model/gltf-binary",buffer:glb()});
      await page.getByText("Klin.glb",{exact:true}).waitFor();await pause(120);
      assert.notEqual(await shot(),before,"GLB changed rendered pixels");
      assert.equal(await composer.inputValue(),"Wątek pozostaje ten sam.");
      if(controlled){
        await page.getByTestId("osa-send").click();
        await Promise.race([inFlight,pause(8000).then(()=>{throw Error("Chat request not observed");})]);
        await page.getByTestId("osa-twin-panel").getByText("Czat wykonuje żądanie").waitFor();
        await toggle.click();assert.equal(await canvas.count(),0);
        await toggle.click();await canvas.waitFor();
        release();
        await page.getByTestId("osa-message").filter({hasText:"Twin nie przerwał odpowiedzi"}).waitFor();
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
      console.log(JSON.stringify({width,geometrySwap:true,initialLazyLoad:true,preservedDraft:true,
        inFlightWithControlledSse:controlled,noOverflow:true,noExternalModelRequests:true}));
      await context.close();
    }
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.addInitScript(()=>{
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args) {
        return /webgl/.test(type)?null:original.call(this,type,...args);
      };
    });
    await open(page);
    await page.getByTestId("osa-twin-toggle").click();
    await page.getByText("Tryb 2D · WebGL niedostępny").waitFor();
    assert.equal(await page.getByTestId("osa-composer").isEditable(),true);
    console.log(JSON.stringify({webglFallback:true,composerReady:true}));
    await page.close();
  } finally {await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server?.kill("SIGTERM"));
