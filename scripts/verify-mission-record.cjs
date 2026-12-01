#!/usr/bin/env node
// Verify a saved osa.mission.v1 record and any externally supplied UTF-8 evidence contents.
// Hash consistency does not establish source authenticity or semantic truth.
// Optional detached receipt signature: --signature <json> --trusted-key <pem>
// --expected-binding <json>. Trust the key and expected binding independently of the bundle.
const { readFile, stat } = require('node:fs/promises');
const { verifyCompletedMission, verifyEvidenceContents, verifyTrustedReceiptProvenance } = require('../dist/packages/proof-core/src');
async function readJson(file) {
  if ((await stat(file)).size > 10 * 1024 * 1024) throw new Error('Input exceeds 10 MiB');
  return JSON.parse(await readFile(file, 'utf8'));
}
(async () => {
  const args = process.argv.slice(2);
  const positional = [];
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const name = args[i];
      if (!['--signature', '--trusted-key', '--expected-binding'].includes(name) || options[name] || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('Invalid provenance option');
      options[name] = args[++i];
    } else positional.push(args[i]);
  }
  if (positional.length < 1 || positional.length > 2) throw new Error('Invalid mission record arguments');
  const provenanceOptionCount = Object.keys(options).length;
  if (provenanceOptionCount !== 0 && provenanceOptionCount !== 3) {
    throw new Error('All three provenance options are required');
  }
  const record = await readJson(positional[0]);
  verifyCompletedMission(record);
  const contents = positional[1] ? await readJson(positional[1]) : {};
  const { checked } = verifyEvidenceContents(record.run.evidence, contents);
  let provenance = { status: 'UNKNOWN', reason: 'trusted key, signature or expected binding unavailable' };
  if (provenanceOptionCount === 3) {
    if ((await stat(options['--trusted-key'])).size > 16384) throw new Error('Trusted key too large');
    provenance = verifyTrustedReceiptProvenance({ receipt: record.run.proof, evidence: record.run.evidence,
      observations: record.run.observations, final_output: record.run.final_output, tool_calls: record.run.tool_calls,
      signature: await readJson(options['--signature']), trusted_public_key_pem: await readFile(options['--trusted-key'], 'utf8'),
      expected_binding: await readJson(options['--expected-binding']) });
    if (provenance.status !== 'PASS') throw new Error('Receipt provenance rejected');
  }
  console.log(JSON.stringify({ status: 'VERIFIED', scope: 'canonical_mission_record_integrity_and_acceptance', mission_id: record.mission.mission_id,
    execution_id: record.run.execution_id, mission_receipt_sha256: record.mission_receipt.receipt_sha256,
    evidence_content: checked ? 'CHECKED' : 'NO_CONTENT_COMMITMENTS', evidence_content_checked: checked,
    issuer_signature: provenance.status, source_authenticity: 'NOT_ESTABLISHED', semantic_correctness: 'NOT_ESTABLISHED' }));
})().catch(() => { console.error(JSON.stringify({ status: 'REJECTED', code: 'MISSION_RECORD_VERIFICATION_FAILED' })); process.exitCode = 1; });
