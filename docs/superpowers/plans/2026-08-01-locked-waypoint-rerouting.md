# Phase 4 Locked-Waypoint Rerouting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve every locked canonical path point while room move/resize reroutes only the automatic geometry between required terminals.

**Architecture:** Extend the existing canonical router with one shared-budget span solver over `start -> locked points -> end`, then stitch successful spans while protecting source point records. The existing command, preview, history, collision, and diagnostic boundaries remain unchanged; only the internal-lock eligibility rule becomes routable.

**Tech Stack:** TypeScript, Vitest, Zustand, Immer, React 18, PixiJS 7, canonical fixed-point geometry, Node 22 through Podman.

## Global Constraints

- Follow `AGENTS.md`: docs first, small TDD patches, full verification, docs sync.
- Follow `docs/superpowers/specs/2026-08-01-locked-waypoint-rerouting-design.md` exactly.
- `MapDocumentV2` remains the only semantic model; do not change schema version, parser, or migrations.
- Lattice spacing remains exactly 512 canonical units with tie-to-lower projection.
- The complete route shares exactly 4,096 charged live expansions across all spans.
- Charge one expansion only after popping a non-stale, non-goal state and immediately before evaluating neighbors.
- Connectors, stale queue entries, and goal-state pops consume zero expansions.
- Preserve each locked point's ID, position, `locked` value, and source order.
- A locked point does not imply either adjacent segment is locked.
- Only the first span start and final span end may use room/door portal egress.
- Preserve unaffected route normalized JSON exactly and reject all failures atomically.
- Keep `corridorPoint` reconciliation, locked segments, waypoint editing, and background composition out of scope.
- Run Node commands in `node:22-bookworm` through Podman and cap Vitest at two workers.
- Do not create git commits unless the user explicitly requests them.

---

### Task 1: Shared-Budget Locked Span Solver

**Files:**
- Modify: `src/domain/canonicalRouteRouter.ts:904-1219`
- Modify: `src/domain/__tests__/canonicalRouteRouter.test.ts:740-1084`

**Interfaces:**
- Consumes: existing `terminalRoutingInput`, `terminalConnectorCandidates`, `searchLattice`, collision classifiers, and `DirectRouteRequest`.
- Produces these private router units:

```ts
interface RouteSearchBudget {
  remainingExpansions: number
}

interface RequiredRouteTerminal {
  readonly position: IntPoint
  readonly sourcePoint: Route['path']['points'][number]
  readonly input: TerminalRoutingInput
}

type RoutedSpanResult =
  | { readonly ok: true; readonly points: readonly IntPoint[] }
  | Extract<DirectRouteResult, { readonly ok: false }>
```

- Keeps the existing public `routeDirectCanonicalPath(request): DirectRouteResult` signature.

- [ ] **Step 1: Write failing locked-span behavior tests**

In `canonicalRouteRouter.test.ts`, add a helper that replaces the direct route's
path without changing its anchors:

```ts
function withRoutePath(
  deck: MapDeck,
  points: Route['path']['points'],
): { readonly deck: MapDeck; readonly route: Route } {
  const source = deck.routes[0]
  const route = {
    ...source,
    path: {
      kind: 'orthogonal' as const,
      points,
      segmentIds: points.slice(1).map((_, index) => stableId(`source-segment-${index}`)),
    },
  }
  return { deck: { ...deck, routes: [route] }, route }
}
```

Add tests with one and two internal locked points. Assert successful output visits
their positions in source order and remains canonical:

```ts
const locked = route.path.points.filter(point => point.locked)
const result = routeDirectCanonicalPath({ deck, route, start, end })
expect(result.ok).toBe(true)
if (!result.ok) throw new Error(result.message)
expect(result.path.points.filter(point => point.locked).map(point => point.position))
  .toEqual(locked.map(point => point.position))
expectCanonicalPath(result.path)
```

Cover an off-lattice internal point such as `{ x: 8 * U + 1, y: 5 * U }` and
assert every resulting edge is orthogonal and repeated calls return equal JSON.

- [ ] **Step 2: Add portal-isolation and coincident-terminal RED tests**

Create an internal locked point inside a non-owner room and assert
`route-no-path / obstacle`; this proves internal terminals cannot borrow either
outer endpoint portal. Add paths where the first locked point revisits the start
coordinate and where consecutive locked points revisit the same coordinate after
intervening source edges. Assert the first coincident required span is reported:

```ts
expect(result).toMatchObject({
  ok: false,
  code: 'route-no-path',
  context: {
    reason: 'obstacle',
    span: { start: repeatedPosition, end: repeatedPosition },
  },
})
```

- [ ] **Step 3: Run focused tests and confirm RED**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts --maxWorkers=2
```

Expected: the existing direct router either drops internal locked points or the
dirty eligibility path rejects them; new preservation assertions fail.

- [ ] **Step 4: Refactor exact expansion charging into a shared budget**

Change `searchLattice` to consume a caller-owned budget:

```ts
function searchLattice(
  startConnector: readonly IntPoint[],
  endConnector: readonly IntPoint[],
  route: Route,
  bounds: ReturnType<typeof envelopeLatticeBounds>,
  edgeIsTraversable: (start: IntPoint, end: IntPoint) => boolean,
  budget: RouteSearchBudget,
): SearchLatticeResult
```

Replace the local counter at the current expansion point with:

```ts
if (budget.remainingExpansions === 0) return { status: 'budget-exhausted' }
budget.remainingExpansions -= 1
```

Do not decrement before stale-state or goal-state handling. A direct route creates
`{ remainingExpansions: CANONICAL_ROUTE_MAX_EXPANSIONS }`, preserving the current
4,096/4,097 behavior.

- [ ] **Step 5: Extract one-span routing without path construction**

Move the current connector validation, classifiers, and `searchLattice` call into
a private `routeCanonicalSpan` that accepts explicit `startInput`, `endInput`, and
the shared budget. Build failures from a span-scoped request:

```ts
const spanRequest: DirectRouteRequest = {
  ...request,
  start: startInput.terminal,
  end: endInput.terminal,
}
```

Return compacted coordinates on success, but do not create path records or IDs in
this function.

- [ ] **Step 6: Route the ordered required-terminal sequence**

Build terminal inputs as follows:

```ts
const sourcePoints = request.route.path.points
const terminals: RequiredRouteTerminal[] = [
  {
    position: request.start,
    sourcePoint: sourcePoints[0],
    input: terminalRoutingInput(
      request.deck,
      request.route.startAnchor,
      request.start,
      padding,
    ),
  },
  ...sourcePoints.slice(1, -1)
    .filter(point => point.locked)
    .map(point => ({
      position: point.position,
      sourcePoint: point,
      input: { terminal: point.position, safetyPadding: padding },
    })),
  {
    position: request.end,
    sourcePoint: sourcePoints[sourcePoints.length - 1],
    input: terminalRoutingInput(
      request.deck,
      request.route.endAnchor,
      request.end,
      padding,
    ),
  },
]
```

Before search, return `route-no-path / obstacle` for the first adjacent equal
terminal pair. Route spans in order with one shared budget. Pass portal-bearing
inputs only where constructed above; internal inputs have no `portal`.

- [ ] **Step 7: Optimize all legal connector pairs**

Before the aggregate span boundary, add a public-API regression for an empty
`0..3072` envelope, free terminals `(513,513)` and `(1537,513)`, route width `1`,
and clearance `0`. Replace the old locally-first connector expectation with:

```ts
expect(result.path.points.map(point => point.position)).toEqual([
  { x: 513, y: 513 },
  { x: 513, y: 512 },
  { x: 1537, y: 512 },
  { x: 1537, y: 513 },
])
```

Change `SearchLatticeResult` success to retain the complete terminal
`SearchNode`, not only reconstructed points. In `routeCanonicalSpan`, enumerate
the sorted Cartesian product of legal start/end connectors, run each pair against
the same mutable route budget, and select the terminal with
`compareCanonicalRouteSearchPriorities`. Reconstruct and compact only the winning
terminal. If any pair reports budget exhaustion before all legal pairs are
evaluated, return the stable route budget failure even when an earlier pair found
a path. Add a small-budget focused fixture proving this rule.

- [ ] **Step 8: Add aggregate budget boundary tests**

Adapt the existing one-row 4,096/4,097 fixtures to insert a locked terminal that
splits the same traversal into two spans. Assert exactly 4,096 charged expansions
still succeeds and 4,097 fails with `context.span` equal to the later span. Keep
the direct-route boundary tests unchanged as regression coverage.

- [ ] **Step 9: Run focused tests and typecheck**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run typecheck
```

Expected: PASS.

- [ ] **Step 10: Review checkpoint**

Inspect only the Task 1 diff. Confirm direct-route JSON and expansion boundary
tests remain unchanged, no second router was added, and no schema/UI file changed.

---

### Task 2: Protected Stitching And Collision-Free Stable IDs

**Files:**
- Modify: `src/domain/mapDocumentV2.ts:641-670`
- Modify: `src/domain/__tests__/mapDocumentV2.test.ts`
- Modify: `src/domain/canonicalRouteRouter.ts:1117-1219`
- Modify: `src/domain/__tests__/canonicalRouteRouter.test.ts:760-900`

**Interfaces:**
- Produces one schema-owned namespace helper:

```ts
export function mapDeckStableIds(deck: MapDeck): readonly StableId[]
```

- Produces private protected stitching records:

```ts
interface StitchedRoutePoint {
  readonly position: IntPoint
  readonly sourcePoint?: Route['path']['points'][number]
}
```

- [ ] **Step 1: Add a failing deck-ID namespace test**

In `mapDocumentV2.test.ts`, construct an existing normalized fixture and assert
the helper returns the same namespace currently validated by `validateDeck`:

```ts
const ids = mapDeckStableIds(document.decks[0])
expect(new Set(ids).size).toBe(ids.length)
expect(ids).toContain(document.decks[0].facilityEnvelope.id)
expect(ids).toContain(document.decks[0].routes[0].path.points[0].id)
expect(ids).toContain(document.decks[0].routes[0].path.segmentIds[0])
```

Run the two domain test files and confirm RED because the export is absent.

- [ ] **Step 2: Centralize the canonical deck namespace**

Extract the exact ID sequence currently built inside `validateDeck` into
`mapDeckStableIds`. Keep ordering and membership unchanged, then replace the
inline `entityIds` array with:

```ts
const entityIds = mapDeckStableIds(deck)
assertUnique(entityIds, `stable id on deck ${deck.id}`)
```

Do not add IDs outside the existing canonical validation namespace.

- [ ] **Step 3: Add failing protected-point tests**

Add tests proving:

- a changed route retains each internal locked point object by identity;
- a locked point between collinear routed spans remains present;
- endpoint IDs remain preserved;
- an unchanged coordinate and lock sequence returns `route.path` by identity;
- changed automatic points are unlocked.

Use identity assertions for protected records:

```ts
const oldLocked = route.path.points.find(point => point.locked)!
const newLocked = result.path.points.find(point => point.id === oldLocked.id)
expect(newLocked).toBe(oldLocked)
expect(JSON.stringify(newLocked)).toBe(JSON.stringify(oldLocked))
```

- [ ] **Step 4: Stitch spans without cross-boundary compaction**

Compact each successful span independently using the existing `compactPath`.
While stitching, omit only the first coordinate of every span after the first and
attach `sourcePoint` to each required terminal occurrence. Do not run ordinary
collinear compaction over the final stitched sequence; this is what preserves a
collinear locked boundary.

If final positions and locked values equal the old path in order, return the old
`OrthogonalPath` object before generating IDs.

- [ ] **Step 5: Add failing generated-ID collision tests**

Compute the expected base point and segment IDs from a successful changed route,
then place those strings on unrelated canonical entities in a second fixture.
Assert rerouting succeeds, preserved IDs remain unchanged, all
`mapDeckStableIds(resultDeck)` values are unique, and the colliding generated IDs
receive `-1` (or the lowest free positive suffix if `-1` is also reserved).

- [ ] **Step 6: Implement deterministic ID reservation**

Build a reserved set from `mapDeckStableIds(deck)`. Remove only old automatic
point and segment IDs from the route path being replaced; retain the route ID,
endpoint IDs, and every locked point ID. Allocate in final path order:

```ts
function reserveStableId(base: string, reserved: Set<string>): StableId {
  let candidate = base
  for (let suffix = 1; reserved.has(candidate); suffix += 1) {
    candidate = `${base}-${suffix}`
  }
  reserved.add(candidate)
  return stableId(candidate)
}
```

Guard the suffix counter with `Number.isSafeInteger`; throw a `RangeError` only
if the namespace cannot be searched safely. Use the whole-route digest and final
index for each base ID. Preserve source records rather than reallocating them.

- [ ] **Step 7: Run focused domain tests**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/mapDocumentV2.test.ts src/domain/__tests__/canonicalRouteRouter.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run typecheck
```

Expected: PASS, including the unchanged direct-route stable-ID tests.

- [ ] **Step 8: Review checkpoint**

Confirm `validateDeck` and router use the same ID namespace, protected records are
never recreated, and collision resolution cannot mutate unrelated entity IDs.

---

### Task 3: Dirty Room Rerouting And Atomic Editor Integration

**Files:**
- Modify: `src/testing/canonicalRoutingFixtures.ts:30-65`
- Modify: `src/domain/canonicalRouteRouter.ts:1346-1479`
- Modify: `src/domain/__tests__/canonicalRouteRouter.test.ts:1199-1534`
- Modify: `src/domain/__tests__/editorCommands.test.ts:580-690`
- Modify: `src/store/__tests__/editorStore.test.ts:300-380`
- Modify: `src/ui/canvas/__tests__/roomTransformGesture.test.ts:420-570`

**Interfaces:**
- Consumes: Tasks 1-2 span-capable `routeDirectCanonicalPath` internals.
- Keeps `rerouteCanonicalRoomRoutes(...)` and all editor/store public signatures unchanged.
- Extends fixture options only where necessary to position locked points and
  blockers deterministically.

- [ ] **Step 1: Replace internal-lock rejection tests with RED preservation tests**

Keep the displaced locked endpoint test expecting `path-point-locked`. Replace
the internal locked point cases at the router boundary with a room move that
forces a changed route and assert:

```ts
expect(result.ok).toBe(true)
if (!result.ok) throw new Error(result.message)
const before = original.decks[0].routes[0].path.points.find(point => point.locked)!
const after = result.deck.routes[0].path.points.find(point => point.id === before.id)!
expect(after).toBe(before)
expect(JSON.stringify(after)).toBe(JSON.stringify(before))
```

Retain the fractional-anchor precedence test only for a displaced locked
endpoint. An internal lock must no longer mask the existing non-integer anchor
failure before a routable candidate exists.

- [ ] **Step 2: Confirm focused router RED**

Run the canonical router test file. Expected: current lines 1410-1417 still
return `path-point-locked` for the internal point.

- [ ] **Step 3: Narrow eligibility to displaced locked endpoints**

Replace the internal lock rejection condition with only endpoint ownership:

```ts
if ((points[0].locked && !samePoint(points[0].position, start))
  || (points[points.length - 1].locked && !samePoint(points.at(-1)!.position, end))) {
  return {
    ok: false,
    code: 'path-point-locked',
    message: `Route ${route.id} contains a locked path point`,
  }
}
```

Use an index rather than `at` if required by the repository TypeScript target.
Preserve the existing message contract. Do not alter `corridorPoint` or
document/deck/layer/route lock preflight.

- [ ] **Step 4: Add first-failing-span atomicity tests**

Create a two-dirty-route fixture where the lexical first route succeeds but a
later route's locked span fails. Assert no `deck` property is returned and both
input documents remain byte-identical. Also assert an earlier unlocked reroute is
not treated as a new obstacle, preserving the current crossing policy.

- [ ] **Step 5: Add command and store RED tests**

At the command boundary, issue both `MoveRoom` and `ResizeRoom` against fixtures
with one internal locked point. Assert `status: 'ready'`, exact lock preservation,
changed automatic geometry, and exact undo hash.

At the store boundary:

```ts
store.getState().beginPreview(transaction)
const preview = store.getState().preview!
const previewPathJson = JSON.stringify(preview.candidate.decks[0].routes[0].path)
store.getState().commitPreview()
expect(JSON.stringify(store.getState().document.decks[0].routes[0].path))
  .toBe(previewPathJson)
expect(store.getState().history.past).toHaveLength(1)
store.getState().undo()
expect(normalizedDocumentHash(store.getState().document)).toBe(baseHash)
```

Add a blocked locked-span preview asserting committed document/history reference
identity and complete `RouteNoPathContext.span` retention.

- [ ] **Step 6: Add gesture-level visible projection coverage**

Extend the existing room transform gesture tests to assert the preview projection
contains the locked point position before pointerup, commit matches preview, and
undo restores the base hash. Reuse the current fake canvas/store harness; do not
add a waypoint UI or modify production gesture code unless the test exposes a
real transport bug.

- [ ] **Step 7: Run the integrated Phase 4 suite**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/domain/__tests__/canonicalRouteRouter.test.ts src/domain/__tests__/editorCommands.test.ts src/store/__tests__/editorStore.test.ts src/ui/canvas/__tests__/roomTransformGesture.test.ts src/ui/canvas/__tests__/canonicalCanvasProjection.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run typecheck
```

Expected: PASS.

- [ ] **Step 8: Review checkpoint**

Verify internal locks are accepted only through span routing, displaced locked
endpoints still reject, unsupported topology preflight still precedes mutation,
and preview/commit share the same command path.

---

### Task 4: Generated Journeys, Documentation, And Release Gate

**Files:**
- Modify: `src/store/__tests__/editorDocumentController.test.ts:70-220`
- Modify: `docs/EXECUTION_ROADMAP.md:231-300`
- Modify: `docs/EDITOR_UX_BACKLOG.md:153-178`
- Modify: `docs/DEVELOPMENT_PLAN.md:87-168`
- Modify if evidence changes: `docs/superpowers/specs/2026-08-01-locked-waypoint-rerouting-design.md`

**Interfaces:**
- Consumes: the complete locked-span router through production generation,
  import, apply, editor store, room transform, history, and projection paths.
- Produces verified ship/station/outpost acceptance evidence and synchronized
  Phase 4 status.

- [ ] **Step 1: Add pinned generated journey RED tests**

Reuse the existing pinned ship, station, and outpost generation settings. After
import and before room movement, replace one internal automatic path point on the
pinned dirty route with the same record plus `locked: true`; do not alter its ID
or position. For each archetype assert:

- preview succeeds and visibly changes at least one automatic point/segment;
- the selected locked record remains byte-identical;
- commit path JSON equals preview path JSON;
- unrelated route JSON remains byte-identical;
- exactly one history entry is added;
- undo restores the exact pre-gesture normalized hash.

Use fixed fixture IDs, deck IDs, room IDs, route IDs, and deltas already pinned in
the direct-room journey table. Do not search for an eligible room at test runtime.

- [ ] **Step 2: Add a generated blocked-span journey**

Pin one transform that makes the retained waypoint unreachable. Assert the store
reports `route-no-path`, the context points to the failing locked span, and
committed document/history references do not change.

- [ ] **Step 3: Run focused journeys and the complete automated gate**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npx vitest run src/store/__tests__/editorDocumentController.test.ts --maxWorkers=2
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run check
```

Expected: focused journeys pass; full tests, lint with zero errors, typecheck,
production generator boundary, and build all pass. Record exact file/test counts,
warning count, transformed module count, and elapsed benchmark observations.

- [ ] **Step 4: Perform desktop browser verification**

Start the app under Node 22 and use Playwright at `1440x900`. Generate the pinned
map, apply it, inject/use the deterministic locked-waypoint fixture path through
the existing test/dev boundary, and verify:

- live preview remains visibly pinned at the waypoint;
- mouseup commits exactly the preview;
- Undo restores the original route;
- a blocked span shows the route/reason banner and commits nothing;
- Escape, `pointercancel`, blur, and hidden-tab cancellation retain the base hash;
- browser console and page errors are zero.

Save screenshots and a machine-readable result under
`/tmp/opencode/maptool-locked-waypoint-visual/`.

- [ ] **Step 5: Perform mobile browser verification**

Repeat the successful preview/commit/undo and blocked-span banner checks at
`390x844`. Confirm the map stays fitted, the locked bend remains visible, and the
banner stays inside the viewport.

- [ ] **Step 6: Synchronize authoritative docs**

Update roadmap/backlog/development-plan status from internal locked-point
rejection to point-preserving span rerouting. Record:

- shared 4,096-expansion route budget;
- locked point byte identity and collinear preservation;
- exact failed-span diagnostics and atomic rollback;
- ship/station/outpost journey evidence;
- automated and browser verification results;
- remaining exclusions: displaced locked endpoint, locked segments,
  `corridorPoint` reconciliation, waypoint UI, and facility composition.

Keep Lazarus and Station Blueprint Designer references in the separate `P0.F`
facility background composition follow-up; do not claim that subsystem is built.

- [ ] **Step 7: Re-run docs-sensitive final verification**

Run:

```bash
podman run --rm -v "$PWD:/app:Z" -w /app docker.io/library/node:22-bookworm npm run check
git diff --check
git status --short
```

Expected: full gate passes again, `git diff --check` is silent, and status lists
only intended implementation, tests, design/plan, and synchronized docs.

- [ ] **Step 8: Final review checkpoint**

Request a whole-range review against the design. Resolve every Critical and
Important finding, rerun affected focused tests plus the full gate, and report
any residual performance or visual limitation without claiming locked segments,
`corridorPoint`, waypoint editing, or background composition complete.
