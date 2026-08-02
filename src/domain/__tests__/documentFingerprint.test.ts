import { describe, expect, it } from 'vitest'
import {
  createMapDocumentV2,
  migrateMapDocumentV2ToV3,
  normalizedDocumentHash,
  normalizedDocumentJson,
  type FacilityAuthorship,
  type MapDocumentV2,
  type MapDocumentV3,
  type RouteV3,
} from '..'

function minimalDocument(): MapDocumentV2 {
  return createMapDocumentV2({
    id: 'fingerprint-document',
    archetype: 'outpost',
    provenance: {
      source: 'test',
      sourceVersion: '1',
      seed: 'abc',
      stages: [{ name: 'layout', version: '1' }],
    },
    decks: [
      {
        id: 'deck',
        name: 'Deck',
        level: 0,
        facilityEnvelope: {
          id: 'hull',
          archetype: 'outpost',
          geometry: {
            polygons: [
              {
                outer: [
                  { x: 0, y: 0 },
                  { x: 10, y: 0 },
                  { x: 10, y: 10 },
                  { x: 0, y: 10 },
                ],
                holes: [],
              },
            ],
          },
        },
      },
    ],
  })
}

function reverseObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseObjectKeys)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, child]) => [key, reverseObjectKeys(child)])
  )
}

function facilityDocument(): MapDocumentV3 {
  const migrated = migrateMapDocumentV2ToV3(minimalDocument())
  const facilityAuthorship: FacilityAuthorship = {
    kind: 'section-graph',
    compilerVersion: 1,
    sections: [
      { id: migrated.decks[0].id, role: 'module', geometry: migrated.decks[0].facilityEnvelope.geometry },
    ],
    connections: [{
      id: migrated.decks[0].facilityEnvelope.id,
      kind: 'covered-link',
      geometry: migrated.decks[0].facilityEnvelope.geometry,
      from: {
        id: migrated.id,
        sectionId: migrated.decks[0].id,
        position: { x: 0, y: 0 },
        width: 1,
        pressureBoundary: false,
      },
      to: {
        id: migrated.decks[0].facilityEnvelope.id,
        sectionId: migrated.decks[0].id,
        position: { x: 1, y: 0 },
        width: 1,
        pressureBoundary: false,
      },
    }],
  }
  const route: RouteV3 = {
    id: migrated.id,
    kind: 'corridor',
    layerId: migrated.decks[0].id,
    width: 1,
    clearance: 0,
    startAnchor: { kind: 'free', position: { x: 1, y: 1 } },
    endAnchor: { kind: 'free', position: { x: 2, y: 1 } },
    path: {
      kind: 'orthogonal',
      points: [
        { id: migrated.id, position: { x: 1, y: 1 }, locked: false },
        { id: migrated.decks[0].id, position: { x: 2, y: 1 }, locked: false },
      ],
      segmentIds: [migrated.decks[0].facilityEnvelope.id],
    },
    linkedRouteIds: [],
    profile: {
      version: 1,
      purpose: 'crew',
      traversalMode: 'walk',
      exposure: 'interior',
      hazardRoles: [],
      scenarioRoles: [],
    },
  }
  return {
    ...migrated,
    decks: [{ ...migrated.decks[0], facilityAuthorship, routes: [route] }],
  }
}

describe('document fingerprint', () => {
  it('recursively orders object keys while preserving array order', () => {
    const document = minimalDocument()
    const reordered = reverseObjectKeys(document) as MapDocumentV2

    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(document))
    expect(normalizedDocumentJson(reordered)).toBe(normalizedDocumentJson(document))
    expect(normalizedDocumentJson(document)).toContain(
      '"outer":[{"x":0,"y":0},{"x":10,"y":0},{"x":10,"y":10},{"x":0,"y":10}]'
    )
  })

  it('returns a deterministic FNV-1a diagnostic without replacing JSON equality', () => {
    const document = minimalDocument()
    const reordered = reverseObjectKeys(document) as MapDocumentV2
    const changed = structuredClone(document)
    changed.provenance.seed = 'different'

    expect(normalizedDocumentHash(document)).toMatch(/^[0-9a-f]{8}$/)
    expect(normalizedDocumentHash(reordered)).toBe(normalizedDocumentHash(document))
    expect(normalizedDocumentJson(changed)).not.toBe(normalizedDocumentJson(document))
    expect(normalizedDocumentHash(changed)).not.toBe(normalizedDocumentHash(document))
  })

  it('fingerprints V3 facility sections, connections, and route profiles', () => {
    const document = facilityDocument()
    const sectionChanged = structuredClone(document)
    const connectionChanged = structuredClone(document)
    const profileChanged = structuredClone(document)
    if (sectionChanged.decks[0].facilityAuthorship.kind !== 'section-graph'
      || connectionChanged.decks[0].facilityAuthorship.kind !== 'section-graph') {
      throw new Error('facility fingerprint fixture changed')
    }
    ;(sectionChanged.decks[0].facilityAuthorship.sections[0] as { role: string }).role = 'habitat'
    ;(connectionChanged.decks[0].facilityAuthorship.connections[0] as {
      kind: 'covered-link' | 'exposed-link'
    }).kind = 'exposed-link'
    ;(profileChanged.decks[0].routes[0].profile as { purpose: string }).purpose = 'cargo'

    for (const changed of [sectionChanged, connectionChanged, profileChanged]) {
      expect(normalizedDocumentJson(changed)).not.toBe(normalizedDocumentJson(document))
      expect(normalizedDocumentHash(changed)).not.toBe(normalizedDocumentHash(document))
    }
  })

  it('recursively orders V3 object keys without changing its fingerprint', () => {
    const document = facilityDocument()
    const reordered = reverseObjectKeys(document) as MapDocumentV3

    expect(normalizedDocumentJson(reordered)).toBe(normalizedDocumentJson(document))
    expect(normalizedDocumentHash(reordered)).toBe(normalizedDocumentHash(document))
  })
})
