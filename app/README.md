# OSA Proof — mobile app

Mobile app face of OSA Proof: chat agent, CLI Agent, Code, contract
registry, Termux panel and mission replay / evidence graph / workflows, with Ed25519 receipts, Merkle roots and a
human gate. Exported from the Muse space on 2026-12-22 (refresh: mission replay, evidence graph, workflows; space publication blocked by content review, so GitHub is the 1:1 code home).

## Status (CLAIM != PROOF)

- WORKING in the Muse space: receipts, contract registry
  (rcp_39b908fc -> rcp_595af44c), Termux panel via Tailscale proxy: probe WORKING and whoami PASS (exit 0) with the panel key, notification categories, mascot studio, mission replay (269 steps, 21-receipt chain), evidence graph, workflows.
- GATED: standalone build outside Muse. `@hatch/space-sdk` is a local
  `file:` dependency with no public version; the client build is blocked
  by the Muse runtime guard. Portability layer required.
- Binary assets (icon + client/src/assets/*.webp|jpg, 12 files) landed via
  PR #84 (merged by the owner 2026-12-22). This refresh keeps them untouched
  and preserves the three post-merge fix commits on main (ntfy title encoding,
  deleted-agent guard, credential clearing on imported endpoint change).
- Space publication: BLOCKED by Muse content review (2026-12-22); code 1:1
  lives here, runtime 1:1 outside Muse stays GATED above.

No secrets, no database, no host configuration in this export (scrubbed
2026-12-22; full secret scan pending CI).
