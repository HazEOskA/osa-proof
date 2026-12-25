# OSA Widget Engine (OSA-WIDGET-ENGINE-001 rev 1)

One engine for ten Android widgets, in one APK (Android 12 or later).

| Part | State |
|---|---|
| `core`: registry, SQLite store, event bus, dispatcher, Gate 0, command 0, offline queue, adapters, views | Tested on the JVM and against live local runtimes |
| `app`: Glance widgets, Room, Keystore keys, WorkManager sync, set-up screen | Tested on an emulator (API 34). Not tested on a Samsung |
| YARD, ZERO, CASH GUARD | Built |
| CAPSULE, KARCZMA, TOKYO (P1), PIT STOP, DOJO, BRAIN, PROOF (P2) | Listed only. `place()` refuses them |
| `DolinaKrzemowa` template | Reads the data in the core. The app has no way to bring that file in yet |

`.github/workflows/widget-engine.yml` builds the APK, runs the tests and draws the widgets on each push to `feat/osa-widget-engine-001`.
The APK has a debug signature. The key is kept in the Actions cache: if that is lost, a new APK needs an uninstall first.

## Rules in the code

- **Status.** `ONLINE` needs a successful answer younger than 30 minutes. Network failure is `OFFLINE`, an old answer `STALE`, all else `UNKNOWN`.
- **Gate 0.** The action waits for an ECDSA P-256 signature over a digest of project, instance, action, arguments and expiry (5 minutes, one use). The private key is in the Android Keystore and signs only right after a fingerprint, face or screen lock.
- **Command 0.** The latch is set before the first request. It covers all projects. `CONFIRMED` comes only from state read back from the runtime. While the latch holds, `sync()` stops again whatever woke up. STOP itself needs no signature, but on a widget it takes two taps within 10 seconds; `resume` needs a signature.
- **Offline.** Only `cancel_mission` and STOP wait for the network. A signed action older than 24 hours is dropped. `run_mission` is never sent twice.
- **Costs.** An unknown price is never 0. `run_mission` needs a monthly limit that is not used up.

## Adapters

| Runtime | Read | STOP |
|---|---|---|
| OSA Proof | `GET /missions` | `POST /missions/:id/cancel`. A mission in `EXECUTING` or `VERIFYING` cannot be cancelled there, so the engine reports `REFUSED` |
| NeurOSA | `GET /api/v1/projects/:id/state` | `POST .../stop`, token with `human:stop` |
| APR Mission Control 0.3.0 | `GET /api/state` | None: `UNSUPPORTED` |
| MCP Gate | None. Private repo, contract not read | `UNSUPPORTED` |

Karczma has `tavernStop` with `stop_ack` on `feat/evening-local-sync-2026-12-22` (not merged). It belongs to P1.

`DolinaKrzemowa` reads the `data.json` of the existing Claude widget. That widget is not changed.

## Test

```
SQLITE_JDBC=/path/sqlite-jdbc-3.46.1.3.jar ./test.sh
```

It uses the Kotlin 2.0.21 compiler and JUnit inside a Gradle 8.14 distribution (`GRADLE_LIB`, default `/opt/gradle/lib`).
`OSA_LIVE=1` adds `LiveTest`. Start first, on loopback: OSA Proof on 3100 (`OSA_EXECUTION_MODE=fixture OSA_AUTH_MODE=session`),
APR Mission Control on 3200, NeurOSA Brain API on 3300 with project `osa`, scopes `human:stop,human:resume`, and its token in `NEUROSA_API_TOKEN`.
