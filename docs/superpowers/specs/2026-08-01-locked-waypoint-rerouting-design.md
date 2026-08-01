# Phase 4 Locked-Waypoint Rerouting Design

**Status:** Approved for implementation
**Date:** 2026-08-01
**Authoritative roadmap:** `docs/EXECUTION_ROADMAP.md`

## Goal

Moving or resizing an eligible canonical room reroutes each dirty route through
its existing locked path points without changing those points. The operation
retains the direct-room slice's deterministic preview, atomic commit, rollback,
collision, and diagnostic guarantees.

This is the next narrow Phase 4 slice after direct eligible-room rerouting.
Locked segments, `corridorPoint` reconciliation, waypoint editing, and facility
background composition are separate follow-up designs.

## User Contract

1. Every locked path point retains its ID, position, `locked` value, and order.
2. A locked point constrains the route to pass through that point but does not
   lock either adjacent segment.
3. Automatic points may be rebuilt, and every segment between consecutive
   required points may be regenerated. Segments have no persisted lock
   semantics in this schema.
4. A locked endpoint remains valid only while its resolved anchor position is
   unchanged. Moving an anchor away from a locked endpoint still rejects with
   `path-point-locked`.
5. Dirty route preview is the exact canonical route that mouseup commits.
6. Unaffected routes remain byte-identical in normalized document JSON.
7. If any required span cannot be routed, the complete room gesture rejects
   atomically and reports that span's exact endpoints.
8. Repeating the same reroute produces the same path coordinates and IDs.

## Existing Model Boundary

`RoutePathPoint` already stores stable `id`, integer `position`, and `locked`.
No schema or migration change is required for this slice.

The current model has no segment-lock field. Point-level `locked` therefore
means only that the waypoint itself is immutable and mandatory. Inferring an
adjacent locked segment would create persisted behavior that the schema cannot
represent and is explicitly out of scope.

## Architecture

### Required Terminals And Spans

For each dirty route, build an ordered terminal sequence:

```text
resolved start anchor
  -> each internal path point where locked === true, in source order
  -> resolved end anchor
```

The route is solved as consecutive spans over this sequence. Internal locked
points use their existing exact coordinates, including valid off-lattice
coordinates. The first and last path-point records remain the source records for
ID preservation; internal locked terminals retain their complete source record.

The existing eligibility rule remains for locked endpoints. If a first or last
path point is locked and its source position differs from the resolved candidate
anchor, reject before any search. An unlocked endpoint may move with its anchor.

A valid source path may revisit a coordinate after intervening non-zero edges.
If that produces two consecutive required terminals at the same coordinate,
reject that first coincident span deterministically as `route-no-path / obstacle`.
This slice does not synthesize a non-zero loop merely to preserve two coincident
required records.

### Span Routing

Each span uses the existing deterministic orthogonal lattice search and the same
route-specific width, clearance, envelope, room, structural-void, and locked-route
collision predicate.

When either terminal has two legal off-lattice connector shapes, enumerate the
deterministically sorted Cartesian product of connector pairs. Compare complete
span candidates with the existing global search priority: length, bends,
previous-edge reuse, direction trace, then lexical state key. A locally first
connector must not outrank a better complete path. Pair searches consume the same
route-wide budget in deterministic pair order. If the budget expires before all
legal pairs have been compared, return budget exhaustion rather than exposing a
candidate that is not known to satisfy the global ordering contract.

Only the route's outer terminals receive anchor semantics:

- the first span's start may use the start room/door portal;
- the final span's end may use the end room/door portal;
- internal locked terminals never carve room portals;
- intermediate span ends and starts use ordinary off-lattice terminal
  connectors.

This prevents an internal locked point from granting passage through a room.
An internal terminal or connector that collides with a room, non-traversable
void, locked route, or forbidden exterior space fails under the existing typed
`route-no-path` contract.

### Shared Search Budget

The existing 4,096 live-expansion ceiling applies to the complete route, not to
each span independently. Spans consume one shared deterministic budget in source
order. One expansion is charged only after popping a non-stale, non-goal state
and immediately before evaluating its neighbors. Connector construction, stale
queue entries, and goal-state pops consume zero expansions. A goal reached after
exactly 4,096 charged expansions succeeds, matching the direct-route contract.

If a later span exhausts the remaining budget, the whole route returns the
existing stable budget-exhausted message and `route-no-path / obstacle` context
for that span. No partial stitched path is exposed.

### Lock-Aware Stitching And Compaction

Successful span coordinate sequences are stitched in terminal order, dropping
only the duplicate boundary occurrence between neighboring spans. The stitched
representation tracks which source path point, if any, owns each required
terminal.

Compaction removes duplicate and collinear automatic points but never removes a
protected source point. A locked waypoint therefore survives even when the new
incoming and outgoing edges are collinear. The result still satisfies the
canonical non-zero orthogonal path invariant.

If the final coordinate and lock sequence equals the existing path, retain the
complete old `OrthogonalPath` object and all segment IDs.

### Stable IDs

The final path builder preserves:

- the existing first and last point IDs;
- every internal locked point record byte-for-byte;
- all old path and segment IDs when the complete path is unchanged.

New automatic point and segment IDs use the existing route ID plus the digest of
the complete final coordinate sequence and final index. IDs are generated only
after all spans have succeeded and lock-aware compaction has completed. This
avoids span-local ID collisions and keeps repeated reroutes deterministic.

Generated IDs must also remain unique in the deck-wide canonical ID namespace.
Before assignment, reserve every ID in the candidate deck except automatic point
and segment IDs belonging to the path being replaced; always reserve that
route's preserved endpoint and locked-point IDs. If a generated base ID is
reserved, append the lowest available positive integer suffix, checking and
reserving candidates in final path order. Identical candidate decks therefore
resolve imported-ID collisions identically.

### Atomic Dirty-Route Processing

Dirty route IDs remain sorted lexically. Earlier successful unlocked dirty routes
remain present in the working candidate but are not collision obstacles, matching
the direct slice's current crossing policy; only routes protected by the existing
lock policy block traversal. If any route or span fails,
`rerouteCanonicalRoomRoutes` returns the typed failure without returning a
candidate deck; caller preview/history state remains unchanged.

`corridorPoint` dependency preflight remains ahead of path routing. No path or
segment IDs are changed when reconciliation would be required.

## Data Flow

```text
candidate room transform
  -> compute sorted dirty routes
  -> preflight corridorPoint and document/layer/route locks
  -> resolve route endpoints
  -> validate locked endpoint ownership
  -> collect internal locked terminals in source order
  -> create one shared 4,096-expansion route budget
  -> route each span in order
  -> stitch and compact while protecting source terminals
  -> assign deterministic automatic IDs
  -> continue with the next dirty route
  -> validate and expose one complete candidate document
```

Preview and commit continue to call the same command path. No React, Pixi,
legacy editor model, RNG, wall-clock budget, or worker dependency enters the
domain router.

## Failures And Diagnostics

The existing `RouteNoPathContext.span` identifies the first failed span rather
than the route's outer endpoints. Its start and end are the exact required
terminal coordinates before lattice projection.

Existing reasons and repair hints remain unchanged:

- `blocked-stub` for a required terminal connector that cannot exit safely;
- `outside-envelope` for an invalid terminal or connector at the envelope;
- `structural-void` when the existing deterministic classification identifies
  the blocking void;
- `obstacle` for room/route blockage, no path, or search-budget exhaustion;
- repair hints remain `cancel` and `move-room`.

An internal locked point that is valid in the source document may become
unreachable after the candidate room transform. This is a normal
`route-no-path`, not `path-point-locked`: the point itself was preserved, but its
required adjacent automatic geometry cannot be rebuilt.

## Test Plan

### Router RED/GREEN Tests

- one internal locked waypoint survives reroute byte-for-byte;
- multiple locked waypoints retain source order and split the route into the
  expected spans;
- a collinear locked waypoint is not removed by compaction;
- valid off-lattice locked waypoints receive deterministic orthogonal
  connectors;
- the connector-pair Cartesian product chooses the best complete path rather
  than the locally first connector, including the pinned `(513,513)` to
  `(1537,513)` two-bend counterexample;
- only outer room/door terminals receive portal egress;
- an internal locked point blocked by a moved room rejects with the exact failed
  span and no path output;
- the first failing span is deterministic when multiple spans are impossible;
- aggregate spans requiring exactly 4,096 charged expansions succeed, while
  4,097 fail on the precise later span; connectors, stale entries, and goal pops
  do not consume the budget;
- all connector-pair searches share that same budget, and exhaustion before the
  final legal pair rejects instead of returning a provisionally best path;
- endpoint-to-locked and locked-to-locked coincident required terminals reject
  with stable `route-no-path / obstacle` span context;
- unchanged final geometry retains the complete old path and segment IDs;
- changed geometry preserves locked point records and generates stable automatic
  point and segment IDs from the whole-route digest;
- imported IDs colliding with generated point or segment base IDs resolve to the
  lowest deterministic free suffix without changing preserved IDs.

### Dirty Router And Command Tests

- replace the current internal-lock eligibility rejection with successful
  rerouting while retaining rejection for a displaced locked endpoint;
- retain `corridorPoint`, document, deck, layer, and route lock preflight;
- preserve byte-identical unaffected routes;
- a later route/span failure exposes no earlier successful route replacement;
- move and resize preview equal commit and create one history entry;
- failed locked-span routing leaves the candidate, committed document, history,
  and normalized hash unchanged;
- undo restores the exact pre-gesture hash.

### Corpus And Visual Verification

- add deterministic ship, station, and outpost journeys whose dirty route has an
  internal locked waypoint;
- verify preview, commit, exact lock preservation, unaffected-route identity,
  and undo in each archetype;
- run focused Vitest with at most two workers, then lint, typecheck, production
  generator boundary, build, and the full Node 22 gate;
- in desktop and mobile browsers, verify the route visibly remains pinned at the
  locked waypoint during preview and after commit, then returns exactly on undo;
- verify a blocked locked span shows the existing responsive diagnostic banner
  and creates no history entry.

## Compatibility And Non-Goals

- No schema version, parser, migration, or persistence-format change.
- No locked segment inference or segment-lock UI.
- No creation, movement, deletion, or toggling of waypoints.
- No `corridorPoint` materialization, SCC routing, or anchor remapping.
- No new route failure codes or UI controls.
- No router worker or second routing implementation.

## Follow-Up: Facility Background Composition

Facility envelope, hull, and background editing remains the separate `P0.F`
epic in `docs/EDITOR_UX_BACKLOG.md`. Its visual direction is:

- **Lazarus / Ship Catalog** as the primary output reference: readable technical
  silhouette, limited palette, restrained grid, line-weight hierarchy,
  functional deck detail, and linked overview/deck presentation;
- **Station Blueprint Designer** as the interaction reference for a modular
  composition workflow: reusable SVG hull/background parts, selection and
  multi-selection, transform controls, layer ordering, and deletion;
- canonical facility envelope and structural void geometry remains distinct from
  decorative background imagery and from room/corridor topology.

That follow-up requires its own schema, interaction, rendering, persistence, and
visual-regression design. It must not be folded into locked-waypoint routing.
