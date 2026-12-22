# OSA Proof — mobile app

Mobile app face of OSA Proof: chat agent, CLI Agent, Code, contract
registry and Termux panel, with Ed25519 receipts, Merkle roots and a
human gate. Exported from the Muse space on 2026-12-22 (refresh after Termux whoami PASS).

## Status (CLAIM != PROOF)

- WORKING in the Muse space: receipts, contract registry
  (rcp_39b908fc -> rcp_595af44c), Termux panel via Tailscale proxy: probe WORKING and whoami PASS (exit 0) with the panel key, notification categories, mascot studio.
- GATED: standalone build outside Muse. `@hatch/space-sdk` is a local
  `file:` dependency with no public version; the client build is blocked
  by the Muse runtime guard. Portability layer required.
- Binary assets (icon + client/src/assets/*.webp|jpg, 12 files) were added
  to this branch on 2026-12-22. Merge decision stays with the owner.

No secrets, no database, no host configuration in this export (scrubbed
2026-12-22; full secret scan pending CI).
