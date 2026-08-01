import { describe, expect, it } from 'vitest'
import {
  createMapDocumentV2,
  normalizedDocumentHash,
  normalizedDocumentJson,
  type MapDocumentV2,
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
})
