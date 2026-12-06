import { describe, expect, it } from 'vitest'
import type { MapJSONV2 } from '../../generators/mapJsonV2'
import { GENERATED_VERTICAL_FEATURE, formatGeneratedVerticalTag, parseGeneratedVerticalTag } from '../../generators/generatedVerticalTags'
import { reifyGeneratedVerticalConnections } from '../generatedVerticalConnections'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { prepareEditorTransaction, type EditorCommand } from '../../domain/editorCommands'
import type { EditorDocument } from '../../domain/editorDocument'
import { parseEditorProjectJson, serializeEditorProject } from '../../persistence/editorProjectPersistence'

const U = 1024

function ready(base: EditorDocument, command: EditorCommand): EditorDocument {
  const result = prepareEditorTransaction(base, { commands: [command] })
  if (result.status !== 'ready') throw new Error(result.message)
  return result.candidate
}

function source(deckCount = 2): EditorDocument {
  let document = createBlankCanonicalDocument('generated-vertical')
  for (let index = 1; index < deckCount; index += 1) {
    document = ready(document, { type: 'CreateDeck', deckId: document.decks[0].id, newDeckId: `deck-${index}`, name: `Deck ${index}`, level: -index })
  }
  for (const deck of document.decks) {
    document = ready(document, { type: 'CreateRoom', deckId: deck.id, roomId: `landing-${deck.id}`, name: 'Landing', roomType: 'generic', geometry: { kind: 'rect', x: 8 * U, y: 8 * U, width: 4 * U, height: 4 * U } })
  }
  return document
}

function payloadFor(document: EditorDocument, tagsByDeck: readonly string[][]): MapJSONV2 {
  return {
    meta: { tags: [GENERATED_VERTICAL_FEATURE] },
    decks: document.decks.map((deck, index) => ({
      id: deck.id,
      rooms: deck.rooms.map(room => ({ id: room.id, geometry: room.geometry, tags: room.id.startsWith('landing-') ? tagsByDeck[index] : [] })),
    })),
  } as unknown as MapJSONV2
}

describe('generated vertical tags and reification', () => {
  it('formats and strictly parses the current tag version', () => {
    const tag = formatGeneratedVerticalTag({ shaftId: 'main_1', kind: 'lift', access: 'public', visibility: 'player' })
    expect(tag).toBe('maptool:vertical:1:lift:public:player:main_1')
    expect(parseGeneratedVerticalTag(tag)).toEqual({ shaftId: 'main_1', kind: 'lift', access: 'public', visibility: 'player' })
    for (const invalid of ['maptool:vertical:2:lift:public:player:main', 'maptool:vertical:1:lift:public:player:bad.id']) {
      expect(() => parseGeneratedVerticalTag(invalid)).toThrow()
    }
  })

  it('keeps the exact legacy document when no markers are present', () => {
    const document = source()
    const payload = { meta: { tags: [] }, decks: [] } as unknown as MapJSONV2
    expect(reifyGeneratedVerticalConnections(payload, document)).toBe(document)
  })

  it.each([2, 3])('reifies a %i-floor shaft with common aligned stops', deckCount => {
    const document = source(deckCount)
    const tag = formatGeneratedVerticalTag({ shaftId: 'main', kind: 'lift', access: 'public', visibility: 'player' })
    const result = reifyGeneratedVerticalConnections(payloadFor(document, Array.from({ length: deckCount }, () => [tag])), document)
    expect(result.verticalConnections).toHaveLength(1)
    expect(result.verticalConnections![0]).toMatchObject({ name: 'Main lift', kind: 'lift', access: 'public', visibility: 'player' })
    expect(result.verticalConnections![0].stops).toHaveLength(deckCount)
  })

  it('preserves restricted GM service connections through v6 save and open', () => {
    const document = source()
    const tag = formatGeneratedVerticalTag({ shaftId: 'service', kind: 'service', access: 'restricted', visibility: 'gm' })
    const result = reifyGeneratedVerticalConnections(payloadFor(document, [[tag], [tag]]), document)
    expect(result.verticalConnections![0]).toMatchObject({ name: 'Service shaft', kind: 'service-shaft', access: 'restricted', visibility: 'gm' })
    const parsed = parseEditorProjectJson(serializeEditorProject(result))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.document.verticalConnections).toEqual(result.verticalConnections)
  })

  it('rejects incomplete tags, duplicate deck stops, and forged projection geometry', () => {
    const document = source()
    const tag = formatGeneratedVerticalTag({ shaftId: 'main', kind: 'lift', access: 'public', visibility: 'player' })
    const missingMarker = payloadFor(document, [[tag], [tag]])
    ;(missingMarker.meta.tags as string[]).splice(0)
    expect(() => reifyGeneratedVerticalConnections(missingMarker, document)).toThrow()
    expect(() => reifyGeneratedVerticalConnections(payloadFor(document, [[tag, tag], [tag]]), document)).toThrow()
    const forged = structuredClone(payloadFor(document, [[tag], [tag]]))
    ;(forged.decks[1].rooms[0].geometry as { x: number }).x += U
    expect(() => reifyGeneratedVerticalConnections(forged, document)).toThrow()
  })

  it('rejects marker-only payloads, partial shafts, and invalid landing geometry', () => {
    const document = source()
    expect(() => reifyGeneratedVerticalConnections({ meta: { tags: [GENERATED_VERTICAL_FEATURE] }, decks: [] } as unknown as MapJSONV2, document)).toThrow()
    const tag = formatGeneratedVerticalTag({ shaftId: 'main', kind: 'stairs', access: 'public', visibility: 'player' })
    expect(() => reifyGeneratedVerticalConnections(payloadFor(document, [[tag], []]), document)).toThrow()
    const polygon = structuredClone(payloadFor(document, [[tag], [tag]]))
    ;(polygon.decks[0].rooms[0] as unknown as { geometry: unknown }).geometry = { kind: 'polygon', geometry: { polygons: [] } }
    expect(() => reifyGeneratedVerticalConnections(polygon, document)).toThrow()
  })

  it('rejects contradictory shaft properties', () => {
    const document = source()
    const lift = formatGeneratedVerticalTag({ shaftId: 'shared', kind: 'lift', access: 'public', visibility: 'player' })
    const stairs = formatGeneratedVerticalTag({ shaftId: 'shared', kind: 'stairs', access: 'public', visibility: 'player' })
    expect(() => reifyGeneratedVerticalConnections(payloadFor(document, [[lift], [stairs]]), document)).toThrow()
  })

  it('rejects a three-floor shaft with a missing deck stop', () => {
    const document = source(3)
    const tag = formatGeneratedVerticalTag({ shaftId: 'main', kind: 'lift', access: 'public', visibility: 'player' })
    expect(() => reifyGeneratedVerticalConnections(payloadFor(document, [[tag], [tag], []]), document)).toThrow()
  })
})
