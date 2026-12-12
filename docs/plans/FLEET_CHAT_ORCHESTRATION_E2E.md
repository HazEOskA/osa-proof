# Fleet Chat Orchestration E2E Implementation Plan

## Overview
Implement end-to-end fleet chat orchestration in JeversonChat, enabling multi-agent routing, model selection, builder mode, and MCP tool integration while maintaining proof-first architecture.

## Source Repositories
- **Osa-jev** (OSA-Local-Runtime/osa-proof): `app/api/glm-chat/route.ts`, `lib/jeff-routing.cjs`, `lib/model-catalog.cjs`
- **osa-proof** (Projects/osa-proof): `packages/adapters`, `packages/builder-core`, `packages/capabilities/src/mcp.ts`, `dashboard-src/src/views/JeversonChat.tsx`

## Stages (In Order)

### Stage 1: Unlock OpenRouter in JeversonChat
**Goal**: Remove hard reject for OpenRouter, route via existing gateway
- Remove `disabled` attribute from OpenRouter option in model selector
- Add OpenRouter provider support in nvidia.ts or new provider adapter
- Route OpenRouter requests through existing chat gateway
- Fail closed on missing key / unknown provider / token overflow

### Stage 2: Port Routing Logic from Osa-jev
**Goal**: Port `chooseModels`, `estimateInput`, `canFallback` from Osa-jev feat/jeff-streaming-router
- Create model routing utility in packages/adapters or new package
- Implement model catalog with provider/model metadata
- Add token estimation and fallback logic
- Unit tests for routing decisions

### Stage 3: Emit Execution Trace + Receipt Steps in Chat UI
**Goal**: Display live execution trace and receipt steps in JeversonChat
- Extend `UnifiedLiveProgress` to show trace events
- Add receipt verification status display
- Show APR verification steps
- Memory evidence visualization

### Stage 4: Agent Selection Hands Off to Tool
**Goal**: Agent selector (Coding/Research/Builder) triggers appropriate tool execution
- Connect agent picker to capability router
- Coding agent → builder-core / execution-force
- Research agent → fleet chat / MCP tools
- Builder agent → builder-core sandbox
- Maintain explicit approval gate for mutations

### Stage 5: Builder Mode: Description → Builder-Core Sandbox → Artifact + Receipt
**Goal**: Full builder pipeline from prompt to verified artifact
- Integrate `NativeBuilder` from `packages/builder-core` into chat delivery
- Builder mode creates sandbox workspace
- Execute agent in sandbox with prompt
- Return artifact + proof receipt + evidence
- Download/export artifact bundle

### Stage 6: MCP Tools via McpHttpIntegration + CapabilityCatalog
**Goal**: Expose MCP tools through capability catalog
- Register MCP tools in `CapabilityCatalog` via `McpHttpIntegration`
- Add MCP tool execution to agent runtime
- Tool calls emit evidence and receipts
- Fail closed on protocol/transport errors

### Stage 7: Hermes as Optional OpenRouter Model
**Goal**: Make Hermes an optional model choice, not mandatory agent
- Remove Hermes as required agent from AGENTS list
- Add Hermes as model option when OpenRouter configured
- Hermes provides analysis/proposals only, no execution authority
- User chooses model/agent freely

## Constraints
- No proof-core receipt changes unless required for chat evidence
- Fail closed on missing key / unknown provider / token overflow
- Full `npm test` green before any merge
- User chooses; do not force model or agent
- Do not merge. Open PR against main when tests pass.

## Acceptance Criteria
1. OpenRouter selectable and functional when key configured
2. Model routing chooses optimal provider based on task
3. Live trace shows all execution phases with receipts
4. Agent picker routes to correct tool/executor
5. Builder mode produces downloadable artifact with proof
6. MCP tools discoverable and executable via catalog
7. Hermes optional, selectable as OpenRouter model
8. All existing tests pass + new tests for each stage
