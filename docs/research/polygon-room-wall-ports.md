# Polygon room wall-port contract

Status: cardinal editor wall contract implemented and verified.
Last verified: 2026-10-03. Domain schemas: MapDocumentV2 schema2,
MapDocumentV3 schema3; generator transport MapJSONV2 2.0.0.

## Established legacy behavior

`mapDocumentV2.RoomPort` stores cardinal side and fractional offset only;
`getRoomPortPosition` accepts `RectRoomGeometry`. Structural polygon-room/port
metadata can normalize, but polygon anchor validation skips the rectangular
position check. It does not establish a real polygon boundary position.

`mapDocumentV3.preflightMapDocumentV3SectionGraphsV1` rejects polygon rooms with
ports as unsupported boundary thresholds. V3 `FacilityBoundaryPortal` supplies
absolute position/width for facility-section connections; it is a separate
contract and does not define room-wall ports. V2→V3 migration preserves existing
metadata and does not synthesize polygon wall placement.

The production V2 writer materializes rectangular occupancy, side/offset and wall
positions. Editor transforms/copy/presets and furniture door approaches currently
guard against unsupported polygon ports. Removing those guards alone would leave
geometry and routing semantics unproven.

## Impact and contract boundary

The original contour slice used existing polygon geometry and protected ported rooms. Connecting arbitrary walls requires an explicit, versioned location
on the actual boundary and rules for split/remove/deformation, corner ambiguity,
outward direction, door width/approach and movement. The implementation must carry
these semantics through strict file/transport acceptance, anchors/routing,
rendering/export, copying/presets/clipboard and V3 migration/preflight. Old readers
must not silently drop the new placement and accept a disconnected map.

Do not choose a room bounding-box side as a substitute. Revisit when room-port,
geometry or file/transport versions change, or before implementing polygon doors.

## Local sources

- `src/domain/mapDocumentV2.ts`: RoomGeometry/RoomPort, validateAnchor,
  getRoomPortPosition.
- `src/domain/mapDocumentV3.ts`: FacilityBoundaryPortal,
  preflightMapDocumentV3SectionGraphsV1.
- `src/domain/mapDocumentMigration.ts`: V2 room/port migration.
- `src/generators/gridGenerator/mapJsonV2Writer.ts`: validateRectangularPlacement,
  roomWallPosition, roomWallOffset and roomRectGeometry.
- `src/persistence/generatedMapV2Acceptance.ts` and generatedMapV3Importer.ts.
- `src/domain/editorCommands.ts`, editorObjectCopy.ts, editorPresets.ts,
  editorProps.ts: current wall-placement guards and approach logic.

## Implementation and test plan

Use an editor-only `boundary` descriptor (component, optional courtyard, edge)
with offset measured from the edge's first vertex. Cardinal side is the validated
outward normal, taking winding and holes into account. Polygon doors use horizontal
or vertical walls; diagonal door approaches require a later routing contract.
Positions round to the nearest canonical unit. Legacy rect offsets are unchanged.
The strict editor envelope v5 carries these descriptors; raw V2/old envelopes and
V3 migration must reject them, never discard them. Generator transport remains
2.0.0. Legacy polygon ports without a descriptor stay protected.

Contour edits remap unchanged/split walls by the existing world position. A local
corner/edge deformation can retain the edge and fraction; ambiguous corners,
removed walls and unsupported diagonals reject the whole transaction. Connections,
door/port locks, furniture approaches and exterior hatches remain validated.
Routing may exempt only the named wall from the terminal capsule, retaining every
other concave wall, component and courtyard as an obstacle.

Verify normals for both windings/holes, wrong indices/sides/corners, exact endpoint
validation, rectangle conversion and door-bearing edge drag/reroute; blocked concave
egress, locks and invalid edits must preserve the baseline. Verify strict v5 and
unchanged legacy file behavior, migration rejection, copy/preset/clipboard/history,
canvas/shared export positions. Then run the project check and built native
Open/door/shape/move/history/Save/reload flows, restoring the user's original map.

## Verified outcome

Editor envelope v5 now preserves the explicit boundary descriptor. Legacy raw V2
and envelopes v1–v4 retain their strict schema; migration to V3 explicitly rejects
editor boundaries and caches source decks once. No transport/dependency/runtime
cutover occurred. Door projection, scene export, transforms, copy/presets/clipboard
and endpoint reconnect consume the actual wall. Legacy polygon ports with no
boundary stay unsupported in the editor.

Canonical open rings without duplicate vertices are required for explicit anchors;
normalizing away a vertex must never reinterpret an index. Per-room vertex/port
work is bounded before repeated wall calculations. Local deformation is restricted
to one vertex or two adjacent vertices with unchanged ring length; otherwise the
old physical position must resolve inside a surviving cardinal edge. Openings
must fit the chosen edge. Unsupported/removal/corner cases reject atomically.
The terminal capsule exempts the named wall only, so a second concave arm, hole or
component cannot become a tunnel.

Full check: 91files/1625tests, lint0errors/115existingwarnings, app/scripts TS,
production boundary and build1019modules. Critical review reproduced a route
connections-lock bypass through contour editing; adding every moved port's routes
to the lock assertion closed it, with failing-before/passing-after regression and
native unchanged-byte rejection. [Built acceptance](../qa/prototype/polygon-doors/README.md).
Revisit this contract before diagonal doors, wall identity beyond local edits,
V3 transport/editor migration or rotated/scaled room-and-route assemblies.
