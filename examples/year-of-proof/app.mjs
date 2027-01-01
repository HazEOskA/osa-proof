import {verifyArchive,recordDigest,inclusionProof,verifyInclusion,memoText} from './core.mjs';
import {verifyAnchor,validSignature} from './solana.mjs';
const $=id=>document.getElementById(id);
let bundle,selected=null,renderVersion=0,toastTimer;
const monthName=m=>new Intl.DateTimeFormat('en',{month:'long',timeZone:'UTC'}).format(new Date(`2026-${m}-01T00:00:00Z`));
function el(tag,content,cls){const n=document.createElement(tag);if(content!==undefined)n.textContent=content;if(cls)n.className=cls;return n;}
function setStatus(id,text,cls=''){const e=$(id);e.textContent=text;e.className='checkline '+cls;}
function toast(msg){$('toast').hidden=false;$('toast').textContent=msg;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,2400);}
async function copy(text){try{await navigator.clipboard.writeText(text);toast('Copied to clipboard');}catch{toast('Clipboard unavailable; select and copy the displayed value.');}}
function save(name,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}));const a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function opts(id,values,label=x=>x){for(const v of values){const o=el('option',label(v));o.value=v;$(id).append(o);}}
function renderList(){
  const q=$('search').value.trim().toLowerCase(),cat=$('category').value,m=$('month').value;
  const records=bundle.records.filter(r=>(!cat||r.category===cat)&&(!m||r.date.slice(5,7)===m)&&(!q||[r.title,r.description,r.category,r.source.repo,r.source.sha,r.source.number?.toString()].filter(Boolean).join(' ').toLowerCase().includes(q)));
  $('visible-count').textContent=`${records.length} / ${bundle.records.length} records`;
  const list=$('timeline-list');list.replaceChildren();let prev='';
  for(const r of records){const month=r.date.slice(5,7);if(month!==prev){list.append(el('div',monthName(month).toUpperCase()+' / 2026','month-head'));prev=month;}const b=el('button',undefined,'record');b.type='button';b.dataset.id=r.id;b.setAttribute('aria-pressed',String(selected?.id===r.id));b.append(el('span',r.date.slice(5),'record-date'));const body=el('span');body.append(el('span',r.title,'record-title'),el('span',`${r.category} · ${r.source.repo}${r.source.number?' #'+r.source.number:''} · ${r.source.kind==='github_merged_pr'?'MERGED':'COMMIT'}`,'record-sub'));b.append(body,el('span','↗','record-arrow'));b.addEventListener('click',()=>selectRecord(r,true));list.append(b);}
  if(!records.length)list.append(el('p','No records match this search.','empty'));
}
function meta(key,value,href){const d=$('inspect-meta');d.append(el('dt',key));const dd=el('dd');if(href){const a=el('a',value+' ↗');a.href=href;a.target='_blank';a.rel='noopener noreferrer';dd.append(a);}else dd.textContent=value;d.append(dd);}
async function selectRecord(r,scroll=false){
  selected=r;const version=++renderVersion;
  for(const b of document.querySelectorAll('.record'))b.setAttribute('aria-pressed',String(b.dataset.id===r.id));
  for(const id of ['copy-record','verify-record','export-record','tamper-check','tamper-reset','tamper-title'])$(id).disabled=true;
  $('inspect-title').textContent=r.title;$('inspect-desc').textContent=r.description;$('inspect-meta').replaceChildren();
  meta('DATE',r.date);meta('SOURCE',r.source.kind==='github_merged_pr'?'Merged PR #'+r.source.number:'Public commit',r.source.url);meta('COMMIT',r.source.sha,`https://github.com/${r.source.repo}/commit/${r.source.sha}`);meta('OBSERVED',r.source.observedAt);meta('SCOPE',r.source.scope);
  $('tamper-title').value=r.title;$('record-digest').textContent='Checking...';$('merkle-steps').replaceChildren();setStatus('record-result','Checking inclusion…','pending');setStatus('tamper-result','Awaiting test.');
  const index=bundle.records.findIndex(x=>x.id===r.id),proof=await inclusionProof(bundle.manifest.record_digests,index),hash=await recordDigest(r);
  if(version!==renderVersion)return;
  $('record-digest').textContent=hash;
  proof.steps.forEach((s,i)=>{const step=el('div',undefined,'step');step.append(el('span',`${i+1} / ${s.side}`),el('code',s.hash.slice(0,12)+'…'+s.hash.slice(-8)));step.title=s.hash;$('merkle-steps').append(step);});
  const ok=hash===proof.leaf_digest&&await verifyInclusion(proof,bundle.manifest.record_count,bundle.manifest.merkle_root);
  if(version!==renderVersion)return;setStatus('record-result',ok?'PASS · record digest and Merkle inclusion match':'FAIL · record integrity mismatch',ok?'pass':'fail');
  for(const id of ['copy-record','verify-record','export-record','tamper-check','tamper-reset','tamper-title'])$(id).disabled=!ok;
  if(scroll&&matchMedia('(max-width: 850px)').matches)$('inspector').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
async function selectedProof(){const r=selected,index=bundle.records.findIndex(x=>x.id===r.id);return {record:r,proof:await inclusionProof(bundle.manifest.record_digests,index),manifest:bundle.manifest,archive_digest:bundle.archive_digest};}
async function init(){
  try{const res=await fetch('/data/archive.json',{cache:'no-store'});if(!res.ok)throw Error('Archive unavailable');const b=await res.json();const checked=await verifyArchive(b);if(checked.status!=='PASS')throw Error(checked.reason);bundle=b;
    $('integrity').textContent='INTEGRITY PASS';$('integrity').className='status pass';$('root').textContent=b.manifest.merkle_root;$('archive-digest').textContent=b.archive_digest;$('memo').textContent=memoText(b);
    $('records-count').textContent=b.records.length;$('merged-count').textContent=b.records.filter(r=>r.source.kind==='github_merged_pr').length;$('repo-count').textContent=new Set(b.records.map(r=>r.source.repo)).size;$('month-count').textContent=new Set(b.records.map(r=>r.date.slice(5,7))).size;
    opts('category',[...new Set(b.records.map(r=>r.category))].sort());opts('month',[...new Set(b.records.map(r=>r.date.slice(5,7)))],monthName);
    for(const id of ['download','copy-root','copy-memo','verify-anchor'])$(id).disabled=false;
    await selectRecord(b.records[0]);renderList();
  }catch(e){$('integrity').textContent='INTEGRITY FAILED';$('integrity').className='status fail';$('root').textContent=e.message;$('visible-count').textContent='Archive unavailable';$('timeline-list').append(el('p','Archive integrity could not be established.','empty'));}
}
for(const id of ['search','category','month'])$(id).addEventListener(id==='search'?'input':'change',()=>{if(bundle)renderList();});$('reset').addEventListener('click',()=>{for(const id of ['search','category','month'])$(id).value='';if(bundle)renderList();});
$('download').addEventListener('click',()=>save('osa-year-of-proof-2026.json',bundle));$('copy-root').addEventListener('click',()=>copy(bundle.manifest.merkle_root));$('copy-memo').addEventListener('click',()=>copy(memoText(bundle)));$('copy-record').addEventListener('click',()=>copy($('record-digest').textContent));
$('verify-record').addEventListener('click',()=>{if(selected)selectRecord(selected);});$('export-record').addEventListener('click',async()=>{if(!selected)return;const p=await selectedProof();save(p.record.id+'-proof.json',p);});
$('tamper-check').addEventListener('click',async()=>{const r=selected,v=renderVersion,changed={...r,title:$('tamper-title').value};let ok=false;try{ok=(await recordDigest(changed))===bundle.manifest.record_digests[bundle.records.findIndex(x=>x.id===r.id)];}catch{}if(v!==renderVersion)return;setStatus('tamper-result',ok?'PASS · unchanged record matches the seal':'FAIL · tampering detected. Original archive unchanged.',ok?'pass':'fail');});$('tamper-reset').addEventListener('click',()=>{if(selected)$('tamper-title').value=selected.title;setStatus('tamper-result','Original restored. Run test to compare.');});
$('anchor-form').addEventListener('submit',async e=>{e.preventDefault();if(!bundle)return;const sig=$('signature').value.trim(),signer=$('signer').value.trim();$('verify-anchor').disabled=true;$('tx-link').hidden=true;$('anchor-state').textContent='CHECKING';$('anchor-state').className='status pending';setStatus('anchor-result','Reading finalized Devnet transaction…','pending');const out=await verifyAnchor(bundle,sig,signer);const matched=out.status.startsWith('MATCHED');$('anchor-state').textContent=out.status.replaceAll('_',' ');$('anchor-state').className='status '+(matched?'pass':out.status==='FAIL'?'fail':'pending');setStatus('anchor-result',`${out.status} · ${out.reason}${out.slot!==undefined?' · slot '+out.slot:''}`,matched?'pass':out.status==='FAIL'?'fail':'pending');if(validSignature(sig)){$('tx-link').href='https://explorer.solana.com/tx/'+sig+'?cluster=devnet';$('tx-link').hidden=false;}$('verify-anchor').disabled=false;});
init();
