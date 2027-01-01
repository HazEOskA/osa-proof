# THE YEAR OF PROOF — My 2026 in verifiable milestones

An isolated example for [OSA Proof](https://github.com/HazEOskA/osa-proof), created for DEV New Year Challenge: Build Your 2026 Archive. 17 curated public GitHub milestones, 14 merged PRs, 8 repositories. This is a selected archive, not a complete activity report.

## Run (Node.js 22+, no npm dependencies)

```sh
npm test
npm run verify
npm start
```

Open http://127.0.0.1:4173, or open `standalone.html` in a browser that supports Web Crypto in local file contexts. Use the local server if file-mode cryptography is unavailable. The UI supports search, filters, source inspection, proof export and a local tamper experiment. Build standalone again using `npm run build:standalone`.

## Verification

The module uses canonical JSON SHA-256 and ordered Merkle inclusion paths. A record's source URL and SHA provide provenance; hashes establish consistency with a commitment, not truth or proof of deployment. A self-consistent replacement is possible until a trusted external commitment is established. The archive digest is `776b4d219a94afcbe21b9c31075e061d1189794832f6bb8985b2daa7996bc87c`.

On 2027-01-01, the isolated module passed 48 Node tests and local archive verification. Six real local HTTP assertions passed. Actual Chromium navigation was prevented by the test environment's administrator policy, and live Devnet verification was not possible because DNS was unavailable. The root OSA Proof regression suite has not been run against the proposed addition. No new archive anchor exists in this package.

## Optional Solana Devnet integration

The UI verifies a supplied finalized transaction using the exact domain-separated Memo `OSA:YEAR_OF_PROOF:v1:2026:<archive_digest>`, fixed Devnet RPC, success status and optionally a pinned signer. Historic OSA Registry transactions are separate. The optional `anchor-once.mjs` supports an explicitly requested one-shot Devnet attempt with free test SOL, fee limits, a temporary key and no mainnet or personal wallet use. It records an attempt in `.anchor-devnet.jsonl`; retain the journal and use `node anchor-once.mjs --verify-only` after an attempt. Do not retry an ambiguous submission by deleting the journal or extracting another copy. This tool is not proof of a finalized transaction. The local signing tests are real cryptography; RPC fixtures are synthetic.

## Attribution

Apache-2.0. See LICENSE and NOTICE for the original OSA Proof canonical/Merkle implementation. New archive data, UI and Memo protocol developed with AI assistance. This isolated example does not change the existing OSA Registry or main runtime.
