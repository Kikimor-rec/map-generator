import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_FREIGHTER_HULL } from '../../domain/freighterHull'
import type { EditorDocument } from '../../domain/editorDocument'
import { captureEditorPreset } from '../../domain/editorPresets'
import { stableId } from '../../domain/mapDocumentV2'
import { generateMap } from '../../generators/generator'
import { createEditorStore } from '../../store/editorStore'
import { applyGeneratedMapToEditor, createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createStrictTestProductionGenerationDependencies } from '../../testing/productionGenerationDependencies'
import { buildAcceptedGenerationPreview } from '../../ui/panels/generationPanelModel'
import { acceptGeneratedMapV2 } from '../generatedMapV2Acceptance'
import { parseEditorProjectJson, serializeEditorProject } from '../editorProjectPersistence'

const plan = { cargoLength: 'extended', dockingSide: 'starboard' } as const
let document: EditorDocument

beforeAll(() => {
  const dependencies = createStrictTestProductionGenerationDependencies('2026-12-06T00:00:00.000Z')
  const generated = generateMap({ seed: 'composed-map', qualityProfile: 'draft', freighterHull: plan }, dependencies)
  const accepted = acceptGeneratedMapV2(generated.map)
  if (!accepted.success) throw new Error('Expected a valid generated freighter')
  document = buildAcceptedGenerationPreview(accepted.accepted, { kind: 'freighter-v1', plan }).applyDocument
  expect(() => buildAcceptedGenerationPreview(accepted.accepted, { kind: 'freighter-v1', plan: DEFAULT_FREIGHTER_HULL })).toThrow(/hull/i)
})

describe('saved deck composition', () => {
  it('survives Apply, Save/Open and exact Undo/Redo', () => {
    const store = createEditorStore()
    const blank = createBlankCanonicalDocument()
    store.getState().loadDocumentBaseline(blank)
    expect(applyGeneratedMapToEditor(store, document).status).toBe('ready')
    const saved = serializeEditorProject(store.getState().document!)
    expect(JSON.parse(saved).schemaVersion).toBe(7)
    expect(parseEditorProjectJson(saved)).toMatchObject({ ok: true, document: {
      facilityCompositions: [{ deckId: document.decks[0].id, kind: 'freighter-v1', plan }],
    } })
    expect(store.getState().undo()).toBe(true)
    expect(serializeEditorProject(store.getState().document!)).toBe(serializeEditorProject(blank))
    expect(store.getState().redo()).toBe(true)
    expect(serializeEditorProject(store.getState().document!)).toBe(saved)
  })

  it('rejects duplicate, missing, mismatched and malformed composition metadata', () => {
    const saved = JSON.parse(serializeEditorProject(document))
    const original = saved.facilityCompositions[0]
    for (const facilityCompositions of [
      [original, original],
      [{ ...original, deckId: 'missing-deck' }],
      [{ ...original, plan: DEFAULT_FREIGHTER_HULL }],
      [{ ...original, plan: { ...original.plan, arbitrary: true } }],
    ]) {
      expect(parseEditorProjectJson(JSON.stringify({ ...saved, facilityCompositions })).ok).toBe(false)
    }
  })

  it('detaches composition atomically without changing the map geometry', () => {
    const store = createEditorStore()
    store.getState().loadDocumentBaseline(document)
    const { id: deckId, facilityEnvelope } = document.decks[0]
    const shifted = facilityEnvelope.geometry.polygons[0].outer.map(point => ({ ...point, x: point.x + 1024 }))
    expect(store.getState().executeTransaction({ commands: [{
      type: 'UpdateHullOutline', deckId, polygonIndex: 0, points: shifted,
    }] })).toMatchObject({ status: 'rejected', message: expect.stringMatching(/detach/i) })
    const saved = serializeEditorProject(store.getState().document!)
    expect(store.getState().executeTransaction({ commands: [{ type: 'DetachFacilityComposition', deckId }] }).status).toBe('ready')
    expect(store.getState().document?.facilityCompositions).toBeUndefined()
    expect(store.getState().document?.decks[0].facilityEnvelope).toEqual(facilityEnvelope)
    expect(store.getState().undo()).toBe(true)
    expect(serializeEditorProject(store.getState().document!)).toBe(saved)
  })

  it('copies a room out of a composed hull into a standalone preset', () => {
    const deck = document.decks[0]
    const room = deck.rooms.find(value => value.type === 'bridge')!
    const preset = captureEditorPreset(document, deck.id, [{ kind: 'room', id: room.id }], stableId('bridge-preset'), 'Bridge')
    expect(preset).toMatchObject({ name: 'Bridge' })
    expect(document.facilityCompositions).toHaveLength(1)
  })
})
