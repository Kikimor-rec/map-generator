# Phase 4 Direct Room Rerouting Design

**Status:** Approved for implementation
**Date:** 2026-08-01
**Authoritative roadmap:** `docs/EXECUTION_ROADMAP.md`

## Goal

Moving or resizing an eligible generated rectangular room previews and commits a
complete deterministic reroute of only the affected canonical routes. An
impossible route rejects the whole gesture with an actionable diagnostic and
leaves the committed document and history unchanged.

This is the first Phase 4 vertical slice. Cyclic `corridorPoint` dependency
remapping, corridor endpoint editing and door editing are separate follow-up
designs.

## Measured Scope

The checked-in ship, station and outpost generation corpus contains 20 attached
rooms. Eleven rooms, including at least three in every archetype, can be rerouted
without rebuilding a route that participates in a `corridorPoint` dependency.
These rooms include outpost cases with up to seven dirty routes.

All measured generated route endpoints and ports lie on a 512-unit half-cell
lattice. No generated route has an internal locked point or route-level lock.
This slice targets that proven production shape while rejecting unsupported
dependency and lock cases explicitly.

## User Contract

1. Drag and resize show the exact canonical document that mouseup would commit.
2. Attached routes remain attached; this slice never performs implicit detach.
3. Dirty routes avoid rooms, non-traversable structural voids and forbidden
   exterior space using route width and clearance.
4. Unaffected routes remain byte-identical in normalized document JSON.
5. One successful gesture creates one history entry.
6. `Escape`, `pointercancel`, window blur, visibility loss and `noPath` create no
   history entry and preserve the complete pre-gesture document hash.
7. Unsupported locked or `corridorPoint` topology is rejected before routing and
   leaves the same atomic guarantees.

## Architecture

### Canonical Router

Add a pure domain module, `src/domain/canonicalRouteRouter.ts`. It accepts the
original document, a candidate deck containing the changed room geometry, and
the changed room ID. It returns a complete rerouted candidate or a typed
failure. It never imports React, Pixi, legacy editor types, pixels, workers, RNG
or time.

`MoveRoom` and `ResizeRoom` remain the only mutation boundary. They update room
geometry and invoke the router inside the same prepared transaction. Detached
preview and commit therefore execute exactly the same command path.

Legacy `reconcileAttachedCorridor` and `autoRouteCorridor` remain compatibility
code and do not enter the canonical production graph.

### Dirty Route Selection

Build a seed set from:

- `MapDependencyIndex.routesAffectedByRoom(deckId, roomId)`;
- routes whose existing segments intersect the old or new changed-room
  collision region after route-specific width and clearance inflation.

Before modifying any route, inspect every seed route and both sides of every
`corridorPoint` relation. If a seed route has a `corridorPoint` anchor, is the
source of one, or reaches one through the dependency closure, reject with the
existing `route-reconciliation-required` code. No segment IDs or anchors change.

The remaining seed IDs are deduplicated and sorted lexically. Because this slice
contains no route-to-route dependencies, lexical order is deterministic and
sufficient. Routes outside the seed set retain their original content and
normalized JSON.

### Explicit Lock Semantics

- An attached locked endpoint that must move rejects with the existing
  `path-point-locked` code before routing.
- A dirty route with any internal locked path point rejects with
  `path-point-locked`; locked-span rerouting is deferred.
- Existing document, deck, layer and route-target `MapLock` checks reject through
  their current lock errors.
- Unaffected route-target-locked routes are immutable obstacles using their
  existing width and path.
- A locked point does not imply that either adjacent segment is locked. Explicit
  locked-span support requires a future schema decision.

### Half-Cell Routing Lattice

The orthogonal A* lattice uses global coordinates where both axes are multiples
of 512 canonical units. Generated ports, room endpoints and route cell centres
already align to this lattice.

For a valid off-lattice terminal, project each coordinate to one half-cell line.
Round to the nearest multiple of 512; an exact tie rounds toward the lower
coordinate. Construct exactly two order candidates to that one projected
intersection: horizontal-then-vertical and vertical-then-horizontal. For a
wall-local room or door anchor, discard any candidate whose first leg does not
follow the wall's outward normal. A wall anchor always traverses one mandatory
512-unit outward-normal edge before off-lattice projection, even when the anchor
already lies on the lattice. Every connector segment uses the same
collision predicate as A* edges. Choose the shortest valid connector, then
lexical coordinate order. If no connector is valid, return `blocked-stub`.

Each A* state contains lattice position and incoming direction. Adjacent nodes
differ by exactly 512 units on one axis. Cost ordering is:

1. total path length;
2. bend count;
3. number of edges not present in the previous path;
4. fixed direction order `east, south, west, north`;
5. lexical coordinate key.

All sets and maps are converted to sorted sequences before traversal. Equal
inputs therefore produce equal paths.

### Conservative Geometry Predicate

For each route, define integer safety padding as
`ceil(route.width / 2 + route.clearance)`.

A node or edge is traversable only when its padding capsule:

- remains inside the facility envelope;
- does not intersect any room, except the carved portal and outward egress at
  that route's exact endpoint wall;
- does not intersect a structural void where `traversable === false`;
- does not intersect an unaffected route protected by a route-target lock.

Endpoint rooms remain blocked. For safety padding `p`, a rectangular-room portal
is the closed strip centred on the anchor, extending `p` units in each tangential
direction, `p` units into the room, and `ceil(p / 512) * 512 + 512` units outward
from the wall. The route capsule may overlap its owner room only inside this
strip and only while following the outward-normal connector. A port whose
tangential distance from either room corner is less than `p` rejects with
`blocked-stub`; this slice does not carve around corners. After reaching the
first traversable lattice node, the owner room is fully blocked and cannot be
crossed or re-entered. Strip and room boundaries are treated as collisions
except at the exact anchor and outward centreline. Traversable structural voids
are ignored by the obstacle predicate.

The geometry kernel must test complete edges, not only lattice node centres.
Envelope boundaries are eroded and obstacles dilated conceptually by the safety
padding. Odd widths use the ceiling rule above. Existing polygon point
classification may be reused, but uninflated `rasterizeFacilityMasks` alone is
not sufficient evidence of clearance.

### Stable Path IDs

Existing endpoint point IDs are preserved. This slice has no internal locked
points and no `corridorPoint` remapping. New automatic point and segment IDs are
deterministic functions of route ID and normalized coordinate sequence.
Repeating the same reroute yields identical JSON. If the computed coordinates
equal the old path, retain the complete old path object and IDs.

## Data Flow

```text
snapped pointer update
  -> canvas geometry converted to canonical units
  -> beginPreview(MoveRoom | ResizeRoom)
  -> candidate room geometry changes
  -> dirty routes selected and eligibility checked
  -> direct canonical routes rebuilt
  -> complete document validation
  -> detached candidate projected to Pixi

mouseup
  -> commit the exact preview transaction once
  -> one patch/inverse-patch history entry
```

An identical snapped geometry update is a semantic no-op and does not replace
preview state or create history.

## Failures And Diagnostics

Add `route-no-path` to editor rejection codes with a structured context:

- `deckId`, `routeId` and failed span endpoints;
- reason: `blocked-stub`, `outside-envelope`, `structural-void`, or `obstacle`;
- stable blocker entity IDs collected by the failed edge predicate when known;
- repair hints limited to actions available in this slice: cancel or move the
  room to another position.

`outside-envelope` applies only when a terminal or its required connector lies
outside the eroded envelope. `structural-void` applies only when every terminal
connector candidate is blocked by the same non-traversable void. Other terminal
connector failures report `blocked-stub`. Once A* begins, an exhausted search
always reports `obstacle`; it does not aggregate arbitrary rejected frontier
edges into a more specific cause. Blocker IDs are included only when the
terminal-connector predicate identifies them deterministically.

Extend rejected transaction results and store diagnostics so this context
survives command preparation. Existing lock and unsupported-dependency failures
retain their existing codes and messages.

The canvas shows a compact invalid-state banner containing the route ID, reason
and first repair hint. A rejected preview is cleared; no compensating mutation is
performed.

## Performance Boundary

Reroute only on snapped geometry changes, not every raw pointer event. Cache
deck-scoped static geometry by committed document hash; caches are derived and
never persisted. Worker offload is deferred until profiling demonstrates a
problem. A second routing implementation is not allowed.

## Compatibility And Non-Goals

- Only canonical rectangular room move/resize enters the router.
- Polygon rooms remain explicitly unsupported.
- Dirty routes with internal locks or any `corridorPoint` dependency remain
  unchanged and reject atomically.
- Preserve-attachments off/Alt detach orchestration is deferred.
- Corridor endpoint drag, manual waypoints, segment editing and door editing are
  separate Phase 4 slices.
- Sub-512 routing and renderer/Pixi migration are out of scope.

## Test Plan

### Geometry And Router

- half-cell lattice and deterministic off-lattice connectors;
- fixed direction/tie-break ordering and stable path IDs;
- conservative room padding and endpoint portal egress;
- envelope containment and non-traversable void avoidance;
- traversable void pass-through;
- unaffected route-target-locked geometry avoidance;
- blocked stub and exhausted search diagnostics.

### Eligibility And Commands

- full dirty seed includes collision-only routes;
- any incoming, outgoing or transitive `corridorPoint` relation rejects before
  path mutation;
- attached locked endpoints and internal locked points reject before routing;
- move and resize reroute only eligible dirty routes;
- unaffected routes retain exact normalized JSON;
- no-op reroute retains existing path IDs.

### Store, Gesture And Journeys

- preview candidate equals eventual committed document;
- multiple preview updates create no history;
- mouseup creates exactly one entry and undo restores exact JSON/hash;
- no-path, Escape, pointer cancellation, blur and visibility loss preserve the
  initial document and history;
- one measured eligible room in each ship/station/outpost fixture completes
  `generate -> apply -> move/resize -> preview -> commit -> undo`;
- full Node 22 `npm run check` passes.

After automated verification, run the local application at desktop and mobile
viewport sizes. Visually verify live route preview, invalid-state banner,
cancellation restoration, committed route and undo restoration.

## Follow-Up Designs

1. Locked internal terminals and span rerouting.
2. `corridorPoint` SCC materialization and atomic anchor remapping.
3. Corridor endpoint drag and snapping.
4. Canonical door editing.
