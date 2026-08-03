import { describe, expect, it } from 'vitest'

import {
  MAP_JSON_V2_UNITS,
  MAP_JSON_V2_VERSION,
  type MapJSONV2,
} from '../../generators/mapJsonV2'

function minimalEnvelopeMap(): MapJSONV2 {
  return {
    version: MAP_JSON_V2_VERSION,
    documentId: 'document-1',
    generatorVersion: 'generator-1',
    units: MAP_JSON_V2_UNITS,
    meta: {
      name: 'Minimal map',
      archetype: 'ship',
      subtype: 'courier',
      sizeTier: 'xs',
      seed: 'seed-1',
      generatedAt: '2026-08-03T00:00:00.000Z',
      tags: [],
      ttrpgMetrics: {
        totalRooms: 0,
        totalConnectors: 0,
        estimatedCombatEncounters: 0,
        estimatedExplorationMinutes: 0,
        keyLocations: 0,
        hiddenAreas: 0,
      },
    },
    decks: [{
      id: 'deck-1',
      name: 'Deck 1',
      level: 0,
      facilityEnvelope: {
        id: 'envelope-1',
        archetype: 'ship',
        geometry: {
          polygons: [{
            outer: [
              { x: 0, y: 0 },
              { x: 1024, y: 0 },
              { x: 1024, y: 1024 },
              { x: 0, y: 1024 },
            ],
          }],
        },
      },
      facilityAuthorship: { kind: 'envelope-authored' },
      structuralVoids: [],
      zonePolygons: [],
      rooms: [],
      doors: [],
      routes: [],
      junctions: [],
      pressure: {
        version: 2,
        outsideCompartmentId: 'outside-1',
        externalEnvironment: 'vacuum',
        compartments: [{
          id: 'outside-1',
          label: 'Outside',
          kind: 'exterior',
          nominalState: 'vacuum',
          roomIds: [],
          facilitySectionIds: [],
          facilityConnectionIds: [],
        }],
        exteriorHatchDoorIds: [],
        interlockGroups: [],
      },
      layers: [],
    }],
  }
}

describe('MapJSON v2 transport contract', () => {
  it('publishes an independent exact version and unit system', () => {
    expect(MAP_JSON_V2_VERSION).toBe('2.0.0')
    expect(MAP_JSON_V2_UNITS).toEqual({
      kind: 'fixed-point-grid',
      unitsPerCell: 1024,
    })
  })

  it('is plain JSON-compatible data', () => {
    const value = minimalEnvelopeMap() satisfies MapJSONV2
    expect(JSON.parse(JSON.stringify(value))).toEqual(value)
  })
})
