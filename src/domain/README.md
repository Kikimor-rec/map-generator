# Domain model foundation

`MapDocumentV2` is the renderer-neutral, JSON-safe source of truth for map
semantics and geometry.

Current invariants:

- one grid cell equals exactly 1024 integer geometry units;
- geometry is independent from viewport pixels, zoom and DPI;
- rings are stored open and contain at least three distinct vertices;
- document and deck ids are unique at document scope;
- entity ids and references are validated at deck scope;
- decks own envelopes, structural voids, zones, rooms, ports, doors, routes,
  junctions, pressure topology and layers;
- route paths are orthogonal and their endpoints agree with canonical anchors;
- pressure interlocks preserve both exterior and internal airlock chains;
- stable ids reject surrounding whitespace instead of silently rewriting it;
- format, schema version and unit metadata are checked at runtime boundaries;
- migrations are intentionally kept outside this module.

`src/geometry/types.ts` owns the structural polygon types. The domain layer
re-exports them and adds the complete canonical semantic model.

`src/persistence/mapDocumentParser.ts` validates untrusted canonical JSON,
returns detached immutable documents and rejects unknown versions.

`src/persistence/generatedMapImporter.ts` imports the active `map-json-v1`
bridge and explicitly tagged legacy MapJSON. Active imports require explicit
connector representations and anchors. ID-prefix fallback, endpoint inference
and path orthogonalization exist only in the named legacy migration.
