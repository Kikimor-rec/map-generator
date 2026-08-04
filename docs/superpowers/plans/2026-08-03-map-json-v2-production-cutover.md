# MapJSON v2 Production Cutover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Pre-execution requirement:** This reviewed plan and the human-clarified design must be committed together before Task 1 starts. Implementation assumes that approval commit already exists.

**Goal:** Make directly authored and strictly accepted `MapJSONV2` the only newly generated production transport while retaining the current `MapDocumentV2` editor through one reversible, fail-closed projection.

**Architecture:** Tasks 1-9 add compiling, source-compatible foundations that current V1 production does not activate: immutable materialization, direct writer stages, dedicated V2 acceptance and editor-persistence boundaries, a dedicated projector, strict protocol/lifecycle machinery, corpus projections, and boundary-scanner capabilities. Task 10 is the indivisible activation checkpoint: it switches the repository-shaped generator contracts, all call sites, worker, panel/gallery, Apply, direct editor imports, maintained scripts, corpus pins, active boundary rules, and production-status docs together, then runs the complete test/type/boundary gates before commit. Task 11 performs whole-range review, full verification, and evidence-only documentation.

**Tech Stack:** TypeScript 5.6, React 18, Zustand 5, Zod 4, Vitest 4 with at most two workers, Node 22, TypeScript compiler API, existing `MapJSONV2`, `MapDocumentV2`, `MapDocumentV3`, and V2/V3 document constructors.

## Global Constraints

- Read `AGENTS.md`, `docs/TECHNICAL_SPECIFICATION.md`, `docs/DEVELOPMENT_PLAN.md`, `docs/EXECUTION_ROADMAP.md`, `docs/architecture/ACTIVE_GENERATOR_ADR.md`, `docs/generator/01_generation_pipeline.md`, `docs/generator/11_output_json_contract.md`, and `docs/superpowers/specs/2026-08-03-map-json-v2-production-cutover-design.md` before editing.
- The user approved the continuation clarification recorded in the design on 2026-08-04: repository production functions accept `GeneratorOptions`/`GridGeneratorOptions`, not a separate request argument, and use the exact repository-concrete `2/3/3/4` signatures below. The human must review and commit that clarified design together with this final plan before Task 1.
- Use TDD for every behavior: add a focused test, observe the specified feature-missing failure, implement the smallest behavior, and run every modified test before commit.
- Every committed task must pass `npm run typecheck`; `src/**/__tests__/**` is excluded from `tsconfig.json`, so compile-time production contracts live in included `src/type-tests/productionGenerationContracts.ts`.
- Run every Vitest command with `--maxWorkers=2`; `npm run test` already enforces this cap.
- Do not add runtime or development dependencies or a new TypeScript config.
- Production authors only V2 transport `2.0.0`, generator version `0.1.0`, and `{ kind: 'fixed-point-grid', unitsPerCell: 1024 }`.
- Current slice-1B occupancy production authors exactly one generated deck. Preserve deck-array APIs, canonical deck order, and deterministic future deck ID policy, but do not claim active multi-deck generation.
- Every generated deck is `facilityAuthorship: { kind: 'envelope-authored' }`; rooms omit `facilitySectionId`; pressure compartments carry empty `facilitySectionIds`/`facilityConnectionIds`; layers contain no facility section/connection elements.
- After Task 10, production must not construct or consume V1 transport, call `convertToMapJSON`, `convertToDeckLayout`, `convertToEditorFormat`, `importGeneratedMap`, or reach `migrateMapDocumentV2ToV3`.
- V1 writer/importer/editor adapters remain only in detached compatibility/corpus paths; do not add production overloads or fallback acceptance.
- Capture one detached, deeply frozen `GridGeometrySnapshot`; compute metrics from that exact snapshot; combine them into one deeply frozen `GridMaterializationSnapshot`; never rebuild placements, graph, pressure, envelope, voids, or authored-free terminals from mutable state.
- Occupancy boundaries use `n * 1024`, centers use `n * 1024 + 512`, and half cells use multiples of `512`; do not round, clamp, tolerate epsilon, fall back, or use `value * 1024 / tileSize`. Copy canonical envelope/void geometry unchanged.
- Preserve candidate seed salt `grid-candidate-v1`, objective formula, candidate-count tables, and generation limits.
- Task 10 activates these exact repository-shaped production signatures with no defaults and no optional hooks:

  ```ts
  generateMap(options: GeneratorOptions, dependencies: ProductionGenerationDependencies): GenerationResult
  generateMapAsync(options: GeneratorOptions, hooks: CandidateGenerationHooks, dependencies: ProductionGenerationDependencies): Promise<GenerationResult>
  generateBestGridMap(options: GridGeneratorOptions, candidateCount: number, dependencies: ProductionGenerationDependencies): BestGridMapResult
  generateBestGridMapAsync(options: GridGeneratorOptions, candidateCount: number, hooks: CandidateGenerationHooks, dependencies: ProductionGenerationDependencies): Promise<BestGridMapResult>
  ```

- `ProductionGenerationDependencies` requires `candidateAcceptance: CandidateV2Acceptance` and `generatedAt: () => string`; worker/gallery obtain these only from named orchestration factories. Low-level tests use explicit deterministic dependencies.
- Strict-accept each candidate before ranking, strict-accept a fresh finalized payload again, and rank/finalize only the exact detached/frozen accepted payload.
- Check cancellation immediately before and after candidate acceptance and before final acceptance/return.
- Aggregate `playabilityStatus === 'error'` is advisory; explicit connectivity, isolated-room, reachability, fallback-entry, route/reference/anchor, facility/envelope, pressure, schema/import, and finite-objective failures remain hard.
- Worker protocol parsing validates exact outer/type-specific keys and leaves COMPLETE `map` unknown; main-thread V2 acceptance is a separate trust boundary.
- Preview/gallery/Apply retain one recursively frozen `{ payload, document, applyDocument }`; project V3-to-V2 exactly once and never re-import/re-project during Apply.
- One `GenerationRunStateMachine` epoch governs worker start, gallery start, cancel, close, and unmount. Stale progress/error/writer completion/acceptance/gallery callbacks cannot commit.
- Project only reversible envelope-authored V3; reject section graphs, polygon rooms, facility membership/layer/lock references, non-default profiles, and invalid pressure downgrade with stable typed errors.
- Runtime generator-to-persistence architecture checks scan `src/generators/**/*.ts` and `src/generators/**/*.tsx` while excluding `src/generators/**/__tests__/**`, `src/generators/**/*.test.*`, `src/generators/**/*.spec.*`, and `src/testing/**`. Writer tests may import persistence.
- After each task, dispatch a fresh specification-compliance reviewer followed by a fresh code-quality reviewer; resolve all Critical/Important findings.
- The plan/design approval commit is a hard prerequisite, not a Task 11 cleanup. Task 11 may record evidence only and must never first introduce or stage either document.
- Commit commands are future checkpoints. Do not implement or commit while revising this plan.

## Pre-Execution Approval Gate

After the human reviews this final plan, commit exactly the two approval documents before any source/test task:

```bash
git add docs/superpowers/specs/2026-08-03-map-json-v2-production-cutover-design.md docs/superpowers/plans/2026-08-03-map-json-v2-production-cutover.md
git commit -m "docs: approve map json v2 production cutover plan"
```

Task 1 begins only from a `HEAD` containing that commit. If either document is modified or uncommitted when implementation starts, stop and ask the user to complete the approval gate.

## File Structure

- Create `src/generators/gridGenerator/occupancyMaterialization.ts`: plain frozen snapshot, explicit authored-free terminals, normalized identity, and one materialization result.
- Create `src/generators/gridGenerator/mapJsonV2Writer.ts`: static entities, exact field policies, three-stage routes, pressure v2, total architecture layer, and direct V2 root.
- Create `src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts`: V1 comparison writer consuming the same materialization snapshot.
- Create `src/generators/gridGenerator/gridDebugOutput.ts`: transport-neutral occupancy debug text.
- Create `src/generators/editorFormatCompatibility.ts`: detached V1 editor adapter.
- Create `src/generators/productionGenerationDependencies.ts`: additive dependency contracts.
- Create `src/persistence/generatedMapImportDiagnostic.ts`: dependency-neutral generated-map diagnostic contract used by V1/V2 acceptance.
- Create `src/persistence/generatedMapV2Acceptance.ts`: V2-only snapshot/schema/direct conversion, accepted pair, and session; no V1 importer or migration imports.
- Refactor `src/persistence/generatedMapV3Importer.ts`: V2 delegation to the dedicated module; V1 compatibility remains here.
- Create `src/domain/mapDocumentProjection.ts`: temporary projector and errors, with no migration-symbol ownership.
- Create `src/domain/__tests__/mapDocumentProjection.test.ts`: projector matrix/reversibility.
- Create `src/generation/productionGenerationDependencies.ts`: named worker/gallery dependency factories.
- Create `src/persistence/mapDocumentV2Persistence.ts`: isolated V2 document schemas, parsing, and serialization; generic parser delegates/re-exports for compatibility.
- Extend `src/ui/panels/generationPanelModel.ts`: pure response resolver and complete `GenerationRunStateMachine` before panel activation.
- Extend corpus helpers and boundary library before activation; Task 10 turns them on atomically.
- Create `src/type-tests/productionGenerationContracts.ts` in Task 10 so `npm run typecheck` verifies exact signatures and omissions.
- Create `scripts/typecheck-maintained-scripts.mjs` and `scripts/maintained-script-globals.d.ts` in Task 10; compile exactly six maintained scripts through the installed TypeScript API without another tsconfig or dependency.

---

### Task 1: Plain Materialization, Explicit Free Terminals, Neutral Debug, And Compatibility Decoupling

**Files:**
- Create: `src/generators/gridGenerator/occupancyMaterialization.ts`
- Create: `src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts`
- Create: `src/generators/gridGenerator/gridDebugOutput.ts`
- Create: `src/generators/editorFormatCompatibility.ts`
- Modify: `src/generators/gridGenerator/convert.ts`
- Modify: `src/generators/gridGenerator/occupancyGenerator.ts`
- Modify: `src/generators/gridGenerator/index.ts`
- Modify: `src/generators/generator.ts`
- Modify: `src/generators/index.ts`
- Modify: `src/generators/compatibility/index.ts`
- Modify: `src/generators/compatibility/legacyPipeline.ts`
- Modify: `src/generators/gridGenerator/metrics.ts`
- Test: `src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts`
- Test: `src/generators/__tests__/productionProfiles.test.ts`
- Modify test imports: `src/generators/__tests__/connectorRepresentation.test.ts`
- Modify test imports: `src/generators/gridGenerator/__tests__/pressureTopology.test.ts`
- Modify test imports: `src/generators/gridGenerator/__tests__/endpointAnchors.test.ts`

**Interfaces:**
- Produces:

  ```ts
  export interface AuthoredFreeTerminalSource {
    readonly sourceKey: string
    readonly position: Readonly<IntPoint>
  }
  export interface FrozenOccupancySnapshot {
    readonly width: number
    readonly height: number
    readonly tileSize: number
    readonly tiles: readonly (readonly FrozenTileSnapshot[])[]
    readonly archetype: GridCanvas['archetype']
    readonly sizeTier: GridCanvas['sizeTier']
    readonly originalHullMask?: readonly (readonly boolean[])[]
  }
  export interface GridGeometrySnapshot {
    readonly request: Readonly<GenerationRequest>
    readonly generationIdentity: string
    readonly generatedAt: string
    readonly canvas: FrozenOccupancySnapshot
    readonly placements: readonly FrozenRoomPlacement[]
    readonly corridorGraph: FrozenCorridorGraph
    readonly pressureSource: FrozenGeneratedPressureTopologyV1
    readonly facilityEnvelope: MultiPolygon
    readonly structuralVoids: readonly MultiPolygon[]
    readonly authoredFreeTerminals: readonly AuthoredFreeTerminalSource[]
  }
  export interface GridMaterializationSnapshot {
    readonly geometry: GridGeometrySnapshot
    readonly metrics: Readonly<TTRPGMetrics>
  }
  export function captureGridGeometrySnapshot(input: {
    readonly request: Readonly<GenerationRequest>
    readonly generatedAt: string
    readonly canvas: GridCanvas
    readonly placements: readonly RoomPlacement[]
    readonly authoredFreeTerminals: readonly AuthoredFreeTerminalSource[]
  }): GridGeometrySnapshot
  export function generateGridMaterialization(
    options: GridGeneratorOptions,
    generatedAt: string,
    authoredFreeTerminals: readonly AuthoredFreeTerminalSource[],
  ): GridMaterializationResult
  ```

- `AuthoredFreeTerminalSource.sourceKey` is non-empty, trimmed, unique; position is a canonical safe-integer point already in 1024-unit space. Capture rejects duplicate keys/positions and freezes detached records. Current occupancy `generateGridMapV2` passes `[]` because slice 1B authors no free terminals. Writer tests pass records such as `{ sourceKey: 'fixture-terminal-east', position: { x: 4096, y: 2048 } }`.
- Generation identity encodes this exact normalized record with lexicographically sorted keys:

  ```ts
  {
    candidateSeed: String(effectiveSeed),
    archetype: options.archetype ?? 'ship',
    subtype: options.subtype ?? 'explorer',
    styleProfile: options.styleProfile ?? 'utilitarian',
    sizeTier: options.sizeTier ?? 'md',
    gridUnit: 1024,
    boundsHint: null,
    symmetry: null,
    modularity: null,
    readability: null,
    loopiness: options.loopiness ?? 0.5,
    secretness: null,
    danger: options.danger ?? 0.3,
    setpieceBias: null,
    decks: 1,
    maxRoomsPerDeck: null,
    verticality: 0,
    roomCountTarget: null,
    includeList: [],
    excludeList: [],
    mustHaveSetpieces: [],
    accessPolicy: 'soft',
    maxCorridorLength: null,
    maxDeadEndRatio: null,
    minAltPathsBetweenCritical: null,
    maxRoomsTotal: null,
  }
  ```

  Null means the repository API does not expose that control in slice 1B; arrays and all other defaults are materialized. Normalize finite `-0` to `0`; reject non-finite values. Exclude quality effort, debug, trace, and output-format selection because they do not alter one candidate's geometry/semantics.
- Produces `writeGridMaterializationAsMapJsonV1(snapshot): MapJSON`, `generateGridDebugOutput(canvas: FrozenOccupancySnapshot): string`, and compatibility-owned `LegacyGenerationResult` containing V1 map/intermediates/issues/timing.

- [ ] **Step 1: Write failing snapshot/free/debug/legacy tests**

```ts
const snapshot = captureGridGeometrySnapshot({
  request,
  generatedAt: '2026-08-03T12:00:00.000Z',
  canvas,
  placements,
  authoredFreeTerminals: [{
    sourceKey: 'fixture-terminal-east',
    position: { x: 4096, y: 2048 },
  }],
})
expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot)
expect(Object.getPrototypeOf(snapshot.canvas)).toBe(Object.prototype)
expectDeepFrozen(snapshot)
```

Mutate canvas/placements/free source after capture and assert unchanged JSON/disjoint identities. Spy on graph, pressure, envelope, void extraction once. Reject inferred/unlisted terminal, duplicate key/position, non-canonical terminal coordinate, function/symbol/cycle/prototype input. Assert `generateGridDebugOutput` bytes equal old output. Assert legacy regression returns `LegacyGenerationResult` without importing production `GenerationResult`.

- [ ] **Step 2: Run RED**

Run: `npx vitest run src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts src/generators/__tests__/productionProfiles.test.ts src/generators/__tests__/connectorRepresentation.test.ts src/generators/gridGenerator/__tests__/pressureTopology.test.ts src/generators/gridGenerator/__tests__/endpointAnchors.test.ts --maxWorkers=2`

Expected: FAIL because materialization/free-terminal/debug/compatibility owners do not exist.

- [ ] **Step 3: Extract source-compatibly**

Refactor occupancy stages into `generateGridMaterialization`; current `generateGridMapV2` calls it with `new Date().toISOString()` and `[]`, then the V1 compatibility writer, preserving current behavior until Task 10. Move debug output to `gridDebugOutput.ts`. Keep `convert.ts` as an exact temporary re-export shim. Keep `convertToEditorFormat` temporarily re-exported from facade/index while compatibility tests import the explicit compatibility barrel.

Materialize effective request defaults and all design identity fields, sort keys/lists, normalize `-0`, reject non-finite values, exclude debug/trace/output format. Freeze geometry before calculating metrics from captured canvas/placements/graph/pressure.

- [ ] **Step 4: Run all modified tests and typecheck**

Run the exact RED command again. Expected: PASS.

Run: `npm run typecheck`

Expected: PASS; active signatures/re-exports remain source-compatible.

- [ ] **Step 5: Two-stage review**

Specification reviewer checks plain fields, explicit authored-free contract, empty active source, one capture, identity fields, neutral debug, same-snapshot V1 writer, and legacy decoupling. Code-quality reviewer checks plain JSON cloning/freezing, no methods/prototypes, deterministic failures, and unchanged active behavior.

- [ ] **Step 6: Commit**

```bash
git add src/generators/gridGenerator/occupancyMaterialization.ts src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts src/generators/gridGenerator/gridDebugOutput.ts src/generators/editorFormatCompatibility.ts src/generators/gridGenerator/convert.ts src/generators/gridGenerator/occupancyGenerator.ts src/generators/gridGenerator/index.ts src/generators/generator.ts src/generators/index.ts src/generators/compatibility/index.ts src/generators/compatibility/legacyPipeline.ts src/generators/gridGenerator/metrics.ts src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts src/generators/__tests__/productionProfiles.test.ts src/generators/__tests__/connectorRepresentation.test.ts src/generators/gridGenerator/__tests__/pressureTopology.test.ts src/generators/gridGenerator/__tests__/endpointAnchors.test.ts
git commit -m "refactor: isolate immutable generation materialization"
```

---

### Task 2: Exact Static V2 Entity Policies And Canonical Identity

**Files:**
- Create: `src/generators/gridGenerator/mapJsonV2Writer.ts`
- Modify: `src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts`

**Interfaces:**
- Produces `materializeGridV2StaticEntities(snapshot): GridV2StaticMaterialization` and private UTF-8 tuple/FNV/canonical geometry helpers.
- Exact slice-1B policies:

  ```ts
  const GENERATED_ROUTE_KIND = 'corridor' as const
  const GENERATED_ROUTE_WIDTH_UNITS = 1024 as const
  const GENERATED_ROUTE_CLEARANCE_UNITS = 0 as const
  const GENERATED_ROUTE_POINT_LOCKED = false as const
  const GENERATED_PORT_MODE = 'fixed' as const
  const GENERATED_VOID_KIND = 'generated-structural-void' as const
  const GENERATED_VOID_TRAVERSABLE = false as const
  const GENERATED_VOID_VISIBLE_TO_PLAYER = true as const
  ```

- Door semantic is the required source `DoorSemantic` (`standard | bulkhead | secure | airlock`) captured from tile classification; missing/unknown metadata rejects. Exterior pressure hatch semantic is exactly `airlock`. Generated room route endpoints use `roomPort` anchors; corresponding doors carry matching `routeIds` but are not substituted as route anchors. Exterior hatch ports have no route.

- [ ] **Step 1: Write failing ID/unit/entity policy tests**

Pin boundary/center/half-cell conversion; unchanged envelope/void canonical geometry; UTF-8 `<byteLength>:<value>` tuple fields joined with `|`; eight-lowercase-hex FNV-1a; point/ring/polygon keys; all normative document/deck/envelope/void/zone/room/port/door/layer/pressure IDs and collisions.

Assert the one active deck uses source ordinal `0`, retains its generated level, and receives `generated-deck-0-${hash(documentId, level, 0)}`. The writer consumes one `GridMaterializationSnapshot` in slice 1B; do not introduce a synthetic multi-deck writer API. Keep the documented level/source-ordinal formula as the required policy when a future slice adds array materialization. Assert room rects, fixed ports, required door semantics, exact structural-void constants, zones and canonical order. Reject polygon rooms, unknown door semantics, duplicate source IDs, key collisions, invalid safe integers, unresolved zones, and duplicate zone keys.

- [ ] **Step 2: Run RED**

Run: `npx vitest run src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts --maxWorkers=2`

Expected: FAIL because static V2 materialization/policies do not exist.

- [ ] **Step 3: Implement direct static entities**

Build only from `GridMaterializationSnapshot`; never construct V1 layout/transport or domain documents. Apply canonical sorting and collision ordinals. Compute port side/offset from exact room geometry and source wall/tangent position; mode is fixed. Copy source semantic fields and apply only the constants above.

- [ ] **Step 4: Run modified test and typecheck**

Run the RED command again. Expected: PASS.

Run: `npm run typecheck`

Expected: PASS; the writer stage is unused by production.

- [ ] **Step 5: Two-stage review**

Specification reviewer checks IDs/order/units and every exact field policy. Code-quality reviewer checks collision handling, source semantics, constants, and no V1/domain dependency.

- [ ] **Step 6: Commit**

```bash
git add src/generators/gridGenerator/mapJsonV2Writer.ts src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts
git commit -m "feat: materialize canonical v2 static entities"
```

---

### Task 3: Three-Stage Routes With Explicit Authored-Free Classification

**Files:**
- Modify: `src/generators/gridGenerator/mapJsonV2Writer.ts`
- Modify: `src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/endpointAnchors.test.ts`

**Interfaces:**
- Produces `materializeGridV2Routes(snapshot, staticEntities): GridV2RouteMaterialization` with updated rooms/doors, routes, junctions.
- Endpoint ownership key for free terminals is `free:${sourceKey}:${x},${y}` and exists only when an exact captured authored-free record matches the graph endpoint position.

- [ ] **Step 1: Write failing classification/reciprocity tests**

Cover exact room port, explicit junction, reciprocal two-route point, positive authored-free source, ordinary one-occurrence hub, multi-route junction, parallel routes, duplicate occurrence, self-edge, closed loop. With active `authoredFreeTerminals: []`, assert every otherwise-unclassified endpoint becomes a valid hub junction or rejects; never free.

Assert generated route kind `corridor`, width `1024`, clearance `0`, every path point `locked: false`, exact route profile defaults, fixed port reciprocity, classified door reciprocity, and no route on exterior hatch.

- [ ] **Step 2: Write failing canonical route ID/orientation tests**

Pin open forward/reverse tuple selection, closed minimum rotation and ownership tie-break, post-projection duplicate/collinear removal, route sorting, and exact route/point/segment/junction ID formulas. Reverse/permutate source graph and insert unrelated routes; existing outputs remain byte-equal.

- [ ] **Step 3: Run RED**

Run: `npx vitest run src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts src/generators/gridGenerator/__tests__/endpointAnchors.test.ts --maxWorkers=2`

Expected: FAIL because route stage and explicit free matching are absent.

- [ ] **Step 4: Implement endpoint, geometry/ID, reciprocal stages**

Stage 1 indexes exact room ports, graph occurrences, explicit junctions, and captured authored-free records with normative precedence. Stage 2 projects endpoints, adds orthogonal stubs/elbows, applies exact positions, removes zero-length/collinear automatic points, canonicalizes route orientation/order, and assigns IDs. Stage 3 constructs anchors and reciprocal port/door/junction/linked-route indexes, verifies segment offsets/endpoints, and records layer membership input.

- [ ] **Step 5: Run all modified tests and typecheck**

Run the RED command again. Expected: PASS.

Run: `npm run typecheck`

Expected: PASS; stage remains inactive.

- [ ] **Step 6: Two-stage review**

Specification reviewer checks classification precedence, authored-free exactness, policies, orientation, IDs, reciprocity. Code-quality reviewer checks no inferred free, no circular IDs, single graph use, exact comparisons.

- [ ] **Step 7: Commit**

```bash
git add src/generators/gridGenerator/mapJsonV2Writer.ts src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts src/generators/gridGenerator/__tests__/endpointAnchors.test.ts
git commit -m "feat: materialize canonical v2 route topology"
```

---

### Task 4: Complete Standalone Writer, Pressure V2, And Total Layer

**Files:**
- Modify: `src/generators/gridGenerator/mapJsonV2Writer.ts`
- Modify: `src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/pressureTopology.test.ts`

**Interfaces:**
- Produces `writeGridMapJsonV2(snapshot: GridMaterializationSnapshot): Readonly<MapJSONV2>`; production still does not call it.

- [ ] **Step 1: Write failing pressure/layer/root tests**

Assert exact compartment preservation plus empty facility arrays; exact hatch-to-door and inner-port-to-door mapping; sorted unique IDs; rejection of missing/duplicate/conflicting/cross-compartment mapping. Assert one architecture layer and exact-once multiset in fixed kind order. Assert metadata name, effective request fields, injected generatedAt, exact snapshot metrics/tags, deep freeze, strict import for ship/station/outpost standalone snapshots, and unique V3 stable IDs.

- [ ] **Step 2: Run RED**

Run: `npx vitest run src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts src/generators/gridGenerator/__tests__/pressureTopology.test.ts --maxWorkers=2`

Expected: FAIL because complete root/pressure/layer writing is absent.

- [ ] **Step 3: Complete writer without active switch**

Build pressure only after final doors. Create layer `layer-${deckId}-architecture`, role/name/presentation constants, assign every route, and compare expected/authored multisets before return. Use current active generator only to obtain deterministic snapshot inputs in tests; do not change `GridGeneratorResult`, selector, facade, worker, panel, or controller.

- [ ] **Step 4: Run all modified tests and typecheck**

Run the RED command again. Expected: PASS.

Run: `npm run typecheck`

Expected: PASS; active V1 remains unchanged.

- [ ] **Step 5: Two-stage review**

Specification reviewer checks pressure, total layer, root, freeze, strict import, one-deck reality. Code-quality reviewer checks indexes, deterministic errors, no active import.

- [ ] **Step 6: Commit**

```bash
git add src/generators/gridGenerator/mapJsonV2Writer.ts src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts src/generators/gridGenerator/__tests__/pressureTopology.test.ts
git commit -m "feat: complete standalone map json v2 writer"
```

---

### Task 5: Dedicated V2 Acceptance Boundary And Session

**Files:**
- Create: `src/generators/productionGenerationDependencies.ts`
- Modify: `src/generators/index.ts`
- Create: `src/persistence/generatedMapImportDiagnostic.ts`
- Modify: `src/persistence/generatedMapImporter.ts`
- Create: `src/persistence/generatedMapV2Acceptance.ts`
- Modify: `src/persistence/generatedMapV3Importer.ts`
- Modify: `src/persistence/index.ts`
- Create: `src/persistence/__tests__/generatedMapV2Acceptance.test.ts`
- Modify: `src/persistence/__tests__/generatedMapV3Importer.test.ts`
- Modify: `src/persistence/__tests__/generatedMapImporter.test.ts`

**Interfaces:**
- Produces generator-owned additive contracts and dedicated persistence APIs:

  ```ts
  export type CandidateV2Acceptance = (map: MapJSONV2) =>
    | { readonly success: true; readonly payload: Readonly<MapJSONV2> }
    | { readonly success: false; readonly diagnostics: readonly string[] }
  export interface ProductionGenerationDependencies {
    readonly candidateAcceptance: CandidateV2Acceptance
    readonly generatedAt: () => string
  }
  export interface AcceptedGeneratedMapV2 {
    readonly payload: Readonly<MapJSONV2>
    readonly document: MapDocumentV3
  }
  export type AcceptedGeneratedMapV2Result =
    | { readonly success: true; readonly accepted: AcceptedGeneratedMapV2 }
    | { readonly success: false; readonly diagnostics: readonly GeneratedMapImportDiagnostic[] }
  export interface CandidateAcceptanceSession {
    readonly accept: CandidateV2Acceptance
    resolve(payload: Readonly<MapJSONV2>): AcceptedGeneratedMapV2
  }
  export function acceptGeneratedMapV2(input: unknown): AcceptedGeneratedMapV2Result
  export function createCandidateAcceptanceSession(): CandidateAcceptanceSession
  ```

- `generatedMapImportDiagnostic.ts` owns and exports the existing `{ readonly path: string; readonly message: string }` `GeneratedMapImportDiagnostic`. `generatedMapImporter.ts` re-exports that type for source compatibility; both generated-map importers and V2 acceptance import it from the neutral owner.
- `generatedMapV2Acceptance.ts` may import the neutral diagnostic, V2 DTOs, and V3 direct constructor/preflight internals. It must not import `generatedMapImporter.ts`, `generatedMapV3Importer.ts`, or `mapDocumentMigration.ts`.

- [ ] **Step 1: Move V2 fixtures/tests and write failing ownership tests**

Move V2 snapshot/schema/direct-conversion tests from the mixed importer test into the dedicated test. Assert the exact `AcceptedGeneratedMapV2Result` discriminant/property shape and source import graph excludes V1 importer/migration. Assert one-read detached/frozen payload/document pairing, mutation immunity, exact diagnostics, identity session resolution, clone/foreign rejection, and two structurally equal distinct identities. Existing V1 importer tests assert the diagnostic type remains re-exported without runtime coupling.

- [ ] **Step 2: Run RED**

Run: `npx vitest run src/persistence/__tests__/generatedMapV2Acceptance.test.ts src/persistence/__tests__/generatedMapV3Importer.test.ts src/persistence/__tests__/generatedMapImporter.test.ts --maxWorkers=2`

Expected: FAIL because the dedicated module does not exist.

- [ ] **Step 3: Extract and delegate**

Move the shared diagnostic interface first, then refactor V2 snapshot fields, schemas, direct `MapDocumentV3Content` copy, preflight, and construction into the dedicated module. Session uses private `WeakMap<object, AcceptedGeneratedMapV2>`. Mixed importer delegates only its V2 branch to `acceptGeneratedMapV2`; its V1 branches retain `importGeneratedMap` plus migration.

- [ ] **Step 4: Run all modified tests and typecheck**

Run the exact RED command again. Expected: PASS.

Run: `npm run typecheck`

Expected: PASS; APIs are additive.

- [ ] **Step 5: Two-stage review**

Specification reviewer checks one-snapshot pair/session semantics and delegation. Code-quality reviewer checks prohibited imports, WeakMap privacy, schema ownership, no V1 leakage.

- [ ] **Step 6: Commit**

```bash
git add src/generators/productionGenerationDependencies.ts src/generators/index.ts src/persistence/generatedMapImportDiagnostic.ts src/persistence/generatedMapImporter.ts src/persistence/generatedMapV2Acceptance.ts src/persistence/generatedMapV3Importer.ts src/persistence/index.ts src/persistence/__tests__/generatedMapV2Acceptance.test.ts src/persistence/__tests__/generatedMapV3Importer.test.ts src/persistence/__tests__/generatedMapImporter.test.ts
git commit -m "feat: isolate generated v2 acceptance"
```

---

### Task 6: Dedicated Reversible Projection Boundary

**Files:**
- Create: `src/domain/mapDocumentProjection.ts`
- Modify: `src/domain/index.ts`
- Create: `src/domain/__tests__/mapDocumentProjection.test.ts`

**Interfaces:**
- Produces seven-code `EnvelopeProjectionError` and `projectEnvelopeAuthoredV3ToV2(document): MapDocumentV2` from the new module. `mapDocumentProjection.ts` must not import or re-export `migrateMapDocumentV2ToV3`.
- Stable messages are exact:

  ```text
  section-graph: Deck <deckId> uses section-graph authorship
  polygon-room: Room <entityId> on deck <deckId> uses polygon geometry
  facility-membership: Entity <entityId> on deck <deckId> has facility membership
  facility-layer-reference: Layer entity <entityId> on deck <deckId> references facility structure
  facility-lock-reference: Lock <entityId> on deck <deckId> references facility structure
  non-default-route-profile: Route <entityId> on deck <deckId> has a non-default V2 profile
  invalid-pressure-downgrade: Pressure entity <entityId> on deck <deckId> cannot downgrade to V1
  ```

- [ ] **Step 1: Create fixture mechanism and failing matrix**

Define test-local `createProjectableEnvelopeV3Fixture(overrides)` returning a valid two-deck fixture with all ordinary locks, layer presentation, pressure/interlocks, corridor-point anchors, optional provenance. Table-mutate each rejection class and assert exact error object/message/first canonical deck/entity.

- [ ] **Step 2: Write failing reversibility test**

Project then call migration only from the test and compare normalized V3 JSON. Assert deep freeze/disjointness and exact preservation.

- [ ] **Step 3: Run RED**

Run: `npx vitest run src/domain/__tests__/mapDocumentProjection.test.ts --maxWorkers=2`

Expected: FAIL because dedicated projector does not exist.

- [ ] **Step 4: Implement preflight and construction**

Reject all unsupported semantics before candidate construction. Omit only exact default route profiles and empty memberships; downgrade pressure v2 to v1; clone all representable fields; finish through `createMapDocumentV2`. No V1 importer, repair, synthesis, or migration import in production module.

- [ ] **Step 5: Run modified/new tests and typecheck**

Run the RED command plus `src/domain/__tests__/mapDocumentMigration.test.ts`, `mapDocumentV2.test.ts`, `mapDocumentV3.test.ts`. Expected: PASS.

Run: `npm run typecheck`

Expected: PASS.

- [ ] **Step 6: Two-stage review**

Specification reviewer checks all errors/default profile/pressure/preservation/reversibility. Code-quality reviewer checks module isolation and preflight atomicity.

- [ ] **Step 7: Commit**

```bash
git add src/domain/mapDocumentProjection.ts src/domain/index.ts src/domain/__tests__/mapDocumentProjection.test.ts
git commit -m "feat: add envelope-authored v3 projection"
```

---

### Task 7: V2 Persistence Isolation, Strict Response, Factories, And Run State Foundations

**Files:**
- Create: `src/persistence/mapDocumentV2Persistence.ts`
- Modify: `src/persistence/mapDocumentParser.ts`
- Modify: `src/persistence/__tests__/mapDocumentParser.test.ts`
- Create: `src/generation/productionGenerationDependencies.ts`
- Create: `src/generation/__tests__/productionGenerationDependencies.test.ts`
- Modify: `src/workers/generationProtocol.ts`
- Modify: `src/workers/__tests__/generationRuntime.test.ts`
- Modify: `src/ui/panels/generationPanelModel.ts`
- Modify: `src/ui/panels/__tests__/generationPanelModel.test.ts`

**Interfaces:**
- Moves the existing V2-only schemas/helpers and these exact exports into the isolated module while `mapDocumentParser.ts` imports and re-exports them unchanged:

  ```ts
  export type DiagnosticPath = readonly (string | number)[]
  export interface ParseDiagnostic {
    readonly code: string
    readonly path: DiagnosticPath
    readonly message: string
  }
  export type ParseResult =
    | { readonly ok: true; readonly document: MapDocumentV2 }
    | { readonly ok: false; readonly diagnostics: readonly ParseDiagnostic[] }
  export const MAX_MAP_DOCUMENT_JSON_CHARACTERS = 16 * 1024 * 1024
  export function parseMapDocumentV2(input: unknown): ParseResult
  export function parseMapDocumentV2Json(text: string): ParseResult
  export function serializeMapDocumentV2(document: MapDocumentV2): string
  ```

- `mapDocumentV2Persistence.ts` imports `MapDocumentV2` constructors/types directly from `../domain/mapDocumentV2`. It owns all V2 Zod schemas, snapshot/JSON limits, V2 semantic validation, parse diagnostics, and serialization helpers. It must not import the persistence barrel, `mapDocumentParser.ts`, any V3 module/type/schema, `mapDocumentMigration.ts`, or the domain barrel. `mapDocumentParser.ts` retains generic dispatch, V3 parsing/serialization, and V2-to-V3 migration, delegating its V2 paths to the isolated module for source compatibility.
- Produces named factories:

  ```ts
  createWorkerProductionGenerationDependencies(session, generatedAt): ProductionGenerationDependencies
  createGalleryProductionGenerationDependencies(session, generatedAt): ProductionGenerationDependencies
  parseGenerationWorkerResponse(value: unknown): GenerationWorkerResponseV2
  export type GenerationWorkerResponseV2 =
    | { readonly type: 'PROGRESS'; readonly requestId: string; readonly progress: number; readonly stage: string }
    | { readonly type: 'COMPLETE'; readonly requestId: string; readonly format: 'map-json-v2'; readonly map: unknown }
    | { readonly type: 'ERROR'; readonly requestId: string; readonly message: string }
    | { readonly type: 'CANCELLED'; readonly requestId: string }
  ```

  `GenerationWorkerResponseV2` is the additive future response union whose COMPLETE format is only `map-json-v2`; current `GenerationWorkerResponse` remains V1 until Task 10 aliases/replaces it atomically.

- Produces additive accepted-preview construction and pure lifecycle APIs:

  ```ts
  export interface AcceptedGenerationPreview {
    readonly payload: Readonly<MapJSONV2>
    readonly document: MapDocumentV3
    readonly applyDocument: MapDocumentV2
  }
  export function buildAcceptedGenerationPreview(
    accepted: AcceptedGeneratedMapV2,
  ): AcceptedGenerationPreview
  export interface GenerationRunState {
    readonly epoch: number
    readonly active: null | { readonly mode: 'worker' | 'gallery'; readonly requestId?: string }
    readonly phase: 'idle' | 'generating' | 'accepting' | 'ready' | 'applying' | 'error' | 'closed'
    readonly preview: AcceptedGenerationPreview | null
    readonly gallery: readonly AcceptedGenerationPreview[]
    readonly error: string | null
    readonly progress: number
  }
  export type GenerationRunEvent =
    | { readonly type: 'START_WORKER'; readonly requestId: string }
    | { readonly type: 'START_GALLERY' }
    | { readonly type: 'PROGRESS'; readonly epoch: number; readonly value: number }
    | { readonly type: 'BEGIN_ACCEPTANCE'; readonly epoch: number }
    | { readonly type: 'ACCEPTED_PREVIEW'; readonly epoch: number; readonly preview: AcceptedGenerationPreview }
    | { readonly type: 'ACCEPTED_GALLERY'; readonly epoch: number; readonly previews: readonly AcceptedGenerationPreview[] }
    | { readonly type: 'RUN_FAILED'; readonly epoch: number; readonly message: string }
    | { readonly type: 'BEGIN_APPLY' }
    | { readonly type: 'APPLY_FAILED'; readonly message: string }
    | { readonly type: 'APPLY_SUCCEEDED' }
    | { readonly type: 'CANCEL' | 'CLOSE' | 'UNMOUNT' }
  export type GenerationRunEffect =
    | { readonly type: 'TERMINATE_WORKER' }
    | { readonly type: 'POST_CANCEL'; readonly requestId: string }
    | { readonly type: 'CLEAR_INCOMPATIBLE_STATE' }
    | { readonly type: 'COMMIT_PREVIEW' | 'COMMIT_GALLERY' | 'COMMIT_APPLY' }
  export interface GenerationRunStateMachine {
    snapshot(): GenerationRunState
    dispatch(event: GenerationRunEvent): readonly GenerationRunEffect[]
    isCurrent(epoch: number): boolean
  }
  export function createGenerationRunStateMachine(): GenerationRunStateMachine
  ```

- [ ] **Step 1: Write failing V2 persistence isolation tests**

Keep all existing `mapDocumentParser.test.ts` behavior assertions. Add direct imports from `mapDocumentV2Persistence.ts` and assert byte/result parity with compatibility exports for valid, invalid, hostile, size-limit, and serialize/reparse cases. Source-import tests assert the isolated module owns V2 schemas/helpers and has no generic parser, persistence/domain barrel, V3, or migration edge.

- [ ] **Step 2: Write failing factory/protocol parser tests**

Assert factories return exact callback identities/time function and distinct named provenance. Parser rejects unknown keys/V1/malformed fields, leaves throwing Proxy map unread. Source tests assert worker factory imports dedicated acceptance type only; gallery factory same.

- [ ] **Step 3: Write failing state snapshots/effects tests**

Table every event from initial state. Assert cross-mode starts increment epoch and emit terminate/clear; stale epoch events are no-ops; current failures retain prior accepted local state; cancel/close/unmount clear local state and never editor state; Apply failure retains preview; success emits one commit. Test parse-to-accept and accept-to-commit invalidation using `BEGIN_ACCEPTANCE` and current checks.

- [ ] **Step 4: Run RED**

Run: `npx vitest run src/persistence/__tests__/mapDocumentParser.test.ts src/generation/__tests__/productionGenerationDependencies.test.ts src/workers/__tests__/generationRuntime.test.ts src/ui/panels/__tests__/generationPanelModel.test.ts --maxWorkers=2`

Expected: FAIL because the isolated V2 persistence owner, factories/protocol parser, and state machine do not exist.

- [ ] **Step 5: Extract persistence and implement unused trust/lifecycle foundations**

Move V2-only parser code without behavioral changes, then make generic parser V2 entry points delegate/re-export. Factories are pure wrappers around sessions and generatedAt. Protocol parser uses exact-key validation. `buildAcceptedGenerationPreview` calls `projectEnvelopeAuthoredV3ToV2` exactly once and deeply freezes `applyDocument`. State machine stores immutable snapshots, increments on every start/cancel/close/unmount, and returns effects without touching React/editor/Worker. Existing panel/store imports remain source-compatible and unwired until Task 10.

- [ ] **Step 6: Run all modified tests and typecheck**

Run the RED command again. Expected: PASS.

Run: `npm run typecheck`

Expected: PASS; foundations are additive.

- [ ] **Step 7: Two-stage review**

Specification reviewer checks V2 parser/serializer parity and isolation, trust order, named provenance, every lifecycle event/state retention. Code-quality reviewer checks no forbidden V2-persistence imports, generic delegation without schema duplication, pure transitions, exhaustive unions, immutable snapshots, and no DOM dependency.

- [ ] **Step 8: Commit**

```bash
git add src/persistence/mapDocumentV2Persistence.ts src/persistence/mapDocumentParser.ts src/persistence/__tests__/mapDocumentParser.test.ts src/generation/productionGenerationDependencies.ts src/generation/__tests__/productionGenerationDependencies.test.ts src/workers/generationProtocol.ts src/workers/__tests__/generationRuntime.test.ts src/ui/panels/generationPanelModel.ts src/ui/panels/__tests__/generationPanelModel.test.ts
git commit -m "refactor: isolate v2 persistence and generation trust"
```

---

### Task 8: Corpus Projection And Exact Same-Materialization Parity Foundation

**Files:**
- Modify: `src/testing/generationCorpus.ts`
- Modify: `src/generators/__tests__/generationCorpus.test.ts`

**Interfaces:**
- Produces three pure projections plus test-only registry/runner:

  ```ts
  normalizeGeneratedMapV2ForCorpus(map): unknown
  normalizeImportedV3ForCorpus(document): unknown
  projectGeneratedSemanticsForCorpus({ payload, document }): unknown
  class CorpusCandidateMaterializationRegistry {
    record(payload: Readonly<MapJSONV2>, snapshot: GridMaterializationSnapshot): void
    resolve(payload: Readonly<MapJSONV2>, selectedSeed: string): GridMaterializationSnapshot
  }
  runV2AndV1ParityForSelectedMaterialization(input): CorpusParityEvidence
  ```

- `projectGeneratedSemanticsForCorpus` returns the following required schema; names on the right denote normalized values/record arrays defined by the tests, not implementation identifiers. Each nested reference is a canonical ordinal token such as `room:0`, `port:0`, `route:0`, `segment:0:1`, `door:0`, `compartment:0`, or `interlock:0`:

  ```ts
  {
    archetype: payload.meta.archetype,
    decks: [{
      envelope: normalizedEnvelopeGeometry,
      structuralVoids: normalizedVoidGeometry,
      rooms: orderedRoomSemanticRecords,
      ports: orderedPortSemanticRecords,
      routes: orderedRouteSemanticRecords,
      junctions: orderedJunctionSemanticRecords,
      doors: orderedDoorSemanticRecords,
      pressure: { compartments: orderedCompartmentRecords, interlocks: orderedInterlockRecords },
    }],
    metrics: payload.meta.ttrpgMetrics,
    candidateSelection: {
      selectedSeed,
      selectedIndex,
      objectives,
      reasonCodes,
    },
  }
  ```

- [ ] **Step 1: Write failing normalization/token tests**

Assert only generated/provenance time normalization. Assert semantic projection exact included/excluded fields and canonical ordinal references/orders. Synthetic duplicate semantic keys use full projection tie-break; unresolved identical projections throw `Corpus semantic ordering is ambiguous for <kind> on deck <ordinal>`.

- [ ] **Step 2: Write failing same-snapshot parity test**

Generate candidate snapshots with deterministic child seeds, write/accept V2, record accepted payload identity to snapshot, select payload, resolve its exact snapshot, and write V1 via `writeGridMaterializationAsMapJsonV1`. Import V1 only in test corpus; compare V1-migrated V3 semantics against V2 accepted pair. Assert registry rejects clone/wrong seed and never invokes `legacyPipeline`.

- [ ] **Step 3: Run RED**

Run: `npx vitest run src/generators/__tests__/generationCorpus.test.ts --maxWorkers=2`

Expected: FAIL because pure projections/registry/parity runner do not exist.

- [ ] **Step 4: Implement foundations without replacing current pins**

Implement transport/imported/semantic projections and registry using `WeakMap` plus deterministic selected-seed verification. Keep existing production corpus assertions until Task 10 activates three new expected hashes.

Define pin approval mechanism: on mismatch, `formatCorpusApprovalEvidence` prints case ID, old/new selected index, three actual lowercase eight-hex hashes, and classified reasons. A reviewer must inspect normalized diff and enter exact literals into fixture source; tests never auto-write pins and no wildcard/snapshot acceptance is allowed.

- [ ] **Step 5: Run modified test and typecheck**

Run the RED command again. Expected: PASS for additive helpers and existing pins.

Run: `npm run typecheck`

Expected: PASS.

- [ ] **Step 6: Two-stage review**

Specification reviewer checks same selected materialization, projection semantics, tokens, approval mechanism. Code-quality reviewer checks no legacy pipeline, pure deterministic helpers, identity/seed guard.

- [ ] **Step 7: Commit**

```bash
git add src/testing/generationCorpus.ts src/generators/__tests__/generationCorpus.test.ts
git commit -m "test: add v2 corpus parity foundations"
```

---

### Task 9: Boundary Scanner Capabilities And Exact Runtime Scope

**Files:**
- Modify: `scripts/lib/production-generation-boundary.mjs`
- Modify: `scripts/__tests__/production-generation-boundary.test.mjs`

**Interfaces:**
- Produces configurable checks but does not activate V2-only repository policy in `verify-production-generation-boundary.mjs` yet.
- Runtime generator scan includes `src/generators/**/*.{ts,tsx}` and excludes exact patterns in Global Constraints. Production roots remain `GenerationPanel.tsx` and `generation.worker.ts`.
- The scanner accepts explicit production roots and exact forbidden resolved module paths, returns the shortest reachable import/re-export chain for each violation, and can therefore test the real panel graph in Task 10 without source-text heuristics.

- [ ] **Step 1: Write failing exact mutation fixtures**

Use fixture source patterns:

```ts
// forbidden module
export { convertToMapJSON } from '@/generators/gridGenerator/mapJsonV1CompatibilityWriter'
// forbidden barrel on a transitive panel edge
export { stableId } from '@/domain'
// forbidden symbol
import { migrateMapDocumentV2ToV3 } from '@/domain/mapDocumentMigration'; void migrateMapDocumentV2ToV3
// forbidden literal
postMessage({ type: 'COMPLETE', requestId: 'x', format: 'map-json-v1', map: {} })
// generator persistence edge
export { acceptGeneratedMapV2 } from '@/persistence/generatedMapV2Acceptance'
// valid worker provenance
const dependencies = createWorkerProductionGenerationDependencies(session, clock)
```

Assert direct/transitive/barrel module chains from configurable roots, exact forbidden resolved paths, AST symbol/literal nodes but not comments, runtime generator persistence rejection, excluded generator test/helper allowance, and required named worker/gallery factory imports/calls. Do not infer semantic provenance from raw argument counts.

- [ ] **Step 2: Run RED**

Run: `node --test scripts/__tests__/production-generation-boundary.test.mjs`

Expected: FAIL because scanner lacks AST/runtime-scope/factory capabilities.

- [ ] **Step 3: Implement configurable scanner capabilities**

Add TypeScript AST scanning, exact include/exclude path predicates, configurable production-root and generator-runtime graph traversal, shortest-chain diagnostics, and named-factory provenance checks. Preserve current verifier configuration so current V1 production still passes until Task 10.

- [ ] **Step 4: Run modified test and typecheck**

Run the RED command again. Expected: PASS for all fixture mutations.

Run: `npm run typecheck`

Expected: PASS; only MJS test/library changed.

- [ ] **Step 5: Two-stage review**

Specification reviewer checks exact modules/symbols/literal/runtime scope/factories. Code-quality reviewer checks path normalization, exclusions, shortest chains, false-positive resistance.

- [ ] **Step 6: Commit**

```bash
git add scripts/lib/production-generation-boundary.mjs scripts/__tests__/production-generation-boundary.test.mjs
git commit -m "test: extend production generation boundary scanner"
```

---

### Task 10: Atomic Activation Of V2 Production And Every Safeguard

**Files:**
- Modify: `src/generators/generator.ts`
- Modify: `src/generators/types.ts`
- Modify: `src/generators/index.ts`
- Modify: `src/generators/gridGenerator/index.ts`
- Modify: `src/generators/gridGenerator/occupancyGenerator.ts`
- Modify: `src/generators/gridGenerator/candidateSelector.ts`
- Delete: `src/generators/gridGenerator/convert.ts`
- Modify: `src/workers/generationProtocol.ts`
- Modify: `src/workers/generationRuntime.ts`
- Modify: `src/workers/generation.worker.ts`
- Modify: `src/ui/panels/GenerationPanel.tsx`
- Modify: `src/ui/panels/generationPanelModel.ts`
- Modify: `src/store/EditorContext.tsx`
- Modify: `src/store/editorStore.ts`
- Modify: `src/store/editorDocumentController.ts`
- Modify: `src/ui/canvas/canonicalCanvasProjection.ts`
- Create: `src/type-tests/productionGenerationContracts.ts`
- Create: `src/testing/productionGenerationDependencies.ts`
- Modify: `src/testing/generationCorpus.ts`
- Modify: `src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/candidateSelector.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/gridGenerator.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/roomCirculation.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/facilityValidator.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/doorClassifierIntegration.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/geometry.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/circulation.test.ts`
- Modify: `src/generators/gridGenerator/__tests__/archetypeHull.test.ts`
- Modify: `src/generators/__tests__/productionProfiles.test.ts`
- Modify: `src/generators/__tests__/generationCorpus.test.ts`
- Modify: `src/persistence/__tests__/generatedMapImporter.test.ts`
- Modify: `src/workers/__tests__/generationRuntime.test.ts`
- Modify: `src/ui/panels/__tests__/generationPanelModel.test.ts`
- Modify: `src/store/__tests__/editorDocumentController.test.ts`
- Modify: `src/ui/canvas/__tests__/deckGeometry.test.ts`
- Modify: `package.json`
- Create: `scripts/typecheck-maintained-scripts.mjs`
- Create: `scripts/maintained-script-globals.d.ts`
- Modify: `scripts/__tests__/production-generation-boundary.test.mjs`
- Modify: `scripts/verify-production-generation-boundary.mjs`
- Modify: `scripts/test_skeleton.ts`
- Modify: `scripts/test_grid.ts`
- Modify: `scripts/test_generation_variants.ts`
- Modify: `scripts/test_features.ts`
- Modify: `scripts/reproduce_freeze.ts`
- Modify: `scripts/test_station.ts`
- Delete: `test-generation.ts`
- Modify status docs: `docs/architecture/ACTIVE_GENERATOR_ADR.md`
- Modify status docs: `docs/generator/01_generation_pipeline.md`
- Modify status docs: `docs/generator/11_output_json_contract.md`
- Modify status docs: `docs/TECHNICAL_SPECIFICATION.md`
- Modify status docs: `docs/DEVELOPMENT_PLAN.md`
- Modify status docs: `docs/EXECUTION_ROADMAP.md`

**Interfaces:**
- Activates exact `2/3/3/4` signatures from Global Constraints, V2-only result/candidate/worker/gallery types, dedicated acceptance/projector modules, factories, strict parser, state machine, three corpus invariants, active boundary policy, and V2 Apply.
- `src/type-tests/productionGenerationContracts.ts` imports all four actual functions, asserts exact assignability, contains valid calls, and contains four `@ts-expect-error` omission calls. It is included by existing `tsconfig.json`.

  ```ts
  const dependencies = null as unknown as ProductionGenerationDependencies
  const hooks = {} satisfies CandidateGenerationHooks
  generateMap({}, dependencies)
  void generateMapAsync({}, hooks, dependencies)
  generateBestGridMap({}, 1, dependencies)
  void generateBestGridMapAsync({}, 1, hooks, dependencies)

  // @ts-expect-error production dependencies are required
  generateMap({})
  // @ts-expect-error hooks and production dependencies are required
  void generateMapAsync({})
  // @ts-expect-error candidate count and production dependencies are required
  generateBestGridMap({})
  // @ts-expect-error candidate count, hooks, and production dependencies are required
  void generateBestGridMapAsync({})
  ```

- `scripts/typecheck-maintained-scripts.mjs` uses the installed `typescript` API, reads the existing `tsconfig.json` compiler options, clears build-only `composite`/`incremental`/`tsBuildInfoFile`, sets `noEmit: true`, and has this complete implementation so one program has exactly the declaration plus six maintained script roots:

  ```js
  import path from 'node:path'
  import { fileURLToPath } from 'node:url'
  import ts from 'typescript'

  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  const configPath = path.join(repoRoot, 'tsconfig.json')
  const maintainedScripts = [
    'scripts/test_skeleton.ts',
    'scripts/test_grid.ts',
    'scripts/test_generation_variants.ts',
    'scripts/test_features.ts',
    'scripts/reproduce_freeze.ts',
    'scripts/test_station.ts',
  ]
  const formatHost = {
    getCanonicalFileName: file => file,
    getCurrentDirectory: () => repoRoot,
    getNewLine: () => ts.sys.newLine,
  }
  const fail = diagnostics => {
    console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, formatHost))
    process.exit(1)
  }
  const config = ts.readConfigFile(configPath, ts.sys.readFile)
  if (config.error) fail([config.error])
  const parsedConfig = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    repoRoot,
    undefined,
    configPath,
  )
  if (parsedConfig.errors.length > 0) fail(parsedConfig.errors)
  const rootNames = [
    'scripts/maintained-script-globals.d.ts',
    ...maintainedScripts,
  ].map(file => path.join(repoRoot, file))
  const program = ts.createProgram({
    rootNames,
    options: {
      ...parsedConfig.options,
      noEmit: true,
      composite: false,
      incremental: false,
      tsBuildInfoFile: undefined,
    },
  })
  const diagnostics = ts.getPreEmitDiagnostics(program)
  if (diagnostics.length > 0) fail(diagnostics)
  ```

  `scripts/maintained-script-globals.d.ts` contains only `declare const process: { exit(code?: number): never }`. Add `"typecheck:scripts": "node scripts/typecheck-maintained-scripts.mjs"`; `check` becomes `npm run test && npm run lint && npm run typecheck && npm run typecheck:scripts && npm run check:generator-boundary && npm run build`.

- [ ] **Step 1: Write atomic RED across contracts and behavior**

Create the type fixture and maintained-script compiler/declaration/package entry. Add candidate tests for acceptance order, invalid-earlier/valid-later, accepted-payload mutation immunity, final fresh immutable summary/acceptance rejection, cancellation windows, advisory playability, retained hard gates. Add worker/gallery factories/session/strict response/trust tests. Add state-machine-to-panel wiring tests through injected effects (no DOM test). Add Apply/failure matrix, projection/canvas parity, three corpus hashes/parity, and active boundary expected behavior.

Extend the boundary test to traverse the actual repository import graph rooted at `src/ui/panels/GenerationPanel.tsx`, not a synthetic fixture, and assert no reachable `src/domain/index.ts`, `src/persistence/index.ts`, `src/domain/mapDocumentMigration.ts`, `src/persistence/generatedMapImporter.ts`, or `src/persistence/mapDocumentParser.ts`. Keep all existing forbidden production edges; this adds restrictions and must not weaken the boundary.

- [ ] **Step 2: Run atomic RED**

Run: `npm run test`

Expected: FAIL in new V2 production assertions while existing suites still identify old V1 shapes.

Run: `npm run typecheck`

Expected: FAIL specifically because the four omission calls have unused/mismatched `@ts-expect-error` directives and the valid calls/signature assignability still mismatch the old public generator APIs. Do not accept an unrelated compiler failure as this RED evidence.

Run: `npm run typecheck:scripts`

Expected: FAIL because all six maintained scripts still call old generator signatures and consume V1 connector/grid/editor-adapter fields.

Run: `node --test scripts/__tests__/production-generation-boundary.test.mjs`

Expected: FAIL because the actual panel graph still reaches forbidden barrels/generic parser/importer/migration and the active V2 boundary policy is not configured.

- [ ] **Step 3: Switch generator/selector/facade atomically**

Occupancy passes explicit `authoredFreeTerminals: []`, generatedAt from dependencies, and writes V2. Selector accepts every attempt, checks cancellation around acceptance, ranks accepted payload identities, finalizes fresh metadata, accepts final payload, removes aggregate playability hard issue, retains explicit gates/diagnostics. Remove production result intermediates; compatibility keeps `LegacyGenerationResult`. Delete convert shim and production editor-adapter exports.

- [ ] **Step 4: Wire worker/panel/gallery/Apply to all foundations**

Worker imports `generatedMapV2Acceptance` and `createWorkerProductionGenerationDependencies` directly, resolves session final payload, posts V2 COMPLETE. Panel imports dedicated acceptance/projector and gallery factory directly, parses unknown responses, dispatches state-machine events/effects, correlates before acceptance and commit, and builds one frozen triple. Gallery uses one session per variant. Controller accepts only retained V2 `applyDocument` and submits one transaction.

Narrow the panel-reachable editor graph exactly: `EditorContext.tsx` imports `serializeMapDocumentV2` from `mapDocumentV2Persistence` and `stableId` from `mapDocumentV2`; `editorStore.ts` imports directly from `mapDependencyIndex`, `documentFingerprint`, `editorCommands`, and `mapDocumentV2`; `editorDocumentController.ts` imports directly from `mapDocumentV2` and `mapDocumentV2Persistence` and removes `generatedMapImporter`; `canonicalCanvasProjection.ts` imports canonical types directly from `mapDocumentV2`. No listed file may use the domain or persistence barrel.

- [ ] **Step 5: Migrate every repository call site and test**

Use `createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z')` in tests and the six maintained scripts. Scan all repository `*.ts`/`*.tsx`, excluding `node_modules`, `dist`, `.git`, and `docs`, for four function names and old map fields. Migrate exactly `test_skeleton.ts`, `test_grid.ts`, `test_generation_variants.ts`, `test_features.ts`, `reproduce_freeze.ts`, and `test_station.ts` to strict dependencies and V2 routes/envelope/accepted projection fields. Delete obsolete root `test-generation.ts`; it is unmaintained and reaches the forbidden quality pipeline. Leave `scripts/test_skeleton_v2.ts` unchanged and explicitly classify it as historical/non-production and outside the maintained compile set; do not report it as maintained evidence. Update all modified grid tests from V1 connectors/geometry/editor adapter to V2 routes/envelope or accepted/projected canvas data.

- [ ] **Step 6: Activate corpus pins, boundaries, and production status docs before commit**

Run corpus, inspect `formatCorpusApprovalEvidence` and normalized diffs, classify selected-index changes, then enter reviewed exact hash literals. Configure verifier with exact forbidden modules/symbols/literal, runtime generator exclusions, and named factory provenance. Update all six status docs now: V2 production, strict acceptance, worker/gallery/preview, projected Apply, shared epoch, corpus/boundaries; editor runtime remains V2 and 1C gate remains exact.

- [ ] **Step 7: Run complete GREEN gates for every modified test/source**

Run: `npm run test`

Expected: PASS for all Vitest files, including every modified suite, with max two workers.

Run: `npm run typecheck`

Expected: PASS, including valid and `@ts-expect-error` contract fixture cases.

Run: `npm run typecheck:scripts`

Expected: PASS for exactly the six maintained script roots and their imported source graph, using the existing project options and minimal `process` declaration.

Run: `node --test scripts/__tests__/production-generation-boundary.test.mjs`

Expected: PASS for scanner mutations.

Run: `npm run check:generator-boundary`

Expected: PASS for active panel/worker roots, dedicated modules/factories, no generator runtime persistence edge, exact panel-reachable barrel/parser/importer/migration exclusions, and test/helper exclusions.

Run: `npm run check`

Expected: PASS for the complete repository gate, including all Vitest files, zero ESLint errors, application and maintained-script typechecks, active production boundary checks, and the Vite production build. Do not commit the atomic activation if lint or build fails.

- [ ] **Step 8: Verify targeted source/status searches**

Search only `src/ui/panels/GenerationPanel.tsx`, `src/workers/generation.worker.ts`, their reachable production graphs, the six maintained scripts, and the six active status docs. Exclude `src/generators/compatibility/**`, `src/testing/**`, test files/fixtures, `scripts/test_skeleton_v2.ts`, historical plans/specs, and evidence sections. Expect no production V1 COMPLETE/import/editor adapter/old signatures, no panel-reachable forbidden barrel/parser/importer/migration, and no active-status statement that 1B is pending.

- [ ] **Step 9: Two-stage review**

Specification reviewer checks named requirements: immutable-snapshot, canonical-identity, exact-field-policy, endpoint-classification, route-reciprocity, pressure-v2, total-layer, candidate-acceptance, advisory-playability, accepted-pair-session, worker-trust, preview-triple, reversible-projection, v2-editor-persistence-isolation, retained-v2-apply, shared-run-epoch, three-corpus-invariants, production-boundary, panel-import-graph, maintained-script-compile, v1-compatibility-isolation, one-deck-scope, and slice-1c-removal-gate.

Code-quality reviewer checks atomic type consistency, all call sites, dedicated module ownership, exact panel-reachable direct imports, factory provenance, state-machine wiring, mutation/identity/stale windows, maintained-script root exactness, pin review evidence, and modified-test coverage.

- [ ] **Step 10: Commit atomic activation**

Stage exactly the Task 10 files, including reviewed corpus literals and six status docs, but no unrelated files.

```bash
git add src/generators/generator.ts src/generators/types.ts src/generators/index.ts src/generators/gridGenerator/index.ts src/generators/gridGenerator/occupancyGenerator.ts src/generators/gridGenerator/candidateSelector.ts src/generators/gridGenerator/convert.ts src/workers/generationProtocol.ts src/workers/generationRuntime.ts src/workers/generation.worker.ts src/ui/panels/GenerationPanel.tsx src/ui/panels/generationPanelModel.ts src/store/EditorContext.tsx src/store/editorStore.ts src/store/editorDocumentController.ts src/ui/canvas/canonicalCanvasProjection.ts src/type-tests/productionGenerationContracts.ts src/testing/productionGenerationDependencies.ts src/testing/generationCorpus.ts src/generators/gridGenerator/__tests__/mapJsonV2Writer.test.ts src/generators/gridGenerator/__tests__/candidateSelector.test.ts src/generators/gridGenerator/__tests__/gridGenerator.test.ts src/generators/gridGenerator/__tests__/roomCirculation.test.ts src/generators/gridGenerator/__tests__/facilityValidator.test.ts src/generators/gridGenerator/__tests__/doorClassifierIntegration.test.ts src/generators/gridGenerator/__tests__/geometry.test.ts src/generators/gridGenerator/__tests__/circulation.test.ts src/generators/gridGenerator/__tests__/archetypeHull.test.ts src/generators/__tests__/productionProfiles.test.ts src/generators/__tests__/generationCorpus.test.ts src/persistence/__tests__/generatedMapImporter.test.ts src/workers/__tests__/generationRuntime.test.ts src/ui/panels/__tests__/generationPanelModel.test.ts src/store/__tests__/editorDocumentController.test.ts src/ui/canvas/__tests__/deckGeometry.test.ts package.json scripts/typecheck-maintained-scripts.mjs scripts/maintained-script-globals.d.ts scripts/__tests__/production-generation-boundary.test.mjs scripts/verify-production-generation-boundary.mjs scripts/test_skeleton.ts scripts/test_grid.ts scripts/test_generation_variants.ts scripts/test_features.ts scripts/reproduce_freeze.ts scripts/test_station.ts test-generation.ts docs/architecture/ACTIVE_GENERATOR_ADR.md docs/generator/01_generation_pipeline.md docs/generator/11_output_json_contract.md docs/TECHNICAL_SPECIFICATION.md docs/DEVELOPMENT_PLAN.md docs/EXECUTION_ROADMAP.md
git commit -m "feat: cut production generation over to map json v2"
```

---

### Task 11: Final Whole-Range Review, Full Gate, And Evidence-Only Documentation

**Files:**
- Modify evidence sections only: `docs/TECHNICAL_SPECIFICATION.md`
- Modify evidence sections only: `docs/DEVELOPMENT_PLAN.md`
- Modify evidence sections only: `docs/EXECUTION_ROADMAP.md`
- Modify evidence sections only: `docs/architecture/ACTIVE_GENERATOR_ADR.md`
- Modify evidence sections only: `docs/generator/01_generation_pipeline.md`
- Modify evidence sections only: `docs/generator/11_output_json_contract.md`

**Interfaces:**
- Consumes final implementation and the already-committed user-approved plan/design clarification; produces no new runtime behavior and never modifies or stages the plan/design.

- [ ] **Step 1: Verify committed plan/design approval precondition**

Run `git status --short -- docs/superpowers/specs/2026-08-03-map-json-v2-production-cutover-design.md docs/superpowers/plans/2026-08-03-map-json-v2-production-cutover.md` and require no output. Compare `git log -1 --format=%H -- <path>` for both paths and require the same approval commit. Read the committed documents and assert the design signature block exactly matches the repository `2/3/3/4` block in Global Constraints and records the approved 2026-08-04 continuation clarification. If any check fails, stop; Task 11 must not repair, introduce, or stage the approval documents.

- [ ] **Step 2: Run final named-requirement review**

Dispatch specification reviewer with the named requirement list from Task 10, exact design, and complete diff. Resolve every Critical/Important finding with focused RED/GREEN and a separate fix commit. Dispatch independent code-quality reviewer over module ownership, compilability, state/trust boundaries, corpus evidence, and architecture exclusions; resolve findings likewise.

- [ ] **Step 3: Run final full repository gate**

Run: `git diff --check`

Expected: no whitespace errors.

Run: `npm run check`

Expected: all tests pass with two workers; ESLint zero errors; normal typecheck and the exact six-script `typecheck:scripts` gate pass; active boundary passes; Vite build succeeds.

- [ ] **Step 4: Add evidence only**

Record exact file/test counts, typecheck/boundary/build outputs, corpus hashes/selected-index classifications, review findings/fixes, and one-deck production scope. Do not alter status claims or policies established atomically in Task 10.

- [ ] **Step 5: Commit evidence documentation only**

Stage only the six evidence documents. Confirm `git diff --cached --name-only` contains neither the plan nor the design.

```bash
git add docs/TECHNICAL_SPECIFICATION.md docs/DEVELOPMENT_PLAN.md docs/EXECUTION_ROADMAP.md docs/architecture/ACTIVE_GENERATOR_ADR.md docs/generator/01_generation_pipeline.md docs/generator/11_output_json_contract.md
git commit -m "docs: record map json v2 production evidence"
```

- [ ] **Step 6: Verify final state**

Run: `git status --short --branch`

Expected: no uncommitted implementation-owned source/test/script/evidence files; the already-approved plan/design remain unchanged and unrelated pre-existing changes remain untouched.
