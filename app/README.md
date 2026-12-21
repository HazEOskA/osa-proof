# OSA Proof — mobile app

Mobile app face of OSA Proof: chat agent, CLI Agent, Code, contract
registry and Termux panel, with Ed25519 receipts, Merkle roots and a
human gate. Exported from the Muse space on 2026-12-21.

## Status (CLAIM != PROOF)

- WORKING in the Muse space: receipts, contract registry
  (rcp_39b908fc -> rcp_595af44c), Termux panel probe via Tailscale proxy.
- GATED: standalone build outside Muse. `@hatch/space-sdk` is a local
  `file:` dependency with no public version; the client build is blocked
  by the Muse runtime guard. Portability layer required.
- DO NOT MERGE until the binary assets (icon + client/src/assets/*.webp|jpg,
  12 files) are added — the code imports them directly and will not build
  without them. Assets ship in a separate package with a SHA-256 manifest.

No secrets, no database, no host configuration in this export (scrubbed
2026-12-21; full secret scan pending CI).
