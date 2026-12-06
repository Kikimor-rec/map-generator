import { describe, expect, it } from 'vitest'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { normalizeEditorDocument } from '../../domain/editorDocument'
import { normalizedDocumentJson } from '../../domain/documentFingerprint'
import { parseMapDocumentV2Json, serializeMapDocumentV2 } from '../mapDocumentV2Persistence'
import { parseEditorProjectJson, serializeEditorProject } from '../editorProjectPersistence'

function project() {
  const map = createBlankCanonicalDocument('project', 'Карта')
  return normalizeEditorDocument({ ...map, annotations: [{
    id: 'note' as typeof map.id, deckId: map.decks[0].id, layerId: map.decks[0].layers[0].id,
    text: 'Терминал — улика\n<script>alert("x")</script>', position: { x: -1024, y: 0 },
    width: 8192, fontSize: 384, visibility: 'gm',
  }] })
}

describe('editor project file compatibility', () => {
  it('retains exact legacy V2 bytes without notes and opens legacy maps unchanged', () => {
    const legacy = createBlankCanonicalDocument('legacy', 'Корабль')
    const text = serializeMapDocumentV2(legacy)
    expect(serializeEditorProject(legacy)).toBe(text)
    expect(serializeEditorProject({ ...legacy, annotations: [] })).toBe(text)
    const result = parseEditorProjectJson(text)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Legacy map did not open')
    expect(normalizedDocumentJson(result.document)).toBe(normalizedDocumentJson(legacy))
  })

  it('round-trips the complete editor snapshot while old V2 readers reject it explicitly', () => {
    const source = project()
    const text = serializeEditorProject(source)
    expect(parseMapDocumentV2Json(text).ok).toBe(false)
    const result = parseEditorProjectJson(text)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Project did not open')
    expect(normalizedDocumentJson(result.document)).toBe(normalizedDocumentJson(source))
    expect(Object.isFrozen(result.document.annotations![0].position)).toBe(true)
    expect(result.document.annotations![0].text).toBe(source.annotations![0].text)
  })

  it('rejects unknown fields, unsupported versions, altered core maps and dangling metadata', () => {
    const saved = JSON.parse(serializeEditorProject(project()))
    const mutations = [
      { ...saved, schemaVersion: 2 }, { ...saved, extra: true },
      { ...saved, map: { ...saved.map, annotations: saved.annotations } },
      { ...saved, annotations: [{ ...saved.annotations[0], extra: 'unknown' }] },
      { ...saved, annotations: [{ ...saved.annotations[0], layerId: 'missing' }] },
      { ...saved, annotations: [{ ...saved.annotations[0], roomId: 'missing' }] },
      { ...saved, annotations: [{ ...saved.annotations[0], id: saved.map.decks[0].id }] },
      { ...saved, annotations: [saved.annotations[0], saved.annotations[0]] },
      { ...saved, annotations: [{ ...saved.annotations[0], visibility: 'public' }] },
      { ...saved, annotations: [{ ...saved.annotations[0], text: ' '.repeat(10) }] },
    ]
    for (const value of mutations) {
      const result = parseEditorProjectJson(JSON.stringify(value))
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error('Corrupt project unexpectedly accepted')
      expect(result.diagnostics.length).toBeGreaterThan(0)
    }
  })
})
