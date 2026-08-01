# Phase 2 Plan: Canonical Document and Import Boundary

**Status:** Complete (local Node 22 gate verified 2026-07-30)
**Authoritative roadmap:** `docs/EXECUTION_ROADMAP.md`

## Outcome

Generation, persistence, validation, and future editor commands exchange one
strict `MapDocumentV2`. Raw JSON and generator bridge objects never replace
application state before parsing, migration, and reference validation succeed.

## Decisions

1. Finalize schema version 2 now. The existing envelope-only V2 was never a
   production persistence format and is not accepted as a complete document.
2. Facility geometry belongs to a deck. Entity IDs are unique within their
   deck; document and deck IDs are unique at document scope.
3. Canonical coordinates use fixed-point geometry units only:
   `1 cell = 1024 units`.
4. Extensible semantics such as room type, zone role, layer role, route kind,
   and door semantic are preserved as non-empty strings.
5. Structural discriminators such as document version, anchor kind, geometry
   kind, connector representation, pressure role, and pressure version are
   closed and rejected when unknown.
6. Active `MapJSON` requires explicit connector representation. Prefix-based
   inference is allowed only in the explicitly tagged legacy migration.
7. Parsing and migration are pure. Failed preparation cannot mutate or replace
   the current document; atomic application belongs to Phase 3.
8. Missing generator document/deck IDs are derived deterministically from
   source provenance. Existing source entity IDs remain byte-identical.
9. Anonymous generated structural voids receive deterministic IDs and explicit
   compatibility defaults rather than invented functional semantics.
10. Runtime validation uses Zod plus semantic reference validation.

## Implementation Slices

### Slice A: Complete Domain Model

- Extend `src/domain/mapDocumentV2.ts` with decks, rooms, ports, doors, routes,
  junctions, pressure, layers, locks, and provenance.
- Keep geometry normalization and add coordinate, path, offset, uniqueness, and
  cross-reference invariants.
- Preserve canonical values without editor-specific enums or pixel geometry.

### Slice B: Runtime Parsing and Serialization

- Add `src/persistence/mapDocumentParser.ts` accepting `unknown`.
- Reject unknown versions, malformed geometry, duplicate IDs, and dangling
  references with path-addressable diagnostics.
- Add deterministic serialization/round-trip helpers.

### Slice C: Generated and Legacy Import

- Add `importGeneratedMap` for the active `map-json-v1` bridge.
- Convert bridge coordinates to canonical geometry units.
- Preserve exact anchors, pressure topology, exterior hatches, and provenance.
- Add an explicitly tagged legacy MapJSON migration where connector
  representation fallback is isolated.

### Slice D: Fixtures and Gate

- Add complete canonical and retained legacy JSON fixtures.
- Test ship, station, and outpost generation through canonical round-trip.
- Test unknown semantic preservation, unknown version rejection, stable IDs,
  malformed-input safety, and complete exterior-airlock chains.
- Add the new suites to the existing `npm run check` gate automatically through
  Vitest discovery.

## Test Plan

1. Complete canonical document parses and round-trips without hash changes.
2. Duplicate IDs and every dangling reference class are rejected.
3. Unknown extensible semantic strings survive; unknown closed discriminators
   fail with a field path.
4. Active ship, station, and outpost candidates import deterministically.
5. Explicit connector representation wins regardless of ID shape.
6. Missing connector representation fails for active input and migrates only
   for tagged legacy input.
7. Legacy room-route, prefixed physical, and mixed connector fixtures migrate
   independently per connector.
8. Failed parse/import leaves both source input and an existing document hash
   unchanged.
9. Pressure outside compartment, outer hatch, chamber, inner ports, and
   interlock references survive JSON serialization and reparsing.
10. `npm run check` passes under Node 22.

## Completion Gate

- Active and retained legacy fixtures migrate and round-trip.
- Stable IDs and semantic values follow the documented preservation policy.
- Canonical import code contains no `as any` or ID-prefix shape guessing.
- Malformed imports only return diagnostics.
- Pressure and exterior-hatch chains remain fully resolvable after round-trip.

## Verification Evidence

- `npm run check` passed in a clean Node 22 container.
- Vitest: 36 files, 364 tests passed.
- ESLint: 0 errors; 128 pre-existing warnings.
- TypeScript typecheck passed.
- Production generator boundary check passed for both entry points.
- Vite production build passed with 536 modules transformed.
