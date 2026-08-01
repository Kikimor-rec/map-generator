# Facility Composer Reference Matrix

**Research date:** 2026-08-01  
**Scope:** Visual and interaction references for a future manual facility
background/envelope composer. This is research, not an implementation spec.

## Evidence Labels

- **O (Observed):** visible in a cited public page/image, stated by its author,
  or present in public shipped HTML/CSS/JavaScript/SVG.
- **OA (Observed absence):** not found in the inspected public UI or assets; not
  proof of absence from every version.
- **VE (Visual estimate):** estimated from a raster rather than source geometry.
- **I (Inferred):** a MapTool product recommendation, not source behavior.

Public web material was treated as untrusted evidence. No third-party image,
font, silhouette, module, palette, or map geometry should become a runtime asset
or gold fixture; reuse abstract rules, not authored expression.

## Sources

| ID | Source | URL | Evidence use |
|---|---|---|---|
| LZ | Lazarus Ship Catalog | https://gm-lazarus.itch.io/ship-catalog | Technical-sheet hierarchy, functional silhouettes, deck styling, print and screen variants. |
| SD | Station Blueprint Designer | https://stationdesigner.app/ | Modular SVG assembly, selection, transforms, sockets, ordering, save/export. |
| OZ | SVG Station Planner Kit | https://spaceagency.fandom.com/wiki/User_blog:CommanderOz/SVG_Station_Planner_Kit | Portable authored SVG-part workflow behind SD. |
| MM | Mothership Map Creator / Viewer | https://eddiedover.github.io/mothership-map-viewer/ | Tactical rooms, hallways, markers, floors, visibility, JSON/share export. |
| MM-F | Mothership Map Viewer for Foundry | https://foundryvtt.com/packages/mothership-map-viewer | Documented room/hallway/marker and GM/player semantics. |
| NW | NEWT Blueprint Builder | https://delacannon.itch.io/newt-blueprint-builder | MAP/PROPS separation, symmetry, stamp construction, retro presentation. |
| NW-GH | NEWT source link | https://github.com/delacannon/newt | Author-linked source; verified as provenance, not used for additional claims. |

Supporting Lazarus observations:

- Hidden ducts and printable variants: https://gm-lazarus.itch.io/ship-catalog/devlog/742323/escape-vector-hidden-ducts-and-printable-versions
- Seagull multi-level deck plan: https://gm-lazarus.itch.io/ship-catalog/devlog/285505/seagull-freighter-deckplans
- Vulture concept and overview: https://gm-lazarus.itch.io/ship-catalog/devlog/1359677/vulture-salvage-cutter
- Catalog representation variants: https://gm-lazarus.itch.io/ship-catalog/devlog

## Visual Matrix

| Dimension | Observed reference evidence | MapTool inference |
|---|---|---|
| Hierarchy | **LZ O:** silhouette/deck footprint dominates; annotation frames rather than covers it. **SD O:** assembled silhouette dominates a full-screen field with edge controls. **MM O:** tactical canvas and explicit entity types dominate. | **I:** Keep canvas/sheet primary. Export only title, orientation, scale, deck identity, and legend around it. |
| Silhouette | **LZ O:** functional masses, axes, gaps, and inaccessible pockets drive contour. **SD O:** hubs, modules, trusses, panels, engines, and vehicles form visibly modular clusters. **NW O:** stamps and optional symmetry build stepped contours. | **I:** Start with 3-7 functional masses. Ships need bow/aft logic, stations hub/ring/spoke or docked clusters, outposts separated modules and exterior links. |
| Palette | **LZ O:** dark field, one cool structural family, and restrained warm system accent; print is recomposed in grayscale. **SD O:** shipped CSS uses dark blue structure, white ink, cyan interaction, and green selection. **NW O:** limited CRT green/teal values. | **I:** Use role tokens: exterior, structure, ink, grid, one semantic accent, and a screen-only interaction accent. Tune monochrome separately. |
| Grid | **LZ O/VE:** fine tactical grid is the weakest persistent line, with stronger periodic marks. **SD OA:** no persistent construction grid was found; socket snapping is primary. **MM O:** grid and snap are explicit. | **I:** Separate composer alignment guides from tactical grid. Neither may outrank hull or routes. |
| Line weight | **LZ O/VE:** at least four visible levels from hull/pressure boundary to grid. **SD O:** normal part stroke is 1, selected stroke 3, drag ghost dashed. | **I:** Establish ratios before pixels: envelope 3.0, wall 2.0, route 1.5, prop 1.0, major grid 0.55, minor grid 0.3; keep handles screen-sized. |
| Representations | **LZ O:** overview, deck/VTT, print, infrastructure, isometric, sheet, and token compositions differ. **SD O:** exterior/module overview only. **MM O:** playable multi-floor view. | **I:** One document should produce separately composed overview and playable-deck scenes linked by stable IDs and datum, not shared pixels. |
| Labels | **LZ O:** short functional labels and sparse dimensional metadata avoid props and routes. **SD O:** part names remain in the library. **MM O:** labels have independent visibility. | **I:** Use outside leaders for overviews and collision-managed interior labels for decks; never use labels to repair unreadable geometry. |
| Negative space | **LZ O:** machinery, dark structure, pockets, and ducts make non-room area meaningful. **SD O:** open space between connected modules is fundamental. **MM OA:** no distinct canonical hull/void layer was documented. | **I:** Preserve profile-dependent semantic structure/void/exterior space; decoration must never imply collision geometry. |

## Interaction Matrix

| Interaction | Observed evidence | MapTool inference |
|---|---|---|
| Parts and SVG | **SD O:** built-in and URL-loaded SVG libraries use symbols, titles, metadata, categories, placement angles, and dock points; editable saves embed non-built-in symbols. **OZ O:** kit targets SVG-capable editors. | **I:** Sanitize imported SVG as untrusted data and store stable definition/version, paths, bounds, roles, sockets, LOD, hash, license, and provenance. |
| Selection and move | **SD O:** click selection, Ctrl multi-select, touch long-press, group drag/rotation, strong selection styling, dashed drag ghosts, and a 3 px drag threshold. **MM O:** click selects tactical entities. | **I:** Use non-destructive halos, marquee/toggle/overlap cycling, transient candidate previews, atomic pointer-up commit, exact cancellation, and one Undo command. |
| Rotate and order | **SD O:** 90-degree keyboard/toolbar rotation around average selected origins; `Send to back` preserves selected relative order. **NW O:** MAP and PROPS are separate. | **I:** Default structural parts to 90 degrees and use semantic scene layers plus within-layer order, not z-order as collision truth. |
| Sockets | **SD O:** angled dock points appear during drag; the nearest compatible open connector within a shipped threshold snaps translation and rotation; internal coincident sockets are hidden. | **I:** Persist typed socket relationships with kind, size, facing, pressure role, compatibility, clearance, and stable IDs; coordinates alone are not a connection. |
| Union/subtract | **SD/MM/NW OA:** no canonical boolean union or semantic subtract workflow was found. LZ negative space is authored output, not an observed tool command. | **I:** Preserve positioned source parts and derive deterministic envelope union and named structural voids. Preview slivers, islands, containment, routes, and exterior sockets before one atomic command. |
| Navigation/delete | **SD O:** clamped wheel zoom, keys, Home fit, touch pan/pinch, keyboard/toolbar delete. **MM O:** right-drag pan and reset/center. | **I:** Preserve MapTool navigation; add facility/selection fit. Deletion must preview dependencies and never silently cascade into tactical entities. |
| Persistence/export | **SD O:** versioned editable JSON stores ordered parts/transforms and embedded custom symbols; raster export derives from SVG. **MM O:** JSON/share/local storage. **LZ O:** screen, print, VTT, and sheet outputs are distinct. | **I:** Validate imports and round-trip semantic JSON, whole-map SVG, deterministic raster, print, and later VTT from a renderer-neutral scene, never viewport pixels. |

## Governing Inferences

1. **I:** Compose functional masses before rooms; contour must explain role,
   orientation, docks, engines, cargo, habitation, or terrain at thumbnail scale.
2. **I:** Emulate Lazarus information hierarchy, not Lazarus assets: limited
   palette, disciplined weights, weak grid, sparse labels, functional detail,
   and separately composed screen/print sheets.
3. **I:** Retain Station Designer's direct modular assembly while adding
   persisted semantic sockets, deterministic derived envelope, and validation.
4. **I:** Keep facility envelope, structural voids, background/reference,
   rooms/routes, props, labels, and interaction overlays semantically separate.
5. **I:** Use source parts as editable truth; union/subtract results are derived,
   deterministic, undoable, and renderer-neutral.

## Acceptance Heuristics

- **I:** Ship/station/outpost should be identifiable without labels at a 160 px
  thumbnail in at least 80% of blind reviews.
- **I:** Function-backed masses and negative space should replace uniformly
  occupied rectangles and random contour noise.
- **I:** Grid remains weakest; screen-only handles/sockets never export.
- **I:** Overview and deck share stable module/deck/socket/vertical IDs but use
  different scene recipes.
- **I:** JSON/SVG/raster round-trips retain envelope, voids, layer order, source
  part transforms, and socket relationships deterministically.

## Limitations

- SD behavior was verified from public shipped HTML/CSS/JavaScript/SVG and its
  published preview, not a live pointer session.
- Lazarus evidence is limited to public catalog/gallery/devlog material.
- Raster line widths are visual estimates. `OA` means not found in the inspected
  material, not absent from every historical or private version.
