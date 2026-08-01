# Phase 4 Direct Room Rerouting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preview and atomically commit deterministic canonical reroutes for eligible rectangular room move/resize gestures.

**Architecture:** A single pure canonical router owns dirty-route selection, eligibility, conservative geometry and deterministic orthogonal A*. `MoveRoom` and `ResizeRoom` invoke it during command preparation, so detached previews and commits share one implementation. Typed no-path context propagates through the Zustand store to a canvas-local diagnostic banner.

**Tech Stack:** TypeScript, Vitest, Zustand, Immer, React 18, PixiJS 7, canonical fixed-point geometry, Node 22 through Podman.

## Global Constraints

- Follow `AGENTS.md`: docs first, small TDD patches, full verification, docs sync.
- `MapDocumentV2` remains the only semantic model in the canonical path.
- The router uses canonical units only; no React, Pixi, DOM, pixels, RNG or clock.
- Lattice spacing is exactly 512 canonical units with tie-to-lower projection.
- Legacy `reconcileAttachedCorridor` and `autoRouteCorridor` must not enter the canonical import graph.
- Reject dirty routes with internal locked points or any incoming/outgoing/transitive `corridorPoint` relation.
- Never implicitly detach endpoints or partially commit room geometry on routing failure.
- Preserve unaffected route normalized JSON exactly.
- Run all tests under Node 22 with at most two Vitest workers.
- Start execution only after committing the verified Phase 2-3 working tree as a clean baseline; each task then stages only its owned delta.

---

### Task 1: Canonical Geometry Kernel And Terminal Connectors

**Files:**
- Create: `src/domain/canonicalRouteRouter.ts`
- Create: `src/domain/__tests__/canonicalRouteRouter.test.ts`
- Create: `src/testing/canonicalRoutingFixtures.ts`
- Modify: `src/domain/index.ts`

**Interfaces:**
- Consumes: `MapDocumentV2`, `MapDeck`, `Route`, `StableId`, `IntPoint`, `pointInPolygonGeometry`.
- Produces:

```ts
export const CANONICAL_ROUTE_LATTICE_UNITS = 512 as const

export type RouteNoPathReason =
  | 'blocked-stub'
  | 'outside-envelope'
  | 'structural-void'
  | 'obstacle'

export type RouteRepairHint = 'cancel' | 'move-room'

export interface RouteNoPathContext {
  readonly deckId: StableId
  readonly routeId: StableId
  readonly span: { readonly start: IntPoint; readonly end: IntPoint }
  readonly reason: RouteNoPathReason
  readonly blockerEntityIds: readonly StableId[]
  readonly repairHints: readonly RouteRepairHint[]
}

export interface CanonicalRoutingGeometryCache {
  readonly size: number
  get(documentHash: string, deck: MapDeck): CanonicalRoutingStaticGeometry
}

export interface CanonicalRoutingStaticGeometry {
  readonly deckId: StableId
  readonly envelope: MultiPolygon
  readonly blockingVoids: readonly StructuralVoid[]
  readonly rooms: readonly Room[]
  readonly lockedRouteIds: readonly StableId[]
}

export function createCanonicalRoutingGeometryCache(
  maxEntries?: number
): CanonicalRoutingGeometryCache
```

- [ ] **Step 1: Add deterministic geometry fixtures**

Create `canonicalRoutingFixtures.ts` with these exported helpers:

```ts
export function canonicalRectangle(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): MultiPolygon

export interface DirectRerouteFixtureOptions {
  readonly structuralVoids?: readonly StructuralVoid[]
  readonly corridorPointTopology?: 'none' | 'incoming' | 'outgoing' | 'transitive'
  readonly internalLockedPoint?: boolean
  readonly lockedObstacleRoute?: boolean
  readonly collisionOnlyRoute?: boolean
}

export function createDirectRerouteFixture(
  options?: DirectRerouteFixtureOptions
): MapDocumentV2
```

The default fixture contains a rectangular envelope, two attached rectangular rooms, one direct route, one unrelated route and stable IDs. Coordinates are multiples of 512.

- [ ] **Step 2: Write failing lattice and connector tests**

Add tests proving:

```ts
expect(projectToHalfCell(768)).toBe(512)
expect(projectToHalfCell(769)).toBe(1024)
expect(projectToHalfCell(-768)).toBe(-1024)
```

Add wall-terminal cases where only the outward-normal candidate is accepted, a corner-near port returns `blocked-stub`, and an off-lattice terminal chooses the shortest candidate then lexical order.

- [ ] **Step 3: Run the focused test and confirm red**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts --maxWorkers=2
```

Expected: FAIL because `canonicalRouteRouter` exports do not exist.

- [ ] **Step 4: Implement the minimal geometry kernel**

In `canonicalRouteRouter.ts`, implement and export for focused testing:

```ts
export function projectToHalfCell(value: number): number

export interface TerminalConnectorInput {
  readonly terminal: IntPoint
  readonly wallSide?: WallSide
  readonly safetyPadding: number
  readonly roomGeometry?: RectRoomGeometry
}

export function terminalConnectorCandidates(
  input: TerminalConnectorInput,
  segmentIsTraversable: (start: IntPoint, end: IntPoint) => boolean
): readonly (readonly IntPoint[])[]
```

Use integer arithmetic. Exact half-cell ties choose the lower coordinate. Build H/V and V/H candidates to one projected intersection and discard diagonal/zero duplicate segments. A wall anchor always includes one mandatory 512-unit outward-normal edge even when the anchor is already on the lattice; candidate projection begins after that edge.

- [ ] **Step 5: Add conservative edge-predicate tests**

Cover full-edge checks, not only endpoint checks:

- capsule padding `ceil(width / 2 + clearance)`;
- room collision and exact endpoint portal carve;
- endpoint room re-entry rejection;
- envelope erosion;
- non-traversable void rejection and traversable void pass-through;
- odd route width rounding;
- unaffected route-target lock path as an obstacle;
- an unrelated polygon room blocks the route while the changed room remains rectangular;
- cache reuse for the same hash/deck, miss on changed hash, oldest-entry eviction on the ninth insertion with the default eight-entry limit, and no cache data in serialized documents.

- [ ] **Step 6: Run the geometry tests and confirm red**

Run the Step 3 command. Expected: FAIL on clearance, polygon-obstacle and cache assertions.

- [ ] **Step 7: Implement the edge predicate and bounded cache**

Add an internal route-specific predicate that samples all critical intersections and verifies the padded orthogonal segment against polygon boundaries, rectangular and polygon rooms, and locked route segments. Implement the portal as the exact closed strip from the design; reject ports within `padding` of a corner. Key static geometry with `normalizedDocumentHash(originalDocument)` plus deck ID in an insertion-ordered cache capped at eight entries.

- [ ] **Step 8: Run focused tests and typecheck**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts src/geometry/__tests__/rasterize.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run typecheck
```

Expected: PASS.

- [ ] **Step 9: Commit the geometry kernel**

```bash
git add src/domain/canonicalRouteRouter.ts src/domain/__tests__/canonicalRouteRouter.test.ts src/testing/canonicalRoutingFixtures.ts src/domain/index.ts
git commit -m "feat: add canonical routing geometry"
```

---

### Task 2: Deterministic Orthogonal A* And Stable Paths

**Files:**
- Modify: `src/domain/canonicalRouteRouter.ts`
- Modify: `src/domain/__tests__/canonicalRouteRouter.test.ts`

**Interfaces:**
- Consumes: Task 1 edge predicate and connector candidates.
- Produces:

```ts
export interface DirectRouteRequest {
  readonly deck: MapDeck
  readonly route: Route
  readonly start: IntPoint
  readonly end: IntPoint
}

export type DirectRouteResult =
  | { readonly ok: true; readonly path: OrthogonalPath }
  | {
      readonly ok: false
      readonly code: 'route-no-path'
      readonly message: string
      readonly context: RouteNoPathContext
    }

export function routeDirectCanonicalPath(request: DirectRouteRequest): DirectRouteResult
```

- [ ] **Step 1: Write failing deterministic A* tests**

Add tests for cost ordering: shortest length, then fewer bends, then previous-edge reuse, then direction order `east, south, west, north`, then lexical coordinate key. Reorder fixture room/route arrays and assert identical path JSON.

- [ ] **Step 2: Write failing path-ID tests**

Assert endpoint point IDs survive, generated IDs have these forms, and repeated routing is byte-identical:

```text
path-point-{routeId}-reroute-{digest}-{index}
path-segment-{routeId}-reroute-{digest}-{index}
```

Assert an unchanged coordinate sequence returns the original `route.path` object.

Define the production digest contract in the test: serialize coordinates as
`x,y;x,y` in path order, hash UTF-16 code units with 32-bit FNV-1a, and format
the unsigned result as eight lowercase hexadecimal characters.

- [ ] **Step 3: Confirm tests fail**

Run the Task 1 focused Vitest command. Expected: FAIL because A* is not implemented.

- [ ] **Step 4: Implement bounded deterministic A***

Represent state keys as `x,y,direction`. Use a binary heap or sorted priority queue with a complete comparator over cost tuple and key. Derive finite search bounds from the envelope bounds. Sort every neighbor sequence and blocker list. Compact duplicate/collinear points only after a route succeeds.

- [ ] **Step 5: Implement deterministic path IDs**

Implement `coordinateSequenceDigest(points: readonly IntPoint[]): string` in
the production router with the exact FNV-1a contract above; do not import from
`src/testing`. Wrap generated ID strings with `stableId(...)`. Preserve existing
endpoint IDs, build segment IDs after point compaction, and validate every
segment as non-zero and orthogonal.

- [ ] **Step 6: Implement deterministic failure attribution**

Return connector-specific `outside-envelope`, `structural-void` or `blocked-stub` only under the design's terminal rules. Return `obstacle` with an empty blocker list after exhausted A*. Always include `['cancel', 'move-room']`.

- [ ] **Step 7: Run tests and commit**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run typecheck
git add src/domain/canonicalRouteRouter.ts src/domain/__tests__/canonicalRouteRouter.test.ts
git commit -m "feat: route canonical orthogonal paths"
```

---

### Task 3: Dirty Selection And Eligibility Gate

**Files:**
- Modify: `src/domain/canonicalRouteRouter.ts`
- Modify: `src/domain/__tests__/canonicalRouteRouter.test.ts`
- Modify: `src/testing/canonicalRoutingFixtures.ts`

**Interfaces:**
- Consumes: `createMapDependencyIndex`, Task 2 direct path routing.
- Produces:

```ts
export type CanonicalRouteRouterResult =
  | {
      readonly ok: true
      readonly deck: MapDeck
      readonly dirtyRouteIds: readonly StableId[]
    }
  | {
      readonly ok: false
      readonly code: 'route-no-path'
      readonly message: string
      readonly context: RouteNoPathContext
    }
  | {
      readonly ok: false
      readonly code:
        | 'path-point-locked'
        | 'route-reconciliation-required'
        | 'document-locked'
        | 'layer-locked'
      readonly message: string
    }

export function rerouteCanonicalRoomRoutes(
  originalDocument: MapDocumentV2,
  candidateDeck: MapDeck,
  changedRoomId: StableId,
  cache?: CanonicalRoutingGeometryCache
): CanonicalRouteRouterResult
```

The production function uses one module-local eight-entry cache when `cache` is
omitted. Tests inject an isolated cache.

- [ ] **Step 1: Write failing dirty-set tests**

Assert the sorted seed union contains room-dependent routes and a collision-only route intersecting old/new inflated room bounds. Assert an unrelated route's normalized JSON remains exact.

- [ ] **Step 2: Write failing eligibility tests**

Use fixture options to cover incoming, outgoing and transitive `corridorPoint` topology. Every case must return `route-reconciliation-required` before any route changes. Cover attached locked endpoint and internal locked point returning `path-point-locked`.

Cover document, deck, layer and dirty route-target locks with their existing
codes. Add exact connector failures for `outside-envelope`, one shared
non-traversable void producing `structural-void` with its stable blocker ID, and
generic exhausted search producing `obstacle` with an empty blocker list.

Pin the structural-void case to envelope `(0,0)-(8192,8192)`, moving room
`room-moving` at `{ x: 1024, y: 2048, width: 2048, height: 2048 }`, east port at
offset `0.5`, target room at `{ x: 5120, y: 2048, width: 2048, height: 2048 }`,
route width `1024`, void `void-stub` covering `(3584,4608)-(4608,5632)`, and move
delta `{ x: 0, y: 2048 }`. Expect `route-no-path`, reason `structural-void`,
blockers `['void-stub']`, and hints `['cancel', 'move-room']`.

- [ ] **Step 3: Confirm tests fail**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts src/domain/__tests__/mapDependencyIndex.test.ts --maxWorkers=2
```

Expected: FAIL because deck-level rerouting does not exist.

- [ ] **Step 4: Implement seed selection and preflight**

Build all seeds before mutation. Inspect both anchors and `linkedRouteIds`; use `routesAffectedByRoute` for transitive closure. Reject any route-to-route relation. Apply existing document/deck/layer/route lock policy before A*.

- [ ] **Step 5: Reroute eligible routes on a detached deck**

Clone only the candidate deck required by the pure operation. Resolve candidate anchor positions, route each lexical ID, and replace only changed paths. Return the complete deck and sorted dirty IDs. Validate no unaffected route content changed.

- [ ] **Step 6: Run tests and commit**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts src/domain/__tests__/mapDependencyIndex.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run typecheck
git add src/domain/canonicalRouteRouter.ts src/domain/__tests__/canonicalRouteRouter.test.ts src/testing/canonicalRoutingFixtures.ts
git commit -m "feat: reroute dirty canonical room routes"
```

---

### Task 4: Move/Resize Command Integration And Typed Context

**Files:**
- Modify: `src/domain/editorCommands.ts`
- Modify: `src/domain/__tests__/editorCommands.test.ts`
- Modify: `src/domain/index.ts`

**Interfaces:**
- Consumes: `rerouteCanonicalRoomRoutes` from Task 3.
- Produces:

```ts
export type EditorRejectionContext = RouteNoPathContext

interface RejectedEditorTransactionBase {
  readonly status: 'rejected'
  readonly message: string
  readonly commandIndex: number
  readonly baseHash: string
  readonly nextHash: string
  readonly candidate: MapDocumentV2
}

export type RejectedEditorTransaction = RejectedEditorTransactionBase & (
  | { readonly code: 'route-no-path'; readonly context: EditorRejectionContext }
  | {
      readonly code: Exclude<EditorRejectionCode, 'route-no-path'>
      readonly context?: never
    }
)
```

- [ ] **Step 1: Write failing command tests**

Add one eligible move and resize that require new bends and now return `ready`. Assert dirty paths avoid obstacles, unrelated route JSON is exact, and the base remains unchanged.

- [ ] **Step 2: Write failing rejection-context tests**

Create a no-path room transform and assert `code: 'route-no-path'`, route/span context, unchanged candidate JSON/hash and no partial room movement. Retain tests proving attach/detach commands still use Phase 3 reconciliation.

- [ ] **Step 3: Confirm tests fail**

Run editor command and router tests. Expected: old `route-reconciliation-required` behavior fails the new assertions.

- [ ] **Step 4: Extend command rejection transport**

Add `route-no-path` to `EditorRejectionCode`. Give `CommandRejection` constructor
overloads so `route-no-path` requires `EditorRejectionContext` and every other
code rejects a context argument. Copy the required context into the
discriminated `RejectedEditorTransaction` in `prepareEditorTransaction`.

- [ ] **Step 5: Integrate router into room commands**

After candidate room geometry changes, call the router only when the changed room
is rectangular. Preserve the current unattached polygon move behavior and the
existing attached-polygon rejection. Convert a router failure to
`CommandRejection` and replace the candidate deck with success output. Keep
`reconcileRouteDependents` for attach/detach; remove room-only endpoint
reconciliation only when no remaining caller uses it.

- [ ] **Step 6: Run tests and commit**

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts src/domain/__tests__/editorCommands.test.ts src/domain/__tests__/mapDependencyIndex.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run typecheck
git add src/domain/editorCommands.ts src/domain/__tests__/editorCommands.test.ts src/domain/index.ts
git commit -m "feat: reroute room transform commands"
```

---

### Task 5: Atomic Preview, Store Diagnostics And Gesture Semantics

**Files:**
- Modify: `src/store/editorStore.ts`
- Modify: `src/store/__tests__/editorStore.test.ts`
- Modify: `src/ui/canvas/roomTransformGesture.ts`
- Modify: `src/ui/canvas/__tests__/roomTransformGesture.test.ts`

**Interfaces:**
- Consumes: typed rejected transaction context from Task 4.
- Produces: `EditorDiagnostic.context?: EditorRejectionContext`; unchanged public gesture API.

- [ ] **Step 1: Write failing store tests**

Assert a rerouted preview candidate equals the eventual committed normalized JSON, multiple preview updates create no history, one commit creates one entry, and undo restores exact JSON/hash.

- [ ] **Step 2: Write failing no-op and no-path tests**

Assert an identical snapped update preserves the exact existing preview object
and does not call the store's `beginPreview` a second time. Assert
`route-no-path` clears preview, preserves document/history/redo references and
keeps structured context in `diagnostics[0]`.

- [ ] **Step 3: Write failing gesture tests**

Assert move and resize previews include rerouted segments, final commit equals preview JSON, and no-path/cancellation preserve initial hash/history.

- [ ] **Step 4: Confirm tests fail**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/store/__tests__/editorStore.test.ts src/ui/canvas/__tests__/roomTransformGesture.test.ts --maxWorkers=2
```

Expected: context is missing and duplicate transform updates call
`beginPreview` again.

- [ ] **Step 5: Propagate context and preserve no-op preview**

Copy typed context through `StoreRejectedResult`, `diagnosticFromResult`, rejected
execute and rejected preview. Before calling `beginPreview`, compare the new
canonical transform command with the gesture-owned preview transaction; if
equal, return a local `noop` result and preserve preview identity. In
`beginPreview`, also preserve the current preview object on a semantic `noop`.
Replace `ownedPreview` on `ready` and clear it on `rejected`.

- [ ] **Step 6: Run tests and commit**

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/store/__tests__/editorStore.test.ts src/ui/canvas/__tests__/roomTransformGesture.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run typecheck
git add src/store/editorStore.ts src/store/__tests__/editorStore.test.ts src/ui/canvas/roomTransformGesture.ts src/ui/canvas/__tests__/roomTransformGesture.test.ts
git commit -m "feat: preserve atomic reroute previews"
```

---

### Task 6: Diagnostic Banner, Corpus Journeys, Docs And Visual Gate

**Files:**
- Create: `src/ui/panels/editorDiagnosticBannerModel.ts`
- Create: `src/ui/panels/EditorDiagnosticBanner.tsx`
- Create: `src/ui/panels/__tests__/editorDiagnosticBannerModel.test.tsx`
- Modify: `src/ui/panels/index.ts`
- Modify: `src/ui/layout/EditorLayout.tsx`
- Modify: `src/ui/canvas/__tests__/canonicalCanvasProjection.test.ts`
- Modify: `src/store/__tests__/editorDocumentController.test.ts`
- Modify if acceptance exposes defects: `src/domain/canonicalRouteRouter.ts`
- Modify if acceptance exposes defects: `src/domain/editorCommands.ts`
- Modify if acceptance exposes defects: `src/store/editorStore.ts`
- Modify if acceptance exposes defects: `src/ui/canvas/roomTransformGesture.ts`
- Modify if acceptance exposes defects: `src/ui/canvas/canonicalCanvasProjection.ts`
- Modify: `docs/DEVELOPMENT_PLAN.md`
- Modify: `docs/EXECUTION_ROADMAP.md`

**Interfaces:**
- Consumes: `EditorDiagnostic.context`, canonical preview projection, generated corpus.
- Produces:

```ts
export interface EditorDiagnosticBannerModel {
  readonly routeId: StableId
  readonly reason: RouteNoPathReason
  readonly hint: string
}

export function editorDiagnosticBannerModel(
  diagnostics: readonly EditorDiagnostic[]
): EditorDiagnosticBannerModel | null
```

- [ ] **Step 1: Write failing banner-model tests**

Assert unrelated diagnostics return `null`; `route-no-path` returns route ID, reason and these exact hint strings:

```text
cancel    -> Cancel the room change.
move-room -> Move the room to another position.
```

Use `renderToStaticMarkup` from `react-dom/server` to assert the component
contains `role="alert"` and `aria-live="assertive"` without adding a DOM test
dependency.

- [ ] **Step 2: Run banner tests and confirm red**

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/ui/panels/__tests__/editorDiagnosticBannerModel.test.tsx --maxWorkers=2
```

Expected: FAIL because model and component modules do not exist.

- [ ] **Step 3: Implement model and accessible component**

Render the first route no-path model with `role="alert"` and `aria-live="assertive"`. Place `EditorDiagnosticBanner` in the relative canvas wrapper after `MapCanvas`, using an absolute top-centred non-interactive error surface.

- [ ] **Step 4: Run banner tests and confirm green**

Run the Step 2 command. Expected: PASS.

- [ ] **Step 5: Add projection and pinned corpus acceptance tests**

Project a rerouted preview and assert projected segments and IDs match the
candidate. Pin these exact move cases:

```ts
const pins = [
  {
    fixtureId: 'ship-courier-xs',
    deckId: stableId('mapjson-deck-223bbbcb'),
    roomId: stableId('room-83fa7d9b'),
    delta: { x: 0, y: -512 },
    dirtyRouteIds: [stableId('corridor-edge-12')],
  },
  {
    fixtureId: 'station-research-xs',
    deckId: stableId('mapjson-deck-496125f7'),
    roomId: stableId('room-1189384'),
    delta: { x: 512, y: 0 },
    dirtyRouteIds: [stableId('corridor-edge-0')],
  },
  {
    fixtureId: 'outpost-mining-xs',
    deckId: stableId('mapjson-deck-2e8a8adc'),
    roomId: stableId('room-eecb6a29'),
    delta: { x: 0, y: -512 },
    dirtyRouteIds: [stableId('corridor-edge-40')],
  },
] as const
```

For each fixture, snapshot every route outside `dirtyRouteIds` before preview
and assert exact normalized route JSON after commit. Assert one history entry and
exact undo hash. Add the station resize geometry
`{ kind: 'rect', x: 11264, y: 3072, width: 2048, height: 3072 }`.

- [ ] **Step 6: Run acceptance tests and correct owning files**

Run the combined command below. If an assertion fails, correct only its owning
router, command, store, gesture or projection file, then rerun until green.

- [ ] **Step 7: Run the combined Phase 4 tests**

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts src/domain/__tests__/editorCommands.test.ts src/store/__tests__/editorStore.test.ts src/store/__tests__/editorDocumentController.test.ts src/ui/canvas/__tests__/roomTransformGesture.test.ts src/ui/canvas/__tests__/canonicalCanvasProjection.test.ts src/ui/panels/__tests__/editorDiagnosticBannerModel.test.tsx --maxWorkers=2
```

Expected: PASS.

- [ ] **Step 8: Run the full Node 22 gate**

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run check
```

Expected: all tests, lint, typecheck, generator boundary and build pass; pre-existing warnings are reported separately.

- [ ] **Step 9: Run browser visual verification**

Start the app with:

```bash
podman run -d --name maptool-phase4-visual -p 4173:4173 -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run dev -- --host 0.0.0.0 --port 4173
```

Use Playwright at `http://127.0.0.1:4173` with desktop `1440x900` and mobile
`390x844` viewports. Verify:

1. Generate and apply one eligible map.
2. Drag an eligible attached room around an obstacle; route preview updates before mouseup.
3. Mouseup commits the displayed path and enables one undo step.
4. Undo restores room and route drawing.
5. Drag into a no-path position; banner is legible and mouseup commits nothing.
6. Escape and pointer cancellation restore the original drawing.
7. Window blur and switching the tab to hidden cancel the preview and preserve history.
8. Capture screenshots and inspect browser console errors.

Stop the server after Playwright verification:

```bash
podman rm -f maptool-phase4-visual
```

- [ ] **Step 10: Synchronize docs**

Record exact test counts and local visual evidence. Mark only direct eligible room rerouting complete; retain locked-span and `corridorPoint` remapping as remaining Phase 4 work.

- [ ] **Step 11: Commit integration evidence**

```bash
git add src/domain/canonicalRouteRouter.ts src/domain/editorCommands.ts src/store/editorStore.ts src/ui/canvas/roomTransformGesture.ts src/ui/canvas/canonicalCanvasProjection.ts src/ui/panels/editorDiagnosticBannerModel.ts src/ui/panels/EditorDiagnosticBanner.tsx src/ui/panels/__tests__/editorDiagnosticBannerModel.test.tsx src/ui/panels/index.ts src/ui/layout/EditorLayout.tsx src/ui/canvas/__tests__/canonicalCanvasProjection.test.ts src/store/__tests__/editorDocumentController.test.ts docs/DEVELOPMENT_PLAN.md docs/EXECUTION_ROADMAP.md
git commit -m "feat: complete direct room rerouting"
```
