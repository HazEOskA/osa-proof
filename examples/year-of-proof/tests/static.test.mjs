import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const read=n=>readFile(new URL('../'+n,import.meta.url),'utf8');
test('module sources parse on Node',()=>{for(const n of ['app.mjs','core.mjs','solana.mjs','cli.mjs','server.mjs','build-standalone.mjs']){const p=spawnSync(process.execPath,['--check',new URL('../'+n,import.meta.url).pathname],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);}});
test('static DOM IDs match literal UI references and no duplicate IDs',async()=>{const html=await read('index.html'),app=await read('app.mjs');const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size);for(const m of app.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(m[1]),m[1]);});
test('standalone embeds correct archive, syntax and exact CSP hashes',async()=>{const html=await read('standalone.html'),css=html.match(/<style>([\s\S]*?)<\/style>/)[1],js=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];const h=s=>createHash('sha256').update(s).digest('base64');assert.ok(html.includes('sha256-'+h(css)));assert.ok(html.includes('sha256-'+h(js)));const p=spawnSync(process.execPath,['--input-type=module','--check'],{input:js,encoding:'utf8'});assert.equal(p.status,0,p.stderr);const data=JSON.parse(js.match(/^const EMBEDDED_ARCHIVE=(.*);$/m)[1]);assert.deepEqual(data,JSON.parse(await read('data/archive.json')));assert.ok(!js.includes("fetch('/data/archive.json'"));});
