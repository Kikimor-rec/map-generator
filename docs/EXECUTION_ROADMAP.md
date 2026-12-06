# Execution Roadmap: Semantic Sci-Fi Blueprint Studio

**Status:** Authoritative implementation order
**Updated:** 2026-12-06
**First usable milestone:** Canonical Blueprint Editor

## First release — ships and stations

The first release covers the seven ship and seven station subtypes in
`ARCHETYPE_CONFIGS`. For each subtype, a user can choose or compose functional
sections, generate a playable interior within that hull, edit it and reopen the
map with its composition. The layout must express the subtype's purpose through
its silhouette, functional rooms, entrances and circulation. Use the existing
[reference matrix](research/FACILITY_COMPOSER_REFERENCE_MATRIX.md) to review the
result as a technical plan and the section controls as an assembly workflow.

1. Make the current cargo composition survive Save/Open, editing and Undo, with
   explicit handling when a manual outline diverges from its sections.
2. Share composition and generation rules across ships and stations. Use the
   subtype's room program and functional regions to vary the hull and interior.
   Prove the shared path with a station before expanding the subtype matrix.
3. Generate, edit, save and reopen one fixed reference case per subtype. Include
   alternate seeds and compare silhouettes, the location of key rooms and the
   paths between them. Check default scale on desktop and a smaller viewport.
4. Run the repository checks and GitHub CI against the release candidate and
   record any release limitations with the corresponding evidence.

## Progress — 2026-12-06: silhouettes by subtype

The role of each of the fourteen subtypes now shapes the envelope and key rooms.
Passenger ships have wider forward quarters, carriers have broad hangars, and
explorers have elongated command sections. Trading stations have broad docks,
mining stations have longer refinery sectors, and habitat stations have a larger
central void. The grid generator, composer and exports use the same stepped
section boundaries. A saved composition without `contour` still opens and
regenerates with its original geometry. In the composer, **Use subtype contour**
applies the new preset to the draft for the next generation.

## Progress — 2026-12-06: ship and station release candidate

The composed generator supports all fourteen catalogue subtypes. Each has a
functional room programme, working exterior entry and a circulation loop.
Hull presets and manual section selection use the same occupancy pipeline.
Composed plans use one deck. The existing procedural mode still supports
multiple decks.

Editor project files with a composition use envelope v7. Save/Open restores
the section plan and the edited map. The user can load the saved plan in the
composer or detach it before changing the outline directly. A room or assembly
preset carries its selected contents; it has its own bounds and does not inherit
the source facility's hull plan.

The release matrix covers two spans and both docking sides per subtype with two
seeds per hull. Each primary case is checked after canonical import, a room
edit and Save/Open. Browser checks
cover a mining ship and an extended habitat station, including edit, reopen
and reloading the saved hull, plus preview at 390 px. The technical preview
emphasises section masses, doors and indexed room labels. The Vulture reference
uses more angular section silhouettes and shows the decks in an isometric
overview. Station Blueprint Designer supports free placement of parts; this
candidate uses fixed sockets. [Vulture](https://gm-lazarus.itch.io/ship-catalog/devlog/1359677/vulture-salvage-cutter) ·
[Station Blueprint Designer](https://stationdesigner.app/)

## Progress — 2026-12-06: composed cargo hull

The generator can use one single-deck freighter composed of five functional
sections at fixed sockets. Cargo length and docking side alter the exact hull
used by the occupancy engine. The grid materializer places an exterior docking
airlock, a short freight route into the cargo bay, and a service bypass to
engineering. The accepted map goes through the existing Apply/Undo and Save/Open
paths. See [the freighter requirements](TECHNICAL_SPECIFICATION.md#сборный-грузовой-корпус).

This slice used envelope-authored output and the existing V2 editor. It saved
hull and interior geometry. The release candidate above adds editable section
plans to saved maps.

## Progress — 2026-10-03: complete airlock deletion

DeleteAirlock removes the chamber, its owned contents and all interlock hatches,
including neighbouring-owned hatches. Approaches keep their IDs/full paths and
dependent branches; affected ends become free at the same coordinates. Neighbours,
outside/shared/referenced compartments remain. Partial pressure deletion stays
guarded. Properties explains scope and hatch inspection links to its chamber.
Selection Delete and full Cut share the command; Cut explicitly removes captured
internal routes/junctions. Cross-owned Cut still requires selecting copied owners.

Full check101files/1754tests, lint0errors/115existingwarnings, app/scriptsTS,
boundary/build1031modules. Critical review found and verified the internal-route
Cut correction; no further confirmed findings. Native internal/exterior/cross-owned
deletion, exact history/Open/reload, Cut/Paste and hidden-note lock refusal passed.
Original project/clipboard restored exactly; console errors0.
[Evidence](qa/prototype/airlock-deletion/README.md).
Next: explicit pressure connections and authoring/bulkhead topology; remaining
networks/transforms/composition and export/VTT requirements stay open. Pasting
into a retained approach remains a collision until the pressure connection
workflow exists. The complete product objective is unfinished.

## Progress — 2026-10-03: magnetic preset docking

Presets now show a ghost, ports/connector and debounced exact all-floor preflight.
Nearest visible unused opposite-facing ports dock within16px: one insertion Undo
creates a2-cell connector or attaches an existing free end. Free-end attachment
preserves every manual path point/segment and protected corridor-point branch;
exact portal clearance rejects concave-arm collisions. Alt/checkbox bypass,
ordinary1024U placement and512U docked translation coexist.

Targeted18/18; full check100files/1737tests, lint0errors, app/scriptsTS,
boundary/build1030modules. Native bridge and2-floor lift, exact history/Open/reload,
protected detour, hidden-floor refusal, Alt/checkbox, pressure refusal/free stamp
and connected movement passed. Original map/clipboard restored; console errors0.
[Evidence](qa/prototype/preset-docking/README.md).
Next: complete pressure/interlock assembly editing, then remaining networks,
transforms/composition and export/VTT acceptance. Automatic rotation and port
creation are open. The full product goal remains active.

## Progress — 2026-10-03: whole-shaft Cut

Cut now uses the complete bounded assembly capture, retaining furniture, pinned
annotations, groups, private room notes and cross-floor references. All source
floors remain; outside corridor endpoints detach at their original coordinates
before captured rooms/routes/empty junctions are deleted in one Undo operation.
Per-deck removal checks prevent unrelated losses even with repeated IDs.
All affected-floor locks are checked before clipboard overwrite; failed writes
and stale sources retain the source. Connected junctions cannot be deleted.

Check98files/1719tests, lint0errors/115existingwarnings, app/scriptsTS,
boundary/build1027modules. Native generated3-floor Cut retains all61routes,
exact Undo/Redo/reload; furnished Ctrl+X/Ctrl+V retains6props/3annotations/3groups/
3notes and complete GM-only relation. Save/Open/reload and hidden-floor refusal
passed; original map restored exactly, initially empty clipboard empty again.
[Evidence](qa/prototype/whole-shaft-cut/README.md).
Docking is implemented in the following stage above; remaining networks/transforms/composition and export/VTT
acceptance. Pressure/interlock assembly deletion remains protected. The full
product goal remains active.

## Progress — 2026-10-03: automatic multi-deck generation

Decks Auto/1–16 now distribute one global room program by function, with shared
hull dimensions and aligned reserved main-lift/service landings. Each floor
retains independent occupancy carving, required rooms, physical connectivity,
geometry and pressure checks. The facility requires a real exterior entry.
Versioned generated tags carry shafts through strict V2 transport and validated
projection; preview/Apply/raw Open reify EditorDocument relations, persisted in
the existing v6 envelope. Default/explicit1 remains compatible. Every floor of
worker preview and a selected gallery variant can be inspected before Apply.

Full check97files/1706tests, lint0errors/115existingwarnings, app/scriptsTS,
boundary/build1027modules passed. Independent critical review found no confirmed
defects and verified16-floor station acceptance. Native3-floor worker generation,
whole-shaft movement, exact Apply/edit history/file cycles,2-floor gallery and
cancellation passed; original map/clipboard restored exactly.
[Evidence](qa/prototype/automatic-multi-deck/README.md).
Safe multi-deck Cut and basic docking are implemented above; networks and other unfinished requirements
remain open. The full product goal remains active.

## Progress — 2026-10-03: multi-deck assemblies

Whole-shaft Copy/Paste, Duplicate and My presets now retain contents, vertical
connections and cross-floor room references. Strict preset v2 adds an anchor;
v1 remains supported. Relative physical levels reuse existing floors or create
missing ones from the target hull, in one validated Undo operation. Hidden-floor
locks/collisions reject the entire insertion. Built-in two-floor turbolift added.
Scoped automatic-caption layers preserve visibility/locks without affecting
existing target captions; structural fallback locks remain enforced.

Full check94files/1670tests, lint0errors/115existingwarnings, app/scriptsTS,
generator boundary and build passed. Public-browser acceptance covers three
floors, reuse/Duplicate, exact history/file cycles, local library/JSON exchange,
built-in insertion, cross-floor rejection and caption isolation. Original map,
library and clipboard restored exactly. [Evidence](qa/prototype/multi-deck-assemblies/README.md).
Automatic multi-deck generation and safe multi-deck Cut are implemented above.
The full product goal and other unfinished requirements remain active.

`PRODUCT_VISION.md` preserves the full desired product. This document controls
what is built next and why.

## Release execution update — 2026-09-27

The current user-approved release sequence is [Generator/editor release plan](superpowers/plans/2026-09-27-generator-editor-release.md). Start with usable selection and room properties, then room creation/deletion, routes/doors, reliable persistence/export and visual generation quality. The V3 runtime cutover remains pending; it is not a prerequisite for every basic editing improvement. Furniture follows the working generator/editor. Earlier completed architecture slices below do not imply product acceptance.

2026-10-03: independent corridor/junction and mixed-group movement passed its
command, routing and built-browser gate. Fixed connections survive path movement;
approaches reroute under the user-approved contract. See
[acceptance](qa/prototype/connection-moves/README.md). This closes translation only;
polygon wall-port/vertex authoring, multi-deck topology, docking, networks and
modular composition/regeneration remain outside this completed slice.

Room contour/courtyard authoring also passed command, gesture and built-browser
acceptance on 2026-10-03. The next polygon-room prerequisite is a versioned
wall-anchor contract: existing V2/V3 room side/offset data cannot resolve an
arbitrary polygon edge. See [contract investigation](research/polygon-room-wall-ports.md).
Do not infer bounding-box ports or claim that a V3 runtime cutover alone supplies
this missing geometry semantics.

Polygon cardinal wall anchors passed their editor-envelope v5, routing, transforms
and built-browser gate on 2026-10-03. Door-bearing contour edits and concave/hole
walls now have real locations; raw generator V2 and legacy V3 migration remain
strict. [Acceptance](qa/prototype/polygon-doors/README.md). This supersedes the
ported-room authoring guard above for explicit anchors. Diagonal doors, unsupported
legacy polygon ports, multi-deck authoring/topology, docking, networks, composition
and regeneration remain in the active full goal.

Manual canonical deck authoring passed its command, persistence/history and
built-browser gate on 2026-10-03. Empty decks inherit hull/void footprints; names,
physical levels and tab order are editable; protected cascaded deletion is
atomic. [Acceptance](qa/prototype/decks/README.md). Next multi-deck requirements
were usable lifts/stairs, synchronized vertical shafts and automatic generation;
manual tabs did not establish those outcomes.

Vertical connection authoring passed its command, persistence/history and
built-browser editing gate on 2026-10-03: lift/stair/service stops, existing-room
reuse, extension across three floors, synchronized geometry and route approaches,
cross-floor lock/obstruction protection and non-destructive pruning. Strict editor
envelope v6 preserves metadata without changing raw V2 or legacy V3. Room-layer
symbols and Labels-layer text share export geometry; GM-only hides the symbol,
not landing rooms. [Acceptance](qa/prototype/vertical-connections/README.md).
SVG-ready links were exercised, but CUA did not deliver their downloads; native
downloaded-file acceptance remains open. Next are complete multi-deck assembly
copy/presets and automatic multi-deck generation. The full goal remains active.

## Strategy

Use an architecture-first strangler sequence delivered as user-visible vertical
slices:

- fix one boundary only when the next usable workflow requires it;
- retain legacy import fixtures, but stop expanding legacy production paths;
- merge small changes behind explicit acceptance gates;
- do not start a dependent capability until its prerequisite gate is green.

For parallel work, use separate lanes with strict path ownership:

1. **Foundation:** canonical document, schema, migration, importer, commands.
2. **Generation and quality:** occupancy stages, topology, validators, ranking.
3. **Editor and output:** gesture adapters, inspectors, scene, SVG.
4. **Integration:** production dispatch, end-to-end journeys, documentation.

Only the integrator may merge a canonical schema or migration-policy change.

## Dependency spine

```text
QA baseline
  -> one production generator
  -> complete MapDocumentV2 + runtime import
  -> command transactions + dependency index
  -> resilient room/door/corridor editing
  -> renderer-neutral scene + whole-map SVG
  -> scoped locks + partial regeneration
  -> VTT adapters and advanced facility systems
```

TTRPG topology, through rooms, doors, pressure, and facility validation run
before candidate selection. The editor receives validated semantics through one
explicit importer.

## Phase 0 — Ground truth and guardrails

**Outcome:** The team can change behavior without guessing whether it regressed.
**Status:** Complete (verified 2026-07-29 by Ubuntu/Node 22 CI).

Scope:

- add canonical `test`, `typecheck`, and `check` scripts;
- run unit tests, lint, typecheck, and build from one command;
- add CI for the same command;
- define a normalized deterministic map hash;
- establish a small seed matrix covering ship, station, and outpost;
- preserve historical failure inputs as explicitly labeled current-engine smoke cases;
- record an ADR naming the occupancy generator as the only production engine;
- document ownership of legacy generator, quality pipeline, and current stores.

Gate:

- `npm run check` passes locally and in CI;
- same seed/settings/version produces the same normalized hash;
- corpus failures are machine-readable;
- any generator behavior change produces a reviewable corpus diff.

**Evidence:**

- Local gate: `npm run check`
- Determinism: `src/generators/__tests__/generationCorpus.test.ts`
- Ownership: `docs/architecture/ACTIVE_GENERATOR_ADR.md`
- CI configuration: `.github/workflows/check.yml`
- Remote CI: [workflow check #1](https://github.com/Kikimor-rec/map-generator/actions/runs/30482395857) — Success on Ubuntu with configured Node 22 for commit [`d0b43a2a02523e7c7777fef49d9ab3d532da7fed`](https://github.com/Kikimor-rec/map-generator/commit/d0b43a2a02523e7c7777fef49d9ab3d532da7fed); run 52 s, job `check` 47 s.

## Phase 1 — One production generation path

**Outcome:** Product UI and worker cannot silently select three different map
architectures.
**Status:** Complete (2026-07-30); remote CI verified.

Scope:

- route production generation only through the occupancy engine;
- convert Draft, Standard, and Polish into deterministic candidate-count
  profiles over the same hard-gated selector;
- stop using `quality/pipeline.ts` as a second production generator;
- retain legacy generation only as explicit import/regression compatibility;
- serialize explicit connector representation, with ID-prefix inference only
  for discriminator-free historical input.

Gate:

- [x] the UI and worker production import graphs reach one geometry generator:
  occupancy/grid;
- [x] no user-facing or worker payload switch selects legacy or
  quality-pipeline geometry;
- [x] Draft/Standard/Polish use the exact `1/1/1/1/1`,
  `4/4/3/2/2`, and `8/8/6/4/4` candidate tables and the same
  hard-gate/Pareto selector;
- [x] ship, station, and outpost corpus fixtures call the same facade and pass
  deterministic summaries;
- [x] production `MapJSON` connectors carry an explicit representation and
  compatibility fixtures cover historical prefixed grid, arbitrary-ID
  legacy/physical, and mixed-deck input; retained quality `MapJSONCompat`
  remains compatibility/regression-only, uses no production discriminator
  unless normalized, and never enters the UI or worker;
- [x] the production boundary checker is part of `npm run check`;
- [x] tests, lint, typecheck, boundary check, and build pass locally;
- [x] remote CI passes for the pushed Phase 1 implementation commit.

**Local evidence (2026-07-30):**

- targeted Phase 1 Vitest — 5 files, 50 tests passed:

  ```text
  npx vitest run src/generators/__tests__/connectorRepresentation.test.ts src/generators/__tests__/productionProfiles.test.ts src/generators/__tests__/generationCorpus.test.ts src/workers/__tests__/generationRuntime.test.ts src/ui/panels/__tests__/generationPanelModel.test.ts --maxWorkers=2
  ```

- boundary behavior:
  `node --test scripts/__tests__/production-generation-boundary.test.mjs` —
  3 tests passed;
- production graph:
  `npm run check:generator-boundary` — 2 entry points checked,
  `production generator boundary: ok`;
- capped application suite:
  `npx vitest run --maxWorkers=2` — 34 files, 292 tests passed;
- `npm run lint` — 0 errors, 128 pre-existing warnings;
- `npm run typecheck` — passed;
- `npm run build` — passed, 536 modules transformed;
- canonical local gate: `npm run check` — passed; 34 files / 292 tests,
  lint/typecheck/boundary/build all completed.

The dedicated boundary test is a Node `node:test` file and is intentionally
excluded by the shared Vitest configuration. Raw and package-script Vitest runs
therefore use the same collection boundary. The fixture remains covered by its
3/3 direct Node run above; the canonical gate also runs the production boundary
verifier.

**Remote CI (2026-07-30):** [GitHub Actions run
#30501651989](https://github.com/Kikimor-rec/map-generator/actions/runs/30501651989)
— Success in 55 s, triggered by a push on
`codex/phase1-one-production-path`. This run verifies implementation commit
[`1acc317763fb2a76a15f2915f1cddefc79fa1e14`](https://github.com/Kikimor-rec/map-generator/commit/1acc317763fb2a76a15f2915f1cddefc79fa1e14).
A later docs-only commit or target-branch run may follow.

## Phase 2 — Canonical document and import boundary

**Outcome:** Generation, editing, persistence, validation, and output can share
one model.
**Status:** Complete (local Node 22 gate verified 2026-07-30).

Scope:

- extend the existing `src/domain/mapDocumentV2.ts`; do not create a competing
  project model;
- represent decks, rooms, routes, junctions, doors, ports, envelope, structural
  voids, pressure, layers, locks, and provenance;
- add runtime parser, pure migrations, and strict unknown-version handling;
- add `importGeneratedMap` from generator output to `MapDocumentV2`;
- remove `as any` and ID-prefix shape guessing from the canonical path;
- provide JSON round-trip fixtures for active and legacy documents.

Gate:

- active candidates and retained legacy fixtures migrate and round-trip;
- stable IDs and unknown semantic values are preserved or explicitly rejected;
- malformed import cannot replace the current document;
- pressure and exterior-hatch chains survive serialization.

**Evidence:**

- complete model and invariants: `src/domain/mapDocumentV2.ts`;
- strict runtime boundary: `src/persistence/mapDocumentParser.ts`;
- active and legacy adapters: `src/persistence/generatedMapImporter.ts`;
- canonical and legacy JSON fixtures: `src/persistence/fixtures/` and
  `src/persistence/__fixtures__/legacy/`;
- active ship, station and outpost canonical round trips plus malformed import,
  stable ID, internal/exterior interlock and compatibility coverage: 36 test
  files / 364 tests in the local Node 22 `npm run check` gate.

## Phase 3 — Atomic editor foundation

**Outcome:** A generated map can be changed without hidden partial mutations.
**Status:** Complete (local Node 22 gate verified 2026-07-30).

Scope:

- add typed command execution with `do`, `undo`, `redo`, and transactions;
- implement `ApplyGeneratedMap`, `MoveRoom`, `ResizeRoom`, attach, and detach as
  reference commands;
- introduce a dependency index from rooms/ports/doors to affected routes;
- store doors wall-locally as owner, side, and normalized offset;
- ensure view state and gesture previews are outside document history;
- consolidate on one editor store by feature slice;
- split `MapCanvas.tsx` into gesture adapters only when a migrated slice needs it.

Gate:

- one gesture creates one history transaction;
- undo restores the prior normalized document hash;
- Escape, pointer cancellation, and `noPath` restore the entire original state;
- UI code does not directly mutate canonical entities.

**Local evidence (2026-07-30):**

- typed commands, dependency index, patch-based Zustand history, detached
  previews, strict generation/open/save controllers and room transform gesture
  adapter are implemented;
- generated route endpoints remain movable unless an explicit waypoint lock is
  present; ship, station and outpost tests move an attached room and undo to the
  exact imported hash;
- `MapDocumentV2` has a detached one-way projection for the existing Pixi
  canvas, with fixed-point scaling and explicit rejection of unsupported polygon
  rooms;
- production generation apply, strict open/save/autosave, undo/redo and
  rectangular room move/resize use the canonical store; previews render through
  the detached projection and never write back to `MapProject`;
- Escape, `pointercancel`, window blur, visibility loss and tool changes discard
  active room previews; one mouseup commits one transaction;
- retained legacy autosaves open in an explicit compatibility mode where
  canonical generation is disabled rather than silently replacing legacy data;
- unsupported canonical create/delete/corridor/door/snapshot tools are disabled
  until their command slices are migrated;
- `npm run check` passes under Node 22: 43 test files / 421 tests, lint with no
  errors, typecheck, production generator boundary and build;
- independent final review found no remaining high/medium correctness issue in
  the Phase 3 production integration.

## Phase 4 — Intuitive room, corridor, and door editing

**Outcome:** Generated objects behave as users expect when dragged or reconnected.
**Status:** In progress; direct and internal locked-point eligible-room rerouting
automated and browser visual gates passed locally 2026-08-01. Remaining Phase 4
slices are below.

Scope:

- preview affected routes before room move/resize commit;
- preserve attachments by default with persistent setting and `Alt` inversion;
- snap corridor endpoints to room ports, doors, junctions, or corridor points;
- add screen-space snap radius and explicit valid/invalid target feedback;
- reroute only dirty corridors around rooms, envelope, voids, and locked geometry;
- create, select, move, retype, inspect, and delete doors;
- distinguish right-drag pan from stationary application context menu;
- remove or implement every visible context-menu action.

Gate:

- generated room move carries doors/contents and only reroutes affected paths;
- impossible routing rolls back atomically with a human-readable reason;
- door edits preserve pressure/exterior semantics;
- right-drag never opens the browser context menu;
- core flows work through canvas, inspector, keyboard, and undo.

**Direct-room rerouting automated evidence (2026-08-01):**

- focused diagnostic banner: 1 file / 8 tests passed after captured
  module-not-found and review-fix selector/fallback REDs;
- pinned ship, station and outpost generated journeys plus station resize verify
  exact dirty IDs, preview/commit equality, byte-identical unaffected routes, one
  added history entry and exact undo hash;
- the outpost pin now moves the same room north by 512 units. The superseded east
  move required forbidden exact-padding contact with its owner room; the north
  move preserves outpost coverage while rectangle/polygon tangency remains closed
  and only exact outward portal centreline is carved;
- combined Phase 4 command: 7 files / 177 tests passed under Podman Node 22 with
  `--maxWorkers=2`;
- generation viewport fit: focused RED was 3 missing-helper failures; GREEN is
  now 1 file / 21 tests after corridor/presentation REDs, 4 initial small-canvas
  failures and a 1-test pair-fallback refinement RED for 26px, 96px, invalid
  dimensions and `1e300` safe-coordinate geometry. Fit
  uses up to 48px padding and degrades to a centred 1px fitted span when needed;
- final review bounds synchronous canonical A* at 4,096 non-stale live-state
  expansions. All exact generated pins and a full-cap open route pass; an open
  4,097-expansion route returns deterministic atomic `route-no-path / obstacle`.
  Benchmark mode passed at 247.3ms (40x40 no-path), 404.5ms (80x80 no-path) and
  1.2ms (huge-span lookup). Valid routes beyond the cap may be rejected atomically;
  profiling or a worker move may justify revisiting the ceiling. Duplicate gesture
  noops retain their original `baseHash` and owned preview `nextHash`;
- full `npm run check`: 45 files / 557 tests, 0 lint errors and 126 pre-existing
  warnings, typecheck passed, 2 production generator entry points checked, and
  build passed with 637 modules transformed;
- browser verification passed at desktop `1440x900` and mobile `390x844`. The
  UI-generated `QWHJGV9K` freighter showed a two-route Cargo Bay reroute before
  mouseup, exact preview/commit hash equality, one added history entry and exact
  Undo restoration. A deterministic `corridor-edge-9 / obstacle` drag showed the
  alert and committed nothing; Escape, `pointercancel`, blur and hidden-tab paths
  restored the base drawing/history. The mobile alert was `309x52` within the
  390px viewport, and fresh mobile generation fitted 18 rooms / 26 routes inside
  the `333x607` canvas. Screenshots and JSON evidence are under
  `/tmp/opencode/maptool-phase4-visual/`; browser console/page errors were zero;
- locked internal span corpus Fix Round 1 uses only genuine production-imported
  internal records. Each journey first applies the original unlocked generated
  MapJSON, then changes only the selected canonical point's `locked` field and
  sends that document through serialize, parser and the loaded-store
  `restoreCanonicalAutosave` `ApplyGeneratedMap` transaction. MapJSON itself does
  not encode locks. No path-point or segment insertion fallback remains;
- exact success pins are `QWHJGV9K` ship/freighter `corridor-edge-0` locked at
  `(5632,5632)`, `locked-waypoint-scan-station-01` research station
  `corridor-edge-23` locked at `(22016,20992)`, and corpus mining outpost
  `corridor-edge-40` locked at `(11776,13824)`. Automatic internal geometry,
  excluding moved endpoints, changes exactly: ship adds four pinned bends;
  station adds `(21504,20992)` and `(21504,23040)`; outpost moves two bends from
  y=`14848` to y=`16896`. Preview/commit, unrelated-route identity, one gesture
  history entry and exact Undo remain covered;
- the genuine corpus ship blocked pin retains
  `path-point-corridor-edge-11-1@(8704,29184)` and returns the non-zero
  `blocked-stub` span `(8704,29184) -> (9216,31232)`, blocker
  `room-83fa7d9a`, with unchanged committed document/history;
- Fix Round 1 RED was 3 expected fixture-provenance failures after removing the
  fallback; a second endpoint-independent outpost RED pinned its exact automatic
  bends. GREEN passed 1 file / 15 tests in 3.75s. First full Podman Node 22 gate
  passed 45 files / 583 tests in 23.24s, lint with 0 errors and 126 pre-existing
  warnings, typecheck, 2 production generator entry points, and build with 637
  modules transformed in 6.15s. The docs-sensitive final gate repeated all 583
  tests in 34.52s and built 637 modules in 5.39s with the same lint/type/boundary
  result;
- locked-span browser verification passed at desktop `1440x900` and mobile
  `390x844`: preview and committed canvas were pixel-identical, the locked point
  remained byte-identical, Undo restored the exact autosave, and the blocked span
  committed nothing. Escape, `pointercancel`, blur and hidden-tab cancellation
  preserved desktop base state/history. Mobile map bounds fitted inside the
  `333x607` canvas and the `309x52` alert remained inside the viewport. Console
  and page errors were zero; evidence is under
  `/tmp/opencode/maptool-locked-waypoint-visual/`. Fix Round 1 changed automated
  test fixtures/boundaries only and did not rerun or reinterpret that browser run
  as evidence of generated MapJSON lock provenance;
- the shared deterministic ceiling remains 4,096 live expansions across all
  spans and connector pairs. Displaced locked endpoints still reject; locked
  segments, cyclic `corridorPoint` materialization/remapping, waypoint UI, and
  facility composition remain separate follow-ups.

### Roadmap amendment — bounded Facility Composition proof

On 2026-08-02, explicit product direction pulled a bounded functional-massing
proof forward as a Phase 5 prerequisite. This does not pull the full Phase 10
part-library experiment forward. The accepted design is
`docs/superpowers/specs/2026-08-02-facility-composition-v3-design.md`.

- **User hypothesis:** a facility planned from 3–7 coarse functional sections
  before hull and room placement produces more recognizable ship/station/outpost
  silhouettes and more interesting playable circulation than decorating a
  generic finished envelope.
- **First proof:** one five-section freighter with distinct crew, freight, and
  service circulation. Station/outpost production remains deferred, while the
  common schema/compiler receives representative geometry fixtures.
- **Measurement:** equal-scale 160 px silhouette review; route walkthroughs from
  ingress to critical functions; cargo/crew separation; one materially distinct
  service bypass; exact migration/compiler/Undo evidence; desktop and mobile
  browser journeys.
- **Deletion condition:** remove the section-graph generation path and retain V3
  envelope-authored compatibility if the proof does not improve silhouette
  recognition or route-choice review, or if deterministic compilation cannot
  satisfy canonical round-trip and transaction gates without hidden repair.
- **Canonical interface:** versioned `MapDocumentV3` facility authorship with
  materialized envelope, existing tactical `Route` truth, and a versioned
  `MapJSON v2` generator/import bridge.

**Slice 1B status (2026-08-12):** the repository contains the detached V3
domain, V2-to-V3 migration, strict parser dispatch, deterministic facility
compiler, fingerprint support, facility dependency queries, the independent
strict `MapJSONV2` contract, and `importGeneratedMapToV3`. Direct V2 import
preserves supplied canonical facility semantics without repair. Production
generator, worker, preview and gallery now transport only strict `map-json-v2`;
candidate/final acceptance, shared run epoch, projected retained-V2 Apply,
three corpus invariants and production boundaries are active. V1 compatibility
is detached from production.

The next exact dependency is slice 1C, which moves the editor/store/persistence
runtime from `MapDocumentV2` to V3. Later slices remain
freighter plan and validation; canonical commands; projection and rendering;
then desktop/mobile interaction evidence. Each prerequisite must pass its
focused and repository gate before the next slice depends on it.

**Slice 1B final evidence (2026-08-12):** whole-range review
`a60ff18..2d8c546` covered 88 changed files. Review fix `2d8c546` atomically
fails/deactivates malformed current worker responses and terminates their worker;
the deferred projection Minor now proves that the only shared identity is the
frozen canonical units singleton. No Critical/Important finding remains. Final
`npm run check` passed 54 files / 1,252 tests, ESLint 0 errors / 115 warnings,
both typechecks (including exactly six maintained scripts), two production
boundary roots, and a 649-module build; `git diff --check` and the 12/12 boundary
mutation suite passed. Corpus selected indexes remained ship `2`, station `1`,
outpost `2`; transport/imported-V3/semantic hashes are
`3985dfbc`/`280593d2`/`c9b8273c`,
`a5583ab0`/`d1e2fe6f`/`30aee4ac`, and
`d59c8c03`/`b33c4ddd`/`80a68516`. Production scope remains one
envelope-authored deck; this evidence makes no facility-generation/UI claim and
does not advance the V2 editor/store/persistence runtime beyond pending slice 1C.

## Phase 5 — Canonical Blueprint Editor milestone

**Outcome:** A user can generate, refine, save, and publish a credible single-deck
ship, station, or base.

Scope:

- calibrate through rooms, loops, route clarity, junction spacing, crossings,
  and functional zoning;
- preserve terminal docking airlocks and two-sided internal airlocks;
- strengthen archetype/subtype silhouette grammar and controlled asymmetry;
- unify diagonal hull geometry across rendering and hit testing;
- compose hull field, structure, exterior, grid, rooms, routes, doors, and labels;
- add renderer-neutral scene plus full-map SVG and deterministic raster output;
- show equal-scale candidate previews and human-readable selection reasons.

Gate:

- ship, station, and outpost complete the same end-to-end flow:
  `generate → import → move room → undo → save/load → SVG`;
- no ambiguous adjacency, unresolved exterior hatch, invalid pressure chain,
  room/void collision, or untyped crossing remains;
- gold-set review confirms recognizable archetypes and readable entrances;
- export is independent from viewport pan and zoom.

This is the first milestone suitable for structured external user testing.

## Phase 6 — Mixed-initiative regeneration

**Outcome:** Users preserve good decisions and regenerate only what they intend.

Scope:

- locks for geometry, content, connections, routes, hull, and style;
- stable provenance and generation-stage change scopes;
- partial regeneration over an explicit region or dependency set;
- preserved/changed/removed/added diff preview;
- conflict diagnostics that suggest which constraint prevents a solution.

Gate:

- locked entities remain byte-identical;
- unaffected entities retain IDs and normalized hashes;
- partial reroll remains deterministic for the same child seed;
- application is one atomic command and all global validity gates still pass.

## Phase 7 — Persistence and publication

**Outcome:** Projects survive browser failures and can be shared or printed
reliably.

Scope:

- transactional autosave with multiple revisions, checksums, and recovery UI;
- import summary and open-as-copy workflow;
- project library only after revision storage is stable;
- publication PNG/WebP and printer profiles;
- multi-page PDF only after SVG pagination requirements are proven;
- share snapshot that never overwrites the local draft without confirmation.

Gate:

- corrupt recovery data cannot replace the last valid revision;
- save/load/export preserve the canonical document hash where appropriate;
- print and monochrome profiles retain door and layer meaning.

## Phase 8 — Multi-deck, content, and GM workflow

**Outcome:** Larger facilities become playable game artifacts rather than bare
single-deck diagrams.

Scope:

- stable lifts, ladders, stairs, and shafts across decks;
- structural alignment and optional ghost-deck view;
- room landmarks and semantic furnishing;
- hazards, objectives, secrets, notes, and GM/player visibility;
- layer hide/lock/solo and room directory/navigation.

Gate:

- vertical connectors agree across deck documents;
- player export contains no hidden GM child data;
- critical room types remain recognizable without their labels.

## Phase 9 — Semantic VTT delivery

**Outcome:** The blueprint becomes a ready-to-use VTT scene.

Scope:

- Universal VTT walls, doors, windows, grid, and lights;
- independent consumer fixture for round-trip verification;
- Foundry adapter only after Universal VTT semantics are stable;
- platform-specific notes and visibility as adapters, not canonical fields.

Gate:

- wall and door IDs match the published visual map;
- an independent consumer imports the fixture without manual geometry repair;
- Foundry scene creation does not change canonical geometry.

## Phase 10 — Experiments

Run as bounded spikes after the Canonical Blueprint Editor:

- modular hull composition and automatic function-to-hull proposals;
- linked overview/tactical representations;
- pressure simulation and infrastructure networks;
- advanced room geometry;
- diversity/novelty optimization;
- community library, collaboration, and language assistance.

Each spike must state a user hypothesis, measurement, deletion condition, and
which canonical interface it uses.

## Operating model

Permanent roles:

- **Integrator:** owns one vertical slice, canonical contracts, merge order, and
  final evidence.
- **Invariant reviewer:** independently checks topology, pressure, locks,
  history, determinism, and migration safety.
- **UX/TTRPG reviewer:** runs real browser journeys and evaluates readability,
  accessibility, and game usefulness.

Specialists are temporary and receive:

- owned paths;
- read-only paths;
- invariants that must not change;
- exact acceptance evidence;
- required reviewer.

Working cycle:

```text
accepted slice
  -> failing acceptance test
  -> smallest implementation
  -> invariant review
  -> browser journey
  -> evidence-linked status update
  -> commit
```

## Documentation governance

- `PRODUCT_VISION.md`: all desired capabilities; no implementation status.
- `EXECUTION_ROADMAP.md`: authoritative order, gates, and current phase.
- `EDITOR_UX_BACKLOG.md`: detailed editor scenarios and status evidence.
- `docs/superpowers/specs/`: approved design decisions.
- `docs/superpowers/plans/`: executable task plans.
- `docs/research/`: sources, screenshots, and extracted principles.
- ADRs: difficult-to-reverse architecture choices only.

Existing broad plans remain historical inputs until reconciled. When they
conflict, this roadmap and an accepted ADR take precedence.

## Current focus

**Completed:** Phase 0 — Ground truth and guardrails (verified by Ubuntu/Node 22 CI).
**Completed:** Phase 1 — One production generation path (verified by remote CI
for implementation commit `1acc317`).
**Completed:** Phase 2 — Canonical document and import boundary (local Node 22
gate: 36 files / 364 tests).
**Completed:** Phase 3 — Atomic editor foundation (local Node 22 gate: 43 files /
421 tests).
**In progress:** Phase 4 — Direct eligible-room rerouting has passed its local
automated and browser visual gates.
**Next:** Locked-span and corridor-point follow-ups, then endpoint-editing and
door-editing slices.
**First external testing target:** Phase 5 — Canonical Blueprint Editor.

**Slice 1B post-handoff closure (2026-08-15):** a direct mutation RED proved
that `rankGridCandidates()` replacement records were the remaining mutable
boundary. The minimal fix freezes each detached Pareto-ranked record while
leaving inputs unfrozen and unchanged. Focused tests passed 20/20, independent
scoped review reported no findings, and `npm run check` passed 54 files / 1,256
tests, 0 lint errors / 115 pre-existing warnings, both typechecks, both
production boundary roots, and the 649-module build. `git diff --check` passed.
