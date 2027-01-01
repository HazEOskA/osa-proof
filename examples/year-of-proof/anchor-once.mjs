// OSA-DEV-NEWYEAR-001 REV 2: one-shot Devnet-only archive commitment.
// No existing wallet, mainnet, key files, paid services or automatic re-signing.
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {readFile,open} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {verifyArchive,memoText} from './core.mjs';
import {RPC,DEVNET_GENESIS,encode58,validSignature,validKey,prepareUnsigned,verifyAnchor} from './solana.mjs';
const FAUCET_LAMPORTS=100_000_000; // 0.1 test SOL, never real SOL
const MAX_FEE=50_000;
const METHODS=new Set(['getGenesisHash','requestAirdrop','getSignatureStatuses','getBalance','getLatestBlockhash','getFeeForMessage','sendTransaction']);
const result=(status,reason,extra={})=>({status,reason,...extra});
async function call(method,params,fetcher){
  if(!METHODS.has(method))throw Error('RPC method forbidden');
  const r=await fetcher(RPC,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error(`RPC HTTP ${r.status}`);
  const j=await r.json();if(j.id!==1||j.error||!Object.hasOwn(j,'result'))throw Error(`RPC ${method} rejected or unavailable${j.error?.code?` (${j.error.code})`:''}`);
  return j.result;
}
async function readState(path){
  let raw;try{raw=await readFile(path,'utf8');}catch(e){if(e.code==='ENOENT')return null;throw e;}
  const entries=raw.trim().split('\n').map(s=>JSON.parse(s));if(!entries.length||entries[0].event!=='START')throw Error('Invalid local attempt journal; do not retry');return entries;
}
async function append(file,entry){await file.appendFile(JSON.stringify({...entry,recorded_at:new Date().toISOString()})+'\n');await file.sync();}
async function checkSaved(bundle,entries,fetcher){
  if(entries[0].archive_digest!==bundle.archive_digest)return result('BLOCKED','Attempt journal belongs to another archive; no transaction sent');
  const intent=entries.find(x=>x.event==='SIGNED_INTENT');
  if(!intent||!validSignature(intent.signature)||!validKey(intent.signer)||intent.archive_digest!==bundle.archive_digest)return result('BLOCKED','Previous attempt exists without a verifiable signed intent; no automatic retry');
  const v=await verifyAnchor(bundle,intent.signature,intent.signer,fetcher);
  return {...v,signer:intent.signer,signature:intent.signature,explorer:`https://explorer.solana.com/tx/${intent.signature}?cluster=devnet`,mode:'READBACK_ONLY'};
}
export async function runAnchor({bundle,statePath,fetcher=globalThis.fetch,pause=delay,attempts=16,verifyOnly=false}){
  if((await verifyArchive(bundle)).status!=='PASS')return result('FAIL','Archive integrity failed; no network calls');
  let file;let signature,signer;
  try{
    const existing=await readState(statePath);if(existing)return await checkSaved(bundle,existing,fetcher);
    if(verifyOnly)return result('BLOCKED','No local anchor attempt to verify');
    // Network preflight before generating a key or reserving an attempt.
    if(await call('getGenesisHash',[],fetcher)!==DEVNET_GENESIS)return result('FAIL','Unexpected network; no wallet or transaction created');
    // Exclusive create: concurrent or repeated runs must not create another transaction.
    try{file=await open(statePath,'wx',0o600);}catch(e){if(e.code==='EEXIST')return result('BLOCKED','Another attempt exists; run --verify-only');throw e;}
    await append(file,{event:'START',network:'solana-devnet',archive_digest:bundle.archive_digest});
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    signer=encode58(Buffer.from(publicKey.export({format:'jwk'}).x,'base64url'));
    await append(file,{event:'AIRDROP_INTENT',signer,lamports:FAUCET_LAMPORTS});
    const airdrop=await call('requestAirdrop',[signer,FAUCET_LAMPORTS],fetcher);
    if(!validSignature(airdrop))throw Error('Invalid airdrop signature');
    await append(file,{event:'AIRDROP_SIGNATURE',signature:airdrop,signer});
    let funded=false;
    for(let i=0;i<attempts;i++){
      const s=(await call('getSignatureStatuses',[[airdrop],{searchTransactionHistory:true}],fetcher))?.value?.[0];
      if(s?.err!=null)throw Error('Faucet transaction failed');
      if(s?.confirmationStatus==='finalized'&&s.err===null){funded=true;break;}
      if(i+1<attempts)await pause(2000);
    }
    if(!funded)throw Error('Free Devnet faucet finality unavailable; no archive transaction signed');
    const balance=(await call('getBalance',[signer,{commitment:'finalized'}],fetcher))?.value;
    const latest=(await call('getLatestBlockhash',[{commitment:'finalized'}],fetcher))?.value;
    if(!validKey(latest?.blockhash)||!Number.isSafeInteger(latest.lastValidBlockHeight)||latest.lastValidBlockHeight<0)throw Error('Invalid recent blockhash');
    const prepared=await prepareUnsigned(bundle,signer,latest.blockhash);
    const fee=(await call('getFeeForMessage',[Buffer.from(prepared.message).toString('base64'),{commitment:'finalized'}],fetcher))?.value;
    if(!Number.isSafeInteger(fee)||fee<0||fee>MAX_FEE||!Number.isSafeInteger(balance)||balance<fee+1_000_000)throw Error('Free test balance or fee preflight failed; no archive transaction signed');
    if(await call('getGenesisHash',[],fetcher)!==DEVNET_GENESIS)throw Error('Unexpected network before signing');
    const sig=sign(null,prepared.message,privateKey);
    if(sig.length!==64||!verify(null,prepared.message,publicKey,sig))throw Error('Local Ed25519 verification failed');
    signature=encode58(sig);
    const transaction=Buffer.concat([Buffer.from([1]),sig,Buffer.from(prepared.message)]);
    // Persist the locally computed txid before sending; neither key nor signed bytes are persisted.
    await append(file,{event:'SIGNED_INTENT',archive_digest:bundle.archive_digest,signer,signature,blockhash:latest.blockhash,last_valid_block_height:latest.lastValidBlockHeight,fee_lamports:fee,memo:memoText(bundle)});
    try{
      const acknowledged=await call('sendTransaction',[transaction.toString('base64'),{encoding:'base64',skipPreflight:false,preflightCommitment:'finalized',maxRetries:0}],fetcher);
      await append(file,{event:acknowledged===signature?'SEND_ACK':'SEND_UNKNOWN',signature});
    }catch(e){await append(file,{event:'SEND_UNKNOWN',signature,reason:e.message});}
    let last;
    for(let i=0;i<attempts;i++){
      last=await verifyAnchor(bundle,signature,signer,fetcher);
      if(last.status!=='UNKNOWN')break;
      if(i+1<attempts)await pause(2000);
    }
    const receipt={...last,signer,signature,explorer:`https://explorer.solana.com/tx/${signature}?cluster=devnet`,archive_digest:bundle.archive_digest};
    await append(file,{event:'READBACK',...receipt});return receipt;
  }catch(e){
    const reason=e.cause?.code?`${e.message}: ${e.cause.code}`:e.message;
    const r=result(signature?'UNKNOWN':'BLOCKED',reason,signature?{signature,signer}:{});
    if(file)try{await append(file,{event:'STOP',...r});}catch{/* preserve original error */}
    return r;
  }finally{if(file)await file.close();}
}
async function main(){
  const arg=process.argv.slice(2);
  if(arg.length!==1||!['--devnet-only','--verify-only'].includes(arg[0])){console.error('Usage: node anchor-once.mjs --devnet-only | --verify-only');process.exitCode=2;return;}
  const bundle=JSON.parse(await readFile(new URL('./data/archive.json',import.meta.url),'utf8'));
  const statePath=fileURLToPath(new URL('./.anchor-devnet.jsonl',import.meta.url));
  const r=await runAnchor({bundle,statePath,verifyOnly:arg[0]==='--verify-only'});console.log(JSON.stringify(r,null,2));if(r.status!=='MATCHED_PINNED_SIGNER')process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=2;});
