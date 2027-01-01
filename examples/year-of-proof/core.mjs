// Browser-compatible adaptation of OSA Proof proof-core canonical.ts and merkle.ts.
// Changed for the 2026 archive schema. Apache-2.0; see NOTICE and LICENSE.
export const SCHEMA = 'osa.year_of_proof.archive.v1';
export const OWNER = 'HazEOskA';
export const HEX = /^[0-9a-f]{64}$/;
const categories = ['Memory','Execution','Open source','Proof','Infrastructure','Simulation'];
const fail = message => { throw new Error(message); };
export function canonicalJson(value) {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '['+value.map(v=>v===undefined?'null':canonicalJson(v)).join(',')+']';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (typeof value === 'object' && [Object.prototype,null].includes(Object.getPrototypeOf(value))) {
    return '{'+Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonicalJson(value[k])).join(',')+'}';
  }
  fail('Unsupported canonical value');
}
export async function sha256Hex(text) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
}
export const digest = value=>sha256Hex(canonicalJson(value));
function assertHex(value) { if(typeof value!=='string'||!HEX.test(value)) fail('Invalid digest'); }
const leaf = d=>{assertHex(d);return sha256Hex('osa.merkle.leaf.v1:'+d);};
const node = (l,r)=>{assertHex(l);assertHex(r);return sha256Hex('osa.merkle.node.v1:'+l+':'+r);};
async function levelsFor(digests) {
  if(!Array.isArray(digests)||!digests.length) fail('Empty Merkle tree');
  const levels=[await Promise.all(digests.map(leaf))];
  while(levels.at(-1).length>1){const prev=levels.at(-1);const next=[];for(let i=0;i<prev.length;i+=2)next.push(node(prev[i],prev[i+1]??prev[i]));levels.push(await Promise.all(next));}
  return levels;
}
export async function merkleRoot(digests){return (await levelsFor(digests)).at(-1)[0];}
export async function inclusionProof(digests,index){
  if(!Number.isInteger(index)||index<0||index>=digests.length)fail('Invalid leaf index');
  const levels=await levelsFor(digests), steps=[];let i=index;
  for(const level of levels.slice(0,-1)){steps.push({side:i%2?'LEFT':'RIGHT',hash:level[i^1]??level[i]});i=Math.floor(i/2);}
  return {schema:'osa.merkle_proof.v1',leaf_index:index,leaf_digest:digests[index],steps,merkle_root:levels.at(-1)[0]};
}
export async function verifyInclusion(p,count,root){
  try{if(p.schema!=='osa.merkle_proof.v1'||!Number.isSafeInteger(count)||count<1||!Number.isInteger(p.leaf_index)||p.leaf_index<0||p.leaf_index>=count||p.merkle_root!==root||!Array.isArray(p.steps))return false;
    let h=await leaf(p.leaf_digest),i=p.leaf_index,n=count,k=0;
    while(n>1){const s=p.steps[k++];if(!s||s.side!==(i%2?'LEFT':'RIGHT'))return false;if(i%2===0&&i+1>=n&&s.hash!==h)return false;h=s.side==='LEFT'?await node(s.hash,h):await node(h,s.hash);i=Math.floor(i/2);n=Math.ceil(n/2);}
    return k===p.steps.length&&h===root;
  }catch{return false;}
}
function exactKeys(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==keys.slice().sort().join(','))fail('Unexpected schema fields');}
function text(v,max=700){if(typeof v!=='string'||!v.trim()||v.length>max)fail('Invalid text field');}
function date(v){if(typeof v!=='string'||!/^2026-\d\d-\d\d$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('Invalid 2026 date');}
export function validateRecord(r){
  exactKeys(r,['id','date','title','description','category','source']);
  if(!/^[a-z0-9-]{1,60}$/.test(r.id))fail('Invalid ID');date(r.date);text(r.title,250);text(r.description);if(!categories.includes(r.category))fail('Invalid category');
  const s=r.source;const keys=['kind','repo','sha','url','observedAt','scope'];if(s?.kind==='github_merged_pr')keys.push('number','author','merged');exactKeys(s,keys);
  if(!/^(HazEOskA\/[A-Za-z0-9_.-]+|google\/nsjail)$/.test(s.repo)||!(/^[0-9a-f]{40}$/).test(s.sha))fail('Invalid source');
  date(s.observedAt);if(s.observedAt<r.date)fail('Observation predates event');text(s.scope);
  let expected;
  if(s.kind==='github_merged_pr'){if(!Number.isSafeInteger(s.number)||s.number<1||s.author!==OWNER||s.merged!==true)fail('Unconfirmed merge');expected=`https://github.com/${s.repo}/pull/${s.number}`;}
  else if(s.kind==='github_commit'){expected=`https://github.com/${s.repo}/commit/${s.sha}`;}
  else fail('Unknown source kind');
  if(s.url!==expected)fail('Source URL mismatch');
  return r;
}
export async function seal(records){
  if(!Array.isArray(records)||!records.length||records.length>10000)fail('Invalid record count');
  const sorted=records.map(validateRecord).slice().sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.id<b.id?-1:a.id>b.id?1:0);
  if(new Set(sorted.map(r=>r.id)).size!==sorted.length||new Set(sorted.map(r=>r.source.url)).size!==sorted.length)fail('Duplicate record/source');
  const digests=await Promise.all(sorted.map(r=>digest({schema:'osa.year_of_proof.record.v1',record:r})));
  const manifest={schema:SCHEMA,year:2026,owner:OWNER,record_count:sorted.length,merkle_root:await merkleRoot(digests),record_digests:digests};
  return {manifest,archive_digest:await digest(manifest),records:sorted};
}
export async function verifyArchive(bundle){
  try{exactKeys(bundle,['manifest','archive_digest','records']);const rebuilt=await seal(bundle.records);if(canonicalJson(bundle)!==canonicalJson(rebuilt))return {status:'FAIL',reason:'Archive or record changed after sealing'};return {status:'PASS',reason:'Canonical SHA-256 and ordered Merkle root match'};}catch(e){return {status:'FAIL',reason:e.message};}
}
export async function recordDigest(r){validateRecord(r);return digest({schema:'osa.year_of_proof.record.v1',record:r});}
export function memoText(bundle){assertHex(bundle.archive_digest);assertHex(bundle.manifest.merkle_root);return `OSA:YEAR_OF_PROOF:v1:2026:${bundle.archive_digest}`;}
// A portable record proof can be checked without the rest of the records.
// A trusted/pinned archive digest must be obtained independently for authenticity.
export async function verifyRecordProof(packet,expectedArchiveDigest){
  try{
    exactKeys(packet,['record','proof','manifest','archive_digest']);
    const m=packet.manifest;exactKeys(m,['schema','year','owner','record_count','merkle_root','record_digests']);
    if(m.schema!==SCHEMA||m.year!==2026||m.owner!==OWNER||!Number.isSafeInteger(m.record_count)||m.record_count<1||m.record_count>10000||!Array.isArray(m.record_digests)||m.record_digests.length!==m.record_count||new Set(m.record_digests).size!==m.record_count)fail('Invalid proof manifest');
    assertHex(packet.archive_digest);if(expectedArchiveDigest!==undefined){assertHex(expectedArchiveDigest);if(packet.archive_digest!==expectedArchiveDigest)fail('Archive digest does not match independently supplied digest');}
    if(await digest(m)!==packet.archive_digest||await merkleRoot(m.record_digests)!==m.merkle_root)fail('Manifest integrity mismatch');
    const p=packet.proof,h=await recordDigest(packet.record);if(h!==p.leaf_digest||m.record_digests[p.leaf_index]!==h||!await verifyInclusion(p,m.record_count,m.merkle_root))fail('Record does not match inclusion proof');
    return {status:'PASS',reason:expectedArchiveDigest?'Record matches externally supplied archive digest':'Record and manifest internally consistent; archive digest not independently pinned'};
  }catch(e){return {status:'FAIL',reason:e.message};}
}
