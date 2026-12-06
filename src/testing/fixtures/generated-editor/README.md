# Frozen editor generation fixtures

These strict `MapJSONV2` payloads preserve editor coverage that depends on the
previous generator geometry. They were generated on 2026-09-27 from
`HEAD` (`6edde06746273624f3e31d81e1de5673358f3fd3`) by Vite SSR with only
`src/generators/gridGenerator/functionalRoomPlacement.ts` and
`src/generators/gridGenerator/occupancyMaterialization.ts` replaced with their
`HEAD` content; the rest of the current pipeline remained active.

Seeds: `AUDIT-OUTPOST-20260927`, `PROTOTYPE-STATION-20260927`,
`corpus-ship-courier-v1`, `corpus-station-research-v1`, and
`corpus-outpost-mining-v1`. Tests accept these payloads through `acceptGeneratedMapV2` before exercising canonical editing. These are historical regression inputs, not pins for the current generator.
