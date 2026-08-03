# MapJSON v2 Import Boundary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an independent strict `MapJSONV2` contract and `importGeneratedMapToV3` API without changing current V1 production generation or the V2 editor runtime.

**Architecture:** V2 transport DTOs live in a generator-owned module with no document-domain dependency. A separate persistence importer dispatches V2 through one detached snapshot, strict transport schemas, and direct `createMapDocumentV3FromSnapshot` construction; V1 formats reuse the existing importer and pure migration. Production writers and consumers remain unchanged until later slices.

**Tech Stack:** TypeScript 5.6, Zod 4, Vitest 4 with at most two workers, existing V3 snapshot/constructor internals, dependency-free canonical integer geometry, Node 22.

## Global Constraints

- Read `AGENTS.md`, `docs/TECHNICAL_SPECIFICATION.md`, `docs/DEVELOPMENT_PLAN.md`, `docs/EXECUTION_ROADMAP.md`, `docs/generator/11_output_json_contract.md`, and `docs/superpowers/specs/2026-08-03-map-json-v2-import-boundary-design.md` before editing.
- Use TDD for every task: write one focused failing test, run it RED, implement the smallest behavior, and run it GREEN.
- Keep existing `MapJSON`, `importGeneratedMap`, V1 fixtures, production generator, worker protocol, gallery, editor store, persistence controllers, and canvas behavior unchanged.
- `MapJSONV2` uses exact payload version `2.0.0` and exact units `{ kind: 'fixed-point-grid', unitsPerCell: 1024 }`.
- V2 transport DTOs must not alias, extend, `Pick`, or `Omit` V1 `MapJSON` or V3 document entity interfaces.
- V2 import performs no scaling, ID derivation, anchor synthesis, orthogonalization, zone reconstruction, layer synthesis, or hidden repair.
- Every V2 deck carries pressure topology version 2; every route carries route profile version 1.
- The V2 path snapshots the selected payload once; preflight and strict parsing consume that same detached snapshot.
- V1 and legacy paths call the existing `importGeneratedMap` and then `migrateMapDocumentV2ToV3`; do not duplicate V1 schemas or conversion.
- Do not add runtime dependencies.
- Vitest must use at most two workers.
- After each task, use fresh specification-compliance and code-quality reviewer subagents before continuing.
- Commit only the files listed for that task; never stage the pre-existing untracked `.superpowers/` tree.

## File Structure

- Create `src/generators/mapJsonV2.ts`: frozen V2 constants and independently declared transport DTOs.
- Modify `src/generators/index.ts`: export only the V2 constants and transport types; do not alter existing V1 exports.
- Create `src/persistence/generatedMapV3Importer.ts`: strict dispatch, one-snapshot V2 parsing, direct V3 conversion, V1 migration compatibility, and diagnostic containment.
- Modify `src/persistence/index.ts`: export the new V3 importer without changing old exports.
- Create `src/persistence/__tests__/generatedMapV3Importer.test.ts`: focused transport, compatibility, boundary, and round-trip tests.
- Create `src/persistence/__fixtures__/map-json-v2/envelope-authored.json`: minimal complete V2 fixture with no inferred fields.
- Create `src/persistence/__fixtures__/map-json-v2/section-graph.json`: representative complete section-graph fixture.
- Modify `docs/TECHNICAL_SPECIFICATION.md`, `docs/DEVELOPMENT_PLAN.md`, `docs/EXECUTION_ROADMAP.md`, `docs/generator/11_output_json_contract.md`, and `docs/architecture/MAP_EDITOR_TECHNOLOGY_ADR.md`: describe the implemented but inactive 1A boundary.

---

### Task 1: Independent MapJSON V2 Transport Types

**Files:**
- Create: `src/generators/mapJsonV2.ts`
- Modify: `src/generators/index.ts`
- Test: `src/persistence/__tests__/generatedMapV3Importer.test.ts`

**Interfaces:**
- Consumes: geometry-only `MultiPolygon`/`IntPoint` primitives where wire semantics are identical.
- Produces: `MAP_JSON_V2_VERSION`, `MAP_JSON_V2_UNITS`, `MapJSONV2`, `MapJSONV2Deck`, and all nested `MapJSONV2*` DTOs from the spec.

- [ ] **Step 1: Write the failing constants and JSON-shape test**

Create the test file with a compile-time `satisfies MapJSONV2` object and runtime assertions:

```ts
import { describe, expect, it } from 'vitest'

import {
  MAP_JSON_V2_UNITS,
  MAP_JSON_V2_VERSION,
  type MapJSONV2,
} from '../../generators/mapJsonV2'

describe('MapJSON v2 transport contract', () => {
  it('publishes an independent exact version and unit system', () => {
    expect(MAP_JSON_V2_VERSION).toBe('2.0.0')
    expect(MAP_JSON_V2_UNITS).toEqual({
      kind: 'fixed-point-grid',
      unitsPerCell: 1024,
    })
  })

  it('is plain JSON-compatible data', () => {
    const value = minimalEnvelopeMap() satisfies MapJSONV2
    expect(JSON.parse(JSON.stringify(value))).toEqual(value)
  })
})
```

Define `minimalEnvelopeMap()` locally in the test with every required root/meta/deck field and annotate its return value with `MapJSONV2`. The initial RED remains the missing transport module.

- [ ] **Step 2: Run the focused test and confirm RED**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts --maxWorkers=2`

Expected: FAIL because `../../generators/mapJsonV2` does not exist.

- [ ] **Step 3: Declare the transport constants and DTOs**

Implement independent interfaces exactly as frozen in the design. Start with:

```ts
import type { MultiPolygon } from '../geometry/types'

export const MAP_JSON_V2_VERSION = '2.0.0' as const
export const MAP_JSON_V2_UNITS = Object.freeze({
  kind: 'fixed-point-grid' as const,
  unitsPerCell: 1024 as const,
})

export interface MapJSONV2 {
  readonly version: typeof MAP_JSON_V2_VERSION
  readonly documentId: string
  readonly generatorVersion: string
  readonly units: typeof MAP_JSON_V2_UNITS
  readonly meta: MapJSONV2Meta
  readonly decks: readonly MapJSONV2Deck[]
}
```

Declare the following independent DTO groups; all fields are readonly and all arrays are readonly:

- `MapJSONV2Meta`: `name`, closed `archetype`, `subtype`, closed `sizeTier`, `seed`, `generatedAt`, `tags`, `ttrpgMetrics`, optional `candidateSelection`.
- Metrics required numbers: `totalRooms`, `totalConnectors`, `estimatedCombatEncounters`, `estimatedExplorationMinutes`, `keyLocations`, `hiddenAreas`.
- Metrics optional nullable numbers: `averageRoomRouteDistance`, `longestRoomRouteDistance`, `criticalRoomPairPathDistance`, `averageEntryToCriticalDistance`.
- Metrics optional closed strings: `playabilityStatus`, `aestheticStatus`, `facilityStructureStatus`, `pressureStatus` use pass/warning/error; `entryBasis` uses provided/inferred/fallback-first-room/none.
- Metrics optional string arrays: `playabilityViolationCodes`, `aestheticViolationCodes`, `facilityStructureViolationCodes`, `pressureViolationCodes`.
- Metrics remaining optional numbers: `connectedRoomPercent`, `isolatedRooms`, `loopCount`, `deadEndRatio`, `corridorDeadEndCount`, `junctionCount`, `maxJunctionDegree`, `averageCorridorTurns`, `criticalReachability`, `reachableRoomPairPercent`, `alternateRoutePairPercent`, `alternateRoutePairCandidateCount`, `circulationCycleRank`, `zoneTransitionCount`, `throughRoomCount`, `circulationHubRoomCount`, `hullUtilizationPercent`, `corridorTurnRatio`, `clusteredJunctionPairs`, `ambiguousDoorCount`, `doorMetadataMismatchCount`, `hullComponentCount`, `structuralVoidCount`, `structuralVoidCollisionCount`, `hullAspectRatio`, `hullSymmetryPercent`, `silhouetteFitScore`, `airlockRoomCount`, `validAirlockRoomCount`, `exteriorAirlockRoomCount`, `internalAirlockRoomCount`, `pressureBoundaryDoorCount`, `invalidPressureDoorCount`, `exteriorHatchCount`, `unresolvedExteriorHatchCount`, `pressureCompartmentCount`, `interlockGroupCount`, `invalidInterlockGroupCount`.
- `MapJSONV2CandidateSelection`: exact schema/evaluator literals, master/selected seeds, requested/evaluated/passed/rejected counts, selected index, Pareto rank, balanced score, three objective numbers, and reason codes.
- Geometry/facility DTOs: point, polygon, multipolygon, envelope, structural void, zone adjacency/polygon, section, portal, connection, and envelope-authored/section-graph authorship union.
- Tactical DTOs: rect/polygon room geometry union; room port and room; door; room-port/door/junction/corridor-point/free anchor union; route path point/path; route profile; route; junction.
- Pressure/layer DTOs: pressure compartment/interlock/topology v2; layer element and layer.
- `MapJSONV2Deck`: `id`, `name`, `level`, `facilityEnvelope`, `facilityAuthorship`, `structuralVoids`, `zonePolygons`, `rooms`, `doors`, `routes`, `junctions`, mandatory `pressure`, and `layers`.

The exact entity fields are:

```text
Point{x,y}; Polygon{outer,holes?}; MultiPolygon{polygons}
Envelope{id,archetype,geometry}
StructuralVoid{id,kind,geometry,traversable,visibleToPlayer}
ZoneAdjacency{kind,targetRole,weight?}; Zone{id,role,geometry,adjacencyConstraints}
Section{id,role,geometry,pressureCompartmentId?}
Portal{id,sectionId,position,width,pressureBoundary,pressureRole?,fromCompartmentId?,toCompartmentId?,accessRole?}
Connection{id,kind,geometry,pressureCompartmentId?,from,to}
RoomPort{id,side,offset,mode,routeIds,doorId?}
Room{id,type,name,geometry,ports,zoneId?,exterior,tags,circulationRole?,pressureCompartmentId?,facilitySectionId?}
Door{id,roomId,portId,semantic,routeIds,pressureBoundary,pressureRole?,interlockGroupId?,fromCompartmentId?,toCompartmentId?,exterior}
RoomPortAnchor{kind,roomId,portId}; DoorAnchor{kind,roomId,doorId}
JunctionAnchor{kind,junctionId}; FreeAnchor{kind,position}
CorridorPointAnchor{kind,corridorId,segmentId,offset,sourcePointId?}
RoutePoint{id,position,locked}; RoutePath{kind,points,segmentIds}
RouteProfile{version,purpose,traversalMode,exposure,accessRole?,hazardRoles,scenarioRoles}
Route{id,kind,layerId,width,clearance,startAnchor,endAnchor,path,linkedRouteIds,profile}
Junction{id,kind,position,routeIds}
PressureCompartment{id,label,kind,nominalState,roomIds,facilitySectionIds,facilityConnectionIds}
PressureInterlock{id,chamberRoomId,innerDoorIds,outerDoorId?}
Pressure{version,outsideCompartmentId,externalEnvironment,compartments,exteriorHatchDoorIds,interlockGroups}
LayerElement{kind,id}; Layer{id,role,name,visible,locked,opacity,order,elements}
```

Use the closed literals in the design for every discriminator. Do not import `MapJSON`, `MapDocumentV3`, `MapDeckV3`, `RoomV3`, `RouteV3`, or pressure/layer document types. Export the new constants/types from `src/generators/index.ts` without renaming existing V1 exports.

- [ ] **Step 4: Run focused tests and typecheck**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts --maxWorkers=2`

Expected: PASS for the two transport tests.

Run: `npm run typecheck`

Expected: PASS and no V1 call-site changes.

- [ ] **Step 5: Request two-stage subagent review**

Specification reviewer checks every DTO against the normative field matrix and confirms no domain/V1 aliases. Code-quality reviewer checks naming, readonly usage, JSON compatibility, and public exports.

- [ ] **Step 6: Commit the checkpoint**

```bash
git add src/generators/mapJsonV2.ts src/generators/index.ts src/persistence/__tests__/generatedMapV3Importer.test.ts
git commit -m "feat: define map json v2 transport"
```

---

### Task 2: Strict Dispatch And Metadata Boundary

**Files:**
- Create: `src/persistence/generatedMapV3Importer.ts`
- Modify: `src/persistence/index.ts`
- Modify: `src/persistence/__tests__/generatedMapV3Importer.test.ts`

**Interfaces:**
- Consumes: `MapJSONV2`, `MAP_JSON_V2_VERSION`, `MAP_JSON_V2_UNITS`, and `GeneratedMapImportDiagnostic`.
- Produces: `GeneratedMapV3Input`, `GeneratedMapV3ImportResult`, and `importGeneratedMapToV3(input: unknown): GeneratedMapV3ImportResult`.

- [ ] **Step 1: Add failing strict-dispatch and metadata tests**

Add table-driven tests for:

```ts
expect(diagnosticsFrom(importGeneratedMapToV3({
  format: 'future-map-json',
  map: minimalEnvelopeMap(),
}))).toContainEqual(expect.objectContaining({ path: '$.format' }))

expect(diagnosticsFrom(importGeneratedMapToV3({
  format: 'map-json-v2',
}))).toContainEqual(expect.objectContaining({ path: '$.map' }))

expect(diagnosticsFrom(importGeneratedMapToV3({
  format: 'map-json-v2',
  map: minimalEnvelopeMap(),
  extra: true,
}))).toContainEqual(expect.objectContaining({ path: '$.extra' }))
```

Clone the map and insert unknown keys at payload root, metadata, metrics, and candidate-selection objectives. Assert each path is rooted under `$.map`. Entity-level unknown-key cases belong to Task 3 after those schemas exist. Add acceptance/rejection tables for every required metric, nullable distance metric, status union, non-negative candidate integer, finite score, closed size tier, semantic string, and stable ID.

- [ ] **Step 2: Run the focused tests and confirm RED**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts --maxWorkers=2`

Expected: FAIL because `importGeneratedMapToV3` is not exported.

- [ ] **Step 3: Implement strict outer dispatch and reusable scalar schemas**

Use `z.strictObject` recursively. Keep path formatting compatible with the existing generated-map diagnostic shape:

```ts
export type GeneratedMapV3ImportResult =
  | { readonly success: true; readonly document: MapDocumentV3 }
  | { readonly success: false; readonly diagnostics: readonly GeneratedMapImportDiagnostic[] }

const semanticString = z.string().refine(value => value.trim().length > 0, 'Must not be empty')
const stableId = semanticString.refine(value => value === value.trim(), 'Must not have surrounding whitespace')
const safeInteger = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER)
const nonNegativeInteger = safeInteger.nonnegative()
const finiteNumber = z.number().finite()

const dispatchSchema = z.strictObject({
  format: z.enum(['map-json-v2', 'map-json-v1', 'legacy-map-json-v1']),
  map: z.unknown(),
})
```

Implement strict root, units, metadata, metrics, and candidate-selection schemas. At this checkpoint, valid V2 input returns exactly `{ success: false, diagnostics: [{ path: '$', message: 'map-json-v2-conversion-not-implemented' }] }`; Task 3 removes this temporary branch. The task is complete only when malformed inputs never reach that branch and all diagnostic paths match the spec.

When Zod emits `unrecognized_keys`, expand each reported key into its own diagnostic at `formatPath([...prefix, ...issue.path, key])`; do not report only the parent object path. Other Zod issues use their ordinary issue path.

The diagnostic shape remains exactly `{ path: string; message: string }`. Zod diagnostics retain `issue.message`. Boundary access uses `{ path: '$', message: `boundary_error: ${safeErrorMessage(error)}` }`. Constructor, compiler, and migration failures use `{ path: '$', message: safeErrorMessage(error) }`; do not invent a `code` property.

- [ ] **Step 4: Run focused tests and V1 importer regression tests**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts src/persistence/__tests__/generatedMapImporter.test.ts --maxWorkers=2`

Expected: PASS for strict dispatch/metadata and all existing V1 tests.

- [ ] **Step 5: Request two-stage subagent review**

Specification reviewer checks the frozen metadata field set, nullability, numeric classes, and exact diagnostic roots. Code-quality reviewer checks recursive strictness and confirms the old importer was not modified.

- [ ] **Step 6: Commit the checkpoint**

```bash
git add src/persistence/generatedMapV3Importer.ts src/persistence/index.ts src/persistence/__tests__/generatedMapV3Importer.test.ts
git commit -m "feat: add strict map json v2 dispatch"
```

---

### Task 3: Complete V2 Schemas And Direct Envelope Import

**Files:**
- Create: `src/persistence/__fixtures__/map-json-v2/envelope-authored.json`
- Modify: `src/persistence/generatedMapV3Importer.ts`
- Modify: `src/persistence/__tests__/generatedMapV3Importer.test.ts`

**Interfaces:**
- Consumes: the independent V2 DTOs plus `snapshotMapDocumentV3` and `createMapDocumentV3FromSnapshot` from the V3 internal boundary.
- Produces: successful direct import for complete envelope-authored V2 maps with exact IDs and no inference.

- [ ] **Step 1: Add a failing complete envelope-authored fixture test**

Create a JSON fixture containing one deck, explicit envelope/layer/pressure IDs, empty tactical arrays, and transport-only review metadata. Assert:

```ts
const result = importGeneratedMapToV3({ format: 'map-json-v2', map: envelopeFixture })
const document = documentFrom(result)

expect(document).toMatchObject({
  id: envelopeFixture.documentId,
  schemaVersion: 3,
  generatorVersion: envelopeFixture.generatorVersion,
  archetype: envelopeFixture.meta.archetype,
  locks: [],
  provenance: {
    source: 'map-json-v2',
    sourceVersion: '2.0.0',
    seed: envelopeFixture.meta.seed,
    subtype: envelopeFixture.meta.subtype,
    sizeTier: envelopeFixture.meta.sizeTier,
    generatedAt: envelopeFixture.meta.generatedAt,
    stages: [{ name: 'generated-map-import', version: '2' }],
  },
})
expect(document.decks[0].facilityAuthorship).toEqual({ kind: 'envelope-authored' })
expect(document.decks[0].facilityEnvelope.id).toBe(envelopeFixture.decks[0].facilityEnvelope.id)
expect(document).not.toHaveProperty('meta')
```

Add negative tables for safe integers, positive dimensions/widths, normalized offsets, non-negative clearance/weights, opacity/order, at least one deck, at least two route points, and segment-count mismatch.

- [ ] **Step 2: Run the focused test and confirm RED**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts --maxWorkers=2`

Expected: FAIL with the temporary conversion-not-implemented diagnostic.

- [ ] **Step 3: Implement all strict entity schemas and envelope conversion**

Implement one `z.strictObject` per Task 1 entity record and discriminated unions for room geometry, facility authorship, and route anchors. Apply this exact scalar/cardinality matrix:

```text
all IDs: non-empty and equal to trim(value)
semantic strings: contain at least one non-whitespace character; preserve whitespace
geometry coordinates/level/layer order: safe integers
rectangle width/height, portal width, route width: positive safe integers
route clearance: non-negative safe integer
room-port and corridor-point offsets: finite [0,1]
zone adjacency weight: optional finite non-negative
layer opacity: finite [0,1]
polygon outer/hole rings: at least 3 points; multipolygon: at least 1 polygon
decks: at least 1; route path points: at least 2
route segment count: semantic constructor invariant points.length - 1
pressure version: exactly 2; route profile version: exactly 1
facility compiler version: exactly 1; transport version: exactly 2.0.0
```

Add nested unknown-key tests for deck, point, polygon, room, port, door, every anchor variant, path point, profile, pressure compartment/interlock, and layer element; expansion must report the concrete unknown key path. Convert parsed V2 to `MapDocumentV3Content` by copying every canonical field and supplying only document-owned values:

```ts
const content: MapDocumentV3Content = {
  id: map.documentId,
  archetype: map.meta.archetype,
  generatorVersion: map.generatorVersion,
  decks: map.decks.map(copyMapJsonV2Deck),
  locks: [],
  provenance: {
    source: 'map-json-v2',
    sourceVersion: MAP_JSON_V2_VERSION,
    seed: map.meta.seed,
    subtype: map.meta.subtype,
    sizeTier: map.meta.sizeTier,
    generatedAt: map.meta.generatedAt,
    stages: [{ name: 'generated-map-import', version: '2' }],
  },
}
```

Implement `copyMapJsonV2Deck` as a field-for-field detached copy into `MapDeckV3Content`: copy the envelope, authorship, voids, zones, rooms, doors, routes, junctions, pressure, and layers without defaults or derived values. Do not cast the independent transport DTO to a domain type and do not call V1 conversion helpers.

For this checkpoint, call `snapshotMapDocumentV3(tagged.map)` exactly once, strict-parse that detached value, and call the internal already-detached V3 constructor. Task 4 replaces this generic snapshot call with the importer-private path-aware bounded snapshot while preserving the same parse/conversion interfaces.

- [ ] **Step 4: Run focused tests and parser regression tests**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts src/persistence/__tests__/mapDocumentParser.test.ts --maxWorkers=2`

Expected: PASS for envelope import, scalar boundaries, and existing parser behavior.

- [ ] **Step 5: Request two-stage subagent review**

Specification reviewer traces every fixture field to output or intentional metadata dropping and checks that no ID is synthesized. Code-quality reviewer checks schema reuse, diagnostic containment, and that direct mapping stays readable.

- [ ] **Step 6: Commit the checkpoint**

```bash
git add src/persistence/generatedMapV3Importer.ts src/persistence/__tests__/generatedMapV3Importer.test.ts src/persistence/__fixtures__/map-json-v2/envelope-authored.json
git commit -m "feat: import envelope-authored map json v2"
```

---

### Task 4: Section-Graph Semantics And One-Snapshot Boundary

**Files:**
- Create: `src/persistence/__fixtures__/map-json-v2/section-graph.json`
- Modify: `src/persistence/generatedMapV3Importer.ts`
- Modify: `src/persistence/__tests__/generatedMapV3Importer.test.ts`

**Interfaces:**
- Consumes: `MapDocumentV3BoundaryAccessError`, the internal already-detached V3 constructor, V3 section-graph preflight/constructor behavior, and compiler v1 limits.
- Produces: complete section-graph preservation, one-snapshot access, and contained boundary/budget diagnostics.

- [ ] **Step 1: Add failing section-graph preservation tests**

Build the fixture from the existing station/outpost compiler gold patterns, but include one valid room, route, pressure compartment, section layer reference, and connection layer reference. Assert every source ID, portal, room membership, route profile, pressure reciprocal membership, and layer element survives import.

Add negative cases for missing `facilitySectionId`, non-empty section-graph `zonePolygons`, room `zoneId`, stale envelope, absent pressure, pressure version 1, missing reciprocal membership, and missing/duplicate facility layer participation.

Add V2-path boundary cases for deck 17, a combined source/derived-portal case with 33 connections (which simultaneously exceeds 32 sources and implies 66 portals), room 513, route 513, cumulative route point 8,193, geometry vertex/traversal 32,769, compiler live-storage overflow, and compiler work overflow. For array-cardinality cases, wrap element `0` in a throwing getter/Proxy and assert the stable cardinality diagnostic occurs without reading it.

- [ ] **Step 2: Add failing one-snapshot and preflight-order tests**

Install ordinary stateful getters on `decks` and nested route points; each getter returns valid data once and invalid data thereafter. Assert one read and successful import. Add an oversized route-points array whose first element getter throws; assert cardinality rejection occurs without reading that element. Add a throwing getter and assert a root `boundary_error` result rather than a throw.

- [ ] **Step 3: Run focused tests and confirm RED**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts --maxWorkers=2`

Expected: FAIL until the V2 branch snapshots once before preflight and parse.

- [ ] **Step 4: Implement same-snapshot preflight and section-graph conversion**

After strict outer dispatch, snapshot only `tagged.map` once with an importer-private `snapshotMapJsonV2` modeled on the existing read-once boundary. Its path-aware materializer must enforce before element access: decks <= 16; sections + connections <= 32; portals <= 64; rooms <= 512; routes <= 512; cumulative route points <= 8,192; and section-graph traversal/geometry entries <= 32,768. Its section-graph deck branch reads/caches sibling source lengths before cloning either array. It counts ring/container lengths before point traversal and caches every ordinary property/getter read so accepted values materialize once into one detached snapshot.

Run strict `mapJsonV2Schema.safeParse(snapshot)` against that detached snapshot, map it to detached `MapDocumentV3Content`, call `preflightMapDocumentV3SectionGraphsV1(content)` to retain the authoritative domain preflight, then pass the same content to `createMapDocumentV3FromSnapshot`. Compiler validation remains responsible for source geometry, portal relationships, live-storage, and work budgets. Catch `MapDocumentV3BoundaryAccessError`, Zod failures, compiler failures, and semantic failures into the documented result union.

Do not snapshot parsed content again. Do not reset compiler budgets. Keep schema diagnostics below `$.map`; keep constructor/compiler failures at `$` with the original stable message.

- [ ] **Step 5: Run focused V3 boundary suites**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts src/domain/__tests__/mapDocumentV3.test.ts src/domain/__tests__/facilityEnvelopeCompiler.test.ts --maxWorkers=2`

Expected: PASS, including getter read-once and cardinality-before-element-access tests.

- [ ] **Step 6: Request two-stage subagent review**

Specification reviewer checks section ownership, pressure reciprocity, exact layer participation, budget sharing, and diagnostic roots. Code-quality reviewer checks snapshot reuse and rejects duplicate semantic validation in the importer.

- [ ] **Step 7: Commit the checkpoint**

```bash
git add src/persistence/generatedMapV3Importer.ts src/persistence/__tests__/generatedMapV3Importer.test.ts src/persistence/__fixtures__/map-json-v2/section-graph.json
git commit -m "feat: import section-graph map json v2"
```

---

### Task 5: V1 Compatibility, Immutability, And Round Trips

**Files:**
- Modify: `src/persistence/generatedMapV3Importer.ts`
- Modify: `src/persistence/__tests__/generatedMapV3Importer.test.ts`

**Interfaces:**
- Consumes: `importGeneratedMap`, `migrateMapDocumentV2ToV3`, V3 fingerprints, and V3 persistence parser/serializer.
- Produces: V3 success for active/legacy V1 with exact existing semantics and deterministic V2/V3 round trips.

- [ ] **Step 1: Add failing V1 equivalence tests**

For active and legacy fixtures, compute the expected document explicitly:

```ts
const imported = importGeneratedMap(input)
if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
const expected = migrateMapDocumentV2ToV3(imported.document)
const actual = documentFrom(importGeneratedMapToV3(input))
expect(normalizedDocumentJson(actual)).toBe(normalizedDocumentJson(expected))
```

Assert the existing importer still rejects `map-json-v2` and still returns schema V2 for both existing formats. Add a 17-deck V1 case that imports to V2 but becomes a contained V3 migration failure.

- [ ] **Step 2: Add failing immutability and round-trip tests**

For both V2 fixtures and both V1 formats, retain `structuredClone(input)`, import success/failure variants, and assert the input remains equal. Assert output is deeply frozen and object identities are disjoint. Assert JSON stringify/parse of V2 transport preserves normalized V3 hash, and `serializeMapDocumentV3` followed by `parseMapDocumentV3Json` preserves the document/hash for fixtures below the persistence cap.

- [ ] **Step 3: Run focused tests and confirm RED**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts --maxWorkers=2`

Expected: FAIL until V1 branches call the old importer and migration.

- [ ] **Step 4: Implement V1 delegation and migration containment**

Pass the strict outer envelope unchanged to `importGeneratedMap`. Return its diagnostics unchanged on V1 import failure. On success, call only `migrateMapDocumentV2ToV3`; contain migration exceptions at `$`. Do not add provenance stages or alter old importer behavior.

- [ ] **Step 5: Run all related suites**

Run: `npx vitest run src/persistence/__tests__/generatedMapV3Importer.test.ts src/persistence/__tests__/generatedMapImporter.test.ts src/domain/__tests__/mapDocumentMigration.test.ts src/persistence/__tests__/mapDocumentParser.test.ts src/domain/__tests__/documentFingerprint.test.ts --maxWorkers=2`

Expected: PASS with V1 equivalence and unchanged V1 regression evidence.

- [ ] **Step 6: Request two-stage subagent review**

Specification reviewer checks exact V1 delegation and migration equality. Code-quality reviewer checks input detachment, frozen output, no duplicate parser, and no behavior change in existing production files.

- [ ] **Step 7: Commit the checkpoint**

```bash
git add src/persistence/generatedMapV3Importer.ts src/persistence/__tests__/generatedMapV3Importer.test.ts
git commit -m "feat: migrate generated v1 maps to v3"
```

---

### Task 6: Documentation Sync And Repository Gate

**Files:**
- Modify: `docs/TECHNICAL_SPECIFICATION.md`
- Modify: `docs/DEVELOPMENT_PLAN.md`
- Modify: `docs/EXECUTION_ROADMAP.md`
- Modify: `docs/generator/11_output_json_contract.md`
- Modify: `docs/architecture/MAP_EDITOR_TECHNOLOGY_ADR.md`

**Interfaces:**
- Consumes: final exported API, constants, tests, and actual repository integration state.
- Produces: documentation that distinguishes implemented inactive 1A from deferred 1B/1C.

- [ ] **Step 1: Update docs with only implemented facts**

Record:

- `MapJSONV2` contract and `importGeneratedMapToV3` exist;
- V2 direct import preserves canonical facility semantics without repair;
- V1 compatibility delegates to old import plus migration;
- production still emits `map-json-v1` and editor runtime remains V2;
- worker/gallery cutover is 1B and runtime cutover is 1C;
- roadmap foundation wording reflects the actual merged state.

Do not claim freighter generation, V2 worker output, V3 store adoption, facility commands, rendering, or UI.

- [ ] **Step 2: Run documentation and source consistency searches**

Run: `git diff --check`

Expected: no whitespace errors in files changed by this plan.

Search for `MapJSON v2.*not implemented`, stale `feature branch` foundation wording, and `importGeneratedMapToV3` references. Confirm remaining “not implemented” statements refer specifically to production producer/worker/runtime adoption.

- [ ] **Step 3: Run the full repository gate**

Run: `npm run check`

Expected:

- all Vitest files pass with zero failures;
- ESLint reports zero errors (existing warnings may remain);
- TypeScript build passes;
- production generator boundary passes;
- Vite production build succeeds.

- [ ] **Step 4: Request final whole-range subagent reviews**

Dispatch one specification-compliance reviewer over the design, plan, and complete implementation range. Dispatch an independent code reviewer over the same range, with special attention to strict schema completeness, snapshot/preflight ordering, V1 behavior preservation, hidden inference, and test gaps. Fix all Critical and Important findings in new commits, rerun focused tests after each fix, then rerun `npm run check`.

- [ ] **Step 5: Commit documentation**

```bash
git add docs/TECHNICAL_SPECIFICATION.md docs/DEVELOPMENT_PLAN.md docs/EXECUTION_ROADMAP.md docs/generator/11_output_json_contract.md docs/architecture/MAP_EDITOR_TECHNOLOGY_ADR.md
git commit -m "docs: record map json v2 import boundary"
```

- [ ] **Step 6: Verify final state**

Run: `git status --short --branch`

Expected: only the pre-existing untracked `.superpowers/` path remains; no plan-owned source, test, fixture, or documentation changes are uncommitted.
