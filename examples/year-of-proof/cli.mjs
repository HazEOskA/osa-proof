import {readFile,writeFile} from 'node:fs/promises';
import {seal,verifyArchive,verifyRecordProof,memoText} from './core.mjs';
import {prepareUnsigned,verifyAnchor,rpc,DEVNET_GENESIS} from './solana.mjs';
const read=async p=>JSON.parse(await readFile(new URL(p,import.meta.url),'utf8'));
const [command,...args]=process.argv.slice(2);
try{
  if(command==='seal'){
    const b=await seal(await read('./data/records.json'));await writeFile(new URL('./data/archive.json',import.meta.url),JSON.stringify(b,null,2)+'\n');console.log(JSON.stringify({status:'SEALED_NOT_ANCHORED',records:b.records.length,archive_digest:b.archive_digest,merkle_root:b.manifest.merkle_root},null,2));
  }else if(command==='verify-record'){
    if(!args[0])throw Error('Usage: verify-record RECORD_PROOF_JSON [EXPECTED_ARCHIVE_DIGEST]');
    const p=JSON.parse(await readFile(args[0],'utf8'));const result=await verifyRecordProof(p,args[1]);console.log(JSON.stringify(result));if(result.status!=='PASS')process.exitCode=2;
  }else{
    const b=await read('./data/archive.json');const v=await verifyArchive(b);if(v.status!=='PASS')throw Error(v.reason);
    if(command==='verify')console.log(JSON.stringify(v));
    else if(command==='memo')console.log(memoText(b));
    else if(command==='anchor-verify'){
      const a=await verifyAnchor(b,args[0]??'',args[1]??'');console.log(JSON.stringify(a,null,2));if(!a.status.startsWith('MATCHED'))process.exitCode=2;
    }else if(command==='anchor-prepare'){
      let [payer,blockhash]=args;if(!payer)throw Error('Usage: anchor-prepare FEE_PAYER [BLOCKHASH]');
      if(!blockhash){if(await rpc('getGenesisHash')!==DEVNET_GENESIS)throw Error('Unexpected genesis');blockhash=(await rpc('getLatestBlockhash',[{commitment:'finalized'}])).value.blockhash;}
      const tx=await prepareUnsigned(b,payer,blockhash);const {message,transaction,...metadata}=tx;console.log(JSON.stringify({...metadata,messageBase64:Buffer.from(message).toString('base64'),unsignedTransactionBase64:Buffer.from(transaction).toString('base64')},null,2));
    }else throw Error('Use seal, verify, verify-record, memo, anchor-verify or anchor-prepare');
  }
}catch(e){console.error(e.message);process.exitCode=1;}
