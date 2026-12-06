# OpenCode Handoff: MapJSON V2 Production Cutover

## Repository And Branch State

- Repository: `/var/mnt/bazzite-data/repo/maptool`
- Active implementation worktree:
  `/var/mnt/bazzite-data/repo/maptool/.worktrees/map-json-v2-production-cutover`
- Branch: `feature/map-json-v2-production-cutover`
- Merge base: `a60ff18`
- Current implementation HEAD before this handoff file: `6edde06`
- Do not continue this work in the main checkout by accident. The complete
  cutover and its review fixes live in the worktree above.
- The branch has not been merged or pushed by this OpenCode session.
- `.superpowers/` is intentionally gitignored and contains the detailed SDD
  ledger, task briefs, reports, and review packages.

## Original Goal

The product goal is a browser-based 2D sci-fi blueprint editor that can generate
and edit credible ships, stations, and outposts for TTRPG use. The immediate goal
of these sessions was narrower: complete slice 1B of Facility Composition V3 by
making strict `MapJSONV2` the only newly generated production transport across
the generator, worker, preview, gallery, and Apply flow, without prematurely
moving the editor/store/persistence runtime off `MapDocumentV2`.

The accepted plan is:

- `docs/superpowers/specs/2026-08-03-map-json-v2-production-cutover-design.md`
- `docs/superpowers/plans/2026-08-03-map-json-v2-production-cutover.md`

The approval commit is `a60ff18`. Do not modify the accepted design or plan just
to make an implementation discrepancy disappear.

## Decisions Made

### Production transport and runtime boundary

- Production now authors strict `MapJSONV2` version `2.0.0` in fixed-point units
  `{ kind: 'fixed-point-grid', unitsPerCell: 1024 }`.
- Production remains one `envelope-authored` deck. Multi-deck generation and
  section-graph facility generation were explicitly not claimed.
- Editor/store/persistence remain `MapDocumentV2`. Accepted V3 output is
  reversibly projected once to a retained V2 Apply document. Full V3 editor
  runtime adoption is slice 1C.
- V1 remains only in detached compatibility, historical import, and corpus
  comparison paths. No production fallback to V1 is allowed.

Why: this preserves a reversible production cutover while preventing generator,
worker, and UI paths from silently selecting different transport architectures.

### Immutable generation and acceptance

- Generation captures one detached, deeply frozen materialization snapshot.
  Geometry, metrics, V1 corpus compatibility output, and V2 output derive from
  that exact snapshot.
- Every candidate is strict-accepted before ranking. The finalized payload is
  rebuilt and strict-accepted again before return.
- Acceptance sessions bind payload identity to its accepted V3 document through
  a private `WeakMap`. Clones and foreign identities are rejected.
- Preview/gallery retain one frozen `{ payload, document, applyDocument }`
  triple. Apply does not re-import or re-project.

Why: ranking, preview, Apply, corpus evidence, and persistence must refer to the
same accepted bytes rather than structurally equal reconstructions.

### Route and pressure semantics

- Generated room endpoints remain `roomPort` anchors. Doors carry reciprocal
  `routeIds`; they are not substituted as route anchors.
- Endpoint ownership, canonical route direction, closed-route rotation,
  ownership tie-breaks, point/segment IDs, and linked route references are
  deterministic.
- Pressure topology is V2 in production transport. Compartment/interlock/door
  references are fail-closed and validated bidirectionally.
- One total architecture layer contains each generated entity exactly once in
  fixed entity-kind order.

### Lifecycle and trust boundaries

- Worker COMPLETE is V2-only and parsed from `unknown` with exact own-key sets.
  COMPLETE `map` remains opaque until main-thread V2 acceptance.
- One epoch/state machine governs worker starts, gallery starts, stale callbacks,
  cancellation, close, unmount, acceptance, and Apply authorization.
- Apply mutates the editor only after state-machine authorization and commits one
  retained V2 transaction.
- New same-mode runs clear old accepted preview/gallery identities. A failed
  rerun cannot make stale output actionable.
- Malformed current worker responses fail/deactivate atomically and terminate the
  worker; malformed stale responses are ignored before parsing.

### Corpus policy

- Same-selected-materialization semantic parity between strict V2 and detached
  V1 compatibility output is mandatory.
- We chose to preserve the parity gate by adapting the corpus-only V1 mirror to
  strict V2 topology. We did not weaken V2 or approve unexplained topology drift.
- Strict V2 omits three zero-area closed backtracks in the outpost fixture, so
  its route count is 44.
- Current approved corpus pins:

| Case | Selected | V2 transport | Imported V3 | Semantic |
| --- | ---: | --- | --- | --- |
| `ship-courier-xs` | 2 | `3985dfbc` | `280593d2` | `c9b8273c` |
| `station-research-xs` | 1 | `a5583ab0` | `d1e2fe6f` | `30aee4ac` |
| `outpost-mining-xs` | 2 | `d59c8c03` | `b33c4ddd` | `80a68516` |

### Boundary enforcement

- The production boundary scanner now uses TypeScript AST/import-graph checks,
  exact resolved modules, shortest chains, TS/TSX runtime scope, test/helper
  exclusions, generator-to-persistence rejection, and symbol-aware named factory
  provenance.
- Lexical shadowing of required factory imports is rejected.
- Missing or unreadable configured runtime roots fail closed.
- Exactly six maintained scripts compile through the installed TypeScript API.

## Approaches Rejected

- **Keep production on `map-json-v1`:** rejected because slice 1B specifically
  establishes V2 as the only newly generated transport.
- **Add a production V1 fallback:** rejected because malformed or unsupported V2
  must fail closed rather than silently switch architectures.
- **Move editor/store to V3 in the same slice:** rejected because this would
  combine slice 1B and 1C and remove the reversible checkpoint.
- **Re-import or re-project during Apply:** rejected because it breaks identity
  pairing and allows preview bytes to differ from applied bytes.
- **Convert route endpoints from `roomPort` to `door`:** briefly implemented as a
  validator workaround, then rejected. The validator was corrected to support
  room-port anchors plus reciprocal door route IDs.
- **Update old corpus hashes after the Task 1 metric regression:** rejected. Root
  cause was `averageCorridorTurns` being computed from raw graph paths instead of
  finalized V1 connector paths; the metric path was fixed and approved pins were
  restored.
- **Accept `parity: false` for V1/V2 corpus comparison:** rejected. Exact parity
  is an accepted invariant; the detached compatibility mirror was corrected.
- **Approve V2 topology differences by revising the design during Task 10:**
  rejected. The accepted parity requirement governed.
- **Rely on source-text boundary checks or factory name matching:** rejected
  because comments, barrels, transitive imports, and lexical shadowing can bypass
  them.
- **Allow stale preview Apply after reruns or failures:** rejected; accepted
  identities are invalidated on every new run.
- **Claim complete object-graph identity separation for canonical units:**
  rejected as inaccurate. V2 and V3 intentionally share one frozen units
  singleton; tests explicitly permit only that singleton and require all other
  identities to be detached.

## Current Implementation State

Slice 1B is functionally implemented and full repository gates pass. Production
generation, worker transport, preview/gallery acceptance, and Apply now use the
strict V2 path. Documentation records slice 1B as complete and slice 1C as
pending.

Important chronology:

- `1e4bd53`: atomic production activation.
- `462795d`: Apply authorization, stale parsing, cleanup, and candidate contract
  hardening.
- `1b64fe2`: same-mode reruns invalidate accepted state.
- `2d8c546`: malformed current worker responses fail atomically.
- `c219107`: production evidence documentation.
- `6edde06`: candidate selection evidence/result freezing and active output
  contract rewrite.
- Current uncommitted post-handoff patch: direct ranking records are frozen and
  covered by a strict RED/GREEN mutation test; no commit was created because the
  user did not request one.

The SDD ledger is:
`.superpowers/sdd/2026-08-03-map-json-v2-production-cutover/progress.md`.

The later blocker found after `6edde06` has now been resolved in the working
tree and independently re-reviewed. The current working-tree evidence below,
not the earlier Task 11 report alone, governs readiness.

## Main Files And Components Changed

This cutover touched roughly 88 files. These are the load-bearing areas, not a
complete diff listing.

### Generator and writers

- `src/generators/gridGenerator/occupancyMaterialization.ts`
  - Detached/frozen snapshot and exact generation identity.
- `src/generators/gridGenerator/mapJsonV2Writer.ts`
  - Static entities, routes, IDs, pressure V2, total layer, and root output.
- `src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts`
  - Detached V1 compatibility/corpus output only.
- `src/generators/gridGenerator/candidateSelector.ts`
  - Candidate/final acceptance, hard gates, ranking, frozen result evidence.
- `src/generators/gridGenerator/occupancyGenerator.ts`
- `src/generators/generator.ts`
- `src/generators/index.ts`
- `src/generators/gridGenerator/index.ts`
- `src/generators/gridGenerator/metrics.ts`
- `src/generators/gridGenerator/corridorGraph.ts`
- `src/generators/gridGenerator/pressureTopology.ts`
- Deleted `src/generators/gridGenerator/convert.ts`.

### Persistence and domain boundaries

- `src/persistence/generatedMapV2Acceptance.ts`
- `src/persistence/generatedMapImportDiagnostic.ts`
- `src/persistence/generatedMapV3Importer.ts`
- `src/persistence/mapDocumentV2Persistence.ts`
- `src/persistence/mapDocumentParser.ts`
- `src/domain/mapDocumentProjection.ts`
- `src/domain/mapDocumentV2.ts`

### Worker, panel, and editor Apply

- `src/workers/generationProtocol.ts`
- `src/workers/generationRuntime.ts`
- `src/workers/generation.worker.ts`
- `src/ui/panels/generationPanelModel.ts`
- `src/ui/panels/GenerationPanel.tsx`
- `src/store/editorDocumentController.ts`
- `src/store/editorStore.ts`
- `src/store/EditorContext.tsx`
- `src/testing/productionGenerationDependencies.ts`

### Corpus, boundaries, scripts, and compile contracts

- `src/testing/generationCorpus.ts`
- `src/generators/__tests__/generationCorpus.test.ts`
- `scripts/lib/production-generation-boundary.mjs`
- `scripts/verify-production-generation-boundary.mjs`
- `scripts/__tests__/production-generation-boundary.test.mjs`
- `scripts/typecheck-maintained-scripts.mjs`
- `scripts/maintained-script-globals.d.ts`
- `src/type-tests/productionGenerationContracts.ts`
- `package.json`
- Six maintained scripts under `scripts/` were migrated to required V2
  dependencies/signatures.
- Deleted obsolete root `test-generation.ts`.

### Status and architecture documentation

- `docs/TECHNICAL_SPECIFICATION.md`
- `docs/DEVELOPMENT_PLAN.md`
- `docs/EXECUTION_ROADMAP.md`
- `docs/architecture/ACTIVE_GENERATOR_ADR.md`
- `docs/generator/01_generation_pipeline.md`
- `docs/generator/11_output_json_contract.md`

## Completed Handoff Blocker

The final scoped review after `6edde06` found mutable records returned directly
by `rankGridCandidates()`. The working-tree fix is complete:

1. A direct mutation test was added first and failed because the returned record
   was not frozen (1 failed, 19 passed).
2. `assignParetoRanks()` now freezes each detached replacement evaluation.
3. The test proves returned-record mutation is rejected while input candidates
   and their retained map payloads remain detached, unfrozen, and unchanged.
4. Focused verification passed 20/20 tests.
5. An independent scoped reviewer returned Spec PASS and Code quality APPROVED,
   with no Critical, Important, or Minor findings.
6. Full repository verification passed as recorded below.

### Planned later slices, not blockers for slice 1B

- Slice 1C: move editor/store/persistence runtime to `MapDocumentV3` and remove
  the temporary V3-to-V2 projection boundary.
- Section-graph/freighter facility generation.
- Facility section/connection commands.
- Facility projection, canvas rendering, and desktop/mobile interactions.
- Multi-deck production generation.

## Known Problems And Limitations

- No known merge-blocking correctness issue remains after the independent
  scoped review of the direct-ranking immutability fix.
- ESLint currently reports 115 warning-level findings and zero errors.
- Vite reports the existing stale Browserslist database notice and large chunk
  warning.
- Gallery generation remains synchronous on the main thread by accepted design.
- Production authors one envelope-authored deck only.
- Editor/store/persistence are still V2; do not document or code as though V3
  runtime cutover is complete.
- V1 compatibility remains intentionally available for historical import and
  detached corpus comparison. Do not remove it indiscriminately.

## Tests Already Performed

The branch has repeatedly passed focused RED/GREEN suites and independent task
reviews. The latest working-tree verification after the handoff fix is:

- Focused selector RED: 1 failed / 19 passed for the intended unfrozen-record
  assertion before the production change.
- Focused selector GREEN: 20/20 passed.
- Boundary mutation tests: 12/12 passed.
- Full `npm run check`: 54 files / 1,256 tests passed.
- ESLint: 0 errors / 115 warnings.
- Application typecheck: passed.
- Maintained-script typecheck for exactly six roots: passed.
- Active production boundary for both roots: passed.
- Vite build: 649 modules transformed, passed.
- `git diff --check`: passed.
- Corpus selected indexes and all three V2/imported/semantic hashes matched the
  values recorded above.
- Independent scoped review: Spec PASS, Code quality APPROVED, no findings.

## Recommended Next Steps

1. Inspect and stage the working-tree source/test/docs changes intentionally.
2. Commit only if requested; the current session intentionally made no commit.
3. Use the branch-finishing workflow to choose merge, PR, or leave the branch
   intact. Do not merge or push without explicit user instruction.

## User Preferences And Constraints

- The user asked agents to proceed autonomously, use subagents as usual, and
  solve routine decisions without repeatedly asking.
- Use fresh implementer/reviewer agents for substantial tasks and independent
  review gates.
- Follow `AGENTS.md`: docs first, plan plus test plan, small patch, verification,
  and docs synchronized with code.
- Use TDD for behavior changes: observe a relevant RED before production edits.
- Use systematic debugging for any unexpected failure; do not update pins or
  weaken invariants before identifying root cause.
- Prefer minimal, exact changes. Do not add backward compatibility without a
  concrete persisted/external need.
- Never revert unrelated user/agent changes in a dirty worktree.
- Use `apply_patch` for manual file edits.
- Do not commit, push, merge, amend, or create a PR unless explicitly requested,
  except where an accepted execution plan already called for task commits. The
  current handoff file itself is intentionally uncommitted unless the user asks.
- Keep production V1 isolation and slice boundaries honest in docs.

## Commands

Run commands from:

```bash
/var/mnt/bazzite-data/repo/maptool/.worktrees/map-json-v2-production-cutover
```

Install dependencies if needed:

```bash
npm install
```

Development server:

```bash
npm run dev
```

Focused selector test for the immediate blocker:

```bash
npx vitest run src/generators/gridGenerator/__tests__/candidateSelector.test.ts --maxWorkers=2
```

All tests:

```bash
npm test
```

Typechecks:

```bash
npm run typecheck
npm run typecheck:scripts
```

Production boundary and its mutation suite:

```bash
npm run check:generator-boundary
node --test scripts/__tests__/production-generation-boundary.test.mjs
```

Lint and build:

```bash
npm run lint
npm run build
```

Canonical full gate:

```bash
npm run check
```

Diff and branch state:

```bash
git diff --check
git status --short --branch
git log --oneline -30
```

## Recovery Artifacts

If conversational context is lost, trust these files and Git history:

- `.superpowers/sdd/2026-08-03-map-json-v2-production-cutover/progress.md`
- `.superpowers/sdd/2026-08-03-map-json-v2-production-cutover/task-10-report.md`
- `.superpowers/sdd/2026-08-03-map-json-v2-production-cutover/task-11-report.md`
- `.superpowers/sdd/2026-08-15-rank-grid-candidates-freeze/progress.md`
- `.superpowers/sdd/2026-08-15-rank-grid-candidates-freeze/task-1-report.md`
- `docs/superpowers/plans/2026-08-03-map-json-v2-production-cutover.md`
- `docs/superpowers/specs/2026-08-03-map-json-v2-production-cutover-design.md`
- Git range `a60ff18..6edde06`

The latest review result and working-tree diff, not the earlier Task 11 report
alone, govern current merge readiness. Direct ranking records are now immutable;
the patch is verified and review-clean but remains uncommitted.

## Release work started — 2026-09-27

The user approved the product audit and requested a release plan plus immediate implementation. Continue with `docs/superpowers/plans/2026-09-27-generator-editor-release.md`; it supersedes the old "Recommended Next Steps" integration suggestion for current work. No commit/push/merge was requested. Preserve the original candidate-ranking patch.

The first patch repairs room-label/door-decoration hit testing and adds transactional room name/type editing (`UpdateRoomDetails`, `CanonicalRoomProperties`). Browser evidence: label click opens the inspector, Apply changes name/type together, one Undo restores both, Redo restores both, Escape discards a draft, blank name disables Apply, native select arrows work, and reload restores the committed name/type. Width/height are now shown in canonical cells.

A resize attempt on the restored `AUDIT-OUTPOST-20260927` map (top Docking Bay, renamed in the test) was rejected with `route-55668942-0 / blocked-stub`; dimensions remained 2×2. Do not claim general generated-room transforms are accepted. Full release and manual file Open/whole-map export acceptance remain pending.

Проверка 2026-09-27: `npm run check` в активном worktree завершилась exit 0. Test Files  56 passed (56); Tests  1266 passed (1266); Duration  53.24s (transform 3.06s, setup 0ms, import 11.15s, tests 82.14s, environment 10ms). Lint: 0 errors / 115 прежних warnings; application и script typecheck, production boundary (2 entry points), build прошли. Build сохранил предупреждения о размере chunk и устаревшей Browserslist-базе. Финальный `git diff --check` также обязателен перед передачей.


## Working prototype checkpoint — 2026-09-27

This checkpoint supersedes the limited first-patch status above. The active worktree remains `.worktrees/map-json-v2-production-cutover`; all changes are uncommitted. Preserve the earlier candidate-ranking fix. No commit/push/merge/deployment was requested.

Start with `docs/qa/prototype/README.md` for run instructions, verified browser journeys, fixtures and limitations, and `docs/superpowers/plans/2026-09-27-generator-editor-release.md` for the remaining release scope. Built preview is served at `http://127.0.0.1:5180/` using `npm run preview -- --host 127.0.0.1 --port 5180 --strictPort` (build first after source changes).

Implemented canonical room/route/door authoring, atomic deletion/history, editable room geometry and properties, route width/detour/segment controls, door wall/type/position, attached room rerouting, New/Open, Save, whole-deck SVG/PNG and Fit, generation thumbnails/gallery, readable numbered room labels and a selectable Rooms list. Legacy no-op tools are hidden. The React/Pixi stack and MapDocumentV2 schema are retained.

Linked generated corridor-point routes now repair endpoint cycles, preserve reciprocal references and respect connections locks. Interior remaps that cannot preserve exact attachment semantics reject the entire edit. The original AUDIT-OUTPOST blocked-stub case remains correctly rejected because corridor width cannot fit its shortened wall. Browser acceptance on the trading station verifies Medical Bay height 4→5 and y9→10, Undo/Redo, 28 routes retained, and autosave reload.

Unreadable autosaves are backed up to a UUID recovery key before blank fallback. Backup failure blocks initialization and exposes the original source for copying; the recovery download wraps it as JSON `{source: string}` to preserve invalid UTF-16. Pagehide flush and visible storage errors are implemented. Independent critical review of data/reference integrity and recovery passed.

Final verification: `npm run check` exit 0, 60 files / 1298 tests, lint 0 errors / 115 existing warnings, app and script typechecks, generator boundary (2 entry points), production build. `git diff --check` passed. Browser checks ran against the final built bundle; 800×600 Properties toggle and modal Escape passed. Native download receipt in the OS folder is not established by the in-app browser; supported JSON Open, serialize/parse equality and SVG output are verified separately. Large chunk and old Browserslist warnings remain.

Do not describe this as final visual-release acceptance. Remaining work includes composition quality, direct corridor-handle dragging/endpoint reattachment, annotations, furniture and broader release acceptance. See the report for exact scope rather than treating all release-plan checkboxes as complete.


## Corridor editing continuation — 2026-09-27

The prototype on port 5180 now includes direct interior-segment dragging and keyboard nudging, plus start/end reconnection through a room/wall selector. New UI modules: `CanonicalRouteHandles.tsx`, `routeSegmentGesture.ts`, `routeEndpointEditing.ts`, and their tests. `MapCanvas.tsx` mounts isolated DOM handles above Pixi; `CanonicalConnectionProperties.tsx` exposes endpoint controls. Handles retain a fixed screen size; short segments hide until zoomed in to prevent overlap.

Domain changes in `editorCommands.ts`: manual paths retain exact existing corridor-point attachments by remapping references; moved/ambiguous branch anchors reject atomically. AttachRouteEndpoint now uses canonical orthogonal routing. Legacy fallback is restricted to truly sub-lattice deck envelopes, not short route bounds, preventing an obstacle bypass. Existing current midpoint door anchors take precedence over coincident generic ports. Domain and UI critical re-reviews passed after these regressions were fixed.

Browser acceptance used a separate test origin 5181 without replacing the user's map on 5180. The demo exercised direct drag, keyboard nudge, Undo/Redo, rejected outside-hull drag with no extra history, and Bridge→Engineering to Bridge→Laboratory reconnection with a new standard door. Final built-bundle station `PROTOTYPE-STATION-20260927::0q9npho`: add detour to left vertical branch, drag middle segment two cells, Undo/Redo exact position, 28 corridors retained. Screenshot: `docs/qa/prototype/corridor-handles.jpg`.

Final source gate: `npm run check` exit 0 — 62 files / 1313 tests; lint 0 errors / 115 existing warnings; both typechecks, production generator boundary and build passed. `git diff --check` passed. New source is served by the existing preview on 5180; refreshing a page loads it. No commit/push/merge/deploy. Remaining release work: annotations, composition/readability refinement and broader file/download acceptance; furniture remains later. Existing impossible geometry and displaced branch-anchor constraints still apply.

## Programmed room sizing continuation — 2026-09-27

Changes: `functionalRoomPlacement.ts` now balances programmed area with functional location and exposes deterministic one-pass usable-slot selection. `occupancyMaterialization.ts` offers each room's own footprint/rotation plus compact fallbacks, reserves exterior entries, rejects unreachable candidate bays before carving, caches nearest anchors and filters unavailable/foreign-size slots. Same inputs can select new geometry; transport/persisted formats and engine are unchanged.

Five old strict payloads under `src/testing/fixtures/generated-editor/` preserve geometry-specific editor regression coverage; current corpus pins were updated only after strict acceptance and V2/V1 semantic parity. Door export test now matches port IDs rather than indices after canonical sorting. No assertions, hard gates or timeouts were relaxed.

Final gate: `npm run check` exit 0 (62 files / 1318 tests, lint 0 errors / 115 existing warnings, both typechecks, boundary, build); `git diff --check` passed. Built assets: `index-BN-YHUN3.js` and `generation.worker-DwBcCN2x.js`. Three before/after SVG comparisons plus precise metrics: `docs/qa/prototype/composition/README.md`.

Native browser on separate port 5181: generated trading station `PROTOTYPE-STATION-20260927` → `::0qjnb6n`, 8 rooms / 27 corridors; Apply; rename Engineering Bay, move X=22→21, width=6→5, Undo/Redo, reload retained changes. Height=2→3 rejected with blocked-doorway explanation; cancellation allowed the successful edit. No console errors. Final images: `composition/outpost-comparison.jpg`, `composition/station-editing.jpg`. Main preview remains 5180 serving new dist, user's map preserved; test tabs/servers closed.

Do not call visual release complete: large unused hull regions remain, outpost still has many junctions, transit-room sizing remains separate, some desired room sizes cannot fit. Two corpus ships now warn LOW_ROUTE_REDUNDANCY but all rooms remain reachable. Next composition work should align hull and room-program budgets and improve alternate routes; annotations/furniture/full file-download acceptance remain in the release plan. All work is still uncommitted; no push/merge/deploy.


## Program-sized hulls and resize repair — 2026-09-27

`roomProgramHull.ts` derives a bounded ship/station canvas from actual seeded hull capacity and room program. `occupancyMaterialization.ts` tries it once and retains it only with every programmed room, >=80% programmed floor area, complete access, valid structure/pressure and alternate routes when requested. Otherwise it uses the original tier dimensions/seed. Outpost modules are unchanged. Exterior rooms now require a real hatch face before carving, fixing both rejected Standard candidates of PROTOTYPE-OUTPOST-20260927 / research / lg. Pressure validation is unchanged.

12 fixed master requests: all strict V2 acceptance, 100% room connectivity, no isolated rooms, structure/pressure pass. Small prototype ship room coverage 16.5%→31.2%; station 9.9%→26.3%. Standard may choose different child seeds. Medium ship intentionally retains original dimensions to preserve alternatives. Outposts still omit tertiary rooms: MD now picks 14/21 with better alternate routes; the old candidate remains valid at 18/22, all primary/exterior are retained. See `docs/qa/prototype/density/README.md` and the before/after SVG gallery for all results and limitations. Four corpus inputs retain V2/V1 semantic parity; pins updated; old editor fixtures unchanged.

Browser acceptance at 5181 caught a newly fractional port coordinate when Engineering Bay of station `::0r3mikl` shrank 6→5. `editorCommands.ts` repairs only newly fractional proportional port positions: preserve the old integer coordinate along the wall when still inside it, otherwise snap to 512U for attached ports (1U unattached) and run unchanged strict routing. Door anchor stays (6144, 12800), offset 0.7; existing integer positions and MoveRoom semantics stay unchanged. Regression verifies doors/reciprocity and exact Undo/Redo hashes. Native browser: Generate→Apply, rename, height 6→5, Undo/Redo, reload retained 12 rooms / 29 routes and height 5; console errors 0. Test origin was separate from user 5180; screenshot `density/station-resize.jpg`.

Final `npm run check` exit 0: 64 files / 1322 tests; lint 0 errors / 115 existing warnings; both typechecks, boundary 2 entry points, build 660 modules. The successful rerun used CPU affinity after four timeouts under host load; assertions/timeouts unchanged. Bundle `index-DASwE-Ab.js`, worker `generation.worker-C5ptjHJ-.js`. `git diff --check` passed. Preview 5180 serves the new dist; refresh to load it. No commit/push/merge/deploy. Test servers ended.

Next: simplify outpost junctions/diagonal module links and improve selection against missing tertiary program rooms; broaden generation→editing coverage beyond the control set. Annotations, furniture, full native file/download acceptance and final visual acceptance remain open. Do not call the entire release complete.

## Continuation: readable outposts — 2026-09-27

- Clustered hull links use one-bend orthogonal centerlines; satellite loops choose the outer elbow. Graph extraction and pressure gates unchanged.
- Internal plannedRoomIds flow through materialization → writer result → selector. Passing maps maximize retained program fraction before existing Pareto/score/index ordering. No persisted schema change; INCOMPLETE_ROOM_PROGRAM is an existing-shape reason code surfaced in preview.
- Same 12 requests: strict acceptance passed; ship/station SVGs byte-identical. Outpost S/M/L rooms 13/13, 21/22, 24/24; clustered pairs 19/31/4. MD misses one tertiary storage; LG has fewer alternate paths.
- Corpus V2/V1 semantic parity true for four cases; only mining outpost pins updated (index1, cbcb81fc/dea98970/96a5b0e3). Retained editor fixtures unchanged.
- Browser separate origin5181: MD ::17nd7x3 21 rooms/55 routes; room07 rename and height3→2, Undo/Redo, reload restore; preview warning visible, console errors0. Test tabs/server closed. User5180 untouched and serves index-CAuBDbaK.js after build.
- npm run check exit0: 64 files/1325 tests, lint0 errors/115 existing warnings, both typechecks, boundary2 entrypoints, build660modules. CPU affinity used; no timeout changes.
- Report: docs/qa/prototype/outposts/README.md, before/after JSON/SVG and browser screenshots. Remaining: tight medium-outpost junctions, narrow-room labels, annotations/furniture, full release browser/file acceptance. No commit/push/merge performed.


## Continuation: room labels and residual outpost junctions — 2026-09-27

- Shared roomLabelLayout wraps whole words; narrow rooms retain the room-list number.
  Pixi checks actual text bounds. SVG/PNG include a full room key; mapBounds separates
  Fit from exported page bounds. Preview/gallery omit the key. No persisted schema change.
- Outpost loop links retain the outer elbow unless it contains >=3 consecutive
  parallel adjacent unit edges. Then compare two elbows and up to four bounded
  two-bend doglegs, ordering by overlap/parallel edges/length. Primary links retain
  one bend. Graph extraction and pressure gates are unchanged.
- All12 control requests pass strict acceptance,100% connectivity,zero isolated rooms,
  structure and pressure. S/M/L outposts:11/11,21/21,24/24 rooms; clustered pairs2/11/4
  from19/31/4. S selected a smaller complete program (was13/13); alternate-pair rates
  S/M/L=17/100/7%. Ship/station seeds,geometry,metrics unchanged; SVGs have new labels.
- Four corpus cases retain V2/V1 semantic parity; only mining outpost pins changed:
  selectedIndex2, document5d02e11b, transportd317cd5c, importedc8d5d455, semantic187483ce.
  Frozen editor fixtures unchanged.
- Native browser at separate dev5181 generated research MD ::187cfb1,21rooms/46routes.
  Apply/Fit42%; SVG21labels,zero out-of-room bounds,key within page. A room corner on
  a courtyard boundary caused width5→4 rejection. editorCommands room placement now
  permits boundary contact while forbidding hole interiors/crossings; raster rule
  remains unchanged. Regression covers1U crossing,interior,matching/enclosing hole.
  Browser rename «Связь — QA» plus width5→4,atomic Undo/Redo,reload passed; errors0.
- Full npm run check exit0:65files/1331tests; lint0errors/115existing warnings;
  both typechecks,boundary2entrypoints,build661modules. Affinity6CPUs,unchanged timeouts.
  git diff --check passed. Existing preview5180 serves index-D-OLz26w.js and
  index-PvdYtXyJ.css HTTP200; worker generation.worker-CVYPSLgO.js. User map untouched;
  temporary tabs and dev5181 closed. All work remains uncommitted; no push/merge/deploy.
- Evidence and limitations: docs/qa/prototype/readability/README.md,12before/after
  SVGs+JSON,editor screenshots.11clustered pairs remain onMD; small/large alternatives
  remain limited. Next: annotations and complete native file/download acceptance;
  final composition,furniture,visual release acceptance still open.

## Safe Open and JSON backup — 2026-10-02

Continue in `.worktrees/map-json-v2-production-cutover`, preserving all previous
uncommitted work. New files: `OpenMapDialog.tsx`, `mapFileImport.ts` and its tests;
`TopBar.tsx` integrates explicit preview/confirmation and retained download links.
Import validates schema and canvas support before replacement, checks the 16 MiB
limit before reading, ignores superseded reads and computes Fit before baseline
load. Cancel/error preserve map/history. Save exposes the exact serialized payload
as selectable JSON; no schema/dependency changes. Read-only review found no defects.

Browser file chooser preview of the on-disk demo, Cancel→Undo/Redo and malformed
paste rejection passed. Save→Copy JSON→New→Paste→Preview→Open→Save restored 21 rooms /
46 routes; payloads matched exactly. Room 07 `Связь — файловая проверка` retained
x15/y17/w4/h2. Retained payloads are byte-identical; screenshots and exact evidence:
`docs/qa/prototype/files/README.md`.

Native OS download receipt remains unverified: in-app download events did not
arrive and blob navigation was blocked. Subsequent reload/focus/export smoke could
not reconnect through the browser although shell/host HTTP returned 200. Do not
claim native file cycle, final-build browser acceptance or those extra checks
passed. The original tab and a blank retry tab could not be explicitly closed
because browser policy also rejected operations on its generated error page;
neither was marked to persist. Dev5181 stopped; preview5180 serves the final dist.

Final `npm run check` exit0: 66 files /1334 tests, lint0 errors /115 existing warnings,
both typechecks, boundary2 entry points, build663 modules; targeted2 files /15 tests
and scoped ESLint passed. Counter cleanup uses a captured stable token object;
stale-read behavior is unchanged. Bundle index-ON277A0M.js, worker
generation.worker-CVYPSLgO.js. No commit/push/merge/deploy. Next functional work:
annotations with backward-compatible persistence; native downloaded JSON Open,
reload/focus/export acceptance and final composition remain open; furniture later.

## Plain annotations — 2026-10-02

User approved editable text, room pinning, GM visibility and player export before
rich-text/PDF. Full-spec goal remains active; this stage does not complete it.
New internal EditorDocument and strict editor-project envelope v1 retain notes in
history, dirty detection, Save/Open/autosave. Public generator/domain V2/V3 contracts
and exact note-free V2 file bytes remain unchanged. Canvas SVG overlay and inspector
support create/edit/drag/nudge/delete/pin; room Move/Resize follows pins and DeleteRoom
cascades atomically. Player export filters private notes before bounds/markup, and
hidden structural voids. UI defaults to Players; editor Fit includes all notes.

Critical reviewer found XML-invalid control text breaking SVG; XML-safe export
replacement preserves original project text and emoji, regression/re-review passed.
Other review findings: none. Root also repaired returning a note drag to origin,
final pointer-up sampling, cleanup, Delete/Undo keyboard propagation, and guarded
invalid coordinate drafts before pinning.

Final `taskset -c 2-7 npm run check`: exit0, 68 files /1347 tests, lint0 errors /115
existing warnings, both typechecks, production boundary2, build663. Bundle
`index-D45S6lq9.js`, CSS `index-4hsPVxOI.css`, worker unchanged
`generation.worker-CVYPSLgO.js`. `git diff --check` passed. No commit/push/merge/deploy.

Dev5181 stopped; preview5181 now serves the final dist. CUA tab3 is handed off on
that QA origin with the restored research map (21 rooms /46 routes /2 notes).
Preview5180 also serves the same final bundle; its user's map was not edited.
Production reload, pins through successful room Move/Resize/Delete+Undo, note arrows/
Delete+Undo, draft Escape, invalid pin draft, unpin/re-pin, exact JSON backup/Open
and all4 export actions passed. One transient approval timeout cleared on retry.
Native OS download receipt is still unverified: event wait timed out; do not claim
the actual OS file downloads passed. Real Save textarea payloads, SHA equality,
SVGs generated from the saved project through the production export function,
XML/privacy checks and screenshot: `docs/qa/prototype/annotations/README.md`.

Next: rich-text GM notes, structured purpose/hazard/loot room notes, room links and
Markdown/PDF; furniture remains after the editor basics. Reuse current worktree,
preserve all prior uncommitted work and full-spec goal. Plain notes max4096 chars /
1000 per project; width must be >=2×font, individual public annotation locks not added.


## Room Notes / visual GM notebook continuation — 2026-10-02

Completed notes specification §7.2/7.3 in this same worktree, preserving previous
uncommitted work. Evidence/artifacts: docs/qa/prototype/notes/README.md.
Versions, primary sources and bounds: docs/research/notes-editor.md.

New domain/editorNotes.ts defines the restricted rich AST and structured room
notes. EditorDocument metadata shares immutable map snapshots, transaction history,
Save/Open/autosave. UpdateRoomNotes, ClearRoomNotes and UpdateNotebook are canonical
commands; DeleteRoom cascades room notes but preserves notebook references.
Existing room-note updates retain order for no-op fingerprints. Persistence reads
strict editor-project v1/v2 and legacy V2; extended metadata writes v2.

The lazy ui/notes workspace implements visual headings/lists/marks/icons/room refs,
Apply/Cancel, dirty-navigation choices, raw hazard-tag drafts, plaintext paste,
validation feedback, local Undo, focus traps and retained download links.
Root integrated Notes / Room notes buttons and protected contenteditable/dialog
keyboard events from canvas shortcuts. UI implementation had exclusive new-file
ownership; root completed integration and native browser acceptance.

notesDocument.ts filters audience before the semantic builder, caps expanded
text/references at 1 MiB and escapes Markdown. Emphasis boundary whitespace stays
outside delimiters. notesPdf.ts lazily loads jsPDF and local OFL Cyrillic fonts,
wraps vector text/icons across pages and links to room page+top destinations.
Unknown glyphs display [U+XXXX]. Three critical-review findings were fixed and
re-reviewed; the final real PDFs also received visual spacing verification.

Final `taskset -c 2-7 npm run check`: exit 0; 70 files /1354 tests; lint 0 errors /
115 existing warnings; both typechecks, production boundary and build (977 modules).
Final bundle: index-BsqTl-IY.js; UI chunk CanonicalNotesEditor-tvfSsqTd.js;
PDF chunk notesPdf-D85pbXux.js. Log: /tmp/maptool-notes-check-release.log.
Production npm audit: 0 advisories. Final git diff --check: exit 0.
No source changes after this gate; documentation and QA artifacts were synced.

QA preview http://127.0.0.1:5181/ serves final dist through exec session 89481.
CUA selected browser 2/iab, tab 3, marked handoff; final view is a clean player
notebook. Reuse notesTab / nt / notesFs bindings; rewriteDocumentation after
compaction. Saved and reopened GUI JSON matched exactly; retained artifacts:
docs/qa/prototype/notes/{saved,reopened}.map.json. SHA256 for both:
6d460d55fc122464e6251434431b326da42aa5ae8fd41a4363a5e3e84b775fac.

Native OS download receipt remains unverified. GUI export links and the actual
exporter PDF bytes, text, rendering and privacy were checked independently.
The user's map on origin 5180 was not replaced. No Git publication occurred.

Full-spec goal remains active. Next inspect §13.1 map PDF / exports and editor
layer/lock requirements against the execution roadmap; furniture follows essential
editing. Do not mark the full goal complete based on this notes stage.

## Latest stage: vector map PDF and tiled print — 2026-10-02

Completed shared canonicalScene SVG/PDF geometry, pure physical mapPrintLayout,
lazy PDF settings/TopBar and jsPDF writer with shared existing Noto fonts. Player
filtering and layer selection precede bounds/pages. Overview and A4/A3/Letter tiles,
mm margins/cellsize/overlap, print/blueprint/grid/key options. Separate readable
key pages; Fit/import cloned bounds preserve all-hidden saved maps.

Final gate71files/1367tests, lint0errors/115oldwarnings, both TS/boundary/build.
Production browser5181/tab3 index-C-6K08Jz.js: settings/error recovery, GMtiles/
Playeroverview PDF Bloblinks, postexportJSON exact, zoom/pan independent/Escape.
Six actualPDFs/11pages rendered/textchecked, vectornoimages, 72ptoneinch grid/hole.
Critical reviewer weighted-complexity finding resolved; bounded deltas closed.
Evidence: docs/qa/prototype/map-pdf/README.md. Native OSreceipt/printer unverified.
Previewexecsession89481 remains QA server; tab3 re-markedHandoff. User5180 untouched.
No git publication. Preserve all accumulated uncommitted changes.

Goal remains ACTIVE, not fulfilled by notes/PDF. Next coherent stage: canonical
editor layer visibility/locks/selection usability with undo/save/autosave, then
remaining regeneration/composition/VTT/raster controls and furniture. Print visual
page-boundary preview, cm/in input and raster DPI remain open; do not mark them done.


## Latest stage: canonical layers — 2026-10-02

Completed canonical visibility/opacity/locks/order + custom CRUD/assignment, Solo,
lock-others, New/Generate standard roles and explicit undoable Organize. Open and
autosave restore remain exact. Canvas handles/hit tests, independent room labels,
annotation order and SVG/PDF grid/order share effective layer state. Critical
review's door/label lifecycle/annotation order/style-lock findings fixed and closed.

Final gate72files/1378tests, lint0errors/115existingwarnings, both TS/boundary/build;
production index-4nr11tAl.js. Dedicated QA5181/tab4 (tab3 had stale connection-error
page; cleanup was blocked by browser URL policy). Preview session69118 is active.
Tab4 re-markedHandoff; user5180 untouched. GUI Save/Open/reload/post-PDF JSON exact,
custom opacity45%, role assignment, locks and independent Solo checked. Actual
2-page player PDF inspected with Cyrillic/privacy/vector checks. Evidence:
docs/qa/prototype/layers/README.md, before/saved/reopened.map.json and screenshots.
Save hashes match2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.

No Git publication. Preserve accumulated uncommitted work. Goal remains ACTIVE.
Next coherent editor step: object list/search/filter/visibility/locked selection and
focus, followed by mixed selection/groups and essential props. Full TZ still needs
networks/regeneration/composition/VTT/raster/print preview. Annotations currently
sort only within their DOM surface above Pixi; don't claim arbitrary interleaving.
Native OS download receipt/physical printer remain unverified.


## Latest continuation: canonical object panel (2026-10-02)

Completed a bounded object navigation stage. `canonicalObjects.ts` derives real
active-deck rooms/corridors/doors/junctions/annotations, owner layers, effective
hidden/locked flags and canvas bounds (including pinned/multiline notes). Search
uses Cyrillic names/tags/full note text and endpoint names; filters intersect
type/layer/hidden/locked. `CanonicalObjectsPanel` replaces the room-only list;
annotation forms remain without the duplicate annotation list. Optional center
preserves zoom; Focus fits at max2x. The shared status-bar focus supports all
five kinds and safely rejects stale/empty selections and preview navigation.
Selection highlights added to doors and junctions; hidden objects stay hidden.
Panel arrow keys do not nudge the selected map object. No schema/dependency or
serialization changes; view operations preserve document identity/history.

Final gate `taskset -c 2-7 npm --cache /tmp/maptool-npm-cache run check`: exit0,
73files/1386tests, lint0errors/115existingwarnings, TS+scriptsTS/boundary/build.
`/tmp/maptool-objects-check-final.log`; final main index-BQ4eELMi.js. Native CUA
QA105objects, all types/search/filter/focus/locks and exact Save JSON passed.
Before/after-navigation/reload SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.
Evidence: `docs/qa/prototype/objects/README.md`. Final snapshot objects-editor.jpg.

Current QA: registered native tab6, lower handle `objectsTab`, upper `objectsUi`,
preview session53618 on127.0.0.1:5181. Old preview69118 exited; tabs3/4 became
connection-error pages and lower-created tab5 was outside the current browser
session. Do not reuse those handles or navigate their data:error URLs. On later
turns check the preview is alive before reload; create through cua if no registered
tab remains. Lower Browser handle cycleBrowser is browser2; final tab6 is marked
handoff. Final GUI: room07 selected, searchСВЯЗЬ essential, typeRooms, Center enabled,
zoom200%, all layers restored, Save clean, Undo/Redo disabled.

Root worked directly; no new agents for this bounded stage. Uncommitted prior
work preserved; no commit/push/PR/merge/release. Full goal ACTIVE. Next coherent
stage: canonical selection/manipulation (mixed/multiple objects, group movement
with route attachment and lock preservation, duplicate), then actual Props/icons
and remaining generator/regeneration/export requirements. Icons currently absent
from this list; do not mark the full Objects/type coverage or TZ complete.


## Latest continuation: mixed selection and atomic movement (2026-10-02)

Completed active-deck mixed/multiple selection of all five existing kinds, panel
Ctrl toggles/Shift ranges/Select results/Clear, combined Focus and visible-object
marquee with segment crossing detection. MapCanvas and annotation highlights and
gestures share selection membership. Deck changes clear stale view selection.
MoveObjects validates final positions then reconciles room routes collectively;
selected pinned labels move once, other labels by offset. Selected owned routes/
doors follow rooms; standalone connections/junctions reject a move as a whole.
Mixed cascaded Delete avoids duplicate child deletion. Layer assignment supports
compatible mixed batches. Single polygon MoveRoom compatibility retained; batch
polygon movement unsupported. Legacy sub-lattice direct terminals update together.

Critical reviewer found polygon regression, premature legacy terminal validation
and annotation tool-change cancellation; fixed and rechecked. Final project check
exit0:74files/1407tests, lint0errors/115oldwarnings, TS/scriptsTS/boundary/build.
Log `/tmp/maptool-multi-check-final.log`; final main index-F1SbJkoo.js. Native CUA
room/label drag, arrows, owner-route movement, lock rejection, mixed marquee/range,
exact one-Undo/Redo/reload and original project restoration passed. Evidence in
`docs/qa/prototype/selection/README.md` and retained JSON/screenshot artifacts.
Restored original SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.

Current QA tab6 (`objectsTab`/`objectsUi`) re-marked Handoff, preview53618 on5181
still alive when verified. Original105objects restored exactly including room
notes/notebook, four selected (Bridge/Storage20/two labels), typeAnnotations,
Center disabled, zoom41%, Save clean, Undo/Redo disabled. Keep all uncommitted
prior/new work; no Git publication. Full goal active. Next stage: canonical
duplicate with smart offset and compatible group/preset behavior; actual Props/
icons and remaining generator/regeneration/composition/VTT/raster requirements.
Multiple polygon movement and junction translation remain open; native OS receipt
unverified. Annotations remain over Pixi. Do not mark full TZ fulfilled.


## Latest continuation: canonical duplication (2026-10-02)

DuplicateObjects makes fresh-ID copies of rectangular rooms/owned doors/pins/
roomNotes/internal route-junction-corridorPoint network. Door selection includes
full pressure interlocks, including other owning rooms; non-outside compartments
and groups get fresh IDs, exterior hatches remain on outer hull. Explicit routes
copy only selected paths and detach uncopied anchors; explicit pins detach from
uncopied rooms. Internal rich room references remap, external textual references
retain meaning. Layer/privacy/path-lock metadata preserved; source locks reject
atomically. Deterministic bounded smart offset plus explicit cell offset; no
schema/dependency change. UI Duplicate/manual controls and Ctrl/Cmd+D select new
rooms/notes, or standalone copies when there are no copied rooms. Pending previews
are untouched. Geometry edits/Undo/Redo reuse canonical commands.

Critical reviewer caught expansion of explicit paths into unselected branches and
loss of corridor selection when copying a corridor+label. Reproduced and fixed;
closure review no remaining findings. Root verified final diff. Full gate exit0:
76files/1432tests, lint0errors/115oldwarnings, TS/scriptsTS/boundary/build. Final
targeted27tests passed; last two cross-room airlock/search-exhaustion cases were
added after full-suite snapshot, with no subsequent source change. Logs
`/tmp/maptool-duplicate-check.log`, `/tmp/maptool-duplicate-target-final.log`;
production main index-BEXacCz-.js. New copy modules and domain/UI regressions;
updated editorCommands/router export, selectionActions, ObjectsPanel, EditorLayout,
TSpec/Development/release plan. Evidence docs/qa/prototype/duplication/README.md.

Native CUA: CtrlD creates editable 2-room/route/public+GM label/roomNotes copies;
one Undo/Redo exact, group nudge, manual zero/collision/recovery, source locks,
Save/Open/reload all passed in declared loose QA scene. Original packed Bridge/
Storage20 copies reject no-nearby-space without mutation; original pin independent
copy succeeds. Original restored SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.
Manual/reload/reopen SHA1c4d16e68d6ae79a37d35d90ea716a0676644933b71f40d2f904c21c3a6ea30e.
copy-view.jpg shows declared test scene with GM/terminal layers hidden for clarity;
presentation.map.json matches it. Final duplicate-editor.jpg shows restored map.

Current tab6 objectsTab/objectsUi marked Handoff; selected browser2 cycleBrowser.
Preview old53618 dead at start; new93341 serves127.0.0.1:5181. Verify alive before
reload next turn; user5180 untouched. Final original105objects including rich
notes/notebook, Bridge selected, filters reset, Center disabled, Fit zoom34%,
Save clean, Undo/Redo disabled. Console errors none. No publication; preserve all
prior/new uncommitted edits. Goal ACTIVE, full TZ not fulfilled.

Next coherent usability step: hull/available-space authoring (generated packed
hulls currently leave little duplicate/edit space), then persistent groups/presets
and actual Props/icons according to release priority. Polygon copy/group motion,
standalone junction translation, canonical clipboard, networks/regeneration/
composition/VTT/raster requirements remain open. Native generated-airlock copy,
large-map performance and native OS file receipt not claimed.


## Hull outline authoring — 2026-10-02

Implemented retained V2 outer boundary editing, not V3 section composition.
Domain editorHullGeometry exact rational topology/closed containment, route capsule
wrapper, UpdateHullOutline; UI Hull(B), selected edge/corner handles, numeric
coordinates/split/remove/bay, geometry/hull/background locks. Contents fixed, holes
retained, exterior hatch wall contact required. Zones unchanged overlays with no
new containment rule. Work cap2048edges/8,388,608 accounts junctions/hatches;
room/port lookup indexed. Preview owns its references, invalid/stale final never
commits previous valid geometry or clears foreign diagnostics.

Independent critical review P2 work-estimate omission fixed/reproduced; closure
no remaining P1/P2. Target27pass, complete gate exit0:78files/1461tests,
lint0errors/115oldwarnings, TS/scriptsTS/boundary/build, main index-B7in8j3n.js.
Final log `/tmp/maptool-hull-check-final.log`. Old failed full run involved test
fixture pressure setup, final fixture uses complete generated graph.
[Evidence](qa/prototype/hull/README.md): original generated bay→pointer edge and
corner→arrow/numeric→split/remove→background lock→room creation→CtrlD copy,
exact Undo/Redo/Save/Open/reload. Original restored exact SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.
Native SVG link ready; download receipt timed out (not claimed). SVG QA files are
maintained-exporter output from saved corner scene. Console errors none.

Browser runtime was fresh: old tab1 error page couldn't be bound (internal error
protocol); new allowed HTTP tab2 in selected browser2 used successfully. Runtime
bindings hullBrowser/hullTab lower, hullFreshUi upper, hullFs/hullQa, hullSaveJson;
hullOriginalJson/hullRestoredJson and named step JSON retained. Tab2 marked Handoff.
Dev68152 stopped exit130; production preview96576 serves127.0.0.1:5181. Verify alive
before next turn, user's5180 untouched. Final original21rooms/46routes, clean Save,
no history, Hull tool active, Properties collapsed, Fit17% in narrow native pane.

All current/prior work remains uncommitted; no commit/push/merge/deploy. Goal ACTIVE:
full TZ still open. Next useful slice: persistent groups/presets or actual Props;
keep modular composition, canonical clipboard, polygon/group translation/copy,
networks and regeneration visible in remaining release scope. Do not call native
held-pointer cancellation or OS file download accepted based on these results.


## Canonical schematic Props — 2026-10-02

Manual furniture/equipment stage complete; automatic furnishing §7.2 remains open.
Existing17-template catalog feeds shared vector propSymbols for Pixi/SVG/PNG/PDF.
Object(O), library/inspector, room pins, own/layer/parent locks, visibility, mixed
selection/MoveObjects, copy/delete room closure, smart standalone copy, direct
pointer/arrow move and atomic history implemented. New bounded EditorProp metadata
is editor-only, envelope v3; raw MapDocumentV2 and v1/v2 exact compatibility retained.
Save and Open validate the same aggregate placement work budget. MAX1000 is a
metadata cap; complex placement may reach conservative work limits earlier.
Free props cannot contact room walls, voids or corridor clearance; pins fit rooms
and clear door approaches. Polygon-room doors conservatively reject Props because
V2 port side/offset does not encode exact polygon-wall position.

Critical findings reproduced/fixed: aggregate budget Save/Open asymmetry, inspector
key omitting moved parent position, symbols painted above all geometry. Props now
paint inside the actual Pixi layer compositor; overlay only handles hit selection.
Closure review of compositor and gesture adapter: no material unresolved findings.
Full gate exit0:82files/1484tests, lint0errors/115existingwarnings, TS/scriptsTS/
boundary/build. Log /tmp/maptool-props-check-final.log. Final Open furniture-count
patch:4tests, scoped lint/diffcheck/build exit0, main index-Cv2-WZ0g.js. Logs
/tmp/maptool-props-preview-check.log and /tmp/maptool-props-preview-build.log.
[Acceptance](qa/prototype/props/README.md) lists files, commands and exact claims.

Native built UI: terminal angle37°, table drag one-history, chair own lock/GM,
invalid-final door approach rejection, Props layer lock/order, Save/Open/reload
exact; loose QA room numeric move, fresh-ID room copy/pins, mixed room+pins arrow
movement once, room Delete cascade/Undo exact. The Objects list consumes its own
keypresses; native global shortcuts were tested with the toolbar Select focused.
Player and GM SVG download-ready links observed; artifact bytes are maintained
exporter output, not OS download receipt. Props-specific PNG/PDF receipt and held
pointer Escape/tool-change cancellation remain unclaimed; pure tests cover scene
and gesture semantics.

Original restored/reloaded exactly SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea:
21rooms/46routes, annotations/roomNotes/notebook retained, no Props, no history.
Browser2 lower hullTab tab2, upper hullFreshUi; propsSaveJson/propsOpenJson helpers
and named JSON bindings remain. Tab marked Deliverable. Owned production preview
session55606 serves127.0.0.1:5181; user's5180 untouched. Verify alive before reuse.
All current/prior edits remain uncommitted; no commit/push/PR/merge/deploy.
Full TZ not complete. Next useful slice: auto-furnishing §7.2 (deterministic room
program, clear approaches/walkable paths, selective reroll preserving manual work),
then persistent groups/presets. Do not call editor-envelope v3 the generator V3
modular geometry contract. Polygon/group copy/move, clipboard, engineering networks,
composition/regeneration/VTT/raster and large-map performance remain open.


## Automatic canonical room interiors — 2026-10-02

Implemented bounded deterministic interiorFurnishing planner, FurnishRooms,
optional origin:'interior' in v3, manual ownership transfer on direct edits/moves/
re-layering/independent copy. Parent room moves/copies retain origin. Manual blockers,
exact placement/door connector/void checks and one-cell connected circulation;
no-space retains old contents, locks/budget reject atomically. Room/whole-deck
seed+variant UI, session new-room/generated-map opt-in, Open untouched, one history.
Caps4096cells/12generated-per-room/1000total/8,388,608shared work; polygon ports
unsupported pending exact V2 geometry contract. Existing17catalog only.

Critical review findings reproduced/fixed; closure16/16 tests passed. Final full
`taskset -c 2-7 npm --cache /tmp/maptool-npm-cache run check`:exit0,84files/1501tests,
lint0errors/115existingwarnings, TS/scriptsTS/boundary/build. Log
/tmp/maptool-interior-check.log; main index-B3yAzxSZ.js. No source edits after gate.
[Acceptance](qa/prototype/interiors/README.md): native fill15Props/14of21rooms,
manual GM console, locked reroll rejection, seed73220Props, two-room Variant3 reroll,
exact Undo/Redo/Save/Open/reload, new8×8 Bridge+8Props one history. Geometry/notes
unchanged. Native player/GM SVG ready links observed; OS receipt timed out.
Maintained-exporter artifacts19public/20GM Props; console errors none.

Original restored/reloaded exact SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea:
21rooms/46routes, notes intact, zeroProps, no history. Native tab3 in browser2,
lower hullTab, upper interiorUi/hullFreshUi. interiorSaveJson/interiorOpenJson use
currenttab3; old propsOpenJson captures missingtab2 and must not be reused.
interiorOriginal/interiorSelected/interiorRestored JSON bindings available.
Built preview127.0.0.1:5181 still serves final asset; user's5180 untouched.
Tab marked Deliverable, Players, Select, auto preference off, Fit34%, Properties
collapsed. All edits uncommitted, no Git publication or deployment.
Full TZ remains open. Next useful scope persistent groups/presets; polygon/group
move/copy, clipboard, engineering networks, modular composition/regeneration and
large-map performance remain unfinished. Do not mark the whole goal achieved for
this stage. Native generated-map opt-in apply and automatic-Props PNG/PDF receipt
were not exercised; source/controller regressions and shared scene tests apply.


## Persistent canonical user groups — 2026-10-02

Named same-deck nonnested editor groups; globally unique IDs, valid kind/ref pairs,
disjoint membership, caps256groups/4096totalmembers/128name/1MiBtext. Explicit
metadata refs, not mechanical graph. CreateGroup/RenameGroup/Ungroup, complete-group
merge only, destructive pruning, full-group copy fresh IDs/ref remap, partial copies
independent. Selected generated Props become manual on grouping after lock checks.
Selection setter expands groups; Ctrl toggle all; session editGroupMembers mode
permits single-object edits, reset on project load. All legacy geometry/locks remain.
Strict envelope v4 if groups exist, raw/v1/v2/v3 bytes unchanged, generator V2 stays.

Critical findings: focused-Prop Arrow fallback bypassed group selection; CtrlG also
triggered canvas grid G. Both reproduced/fixed; closure review no remaining material
finding. New regression and native focus checks verify both. Full
`taskset -c 2-7 npm --cache /tmp/maptool-npm-cache run check`:exit0,85files/1512tests,
lint0errors/115existingwarnings, TS/scriptsTS/boundary/build. Log
/tmp/maptool-groups-check.log; main index-aqcGXw6k.js. No source edits after gate.
[Acceptance](qa/prototype/groups/README.md):2room/16Props group, rename/toggle/
shortcuts, whole move/history, locked-Props atomic rejection, copy4rooms/32Props/
2freshgroups, individual move, delete cascade/Undo, v4 Open/reload exact. Separate
zero-room/two-terminal keyboard-focused group/individual movement accepted.

Original restored/reloaded SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea:
21rooms/46routes, zeroProps/groups, notes retained, clean history. Native browser2,
tab3 lower hullTab/upper interiorUi, groupSaveJson uses currenttab3/groupQaDir;
interiorOpenJson works, old propsOpenJson captures missingtab2 and must not be used.
Bindings groupOriginal/groupIndividual/groupFocusBefore/groupRestored available.
Preview127.0.0.1:5181 serves final build; user's5180 untouched. Tab Deliverable,
Players, Select, individual/auto options off, Properties collapsed, Fit34%, no
console errors. All changes uncommitted; no commit/push/PR/merge/deploy.
Full TSpec open: next actual room/group preset library, JSON exchange and placement;
canonical clipboard, mixed polygon transforms, independent connections, networks,
composition/regeneration and large-map acceptance still required. Groups can store
unsupported geometry refs but those transforms reject atomically; no partial move.
Nested groups and native OS download receipt/held-pointer group cancellation unclaimed.

## Portable canonical presets — 2026-10-02

One-deck room/group/standalone-object capture in strict preset envelope v1, existing
embedded project format; IndexedDB My presets, search, five furnished built-ins,
click/grid-coordinate insertion, file/text JSON export and additive file/paste import,
remove with immediate Restore. Source geometry/Props/pins/private labels/room notes,
complete groups, layer display/protection and internal route/pressure closure preserved.
Project notebook/whole hull/planning zones/project-deck locks are outside contents.
All room ports retained; external mechanical links detach, external rich room references
become readable names. Copy gets globally fresh IDs and remaps target deck/layers/
room/group/pressure outside IDs. New scoped layer locks cannot affect old target data.
Atomic room/route/Prop/door placement and target locks; whole Undo/Redo. Pending click
placement cancels after map/deck change or Escape. Existing transport/files unchanged.

Critical review confirmed external doorless port deletion; fixed preset-only retain
option and regression (settings/membership/protection), plus no automatic external
corridor-backbone capture. Connected selected-room paths retain corridor-point graph;
explicit routes still copied. Closure4focused regressions, no confirmed remaining
material finding. Targeted3files46tests. Final
`taskset -c 2-7 npm --cache /tmp/maptool-npm-cache run check`:exit0,86files/1527tests,
lint0errors/115existingwarnings, app/scriptsTS/boundary/build. Log
`/tmp/maptool-presets-check.log`; main `index-CCpEcMZR.js`. No source edits after gate.
[Acceptance](qa/prototype/presets/README.md):2room/12Prop group saved, exported,
inserted on new map by grid click, exact Undo/Redo/collision rejection/reload;
JSON additive import/invalid version rejection and real IndexedDB remove/Restore;
source bridge+public/GM labels/2ports/private note/custom opacity0.45 preserved on
another map and exact Open/reload. Library contains3 useful demo entries.

Original restored/reloaded SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea:
21rooms/46routes, zeroProps/groups, original notes, clean history. Browser2/tab3,
lower hullTab/upper interiorUi still valid. `presetOriginal`, `presetModuleJson`,
`presetTargetInserted`, `presetNotesInserted`, `presetRestoredReloaded` JSON bindings,
`presetQaDir` directory. Existing `interiorSaveJson`/`interiorOpenJson` helpers use
currenttab3. All stage artifacts under docs/qa/prototype/presets, crew-module.png
shows group/furniture and real library. Built preview5181 serves final asset;
user5180 untouched. Tab Deliverable, Players/Select/Fit34%/Properties collapsed,
consoleerrors[]. No commit/push/PR/merge/deploy; accumulated changes preserved.

Full goal remains active. Next canonical clipboard; multi-deck lift/authoring,
polygon/group and independent connection transforms, magnetic docking, engineering
networks, modular composition/regeneration and large-map acceptance stay open.
Native OS file receipt/chooser import and preset-scale performance unclaimed.

## Canonical OS clipboard — 2026-10-02

Implemented Ctrl/Cmd+C/X/V plus Copy/Cut/Paste controls in the hint bar.
`canonicalClipboard.ts` reuses bounded strict preset JSON; no library entry/dependency.
`CanonicalClipboardControls.tsx` handles native ClipboardEvents and browser button
APIs; editing fields/contenteditable/dialogs retain native text behavior.
`canonicalDeletionTransaction` extracted from the existing deletion action without
changing Delete semantics. Cut prepares complete capture/deletion, blocks owners or
collateral connections outside the copied graph, waits for successful OS write,
then rechecks exact document/deck/selection ownership/no-preview before committing.
Paste reuses stale-safe preset placement and existing InsertPreset fresh-ID/history.

Critical review confirmed P1: global IDs could hide a deleted external route when
another deck has its same ID. `remaining` now uses only source-deck entities/ports;
two-deck regression passed and independent closure review confirmed the fix.
Final clipboard11tests; full gate87files/1538tests, lint0errors/115existingwarnings,
app/scripts TS/boundary/build exit0, log `/tmp/maptool-clipboard-check.log`,
main asset `index-BW_lcUK7.js`. No source edits after final gate, docs/artifacts only.

[Acceptance](qa/prototype/clipboard/README.md): native group2rooms/12Props copied
to another map, collision/Cancel, exact history, repeated4rooms/24Props/2groups,
Ctrl+X and Cut button, reinsert/fresh identities, exact group Open/reload; public/GM
labels/2ports/private room note copied into another map, Cut/Undo/exact reload.
Ordinary text Ctrl+C inside New dialog stayed ordinary text. Mac Cmd and native
permission denial were not exercised; source rejection/stale-owner tests passed.

Original/restored/reloaded exact SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea:
21rooms/46routes, clean history, original notes, Players/Select/Fit34%/Properties
collapsed, consoleerrors[]. Browser2/tab3 Deliverable, preview5181; user5180 untouched.
Original OS clipboard was empty; restored using writeText('') because the tool's
write(items) rejects an empty array. No pre-QA clipboard contents persisted.
Current native handles hullTab/interiorUi and JSON helpers remain usable.
Bindings clipboardOriginal/clipboardGroupSource/clipboardNotesSource,
clipboardGroupText/clipboardCutText/clipboardTwice/clipboardReinserted,
clipboardNotesInserted/clipboardRestoredReloaded and clipboardQaDir. New artifacts
under docs/qa/prototype/clipboard; clipboard-module.png shows4rooms/24Props/controls.

Full user goal remains active. Next missing polygon/group and independent
connection transforms; multi-deck authoring/topology, magnetic docking, engineering
networks, modular generation/composition and other full TSpec acceptance remain.
Unsupported junction/pressure/collateral Cut explicitly rejects without source loss.
No Git publication, new deps or installed/user server changes.


## Unported polygon rooms, mixed translation and transfer — 2026-10-02

Exact rational positive-area overlap added to editorHullGeometry; generic room
footprint/translation/placement and bounded label box in editorRoomGeometry.
MoveRoom/MoveObjects/Duplicate/InsertPreset preserve existing polygons/holes,
Props/pins/notes/groups. All group final positions precede collision/routing.
Unrelated affected routes reconcile; locked routes reject. Tiny legacy decks
reject polygon route obstruction after limited endpoint reconciliation.

Canvas projection now owns detached exact footprint and navigation bounds;
Pixi fill/shadow/glow/hit use actual footprint, rectangular resize handles remain
rect-only. Canonical labels and shared export use a clear interior label box.
Shared presentation budget includes quadratic courtyard containment; exhaustion
returns empty label and leaves map/room key visible. Independent critical review
confirmed and closed the original label-budget finding. Polygon ports stay
unsupported because V2 side/offset does not identify their exact wall.

Gate88files/1553tests, lint0errors/115existingwarnings, app/scripts TS/boundary/build
exit0; `/tmp/maptool-polygon-check.log`, `index-C8amPJ6k.js`.
[Acceptance](qa/prototype/polygon-rooms/README.md): built5181 native L+rect group
movement with chair/GM pin/notes, courtyard and empty-corner hit, Copy/Paste with
fresh IDs→5rooms/2Props/2labels/2groups, exact Undo/Redo/Save/Open/reload.
SVG button produced Download ready; IAB retrieval timed out, blob navigation
policy-blocked; no bypass attempted. Native downloaded bytes not verified;
shared scene/SVG regressions passed. Original21rooms/46routes restored/reloaded
exactly, clean history/fit view/Properties collapsed, empty clipboard restored.
User5180 untouched. No commit/push/PR/merge/publication.

CUA kernel reset during download wait: prior bindings lost. Current bindings
polygonTab tab3 browser2, polygonFs, polygonQaDir, polygonSaveJson/polygonOpenJson,
polygonPastedJson/polygonMovedJson/polygonOriginalJson/polygonRestoredJson.
Save helper reads visible Saved map JSON and dismisses the notice; Open helper
uses actual Paste JSON→Preview map→Open map. Never print JSON textareas in DOM.
QA artifacts are in docs/qa/prototype/polygon-rooms. Final original SHA stays
2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.

Full goal remains incomplete; current app goal status was read as paused at the
end of this stage (not resumed or marked complete). Next useful scope is the
polygon-room vertex/wall-port contract or independent connection transforms; multi-deck authoring/topology,
docking, engineering networks and modular composition/regeneration stay open.

## Independent corridor/junction translation — 2026-10-03

User explicitly accepted keeping attachments and rebuilding approaches, even
when moving a straight fixed-terminal corridor creates bends. MoveObjects now
accepts routes/junctions and mixed groups. The existing router preserves translated
core intent, resolves transitive anchors and endpoint cycles, retains segment/
endpoint lineage and checks locks, hull/void/width/clearance atomically. Rigid
complete interior cycles work; deforming cycles safely reject. Door movement still
belongs to its room/wall-position editor.

Canvas uses the existing roomTransformGesture ownership protocol for connection
previews/commit/cancel; no room is required for a MoveObjects gesture. Route-body
and junction drag, arrow nudge and selected groups share one command. Inspector
hints describe preserved connections. No schema version or dependency was added.

Critical read-only review found and closed stale transitive terminals, endpoint
cycle ID dependence, endpoint-to-bend remapping and an interior-fed endpoint-cycle
ordering defect. Final review found no further issue in its scoped cases.
Final check exit0: 89files/1576tests, lint0errors/115existingwarnings,
application/scripts TS, boundary, build1014modules, `index-DEpkgYKw.js`.
Log: `/tmp/maptool-connections-check.log`.

[Native acceptance](qa/prototype/connection-moves/README.md): free/fixed corridor
drag, junction drag/Up, six-object persistent mixed-group drag with pinned chair/
GM label/private room note. Single Undo/Redo and Save/Open/reload returned exact
JSON. Original21rooms/46routes restored/reloaded with clean history, original
SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea;
clipboard untouched. Artifacts include fixture, before/after/history/reopen/
restored JSON, equality/hash report and mixed-group.png. User5180 untouched.

Current built preview5181 is owned PTY session76042. Browser2/tab3 is retained
as Deliverable. CUA binding `connectionTab` points to tab3. Use parameterized
`connectionSaveFrom(connectionTab)` / `connectionOpenInto(connectionTab,json)`:
older zero-argument helpers captured a failed tab and are stale. Save reads the
visible Saved map JSON field; Open uses actual Paste JSON/Preview/Open controls.
Never print the JSON textarea in DOM snapshots. Native drag uses fresh Map objects
SVG viewport/transform measurements. Do not navigate download blobs around browser
policy or inject hidden editor state.

The app goal is currently ACTIVE (read this continuation), not complete or
paused. Next useful scope is polygon wall-port/vertex authoring or multi-deck
authoring/topology. Docking, networks, modular composition/regeneration and the
rest of full TSpec remain unfinished. No Git publication or user-server change.

## Room contour / courtyard authoring — 2026-10-03

UpdateRoomOutline edits an outer component or hole, appends a hole at holes.length
and removes an existing hole with points:null. Existing rect footprint becomes
polygon after actual edit; exact unchanged footprint remains rect/noop. Bounded
source/target scans include actual deck routePoints before topology/routing. Exact
placement plus existing rerouter and placed-Prop validation reject partial edits.
World positions of room-pinned Props/annotations stay fixed by compensating local
offsets when minimum bounds change; entity/layer locks apply. Notes/groups preserved.

UI: CanonicalRoomOutlinePanel, CanonicalRoomOutlineHandles and roomOutlineEditing;
EditorLayout owns ephemeral target, cleared on selection/deck/tool change. Reuse
hullGesture ownership with optional roomId/holeIndex. Existing rectangular resize
handles hide during shape mode. Direct corners/edge, arrows, coordinates,
split/remove, bay and courtyard add/edit/remove implemented. No schema/dependency
change. Room ports remain unsupported for contour edits.

Read-only contract explorer confirmed V2/V3 room ports both lack polygon-wall
placement; V3 facility-section portals are a distinct semantic object. See
[research](research/polygon-room-wall-ports.md). Do not infer bounding-box ports or
remove guards before actual versioned wall semantics and file compatibility.

Critical review exposed no-op rect conversion and uncharged route work; both fixed
and regression-tested. Final bounded review21/21. Full check exit0:
90files/1598tests, lint0errors/115existingwarnings, app/scripts TS, boundary,
build1017modules `index-KOxcW6MJ.js`; `/tmp/maptool-room-outline-check.log`.

[Native acceptance](qa/prototype/room-outline/README.md): final build no-op,
edge/corner drag, arrow, split/remove, valid bay, atomic invalid bay, courtyard
add/edit/remove/Undo, world pins/notes, exact history/file/reload. Original21/46 map
restored exactly SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea,
clean history/Properties collapsed/Fit; clipboard untouched, consoleerrors[].
Screenshot/JSON/equality evidence in docs/qa/prototype/room-outline.

Preview5181 remains owned session76042, IABbrowser2/tab3 Deliverable.
Use parameterized connectionSaveFrom(tab)/connectionOpenInto(tab,json). Current
outlineOriginalJson, outlineBaseJson, outlineCornerJson, outlineAcceptance and
outlineQaDir bindings hold this stage's backup/fixture/final/evidence. Source-only
fixtures are changed outside browser then opened through actual Open controls;
do not inject hidden state. Failed first fixture had a groups property in v3 strict
envelope; corrected by removing the unsupported extra field, no app patch needed.

Full goal stays ACTIVE and incomplete. Next prerequisite is versioned polygon
wall-port/door semantics and compatible runtime/file handling, then remaining
multi-deck, docking, networks and modular regeneration requirements. No commit,
push, PR, merge, release/deployment or modification of user5180.


## Continuation — polygon doors and wall anchors, 2026-10-03

Stage complete; full user goal remains active. The current source introduces
editor-only RoomPort.boundary {polygonIndex,holeIndex?,edgeIndex}, cardinal actual
wall normals and quantized integer positions. Existing rect coordinates stay
unchanged. UpdateRoomOutline remaps doors/ports, retains pinned world contents,
checks room/port/door AND attached route connection locks, and reroutes atomically.
Polygon egress skips the selected wall only, preserving other concave walls/holes.
Canvas door pick/projection, Properties/reconnect, room/group moves, copy/presets/
clipboard and shared scene export use actual walls. Explicit-boundary files use
strict editor envelope v5; raw V2/old envelopes and V3 migration reject the new
fields. Canonical indexed rings cannot contain duplicates; vertex/port work is
bounded. No dependency, production transport or runtime cutover change.

Scoped critical review identified a route connections-lock bypass; root reproduced
it as a failing test, added port.routeIds to moved-port lock assertions and passed
both regression and native exact-byte rejection. Final check exit0:
91files/1625tests, lint0errors/115existingwarnings, app/scripts TS, production
boundary, build1019modules, index-DZ18Ajou.js. Log /tmp/maptool-walls-check.log.
[Native evidence](qa/prototype/polygon-doors/README.md): real concave door and bbox
miss; connected wall drag, door type/offset edit, room drag, Duplicate/Copy/Paste,
exact Undo/Redo/Save/Open/reload, locked route refusal. Original restored exactly
SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea;
clean history, fit, collapsed Properties. Console errors empty. Clipboard text
restored empty; API cannot restore the original zero clipboard formats (see QA).
User5180 untouched. Owned built preview5181 remains PTY76042; browser2/tab3 retained
as Deliverable. CUA helpers connectionSaveFrom(tab), connectionOpenInto(tab,json)
remain parameterized; wall* bindings contain this stage's QA. Last page is original.

Open requirements: diagonal doors/approaches, unsupported legacy polygon ports,
advanced transforms, multi-deck topology/authoring, docking, networks, composition,
selective regeneration and complete VTT acceptance. Do not mark full goal complete.

### 2026-10-03 — Canonical deck authoring

CreateDeck (deckId is the source) copies only hull/structural-void footprints,
allocates globally fresh IDs including metadata/lock namespaces and standard
layers. UpdateDeckDetails separates physical integer level from ReorderDeck tab
order. New authoring rejects occupied levels and more than16decks; legacy
imports/cardinality/duplicate levels remain unchanged. DeleteDeck rejects the
last deck and every explicit target-deck/document lock scope, locked layer or
own-prop lock; metadata cleanup is scoped by deckId. Notebook refs remain Missing
room and recover on Undo. No new schema/dependency/runtime cutover.

Store reconciliation now scopes entity lookups to the active deck and clears
selection/hover on fallback; this prevents imported same-ID room retargeting.
Switching decks cancels previews. CanonicalDeckTabs provides accessible tab
keyboard navigation and a native modal for creation/settings/order/deletion.

Added editorDecks.test.ts (15cases); targeted command/store38passed. Scoped
critical reviewer deck_deletion_review found no confirmed defects. Full gate:
92files/1640tests, lint0errors/115existingwarnings, app/scriptsTS/boundary/build.
Native [evidence](qa/prototype/decks/README.md) records exact create/order/delete
Undo/Redo, source/other metadata preservation, room drag on new deck, Save/Open/
reload, keyboard navigation, modal Escape, hull-lock refusal and final-deck guard.
Original21rooms/46routes restored exactly with clean history;
SHA2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.
Clipboard format list restored exactly; console errors empty. User5180 untouched.
Owned built preview5181 remains PTY76042, browser2/tab3 retained as Deliverable.
CUA connectionSaveFrom/connectionOpenInto helpers remain parameterized; decks*
bindings/qa artifacts capture this phase.
Final asset index-DBP241_s.js; final cosmetic-build native smoke and exact original/
clipboard restoration passed. Full check log: /tmp/maptool-decks-check.log.

Next: usable lift/stair authoring, aligned shaft stops and synchronous movement,
then automatic multi-deck layout. An optional async question asks whether lift/
stair shafts share XY and move synchronously; no answer had arrived during this
phase, and no dependent shaft behavior was implemented. Existing accepted
corridor movement preserves connections and rebuilds approaches. Full goal is
ACTIVE; advanced transforms, diagonal doors, docking, networks, composition/
selective regeneration and complete VTT acceptance also remain unfinished.

### 2026-10-03 — Vertical connections

Editor-only `verticalConnections` contain globally unique connection/stop IDs,
kind/access/visibility and deck/room stop targets. Normalize limits128connections/
16stops; distinct decks and physical levels, one relation per landing, exact same
rectangular footprint. Project envelope v6 is strict and bounded; previous
envelopes/raw V2 remain unchanged, and legacy V3 migration rejects the extension.

CreateVerticalConnection reuses an existing rect room or creates two new landings
with entrance doors; ExtendVerticalConnection adds another stop. Settings and
DeleteVerticalConnection preserve room data. MoveRoom/ResizeRoom/MoveObjects
propagate geometry to every stop and rebuild horizontal route approaches inside
one transaction. All affected room/port/door/route locks and other-floor furniture
are checked before commit. DeleteRoom/DeleteDeck prune stops without deleting
other-floor rooms; relations with fewer than two stops disappear. Partial
single-floor copy/presets reject before silently losing vertical semantics.

CanonicalVerticalConnectionPanel and + Transition expose creation, kind/access/
symbol audience, extension and stop navigation. Shared verticalStopDrawing feeds
canvas and canonicalScene. Symbols follow the room layer; captions follow Labels
visibility/filter/order/opacity (critical review finding fixed with regression).
GM-only hides the symbol in player exports, not landing rooms or ordinary names.

Targeted17cases and full gate93files/1657tests passed, lint0errors/
115existingwarnings, app/scriptsTS/boundary/build1023modules. Final asset
index-hhw-KNNy.js; log /tmp/maptool-vertical-check.log. Native
[evidence](qa/prototype/vertical-connections/README.md) captures existing landing,
two/three-floor lift+stairs, synchronous movement/resize/routes, exact Undo/Redo/
Open/reload, unseen lock/obstacle rejection, non-destructive pruning and Copy
protection. Final-build Labels/deletion-warning/reload passed. Player and GM SVG
links reached Download ready, but CUA download event/downloadMedia timed out;
blob navigation is policy-blocked and was not bypassed. Downloaded-file native
acceptance remains open; shared-scene export/privacy checks passed in unit suite.

Original21rooms/46routes restored exactly, SHA
2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.
Clipboard formats/content exact; console errors empty, history empty. User5180
untouched. Owned preview5181 PTY76042, browser2/tab3 retained as Deliverable with
original map. CUA connectionSaveFrom/connectionOpenInto remain parameterized;
vertical* bindings and artifacts retain the disposable QA states. Aligned XY is
the reversible default; optional question remains unanswered.

Next: whole multi-deck assembly copy/presets and automatic multi-deck generation.
Other full-goal requirements listed above remain unfinished. Do not mark the
full goal complete.

### 2026-10-03 — Multi-deck assemblies

`EditorPreset` now has strict v1/v2 variants; v2 includes anchorDeckId and 2–16
floors with vertical connections. IndexedDB schema is unchanged, v1 supported.
`captureEditorPresetFragment` follows all landing stops (including group/pressure
closure), retaining contents, layers, scoped locks and cross-floor room references,
with one common XY origin. `preparePresetInsertion` maps physical levels relative
to the anchor, reuses unique matching floors and creates missing floors with the
active target hull/voids and fresh standard layers. All floors share bounded
placement validation and one history transaction. New identities include layers,
contents, relation/stop IDs and rich room references.

Copy/Paste and Duplicate use whole assemblies; default low-level single-floor
copy guard remains. Multi-deck Cut rejects before clipboard mutation/deletion.
My presets retains v2 and supports additive import/export; placement reports floor
count and creation behavior. Built-in Turbolift · 2 floors has two 5×5 landings,
doors and six furniture objects. New layer semantics: custom role `label` room
memberships control scoped automatic captions; old Labels remains deck-wide for
unscoped rooms. Cloned hidden/locked Labels cannot disclose copied text or lock
pre-existing rooms. AssignToLayer preserves captions; organize and legacy fallback
distinguish captions from structural membership. Critical review reproduced and
confirmed closure of caption leakage and caption-only fallback Architecture lock
bypass, with no remaining findings on the bounded fix.

Full gate94files/1670tests, lint0errors/115existingwarnings, app/scriptsTS,
generator boundary/build1023modules passed; `git diff --check` clean. Final
asset index-D6KzKgPh.js, log /tmp/maptool-assembly-check.log. Native
[evidence](qa/prototype/multi-deck-assemblies/README.md): three floors with middle
anchor, new/reused floors, repeated insertion and Duplicate, exact Undo/Redo/Open/
reload, My presets/JSON/IndexedDB, built-in turbolift, unseen lock/obstacle exact
rejection without partial floors, hidden-caption isolation and Cut protection.

Original21rooms/46routes restored exactly, SHA
2daeb1a0468e4eb169fc32fd256566da37fbd80cf7cdfce53bc7f84ea9dbe5ea.
Original three presets restored as exact exported JSON; only own two QA entries
removed. Clipboard formats/content exact, history empty, console errors empty.
Owned preview5181 PTY76042, browser2/tab3 retained as Deliverable with original
map; user5180 untouched. CUA assembly* bindings and artifacts retain QA states;
connectionSaveFrom/connectionOpenInto remain parameterized. Do not recopy Save
JSON into the clipboard after restoration without preserving/restoring it.

Next: automatic multi-deck generation and safe multi-deck Cut. Docking, networks,
advanced transforms, composition/selective regeneration, complete VTT and native
downloaded-file export acceptance remain open. Full goal remains ACTIVE.
