# 11 — Выходной MapJSON контракт

Production generation transport is strict `MapJSONV2` version `2.0.0` in
canonical fixed-point units (`1024` units per cell). V1 formats remain only for
historical import and detached corpus/regression compatibility; production has
no V1 writer, COMPLETE response, importer, preview adapter, or fallback.

Facility V3 foundation и активная production-граница `MapJSONV2` предоставляют строгий `MapDocumentV3`
(`schemaVersion: 3`) с `envelope-authored` / `section-graph`, route profile v1 и
pressure topology v2 memberships; compiler v1 (`256` units, `4096` cells/axis,
`4 194 304` mask cells, `32 MiB` live storage); pure
`migrateMapDocumentV2ToV3`; V2/V3 parser dispatch/serialization;
`normalizedDocumentJson`/`normalizedDocumentHash`; и
`createFacilityDependencyIndex` queries `contentsOfSection` и
`routesAffectedByConnection`; а также независимый строгий transport DTO
`MapJSONV2` версии `2.0.0` и `importGeneratedMapToV3`.

V2/V3 document serializers по-прежнему выдают two-space pretty JSON и ровно
один trailing newline для обычных документов. Полный serialized text, включая
newline, должен помещаться в parser cap `16 * 1024 * 1024` characters. Если
pretty text превышает cap, serializer детерминированно возвращает compact JSON с
одним newline; если compact text также превышает cap, serialization бросает
`TypeError` с `document-json-size-budget`, а не возвращает документ, который
невозможно открыть matching или generic JSON parser.

Production producer/worker/preview/gallery cutover на `map-json-v2` (slice 1B)
реализован. Strict acceptance возвращает matched frozen V2/V3 pair; preview и
gallery используют canonical canvas projection, а Apply отправляет reversible
`MapDocumentV2` projection одной транзакцией. Editor/store runtime остаётся V2
до slice 1C. Generated facility plans, facility commands и facility UI остаются
следующими slices.

## 11.1 Текущий production root

Production output is an exact `MapJSONV2` root:

- `version: "2.0.0"`;
- `generatorVersion: "0.1.0"`;
- deterministic `documentId`;
- `units: { kind: "fixed-point-grid", unitsPerCell: 1024 }`;
- `meta` with generation identity, compact quality metrics and optional finalized
  `candidateSelection` evidence;
- `decks: MapJSONV2Deck[]`.

All geometry-bearing fields use canonical safe-integer fixed-point units. Cell
boundaries are multiples of `1024`; cell centres and exact half cells are
multiples of `512`. Normalized port and corridor-point offsets remain finite
dimensionless values in `[0, 1]`.

## 11.2 Текущая production deck

Each strict V2 deck contains explicit `id`, `name`, `level`,
`facilityEnvelope`, `facilityAuthorship`, `structuralVoids`, `zonePolygons`,
`rooms`, `doors`, `routes`, `junctions`, `pressure` and `layers`.

The strict transport DTO can represent `envelope-authored` and `section-graph`
authorship. Slice 1B production currently emits exactly one
`envelope-authored` occupancy deck. It does not generate facility sections,
facility connections, portals or freighter section graphs.

`facilityEnvelope`, every structural void and every zone polygon use canonical
`MultiPolygon` geometry: polygons contain an integer `outer` ring and optional
integer hole rings. Production copies already-canonical envelope/void geometry
without unit conversion.

## 11.3 Rooms, ports and doors

Rooms carry stable IDs, semantic type/name/tags, canonical rectangular geometry,
optional zone and pressure ownership, explicit exterior/circulation semantics,
and an array of ports. The strict V2 DTO permits polygon rooms, but the current
occupancy producer authors rectangular rooms only.

Ports use `north | east | south | west`, normalized offset, `fixed | sliding`
mode, reciprocal `routeIds` and optional `doorId`. Doors are independent deck
entities with room/port ownership, semantic, reciprocal route IDs, pressure
boundary fields and exterior state. Production does not infer doors or repair
reciprocity during strict acceptance.

## 11.4 Routes and junctions

Routes replace V1 connectors. Every route contains:

- stable route, path-point and segment IDs;
- `kind`, canonical `width`, `clearance` and owning `layerId`;
- explicit start/end anchors (`roomPort`, `door`, `junction`,
  `corridorPoint` or explicitly authored `free`);
- an orthogonal path with canonical points and lock flags;
- reciprocal `linkedRouteIds`;
- a required route profile v1.

Route profile v1 carries `purpose`, `traversalMode`, `exposure`, optional
`accessRole`, and explicit hazard/scenario role arrays. Current occupancy output
authors `purpose === route.kind`, `walk`, `interior`, no access role and empty
role arrays. Junctions carry stable ID, canonical position, kind and reciprocal
route IDs.

## 11.5 Pressure topology v2

Every production deck has required `pressure.version: 2`. It records the outside
compartment and environment, compartments with room and facility membership
arrays, exterior hatch **door** IDs, and interlock groups with inner/outer door
IDs. For current envelope-authored output, facility membership arrays are
explicitly empty. Strict acceptance validates door, room, compartment and
interlock reciprocity; it does not relabel V1 pressure data.

## 11.6 Architecture layer

Current production emits one complete `architecture` layer per deck. Its
presentation fields are explicit and its elements reference the envelope and
every authored void, zone, room, port, door, route and junction exactly once.
Current layers contain no facility-section or facility-connection elements, and
every route references the architecture layer ID.

## 11.7 Quality and selection metadata

`meta.ttrpgMetrics` contains compact generation quality evidence including
connectivity/reachability, route-choice, facility/envelope, silhouette and
pressure fields. Nullable route-distance values are `null` when no applicable
room pair exists. The full structured validation report is not duplicated in
transport metadata.

The selector writes finalized `meta.candidateSelection` schema v2 with master
and selected seeds, candidate counts, selected index, Pareto rank, balanced
score, three objectives and stable reason codes. Selector evidence and accepted
payloads are detached and recursively frozen.

## 11.8 Historical V1 compatibility only

MapJSON V1 (`version: "1.0.0"`) used root `grid`/`zones`, deck
`rooms`/`connectors`, the optional `deck.geometry` bridge, connector
representations `physical-topology-edge-v1 | room-route-v1`, and optional static
pressure topology v1 with port/hatch references. Those shapes are not current
production output.

V1 writers/import behavior remains only in detached compatibility, historical
import and corpus/regression paths. Connector-prefix fallback, room-route
endpoint synthesis, legacy coalescing and pressure-v1 interpretation therefore
describe old-data handling only. Production UI/worker graphs cannot reach those
modules and never emit `map-json-v1` COMPLETE.

## 11.9 Production profile and selection metadata

`meta.candidateSelection` is written for maps returned by the production
facade. Its `requestedCandidates` follows the exact Draft/Standard/Polish
profile table; it also records evaluated/passed/rejected counts, master and
selected seeds, selected numeric index, Pareto rank, balanced score, three
objectives, and stable reason codes.

The production worker transports the same strictly accepted document only as:

```ts
{ type: "COMPLETE", requestId, format: "map-json-v2", map }
```

There is no alternate `bestCandidate` document shape.

## 11.10 Canonical production acceptance boundary

Every generated candidate and finalized winner passes the dedicated strict V2
acceptance boundary. Worker and panel keep the matched payload/document pair;
production does not call the generic or V1 generated-map importer.

Active `{ format: "map-json-v2" }` input requires:

- exact version `2.0.0` and canonical grid units;
- envelope-authored one-deck geometry, rooms, ports, doors, routes and pressure v2;
- strict orthogonal endpoint, reciprocal-reference and total-layer validation;
- exact transport fields with no inference, synthesis or repair.

Historical connector-prefix inference, room-route endpoint synthesis and
diagonal-path orthogonalization are restricted to explicitly tagged
`legacy-map-json-v1` input and recorded in document provenance. Canonical
coordinates use fixed-point units, stable source entity IDs are preserved, and
invalid input returns diagnostics without changing editor state.

## 11.11 Active `MapJSONV2` boundary

`MapJSONV2` is an independent strict transport DTO with exact version `2.0.0`
and fixed-point units (`1024` units per cell). Its complete nested facility,
room, door, route, pressure-v2, layer and generation metadata inputs are consumed
by:

```ts
importGeneratedMapToV3({ format: "map-json-v2", map })
```

The direct V2 path materializes one read-once detached snapshot, enforcing
section-graph collection bounds before element traversal, and maps supplied
canonical semantics to `MapDocumentV3` without inference, synthesis, repair, or
unit conversion. The same API accepts `map-json-v1` and `legacy-map-json-v1` by
calling the unchanged `importGeneratedMap` boundary and then
`migrateMapDocumentV2ToV3`, preserving existing V1 compatibility behavior.

V2 `meta.name`, `meta.tags`, `meta.ttrpgMetrics` and optional
`meta.candidateSelection` are validated transport-only review data. They are
intentionally not persisted into `MapDocumentV3`; only metadata fields represented
by the V3 document and import provenance contracts are mapped by this API.

Slice 1B activates this boundary for production generator, worker, preview and
gallery. Named factories provide generated time and acceptance sessions;
request ID plus a shared run epoch prevent stale acceptance/commit. Three corpus
pins cover normalized transport, strict-imported V3 and exact same-materialization
V1/V2 semantic parity. The editor/store/persistence runtime remains V2 until the
exact slice 1C removal gate.

## 11.12 Slice 1B final evidence (2026-08-12)

- Whole-range review `a60ff18..2d8c546` covered 88 changed files and all named
  contract, trust, lifecycle, corpus, and architecture requirements. Fix
  `2d8c546` atomically fails/deactivates malformed current worker responses and
  terminates the worker. The prior projection-test Minor now proves intentional
  sharing of only the frozen canonical units singleton; all other projected
  object identities remain detached. No Critical/Important finding remains.
- Final `npm run check`: 54 files / 1,252 tests passed; ESLint 0 errors / 115
  warnings; application and exact six-script typechecks passed; two production
  roots passed the active boundary; Vite transformed 649 modules and built.
  `git diff --check` and the 12/12 independent boundary mutation suite passed.
- Corpus selected indexes did not change: ship `2`, station `1`, outpost `2`.
  Their transport/imported-V3/semantic hashes are
  `3985dfbc`/`280593d2`/`c9b8273c`,
  `a5583ab0`/`d1e2fe6f`/`30aee4ac`, and
  `d59c8c03`/`b33c4ddd`/`80a68516`. Strict V2 emits 44 outpost routes after
  omitting three zero-area closed backtracks.
- The production contract currently authors exactly one envelope-authored deck.
  These results do not evidence section-graph/freighter facility generation,
  facility commands/rendering/UI, or V3 editor/store/persistence; those remain
  pending slice 1C and later slices.
- Final review fix wave: three selector mutation tests first failed on mutable
  successful, rejected and cancelled results, then passed after detached
  objectives/issues/warnings/summaries/selections were recursively frozen.
  Accepted candidate and finalized-map payload identities remain exact, while
  selection evidence is detached from finalized map metadata. The current
  contract sections now describe strict V2; V1 is segregated as historical
  compatibility only.
- Post-fix gates: focused selector 19/19, application typecheck, two-root active
  boundary, independent boundary mutations 12/12 and `git diff --check` passed.
  Full `npm run check` passed 54 files / 1,255 tests, ESLint 0 errors / 115
  warnings, application and six-script typechecks, active boundary and the
  649-module Vite build.
- Post-handoff closure (2026-08-15): strict TDD reproduced direct mutation of a
  `rankGridCandidates()` record and the minimal fix now freezes every detached
  Pareto-ranked replacement without freezing or mutating inputs. Focused tests
  passed 20/20; independent scoped review found no issues. Full `npm run check`
  passed 54 files / 1,256 tests, 0 lint errors / 115 pre-existing warnings,
  both typechecks, two production roots, and the 649-module build.
  `git diff --check` passed.


## Generated vertical metadata v1 (2026-10-03)

Multi-deck generation retains exact strict V2 fields. `meta.tags` declares
`maptool:vertical:1`; each shaft landing carries
`maptool:vertical:1:<lift|stairs|service>:<public|restricted>:<player|gm>:<shaftId>`.
Shaft IDs contain1–80 ASCII alphanumeric/underscore/hyphen characters. Current
metadata requires exactly one aligned rectangular stop on every generated deck,
2–16 decks, and consistent kind/access/audience. The accepted editor projection
validates the source mapping and constructs explicit verticalConnections with
fresh stable IDs. Missing markers, unknown versions, partial shafts, contradictory
metadata or identity collisions reject; ordinary tags preserve legacy behavior.
Raw generated V2 Open uses the same reifier. Editor Save uses project envelope v6;
core MapDocumentV2/V3 contracts still reject explicit editor extension fields.
GM-only filters the shaft symbol; landing rooms retain their own visibility.
