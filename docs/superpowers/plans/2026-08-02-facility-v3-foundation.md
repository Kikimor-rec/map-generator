# Facility V3 Canonical Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a strict, deterministic MapDocumentV3 domain and exact lattice-based facility-envelope compiler, including pure V2 migration, without changing production generation or editor behavior yet.

**Architecture:** V2 remains frozen. New focused modules define V3 types/normalization, compile section-graph envelopes from a bounded 256-unit occupancy lattice, and migrate normalized V2 documents to envelope-authored V3. Persistence gains strict version-specific parsers plus a detached version-dispatch API; current editor/store cutover is intentionally deferred to the next plan.

**Tech Stack:** TypeScript 5.6, Zod 4, Vitest 4 with at most two workers, dependency-free integer geometry, Podman Node 22.

## Global Constraints

- Read `AGENTS.md`, `docs/TECHNICAL_SPECIFICATION.md`, `docs/DEVELOPMENT_PLAN.md`, `docs/EXECUTION_ROADMAP.md`, and `docs/superpowers/specs/2026-08-02-facility-composition-v3-design.md` before editing.
- Use TDD: add one focused failing test, run it red, implement the smallest behavior, run it green.
- V2 normalization and serialized fixtures must remain byte-identical.
- Compiler v1 uses an origin-relative 256-unit lattice, orthogonal lattice-aligned geometry, 4,096-cell axis caps, 4,194,304-cell area cap, and 32 MiB aggregate live-storage cap.
- Tactical `Route` remains the only route geometry truth.
- Do not add polygon-clipping, GIS, or other runtime dependencies.
- Do not touch production generation, worker transport, editor commands, store state, or canvas behavior in this plan.
- Vitest must use at most two workers.
- Commit steps are checkpoints only; run them only if the user explicitly authorizes commits.

## File Structure

- Create `src/domain/facilityEnvelopeCompiler.ts`: compiler constants, input validation, bounded mask union, contour tracing, and canonical geometry ordering.
- Create `src/domain/mapDocumentV3.ts`: V3 types, content types, normalization, stable-ID enumeration, and semantic validation.
- Create `src/domain/mapDocumentMigration.ts`: pure V2-to-V3 envelope-authored migration.
- Modify `src/domain/index.ts`: export V3, compiler, and migration APIs.
- Modify `src/domain/documentFingerprint.ts`: accept V2 or V3 without changing canonical JSON rules.
- Modify `src/domain/mapDependencyIndex.ts`: add a V3-specific facility dependency index while retaining V2 query behavior.
- Modify `src/persistence/mapDocumentParser.ts`: retain strict V2 parsing and add strict V3 parsing/version dispatch/serialization.
- Add focused tests beside existing domain and persistence tests.

---

### Task 1: Bounded Facility Compiler Input

**Files:**
- Create: `src/domain/facilityEnvelopeCompiler.ts`
- Create: `src/domain/__tests__/facilityEnvelopeCompiler.test.ts`

**Interfaces:**
- Consumes: `IntPoint`, `MultiPolygon`, `Polygon`, and `Ring` from `src/geometry/types.ts`.
- Produces: `FACILITY_COMPILER_V1`, `FacilityCompilerInput`, `FacilityCompilerError`, and `validateFacilityCompilerInputV1(input): FacilityCompilerBounds`.

- [ ] **Step 1: Write failing compiler-boundary tests**

Add tests that assert a single aligned rectangle compiles, and off-lattice,
diagonal, self-intersecting, axis-over-budget, area-over-budget, and corner-only
connected source geometry throw stable error codes.

```ts
import { describe, expect, it } from 'vitest'
import {
  FACILITY_COMPILER_V1,
  validateFacilityCompilerInputV1,
} from '../facilityEnvelopeCompiler'

const rectangle = (x: number, y: number, width: number, height: number) => ({
  polygons: [{
    outer: [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ],
    holes: [],
  }],
})

describe('facility compiler v1 input contract', () => {
  it('accepts one aligned orthogonal section', () => {
    expect(validateFacilityCompilerInputV1({
      sections: [{ id: 'section-a', geometry: rectangle(0, 0, 1024, 512) }],
      connections: [],
    })).toEqual({ origin: { x: 0, y: 0 }, width: 4, height: 2 })
  })

  it('rejects off-lattice geometry before allocation', () => {
    expect(() => validateFacilityCompilerInputV1({
      sections: [{ id: 'section-a', geometry: rectangle(1, 0, 1024, 512) }],
      connections: [],
    })).toThrow('facility-compiler-off-lattice')
  })

  it('publishes the versioned allocation contract', () => {
    expect(FACILITY_COMPILER_V1).toEqual({
      version: 1,
      latticeUnits: 256,
      maxAxisCells: 4096,
      maxAreaCells: 4_194_304,
      maxLiveBytes: 32 * 1024 * 1024,
    })
  })
})
```

- [ ] **Step 2: Run the focused test and confirm RED**

Run:

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm exec vitest run -- --maxWorkers=2 src/domain/__tests__/facilityEnvelopeCompiler.test.ts
```

Expected: FAIL because `facilityEnvelopeCompiler.ts` does not exist.

- [ ] **Step 3: Implement bounded validation and mask union**

Define the public contract exactly:

```ts
export const FACILITY_COMPILER_V1 = Object.freeze({
  version: 1 as const,
  latticeUnits: 256,
  maxAxisCells: 4096,
  maxAreaCells: 4_194_304,
  maxLiveBytes: 32 * 1024 * 1024,
})

export interface FacilityCompilerGeometrySource {
  readonly id: string
  readonly geometry: MultiPolygon
}

export interface FacilityCompilerInput {
  readonly sections: readonly FacilityCompilerGeometrySource[]
  readonly connections: readonly FacilityCompilerGeometrySource[]
}

export interface FacilityCompilerBounds {
  readonly origin: IntPoint
  readonly width: number
  readonly height: number
}

export class FacilityCompilerError extends TypeError {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`)
    this.name = 'FacilityCompilerError'
  }
}

export function validateFacilityCompilerInputV1(
  input: FacilityCompilerInput,
): FacilityCompilerBounds
```

Validate safe integers, lattice alignment, orthogonal non-zero edges, ring
self-intersection, non-zero area, per-source edge connectivity, and checked mask
bounds before allocation. Add an unexported `buildFacilityUnionMaskV1(input,
bounds)` that sorts sources by `id`, rasterizes each geometry with the existing
`rasterizePolygonGeometry`, and ORs into one row-major mask. Reject empty input
and corner-only source connectivity with specific `facility-compiler-*` codes.

- [ ] **Step 4: Run focused tests and confirm GREEN**

Run the command from Step 2. Expected: all compiler-boundary tests PASS.

- [ ] **Step 5: Checkpoint commit if explicitly authorized**

```bash
git add src/domain/facilityEnvelopeCompiler.ts src/domain/__tests__/facilityEnvelopeCompiler.test.ts
```

### Task 2: Deterministic Mask-To-Vector Compilation

**Files:**
- Modify: `src/domain/facilityEnvelopeCompiler.ts`
- Modify: `src/domain/__tests__/facilityEnvelopeCompiler.test.ts`

**Interfaces:**
- Consumes: the bounded row-major union mask and bounds from Task 1.
- Produces: `compileFacilityEnvelopeV1(input): MultiPolygon` with deterministic rings, holes, and polygon order.

- [ ] **Step 1: Add failing exact-output tests**

Cover edge-touching union, negative origins, a ring with one hole, source-array
permutations, repeated runs, and a coincident shared-boundary connection.

```ts
it('is byte-identical under source permutation', () => {
  const left = { id: 'left', geometry: rectangle(-512, 0, 512, 512) }
  const right = { id: 'right', geometry: rectangle(0, 0, 512, 512) }
  const first = compileFacilityEnvelopeV1({ sections: [left, right], connections: [] })
  const second = compileFacilityEnvelopeV1({ sections: [right, left], connections: [] })
  expect(JSON.stringify(first)).toBe(JSON.stringify(second))
})

it('preserves a lattice-aligned hole', () => {
  const ring = {
    polygons: [{
      outer: [
        { x: 0, y: 0 }, { x: 1024, y: 0 },
        { x: 1024, y: 1024 }, { x: 0, y: 1024 },
      ],
      holes: [[
        { x: 256, y: 256 }, { x: 256, y: 768 },
        { x: 768, y: 768 }, { x: 768, y: 256 },
      ]],
    }],
  }
  expect(compileFacilityEnvelopeV1({
    sections: [{ id: 'ring', geometry: ring }],
    connections: [],
  }).polygons[0].holes).toHaveLength(1)
})
```

- [ ] **Step 2: Run the focused test and confirm RED**

Run the Task 1 test command. Expected: exact contour/hole tests FAIL.

- [ ] **Step 3: Implement deterministic contour tracing**

For each occupied cell, emit only sides adjacent to an empty/out-of-bounds cell.
Represent each boundary vertex in integer lattice coordinates. Stitch directed
edges by exact endpoint keys; reject branches rather than choosing by floating
point angle. Convert lattice coordinates back to canonical units, remove
collinear vertices, classify rings by signed area and containment, then enforce:

```ts
function canonicalizeRing(ring: Ring, clockwise: boolean): Ring
function compareRings(left: Ring, right: Ring): number
function traceMask(mask: Uint8Array, bounds: CompilerBounds): MultiPolygon
```

Use clockwise outer rings, counter-clockwise holes, lexicographically smallest
start vertex, and polygon ordering by minimum outer point then absolute area.
Do not simplify beyond collinear lattice points.

- [ ] **Step 4: Run compiler tests and confirm GREEN**

Run the Task 1 test command. Expected: all tests PASS with byte-identical output.

- [ ] **Step 5: Checkpoint commit if explicitly authorized**

```bash
git add src/domain/facilityEnvelopeCompiler.ts src/domain/__tests__/facilityEnvelopeCompiler.test.ts
```

### Task 3: MapDocumentV3 Domain Contract

**Files:**
- Create: `src/domain/mapDocumentV3.ts`
- Create: `src/domain/__tests__/mapDocumentV3.test.ts`
- Modify: `src/domain/index.ts`

**Interfaces:**
- Consumes: V2 shared semantic types and `compileFacilityEnvelopeV1`.
- Produces: all V3 interfaces, `createMapDocumentV3`, `normalizeMapDocumentV3`, `mapDeckV3StableIds`, `validateMapDocumentV3`, and `compileFacilityPressureSkinV1`.

- [ ] **Step 1: Add a minimal failing section-graph fixture**

Build a two-section ship with one coincident shared-boundary connection, two
pressure compartments, exact layers, route profile, and materialized compiled
envelope. Assert normalization, stable IDs, pressure reciprocity, layer
membership, route-profile semantics, and pressure-skin exclusion of geometry
owned by the exterior compartment.

```ts
const normalized = createMapDocumentV3(sectionGraphContent())
expect(normalized.schemaVersion).toBe(3)
expect(normalized.decks[0].facilityAuthorship.kind).toBe('section-graph')
expect(mapDeckV3StableIds(normalized.decks[0])).toContain('section-command')
expect(normalized.decks[0].routes[0].profile).toEqual({
  version: 1,
  purpose: 'crew-primary',
  traversalMode: 'walk',
  exposure: 'interior',
  hazardRoles: [],
  scenarioRoles: [],
})
expect(compileFacilityPressureSkinV1(normalized.decks[0]).polygons).toHaveLength(1)
```

Add table tests for dangling section membership, non-empty zones in
section-graph mode, stale envelope, duplicate IDs, missing layer references,
portal pressure mismatch, forbidden portal hatch role, ambiguous portal overlap,
off-lattice geometry, and route capsule failure.

- [ ] **Step 2: Run the V3 domain test and confirm RED**

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm exec vitest run -- --maxWorkers=2 src/domain/__tests__/mapDocumentV3.test.ts
```

Expected: FAIL because V3 exports do not exist.

- [ ] **Step 3: Define exact V3 types and normalization**

Implement the interfaces from the approved design, using current V2 names as
bases: `MapDeck`, `MapLayer`, `MapLock`, `Room`, `Route`, and
`DeckPressureTopology`. Export:

```ts
export const MAP_DOCUMENT_V3_SCHEMA_VERSION = 3 as const
export type MapDocument = MapDocumentV3
export function createMapDocumentV3(content: MapDocumentV3Content): MapDocumentV3
export function normalizeMapDocumentV3(document: MapDocumentV3): MapDocumentV3
export function mapDeckV3StableIds(deck: MapDeckV3): readonly StableId[]
export function compileFacilityPressureSkinV1(deck: MapDeckV3): MultiPolygon
```

Keep V3 normalization in the new file rather than adding conditionals to
`mapDocumentV2.ts`. Normalize semantic strings, IDs, fixed-point geometry,
profiles, sections, connections, portals, pressure v2, layers, and locks.
Pressure-skin compilation selects only sections/connections whose reciprocal
compartment kind is `pressurized` or `airlock`, then calls the same exact
facility compiler. An empty pressure selection returns `{ polygons: [] }` only
from the presentation helper; empty canonical `MultiPolygon` remains invalid.

- [ ] **Step 4: Implement V3 semantic validation**

Validate the approved parse-time invariants in deterministic order. For
section-graph decks, call `compileFacilityEnvelopeV1` and compare normalized JSON
for exact envelope equality. Validate portal geometry/pressure ownership,
room-section containment, route capsules across unique ordered portal events,
pressure reciprocity, exact layer membership, and lock targets. Keep command
postconditions and gameplay diagnostics out of this function.

- [ ] **Step 5: Run V3 and unchanged V2 domain tests**

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm exec vitest run -- --maxWorkers=2 src/domain/__tests__/mapDocumentV3.test.ts src/domain/__tests__/mapDocumentV2.test.ts
```

Expected: both files PASS; V2 fixture JSON remains unchanged.

- [ ] **Step 6: Checkpoint commit if explicitly authorized**

```bash
git add src/domain/mapDocumentV3.ts src/domain/index.ts src/domain/__tests__/mapDocumentV3.test.ts
```

### Task 4: Pure V2-To-V3 Migration

**Files:**
- Create: `src/domain/mapDocumentMigration.ts`
- Create: `src/domain/__tests__/mapDocumentMigration.test.ts`
- Modify: `src/domain/index.ts`

**Interfaces:**
- Consumes: normalized `MapDocumentV2`.
- Produces: `migrateMapDocumentV2ToV3(document): MapDocumentV3`.

- [ ] **Step 1: Add failing preservation tests**

Use the full pressure/route fixture from `mapDocumentV2.test.ts`. Assert V2 input
is not mutated, each deck becomes envelope-authored, zones remain, room/route
geometry and IDs remain equal, route profiles use deterministic defaults,
pressure becomes v2 with empty section/connection arrays, and repeated migration
is byte-identical.

```ts
const before = normalizedDocumentJson(v2)
const migrated = migrateMapDocumentV2ToV3(v2)
expect(normalizedDocumentJson(v2)).toBe(before)
expect(migrated.decks[0].facilityAuthorship).toEqual({ kind: 'envelope-authored' })
expect(migrated.decks[0].pressure?.version).toBe(2)
expect(migrated.decks[0].pressure?.compartments[0].facilitySectionIds).toEqual([])
expect(migrated.decks[0].routes[0].profile.purpose).toBe(v2.decks[0].routes[0].kind)
```

- [ ] **Step 2: Run migration tests and confirm RED**

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm exec vitest run -- --maxWorkers=2 src/domain/__tests__/mapDocumentMigration.test.ts
```

Expected: FAIL because the migration function does not exist.

- [ ] **Step 3: Implement detached migration**

Construct new arrays/objects only; never cast or mutate V2. Preserve V2 array
order and values. Add empty V3 composition memberships, deterministic route
profiles, V3 layer shapes with unchanged V2 element refs, and V3 lock shapes.
Finish by calling `createMapDocumentV3` so migration cannot bypass V3 validation.

- [ ] **Step 4: Run migration, V2, and V3 tests**

Run all three focused domain files. Expected: PASS.

- [ ] **Step 5: Checkpoint commit if explicitly authorized**

```bash
git add src/domain/mapDocumentMigration.ts src/domain/index.ts src/domain/__tests__/mapDocumentMigration.test.ts
```

### Task 5: Strict V3 Persistence And Version Dispatch

**Files:**
- Modify: `src/persistence/mapDocumentParser.ts`
- Modify: `src/persistence/__tests__/mapDocumentParser.test.ts`

**Interfaces:**
- Consumes: `createMapDocumentV3` and `migrateMapDocumentV2ToV3`.
- Produces: `parseMapDocumentV3`, `parseMapDocument`, `parseMapDocumentJson`, and `serializeMapDocumentV3` while retaining existing V2 exports.

- [ ] **Step 1: Add failing parser-dispatch tests**

Assert strict V3 success, unknown-field rejection, V2 dispatch-and-migrate,
unsupported version diagnostics, malformed JSON diagnostics, stale compiled
envelope diagnostics, and V3 serialization round-trip.

```ts
expect(parseMapDocument(v2Fixture)).toMatchObject({
  ok: true,
  document: { schemaVersion: 3 },
})
expect(parseMapDocument({ ...v3Fixture, schemaVersion: 99 })).toEqual({
  ok: false,
  diagnostics: [{
    code: 'unsupported_version',
    path: ['schemaVersion'],
    message: 'Unsupported map document schema version: 99',
  }],
})
```

- [ ] **Step 2: Run parser tests and confirm RED**

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm exec vitest run -- --maxWorkers=2 src/persistence/__tests__/mapDocumentParser.test.ts
```

Expected: new dispatch tests FAIL while existing V2 tests remain green.

- [ ] **Step 3: Add strict V3 Zod schemas**

Keep V2 schemas unchanged. Add strict schemas for V3 authorship, sections,
connections, portals, route profiles, pressure v2, V3 layers, and V3 locks.
Convert successful Zod data through `createMapDocumentV3`; convert compiler and
semantic failures to existing structured diagnostics.

- [ ] **Step 4: Add version dispatch and serialization**

Inspect only `format` and `schemaVersion` to choose the strict parser. V2 success
must pass through pure migration. Preserve `parseMapDocumentV2` and
`serializeMapDocumentV2` behavior exactly. `serializeMapDocumentV3` validates via
the V3 parser and emits one trailing newline.

- [ ] **Step 5: Run persistence and domain tests**

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm exec vitest run -- --maxWorkers=2 src/persistence/__tests__/mapDocumentParser.test.ts src/domain/__tests__/mapDocumentMigration.test.ts src/domain/__tests__/mapDocumentV3.test.ts
```

Expected: PASS.

- [ ] **Step 6: Checkpoint commit if explicitly authorized**

```bash
git add src/persistence/mapDocumentParser.ts src/persistence/__tests__/mapDocumentParser.test.ts
```

### Task 6: Fingerprint And Facility Dependency Queries

**Files:**
- Modify: `src/domain/documentFingerprint.ts`
- Modify: `src/domain/mapDependencyIndex.ts`
- Modify: `src/domain/__tests__/documentFingerprint.test.ts`
- Modify: `src/domain/__tests__/mapDependencyIndex.test.ts`

**Interfaces:**
- Consumes: `MapDocumentV2 | MapDocumentV3` for fingerprints and validated `MapDocumentV3` for facility dependency queries.
- Produces: unchanged fingerprint output plus `createFacilityDependencyIndex(document)`.

- [ ] **Step 1: Add failing V3 fingerprint and dependency tests**

Assert V3 section/connection/profile changes alter normalized JSON/hash, key
order does not, and facility queries return sorted room, connection, route, and
pressure dependencies.

```ts
const index = createFacilityDependencyIndex(v3)
expect(index.contentsOfSection(deckId, sectionId)).toEqual({
  roomIds: ['room-a'],
  connectionIds: ['connection-a'],
  whollyInternalRouteIds: ['route-internal'],
  crossingRouteIds: ['route-crossing'],
  pressureCompartmentIds: ['pressure-a'],
})
```

- [ ] **Step 2: Run focused tests and confirm RED**

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm exec vitest run -- --maxWorkers=2 src/domain/__tests__/documentFingerprint.test.ts src/domain/__tests__/mapDependencyIndex.test.ts
```

Expected: V3 type/query tests FAIL.

- [ ] **Step 3: Generalize fingerprints without changing ordering**

Change only the accepted type:

```ts
type FingerprintDocument = MapDocumentV2 | MapDocumentV3
export function normalizedDocumentJson(document: FingerprintDocument): string
export function normalizedDocumentHash(document: FingerprintDocument): string
```

Do not alter `recursivelyOrderKeys` or FNV-1a behavior.

- [ ] **Step 4: Add a separate V3 facility dependency index**

Do not destabilize existing V2 route queries. Export:

```ts
export interface FacilitySectionContents {
  readonly roomIds: readonly StableId[]
  readonly connectionIds: readonly StableId[]
  readonly whollyInternalRouteIds: readonly StableId[]
  readonly crossingRouteIds: readonly StableId[]
  readonly pressureCompartmentIds: readonly StableId[]
}

export interface FacilityDependencyIndex {
  contentsOfSection(deckId: StableId, sectionId: StableId): FacilitySectionContents
  routesAffectedByConnection(deckId: StableId, connectionId: StableId): readonly StableId[]
}

export function createFacilityDependencyIndex(document: MapDocumentV3): FacilityDependencyIndex
```

Derive route ownership with the same exact portal/capsule classifier used by V3
validation; export that classifier from `mapDocumentV3.ts` rather than duplicate
geometry rules. Freeze returned values and sort all IDs.

- [ ] **Step 5: Run dependency and fingerprint tests**

Run the Step 2 command. Expected: existing V2 and new V3 tests PASS.

- [ ] **Step 6: Checkpoint commit if explicitly authorized**

```bash
git add src/domain/documentFingerprint.ts src/domain/mapDependencyIndex.ts src/domain/__tests__/documentFingerprint.test.ts src/domain/__tests__/mapDependencyIndex.test.ts
```

### Task 7: Documentation Sync And Foundation Gate

**Files:**
- Modify: `docs/TECHNICAL_SPECIFICATION.md`
- Modify: `docs/DEVELOPMENT_PLAN.md`
- Modify: `docs/architecture/MAP_EDITOR_TECHNOLOGY_ADR.md`
- Modify: `docs/generator/11_output_json_contract.md`

**Interfaces:**
- Consumes: the implemented V3/parser/compiler behavior from Tasks 1–6.
- Produces: accurate current-state docs and an explicit statement that production transport/editor runtime remain V2 until follow-on plans.

- [ ] **Step 1: Update current-state documentation**

Document exact V3 constants, authorship modes, compiler limits, migration API,
parser dispatch, pressure v2 membership, route profiles, and facility dependency
queries. Mark `MapJSON v2`, production generation, editor runtime cutover,
commands, and canvas interaction as designed but not implemented.

- [ ] **Step 2: Run focused tests**

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm exec vitest run -- --maxWorkers=2 src/domain/__tests__/facilityEnvelopeCompiler.test.ts src/domain/__tests__/mapDocumentV3.test.ts src/domain/__tests__/mapDocumentMigration.test.ts src/domain/__tests__/documentFingerprint.test.ts src/domain/__tests__/mapDependencyIndex.test.ts src/persistence/__tests__/mapDocumentParser.test.ts
```

Expected: PASS.

- [ ] **Step 3: Run the full repository gate**

```bash
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm run test
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm run lint
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm run typecheck
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm run check:generator-boundary
podman run --rm --userns=keep-id -v "$PWD:/workspace:Z" -w /workspace docker.io/library/node:22 npm run build
```

Expected: all commands exit 0. Existing lint warnings may remain, but no new
errors or warnings should be introduced.

- [ ] **Step 4: Inspect the final diff**

```bash
git status --short
```

Expected: only intended V3 foundation, compiler, tests, and synchronized docs;
no generated artifacts or unrelated changes.

- [ ] **Step 5: Checkpoint commit if explicitly authorized**

```bash
git add src/domain src/persistence/mapDocumentParser.ts src/persistence/__tests__/mapDocumentParser.test.ts docs/TECHNICAL_SPECIFICATION.md docs/DEVELOPMENT_PLAN.md docs/architecture/MAP_EDITOR_TECHNOLOGY_ADR.md docs/generator/11_output_json_contract.md
```

## Follow-On Plans

After this foundation passes review and the full gate, write and approve separate
plans in this order:

1. `MapJSON v2` worker/import transport and V3 editor-runtime cutover.
2. Freighter facility-plan generation, route profiles, operational gates, and
   candidate-classification correction.
3. Canonical facility section/connection commands and body-drag dependency
   reconciliation.
4. Projection, rendering, desktop/mobile interactions, and browser evidence.
5. Station and outpost production adapters after the freighter proof meets its
   measurement and deletion-condition review.
