import { describe, expect, it } from 'vitest'

import {
  migrateMapDocumentV2ToV3,
  normalizedDocumentJson,
} from '../../domain'
import {
  acceptGeneratedMapV2,
  importGeneratedMap,
  importGeneratedMapToV3,
} from '..'
import legacyFixture from '../__fixtures__/legacy/room-route.json'
import physicalFixture from '../__fixtures__/legacy/prefixed-physical.json'
import envelopeFixture from '../__fixtures__/map-json-v2/envelope-authored.json'

function documentFrom(result: ReturnType<typeof importGeneratedMapToV3>) {
  expect(result.success).toBe(true)
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics))
  return result.document
}

describe('generated Map V3 dispatch', () => {
  it.each([
    ['unsupported format', { format: 'future-map-json', map: envelopeFixture }, '$.format'],
    ['missing map', { format: 'map-json-v2' }, '$.map'],
    ['unknown outer key', { format: 'map-json-v2', map: envelopeFixture, extra: true }, '$.extra'],
  ])('rejects %s at %s', (_label, input, path) => {
    const result = importGeneratedMapToV3(input)
    expect(result.success).toBe(false)
    if (result.success) throw new Error('Expected dispatch diagnostics')
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ path }))
  })

  it('contains outer boundary access failures at the dispatch root', () => {
    const input = {
      format: 'map-json-v2',
      get map(): unknown {
        throw new Error('map getter failed')
      },
    }

    expect(importGeneratedMapToV3(input)).toEqual({
      success: false,
      diagnostics: [{ path: '$', message: 'boundary_error: map getter failed' }],
    })
  })

  it('delegates V2 acceptance while retaining mixed-importer schema paths', () => {
    const accepted = acceptGeneratedMapV2(envelopeFixture)
    if (!accepted.success) throw new Error(JSON.stringify(accepted.diagnostics))
    expect(documentFrom(importGeneratedMapToV3({
      format: 'map-json-v2',
      map: envelopeFixture,
    }))).toEqual(accepted.accepted.document)

    const invalid = structuredClone(envelopeFixture) as unknown as Record<string, unknown>
    invalid.version = '2.0.1'
    expect(importGeneratedMapToV3({ format: 'map-json-v2', map: invalid })).toEqual({
      success: false,
      diagnostics: [{
        path: '$.map.version',
        message: 'Invalid input: expected "2.0.0"',
      }],
    })
  })
})

describe('generated Map V3 V1 compatibility', () => {
  it('preserves reciprocal door routes declared by room-port anchor door IDs', () => {
    const map = structuredClone(physicalFixture)
    Object.assign(map.decks[0].connectors[0].startAnchor, {
      doorId: 'door-physical-port-a',
    })
    Object.assign(map.decks[0].connectors[0].endAnchor, {
      doorId: 'door-physical-port-b',
    })

    const document = documentFrom(importGeneratedMapToV3({
      format: 'legacy-map-json-v1',
      map,
    }))
    expect(document.decks[0].doors.map(door => ({
      id: door.id,
      routeIds: door.routeIds,
    }))).toEqual([
      { id: 'door-physical-port-a', routeIds: ['corridor-edge-7'] },
      { id: 'door-physical-port-b', routeIds: ['corridor-edge-7'] },
    ])
  })

  it.each([
    ['active', 'map-json-v1' as const],
    ['legacy', 'legacy-map-json-v1' as const],
  ])('matches explicit old-importer migration for %s input', (_label, format) => {
    const map = structuredClone(legacyFixture)
    const input = { format, map }
    const imported = importGeneratedMap(input)
    if (!imported.success) {
      if (format === 'map-json-v1') {
        expect(importGeneratedMapToV3(input)).toEqual(imported)
        return
      }
      throw new Error(JSON.stringify(imported.diagnostics))
    }

    const expected = migrateMapDocumentV2ToV3(imported.document)
    const actual = documentFrom(importGeneratedMapToV3(input))
    expect(normalizedDocumentJson(actual)).toBe(normalizedDocumentJson(expected))
  })

  it('returns unchanged old-importer diagnostics for invalid V1 input', () => {
    const map = structuredClone(legacyFixture)
    map.version = '2.0.0'
    const input = { format: 'legacy-map-json-v1' as const, map }
    expect(importGeneratedMapToV3(input)).toEqual(importGeneratedMap(input))
  })

  it('contains V1 migration failure for a valid 17-deck import', () => {
    const map = structuredClone(legacyFixture)
    const emptyDeck = { ...map.decks[0], rooms: [], connectors: [], junctions: [] }
    map.decks = Array.from({ length: 17 }, (_, index) => ({
      ...structuredClone(emptyDeck),
      index,
      label: `Deck ${index + 1}`,
    }))

    expect(importGeneratedMapToV3({ format: 'legacy-map-json-v1', map })).toEqual({
      success: false,
      diagnostics: [{
        path: '$',
        message: 'facility-validator-cardinality-budget: document has more than 16 decks',
      }],
    })
  })
})
