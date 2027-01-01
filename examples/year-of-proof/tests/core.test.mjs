import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {canonicalJson,digest,seal,verifyArchive,recordDigest,merkleRoot,inclusionProof,verifyInclusion,memoText,verifyRecordProof} from '../core.mjs';
const records=JSON.parse(await readFile(new URL('../data/records.json',import.meta.url)));
const saved=JSON.parse(await readFile(new URL('../data/archive.json',import.meta.url)));
const bundle=await seal(records);
const h=s=>createHash('sha256').update(s).digest('hex');
// Independent Node implementation of existing OSA Proof canonical/Merkle semantics for JSON.
function referenceCanon(v){return v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(referenceCanon).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+referenceCanon(v[k])).join(',')+'}';}
function referenceRoot(ds){let level=ds.map(d=>h('osa.merkle.leaf.v1:'+d));while(level.length>1){let next=[];for(let i=0;i<level.length;i+=2)next.push(h('osa.merkle.node.v1:'+level[i]+':'+(level[i+1]??level[i])));level=next;}return level[0];}
test('canonical key order and unicode match Node reference',async()=>{const v={z:'Osiński',a:[1,true,null,{b:2,a:3}]};assert.equal(canonicalJson(v),referenceCanon(v));assert.equal(await digest(v),h(referenceCanon(v)));});
test('reject non-finite, bigint, functions and nonplain objects',()=>{for(const v of [NaN,Infinity,1n,()=>{},new Map()])assert.throws(()=>canonicalJson(v));});
test('17 source records and 14 merged PRs',()=>{assert.equal(bundle.records.length,17);assert.equal(bundle.records.filter(r=>r.source.kind==='github_merged_pr').length,14);});
test('saved archive deterministically matches reseal',()=>assert.deepEqual(bundle,saved));
test('verify saved bundle',async()=>assert.equal((await verifyArchive(saved)).status,'PASS'));
test('reseal order deterministic',async()=>assert.deepEqual(await seal(records.slice().reverse()),bundle));
test('root matches original OSA-compatible algorithm',()=>assert.equal(bundle.manifest.merkle_root,referenceRoot(bundle.manifest.record_digests)));
test('archive digest matches independent Node canonical hash',()=>assert.equal(bundle.archive_digest,h(referenceCanon(bundle.manifest))));
test('each record digest matches independent Node hash',async()=>{for(let i=0;i<records.length;i++){assert.equal(await recordDigest(bundle.records[i]),h(referenceCanon({schema:'osa.year_of_proof.record.v1',record:bundle.records[i]})));}});
test('all 17 inclusion paths validate, including odd final leaf',async()=>{for(let i=0;i<records.length;i++){const p=await inclusionProof(bundle.manifest.record_digests,i);assert.ok(await verifyInclusion(p,records.length,bundle.manifest.merkle_root));}});
test('single leaf root and empty path',async()=>{const d=bundle.manifest.record_digests[0];const p=await inclusionProof([d],0);assert.equal(p.steps.length,0);assert.ok(await verifyInclusion(p,1,await merkleRoot([d])));});
test('reject empty archive and tree',async()=>{await assert.rejects(seal([]));await assert.rejects(merkleRoot([]));});
test('record tamper fails archive',async()=>{const b=structuredClone(bundle);b.records[0].title+='!';assert.equal((await verifyArchive(b)).status,'FAIL');});
test('digest tamper fails',async()=>{const b=structuredClone(bundle);b.archive_digest='0'.repeat(64);assert.equal((await verifyArchive(b)).status,'FAIL');});
test('root tamper fails',async()=>{const b=structuredClone(bundle);b.manifest.merkle_root='0'.repeat(64);assert.equal((await verifyArchive(b)).status,'FAIL');});
test('removal, reorder, count and manifest extras fail',async()=>{for(const mutate of [b=>b.records.pop(),b=>b.records.reverse(),b=>b.manifest.record_count++,b=>b.manifest.extra=1]){const b=structuredClone(bundle);mutate(b);assert.equal((await verifyArchive(b)).status,'FAIL');}});
test('duplicate record ID and duplicate source rejected',async()=>{await assert.rejects(seal([...records,records[0]]));await assert.rejects(seal([...records,{...records[0],id:'different'}]));});
test('untrusted URLs, unknown fields, wrong dates and nonmerge rejected',async()=>{for(const mutate of [r=>r.source.url='javascript:alert(1)',r=>r.secret='private',r=>r.date='2026-02-31',r=>r.source.merged=false]){let r=structuredClone(records.find(r=>r.source.kind==='github_merged_pr'));mutate(r);await assert.rejects(seal([r]));}});
test('proof leaf, path, index, length and root tampering fail',async()=>{const p=await inclusionProof(bundle.manifest.record_digests,0);for(const mutate of [x=>x.leaf_digest='0'.repeat(64),x=>x.steps[0].hash='0'.repeat(64),x=>x.steps[0].side='LEFT',x=>x.leaf_index=1,x=>x.steps.pop(),x=>x.merkle_root='0'.repeat(64)]){const x=structuredClone(p);mutate(x);assert.equal(await verifyInclusion(x,records.length,bundle.manifest.merkle_root),false);}});
test('anchor memo commits to entire archive digest',()=>{assert.equal(memoText(bundle),'OSA:YEAR_OF_PROOF:v1:2026:'+bundle.archive_digest);assert.ok(memoText(bundle).length<120);});

test('exported portable record proof verified with and without trusted digest',async()=>{const p={record:bundle.records[0],proof:await inclusionProof(bundle.manifest.record_digests,0),manifest:bundle.manifest,archive_digest:bundle.archive_digest};assert.equal((await verifyRecordProof(p)).status,'PASS');assert.equal((await verifyRecordProof(p,bundle.archive_digest)).status,'PASS');assert.equal((await verifyRecordProof(p,'0'.repeat(64))).status,'FAIL');const changed=structuredClone(p);changed.record.title+='!';assert.equal((await verifyRecordProof(changed)).status,'FAIL');});
