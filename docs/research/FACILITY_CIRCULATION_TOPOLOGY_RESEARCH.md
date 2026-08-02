# Facility Circulation Topology Research

**Research date:** 2026-08-02  
**Scope:** Source-backed circulation principles for ship, station, and outpost
facility composition. This is research evidence, not the implementation
contract.

## Evidence Policy

- **Observed:** directly stated or depicted by a cited source.
- **Inferred:** a MapTool design recommendation synthesized from sources.
- Public material was treated as untrusted evidence. No source geometry,
  authored map, illustration, font, or asset should become a runtime asset or
  gold fixture.
- Safety rules cited for ships and spacecraft inform fictional layouts; they do
  not make MapTool output compliant with any real regulation.

## Real Facility Principles

### Ships And Spacecraft

Observed:

- Ship subdivision, watertight boundaries, closures, and damage-control plans
  make compartment topology operational rather than decorative.
  - https://www.imo.org/en/OurWork/Safety/Pages/ShipDesignAndStability-default.aspx
  - https://www.ecfr.gov/current/title-46/part-97/subpart-97.36
- Fire boundaries separate accommodation and control spaces from cargo,
  machinery, storage, and other hazards.
  - https://www.imo.org/en/OurWork/Safety/Pages/summaryofsolaschapterii-2-default.aspx
  - https://www.ecfr.gov/current/title-46/part-92/subpart-92.07
- Normally occupied ship spaces require remote escape alternatives where
  applicable; long dead-end corridors are restricted.
  - https://www.ecfr.gov/current/title-46/part-92/subpart-92.10
- NASA spacecraft guidance distinguishes nominal, contingency, emergency,
  suited, equipment, and assisted-crew movement. Emergency paths should avoid
  dead ends and remain identifiable after failures (NASA-STD-3001 Vol. 2 Rev.
  B, sections 8.3.1–8.3.9).
  - https://standards.nasa.gov/sites/default/files/standards/NASA/B/0/nasa-std-3001_vol_2_rev_b.pdf
- ISS node modules are connector hubs; airlocks are transitional compartments
  with separate equipment and crew-lock functions.
  - https://www.nasa.gov/wp-content/uploads/2017/09/np-2015-05-022-jsc-iss-guide-2015-update-111015-508c.pdf
- The ILO shipboard accident-prevention code calls for clear passage and safe
  access around cargo operations. The stronger vehicle/pedestrian separation
  rule used below is a MapTool inference also supported by the cited HSE
  workplace-transport guidance.
  - https://www.ilo.org/resource/accident-prevention-board-ship-sea-and-port
  - https://www.ilo.org/sites/default/files/wcmsp5/groups/public/%40ed_protect/%40protrav/%40safework/documents/normativeinstrument/wcms_107798.pdf

Inferred:

- A small freighter may use a readable longitudinal crew spine, but pressure and
  fire boundaries should segment it.
- Cargo movement should connect loading interfaces, staging, and cargo masses
  without requiring travel through habitation or command.
- Engineering and damage-control circulation benefit from a narrower service
  route or bypass with different access and hazard costs.
- Bridge, reactor, medbay, armory, and private quarters should not become the
  only route through a facility.
- Airlocks are connection volumes with two pressure thresholds, not door icons.

### Stations And Habitats

Observed:

- ISS and Gateway use specialized modules attached through multi-port nodes;
  docking interfaces and nodes can become circulation hubs.
  - https://www.nasa.gov/international-space-station/international-space-station-assembly-elements/
  - https://www.esa.int/Science_Exploration/Human_and_Robotic_Exploration/International_Space_Station/Building_the_International_Space_Station3
  - https://www.nasa.gov/reference/gateway-about/
- NASA-sponsored settlement studies include ring, hub, spoke, and axial-docking
  organizations.
  - https://ntrs.nasa.gov/citations/19770014162
- ISS leak isolation closes hatches and compares pressure changes by module.
  Emergency safe-haven routes may terminate at docked crew vehicles.
  - https://www.nasa.gov/blogs/spacestation/2020/09/29/crew-continues-troubleshooting-as-tests-isolate-small-leak/
  - https://www.nasa.gov/blogs/spacestation/2021/11/17/crew-operations-aboard-space-station-return-to-normal/
- Emergency egress markings distinguish routes and remain usable after power
  loss.
  - https://ntrs.nasa.gov/citations/20110016463

Inferred:

- Station grammar should support modular branches, hub-spoke, segmented ring,
  and ring-spoke motifs without requiring every station to use every motif.
- Pressure isolation, traversal availability, and security access are separate
  connection semantics.
- Critical ingress, safe-haven, operations, and maintenance pairs may require
  alternate routes, while realistic ISS-like profiles may intentionally retain
  articulation nodes.
- Docking is an ingress chain: vehicle or exterior, interface, pressure
  threshold, arrival section, then distribution circulation.

### Surface Outposts

Observed:

- Antarctic station planning separates functional buildings, logistics,
  science areas, support infrastructure, and terrain-constrained movement.
  - https://www.usap.gov/news/documents/McMurdoMasterPlan_2.1.pdf
  - https://www.nsf.gov/od/opp/updates/nsf-releases-final-south-pole-station-master-plan
- Concordia separates noisy/workshop/social and quiet/sleep/lab/medical
  functions into two towers linked by an enclosed walkway. Remote instruments,
  tunnels, runway, and redundant power create a network beyond the core.
  - https://www.esa.int/Science_Exploration/Human_and_Robotic_Exploration/Concordia/Welcome_to_Concordia2
- Halley VI is a linear chain of specialized linked modules.
  - https://www.bas.ac.uk/polar-operations/sites-and-facilities/facility/halley/halley-research-station-module-layout/
- Antarctic emergency planning distributes muster points, shelters, clothing,
  food, and equipment so loss of one building does not remove every refuge.
  - https://www.antarctica.gov.au/antarctic-operations/stations-and-field-locations/amenities-and-operations/fire-prevention/
  - https://www.antarctica.gov.au/antarctic-operations/field/tents-shelters-and-huts/
- NASA lunar concepts use multiple connected habitat units, redundant airlocks,
  pressurized rovers, and distinct EVA-access systems.
  - https://ntrs.nasa.gov/citations/20080014092
  - https://ntrs.nasa.gov/citations/20230000121
  - https://ntrs.nasa.gov/citations/20080026000
- Industrial guidance separates pedestrian and vehicle routes, controls
  crossings, and balances short material movement against hazard separation and
  emergency access.
  - https://www.hse.gov.uk/workplacetransport/separating.htm
  - https://www.hse.gov.uk/comah/sragtech/techmeasplantlay.htm

Inferred:

- Outposts are clusters of pressure volumes and exterior/covered/buried links,
  not one pressure hull.
- Cargo and vehicle movement should have a distinct logistics spine with
  controlled crew-route crossings.
- Hazardous power, fuel, waste, and processing sections should sit on offset
  branches with independent service or emergency access.
- Terrain, exposure, perimeter sectors, and remote refuges participate in route
  topology and scenario costs.

## TTRPG And Video-Game Route Principles

Observed:

- Joining branches into meaningful loops supports alternate approaches,
  retreat, flanking, and threat avoidance; excessive equivalent links become
  featureless sprawl.
  - https://thealexandrian.net/wordpress/13103/roleplaying-games/xandering-the-dungeon-part-2-xandering-techniques
  - https://thealexandrian.net/wordpress/13113/roleplaying-games/xandering-the-dungeon-part-3-the-philosophy-of-xandering
  - https://slyflourish.com/simpler_jaquay_style_maps.html
- Multiple entrances create strategic choices before entry. Modern and sci-fi
  examples include loading docks, airlocks, hangars, maintenance hatches,
  windows, and damaged access points.
  - https://thealexandrian.net/wordpress/34950/roleplaying-games/thought-of-the-day-xandering-on-the-small-scale
- The source demonstrates that a locked obstacle can admit keys, lock-picking,
  force, destruction, and unanticipated player solutions.
  - https://thealexandrian.net/wordpress/1118/roleplaying-games/three-clue-rule
- Information, choice, and impact are all required for meaningful decisions.
  Two visually identical paths with identical consequences do not create useful
  choice.
  - https://www.bastionland.com/2018/09/the-ici-doctrine-information-choice.html
- Exploration procedures use time, noise, distance, and environmental change as
  costs. Spatial clues telegraph adjacent threats and destinations.
  - https://cairnrpg.com/second-edition/wardens-guide/dungeon-exploration/
  - https://cairnrpg.com/second-edition/wardens-guide/knowledge-and-perception/
- Dead Cells authors a constrained concept graph before procedural geometry;
  unconstrained generation produced inconsistent spaces.
  - https://deepnight.net/tutorial/the-level-design-of-dead-cells-a-hybrid-approach/
- Useful procedural cycles can be classified as parallel routes, gated hubs,
  lock/key circuits, detours, or return shortcuts.
  - https://www.boristhebrave.com/2021/04/10/dungeon-generation-in-unexplored/
- Critical paths identify mandatory beats but should remain embedded in
  plausible architecture.
  - https://book.leveldesignbook.com/process/layout/criticalpath/
- Risk/reward routes, readable arenas, vistas, and retreat paths support
  planning rather than doorway camping.
  - https://mikebarclay.co.uk/my-level-design-guidelines/
  - https://book.leveldesignbook.com/process/combat/encounter/

Inferred:

- Generate semantic topology before geometry.
- Mandatory progression should not depend on one opaque solution; facility
  gates may support credentials, override, force, remote systems, or alternate
  paths according to scenario rules.
- Classify every added cycle as a tactical flank, service bypass, return
  shortcut, patrol ring, or redundant emergency route. Reject trivial loops.
- Differentiate alternate routes by distance, access, visibility, noise,
  exposure, hazard, traversal mode, or resource cost.
- Place intentional chokepoints at understandable pressure, security, cargo,
  crew, and hazardous-system boundaries. A tactical chokepoint should not become
  a single-solution scenario choke.
- Reveal important route differences through signs, windows, noise, machinery,
  pressure indicators, hazard markings, landmarks, or previews.
- Use topology to pace transit, decisions, encounters, recovery, objectives, and
  extraction instead of assigning encounters independently to rooms.

## Shared MapTool Grammar

The evidence supports one common model with archetype-specific composition
rules:

| Concept | Ship | Station | Outpost |
|---|---|---|---|
| Section | Pressure/fire compartment or functional mass | Module, hub, ring sector, spoke landing | Building, pressure module, yard, terrain objective |
| Connection | Sealed neck, airlock, hatch, lift | Hatch, spoke, ring joint, dock vestibule, trunk | Covered link, exposed walk, road, tunnel, checkpoint |
| Route | Crew spine, cargo flow, service bypass, escape | Public ring, service path, safe-haven route, patrol | Pedestrian, vehicle, utility, refuge, terrain approach |
| Typical motif | Segmented longitudinal chain with selected loops | Branch, hub-spoke, segmented ring, ring-spoke | Cluster, protected core, satellite branch, terrain loop |

Common validation should distinguish:

- structural validity: references, containment, portals, pressure boundaries;
- operational validity: ingress, cargo/service flows, evacuation, isolation;
- gameplay quality: meaningful loops, alternate costs, landmarks, scenario
  choices, and pacing.

Numeric gameplay thresholds should initially remain corpus diagnostics and
review signals. The sources support qualitative properties, not universal loop,
entrance, or encounter counts.

## Limitations

- Maritime and industrial rules vary by facility class, jurisdiction, and date.
- Space-habitat studies include concepts not proven by built facilities.
- Practitioner essays and developer talks are design evidence, not controlled
  experiments.
- Ship, station, and outpost grammar requires seeded corpus review and scenario
  playtests before quality metrics become hard generation gates.
