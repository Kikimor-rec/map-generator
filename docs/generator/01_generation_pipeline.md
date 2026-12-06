# 01 — Production generation pipeline

> **Current status (2026-08-12):** the occupancy/grid engine is the only
> product generation engine. Historical generator descriptions belong to the
> explicit compatibility surface. Production transport is strict MapJSON V2.

See [ADR: Active Production Generator](../architecture/ACTIVE_GENERATOR_ADR.md).

## 1. Product entry point

All single-map product generation calls one facade:

```ts
generateMap(options, dependencies): GenerationResult
generateMapAsync(
  options, hooks, dependencies,
): Promise<GenerationResult>
```

Both functions resolve a quality profile and call the occupancy candidate
selector. Neither function dispatches to the old layout/topology generator or
to `quality/pipeline.ts`.

## 2. Selection profiles

Draft, Standard, and Polish select how many deterministic occupancy candidates
are evaluated. They do not select different geometry implementations.

| Profile | XS | SM | MD | LG | XL |
| --- | ---: | ---: | ---: | ---: | ---: |
| Draft | 1 | 1 | 1 | 1 | 1 |
| Standard | 4 | 4 | 3 | 2 | 2 |
| Polish | 8 | 8 | 6 | 4 | 4 |

The default is Standard. Every profile, including one-candidate Draft, requires
a hard-pass candidate.

## 3. One occupancy attempt

For each candidate, `generateGridMapV2()`:

1. normalizes seed, archetype, subtype, style, size, loopiness, and danger;
2. creates the seeded RNG and shared room program;
3. creates the occupancy canvas;
4. carves the archetype/subtype hull and captures the original hull mask;
5. assigns functional zones;
6. carves ship, station, or outpost circulation into the hull;
7. places mask-aware rooms beside or through circulation;
8. classifies and materializes deterministic room-side doors;
9. derives the physical corridor graph and junctions from occupied tiles;
10. materializes the static pressure-topology bridge;
11. runs playability, aesthetic, facility-structure, and pressure validation;
12. writes and strictly accepts canonical `MapJSONV2`.

Ship/station hull dimensions are fitted to the room program before carving
circulation. Tier dimensions remain the maximum. A compact attempt must keep
all programmed rooms, at least 80% of programmed floor area, complete access,
and alternate routes when requested; otherwise one attempt at the original
dimensions is used. Outpost modules are unchanged. Exterior room slots must
prove an actual external hatch face before placement (not merely score well
for proximity to the hull). Details and limits are in `ACTIVE_GENERATOR_ADR.md`
and `docs/qa/prototype/density/README.md`.

Room bays include each programmed footprint in both orientations and compact
fallbacks. Functional ranking balances programmed area against location; required
exterior contact retains the stronger priority. Exterior rooms are placed before
ordinary bays, and a bay without a path to circulation is skipped in favor of the
next candidate rather than dropping the room. Transit-room sizing remains separate.
Nearest-backbone lookup is cached per cell; each room scores only its own footprint
family after collision filtering. A single pass chooses the best reachable bay
using the same deterministic tie-break as full ranking, without retaining/sorting
all candidate scores.

Occupancy cells are authoritative. Connector paths and editor polylines are
derived representations, not a second geometry source.

## 4. Deterministic candidate family

For multi-candidate profiles, child seeds are derived from:

```text
hash(masterSeed, "grid-candidate-v1", candidateIndex)
```

Candidate count is not part of the derivation, so increasing selection effort
preserves the earlier child seeds. Draft uses the master seed directly because
its pool contains one candidate.

The same explicit request, profile, and code version produces the same
candidate family, normalized document, and selected index.

## 5. Hard-gated Pareto selection

The selector rejects candidates with generation failures, missing required
metrics, semantic/structural/pressure errors, disconnected or isolated rooms,
unreachable critical rooms, fallback ingress, ambiguous/mismatched doors,
invalid connector geometry, broken room-port anchors, or non-finite
objectives.

Passing candidates are ranked in this order:

1. Pareto front over `routeClarity`, `hullUseFit`, and `ttrpgChoice`;
2. min-aware balanced score
   `0.5 * mean(objectives) + 0.5 * min(objectives)`;
3. numeric `candidateIndex`.

If no candidate passes, generation returns `NO_VALID_CANDIDATE`; a rejected
map is not silently promoted.

Selection metadata is stored at `meta.candidateSelection`, including the
schema/evaluator versions, master and selected seeds, evaluated/passed/rejected
counts, selected index, Pareto rank, objectives, balanced score, and reason
codes.

## 6. Worker path

The panel and worker share one protocol:

```text
GenerationPanel
  -> GENERATE request
  -> generation.worker.ts
  -> generationRuntime.ts
  -> generateMapAsync
  -> COMPLETE { format: "map-json-v2", map }
```

The parser accepts one `GENERATE`/`CANCEL` request union, rejects obsolete
engine/quality switches and rejects V1 COMPLETE payloads. Candidate progress,
acceptance and commit are scoped by both `requestId` and a shared run epoch.

## 7. Gallery path

Gallery mode creates one strict acceptance session per variant and generates
with `generateMap`, a derived seed, `qualityProfile: "draft"`, and the named
gallery production dependency factory. Preview/gallery retain one frozen
accepted payload/document/canvas triple.

## 8. Canonical V2 topology

Every fresh occupancy route has canonical orthogonal points, stable segment IDs,
explicit anchors, reciprocal port/door/junction references, pressure-v2 data,
and total architecture-layer ownership. Legacy connector conversion exists only
in detached compatibility/corpus paths.

## 9. Compatibility-only generation

Historical legacy and quality generation can be imported only through
`src/generators/compatibility/index.ts`. They exist for regression comparison
and old-data compatibility and are not reachable from the production UI or
worker.

## 10. Enforced boundary and corpus

- `npm run check:generator-boundary` traverses the UI and worker import graphs
  and rejects competing geometry modules.
- `generationCorpus.test.ts` runs ship, station, and outpost fixtures through
  the same production facade and pins normalized V2 transport, strict-imported
  V3, and exact same-materialization V1/V2 semantic parity hashes.
- Connector fixtures cover explicit physical arbitrary IDs, discriminator-free
  historical data, explicit-wins behavior, and mixed decks.

## 11. Canonical import boundary

Strict generated V2 acceptance produces detached V3. The production panel uses
the dedicated reversible projector to obtain retained `MapDocumentV2` for one
atomic Apply transaction; it does not invoke the generic/V1 importer. Slice 1C
remains the exact gate for moving editor/store/persistence runtime to V3.

## 12. Slice 1B final evidence (2026-08-12)

- Review range `a60ff18..2d8c546` changed 88 files. Final review found one
  Important lifecycle gap: a malformed current worker response left the run
  active. Fix `2d8c546` now fails/deactivates that run atomically and terminates
  its worker. The deferred projection Minor is closed by explicitly proving the
  frozen canonical-units singleton exception to otherwise disjoint projection
  identities. No Critical/Important finding is open.
- `npm run check` passed 54 Vitest files / 1,252 tests, ESLint 0 errors / 115
  warnings, application typecheck, exactly six maintained-script roots, two
  production boundary roots, and a 649-module Vite build. `git diff --check` and
  the 12/12 boundary mutation suite passed.
- Ship/station/outpost selected indexes stayed `2/1/2`. Exact
  transport/imported-V3/semantic hashes are
  `3985dfbc`/`280593d2`/`c9b8273c`,
  `a5583ab0`/`d1e2fe6f`/`30aee4ac`, and
  `d59c8c03`/`b33c4ddd`/`80a68516`; outpost has 44 routes after omission of
  three zero-area closed backtracks.
- Production still emits one envelope-authored deck. No section-graph/freighter
  facility generation, facility UI, or V3 editor/store/persistence adoption is
  claimed; editor runtime stays V2 pending slice 1C.
- Post-handoff closure (2026-08-15): a direct mutation test first failed against
  mutable `rankGridCandidates()` records, then passed after the minimal
  `assignParetoRanks()` record freeze. Input candidates remain detached,
  unfrozen, and unchanged. The selector suite passed 20/20, independent scoped
  review was clean, and `npm run check` passed 54 files / 1,256 tests, both
  typechecks, two boundary roots, and the 649-module build with 0 lint errors /
  115 pre-existing warnings. `git diff --check` passed.
