# MapJSON v2 Production Cutover Design

**Status:** Approved design for Facility Composition slice 1B
**Date:** 2026-08-03
**Scope:** Production producer, candidate selector, worker, preview, gallery, and temporary Apply cutover
**Depends on:** Strict `MapJSONV2` and `importGeneratedMapToV3` slice 1A

## Purpose

Slice 1B makes `map-json-v2` the only newly generated production transport.
The occupancy generator authors complete envelope-authored V2 payloads directly;
candidate selection, facade, worker, preview, gallery, and Apply all cross the
same strict V2 acceptance boundary.

The editor/store runtime remains `MapDocumentV2` until slice 1C. A temporary,
fail-closed projection therefore permits only the subset of envelope-authored V3
whose semantics can be represented reversibly in the current V2 editor.

## Scope

Slice 1B includes:

- a generator-owned direct `MapJSONV2` writer;
- explicit canonical IDs, route topology, profiles, pressure v2, and layers;
- strict acceptance of every rankable candidate and finalized winner;
- V2-only candidate, facade, worker, preview, and gallery types;
- strict worker response parsing and main-thread semantic acceptance;
- removal of aggregate `PLAYABILITY_ERROR` as an implicit hard gate;
- a temporary envelope-authored V3-to-V2 Apply projection;
- shared worker/gallery preview data derived from what Apply installs;
- one run epoch for worker/gallery stale-result control;
- corpus, boundary-script, architecture, and status documentation updates.

Slice 1B does not include:

- section-graph or freighter facility generation;
- editor store, history, commands, autosave, open/save, or canvas conversion to
  V3;
- section rendering or facility interactions;
- objective-formula changes;
- moving gallery generation off the main thread;
- stronger hostile Proxy resource guarantees.

Production output remains envelope-authored throughout this slice.

## Architecture

```text
occupancy canvas + placements + pressure + corridor graph
  -> direct generator-owned MapJSONV2 writer
  -> strict V2/V3 acceptance per candidate
  -> candidate ranking
  -> immutable candidate-selection insertion
  -> strict final acceptance
  -> generation facade
  -> worker COMPLETE or synchronous gallery
  -> main-thread protocol parse + V2 acceptance
  -> { payload, V3 document, temporary V2 applyDocument }
  -> preview and current V2 Apply transaction
```

The writer does not construct `MapJSON` V1, call `convertToDeckLayout`, call a
generated-map importer, migrate a V2 document, or emit `MapDocumentV3` directly.
Shared pure occupancy/geometry helpers are allowed; V1 transport conversion and
persistence conversion are not.

Generator modules also do not import persistence to enforce strict candidate
acceptance. Candidate generation receives a required production callback through
dependency inversion:

```ts
type CandidateV2Acceptance = (map: MapJSONV2) =>
  | { readonly success: true; readonly payload: Readonly<MapJSONV2> }
  | { readonly success: false; readonly diagnostics: readonly string[] }
```

Worker and gallery orchestration create a `CandidateAcceptanceSession` backed by
`acceptGeneratedMapV2`. Its callback returns the exact detached/frozen accepted
payload and records the matched accepted pair in a private identity-keyed table.
Candidate selection ranks and finalizes only returned accepted payloads, never
the mutable writer source. After generation, orchestration resolves the returned
final payload identity to its matched V3 document without importing again.

The worker/main-thread accepted document pair remains outside generator
internals. Production entry-point tests and architecture checks prove that every
worker and gallery call supplies this strict session; omission is a TypeScript
error, not a production fallback.

Suggested ownership:

- `src/generators/gridGenerator/mapJsonV2Writer.ts`: direct writer and
  generator-owned deterministic materialization;
- `src/persistence/generatedMapV3Importer.ts`: shared V2 semantic acceptance;
- `src/workers/generationProtocol.ts`: strict request/response envelopes;
- `src/domain/mapDocumentMigration.ts`: temporary domain-version projection;
- `src/store/editorDocumentController.ts`: retained projected V2 Apply boundary;
- `src/ui/panels/generationPanelModel.ts`: accepted preview/gallery model and
  pure orchestration helpers;
- `src/ui/panels/GenerationPanel.tsx`: run lifecycle and presentation only.

## Producer Axioms

1. Production authors V2 directly from one immutable occupancy-derived
   materialization snapshot.
2. Production does not construct or consume V1 transport and does not call V1
   import or V2-to-V3 migration.
3. Every output deck is `facilityAuthorship: { kind: "envelope-authored" }`.
4. Rooms omit `facilitySectionId`; pressure compartments contain explicit empty
   `facilitySectionIds` and `facilityConnectionIds`; layers contain no facility
   section/connection elements.
5. Every persisted identity and reciprocal relation is producer-authored before
   transport construction.
6. Occupancy geometry is converted directly from integer or half-integer cells
   to canonical units. Existing canonical envelope/void geometry is never
   rescaled.
7. Route profiles and pressure topology v2 are producer policy, not importer
   defaults.
8. Every deck has one complete exact-once architecture layer.
9. Every rankable candidate and the finalized winner strict-import successfully.
10. Candidate attempts and summaries are immutable by construction.
11. Canonical ordering, ID derivation, transport hash, imported hash, and
    semantic parity are corpus-pinned.

## Direct V2 Writer

### Inputs And Snapshot

The writer consumes the final occupancy canvas, room placements, corridor graph,
generated pressure topology, request metadata, and already-canonical envelope
and structural-void geometry. It captures one immutable generator-owned
materialization input so route orientation, IDs, reciprocal references, and
ordering cannot observe different source states.

```ts
interface GridGeometrySnapshot {
  readonly request: Readonly<GenerationRequest>
  readonly generationIdentity: string
  readonly generatedAt: string
  readonly canvas: FrozenOccupancySnapshot
  readonly placements: readonly FrozenRoomPlacement[]
  readonly corridorGraph: FrozenCorridorGraph
  readonly pressureSource: FrozenGeneratedPressureTopologyV1
  readonly facilityEnvelope: MultiPolygon
  readonly structuralVoids: readonly MultiPolygon[]
}

interface GridMaterializationSnapshot {
  readonly geometry: GridGeometrySnapshot
  readonly metrics: Readonly<TTRPGMetrics>
}
```

`GridGeometrySnapshot` is detached and deeply frozen first. Metrics are computed
from that exact snapshot. The resulting metrics and geometry snapshot are then
combined into a final deeply frozen `GridMaterializationSnapshot` consumed by
candidate objectives and the writer. Neither metrics nor writer may rebuild the
corridor graph, pressure, placements, or geometry from mutable canvas state.
`FrozenGeneratedPressureTopologyV1` is the internal generated pressure snapshot,
not MapJSON V1 or a persistence DTO.

Strict V2 import is a semantic gate, not a universal envelope-authored object
allocation bound. Existing occupancy dimensions, candidate counts, and producer
cardinality limits remain authoritative generation limits.

### Units

Canonical occupancy-derived values are authored directly:

- cell boundary `n` becomes `n * 1024`;
- cell center `n` becomes `n * 1024 + 512`;
- exact half-cell values become multiples of `512`;
- room bounds, ports, route points, junctions, hatch positions, route widths,
  and clearances use canonical safe integers;
- dimensionless port/corridor offsets remain finite values in `[0, 1]`.

The writer does not consume `LayoutRoom`, `LayoutConnector`, or another V1
world-space DTO. Pressure hatch positions are rebuilt from room cell geometry,
wall face, and tangent half-cell position. No production writer field uses
`value * 1024 / tileSize`. Rounding, epsilon tolerance, clamping, and fallback
are forbidden.

Facility envelope and structural-void geometry is copied unchanged because it
is already canonical.

### Generator Version And Root Identity

The producer writes explicit generator version `0.1.0`; it does not read the
importing application's domain default. Changing producer semantics or ID
policy requires an explicit generator-version change and corpus review.

Document, deck, envelope, and architecture-layer IDs are deterministic functions
of V2 version, generator version, generation identity, deck index, and deck
position. Document and deck IDs are mutually unique.

### Identity Policy

The producer supplies IDs for:

- document, deck, envelope;
- every structural void and zone;
- room and room port;
- door;
- route, route point, and route segment;
- junction;
- layer;
- pressure compartment and interlock group.

Section, connection, and portal IDs are absent in envelope-authored output.

Stable existing source IDs are preserved where they already identify final
entities. Derived identities use canonical topology or geometry hashes plus a
deterministic collision ordinal. Point and segment ordinals are assigned only
after canonical route orientation, duplicate-point removal, collinear
simplification, and canonical route ordering. Index-only IDs may not change due
to insertion of an unrelated earlier entity.

All deck identities are unique under `mapDeckV3StableIds`.

ID hashing is normative. Tuple fields are UTF-8 encoded as
`<byteLength>:<value>` and joined with `|`; hash is 32-bit FNV-1a over those
bytes, rendered as eight lowercase hexadecimal digits. Canonical points encode
as `x,y`. A ring hash key is the lexicographically smallest rotation across both
directions without a repeated closing point. Polygon holes and multipolygon
polygons are sorted by their full canonical keys.

`generationIdentity` is canonical JSON with lexicographically sorted object
keys over the effective normalized request fields: candidate seed, archetype,
subtype, style profile, size tier, grid unit, bounds hint, symmetry, modularity,
readability, loopiness, secretness, danger, setpiece bias, decks, room/deck
limits, verticality, room target, sorted include/exclude/setpiece lists, access
policy, corridor/dead-end/alternate-path constraints, and total-room limit.
Defaults are materialized before encoding. Finite numbers use ECMAScript JSON
number serialization with `-0` normalized to `0`; non-finite values reject.
`debug`, `trace`, and output-format selection are excluded because they cannot
change generated geometry or semantics.

| Entity | Exact producer ID policy |
|--------|--------------------------|
| document | `generated-document-${hash("2.0.0", "0.1.0", generationIdentity)}` |
| deck | `generated-deck-${ordinal}-${hash(documentId, level, ordinal)}`; ordinal follows canonical deck order |
| envelope | `envelope-${deckId}` |
| structural void | preserve a unique stable source ID; otherwise `void-${geometryHash}-${collisionOrdinal}` |
| zone | `zone-${hash(role, geometryKey)}-${collisionOrdinal}` |
| room | preserve final programmed-room ID |
| room port | preserve final generated port ID |
| door | preserve exterior hatch ID; otherwise `door-${portId}` |
| route | `route-${hash(kind, finalPathKey, startOwnershipKey, endOwnershipKey)}-${collisionOrdinal}` |
| route point | `${routeId}-point-${pointIndex}` after canonical orientation |
| route segment | `${routeId}-segment-${segmentIndex}` after canonical orientation |
| junction | `junction-${hash(positionKey, sortedIncidentRouteKeys)}-${collisionOrdinal}` |
| architecture layer | `layer-${deckId}-architecture` |
| pressure compartment | preserve source compartment ID |
| pressure interlock | preserve source interlock ID |

Collision ordinals are zero-based within entities sharing the same hash prefix,
ordered by full unhashed canonical key. Two entities with identical full keys
where duplicates are not semantically valid reject instead of receiving
ordinals. A collision with any preserved source ID rejects. Duplicate preserved
room, port, hatch/door, compartment, or interlock IDs reject; they are never
renamed.

Route endpoint ownership keys are source-semantic, non-derived keys: anchor kind
plus room/port source ID, explicit free-terminal source key, graph-node canonical
position, or junction classification plus position and incident source-route
keys. They never contain the derived route or junction ID, preventing circular
ID derivation.

For an open route, canonical direction is the lexicographically smaller complete
tuple of `(pathPointSequence, startOwnershipKey, endOwnershipKey)` and the
reversed tuple `(reversedPathPointSequence, endOwnershipKey, startOwnershipKey)`.
For a closed route, choose the lexicographically smallest point rotation across
both directions, then break ties with the corresponding rotated endpoint/node
ownership tuple. Route sorting and point/segment ordinals use this chosen form.

### Canonical Ordering

The writer explicitly orders entities:

- decks by `level`, then source deck ordinal;
- voids and zones by canonical geometry key, semantic role/kind, then ID;
- rooms by room ID;
- ports by side order north/east/south/west, offset, then ID;
- doors by room ID, port ID, then door ID;
- routes by final canonical path key, endpoint ownership keys, kind, then ID;
- route points and segments in canonical route direction;
- junctions by `y`, `x`, then ID;
- compartments and interlocks by ID;
- layer elements by fixed kind order envelope, structuralVoid, zone, room, port,
  door, route, junction, then ID.

Source `Set` insertion order and traversal accidents are not transport contracts.

### Rooms, Ports, Doors, And Zones

Rooms use canonical rect geometry in slice 1B. Polygon-room output is forbidden.
Each room preserves type, name, tags, exterior state, circulation role, zone,
pressure ownership, and explicit ports.

Every port supplies side, normalized offset, fixed/sliding mode, reciprocal
route IDs, and optional door ID. Port world position computed from room geometry
must equal its route anchor position exactly.

Every room port with a generated door has one explicit door. Exterior hatch IDs
win where supplied; otherwise the writer uses deterministic `door-${portId}`.
Door room/port ownership, route IDs, pressure fields, and exterior state are
explicit.

Zone polygons are an explicit producer policy. Every populated source zone gets
one deterministic zone entity whose geometry is the ordered multipolygon of its
canonical room rectangles and whose adjacency constraints are empty. Empty
zones are omitted. A room `zoneId` must resolve to the emitted zone.

Each rectangle ring is emitted without closure as top-left, top-right,
bottom-right, bottom-left. Empty `holes` is omitted. Rectangles are sorted by
`y`, `x`, height, width, then room ID before polygon construction; polygons are
then sorted by canonical polygon key. Two source zones producing the same ID/key
reject rather than merge.

### Three-Stage Route Materialization

The writer uses one corridor graph snapshot.

Stage 1, endpoint classification:

- build the exact room-port index and graph-node occurrence table;
- classify every endpoint with this precedence: exact room-port ownership,
  explicit graph junction, reciprocal two-route corridor point, explicitly
  authored free terminal;
- an ordinary graph node with exactly one route occurrence and no room-port or
  authored-free designation becomes a deterministic `hub` junction keyed by its
  canonical position, preserving the current imported topology semantics;
- a node with more than two route occurrences, duplicate occurrences from one
  route, a self-edge, or a closed-loop endpoint becomes one deterministic
  junction when all incident segments can meet there; otherwise reject;
- parallel routes count as distinct routes; exactly two distinct endpoint
  occurrences may use reciprocal corridor-point anchors.

No unclassified endpoint becomes `free`.

Stage 2, final geometry and IDs:

- project room-port endpoints and insert required orthogonal stubs/elbows;
- apply explicit junction/corridor endpoint positions;
- remove zero-length duplicate points and simplify collinear points after all
  endpoint changes;
- determine canonical route orientation and sort complete routes;
- assign route, point, and segment IDs;
- record final endpoint segments and offsets.

Stage 3, reciprocal indexes:

- construct room-port, door, junction, corridor-point, or explicit free anchors
  from the classifications and final segments;
- populate port, door, and junction reciprocal route IDs;
- populate route reciprocal `linkedRouteIds`;
- validate anchor position against the final route endpoint;
- populate final layer membership.

An endpoint shared by exactly two distinct exported routes may become reciprocal
`corridorPoint` anchors referencing the other route's exact endpoint segment at
offset `0` or `1`. Ambiguity may not use proximity or be repaired downstream.
Carving-run connector IDs are not copied as exported route IDs.

Each route explicitly carries:

```ts
{
  version: 1,
  purpose: route.kind,
  traversalMode: "walk",
  exposure: "interior",
  hazardRoles: [],
  scenarioRoles: [],
}
```

`accessRole` is omitted. These are producer-authored policy values.

### Reciprocal Relations

The final transport explicitly satisfies:

- port `doorId` and door `roomId`/`portId` reciprocity;
- port and door `routeIds` matching final anchors;
- junction `routeIds` matching junction anchors;
- corridor-point anchors matching linked routes, segments, offsets, and
  reciprocal `linkedRouteIds`;
- route `layerId` matching exactly one route layer element;
- room and compartment pressure ownership;
- exterior hatch door list, outer door, and interlock references.

Empty reciprocal arrays are intentional and explicit.

### Pressure V2

Pressure v2 is authored after final doors exist:

- every compartment preserves its v1 fields and adds empty facility membership
  arrays;
- exterior hatch records become actual exterior outer-hatch doors;
- `exteriorHatchDoorIds` contains door IDs;
- interlock inner source port IDs are resolved to final inner door IDs;
- optional outer hatch IDs resolve to final outer door IDs.

No pressure version relabeling, port-ID substitution, or importer conversion is
allowed.

Every source compartment, hatch, interlock, room port, and final door ID is
unique before mapping. Each inner source port must resolve to exactly one final
inner door; each outer hatch must resolve to exactly one exterior outer-hatch
door; every optional outer interlock hatch must resolve to that same door ID.
Missing, duplicate, conflicting, or cross-compartment mappings reject the
candidate. Compartments and interlocks are sorted by final ID; exterior hatch
door IDs and each interlock's inner door IDs are sorted and duplicate-free.

### Architecture Layer

Each deck has exactly one total layer with role `architecture`, name
`Architecture`, `visible: true`, `locked: false`, `opacity: 1`, and `order: 0`.
It contains the envelope and every void, zone, room, port, door, route, and
junction exactly once. It contains no facility section/connection element. Every
route uses that layer ID.

The writer runs a generator-owned layer-completeness check before transport
return. It enumerates every authored envelope/void/zone/room/port/door/route/
junction ID, compares it with the layer multiset, and requires exact-once
membership, correct kind, and no extra element. This check is required even
though current V3 validation enforces exact participation only for selected
entity kinds.

## Candidate Selection

Every successfully generated candidate must pass:

```ts
importGeneratedMapToV3({ format: "map-json-v2", map })
```

before it is eligible for ranking. Strict-import failure is a deterministic hard
candidate rejection, allowing later valid candidates to win.

The selector invokes the required injected `CandidateV2Acceptance`; it does not
import persistence or domain document construction. Non-production low-level
tests may inject a deterministic stub, but production worker/gallery paths must
inject the adapter backed by `acceptGeneratedMapV2`.

Production signatures make the dependency explicit and separate from
progress/cancellation hooks. The repository-concrete signatures below clarify
the schematic request/options form approved during design review: the existing
`GeneratorOptions` / `GridGeneratorOptions` objects remain the generation
request, while dependencies become required final arguments. This `2/3/3/4`
shape was approved when implementation planning continued on 2026-08-04.

```ts
interface ProductionGenerationDependencies {
  readonly candidateAcceptance: CandidateV2Acceptance
  readonly generatedAt: () => string
}

generateMap(options: GeneratorOptions, dependencies: ProductionGenerationDependencies)
generateMapAsync(options: GeneratorOptions, hooks: CandidateGenerationHooks, dependencies: ProductionGenerationDependencies)
generateBestGridMap(options: GridGeneratorOptions, candidateCount: number, dependencies: ProductionGenerationDependencies)
generateBestGridMapAsync(options: GridGeneratorOptions, candidateCount: number, hooks: CandidateGenerationHooks, dependencies: ProductionGenerationDependencies)
```

All four production calls require dependencies. Cancellation remains in its
existing hooks/options and is checked before and after candidate acceptance.
Acceptance failure adds stable hard issue `V2_ACCEPTANCE_FAILED` with diagnostic
strings retained in attempt evidence. Final acceptance failure returns generation
failure and cannot emit a payload.

Finalization does not mutate the selected attempt. It creates a fresh V2 root
and meta object with a detached candidate-selection summary, then strict-imports
the finalized payload again before returning it.

`PLAYABILITY_ERROR` is removed from `GridCandidateHardIssue`, and aggregate
`playabilityStatus === "error"` no longer inserts a hard issue. The following
remain hard:

- generation/schema/import failure;
- connectivity and isolated rooms;
- critical reachability;
- fallback entry policy;
- route/reference/anchor integrity;
- facility structure and envelope validity;
- pressure consistency;
- finite objective requirements.

Playability status and violation codes remain advisory transport evidence. The
`hasRequiredMetrics` check also stops requiring optional `playabilityStatus`.
The objective formula and seed salt do not change in slice 1B.

## Shared V2 Acceptance

The V2 persistence boundary exposes a matched accepted pair:

```ts
interface AcceptedGeneratedMapV2 {
  readonly payload: Readonly<MapJSONV2>
  readonly document: MapDocumentV3
}

interface CandidateAcceptanceSession {
  readonly accept: CandidateV2Acceptance
  resolve(payload: Readonly<MapJSONV2>): AcceptedGeneratedMapV2
}

function acceptGeneratedMapV2(input: unknown):
  | { success: true; accepted: AcceptedGeneratedMapV2 }
  | { success: false; diagnostics: readonly GeneratedMapImportDiagnostic[] }
```

It uses the existing one-read V2 snapshot/schema/conversion implementation.
`importGeneratedMapToV3` delegates its V2 branch to this helper. The accepted
payload is detached from the input and paired with the document constructed from
that exact detached payload. The accepted payload is deeply frozen before it is
returned so preview/gallery code cannot mutate transport metadata or topology.

Worker generation uses one acceptance session for all attempts and the finalized
winner. Attempt callbacks strict-import each candidate; finalization creates a
new payload and invokes the callback once more. The returned final payload is
resolved from that session for COMPLETE without another worker import. Direct
gallery generation uses the same session pattern.

The main thread performs one new acceptance after structured clone because that
is a separate trust boundary. Apply reuses the main-thread accepted document and
does not re-import it. Thus each candidate attempt is accepted once, each
finalized worker/gallery payload is accepted once, and each cloned COMPLETE is
accepted once on the receiving side.

## Worker Protocol

`GenerationResult.map`, candidate result types, runtime generator injection, and
worker COMPLETE use `MapJSONV2` only.

The exact success envelope is:

```ts
{
  type: "COMPLETE",
  requestId: string,
  format: "map-json-v2",
  map: unknown,
}
```

`parseGenerationWorkerResponse(value: unknown)` validates exact outer response
keys, type-specific progress/error fields, request ID, and COMPLETE format. It
leaves `map` unknown; recursive V2 semantics belong only to
`acceptGeneratedMapV2`.

The worker accepts a finalized generated payload before posting COMPLETE. A
semantic failure produces ERROR and never COMPLETE. The main thread correlates
request/run identity before expensive acceptance and rechecks the run epoch
before installing accepted state.

`map-json-v1` COMPLETE is rejected.

## Preview And Gallery

Preview/gallery entries retain:

```ts
{
  payload: Readonly<MapJSONV2>,
  document: MapDocumentV3,
  applyDocument: MapDocumentV2,
}
```

One main-thread constructor creates this triple:

```ts
function buildAcceptedGenerationPreview(
  accepted: AcceptedGeneratedMapV2,
): AcceptedGenerationPreview
```

It calls the temporary projector exactly once, deeply freezes `applyDocument`,
and returns the matched triple. Neither preview rendering nor Apply projects
again.

Transport-only metrics and candidate-selection evidence come from `payload`.
Viewport bounds, entity counts, and generation-preview geometry are derived from
`applyDocument`, so the canonical document used for preview calculations is the
exact document later submitted by Apply. Current V2 canvas projection still
renders its existing legacy subset and may omit canonical zone/layer/pressure
presentation; slice 1B does not claim visual parity for fields that projector
cannot display. Projection-level tests pin the representable bounds and tactical
entities. `convertToEditorFormat` is not used by the production V2 graph.

Worker and synchronous gallery use the same accepted-result construction.
Gallery variants contain V2 payloads only.

## Temporary Envelope-Only Projection

Slice 1B adds:

```ts
function projectEnvelopeAuthoredV3ToV2(document: MapDocumentV3): MapDocumentV2
```

Failure throws a typed `EnvelopeProjectionError` with stable `code`, `deckId`,
optional `entityId`, and message. Codes distinguish section authorship, polygon
room, facility membership, facility layer/lock reference, non-default profile,
and invalid pressure downgrade.

```ts
type EnvelopeProjectionErrorCode =
  | "section-graph"
  | "polygon-room"
  | "facility-membership"
  | "facility-layer-reference"
  | "facility-lock-reference"
  | "non-default-route-profile"
  | "invalid-pressure-downgrade"
```

This is a domain-version projection, not a parser or repair path. It rejects
before constructing a candidate if any deck contains:

- section-graph authorship;
- a polygon room;
- a room facility membership;
- non-empty compartment facility memberships;
- facility section/connection layer elements;
- facility section/connection lock targets;
- any route profile not exactly equal to the V2 migration defaults.

Default profile equality requires:

- `purpose === route.kind`;
- `traversalMode === "walk"`;
- `exposure === "interior"`;
- absent `accessRole`;
- empty hazard and scenario roles.

Only after these checks may profiles and empty membership arrays be omitted.
Pressure v2 is downgraded to pressure v1 while preserving all ordinary fields,
door IDs, exterior hatch IDs, and interlocks. Document/deck/entity IDs,
generator version, provenance, ordinary layers, layer presentation, representable
locks, geometry, and tactical relations remain unchanged. Construction finishes
through `createMapDocumentV2`.

The projector never calls V1 generated-map import and never synthesizes or
repairs data.

Reversibility is exact for every projectable document:

```ts
normalizedDocumentJson(
  migrateMapDocumentV2ToV3(projectEnvelopeAuthoredV3ToV2(v3)),
) === normalizedDocumentJson(v3)
```

Positive fixtures cover multiple decks, every ordinary lock scope/target,
layer presentation and membership, pressure/interlocks, corridor-point anchors,
and optional provenance fields.

## Apply Boundary

The production controller receives the retained frozen `applyDocument` (or the
accepted triple), does not receive V3, and submits
`ApplyGeneratedMap({ document: applyDocument })` through the existing V2
transaction. There is no production V1/V2 overload, second import, or second
projection during Apply.

Projection failure leaves the prior component-local generation preview/gallery
and editor document/history/selection unchanged. A locked-current-document or
transaction failure preserves editor document/history/selection and retains the
accepted generation preview for retry. Cancel clears component-local generation
preview/gallery and terminates the run without touching editor state. Close and
unmount invalidate and discard component-local generation state without touching
editor state. Success creates one existing V2 history entry, preserving current
Undo/Redo semantics.

## Run Lifecycle

Worker generation and gallery generation share one monotonically increasing run
epoch.

Lifecycle state is extracted behind a testable run coordinator rather than
being spread across React callbacks.

Every worker start, gallery start, cancel, close, and unmount invalidates the
prior epoch. Starting either mode terminates the active worker and clears
incompatible preview/gallery state. Worker request ID and run epoch are checked
before V2 acceptance; the epoch is checked again before committing accepted
state. Gallery callbacks perform the same epoch check.

Stale progress, error, writer completion, acceptance completion, or gallery
callback cannot replace state from a newer run. A semantic failure in the current
run reports its error but does not discard a previously accepted preview/gallery
until a new accepted result is committed or the user explicitly cancels/closes.
Tests invalidate the epoch between protocol parsing and semantic acceptance and
between acceptance and state commit.

## Corpus And Determinism

The corpus pins three independent invariants:

1. normalized V2 transport hash with `meta.generatedAt` normalized;
2. normalized strict-imported V3 hash with provenance time normalized;
3. semantic parity with the prior V1-to-V3 path for envelope, rooms, routes,
   doors, pressure, selected candidate, and metrics, excluding intentionally new
   identity/version/profile/layer representation.

Three pure named projections define those hashes:

- `normalizeGeneratedMapV2ForCorpus(map)`: deep JSON copy with only
  `meta.generatedAt` replaced by `"<generated-at>"`; all other V2 fields remain.
- `normalizeImportedV3ForCorpus(document)`: normalized V3 JSON with only
  `provenance.generatedAt` replaced by `"<generated-at>"`.
- `projectGeneratedSemanticsForCorpus({ payload, document })`: archetype plus
  ordered decks containing envelope/void geometry, room semantic fields and
  geometry, route kind/width/clearance/anchors/path positions, door
  semantics/pressure fields, pressure compartments/interlocks, retained metrics,
  and candidate-selection `selectedSeed`, `selectedIndex`, objectives, and reason
  codes. It excludes raw IDs, schema/transport/generator versions, route
  profiles, layer representation, locks, provenance stages, and timestamps.

The semantic projection replaces references with canonical ordinal tokens. Per
deck it orders rooms by type/name/geometry, ports by room ordinal/side/offset,
routes by kind/final path/endpoint semantics, route points and segments by route
ordinal/index, junctions by position/kind, doors by room/port ordinal,
compartments by semantic pressure fields and room ordinals, and interlocks by
chamber/door ordinals. Anchors, pressure ownership, linked routes, exterior
hatches, and interlocks use those tokens. A non-unique semantic ordering key adds
its full canonical entity projection as a tie-break; unresolved ambiguity rejects
the corpus projection instead of consulting raw IDs.

The old V1 compatibility harness is allowed only in detached corpus/regression
tests to produce the comparison V3 document. It is forbidden from writer,
selector, facade, worker, panel model, runtime, and production import graphs.

All existing transport hashes change. Candidate-index stability is measured,
not assumed; any change receives fixture-by-fixture evidence distinguishing
strict V2 rejection/topology materialization from policy change. The existing
candidate seed salt remains unchanged.

## Production Boundary Enforcement

The production graph rooted at `GenerationPanel.tsx` and
`generation.worker.ts` must not reach:

- `map-json-v1` success literals;
- V1 generated-map writer or importer;
- V2-to-V3 migration as producer machinery;
- legacy `convertToEditorFormat` preview adapter;
- forbidden legacy geometry/topology pipelines already covered by the script.

Historical V1 compatibility tests and explicit non-production modules remain.
Boundary tests prove that reintroducing any forbidden production edge fails.

Enforcement has two checks:

1. Import-graph traversal keeps the existing forbidden legacy module rules and
   adds exact forbidden production modules for V1 writer/importer/preview code.
   Before cutover, reusable graph/geometry materialization leaves
   `src/generators/gridGenerator/convert.ts` for
   `src/generators/gridGenerator/occupancyMaterialization.ts`; V1 writer code
   moves to
   `src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts`; and
   `convertToEditorFormat` moves from `src/generators/generator.ts` to
   `src/generators/editorFormatCompatibility.ts`.
2. TypeScript-AST/source checks on reachable production files reject the
   `"map-json-v1"` COMPLETE literal and forbidden symbols
   `convertToMapJSON`, `convertToDeckLayout`, `convertToEditorFormat`,
   `importGeneratedMap`, and `migrateMapDocumentV2ToV3`.

A separate architecture rule rejects every direct, transitive, or
barrel-mediated `src/generators/** -> src/persistence/**` import edge. Mutation
tests inject each forbidden module/symbol/literal and prove failure. Compile-time
production call-site tests prove all worker/gallery generation calls supply the
required acceptance session/dependencies.

The exact forbidden modules reachable from production roots are:

- `src/generators/gridGenerator/convert.ts` after extraction, and any
  reintroduced module at that path;
- `src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts`;
- `src/generators/editorFormatCompatibility.ts`;
- `src/persistence/generatedMapImporter.ts`.

`src/domain/mapDocumentMigration.ts` remains reachable only for the temporary
projector, so AST checks forbid the `migrateMapDocumentV2ToV3` symbol rather than
the entire module. V1 writer/import is permitted only from explicit detached
compatibility and corpus test graphs.

## Error Handling

- Writer coordinate/ID/topology/pressure/layer failures are deterministic
  candidate hard rejections.
- Strict-import diagnostics remain unchanged and identify V2 payload paths or
  semantic root errors.
- Worker protocol errors identify the response envelope field.
- Main-thread acceptance failure never installs preview or applies a document.
- Projection diagnostics identify the first unrepresentable deck/entity and
  reason; no lossy fallback is offered.
- Stale results are ignored without overwriting current state.

## Test Strategy

### Writer

- exact V2 root/version/units/generator version;
- canonical integer/half-cell conversion and already-canonical copy;
- deterministic IDs and canonical ordering under unrelated source insertion;
- three-stage endpoint classification, final geometry/IDs, and reciprocal-index
  construction;
- complete port/door/route/junction reciprocity;
- zone policy, pressure v2, route profiles, and exact-once layer membership;
- ambiguity and non-integral conversion rejection;
- every output strict-imports to envelope-authored V3.

### Candidate And Corpus

- every rankable candidate is accepted before ranking;
- an invalid earlier candidate cannot hide a later valid candidate;
- ranking uses the exact frozen payload returned by acceptance even if the writer
  source is mutated afterward;
- finalized immutable summary and one finalized-payload acceptance after the
  earlier per-attempt acceptances;
- aggregate playability error remains selectable when explicit hard checks pass;
- omitted optional `playabilityStatus` remains selectable when explicit hard
  checks and required concrete metrics pass;
- existing explicit hard-gate tests stay hard;
- V2 transport hash, imported V3 hash, and semantic parity corpus evidence.

### Protocol And Runtime

- exact response shapes and unknown-key rejection;
- V1 COMPLETE rejection;
- worker-side acceptance before COMPLETE;
- semantic failure emits ERROR only;
- acceptance session resolves the finalized payload without another worker
  import;
- cancellation and stale completion cannot emit/install success;
- main-thread response acceptance and matched payload/document pair.

### Projection And Apply

- reversible default profile removal;
- pressure downgrade and layer/lock/provenance preservation;
- exact V3→V2→V3 normalized JSON reversibility across multi-deck fixtures;
- rejection of section graphs, memberships, facility references, non-default
  profiles, and polygon rooms;
- recursive runtime freezing of payload, V3 document, and V2 apply document;
- preview/apply canonical document equality and existing canvas-subset parity;
- one V2 transaction, Undo restoration, current-document lock enforcement;
- projection failure preserves prior component-local preview/gallery and editor
  selection;
- lock/transaction failure retains accepted generation preview and editor
  selection while leaving editor document/history unchanged;
- cancel/close/unmount clear component-local generation state while leaving
  editor document/history/selection unchanged;
- stale results do not mutate either component-local or editor state.

### Panel And Gallery

- shared run epoch across worker/gallery;
- cross-mode starts, cancel, close, and unmount;
- stale progress/error, stale result before acceptance, and epoch invalidation
  between acceptance and commit;
- failed acceptance excluded from preview/gallery;
- worker/gallery payload parity and immutable summaries.

### Repository

- strengthened production-generation boundary tests;
- updated active-generator ADR, pipeline/output contract, technical
  specification, development plan, and roadmap;
- full `npm run check`.

## Slice 1C Removal Gate

The temporary projection and V3-to-current-editor controller adapter are deleted
only when:

1. store document, previews, history, commands, dependencies, and Apply use V3;
2. autosave, open/save, restore, and bootstrap parse/serialize V3;
3. canvas projection preserves profiles, pressure memberships, facility layers,
   facility locks, and section graphs;
4. a section-graph generated document can Apply, Undo/Redo, save, reopen, and
   retain its normalized V3 hash;
5. targeted searches show no V2 runtime imports in editor controller, store,
   commands, canvas projection, generation preview/gallery models,
   `GenerationPanel`, app bootstrap, autosave, or open/save entry points;
6. the temporary projector, controller adapter, accepted triple's
   `applyDocument`, and their rejection paths have zero runtime references;
7. transitional rejection tests are replaced by positive V3 preservation tests.

## Acceptance Criteria

Slice 1B is complete when:

- every new production map, candidate, facade result, worker COMPLETE, preview,
  and gallery payload is V2;
- no production V1 transport or importer dependency remains;
- every rankable/finalized output strict-imports successfully;
- candidate policy classifies aggregate playability as advisory only;
- preview and Apply use the same fail-closed projected document;
- malformed, unrepresentable, cancelled, and stale results never mutate editor
  state;
- corpus, protocol, projection, Apply, panel, and boundary tests pass;
- docs state production V2 transport while editor runtime remains V2;
- `npm run check` passes.
