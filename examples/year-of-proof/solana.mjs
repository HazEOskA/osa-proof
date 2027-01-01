// New archive-specific Memo protocol; intentionally separate from the OSA Registry.
import {memoText,verifyArchive} from './core.mjs';
export const RPC='https://api.devnet.solana.com';
export const DEVNET_GENESIS='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const MEMO_PROGRAM='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function decode58(s){if(typeof s!=='string'||!s.length||s.length>2000)throw Error('Invalid base58');let x=0n;for(const c of s){const i=alphabet.indexOf(c);if(i<0)throw Error('Invalid base58');x=x*58n+BigInt(i);}const bytes=[];while(x){bytes.push(Number(x&255n));x>>=8n;}for(const c of s){if(c!=='1')break;bytes.push(0);}return Uint8Array.from(bytes.reverse());}
export function encode58(b){let x=0n;for(const v of b)x=x*256n+BigInt(v);let s='';while(x){s=alphabet[Number(x%58n)]+s;x/=58n;}for(const v of b){if(v!==0)break;s='1'+s;}return s;}
export function validSignature(s){try{return decode58(s).length===64;}catch{return false;}}
export function validKey(s){try{return decode58(s).length===32;}catch{return false;}}
export async function rpc(method,params=[],fetcher=globalThis.fetch){
  if(!['getGenesisHash','getTransaction','getLatestBlockhash'].includes(method))throw Error('Only read-only RPC methods permitted');
  const res=await fetcher(RPC,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Error(`RPC HTTP ${res.status}`);const j=await res.json();if(j.id!==1||j.error||!Object.hasOwn(j,'result'))throw Error('RPC response unavailable');return j.result;
}
function instructionMemo(ix){
  if(ix?.programId!==MEMO_PROGRAM)return null;
  if(typeof ix.parsed==='string')return ix.parsed;
  if(typeof ix.data==='string')try{return new TextDecoder('utf-8',{fatal:true}).decode(decode58(ix.data));}catch{return null;}
  return null;
}
export async function verifyAnchor(bundle,signature,expectedSigner='',fetcher=globalThis.fetch){
  const outcome=(status,reason,extra={})=>({status,reason,...extra});
  if((await verifyArchive(bundle)).status!=='PASS')return outcome('FAIL','Archive integrity failed');
  if(!validSignature(signature))return outcome('FAIL','Invalid transaction signature');
  if(expectedSigner&&!validKey(expectedSigner))return outcome('FAIL','Invalid expected signer');
  try{
    const genesis=await rpc('getGenesisHash',[],fetcher);if(genesis!==DEVNET_GENESIS)return outcome('FAIL','Unexpected network genesis');
    const tx=await rpc('getTransaction',[signature,{commitment:'finalized',encoding:'jsonParsed',maxSupportedTransactionVersion:0}],fetcher);
    if(tx===null)return outcome('UNKNOWN','Finalized transaction unavailable');
    if(!tx?.meta||!Object.hasOwn(tx.meta,'err')||!Number.isSafeInteger(tx.slot)||tx.slot<0||tx.transaction?.signatures?.[0]!==signature)return outcome('FAIL','Invalid transaction response');
    if(tx.meta.err!==null)return outcome('FAIL','Transaction failed');
    const msg=tx.transaction?.message;if(!Array.isArray(msg?.instructions)||!Array.isArray(msg?.accountKeys))return outcome('FAIL','Malformed transaction message');
    const memos=msg.instructions.map(instructionMemo).filter(m=>m!==null);
    if(!memos.includes(memoText(bundle)))return outcome('FAIL','No exact archive commitment in top-level Memo instruction');
    if(expectedSigner&&!msg.accountKeys.some(k=>k?.pubkey===expectedSigner&&k?.signer===true))return outcome('FAIL','Expected signer did not sign');
    return outcome(expectedSigner?'MATCHED_PINNED_SIGNER':'MATCHED_UNPINNED_SIGNER',expectedSigner?'Finalized exact memo and expected signer matched':'Finalized exact memo matched; publisher identity not pinned',{slot:tx.slot,signature});
  }catch(e){return outcome('UNKNOWN','RPC unavailable: '+e.message);}
}
const cat=(...parts)=>Uint8Array.from(parts.flatMap(p=>Array.from(p)));
function shortvec(n){if(!Number.isSafeInteger(n)||n<0||n>65535)throw Error('Invalid shortvec');const b=[];do{let v=n&127;n>>>=7;if(n)v|=128;b.push(v);}while(n);return b;}
// Solana legacy message: one signer/fee payer, one readonly Memo program, no transfer.
// Only prepares bytes. No private keys, signing or broadcasting code is present.
export async function prepareUnsigned(bundle,feePayer,blockhash){
  if((await verifyArchive(bundle)).status!=='PASS')throw Error('Archive integrity failed');
  if(!validKey(feePayer)||!validKey(blockhash)||feePayer===MEMO_PROGRAM)throw Error('Invalid fee payer or blockhash');
  const memo=new TextEncoder().encode(memoText(bundle));
  const message=cat([1,0,1],shortvec(2),decode58(feePayer),decode58(MEMO_PROGRAM),decode58(blockhash),shortvec(1),[1],shortvec(0),shortvec(memo.length),memo);
  return {network:'solana-devnet',status:'UNSIGNED_NOT_BROADCAST',feePayer,blockhash,programId:MEMO_PROGRAM,memo:memoText(bundle),message,transaction:cat(shortvec(1),new Uint8Array(64),message)};
}
