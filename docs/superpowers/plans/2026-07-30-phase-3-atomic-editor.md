# Phase 3 Plan: Atomic Editor Foundation

**Status:** Complete (local verification)
**Authoritative roadmap:** `docs/EXECUTION_ROADMAP.md`

## Outcome

A generated canonical document can be applied and edited through typed atomic
commands. Committed document state has one owner, transient preview/view state
is not historical, and failed or cancelled work leaves the normalized document
hash unchanged.

## Decisions

1. `MapDocumentV2` is the only semantic document accepted by new editor APIs.
2. Zustand owns committed document, history and transient editor slices.
3. History uses Immer patches/inverse patches and records before/after hashes.
4. Commands are serializable discriminated values, not mutable command classes.
5. Dependency indexes are derived, deck-scoped caches and are never persisted.
6. Phase 3 reconciles only route endpoint changes that preserve existing
   orthogonal topology. Moves requiring new bends return
   `route-reconciliation-required`; Phase 4 owns rerouting.
7. Ports and doors remain wall-local. Commands derive endpoint positions from
   room geometry plus port side/offset.
8. Gesture previews are detached candidates keyed by a base document hash.
9. `Escape`, `pointercancel`, stale preview and command failure discard preview;
   they do not perform compensating entity mutations.
10. Legacy `MapProject` compatibility may exist only at an explicit adapter
    boundary during UI migration, never as a second committed semantic store.

## Slices

### A. Pure Command Core

- Add normalized document JSON/hash helpers.
- Add typed transactions and commands: apply generated map, move room, resize
  room, attach endpoint and detach endpoint.
- Update all reciprocal references atomically.
- Validate the complete candidate before returning success.
- Suppress semantic no-ops.

### B. Dependency Index

- Derive room/port/door/junction/route relationships from route anchors.
- Include directed downstream corridor-point dependencies.
- Include pressure compartment and interlock references.
- Return deterministic immutable query results.

### C. Canonical Zustand Store

- Replace the unused legacy Zustand implementation with document, history,
  view and interaction slices.
- Commit one prepared transaction as one history entry.
- Verify hashes before apply/undo/redo and rebuild dependency indexes.
- Keep selection, viewport and preview out of history.

### D. Production Integration

- Generation preview stores `MapDocumentV2` from `importGeneratedMap`.
- Apply uses one `ApplyGeneratedMap` transaction and is undoable.
- Open/save/autosave use strict canonical parser/serializer.
- Failed import cannot dispatch a document replacement.

### E. First Gesture Adapter

- Migrate rectangular room move/resize to transient canonical previews.
- Commit once on pointer release.
- Cancel on Escape and pointer cancellation.
- Disable or retain legacy-only tools behind an explicit compatibility adapter
  until their command equivalents are migrated.

## Implementation Result (2026-07-30)

Completed and locally verified:

- Slices A-E, including production bootstrap, persistence and rectangular room
  gesture wiring;
- ownership-safe preview cancellation, all-layer lock enforcement and preview
  discard on command rejection;
- generated endpoint lock semantics and attached-room move/undo journeys for
  ship, station and outpost;
- detached one-way `MapDocumentV2` projection for the current Pixi canvas;
- strict canonical generation apply, open/save/autosave, baseline loading and
  undo/redo in production;
- room move/resize preview and commit from `MapCanvas`, with cancellation on
  Escape, `pointercancel`, blur, visibility loss and tool change;
- explicit legacy-autosave compatibility mode and disabled unsupported semantic
  tools rather than a second writable canonical document.

The production integration must not dispatch both a canonical command and a
legacy semantic replacement. That would create two committed documents and is
not an acceptable intermediate state.

## Test Plan

1. Dependency queries are deck-scoped, deterministic and cycle-safe.
2. Every reference command updates reciprocal references or rejects atomically.
3. Move/resize preserve wall-local ports, doors and pressure IDs.
4. A move requiring a new route bend returns a typed failure and unchanged hash.
5. One transaction adds one history entry; no-op adds none.
6. Undo restores exact normalized JSON/hash; redo restores the committed result.
7. New execution after undo clears redo; rejected/no-op execution does not.
8. View and preview updates do not alter history or committed hash.
9. Escape, pointer cancellation and stale previews preserve document/history.
10. Ship, station and outpost complete `generate -> import -> apply -> move -> undo`.
11. Invalid open/autosave cannot replace the current document.
12. `npm run check` passes under Node 22.

Current local evidence: `npm run check` passes with 43 test files / 421 tests;
lint reports no errors, and typecheck, generator-boundary verification and build
complete successfully.
