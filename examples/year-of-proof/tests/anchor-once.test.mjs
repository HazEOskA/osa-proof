import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPublicKey,verify} from 'node:crypto';
import {runAnchor} from '../anchor-once.mjs';
import {encode58,decode58,DEVNET_GENESIS,MEMO_PROGRAM,RPC} from '../solana.mjs';
import {memoText} from '../core.mjs';
const bundle=JSON.parse(await readFile(new URL('../data/archive.json',import.meta.url),'utf8'));
const blockhash=encode58(new Uint8Array(32).fill(11)),airdrop=encode58(new Uint8Array(64).fill(12));
const noop=async()=>{};
async function sandbox(fn){const dir=await mkdtemp(join(tmpdir(),'osa-anchor-'));try{return await fn(join(dir,'attempt.jsonl'));}finally{await rm(dir,{recursive:true,force:true});}}
function fixture(statePath,options={}){
  const calls=[];let signer,signature,tx;
  const fetcher=async(url,init)=>{
    assert.equal(url,RPC);if(['requestAirdrop','sendTransaction'].includes(JSON.parse(init.body).method))assert.equal(init.redirect,'error');const {method,params}=JSON.parse(init.body);calls.push(method);let value;
    switch(method){
      case 'getGenesisHash':value=options.genesis??DEVNET_GENESIS;break;
      case 'requestAirdrop':signer=params[0];assert.equal(params[1],100_000_000);if(options.faucetFails)throw Error('Faucet unavailable');value=airdrop;break;
      case 'getSignatureStatuses':assert.deepEqual(params[0],[airdrop]);value={value:[{confirmationStatus:options.faucetPending?'confirmed':'finalized',err:null}]};break;
      case 'getBalance':value={value:options.balance??100_000_000};break;
      case 'getLatestBlockhash':value={value:{blockhash,lastValidBlockHeight:12345}};break;
      case 'getFeeForMessage':value={value:options.fee??5000};break;
      case 'sendTransaction':{
        assert.equal(params[1].skipPreflight,false);assert.equal(params[1].maxRetries,0);
        const bytes=Buffer.from(params[0],'base64'),msg=bytes.subarray(65),sig=bytes.subarray(1,65);
        assert.equal(bytes[0],1);assert.deepEqual([...msg.subarray(0,4)],[1,0,1,2]);assert.equal(encode58(msg.subarray(4,36)),signer);assert.equal(encode58(msg.subarray(36,68)),MEMO_PROGRAM);assert.equal(encode58(msg.subarray(68,100)),blockhash);assert.deepEqual([...msg.subarray(100,103)],[1,1,0]);assert.equal(msg[103],msg.length-104);assert.equal(msg.subarray(104).toString(),memoText(bundle));
        const key=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:Buffer.from(decode58(signer)).toString('base64url')},format:'jwk'});assert.ok(verify(null,msg,key,sig),'real Ed25519 signature must verify');
        signature=encode58(sig);const journal=await readFile(statePath,'utf8');assert.ok(journal.includes('SIGNED_INTENT'));assert.ok(journal.includes(signature));assert.ok(!journal.includes(params[0]));
        tx={slot:456,meta:{err:null},transaction:{signatures:[signature],message:{accountKeys:[{pubkey:signer,signer:true}],instructions:[{programId:MEMO_PROGRAM,parsed:memoText(bundle)}]}}};
        if(options.sendUnknown)throw Error('Response lost after submission');value=signature;break;
      }
      case 'getTransaction':assert.equal(params[0],signature);assert.equal(params[1].commitment,'finalized');value=options.pending?null:tx;break;
      default:throw Error(`Unexpected method ${method}`);
    }
    return new Response(JSON.stringify({jsonrpc:'2.0',id:1,result:value}));
  };return {calls,fetcher};
}
const exec=(statePath,fetcher,extra={})=>runAnchor({bundle,statePath,fetcher,pause:noop,attempts:2,...extra});
test('real Ed25519 signature, exact Memo, bounded faucet, persisted intent, finalized fixture and read-only restart',()=>sandbox(async state=>{const f=fixture(state);const r=await exec(state,f.fetcher);assert.equal(r.status,'MATCHED_PINNED_SIGNER');assert.equal(r.slot,456);assert.equal(f.calls.filter(x=>x==='requestAirdrop').length,1);assert.equal(f.calls.filter(x=>x==='sendTransaction').length,1);const before=f.calls.length;const resumed=await exec(state,f.fetcher);assert.equal(resumed.mode,'READBACK_ONLY');assert.equal(resumed.signature,r.signature);assert.deepEqual(f.calls.slice(before),['getGenesisHash','getTransaction']);}));
test('wrong network produces no state, wallet or write RPC',()=>sandbox(async state=>{const f=fixture(state,{genesis:'wrong'});assert.equal((await exec(state,f.fetcher)).status,'FAIL');assert.deepEqual(f.calls,['getGenesisHash']);await assert.rejects(access(state));}));
test('DNS failure before any side effect',()=>sandbox(async state=>{const r=await exec(state,async()=>{throw Error('EAI_AGAIN');});assert.equal(r.status,'BLOCKED');await assert.rejects(access(state));}));
test('bad archive refuses all RPC',()=>sandbox(async state=>{const bad=structuredClone(bundle);bad.archive_digest='a'.repeat(64);const f=fixture(state);assert.equal((await exec(state,f.fetcher,{bundle:bad})).status,'FAIL');assert.deepEqual(f.calls,[]);}));
test('excessive fee and insufficient balance refuse signing and sending',async()=>{for(const options of [{fee:50001},{balance:1}])await sandbox(async state=>{const f=fixture(state,options);const r=await exec(state,f.fetcher);assert.equal(r.status,'BLOCKED');assert.ok(!f.calls.includes('sendTransaction'));assert.ok(!(await readFile(state,'utf8')).includes('SIGNED_INTENT'));});});
test('ambiguous send can be recovered by finalized readback without another broadcast',()=>sandbox(async state=>{const f=fixture(state,{sendUnknown:true});const r=await exec(state,f.fetcher);assert.equal(r.status,'MATCHED_PINNED_SIGNER');assert.equal(f.calls.filter(x=>x==='sendTransaction').length,1);assert.ok((await readFile(state,'utf8')).includes('SEND_UNKNOWN'));}));
test('unknown finality cannot cause a second signature or broadcast',()=>sandbox(async state=>{const f=fixture(state,{sendUnknown:true,pending:true});assert.equal((await exec(state,f.fetcher)).status,'UNKNOWN');assert.equal((await exec(state,f.fetcher)).status,'UNKNOWN');assert.equal(f.calls.filter(x=>x==='sendTransaction').length,1);assert.equal(f.calls.filter(x=>x==='requestAirdrop').length,1);}));
test('free faucet failure or pending finality never signs or retries automatically',async()=>{for(const options of [{faucetFails:true},{faucetPending:true}])await sandbox(async state=>{const f=fixture(state,options);assert.equal((await exec(state,f.fetcher)).status,'BLOCKED');const n=f.calls.length;assert.equal((await exec(state,f.fetcher)).status,'BLOCKED');assert.equal(f.calls.length,n);assert.ok(!f.calls.includes('sendTransaction'));});});
test('verify-only with no previous attempt makes zero network calls',()=>sandbox(async state=>{const f=fixture(state);assert.equal((await exec(state,f.fetcher,{verifyOnly:true})).status,'BLOCKED');assert.deepEqual(f.calls,[]);}));
test('two concurrent executions create at most one attempt',()=>sandbox(async state=>{const f=fixture(state);const rs=await Promise.all([exec(state,f.fetcher),exec(state,f.fetcher)]);assert.ok(rs.some(x=>x.status==='MATCHED_PINNED_SIGNER'));assert.equal(f.calls.filter(x=>x==='requestAirdrop').length,1);assert.equal(f.calls.filter(x=>x==='sendTransaction').length,1);}));
