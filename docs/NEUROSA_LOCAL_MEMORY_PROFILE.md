# N8 — OSA Proof: authenticated local NeurOSA profile

This profile is a separate, explicit opt-in beside the existing P0 runtime. It
does not update the installed `osa` command, overwrite a checkout, alter P0's
environment clearing, run a provider, or deploy anything.

## What this profile proves

It can write an operator statement, read the canonical event and receipt, recall
HISTORY in a new session, and run a real native SHA-256 tool whose verified proof
is saved to NeurOSA as `VERIFIED_RUNTIME`. The cross-repo test shuts down both OSA
and Brain processes, verifies the SQLite file, restarts on that same file and
checks the original receipt hashes. It also checks read-only and foreign-project
denials, a multi-project credential, STOP, credential revocation and corrupted
proof rejection.

These are real local HTTP and SQLite operations. No animation, fake persistence,
remote Hermes host, native Windows agent session or model answer is counted as
that proof. The model path is disabled in this profile. Existing OpenRouter
memory support still reports `OPENROUTER_MEMORY_UNSUPPORTED` in its normal route.

## Authentication and scope

`local-operator` means possession of a private randomly generated capability. It
does not assert a person's OAuth identity. Startup reads the fixed organization,
project, Brain ID and credentials from one private file. The API requires the
separate operator bearer token, a loopback socket, the exact `127.0.0.1:PORT` Host
header, and a matching Origin when an Origin is supplied. Developer login,
cookies and request-body organization/project fields cannot override this scope.

Every route passes authentication before dispatch. Only memory operations,
session/status reads, native SHA-256 execution and proof verification are enabled.
Provider, worker, deployment, mission and other integration routes are denied.
With `--ui`, the existing OSA dashboard receives a one-time browser launch ticket
and an HttpOnly SameSite=Strict cookie. The unchanged P0 static handler checks
that cookie and Origin before the separate server injects its operator bearer
into the internal API request. The operator/Brain tokens never enter browser JS.
The Memory screen offers verified note write/read, HISTORY after reload and
native SHA-256 with a persisted execution receipt. Model chat stays disabled. The
standard session authentication and existing OAuth/Preview behavior of other
profiles remain in place.

The operator token must be 32 random bytes encoded as 64 lower-case hexadecimal
characters. It must differ from the NeurOSA token. The file must be owned by the
current user and mode 0600 on POSIX. On Windows the implementation checks actual
ACL allow rules, accepting only the current account, SYSTEM and Administrators.
Missing access to the ACL check fails closed. The separate process removes
inherited provider/integration environment settings before startup. Credentials
are neither command-line arguments nor printed log values.

The authenticated process session expires after 24 hours. Restart the isolated
profile to create a fresh session. To revoke/rotate its operator capability,
stop that process, replace the private token and restart. NeurOSA grants and
tokens have their own server lifecycle; changing a project's STOP state is an
operator operation, not a permission given to a model.

## Private configuration

Create this file outside the source checkout. Values below are a schema example;
placeholders are intentionally not usable credentials.

```json
{
  "schema": "osa.local-memory-profile.v1",
  "host": "127.0.0.1",
  "port": 3112,
  "organizationId": "org_local",
  "projectId": "n8-notes",
  "operatorToken": "REPLACE_WITH_RANDOM_64_HEX_CHARACTERS",
  "neurosa": {
    "baseUrl": "http://127.0.0.1:8644",
    "token": "REPLACE_WITH_DEDICATED_BRAIN_CLIENT_TOKEN",
    "brainId": "OsaBrain"
  }
}
```

The NeurOSA credential needs scopes `brain:read`, `memory:read`, `memory:write`
and a grant `{ "projectId": "n8-notes", "read": true, "write": true }`.
Additional read grants are compatible because this adapter selects its project
explicitly. `legacy-all` is unnecessary. The organization is bound by OSA;
NeurOSA's project grants remain the actual upstream access boundary.

## Windows: start a separate installation

Use Node 24 and an isolated copy of this candidate, for example
`D:\OsaTechGPT\runtime\OSA-Proof-NeurOSA-N8`. Do not replace the existing
`OSA-Local-Runtime-P0-CLEAN` directory or the global `osa` junction.

From that candidate directory:

```powershell
npm ci --ignore-scripts
npm test
node scripts/build-dashboard.cjs
```

Prepare a new private directory before writing the configuration. These commands
grant access only to the current account and SYSTEM; use a new location so that
unrelated existing files are not changed.

```powershell
$profileDir = Join-Path $env:LOCALAPPDATA 'OSA-NeurOSA-N8'
if (Test-Path $profileDir) { throw 'Directory already exists; preserve and inspect it first.' }
New-Item -ItemType Directory -Path $profileDir | Out-Null
$profileSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls $profileDir /inheritance:r /grant:r "*${profileSid}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F'
if ($LASTEXITCODE -ne 0) { throw 'Private ACL creation failed.' }
$profilePath = Join-Path $profileDir 'memory-profile.json'
$operatorCapability = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$brainSecret = Read-Host 'Dedicated NeurOSA client token' -AsSecureString
$brainCredential = New-Object System.Net.NetworkCredential('', $brainSecret)
$profileValue = @{
  schema = 'osa.local-memory-profile.v1'
  host = '127.0.0.1'
  port = 3112
  organizationId = 'org_local'
  projectId = 'n8-notes'
  operatorToken = $operatorCapability
  neurosa = @{
    baseUrl = 'http://127.0.0.1:8644'
    token = $brainCredential.Password
    brainId = 'OsaBrain'
  }
}
$profileJson = $profileValue | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText($profilePath, $profileJson, (New-Object Text.UTF8Encoding($false)))
Remove-Variable profileValue, profileJson, operatorCapability, brainCredential, brainSecret
node bin/osa-memory.cjs --config $profilePath --check
node bin/osa-memory.cjs --config $profilePath --ui
```

The upstream Brain must already be running with the same project grant. The
configuration check verifies structure and privacy, not live upstream access.
The browser opens the existing dashboard. Select **Pamięć** to use the local
memory controls. The label **Operator lokalny** identifies this session; it does
not claim an OAuth login. `--ui --no-browser` starts the same host without opening
a browser. Its log names a private `ui-launch-*.json` file beside the configuration;
that file contains a single-use launch URL, is removed on shutdown, and should
not be shared. Without `--ui`, the launcher exposes only the bearer API for tools.

Keep the process in its own terminal; Ctrl+C stops only this instance. Removing
this isolated candidate/profile rolls it back; it does not touch the P0 runtime
or the Brain's stored documents.

From a second terminal, call the authenticated diagnostic without printing the
token or placing it in a process command line:

```powershell
$profilePath = Join-Path $env:LOCALAPPDATA 'OSA-NeurOSA-N8\memory-profile.json'
$localProfile = Get-Content -Raw -LiteralPath $profilePath | ConvertFrom-Json
$localOrigin = 'http://127.0.0.1:' + $localProfile.port
$localHeaders = @{ Authorization = 'Bearer ' + $localProfile.operatorToken }
Invoke-RestMethod -Uri ($localOrigin + '/memory/status') -Headers $localHeaders
Invoke-RestMethod -Method Post -Uri ($localOrigin + '/memory/diagnostic') -Headers $localHeaders -ContentType 'application/json' -Body '{}'
Remove-Variable localProfile, localHeaders
```

`AVAILABLE` means a valid authenticated probe. Diagnostic `VERIFIED` means the
listed live I/O checks passed; its `persistence_verified:false` intentionally
remains false because it does not restart the user's services. Only the separate
synthetic integration harness below performs that restart proof.

## API examples

All calls require `Authorization: Bearer OPERATOR_CAPABILITY`. This token is
distinct from the Brain's token. Do not copy it into chat messages or receipts.

| Request | JSON body / meaning |
|---|---|
| `GET /session` | Provider `local-operator`; server-issued organization/project |
| `GET /memory/status` | Probe only; no restart assurance |
| `POST /memory/remember` | `{"conversation_id":"note-1","text":"Synthetic operator note"}` |
| `POST /memory/recall` | `{"conversation_id":"new-session","query":"Synthetic"}` defaults to HISTORY |
| `POST /memory/recall` | `{"conversation_id":"current-check","query":"Synthetic","options":{"mode":"CURRENT"}}` |
| `POST /memory/recall` | `{"conversation_id":"action-check","query":"Synthetic","options":{"mode":"ACTIONABLE","scope":"EMAIL"}}` |
| `GET /memory/receipts/DOCUMENT_ID` | Canonical sealed event and receipt readback |
| `POST /memory/diagnostic` | `{}`; one synthetic event, idempotent retry, sourced recall |
| `POST /unified/execute` | `{"message":"Oblicz SHA-256 tekstu: test","execution_id":"exec_UUID"}` with a real UUID |
| `POST /unified/verify` | An existing `{team,mission,run}` proof bundle |

An operator statement is an authenticated observation, not verified semantic
truth. HISTORY preserves contradictions and later corrections. CURRENT only
reads approved lifecycle state. ACTIONABLE requires a separate explicit scope
and eligible references; it never grants execution permission by itself.
Recall may be truncated: use the cited canonical document to inspect all stored
content. Earlier receipt schemas remain valid without being upgraded to action
authorization.

## Reproducible integration gate

Install the NeurOSA checkout's frozen dependencies separately, then build/test
OSA. The checked-in workflow pins NeurOSA `5659fc65457a64166e842d7e72ac30f5c797fda7`.
It may be run against the N8 candidate too; the report records source hashes and
whether the working tree is modified, so a candidate is not mislabeled as main.

```powershell
$env:NEUROSA_SOURCE_DIR = 'D:\OsaTechGPT\runtime\NeurOSA-N8'
$env:NEUROSA_E2E_EVIDENCE_DIR = 'D:\OsaTechGPT\evidence\osa-neurosa-n8'
node scripts/test-neurosa-cross-repo-memory-e2e.cjs
```

For an actual browser gate, build the dashboard, install Playwright/Chromium in
an isolated test tools directory, and set `NEUROSA_E2E_UI=1`. Optional
`OSA_TEST_PLAYWRIGHT_MODULE` and `OSA_TEST_CHROMIUM_PATH` select absolute installed
locations; `OSA_TEST_CHROMIUM_MODULE` can select an installed packaged Chromium.
The browser runs with normal web security and Origin behavior. Packaged Chromium
options that disable web security or site isolation are removed. The test uses
the real Memory screen, writes a new marker, reloads, recalls it
without the marker in the query, verifies the source ID, computes SHA-256 and
reads the persisted execution receipt. It checks the HttpOnly cookie and that
the operator/Brain secrets never appear in browser requests or storage. It saves
a screenshot and JSON evidence. Existing public Google font stylesheet attempts
are blocked and counted in the test report; unexpected remote destinations fail
the test. The browser test is distinct from a native
Windows installation test.

On Linux use the same environment names with absolute local paths. The harness
always creates a new temporary database and random test credentials, starts its
own loopback child processes, and removes them afterward. It cannot accept an
existing production DB or remote service URL. The evidence JSON contains only
synthetic source/receipts, hashes and verdicts; tokens are checked for leakage.
On Windows the harness restricts only its newly created temporary directory ACL
before it writes test credentials; the profile must pass the real ACL check. If that
platform gate is unavailable, report BLOCKED rather than treating Linux evidence
as a Windows installation test.

## Diagnosis of the 18 December memory symptom

1. Establish which process actually runs. A Vercel UI with IndexedDB, the P0
   launcher, an MCP named `osa`, and this local OSA profile are different storage
   paths. A screen animation or active process alone does not prove memory I/O.
2. Authenticate the local profile and inspect `/session`, `/build/status` and
   `/memory/status`. A missing/invalid token is 401; a foreign Origin/Host is 403.
   Provider routes remain disabled even for a valid local operator.
3. Store a synthetic unique marker, retain its `document_id`, event/receipt hash,
   and read `/memory/receipts/ID`. Verify the original content and hash.
4. Query it in a new conversation using HISTORY and the explicit bound project.
   Empty CURRENT after observation import is expected. A truncated excerpt is
   not full-document loss. Query the correction text or read the canonical source.
5. If an older client omitted projectId, a credential with multiple project
   grants can correctly return 403. Use the explicit project/mode contract;
   widening grants to `legacy-all` is not a diagnosis or fix.
6. Preserve failed receipts/logs. An unconfirmed write is 502 and must not be
   labeled persisted. Compare the exact source SHA/file hashes and repeat the
   synthetic restart test on an isolated DB before changing any installed runtime.

Native Windows ACL behavior and the actual installed OSA process require their
own observed test. The Linux proof does not claim that Windows clients, Hermes,
Claude Code, Codex or OpenCode have been connected.
