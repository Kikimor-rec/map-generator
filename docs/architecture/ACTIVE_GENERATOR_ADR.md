# ADR: Active Production Generator

- Status: Accepted and implemented
- Date: 2026-07-29
- Implementation reconciled: 2026-08-12

## Context

The repository historically exposed three competing ways to generate geometry:
the occupancy/grid generator, an older room-program/topology/layout pipeline,
and `quality/pipeline.ts`. The product UI and worker could reach more than one
of those paths, and connector shape was inferred from connector IDs.

Phase 1 removes that production ambiguity without deleting the historical
implementations needed for regression comparison and old-document adaptation.

## Decision

The occupancy/grid engine is the only product generation engine.
`src/generators/gridGenerator/occupancyGenerator.ts` owns geometry generation:
the tile canvas is the source of truth, and exported topology/editor geometry
is derived from carved occupancy.

`src/generators/generator.ts` is the sole production facade:

```ts
generateMap(
  options: GeneratorOptions,
  dependencies: ProductionGenerationDependencies,
): GenerationResult
generateMapAsync(
  options: GeneratorOptions,
  hooks: CandidateGenerationHooks,
  dependencies: ProductionGenerationDependencies,
): Promise<GenerationResult>
```

Both facade functions always call the occupancy candidate selector. There is no
production engine switch. If `qualityProfile` is omitted, the facade uses
`standard`.

Draft, Standard, and Polish are deterministic candidate-selection effort
profiles, not different algorithms:

| Profile | XS | SM | MD | LG | XL |
| --- | ---: | ---: | ---: | ---: | ---: |
| Draft | 1 | 1 | 1 | 1 | 1 |
| Standard | 4 | 4 | 3 | 2 | 2 |
| Polish | 8 | 8 | 6 | 4 | 4 |

Every profile requires a hard-pass candidate. Selection uses the existing
policy in `gridGenerator/candidateSelector.ts`, in this order:

1. reject candidates that fail generation, semantic/structural/pressure gates,
   connector geometry and anchor checks, or finite-objective checks;
2. among passing candidates, prefer the largest retained fraction of the actual
   room program (ID intersection / planned IDs); an incomplete program remains
   usable and carries `INCOMPLETE_ROOM_PROGRAM`;
3. assign Pareto fronts over `routeClarity`, `hullUseFit`, and `ttrpgChoice`;
4. use the min-aware balanced score
   `0.5 * mean(objectives) + 0.5 * min(objectives)` within a front;
5. use numeric `candidateIndex` as the final tie-break.

An explicit seed plus the same request/profile produces the same candidate
family, normalized document, and selected candidate. Draft still goes through
the same hard-gated selector with one candidate.

## Product facade, worker, and UI

The product UI and worker share one typed route:

```text
GenerationPanel
  -> GenerationWorkerRequest { type: "GENERATE", requestId, options }
  -> generation.worker.ts
  -> generationRuntime.ts
  -> generateMapAsync
  -> occupancy candidate selector
  -> GenerationWorkerResponse {
       type: "COMPLETE",
       format: "map-json-v2",
       map
     }
```

`generationProtocol.ts` rejects obsolete `engine`, `useQuality`, and
`qualityMode` payload fields. The UI presents only Draft, Standard, and Polish.
Every rankable candidate and finalized winner passes strict V2 acceptance.
Worker and gallery paths create dedicated acceptance sessions through named
production dependency factories. Gallery variants use the same `generateMap`
facade with Draft and derived seeds.

## Compatibility boundary

Historical generation remains available only through
`src/generators/compatibility/index.ts`:

- `generateLegacyMapForRegression`;
- the old `MapGenerator` and presets;
- retained quality-pipeline entry points.

These APIs are compatibility/regression tools, not product engines. They are
not re-exported by `src/generators/index.ts`, and production code must not add
features to them.

## Machine-enforced import ownership

`npm run check:generator-boundary` traverses TypeScript imports and re-exports
from both production entry points:

- `src/ui/panels/GenerationPanel.tsx`;
- `src/workers/generation.worker.ts`.

The check fails with the full import chain if either entry point can reach the
quality pipeline, legacy pipeline, old `MapGenerator`, old layout/topology, or
either skeleton generator. Shared semantic modules such as `roomProgram` are
allowed. The boundary command is part of `npm run check`.

## V2 route representation

Production emits strict `MapJSONV2` routes, ports, doors and junctions with
canonical IDs and reciprocal references. V1 connector representations remain
only in detached compatibility and corpus code and are not reachable from the
production UI or worker.

`normalizeConnectorRepresentation()` applies the compatibility rules:

1. an explicit representation always wins, regardless of ID;
2. only a discriminator-free historical ID beginning with `corridor-edge-`
   falls back to `physical-topology-edge-v1`;
3. every other discriminator-free connector falls back to `room-route-v1`.

The editor adapter normalizes each connector independently. Mixed decks may
therefore contain both representations: physical edges remain separate graph
edges, while only room routes receive legacy coalescing and endpoint-door
adaptation. No deck-wide classification is permitted.

The optional type field exists only so historical discriminator-free JSON can
still be read. Production `MapJSON` writers must always include it.

## Canonical document boundary

Production generation now transports `MapJSONV2`. Strict acceptance returns a
matched frozen V2 payload and detached V3 document. Preview/gallery project the
accepted document for canvas display, while Apply uses its reversible
`MapDocumentV2` projection in one retained editor transaction. The editor/store
persistence runtime remains V2 until slice 1C.

## Slice 1B implementation evidence (2026-08-12)

- Whole-range `a60ff18..2d8c546`: 88 changed files reviewed against all named
  requirements. Fix `2d8c546` closes the only Important final-review finding by
  atomically failing/deactivating malformed current worker responses and
  terminating the worker. The deferred projection Minor now explicitly verifies
  intentional sharing of only the frozen canonical units singleton. No
  Critical/Important finding remains.
- Final gate: 54 Vitest files / 1,252 tests; ESLint 0 errors / 115 warnings;
  application and exact six-root maintained-script typechecks; two production
  entry points checked; 649 Vite modules transformed. `git diff --check` and the
  independent boundary mutations (12/12) passed.
- Corpus indexes remained `2/1/2` for ship/station/outpost. Their exact
  transport/imported-V3/semantic hashes are
  `3985dfbc`/`280593d2`/`c9b8273c`,
  `a5583ab0`/`d1e2fe6f`/`30aee4ac`, and
  `d59c8c03`/`b33c4ddd`/`80a68516`.
- The active producer emits one envelope-authored deck. Facility generation and
  UI are not implemented by this decision; editor/store/persistence remain V2
  pending slice 1C.

## Invariants

- There is one production geometry owner: the occupancy/grid engine.
- Candidate selection, validation, and scoring rank occupancy output; they do
  not regenerate competing geometry.
- UI and worker use the same facade and typed request/response protocol.
- Quality and legacy generators are compatibility/regression-only.
- Production transport is strict `map-json-v2`; no V1 production fallback exists.
- Historical connector inference exists only in the compatibility normalizer
  and is applied per connector.
- Seeded generation and candidate selection remain deterministic.

## Consequences

- Production fixes and features have one destination.
- Profiles can trade compute for selection effort without changing geometry
  architecture.
- Historical generators and old JSON remain testable without being reachable
  from product entry points.
- Phase 2 can introduce the canonical document/import boundary on top of one
  stable production generation path.

## Rejected alternatives

- **Keep grid and legacy as coequal product engines.** This duplicates behavior,
  tests, and bug ownership.
- **Keep the quality pipeline as a second product engine.** Reusable validation
  and scoring do not require competing geometry generation.
- **Treat profile names as algorithm choices.** Draft/Standard/Polish vary only
  deterministic candidate count.
- **Infer every connector from its ID.** IDs are not a reliable format
  discriminator; fallback is retained only for old discriminator-free data.
- **Implement `MapDocumentV2` during Phase 1.** That would combine production
  routing consolidation with the separate canonical import/migration boundary.

## Post-handoff slice 1B closure (2026-08-15)

Strict TDD reproduced and fixed the mutable direct `rankGridCandidates()`
record boundary by freezing each detached Pareto-ranked replacement record.
Inputs remain unfrozen and unchanged. The focused suite passed 20/20,
independent scoped review found no issues, and `npm run check` passed 54 files /
1,256 tests, 0 lint errors / 115 pre-existing warnings, both typechecks, two
production roots, and a 649-module build. `git diff --check` passed.


## Program-sized envelopes — 2026-09-27

Ship/station tier dimensions now bound the maximum canvas rather than forcing
an oversized hull around a small room program. `roomProgramHull.ts` measures the
seeded hull occupancy and proposes a proportion-preserving, even-sized canvas:
35% programmed floor area, at least 24 hull cells per room, and the circulation
minimums (ship 16×32, station 24×24). Outpost module geometry is unchanged.
The program and RNG seed stay identical between attempts.

Compaction is accepted only when every programmed room fits, total room area
retains at least 80% of the program, connectivity remains complete, structure
and pressure have no errors, and a positive loopiness request still yields an
alternate route. Otherwise generation retries once at the original tier size.
This protects existing edit space and circulation at the cost of additional
candidate work; it does not guarantee that every seed becomes denser. Standard
selection may choose a different child seed. Exact production corpus pins were
refreshed after strict acceptance and V2/V1 semantic parity; historical editor
payload fixtures remain unchanged.

Exterior placement now requires an actual exterior hatch face, sharing the
pressure topology geometry check. A score bonus was insufficient: large outpost
airlocks could have one inner door and no outer hatch, rejecting every candidate.
Enclosed voids and the inner door tile cannot serve as the exterior face.

Revisit the density constants with a wider visual corpus. Complete room-program
retention in clustered outposts and the selection tradeoff between optional room
count and route choice remain separate work. Evidence: `docs/qa/prototype/density/`.

## Editor annotation persistence — accepted 2026-10-02

Context: strict generator/domain V2 contracts have no annotation fields. Adding
them directly would require changes to producer/worker/V3 migration and projection,
and existing constructors would drop unknown metadata. A separate sidecar would
also need independent history and could drift from its room references.

Decision: use internal `EditorDocument` with a validated optional annotation list
in the same immutable snapshot and transaction/history mechanism. Keep geometry
contracts unchanged. Annotated files use strict `sci-fi-map-editor-project` v1;
note-free files keep exact V2 bytes. The parser validates global IDs, deck/layer
and room references. Old readers reject the envelope rather than discard notes.
Room pins use offsets and cascade atomically on deletion. Export has an explicit
audience; private content is filtered before bounds and SVG markup are created.

Consequences: Open/Save/autosave must use editor-project persistence; direct V2
serializers are only for geometry transport/compatibility. Notes share existing
layer locks, rather than adding a new public layer-element/lock kind. A V3 editor
cutover or structured rich-text notes must revisit envelope migration and room
reference compatibility. Evidence: `docs/qa/prototype/annotations/README.md`.


## Structured notes in editor-project v2 — 2026-10-02

Context: Room Notes and a visual GM notebook must survive Save/Open/autosave and
share map history. Geometry transport cannot accept editor-only metadata; legacy
MarkdownEditor is a textarea and does not provide the required visual rich editing.

Decision: extend EditorDocument snapshots with roomNotes and separate gm/player
restricted rich documents. Use Tiptap only in a lazy UI surface; validate its JSON
independently before import/commit. Preserve annotations-only v1 and legacy V2 bytes;
new metadata writes strict envelope v2. Room-note deletion cascades with DeleteRoom;
notebook references retain missing-room markers, preventing destructive text edits.
Use one audience-filtered semantic builder for Markdown and lazily loaded jsPDF.
Embedded local OFL fonts retain Cyrillic text; controlled icons are vector shapes.

Alternatives: a second notes store would split history/autosave; arbitrary editor
HTML would introduce an unsafe file contract; a Markdown textarea would fail the
visual-editor requirement. These are rejected. Generator V2/V3 schemas stay strict.

Consequences: unknown nodes/attrs and excessive depth/text are rejected explicitly.
The semantic builder also limits resolved names/references to 1 MiB of output text,
so short source references cannot amplify a long room name into an unbounded export.
Player-visible applies to all fields of that room note; GM notebook is always private.
Old readers reject v2 instead of silently dropping metadata. PDF notes are distinct
from map PDF. Revisit on V3 editor cutover, schema expansion, fonts/library upgrades.
Evidence: docs/qa/prototype/notes/README.md; sources/versions: docs/research/notes-editor.md.


## Shared vector map export scene — 2026-10-02

Context: a print PDF must retain editable/selectable vector paths/text and physical
cell scale; a screenshot PDF would tie quality to viewport and raster resolution.
SVG's old monolithic serializer also ignored geometry layer visibility.

Decision: build a typed canonical scene once, filter audience/layer membership
before bounds, serialize the same primitives to SVG or jsPDF4.2.1 paths/text.
Reuse the existing local Noto font loader. Print planning is pure, in physical
points; 40 scene units/cell maps to cellSizeMm. Tiles share a zero-origin grid
phase and fixed overlap. Room key pages use readable fonts independently of map
scale; landscape keys use two columns. No project/transport schema changes.

Alternatives: svg2pdf would add a dependency/XML intermediary; rasterizing the
scene would fail the vector/physical print requirement. Neither is needed.

Consequences: selected layer IDs explicitly include hidden positive-opacity layers;
without selection, visibility applies. Unowned legacy core geometry uses the first
architecture layer. Topology role stacking remains hull/void/routes/rooms/doors/
labels; ambiguous duplicate memberships draw once with greatest selected opacity.
Fit/import compute bounds on cloned fully visible layers so a hidden saved map can
still open. Export never overrides the actual layer values or mutates the snapshot.
Map/key total cap200pages, text1MiB, per MultiPolygon100K vertices, weighted repeated
PDF drawing work2M. Revisit when layer compositing/other themes/V3 runtime change.
Evidence: docs/qa/prototype/map-pdf/README.md.


## Canonical editor layer ownership — 2026-10-02

Context: the legacy UI layer switches were separate from MapDeck.layers, so an
editor setting could leave the rendered canonical map unchanged.

Decision: canonical layer records own visibility, opacity, order and locking.
Layer mutations use the same immutable transaction/history/autosave boundary as
geometry. Standard Labels is a master for generated room labels independently
of room ownership; GM annotations retain explicit audience metadata when moved.
New/Generate organize standard roles; Open/recovery never silently reorganize a
saved project. Explicit Organize remains undoable and rejects protected locks.
Empty legacy Architecture is retained for opened/generated maps until deleted.

Alternatives: extending legacy DEFAULT_LAYERS would preserve a second source of
truth; automatic Open migration would change saved memberships and fingerprints.
Both were rejected. A single DOM+Pixi stacking surface is deferred: annotations
sort by layer order among themselves but currently overlay all Pixi geometry.

Consequences: layer controls, hit tests and vector exports share effective owner
resolution, including unowned legacy objects. Hidden objects remain in collision
and routing data. Revisit the DOM/Pixi split when props or network authoring need
arbitrary cross-kind stacking; do not treat empty layer roles as completed tools.


## Generated vertical metadata v1 — 2026-10-03

Context: production transport remains strict MapJSONV2 while editable vertical
relations belong to the EditorDocument v6 envelope. Automatic multi-floor
generation must preserve relations through acceptance, projection and raw Open.

Decision: declare `maptool:vertical:1` in meta.tags and encode one reserved room
tag per landing: `maptool:vertical:1:<kind>:<access>:<audience>:<shaftId>`. The
reifier runs after accepted V2→V3→V2 projection for preview/Apply and raw generated
Open. It validates version, agreement, exactly one stop on every payload floor,
projected identity/geometry, aligned footprints and fresh relation/stop IDs.
Legacy payloads with no reserved metadata retain their original projection.
Malformed or partial reserved metadata rejects before application. Editor Save
persists explicit relations in the existing strict v6 envelope; saved editor
projects do not reinterpret retained generation tags.

Alternatives: adding root fields to V2 would change strict worker/transport
contracts; forcing V3 runtime would widen this generator feature into a migration.
Dropping shaft metadata at projection would lose editable connections.

Consequences: occupancy remains the production engine and every floor is carved
and validated independently; aligned complete shafts join physically connected
floors with a real exterior entry. Counts aggregate; safety metrics use the worst
floor. Distance metrics remain local-floor summaries. Revisit metadata v1 when
generated partial shafts or topology beyond one landing per floor is required;
use a new declared version instead of relaxing current acceptance silently.
