# Facility Composition V3 Design

**Date:** 2026-08-02  
**Status:** Approved design  
**First implementation slice:** Freighter  
**Applies architecturally to:** Ship, station, and outpost

## Purpose

MapTool currently generates an envelope before it understands the facility's
large functional masses. Rooms receive late placement scores inside that shape,
and canonical `ZonePolygon` geometry is reconstructed from room rectangles.
This produces usable tactical maps but cannot make the exterior silhouette
explain command, habitation, cargo, engineering, docking, station sectors, or
outpost modules.

Facility Composition V3 introduces a canonical section graph before hull and
route geometry. Three to seven coarse functional sections are the editable
source of facility massing. Typed connections join those sections. Tactical
rooms and routes remain separate canonical entities inside the resulting
playable extent.

The design follows the visual and topology research in:

- `docs/research/FACILITY_COMPOSER_REFERENCE_MATRIX.md`
- `docs/research/FACILITY_CIRCULATION_TOPOLOGY_RESEARCH.md`

## Goals

1. Make facility silhouette and background structure express function at
   thumbnail and tactical scales.
2. Use one Section / Connection / Route model for ships, stations, and outposts
   while giving each archetype a distinct topology grammar.
3. Compose semantic facility topology before hull, primary circulation, and
   room placement.
4. Preserve canonical tactical `Route` as the only centerline, width,
   clearance, anchor, point, segment, and route-lock truth.
5. Support generated, manually composed, and mixed workflows with explicit
   preview, atomic commit, exact cancel, and exact Undo.
6. Separate hard structural correctness from archetype operational gates and
   advisory gameplay-quality diagnostics.

## Non-Goals

The first slice does not include:

- station or outpost production generation;
- multipolygon or hole editing in the UI;
- freeform polygon vertex editing;
- reusable part libraries, arbitrary SVG, sockets, rotation, or z-order;
- boolean subtract or structural-void authoring;
- multideck lift/ladder/trunk authoring;
- lock/key dependency graphs or complete scenario-state simulation;
- a general standalone pressure-door redesign;
- automatic conversion of legacy envelopes into sections.

The V3 schema and compiler must represent future station and outpost geometries
without ship-specific fields even though the first production proof is a
freighter.

## Terminology

- **Facility section:** a coarse functional mass such as command, cargo,
  engineering, station hub, ring sector, outpost habitat, or power module.
- **Facility connection:** a structural traversable footprint joining exactly
  two section boundaries.
- **Boundary portal:** the exact interval where a connection meets a section.
- **Facility envelope:** materialized playable extent used by current routing,
  rendering, validation, and export consumers. It is not necessarily a pressure
  hull; an outpost envelope may include exposed traversal.
- **Pressure skin:** a presentation and pressure-topology concept derived from
  pressure-bearing sections, portals, and compartments. It is distinct from the
  general facility envelope.
- **Tactical route:** the existing canonical orthogonal `Route` network used by
  rooms, doors, junctions, locks, routing, and play.

## Canonical Version Boundary

Facility composition changes authorship semantics and therefore creates
`MapDocumentV3`; it does not add optional composition fields to the finalized,
strict V2 contract.

V3 retains the document format string and uses `schemaVersion: 3`. The complete
runtime boundary is:

```ts
const MAP_DOCUMENT_V3_SCHEMA_VERSION = 3 as const

type LayerElementKindV3 =
  | LayerElementKind
  | 'facilitySection'
  | 'facilityConnection'

type LockEntityKindV3 = LayerElementKindV3 | 'layer'

interface MapDeckV3 extends Omit<
  MapDeck,
  'rooms' | 'routes' | 'pressure' | 'layers'
> {
  readonly facilityAuthorship: FacilityAuthorship
  readonly rooms: readonly RoomV3[]
  readonly routes: readonly RouteV3[]
  readonly pressure?: DeckPressureTopologyV3
  readonly layers: readonly MapLayerV3[]
}

interface LayerElementRefV3 {
  readonly kind: LayerElementKindV3
  readonly id: StableId
}

interface MapLayerV3 extends Omit<MapLayer, 'elements'> {
  readonly elements: readonly LayerElementRefV3[]
}

type LockTargetV3 =
  | { readonly kind: 'document' }
  | { readonly kind: 'deck'; readonly deckId: StableId }
  | {
      readonly kind: 'entity'
      readonly deckId: StableId
      readonly entityKind: LockEntityKindV3
      readonly entityId: StableId
    }

interface MapLockV3 extends Omit<MapLock, 'target'> {
  readonly target: LockTargetV3
}

interface MapDocumentV3 extends Omit<MapDocumentV2, 'schemaVersion' | 'decks' | 'locks'> {
  readonly schemaVersion: typeof MAP_DOCUMENT_V3_SCHEMA_VERSION
  readonly decks: readonly MapDeckV3[]
  readonly locks: readonly MapLockV3[]
}
```

V3 sections and connections:

- join the deck-wide stable-ID namespace;
- use `facilitySection` and `facilityConnection` layer references and must each
  appear exactly once in a layer;
- are valid entity lock targets for `geometry`, `connections`, `hull`, and
  `style` scopes;
- participate in dependency indexing, selection, canonical normalization, and
  deterministic fingerprint ordering before rooms and tactical routes;
- never appear in V2 parser or V2 normalization output.

Persistence exposes strict version-specific parsers plus one dispatch boundary:

```text
parseMapDocumentV2(input) -> MapDocumentV2
parseMapDocumentV3(input) -> MapDocumentV3
parseMapDocument(input):
  version 2 -> parse V2 -> pure migrateV2ToV3 -> MapDocumentV3
  version 3 -> parse V3 -> MapDocumentV3
  other     -> explicit unsupported-version diagnostic
```

The editor runtime moves to V3 after the migration prerequisite lands. It does
not propagate a `MapDocumentV2 | MapDocumentV3` union through commands and the
store. V2 serializers and normalization remain available for compatibility
tests and explicit legacy export only.

V3 decks use an explicit authorship discriminator:

```ts
type FacilityAuthorship =
  | {
      readonly kind: 'envelope-authored'
    }
  | {
      readonly kind: 'section-graph'
      readonly compilerVersion: 1
      readonly sections: readonly FacilitySection[]
      readonly connections: readonly FacilityConnection[]
    }
```

A pure V2-to-V3 migration produces `envelope-authored` decks and preserves the
normalized V2 envelope, rooms, routes, pressure topology, IDs, and geometry.
Migration never invents sections. Converting a legacy envelope into sections is
a separate explicit, previewed, undoable, and potentially lossy user action.

Migration upgrades pressure topology version `1` to version `2` without changing
existing room, hatch, or interlock relationships. Every migrated compartment
receives `facilitySectionIds: []` and `facilityConnectionIds: []`.

`envelope-authored` V3 decks preserve V2 `zonePolygons` and `Room.zoneId`.
`section-graph` decks require both to be absent/empty: sections replace zones as
the functional spatial ownership model rather than creating a competing role
geometry. Zone adjacency preferences are planning inputs consumed before V3
output, not a second canonical section graph.

## Facility Sections

```ts
interface FacilitySection {
  readonly id: StableId
  readonly role: string
  readonly geometry: MultiPolygon
  readonly pressureCompartmentId?: StableId
}
```

`role` is non-empty and extensible. Archetype grammars and render themes
interpret known roles but unknown values remain valid data.

Canonical geometry uses safe-integer fixed-point units. The V3 persisted type is
`MultiPolygon`; envelope-authored documents preserve arbitrary multipolygon and
multi-hole geometry without invoking the section-graph compiler. Compiler version
1 accepts exactly one orthogonal polygon with zero or one hole per section or
connection source. General multipolygon or multi-hole source compilation requires
a future compiler version, without a V3 schema replacement. The first editor slice
creates and edits one axis-aligned rectangle per section; unsupported section
geometry is read-only with a precise diagnostic.

Every room in a section-authored deck has one ownership reference:

```ts
interface RoomV3 extends Room {
  readonly facilitySectionId?: StableId
}
```

The field remains optional at the type level for migrated envelope-authored
decks. Section-graph validation requires every room to reference exactly one
section and requires the room geometry to be contained by that section.
Sections do not store reciprocal room ID arrays.

## Facility Connections

```ts
type FacilityConnectionKind =
  | 'sealed-neck'
  | 'covered-link'
  | 'exposed-link'
  | 'buried-link'

interface FacilityBoundaryPortal {
  readonly id: StableId
  readonly sectionId: StableId
  readonly position: IntPoint
  readonly width: number
  readonly pressureBoundary: boolean
  readonly pressureRole?: 'bulkhead'
  readonly fromCompartmentId?: StableId
  readonly toCompartmentId?: StableId
  readonly accessRole?: string
}

interface FacilityConnection {
  readonly id: StableId
  readonly kind: FacilityConnectionKind
  readonly geometry: MultiPolygon
  readonly pressureCompartmentId?: StableId
  readonly from: FacilityBoundaryPortal
  readonly to: FacilityBoundaryPortal
}
```

Connection kinds are closed versioned structural semantics. Access roles remain
extensible. Each portal lies on exactly one non-corner boundary interval. Facing
and compatible candidate handles derive from current section boundaries; V3
does not persist unused editor sockets or edge indexes.

Connection geometry is a traversable footprint, not a second route centerline.
It joins both portal intervals and does not cross unrelated section interiors.
Every connection kind participates in the general playable envelope. Kind and
portal semantics determine pressure, exposure, rendering, and archetype
validation:

- `sealed-neck`: enclosed traversable structure;
- `covered-link`: protected but not necessarily pressure-bearing traversal;
- `exposed-link`: exterior traversal inside the playable map extent;
- `buried-link`: tunnel or service traversal with distinct presentation and
  hazard semantics.

Standalone facility portals are not room-owned `Door` records. Their
pressure fields mirror the existing door-side pressure relationship at the
composition layer. Existing `Door` remains the room-port threshold model. A
facility portal and room door cannot claim the same geometric threshold. A
later pressure-domain slice may unify both behind a shared boundary-owner union
without blocking section composition.

V3 extends pressure-compartment ownership without replacing the existing
pressure graph:

```ts
interface PressureCompartmentV3 extends PressureCompartment {
  readonly facilitySectionIds: readonly StableId[]
  readonly facilityConnectionIds: readonly StableId[]
}

interface DeckPressureTopologyV3 extends Omit<
  DeckPressureTopology,
  'version' | 'compartments'
> {
  readonly version: 2
  readonly compartments: readonly PressureCompartmentV3[]
}
```

`Room.pressureCompartmentId`, `FacilitySection.pressureCompartmentId`, and
`FacilityConnection.pressureCompartmentId` must be reciprocal with the arrays on
their compartment. Portal `fromCompartmentId` and `toCompartmentId` must resolve
and differ when `pressureBoundary` is true; compiler v1 then requires
`pressureRole: 'bulkhead'`.
When `pressureBoundary` is false, pressure role and compartment endpoints are
absent.

For a pressure-boundary portal, the referenced section and containing connection
must both have pressure-compartment ownership. The unordered portal endpoint
pair must equal
`{section.pressureCompartmentId, connection.pressureCompartmentId}`; endpoint
order may reverse with portal facing. Missing, unrelated, or duplicated endpoint
ownership is invalid.

Compiler v1 does not permit facility-portal `inner-hatch` or `outer-hatch`
semantics. Airlocks and exterior hatches continue to use room-owned doors and
existing interlock groups. Supporting facility portals inside interlock groups
requires the future shared pressure-boundary owner union and a pressure-topology
version increment.

Pressure skin is the canonical boundary of the union of section and connection
geometries owned by `pressurized` or `airlock` compartments. Geometry owned by
the exterior compartment remains in the playable envelope but outside pressure
skin. This makes sealed ship/station structure and exposed outpost traversal
unambiguous without inferring pressure from connection names.

## Tactical Route Relationship

`Route` remains the sole tactical path truth. Facility connections do not store
route points, segment IDs, route IDs, anchors, clearance, or route locks.

V3 gives every route a small, deterministic semantic profile so generation and
quality diagnostics do not reverse-infer crew, freight, service, or exposure
from geometry:

```ts
interface RouteProfileV1 {
  readonly version: 1
  readonly purpose: string
  readonly traversalMode: string
  readonly exposure: 'interior' | 'covered' | 'exposed' | 'buried'
  readonly accessRole?: string
  readonly hazardRoles: readonly string[]
  readonly scenarioRoles: readonly string[]
}

interface RouteV3 extends Route {
  readonly profile: RouteProfileV1
}
```

Purpose and role strings are non-empty extensible semantics. Migration maps the
V2 `kind` to `profile.purpose`, uses `walk` and `interior`, and emits empty role
arrays. Route `kind` remains the physical/style family; the profile describes
operational use and trade-offs.

The compiler derives route-to-section and route-to-connection occupancy from
geometry:

- a route capsule inside a section belongs to that section for validation;
- a route capsule crossing between sections must fit through a connection
  footprint and both portals;
- a route may cross several connections without being split merely to satisfy
  composition metadata;
- ambiguous overlapping connections are invalid;
- moving a tactical route cannot reshape the facility envelope;
- moving a section or connection may invalidate or deterministically reroute
  affected tactical spans.

Sections may touch geometrically, but a route cannot cross their shared boundary
without a connection. A connection footprint may overlap each endpoint section
only inside its portal throat. Directly adjacent sections are valid; a
connection-only interior is optional. Attribution follows ordered portal
crossings rather than requiring a positive gap:

```text
source section interior
  -> source portal interval
  -> connection footprint (possibly zero connection-only length)
  -> destination portal interval
  -> destination section interior
```

The route centerline must cross each portal transversely and its full capsule
must remain in the union of the source section, one connection, and the
destination section. Tangency does not count as crossing. Portal throats cannot
overlap, share a center, or intersect an unrelated connection, except that the
`from` and `to` portals of the same connection may be one coincident interval on
a shared section boundary. That pair is one ordered crossing event. No third
portal or connection may overlap it, keeping attribution unique.

Existing reciprocal room-port, door, junction, corridor-point, and linked-route
relationships remain unchanged.

## Deterministic Envelope Compiler

For `section-graph` decks, compiler version 1 produces:

```text
facilityEnvelope.geometry = canonicalUnion(
  section.geometry[],
  connection.geometry[]
)
```

The envelope remains materialized in the document because existing router,
renderer, importer, validator, and export code consumes it directly. Parse and
every editor transaction recompile and require byte-identical canonical output.

Compiler version 1 specifies:

1. safe-integer fixed-point input;
2. an origin of `(0, 0)` and a `256`-canonical-unit lattice;
3. exactly one polygon with zero or one hole per section or connection source;
   excess cardinality rejects with `facility-compiler-v1-topology-limit` before
   topology edge, group, map, or sort allocation;
4. every compiler-v1 edge is orthogonal and every vertex coordinate is an exact
   multiple of `256`; off-lattice, diagonal, and self-intersecting input rejects;
5. cell-centre inclusion on lattice-aligned input, which exactly represents the
   accepted cell set without quantizing arbitrary coordinates;
6. edge contact joins occupied cells; corner-only contact remains disconnected;
7. deterministic row-major union independent of source array order;
8. bounds derived from integer min/max cell coordinates with checked safe-
   integer multiplication and explicit negative-origin support;
9. maximum width and height of `4,096` cells, maximum mask area of `4,194,304`
   cells, and maximum aggregate live compiler storage of exactly `32 MiB`;
   preflight conservatively reserves `1024` bytes per input vertex for edge
   objects, group arrays/maps, filtered arrays, sorted copies, coordinate
   sets/maps, and Fenwick storage, plus source sort storage; mask accounting
   includes union/source masks and connectivity queues, while contour accounting
   includes the boundary bitmap and output points, rings, and polygons;
   over-budget input rejects before topology allocation;
10. deterministic boundary-edge tracing with no epsilon decisions;
11. outer rings clockwise, holes counter-clockwise, with the lexicographically
    smallest `(x, y)` vertex as start and direction selected by winding;
12. polygons ordered by outer-ring minimum point then absolute area; holes use
    the same key inside their owner polygon.

Compiler v1 additionally caps one call at `32` section/connection sources and
`32 * 1024 * 1024` deterministic work units. Source `33` rejects with
`facility-compiler-source-budget` before source/ring iteration. The pure checked
estimate is:

```text
sum(each source bounding-cell area * source outer+hole edge count)
+ global mask area * (3 * source count + 2)
```

Unsafe arithmetic or an exhausted aggregate budget rejects with
`facility-compiler-work-budget` before topology or raster allocation. A direct
public validation or compile creates a fresh budget when its optional budget is
omitted. One V3 document validation budget is created before the deck loop and
threaded through every section-graph deck's materialized-envelope compilation,
section union, endpoint raster
validation, connection/section overlap, connection/connection overlap, and
route-transition capsule compilation; nested helpers cannot reset it. Facility
dependency indexing similarly shares one budget across route classifications.
Before connection and portal pair loops, a graph permits at most `32` total
sections+connections and `64` portals.

The frozen section-graph validator contract is:

```ts
FACILITY_VALIDATOR_V1 = {
  maxDecks: 16,
  maxRooms: 512,
  maxRoutes: 512,
  maxRoutePoints: 8192,
  maxGeometryVertices: 32768,
}
```

`maxDecks` applies to every public V3 document, including a V2 document after
migration. After detached snapshot creation, deck 17 rejects by container length
before normalization or Zod nested traversal. Generic dispatch first creates one
validation-neutral detached snapshot, then reads `format`, `schemaVersion`, and
for V2 the top-level `decks` property from that snapshot. It checks the cached
deck array's length before V2 Zod or any deck element. Unsupported format/version
and V2 dispatch never run V3 section-graph preflight; the selected trusted V3
path runs it against the same detached snapshot before V3 Zod. A first-read
getter failure remains a root `boundary_error`; a stateful second value cannot
alter or evade the cached cardinality decision. Direct V2
migration checks the same cached array length before mapping that array or deck
element access. The explicit `parseMapDocumentV2` compatibility API remains V2-
specific and accepts 17 otherwise valid V2 decks; generic V3 adoption rejects
them with `semantic_validation` and `facility-validator-cardinality-budget`.
The last cap aggregates room
polygon/rectangle vertices, structural-void vertices, and route points per
section-graph deck. Raw preflight runs at the
start of public construction against its detached snapshot, before V3 Zod
parsing, and before direct validation stable-ID flattening. It reads the
deck/authorship discriminator and array/ring lengths first: source 33 rejects
before preflight descends into a source or portal,
and compiler storage plus validator vertex totals reject before point-coordinate
traversal. The section-graph-specific caps do not apply to envelope-authored
decks produced by V2 migration. Missing, null, or wrong-type nested shapes defer
to strict Zod diagnostics at their exact paths. The untrusted persistence
security boundary is JSON text: every generic or version-specific JSON parser
rejects more than `16 * 1024 * 1024` characters before `JSON.parse` with
`document-json-size-budget`. Version-specific V2/V3 serializers count the one
trailing newline against the same cap. They preserve two-space pretty JSON while
it fits, deterministically fall back to compact JSON plus one newline when only
that representation fits, and throw a `TypeError` containing
`document-json-size-budget` when compact output also exceeds the cap. Object
parsers and constructors accept already
materialized plain JSON-compatible values. Their snapshot preserves ordinary
getter values across preflight, strict Zod and normalization and contains caught
access exceptions as root `boundary_error` best-effort, but does not promise
bounded or one-read behavior for hostile Proxy `ownKeys`/descriptor traps.
Deliberate validator cardinality and compiler source/live-storage/work budget
rejection is root `semantic_validation`. Trusted snapshot construction lives on
an internal module path and is not part of the public domain barrel. Preflight treats sibling collections
independently: a malformed source array, polygon outer ring, route path, route
points, pressure field, or layer field cannot suppress a present array length
that normalization or Zod will traverse.
Only section-graph deck container and nested collection entries share one
document-wide `32,768` ceiling before normalization so bounded room/route counts cannot hide unbounded
traversal. Every facility source, envelope, structural-void, forbidden-zone, and
polygon-room `MultiPolygon` charges each polygon entry, hole entry, and outer/hole
point before descending. Provenance stages, locks, zone adjacency constraints,
room-port/door/junction route IDs, route metadata, layer elements, and pressure
references consume the same ceiling. Envelope-authored documents have no lower
universal snapshot-entry cap: their untrusted persistence resource boundary is
the public `16 * 1024 * 1024` character JSON text limit. Materialized generic
dispatch creates one validation-neutral detached snapshot, reads `format`,
`schemaVersion`, and `decks` from it, and passes that same snapshot to the
selected trusted strict parser. Only the trusted V3 path applies section-graph
preflight.

Endpoint throat validation consumes its normal compiler estimate, then before
allocating its two independent masks consumes an additional exact conservative
charge:

```text
mask area * (section edge count + connection edge count + 1 overlap scan)
```

Every route classification consumes before geometry scans. For route segments
`S`, points `P`, envelope edges `E`, structural-void edges `V`, section edges
`Q`, connection edges `C`, and portal count `T`, the conservative charge is:

```text
P + S * (3E + 3V + 4Q + 3C + T) + (S * Q) * (4Q + T + 2P + S*Q)
```

This reserves capsule/ownership scans plus worst-case section-boundary candidate
and portal-event work. Ordered transition compiler calls consume additionally.
Internal, connection-only, and crossing routes all use the same non-resettable
validation budget; dependency-index classifications similarly share one budget.

Every section-graph room containment check also consumes from that validation
budget before exact geometry access. Let `I` be all room outer/hole edges, `O`
all owning-section outer/hole edges, and `H` the owning section's hole count.
Checked safe arithmetic reserves:

```text
I * (2O + (2O + 1) * O + H)
```

The first `I*O` covers room-vertex classifications, the second covers room-edge
against section-edge boundary scans, `I*(2O+1)*O` covers the worst-case midpoint
classifications induced by boundary parameters, and `I*H` covers section-hole
ownership classifications against room geometry. Charges accumulate across all
rooms and decks; exhaustion rejects before the first unreserved containment scan.

These limits bound synchronous compiler-v1 work. Async or worker compilation
requires a separate design and is not implied by this V3 foundation.

The existing dependency-free raster kernel supplies cell-centre polygon-to-mask
union semantics. V3 adds deterministic mask-to-vector contour tracing, but no
implicit dilation, simplification, chamfer, or bevel. Sections and connections
are the exact authored playable masses. A generated archetype creates tapered,
stepped, ring, or terrain-shaped source geometry before compilation; the
compiler does not invent silhouette semantics.

Facility geometry uses the finer 256-unit composition lattice while canonical
routing uses its existing 512-unit lattice. A portal that carries a tactical
route must have a center and width compatible with that route lattice and must
admit the full route capsule. Composition-only boundaries may remain on the
256-unit lattice.

Pressure skin is not inferred from the full envelope. It uses pressure section
and portal semantics so exposed outpost traversal remains playable without
being presented as pressurized hull.

## Archetype Topology Grammars

### Ship

- Functional masses follow a readable bow/aft or equivalent operational axis.
- Pressure/fire compartments segment the ship even when a longitudinal crew
  spine remains visually continuous.
- Cargo ingress, staging, and cargo sections use a freight flow that does not
  require passage through habitation or command.
- Engineering and damage-control circulation may use a narrower service bypass.
- Command, habitation, medical, and machinery should not be mandatory
  through-rooms.
- Meaningful loops support flank, retreat, service bypass, return shortcut, or
  incident-disjoint escape rather than adding equivalent parallel corridors.

### Station

- Supported motifs are modular branch, hub-spoke, segmented ring, ring-spoke,
  and docking ingress.
- Hub, ring, and spoke are graph roles, not geometry classes.
- Docking uses a controlled ingress chain before public or crew circulation.
- Pressure sectors can be isolated without deleting physical topology.
- Redundancy applies to designated critical pairs; realistic modular stations
  may intentionally contain articulation nodes.
- Cross-deck vertical trunks remain Phase 8 future work and are not representable
  by compiler-v1 deck-local connections.

### Outpost

- The facility is a cluster of pressure volumes, yards, and terrain objectives,
  not one pressure hull.
- Covered, exposed, buried, pedestrian, and vehicle traversal remain distinct.
- Logistics follows landing or gate, receiving apron, cargo, workshop, and
  processing without unnecessary crew-route overlap.
- Hazardous power, fuel, waste, or processing sections use offset branches and
  independent service/emergency access where scale permits.
- Terrain, perimeter, exposure, remote refuge, and vehicle access contribute to
  scenario topology.

## Generation Pipeline

The shared facility plan is inserted in the production occupancy generator
immediately after `generateRoomProgram()` and before hull carving freezes the
original mask:

```text
request + room program
  -> archetype facility plan
  -> sections + typed connections + route profiles
  -> deterministic envelope and pressure seeds
  -> primary tactical route skeleton
  -> section-constrained room placement
  -> branches, doors, and junctions
  -> structural, operational, and quality validation
  -> MapJSON v2
  -> strict generated-map import
  -> MapDocumentV3
```

This stage consumes existing room type, category, importance, access, exterior
intent, tags, adjacency preferences, connector hints, and circulation roles.
It must not import or revive forbidden legacy `topology.ts` or `layout.ts` in the
production path.

The facility plan drives both massing and primary circulation. It is never
reverse-inferred from finished rooms or a completed hull.

The accepted worker/import boundary remains in force. This slice versions it
instead of bypassing it:

- worker response discriminator becomes `format: 'map-json-v2'` for new output;
- `MapJSON v2` adds deck `facilityAuthorship`, section/connection records,
  `LayoutRoom.facilitySectionId`, V3 pressure membership, and route profiles;
- station/outpost output may initially emit
  `facilityAuthorship: { kind: 'envelope-authored' }`;
- the strict v2 generated-map importer produces V3 and preserves section graph
  semantics; the v1 importer remains an explicit compatibility path;
- candidate selection, worker messages, generation facade, gallery payloads,
  fixtures, and the active-generator ADR update together in the transport
  prerequisite slice.

Direct generator-to-`MapDocumentV3` output is rejected because it would silently
supersede the active production transport and importer boundary.

## Freighter-First Production Proof

The first generated composition uses five coarse sections:

1. command;
2. habitation and crew support;
3. cargo and loading;
4. engineering and power;
5. docking and transfer.

It includes:

- a segmented crew spine connecting critical functions;
- a freight flow from cargo ingress to cargo without traversing habitation or
  command;
- one meaningful service-bypass loop with a distinct width, access, exposure,
  or hazard cost;
- visible section boundaries and pressure/security thresholds;
- at least two semantically different ingress/egress interfaces where the size
  profile permits;
- deterministic room assignment and route realization.

The proof must change both recognizable hull massing and playable circulation
from one semantic facility plan. It must not merely paint sections over the
existing generic boxy hull.

Station and outpost generation remain unchanged in this slice. Compiler gold
fixtures must nevertheless cover a representative station hub/ring/spoke and a
representative outpost cluster with sealed, covered, exposed, and buried links.

## Editor Interaction

### Selection And Presentation

- The canvas remains primary; section and connection tools occupy side panels
  on desktop and bottom sheets on narrow viewports.
- Function masses use restrained role colors beneath rooms and routes.
- Facility envelope and pressure skin remain visually distinct.
- Main routes, pressure gates, and docking ingress survive fit-to-screen LOD.
  Minor branches, room doors, and junction detail appear at tactical zoom or on
  selection.
- Handles are screen-sized and do not export.
- Only the active section and its immediate handles are emphasized; the editor
  does not show a permanent cloud of polygon vertices.

### Section Gestures

- Dragging a section body translates the section, its assigned rooms, and fully
  internal tactical content as one candidate operation.
- Inter-section route spans are deterministically reconciled after translation.
- Dragging a supported edge or corner resizes section geometry only. Rooms stay
  fixed and live containment reserve indicates whether commit is possible.
- The first slice edits one axis-aligned rectangular polygon. Unsupported
  geometry is read-only with a precise explanation.
- Snapping uses canonical construction-grid units; projection to pixels occurs
  only in the view layer.

The body-drag dependency closure is exact:

- translate the section, assigned room geometry, room ports and room-owned
  doors;
- translate junctions whose incident routes and positions are wholly internal;
- translate unlocked path points of routes wholly internal to the section;
- retain crossing-route endpoints attached to moved room ports, retain every
  locked point byte-identically, and reroute affected spans between them;
- keep structural voids fixed unless a future explicit ownership model assigns
  them to a section;
- update pressure membership references but never transform pressure records,
  which contain no geometry.

If a required section, room, port, door, internal junction, or internal route
geometry is locked, body drag rejects before candidate mutation. A wholly
internal route containing any locked path point also rejects because rigid
translation and world-fixed lock semantics conflict. Crossing routes may
contain locked points; those points remain fixed and the existing locked-span
router decides whether reconciliation succeeds.

### Connections And Membership

- Creating a connection starts at a derived candidate interval on one section
  boundary and ends at a compatible interval on another.
- Preview shows connection footprint, portal widths, envelope change, pressure
  or exposure semantics, and affected routes before commit.
- Room movement previews its section assignment. Assignment changes only on
  successful room-move commit.
- Delete previews dependent rooms, connections, routes, and pressure semantics;
  no dependency cascades silently.

### Transaction Semantics

Every section or connection gesture uses a transient candidate document.
Pointer-up submits one canonical transaction containing geometry change,
envelope compilation, dependency analysis, affected-route reconciliation, and
validation.

- Success creates one Undo entry.
- `Escape`, pointer cancel, invalid containment, route failure, or compiler
  failure restores byte-identical document and history state.
- Existing locked route points remain immutable.
- Route failure reports exact route, span, and reason.
- No preview or interaction overlay is persisted or exported.

## Validation

### Parse-Time Document Invariants

1. V3 IDs share the deck-wide stable-ID namespace.
2. Section roles are non-empty; connection kinds and compiler versions are
   recognized closed discriminators.
3. Each section and connection geometry is non-empty and connected under
   compiler-v1 rules: one polygon with zero or one hole per source.
4. Section interiors do not overlap; shared boundaries are allowed.
5. Every connection references two distinct existing sections.
6. Each portal lies on exactly one valid section boundary interval.
7. Connection geometry joins both portals and does not cross unrelated section
   interiors.
8. Every section-graph room references one section and is contained by it.
9. Every route capsule remains inside section/connection playable geometry and
   outside blocking structural voids.
10. Every route crossing between sections passes through exactly one valid
    connection at that boundary.
11. Pressure and access portal semantics are internally consistent.
12. Compiled envelope exactly equals the persisted materialized envelope.
13. Compiler output is independent of source array order.
14. Pressure-compartment ownership is reciprocal for rooms, sections, and
    connections.
15. Every section and connection appears exactly once in a valid layer, and all
    entity lock targets resolve.

### Command Postconditions

- Facility edits and affected-route reconciliation are atomic.
- Locked entities and locked route points follow the exact body-drag rules.
- Rejection leaves normalized JSON, fingerprint, selection, and history
  unchanged.
- Success creates one history entry; Undo restores exact prior normalized JSON
  and Redo restores exact committed JSON.

### Archetype Generation Gates

- Required functional sections and critical room-program entries are realized;
  production cannot silently skip them.
- Every required section reaches a valid ingress and primary circulation.
- Cargo and crew/service route profiles match deterministic subtype rules.
- Pressure, security, and exposure thresholds coincide with actual facility
  connections.
- Freighter-critical section pairs remain reachable under the exact
  subtype/size failure cases declared by the generated facility plan.

Candidate selection classifies current and new signals explicitly:

- structural hard gates: envelope/component validity, containment, pressure
  consistency, orthogonality, anchors, and canonical references;
- versioned operational gates: required section/room realization, critical
  reachability, and deterministic subtype flow rules;
- advisory score/warnings: aggregate playability status, loop quality, route
  clarity, dead-end balance, landmarks, encounter shape, and other TTRPG quality
  metrics unless a named subtype rule promotes one explicitly.

The current aggregate `playabilityStatus === 'error'` must not remain an
implicit hard rejection. A structurally and operationally valid candidate may
have `hardPass: true` while carrying advisory gameplay warnings and a lower
selection score.

### Advisory Quality Diagnostics

The following begin as scored diagnostics and corpus-review signals, not
universal parser errors:

- meaningful cycles after trivial detours are collapsed;
- alternate paths with materially different cost or traversal semantics;
- critical objective reachability after selected boundary failures;
- long forced-linear sequences between decisions;
- semantically distinct entrances;
- chokepoints with conditional bypasses;
- critical or private rooms acting as sole transit nodes;
- junction landmark coverage;
- encounter spaces with useful ingress, retreat, and flank options;
- route choices that communicate likely consequences before commitment.

Thresholds may become subtype- and size-specific generation gates only after
seeded corpus review and scenario playtesting.

A structurally valid document always parses even when it receives gameplay
warnings. Advisory diagnostics are a separate deterministic API and cannot be
promoted to parser errors or generation rejection without a versioned,
documented subtype rule.

## Error Handling

Errors identify the failing entity and actionable cause. Examples:

- `facility-section-overlap`: both section IDs and overlap extent;
- `facility-portal-off-boundary`: connection ID, portal side, and position;
- `facility-envelope-stale`: expected and actual envelope fingerprints;
- `room-outside-facility-section`: room and section IDs plus required reserve;
- `route-outside-facility-connection`: route ID, segment ID, and connection ID;
- `facility-route-no-path`: route ID, failed span, and shared expansion budget;
- `facility-compiler-unsupported-geometry`: entity ID and unsupported feature.

UI diagnostics preserve the rejected base document and offer no hidden repair.
Generator candidate repair remains deterministic and bounded.

## Rendering And Export

Render layers remain semantically separate:

1. background/reference;
2. facility sections and structure;
3. facility envelope and pressure skin;
4. structural voids;
5. tactical rooms and walls;
6. tactical routes, doors, and junctions;
7. props and labels;
8. screen-only interaction overlays.

Screen, print, overview, and playable-deck scenes may use different recipes but
share canonical IDs and geometry. Grid remains the weakest persistent line.
Section handles, candidate sockets, selection halos, compiler diagnostics, and
clearance overlays never export.

## Test Strategy

### Domain And Persistence

- strict V2/V3 dispatch, unknown-field rejection, and unsupported-version
  diagnostics;
- pure V2-to-V3 envelope-authored migration preserving normalized V2 data;
- layer, lock, ID-enumeration, dependency-index, and fingerprint participation;
- malformed section, connection, portal, route-profile, pressure-membership, and
  room-membership cases;
- missing, mismatched, reversed-valid, and duplicated portal pressure endpoints;
- V3 canonical fingerprint and round-trip stability;
- compiler output under section/connection array permutations;
- compiler rejection for off-lattice, diagonal, self-intersecting, overflowing,
  over-storage, excess polygon/hole cardinality, and corner-only-connected geometry;
- negative-origin, edge-touching, hole, portal-throat, and route-tangency cases;
- coincident paired portals for adjacent sections and rejection of third-party
  portal overlap;
- 256-unit composition portals that accept or reject 512-unit route-lattice
  centerlines and full-width capsules;
- a structurally valid low-quality document that parses and reports advisory
  warnings separately;
- representative ship, station, and outpost compiler gold fixtures.

### Generation Transport

- strict `map-json-v2` worker discriminator and payload parsing;
- v1 compatibility import to envelope-authored V3;
- v2 facility authorship, membership, pressure, and route-profile preservation;
- candidate-selection, worker, gallery, and production-facade round trips;
- production-boundary enforcement with no legacy topology/layout imports.

### Generator

- deterministic freighter section roles, IDs, memberships, and connections;
- one plan drives hull massing and primary route topology;
- required section and room realization;
- cargo/crew/service flow constraints;
- meaningful service-bypass motif;
- no occupancy or route escape;
- a structurally and operationally valid but gameplay-poor candidate remains a
  hard-pass candidate with advisory warnings;
- each existing candidate metric has one tested structural, operational, or
  advisory classification;
- deliberate review of changed frozen corpus hashes.

### Editor Commands

- body drag translates assigned contents and reconciles crossing routes;
- edge resize leaves rooms fixed and rejects invalid containment;
- portal and connection creation validation;
- exact dependency closure for room ports, doors, internal junctions, internal
  routes, crossing routes, pressure references, and fixed structural voids;
- rejection for locked internal content and locked internal route points;
- locked crossing-point preservation and deterministic span rerouting;
- exact cancel and rejected transaction hashes;
- one-command exact Undo/Redo;
- deterministic IDs and affected-route order.

### Projection And UI

- detached canonical projection;
- section/connection/pressure layers and LOD;
- mouse, touch, and pen gestures;
- desktop and 390x844 mobile layouts;
- keyboard focus, cancellation, and diagnostics;
- preview equals commit for every successful gesture;
- no console/page errors during browser scenarios.

On the current Bazzite/Linux workstation, Chrome and Chromium are system
Flatpaks rather than binaries under `/opt/google/chrome`. Browser verification
must launch Flatpak Chromium headless with a local CDP port, then connect native
Python Playwright with `chromium.connect_over_cdp(...)`:

```bash
flatpak run org.chromium.Chromium \
  --headless=new \
  --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=9223 \
  --disable-gpu \
  --no-first-run \
  about:blank
```

The browser tool's default `/opt/google/chrome/chrome` lookup is not valid on
this host. Browser evidence must still use fresh contexts/pages, capture failed
responses plus console/page errors, verify horizontal overflow, and close test
pages after each journey.

### Full Gate

Run focused tests first, then the repository gate with at most two Vitest
workers:

```bash
npm run test
npm run lint
npm run typecheck
npm run check:generator-boundary
npm run build
```

## Acceptance

The first slice is accepted when:

1. a generated freighter is visibly explained by five functional masses at a
   160 px thumbnail;
2. crew, freight, and service circulation remain distinguishable without
   relying only on color;
3. docking can reach command, habitation, cargo, and engineering through valid
   tactical routes;
4. freight reaches cargo without traversing habitation or command;
5. the service bypass creates a materially different route rather than a short
   geometric detour;
6. all rooms and route capsules remain valid under the compiled envelope;
7. body move, edge resize, cancel, rejection, Undo, and Redo satisfy exact
   transaction semantics;
8. V2 documents migrate without invented composition data;
9. V3 output round-trips and recompiles byte-identically;
10. desktop and mobile browser evidence covers generation, selection, editing,
    invalid states, commit, cancel, and Undo with zero console/page errors.

## Risks And Mitigations

- **Integer polygon union and contour canonicalization:** isolate behind a
  versioned compiler with permutation and gold tests.
- **Scope expansion from V3:** land migration and compiler boundaries before UI
  behavior; keep station/outpost production out of the first slice.
- **Two pressure-boundary owners:** keep facility portals and room doors
  geometrically disjoint, make both reference the same V3 pressure compartments,
  and defer a shared owner union to a dedicated pressure-boundary design.
- **Route reconciliation complexity:** reuse canonical rerouting, shared budget,
  locked-point invariants, exact diagnostics, and atomic transaction behavior.
- **Legacy generator drift:** insert the plan only in the active occupancy path
  and retain the production-boundary check.
- **Gameplay metrics becoming arbitrary gates:** keep them advisory until corpus
  review and scenario playtests justify subtype/size thresholds.
- **Visual resemblance to references:** reuse hierarchy and abstract principles,
  never third-party authored expression or assets.
