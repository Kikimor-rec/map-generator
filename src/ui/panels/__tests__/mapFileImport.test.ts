import { describe, expect, it, vi } from 'vitest'
import { createMapDocumentV2, stableId } from '../../../domain'
import { serializeEditorProject } from '../../../persistence/editorProjectPersistence'
import { normalizedDocumentJson } from '../../../domain/documentFingerprint'
import { createBlankCanonicalDocument } from '../../../store/editorDocumentController'
import { serializeMapDocumentV2 } from '../../../persistence/mapDocumentV2Persistence'
import { MAX_MAP_FILE_BYTES, prepareMapFileImport, readMapFile } from '../mapFileImport'

describe('map file import preparation', () => {
  it('prepares a supported saved document without changing its content', () => {
    const document = createBlankCanonicalDocument('import-test', 'Корабль — QA')
    const result = prepareMapFileImport(serializeMapDocumentV2(document))
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(normalizedDocumentJson(result.document)).toBe(normalizedDocumentJson(document))
    expect(result.summary).toEqual({ name: 'Корабль — QA', decks: 1, rooms: 0, routes: 0, annotations: 0, props: 0, groups: 0, roomNotes: 0, notebook: false })
    expect(result.mapBounds.width).toBeGreaterThan(0)
  })

  it('rejects damaged, unsupported and unrenderable files before they can replace a map', () => {
    const source = createBlankCanonicalDocument()
    const polygonRoom = createMapDocumentV2({
      ...source,
      decks: [{ ...source.decks[0], rooms: [{
        id: 'polygon-room', type: 'generic', name: 'Polygon', ports: [],
        geometry: { kind: 'polygon', geometry: { polygons: [{
          outer: [{ x: 1024, y: 1024 }, { x: 2048, y: 1024 }, { x: 1536, y: 2048 }],
        }] } },
      }] }],
    })
    const supported = prepareMapFileImport(serializeMapDocumentV2(polygonRoom))
    expect(supported).toMatchObject({ ok: true, summary: { rooms: 1 } })
    if (!supported.ok) throw new Error(supported.message)
    expect(normalizedDocumentJson(supported.document)).toBe(normalizedDocumentJson(polygonRoom))
    const portedPolygon = createMapDocumentV2({ ...polygonRoom, decks: polygonRoom.decks.map(deck => ({ ...deck, rooms: deck.rooms.map(room => ({ ...room, ports: [{ id: stableId('unsupported-port'), side: 'north', offset: .5, mode: 'fixed', routeIds: [] }] })) })) })
    for (const text of ['{', '{}', JSON.stringify({ ...source, schemaVersion: 999 }), serializeMapDocumentV2(portedPolygon)]) {
      const result = prepareMapFileImport(text)
      expect(result).toMatchObject({ ok: false })
      if (result.ok) throw new Error('Unexpected supported file')
      expect(result.message.length).toBeGreaterThan(0)
    }
  })

  it('includes furniture and equipment in the v3 open preview', () => {
    const map = createBlankCanonicalDocument('props-import')
    const deck = map.decks[0], layerId = deck.layers.find(layer => layer.role === 'props')!.id
    const text = serializeEditorProject({ ...map, props: [{ id: stableId('chair'), deckId: deck.id, layerId,
      templateId: 'chair', name: 'Chair', position: { x: 2048, y: 2048 }, width: 384, height: 384, rotation: 37, visibility: 'player' }] })
    expect(prepareMapFileImport(text)).toMatchObject({ ok: true, summary: { props: 1 } })
  })

  it('reports persisted v4 groups in Open preview', () => {
    const blank = createBlankCanonicalDocument('groups-import'), deck = blank.decks[0]
    const map = createMapDocumentV2({ ...blank, decks: [{ ...deck, rooms: ['a','b'].map((name,index) => ({
      id: stableId(name), type: 'generic', name, ports: [], geometry: { kind: 'rect' as const, x: (4+index*8)*1024, y: 4096, width: 4096, height: 4096 },
    })) }] })
    const groups = [{ id: stableId('module'), deckId: deck.id, name: 'Module', members: ['a','b'].map(name => ({ kind: 'room' as const, id: stableId(name) })) }]
    expect(prepareMapFileImport(serializeEditorProject({ ...map, groups }))).toMatchObject({ ok: true, summary: { rooms: 2, groups: 1 } })
  })

  it('checks file size before reading and reports file read failures', async () => {
    const text = vi.fn(async () => '{}')
    await expect(readMapFile({ size: MAX_MAP_FILE_BYTES + 1, text })).rejects.toThrow('16 MiB')
    expect(text).not.toHaveBeenCalled()
    await expect(readMapFile({ size: 10, text: async () => { throw new Error('disk failure') } }))
      .rejects.toThrow('Could not read')
    const saved = serializeMapDocumentV2(createBlankCanonicalDocument())
    await expect(readMapFile({ size: saved.length, text: async () => saved })).resolves.toBe(saved)
  })
})
