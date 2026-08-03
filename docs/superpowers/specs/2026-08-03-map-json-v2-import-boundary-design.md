# MapJSON v2 Import Boundary Design

**Status:** Approved design for slice 1A
**Date:** 2026-08-03
**Scope:** Strict transport contract and V3 import only
**Depends on:** `MapDocumentV3`, pure V2-to-V3 migration, strict V3 validation

## Purpose

Slice 1A defines the generated-map transport that future production generation
will use to preserve Facility Composition V3 semantics. It adds a strict
`MapJSONV2` contract and a V3-only import API without changing the current
generator, worker, gallery, editor store, persistence controllers, canvas, or UI.

The slice must prove that a complete generated facility can cross an untrusted
materialized-data boundary without hidden repair, inferred IDs, unit conversion,
or loss of section, route-profile, pressure, or layer semantics.

## Scope Boundary

Slice 1A adds:

- independent `MapJSONV2` transport DTOs and constants;
- a recursively strict runtime schema for `map-json-v2`;
- `importGeneratedMapToV3`, which returns `MapDocumentV3` for V2, active V1, and
  legacy V1 inputs;
- representative envelope-authored and section-graph V2 fixtures;
- compatibility, strictness, immutability, round-trip, and budget tests;
- documentation of the new inactive boundary.

Slice 1A does not change:

- the `MapJSON` V1 type or `importGeneratedMap` V1-to-V2 behavior;
- production generator writers or candidate selection;
- worker requests or completion responses;
- generation facade, preview, or gallery payloads;
- editor commands, store, autosave, open/save, canvas projection, or UI;
- facility generation, facility commands, rendering, or playability policy.

Production therefore remains `map-json-v1` to `MapDocumentV2` after this slice.
Producer adoption belongs to slice 1B and editor-runtime adoption belongs to
slice 1C.

## Axioms

1. Transport version, document schema version, compiler version, route-profile
   version, and pressure-topology version are independent version axes.
2. `format: "map-json-v2"` requires payload `version: "2.0.0"`; every successful
   V3 import result contains `schemaVersion: 3`.
3. `MapJSONV2` is independent from both V1 `MapJSON` and `MapDocumentV3`.
4. All geometry enters V2 as canonical safe integers. The importer performs no
   scaling or coordinate conversion.
5. On the `map-json-v2` path, every value persisted as a V3 stable ID is supplied
   explicitly and preserved byte-for-byte.
6. The V2 path validates and converts only. It performs no inference, synthesis,
   fallback, orthogonalization, or repair.
7. Route profile v1 and pressure topology v2 are mandatory on every V2 deck.
8. Active and legacy V1 inputs follow exactly the existing V1 importer, including
   its current deterministic ID derivation and legacy repairs, followed by the
   pure V2-to-V3 migration.
9. Failure returns diagnostics and no document. Success returns a detached,
   deeply frozen, validated V3 document.
10. Slice 1A cannot alter current production behavior.

## Transport Ownership

`MapJSONV2` and every nested transport record are independently declared DTOs.
They must not alias, extend, `Pick`, or `Omit` `MapDocumentV3`, `MapDeckV3`,
`RoomV3`, `RouteV3`, `FacilityAuthorship`, `DeckPressureTopologyV3`, or another
persistence entity interface. Reuse is limited to immutable geometry primitives
and closed scalar unions whose wire semantics are identical.

Transport IDs are validated strings, not domain-branded stable IDs. The root
does not expose map-document `format` or `schemaVersion`. The importer owns those
persistence discriminators, the empty generated-document lock set, and the
import provenance stage.

The modules are:

- `src/generators/mapJsonV2.ts`: transport DTOs and constants only, with no
  domain-document imports;
- `src/persistence/generatedMapV3Importer.ts`: private strict schemas, dispatch,
  conversion, and diagnostic containment;
- `src/persistence/__tests__/generatedMapV3Importer.test.ts`: focused boundary
  tests;
- `src/persistence/__fixtures__/map-json-v2/`: representative JSON-compatible
  fixtures.

The existing `src/persistence/generatedMapImporter.ts` remains the sole V1
parser and converter.

## Root Contract

The transport root has this logical shape:

```ts
interface MapJSONV2 {
  version: '2.0.0'
  documentId: string
  generatorVersion: string
  units: {
    kind: 'fixed-point-grid'
    unitsPerCell: 1024
  }
  meta: MapJSONV2Meta
  decks: MapJSONV2Deck[]
}
```

`meta` contains `name`, `archetype`, `subtype`, `sizeTier`, `seed`,
`generatedAt`, `tags`, complete `ttrpgMetrics`, and optional
`candidateSelection`. Its nested records are strict. The importer maps only
`archetype`, `subtype`, `sizeTier`, `seed`, and `generatedAt` into fields that
exist in V3 document/provenance. Name, tags, metrics, and candidate-selection
evidence are validated transport-only review data and are intentionally not
persisted by this document-only API. The no-loss guarantee applies to canonical
facility and tactical semantics, not transport-only review metadata.

The metadata contract is frozen below and does not change when V1 metadata types
change. All numeric metadata values are finite. Fields named `Count`, counts,
indexes, ranks, and candidate totals are non-negative safe integers. Percent,
ratio, score, duration, and distance fields otherwise retain their current
unbounded finite-number wire semantics; semantic validation remains outside the
importer. Strings are non-empty semantic strings unless a closed union is shown.

```ts
interface MapJSONV2Meta {
  name: string
  archetype: 'ship' | 'station' | 'outpost'
  subtype: string
  sizeTier: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  seed: string
  generatedAt: string
  tags: string[]
  ttrpgMetrics: MapJSONV2TTRPGMetrics
  candidateSelection?: MapJSONV2CandidateSelection
}

interface MapJSONV2TTRPGMetrics {
  totalRooms: number
  totalConnectors: number
  estimatedCombatEncounters: number
  estimatedExplorationMinutes: number
  keyLocations: number
  hiddenAreas: number
  playabilityStatus?: 'pass' | 'warning' | 'error'
  connectedRoomPercent?: number
  isolatedRooms?: number
  loopCount?: number
  deadEndRatio?: number
  corridorDeadEndCount?: number
  junctionCount?: number
  maxJunctionDegree?: number
  averageCorridorTurns?: number
  criticalReachability?: number
  reachableRoomPairPercent?: number
  alternateRoutePairPercent?: number
  alternateRoutePairCandidateCount?: number
  entryBasis?: 'provided' | 'inferred' | 'fallback-first-room' | 'none'
  circulationCycleRank?: number
  averageRoomRouteDistance?: number | null
  longestRoomRouteDistance?: number | null
  criticalRoomPairPathDistance?: number | null
  averageEntryToCriticalDistance?: number | null
  zoneTransitionCount?: number
  playabilityViolationCodes?: string[]
  throughRoomCount?: number
  circulationHubRoomCount?: number
  aestheticStatus?: 'pass' | 'warning' | 'error'
  aestheticViolationCodes?: string[]
  hullUtilizationPercent?: number
  corridorTurnRatio?: number
  clusteredJunctionPairs?: number
  ambiguousDoorCount?: number
  doorMetadataMismatchCount?: number
  facilityStructureStatus?: 'pass' | 'warning' | 'error'
  facilityStructureViolationCodes?: string[]
  hullComponentCount?: number
  structuralVoidCount?: number
  structuralVoidCollisionCount?: number
  hullAspectRatio?: number
  hullSymmetryPercent?: number
  silhouetteFitScore?: number
  pressureStatus?: 'pass' | 'warning' | 'error'
  pressureViolationCodes?: string[]
  airlockRoomCount?: number
  validAirlockRoomCount?: number
  exteriorAirlockRoomCount?: number
  internalAirlockRoomCount?: number
  pressureBoundaryDoorCount?: number
  invalidPressureDoorCount?: number
  exteriorHatchCount?: number
  unresolvedExteriorHatchCount?: number
  pressureCompartmentCount?: number
  interlockGroupCount?: number
  invalidInterlockGroupCount?: number
}

interface MapJSONV2CandidateSelection {
  schemaVersion: 2
  evaluatorVersion: 'grid-candidate-v2'
  masterSeed: string
  requestedCandidates: number
  evaluatedCandidates: number
  passedCandidates: number
  rejectedCandidates: number
  selectedSeed: string
  selectedIndex: number
  paretoRank: number
  balancedScore: number
  objectives: {
    routeClarity: number
    hullUseFit: number
    ttrpgChoice: number
  }
  reasonCodes: string[]
}
```

All metadata objects are strict. Nullable distance fields accept only finite
numbers or `null`; no other metric is nullable. Slice 1B must version the
transport if its producer needs a field outside this frozen set.

`generatorVersion` is explicit so importing software never substitutes its own
current generator version for the producer version.

## Canonical Units

All positions, rectangle fields, polygon vertices, offsets, widths, clearances,
and extents that are expressed in geometry units are safe integers. The fixed
unit declaration is exact and matches the canonical document unit system:
`1 grid cell = 1024 geometry units`.

V2 has no V1-style `grid.cellSize`, duplicate `gridX`/`gridWidth` fields, or
floating-point source geometry. Composition-lattice and route-lattice
constraints remain semantic domain validation, not alternate unit systems.

## Deck Contract

Every V2 deck explicitly supplies:

- `id`, `name`, and safe-integer `level`;
- a facility envelope record with `id`, archetype, and `MultiPolygon` geometry;
- `facilityAuthorship`;
- arrays for structural voids, zone polygons, rooms, doors, routes, junctions,
  and layers;
- pressure topology version 2.

The nested DTOs use the normative field matrix below and remain independently
declared transport types. Unless marked optional with `?`, every field is
required. Every object in the matrix is strict.

`geometry integer` means a safe integer. `positive geometry integer` means a
safe integer greater than zero. `normalized offset` means a finite number in the
closed interval `[0, 1]`; it is dimensionless and is not a geometry-unit value.
`finite non-negative` means a finite number greater than or equal to zero.

| Record | Exact fields |
|--------|--------------|
| `IntPoint` | `x: safe integer`, `y: safe integer` |
| `Polygon` | `outer: IntPoint[>=3]`, `holes?: IntPoint[>=3][]` |
| `MultiPolygon` | `polygons: Polygon[>=1]` |
| `FacilityEnvelope` | `id`, `archetype`, `geometry` |
| `StructuralVoid` | `id`, `kind`, `geometry`, `traversable`, `visibleToPlayer` |
| `ZoneAdjacency` | `kind: require/prefer/avoid`, `targetRole`, `weight?: finite non-negative` |
| `ZonePolygon` | `id`, `role`, `geometry`, `adjacencyConstraints` |
| `Section` | `id`, `role`, `geometry`, `pressureCompartmentId?` |
| `Portal` | `id`, `sectionId`, `position`, `width: positive geometry integer`, `pressureBoundary`, `pressureRole?`, `fromCompartmentId?`, `toCompartmentId?`, `accessRole?` |
| `Connection` | `id`, `kind`, `geometry`, `pressureCompartmentId?`, `from`, `to` |
| `RectRoomGeometry` | `kind: rect`, `x/y: geometry integer`, `width/height: positive geometry integer` |
| `PolygonRoomGeometry` | `kind: polygon`, `geometry` |
| `RoomPort` | `id`, `side`, `offset: normalized offset`, `mode`, `routeIds`, `doorId?` |
| `Room` | `id`, `type`, `name`, `geometry`, `ports`, `zoneId?`, `exterior`, `tags`, `circulationRole?`, `pressureCompartmentId?`, `facilitySectionId?` |
| `Door` | `id`, `roomId`, `portId`, `semantic`, `routeIds`, `pressureBoundary`, `pressureRole?`, `interlockGroupId?`, `fromCompartmentId?`, `toCompartmentId?`, `exterior` |
| `RoomPortAnchor` | `kind: roomPort`, `roomId`, `portId` |
| `DoorAnchor` | `kind: door`, `roomId`, `doorId` |
| `JunctionAnchor` | `kind: junction`, `junctionId` |
| `CorridorPointAnchor` | `kind: corridorPoint`, `corridorId`, `segmentId`, `offset: normalized offset`, `sourcePointId?` |
| `FreeAnchor` | `kind: free`, `position` |
| `RoutePathPoint` | `id`, `position`, `locked` |
| `RoutePath` | `kind: orthogonal`, `points[>=2]`, `segmentIds` |
| `RouteProfile` | `version: 1`, `purpose`, `traversalMode`, `exposure`, `accessRole?`, `hazardRoles`, `scenarioRoles` |
| `Route` | `id`, `kind`, `layerId`, `width: positive geometry integer`, `clearance: non-negative geometry integer`, `startAnchor`, `endAnchor`, `path`, `linkedRouteIds`, `profile` |
| `Junction` | `id`, `kind`, `position`, `routeIds` |
| `PressureCompartment` | `id`, `label`, `kind`, `nominalState`, `roomIds`, `facilitySectionIds`, `facilityConnectionIds` |
| `PressureInterlockGroup` | `id`, `chamberRoomId`, `innerDoorIds`, `outerDoorId?` |
| `PressureTopology` | `version: 2`, `outsideCompartmentId`, `externalEnvironment`, `compartments`, `exteriorHatchDoorIds`, `interlockGroups` |
| `LayerElement` | `kind`, `id` |
| `Layer` | `id`, `role`, `name`, `visible`, `locked`, `opacity: finite [0,1]`, `order: geometry integer`, `elements` |

Closed values match V3 wire semantics: archetype is ship/station/outpost; wall
side is north/east/south/west; port mode is fixed/sliding; junction kind is
T/X/hub/airlock-chamber; connection kind is sealed-neck/covered-link/
exposed-link/buried-link; exposure is interior/covered/exposed/buried; pressure
roles, compartment kinds, nominal states, external environment, and layer
element kinds use their existing closed V3 literals. Semantic strings such as
room type, role, route kind, purpose, and traversal mode accept and preserve
surrounding whitespace when they contain at least one non-whitespace character.
Stable IDs are non-empty and must equal their trimmed value, so leading or
trailing whitespace is rejected.

The deck array contains at least one entry. Route path
`segmentIds.length === points.length - 1` is a semantic invariant enforced by
the V3 constructor; schema validation still requires both arrays and at least
two points. Collection ceilings remain the existing V3 limits described below.

Every canonical identity is explicit, including document, deck, envelope,
structural-void, zone, section, connection, portal, room, room-port, door,
route, route-path-point, route-segment, junction, layer,
pressure-compartment, and interlock-group IDs. The importer never derives an ID
from an index, seed, label, entity name, parent ID, or source hash.

### Facility Authorship

`envelope-authored` has only `kind: "envelope-authored"`. Its rooms omit
`facilitySectionId`, its pressure compartments contain empty
`facilitySectionIds` and `facilityConnectionIds`, and its layers contain no
facility section or connection references.

`section-graph` has exact compiler version `1`, explicit sections, and explicit
connections. Each section supplies `id`, non-empty `role`, geometry, and optional
pressure-compartment ownership. Each connection supplies `id`, closed `kind`,
geometry, optional pressure-compartment ownership, and complete `from` and `to`
boundary portals. Portal records include all IDs, section ownership, integer
position and width, pressure semantics, and optional access role.

Section-graph rooms contain exactly one `facilitySectionId`. Section-graph decks
contain no zone polygons and their rooms omit `zoneId`. Every section and
connection appears exactly once in an explicitly supplied layer.

### Tactical Entities

Rooms explicitly supply canonical geometry, ports, reciprocal route IDs,
optional door IDs, semantic fields, pressure ownership, and section membership
where required. Doors explicitly supply room/port ownership, reciprocal route
IDs, and complete pressure semantics.

Routes explicitly supply layer ownership, integer width and clearance, both
anchors, orthogonal path points with IDs and lock state, segment IDs, reciprocal
linked-route IDs, and a complete route profile v1. Profile `purpose`,
`traversalMode`, `exposure`, `hazardRoles`, and `scenarioRoles` are required;
only `accessRole` is optional.

Junctions explicitly supply ID, closed kind, integer position, and reciprocal
route IDs. No anchor, door, point, segment, junction, or relationship may be
synthesized during import.

### Pressure And Layers

Every deck carries pressure topology version `2`. Every compartment explicitly
supplies `roomIds`, `facilitySectionIds`, and `facilityConnectionIds`, including
empty arrays. Exterior hatch door IDs and interlock groups are explicit.

Every layer explicitly supplies its stable ID, role, name, visibility, lock
state, opacity, order, and complete entity references. Facility section and
connection layer element kinds are valid only where their referenced entities
exist.

## Import API And Dispatch

The public API is:

```ts
type GeneratedMapV3Input =
  | { readonly format: 'map-json-v2'; readonly map: unknown }
  | { readonly format: 'map-json-v1'; readonly map: unknown }
  | { readonly format: 'legacy-map-json-v1'; readonly map: unknown }

type GeneratedMapV3ImportResult =
  | { readonly success: true; readonly document: MapDocumentV3 }
  | { readonly success: false; readonly diagnostics: readonly GeneratedMapImportDiagnostic[] }

function importGeneratedMapToV3(input: unknown): GeneratedMapV3ImportResult
```

The API reuses the existing diagnostic record shape. It does not overload or
widen `importGeneratedMap`.

Dispatch is exact:

- `map-json-v2`: strict V2 parse, detached content mapping without inference,
  then `createMapDocumentV3`;
- `map-json-v1`: call `importGeneratedMap` unchanged, then pass its successful
  V2 document to `migrateMapDocumentV2ToV3`;
- `legacy-map-json-v1`: the same existing-importer-then-migration sequence.

No second V1 schema or conversion implementation is permitted.

On successful V2 import, mapping is exact: `documentId` becomes document `id`;
root `generatorVersion` and metadata `archetype` become their document fields;
provenance receives `source: "map-json-v2"`, `sourceVersion: "2.0.0"`, `seed`,
`subtype`, `sizeTier`, `generatedAt`, and one `generated-map-import` stage with
version `2`. No other metadata is mapped. Generated V2 transport does not carry
editor locks, so the importer supplies an empty lock array. On V1 import,
existing compatibility, repair, and provenance stages are retained unchanged.
Pure migration adds V3 domain defaults but does not add a provenance stage.

## Strictness, Bounds, And Diagnostics

The outer dispatch envelope is strict for all three formats and contains exactly
`format` and `map`. Every V2 payload object schema is recursively strict. Unknown
properties are errors at their exact source paths. V1 payload schemas and their
permissive metadata behavior are unchanged.

The API accepts materialized plain JSON-compatible data, normally received
through structured clone. It does not accept JSON text, so the document JSON
character limit does not apply. It makes no hostile Proxy `ownKeys` or descriptor
CPU/allocation guarantee.

After strict outer dispatch selects `map-json-v2`, one importer-private read-once
snapshot operation materializes the payload. While materializing each known
bounded array, it checks the cached array length before reading any element.
Snapshot access failures become root diagnostics whose message starts with
`boundary_error:`. Recursive V2
schema parsing consumes the resulting detached snapshot without rereading the
source. Stateful ordinary getters therefore cannot present different values to
preflight and parsing, and oversized observable collections reject before their
elements are traversed. After mapping, the V3 constructor remains authoritative
for `FACILITY_VALIDATOR_V1` and
`FACILITY_COMPILER_V1` deck, source, room, route, route-point, traversal,
geometry-vertex, live-storage, and work ceilings. Conversion does not reset
domain compiler budgets or weaken constructor validation. Budget exhaustion is
a failed import, never a partial result or repair.

Slice 1A intentionally makes no stronger universal CPU or allocation guarantee
for envelope-authored materialized objects than `createMapDocumentV3` already
provides. It adds no new universal nested-entry cap and no hostile Proxy
guarantee. The bounded persistence boundary remains JSON text, not this
structured-data API.

Diagnostic rules are:

- discriminator failures use `$.format`, missing payload uses `$.map`, outer
  unknown keys use their outer paths, and payload schema failures are rooted
  below `$.map`;
- unknown fields remain distinguishable as strict-schema failures;
- constructor, compiler, migration, and cross-reference failures use root path
  `$` and preserve the stable domain error code or entity-bearing message;
- malformed input never throws from the public API;
- failure contains diagnostics and no document.

Exact paths are not recreated by duplicating domain semantic validation in the
importer.

## Immutability And Determinism

The importer does not mutate input on success or failure. Successful output is
detached from transport identities and deeply frozen by the V3 constructor.

JSON stringify/parse of a valid V2 transport preserves its imported normalized
V3 hash. For imported documents accepted by `serializeMapDocumentV3` within the
persistence size cap, V3 serialize/reopen also preserves the normalized document
and hash. Source array order may normalize according to V3 rules, but it cannot
change compiled envelope semantics or entity identity.

## Test Strategy

Tests are written before implementation and cover:

1. A minimal envelope-authored V2 fixture imports without sections.
2. A representative section-graph fixture preserves every supplied ID,
   geometry, portal, membership, route profile, pressure reference, and layer
   reference.
3. Missing document, deck, envelope, entity, point, segment, or layer IDs fail
   instead of being derived.
4. Wrong format, bridge version, unit declaration, profile version, pressure
   version, and compiler version fail.
5. Unknown top-level and deeply nested properties fail at exact paths.
6. Non-integer or unsafe geometry values fail without scaling.
7. Missing profile, section membership, reciprocal pressure membership, or
   layer participation fails.
8. A stale materialized envelope and other semantic failures are contained at
   root with stable messages.
9. V1 and legacy results equal explicit existing V1 import followed by pure
   migration under normalized V3 JSON and hash.
10. Existing `importGeneratedMap` still rejects V2 and preserves its V1-to-V2
    behavior.
11. Success and failure leave input unchanged; output is detached and frozen.
12. JSON-compatible transport round-trip and V3 persistence round-trip preserve
    normalized hashes for fixtures within the persistence size cap.
13. Deck, source, room, route, route-point, geometry, traversal, storage, and
    work limits reject according to existing V3 guarantees, including V1 input
    that exceeds the V3 deck limit during migration.
14. Mandatory pressure v2, explicit generator version, provenance mapping, and
    intentional dropping of transport-only review metadata are pinned.
15. Every malformed input case is contained by the public result union and does
    not throw or return a partial document.
16. Table-driven metadata tests cover every required field, every optional and
    nullable metric, closed status unions, candidate-selection integer fields,
    and unknown metadata keys.
17. Scalar boundary tests cover normalized offsets, positive dimensions and
    widths, non-negative clearance and adjacency weight, layer opacity/order,
    safe integers, and route point/segment cardinality.
18. Dispatch diagnostics pin `$.format`, `$.map`, strict outer unknown keys, and
    nested payload paths separately.
19. One-snapshot tests prove stateful ordinary getters are read once and
    oversized collections reject before element traversal.

Focused tests run with the existing generated-map importer, V2-to-V3 migration,
V3 document, and V3 persistence suites. The repository gate remains
`npm run check`.

## Acceptance Criteria

Slice 1A is complete when:

- the new V3 import API returns V3 on success for all three accepted formats;
- V2 import performs no inference, synthesis, repair, or unit conversion;
- V1 production import behavior remains unchanged;
- strict fixtures and negative cases pin the complete boundary;
- focused tests and `npm run check` pass;
- technical specification, development plan, MapJSON contract, architecture
  notes, and roadmap describe the implemented but inactive V2 boundary;
- roadmap foundation status reflects the actual repository integration state at
  delivery time rather than retaining stale feature-branch wording.

## Deferred Work

Slice 1B will make the production generator, facade, candidate selector, worker,
preview, and gallery emit and consume `map-json-v2`. Slice 1C will make the
editor/store/persistence runtime exclusively V3. Freighter facility generation,
facility commands, projection, rendering, and desktop/mobile interactions remain
later slices.
