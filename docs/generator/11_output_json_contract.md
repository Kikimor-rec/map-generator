# 11 — Выходной MapJSON контракт

Этот раздел описывает текущий legacy-compatible `MapJSON`, который остаётся
production transport bridge в формате `map-json-v1`. Phase 2 реализует
`MapDocumentV2`, runtime parsing, legacy migration и `importGeneratedMap`; сам
генератор по-прежнему выдаёт `MapJSON v1`, после чего persistence boundary
создаёт canonical V2 document.

Facility V3 foundation и неактивная граница `MapJSONV2` реализованы отдельно и
пока не включены в production transport. Они предоставляют строгий `MapDocumentV3`
(`schemaVersion: 3`) с `envelope-authored` / `section-graph`, route profile v1 и
pressure topology v2 memberships; compiler v1 (`256` units, `4096` cells/axis,
`4 194 304` mask cells, `32 MiB` live storage); pure
`migrateMapDocumentV2ToV3`; V2/V3 parser dispatch/serialization;
`normalizedDocumentJson`/`normalizedDocumentHash`; и
`createFacilityDependencyIndex` queries `contentsOfSection` и
`routesAffectedByConnection`; а также независимый строгий transport DTO
`MapJSONV2` версии `2.0.0` и `importGeneratedMapToV3`.

V2/V3 document serializers по-прежнему выдают two-space pretty JSON и ровно
один trailing newline для обычных документов. Полный serialized text, включая
newline, должен помещаться в parser cap `16 * 1024 * 1024` characters. Если
pretty text превышает cap, serializer детерминированно возвращает compact JSON с
одним newline; если compact text также превышает cap, serialization бросает
`TypeError` с `document-json-size-budget`, а не возвращает документ, который
невозможно открыть matching или generic JSON parser.

Production producer/worker/preview/gallery cutover на `map-json-v2` (slice 1B),
generated facility plans, production facility generation, editor/store runtime
V3 cutover (slice 1C), facility commands и canvas/UI не реализованы.
Следовательно, этот контракт не должен интерпретироваться как свидетельство
использования V3 в production: worker всё ещё выдаёт `map-json-v1`, а editor
runtime остаётся `MapDocumentV2`.

Существующие координаты rooms/connectors остаются в прежнем формате. Только
optional `deck.geometry` использует canonical geometry units:
`1 grid cell = 1024 geometry units`.

## 11.1 Верхний уровень
- `version`: exact string `"1.0.0"`
- `meta`:
  - `seed`, `archetype`, `subtype`, `styleProfile`, `sizeTier`
  - `ttrpgMetrics` (реализованный компактный срез из 08.6)
  - полный `issues` report пока не сериализуется; экспортируются
    `playabilityStatus` и `playabilityViolationCodes`
  - `generatedAt`
- `grid`:
  - `unit`, `bounds`, `origin`
- `zones`: список зон
- `decks`: массив палуб

### 11.1.1 Реализованный `meta.ttrpgMetrics`

Помимо legacy summary fields, active grid generator экспортирует:

* `playabilityStatus`;
* `connectedRoomPercent`, `isolatedRooms`;
* `deadEndRatio`, `corridorDeadEndCount`;
* `junctionCount`, `maxJunctionDegree`;
* `criticalReachability`, `reachableRoomPairPercent`;
* `alternateRoutePairPercent`, `circulationCycleRank`;
* `averageRoomRouteDistance`, `longestRoomRouteDistance`;
* `criticalRoomPairPathDistance`, `averageEntryToCriticalDistance`;
* `zoneTransitionCount`;
* `playabilityViolationCodes`.

Nullable route-distance fields равны `null`, когда для метрики нет подходящей
пары комнат. Полный отчёт с severity, room ids, actual/threshold и repair hint
не дублируется в MapJSON и доступен через
`validateTTRPGPlayability(canvas, placements, options)`.


## 11.2 Deck
- `deckId`: string
- `label`: string (например "Deck A")
- `rooms`: Room[]
- `connectors`: Connector[]
- `junctions`: Junction[]
- `layers`: Layer[]
- `geometry` (опционально; отсутствует у legacy-проектов):
  - `unitsPerCell`: `1024`
  - `facilityEnvelope`: MultiPolygon
  - `structuralVoids`: MultiPolygon[]

Текущий occupancy-first generator извлекает `facilityEnvelope` из non-VOID
tile mask и сохраняет его через этот bridge. `structuralVoids` сейчас
экспортируется как `[]`: поле и renderer поддержаны, но типы voids, их
проходимость и правила размещения ещё не интегрированы в MapJSON.

## 11.3 Room
- `id`, `type`, `importance`, `zoneId`, `deckId`
- `access`, `pressurized`, `tags`
- `geometry`:
  - `kind`: "rect"|"poly"
  - `rect`: {x,y,w,h} или `poly`: [{x,y},...]
- `ports`: Port[]
- `props` (опционально): для схематического наполнения
- `annotations` (опционально)

## 11.4 Port
- `id`
- `side`: "N"|"E"|"S"|"W"|"custom"
- `pos`: {x,y}
- `door`: {doorType, lockLevel, isBulkhead}
- `connectorId`: string|null
- `pressureRole`: `"inner-hatch"|"outer-hatch"|"bulkhead"` (optional)
- `pressureBoundary`: boolean (optional)
- `interlockGroupId`: string (optional)
- `fromCompartmentId`, `toCompartmentId`: string (optional)
- `exterior`: boolean (optional)
- exterior hatch ports use `connectorId: null`;
- legacy room/corridor ports keep a string connector ID.

## 11.5 Connector
- `id`
- `kind`
- `from`: {roomId, portId}
- `to`: {roomId, portId}
- `path`: [{x,y}, ...] (polyline)
- `widthClass`
- `access`
- `pressurizationBoundary`
- `isSecret`
- `layer`: "main"|"ventilation"|"service"|"cables"|"security"

### 11.5.1 Connector representation

Every production `MapJSON` connector serializes:

```ts
representation:
  | "physical-topology-edge-v1"
  | "room-route-v1"
```

`physical-topology-edge-v1` identifies graph edges derived from occupancy
tiles. `room-route-v1` identifies historical room-to-room paths. Fresh
occupancy output always writes the former; the retained legacy regression
writer writes the latter.

The separately retained quality pipeline produces `MapJSONCompat` only for
compatibility/regression use. Its connectors do not use this production
discriminator unless and until that output is normalized, and that writer never
enters the production UI or worker path.

The property remains optional in `LayoutConnector` only for old JSON that
predates the discriminator. During import:

1. an explicit value always wins;
2. a missing value with historical `corridor-edge-*` ID falls back to physical
   topology;
3. every other missing value falls back to room route.

Normalization is per connector, so mixed decks retain both representations.
Only room routes receive legacy coalescing and endpoint-door synthesis. The ID
prefix is a historical fallback, not a naming requirement for new physical
connectors.

## 11.6 Junction
- `id`
- `pos`: {x,y}
- `kind`: "T"|"X"|"hub"|"airlockChamber"
- `decor`: (опционально) подсказка рендеру
- `checkpoint`: boolean

## 11.7 Layer
- `id`: "main"|"ventilation"|...
- `elements`: ссылки на connectorIds/roomIds или собственные примитивы

## 11.7.1 Polygon geometry bridge

- `MultiPolygon`: `{ polygons: Polygon[] }`
- `Polygon`: `{ outer: Ring, holes?: Ring[] }`
- `Ring`: массив `{ x, y }` минимум из трёх целочисленных точек

Направления преобразования:

- canonical vector→mask: `src/geometry/rasterize.ts`;
- текущий occupancy mask→envelope: `src/generators/gridGenerator/geometry.ts`;
- geometry units→Pixi pixels: `src/ui/canvas/deckGeometry.ts`.

Mask-to-polygon conversion keeps the current occupancy generator compatible
with canonical vector geometry. Active grid maps export the archetype-specific
post-`carveHull` mask rather than one bounding rectangle. Containment,
silhouette and deterministic envelope behavior are covered by acceptance tests.
The internal grammar is still incomplete: service loops, typed structural
voids, polygon room editing and functional props remain future work.

## 11.7.2 Static pressure topology v1

Fresh grid decks may contain:

```ts
pressure: {
  version: 1,
  outsideCompartmentId: string,
  externalEnvironment: "vacuum" | "unknown",
  compartments: Array<{
    id: string,
    label: string,
    kind: "exterior" | "pressurized" | "airlock",
    nominalState: "vacuum" | "pressurized" | "cycling" | "unknown",
    roomIds: string[]
  }>,
  exteriorHatches: Array<{
    id: string,
    roomId: string,
    portId: string,
    wall: "top" | "bottom" | "left" | "right",
    position: {x: number, y: number},
    pressureRole: "outer-hatch",
    pressureBoundary: true,
    interlockGroupId: string,
    fromCompartmentId: string,
    toCompartmentId: string
  }>,
  interlockGroups: Array<{
    id: string,
    chamberRoomId: string,
    innerPortIds: string[],
    outerHatchId?: string
  }>
}
```

The block is optional for legacy documents. V1 stores a coarse main facility
compartment plus explicit airlock chambers and exterior environment.

## 11.8 Требование стабильности ID
ID должны быть стабильными для `seed`:
- формат: `{shortType}-{hash(seed + localIndex + type)}`

## 11.9 Debug/Trace (опционально)
- `debug.graph`: adjacency list
- `debug.steps`: список этапов с промежуточными метриками

## 11.10 Quality metadata v2

Свежие grid maps сохраняют в `meta.ttrpgMetrics` компактные optional metrics.

Facility structure:

- `facilityStructureStatus`, `facilityStructureViolationCodes`;
- `hullComponentCount`;
- `structuralVoidCount`, `structuralVoidCollisionCount`;
- `hullAspectRatio`, `hullSymmetryPercent`, `silhouetteFitScore`.

Pressure intent:

- `pressureCompartmentCount`, `interlockGroupCount`;
- `invalidInterlockGroupCount`;
- `pressureStatus`, `pressureViolationCodes`;
- `airlockRoomCount`, `validAirlockRoomCount`;
- `exteriorAirlockRoomCount`, `internalAirlockRoomCount`;
- `pressureBoundaryDoorCount`, `invalidPressureDoorCount`;
- `exteriorHatchCount`, `unresolvedExteriorHatchCount`.

Поля optional для legacy imports. Свежий selector требует их и записывает
`candidateSelection.schemaVersion = 2`,
`evaluatorVersion = "grid-candidate-v2"`.

Salt дочернего seed намеренно остаётся `"grid-candidate-v1"`: изменение
quality evaluation не должно менять само семейство generated candidates.

Для свежей static topology `validAirlockRoomCount` учитывает chamber
compartment, общий interlock и корректный внешний люк. Selector не принимает
кандидат с `unresolvedExteriorHatchCount > 0`. Legacy-документ без
`deck.pressure` сохраняет прежнюю room-side проверку и warning совместимости.

## 11.11 Production profile and selection metadata

`meta.candidateSelection` is written for maps returned by the production
facade. Its `requestedCandidates` follows the exact Draft/Standard/Polish
profile table; it also records evaluated/passed/rejected counts, master and
selected seeds, selected numeric index, Pareto rank, balanced score, three
objectives, and stable reason codes.

The production worker transports the same document only as:

```ts
{ type: "COMPLETE", requestId, format: "map-json-v1", map }
```

There is no alternate `bestCandidate` document shape.

## 11.12 Canonical production import boundary

`MapJSON` remains the generator transport bridge. Product persistence uses
`MapDocumentV2` after the pure `importGeneratedMap` boundary in
`src/persistence/generatedMapImporter.ts`.

Active `{ format: "map-json-v1" }` input requires:

- exact bridge version `1.0.0`;
- deck geometry and pressure topology;
- explicit connector representation and endpoint anchors;
- orthogonal paths whose anchor coordinates match their path endpoints and
  referenced ports or junctions.

Historical connector-prefix inference, room-route endpoint synthesis and
diagonal-path orthogonalization are restricted to explicitly tagged
`legacy-map-json-v1` input and recorded in document provenance. Canonical
coordinates use fixed-point units, stable source entity IDs are preserved, and
invalid input returns diagnostics without changing editor state.

## 11.13 Implemented inactive `MapJSONV2` boundary

`MapJSONV2` is an independent strict transport DTO with exact version `2.0.0`
and fixed-point units (`1024` units per cell). Its complete nested facility,
room, door, route, pressure-v2, layer and generation metadata inputs are consumed
by:

```ts
importGeneratedMapToV3({ format: "map-json-v2", map })
```

The direct V2 path materializes one read-once detached snapshot, enforcing
section-graph collection bounds before element traversal, and maps supplied
canonical semantics to `MapDocumentV3` without inference, synthesis, repair, or
unit conversion. The same API accepts `map-json-v1` and `legacy-map-json-v1` by
calling the unchanged `importGeneratedMap` boundary and then
`migrateMapDocumentV2ToV3`, preserving existing V1 compatibility behavior.

V2 `meta.name`, `meta.tags`, `meta.ttrpgMetrics` and optional
`meta.candidateSelection` are validated transport-only review data. They are
intentionally not persisted into `MapDocumentV3`; only metadata fields represented
by the V3 document and import provenance contracts are mapped by this API.

This is slice 1A only. No production generator, worker, preview, or gallery emits
`map-json-v2` yet; that cutover is slice 1B. The editor/store/persistence runtime
remains V2 until slice 1C.
