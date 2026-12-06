import { describe, expect, it } from 'vitest'
import { getFacilityHullLayout, parseFacilityHullPlan } from '../../../domain/facilityHullPlan'
import { hullSectionBands } from '../../../domain/hullSectionOutline'
import { getShipHullLayout } from '../../../domain/shipHull'
import { getStationHullLayout } from '../../../domain/stationHull'
import { closedHullPoint } from '../../../domain/editorHullGeometry'
import { createStrictTestProductionGenerationDependencies } from '../../../testing/productionGenerationDependencies'
import { parseEditorProjectJson, serializeEditorProject } from '../../../persistence/editorProjectPersistence'
import { acceptGeneratedMapV2 } from '../../../persistence/generatedMapV2Acceptance'
import { createEditorStore } from '../../../store/editorStore'
import { buildAcceptedGenerationPreview } from '../../../ui/panels/generationPanelModel'
import { exportCanonicalDeckSvg } from '../../../ui/export/canonicalSceneExport'
import { generateMap } from '../../generator'
import { ARCHETYPE_CONFIGS } from '../../roomConfigs'

const dependencies = createStrictTestProductionGenerationDependencies('2026-12-06T00:00:00.000Z')
const catalog = (['ship', 'station'] as const).flatMap(archetype =>
  ARCHETYPE_CONFIGS[archetype].subtypes.flatMap(profile =>
    (['classic', 'profiled'] as const).map(contour => ({ archetype, profile, contour }))))

describe('ship and station release compositions', () => {
  it('distinguishes hull roles by the proportions of their functional sections', () => {
    const options = { contour: 'profiled', dockingSide: 'port', span: 'compact' } as const
    const shipSection = (subtype: 'passenger' | 'carrier' | 'explorer', kind: 'command' | 'crew' | 'cargo') =>
      getShipHullLayout({ ...options, subtype }).sections.find(section => section.kind === kind)!
    const stationSection = (subtype: 'trading' | 'mining' | 'civilian', kind: 'docking' | 'living' | 'specialty') =>
      getStationHullLayout({ ...options, subtype }).sections.find(section => section.kind === kind)!
    expect(shipSection('passenger', 'crew').width).toBeGreaterThan(shipSection('carrier', 'crew').width)
    expect(shipSection('carrier', 'cargo').width).toBeGreaterThan(shipSection('passenger', 'cargo').width)
    expect(shipSection('explorer', 'command').height).toBeGreaterThan(shipSection('carrier', 'command').height)
    expect(stationSection('trading', 'docking').width).toBeGreaterThan(stationSection('mining', 'docking').width)
    expect(stationSection('mining', 'specialty').width).toBeGreaterThan(stationSection('trading', 'specialty').width)
    expect(stationSection('civilian', 'living').width).toBeGreaterThan(stationSection('trading', 'living').width)
  })

  it.each(catalog)('builds a working $archetype/$profile.id with the $contour contour', ({ archetype, profile, contour }) => {
    for (const span of ['compact', 'extended'] as const) for (const dockingSide of ['port', 'starboard'] as const) {
      const variant = `${archetype}/${profile.id}/${contour}/${span}/${dockingSide}`
      const plan = parseFacilityHullPlan({ kind: `${archetype}-v1`, plan: {
        subtype: profile.id, span, dockingSide, ...(contour === 'profiled' ? { contour } : {}),
      } })
      const seed = contour === 'classic' ? `${archetype}/${profile.id}/${span}/${dockingSide}` : variant
      const result = generateMap({ seed, facilityHull: plan, qualityProfile: 'draft' }, dependencies)
      expect(result.success, `${variant}: ${JSON.stringify(result.issues)}`).toBe(true)
      const [deck] = result.map!.decks
      expect(deck.rooms.map(room => room.type)).toEqual(expect.arrayContaining([
        ...ARCHETYPE_CONFIGS[archetype].requiredCores, ...profile.additionalCores, 'airlock',
      ]))
      expect(result.map!.meta.ttrpgMetrics).toMatchObject({ connectedRoomPercent: 100, isolatedRooms: 0, exteriorHatchCount: 1 })
      expect(result.map!.meta.ttrpgMetrics?.circulationCycleRank).toBeGreaterThan(0)
      const hull = getFacilityHullLayout(plan)
      const bands = hull.sections.flatMap(hullSectionBands)
      const voids = 'voids' in hull ? hull.voids : []
      if (contour === 'profiled') expect(bands.length, variant).toBeGreaterThan(hull.sections.length)
      const inRect = (x: number, y: number, rect: { x:number; y:number; width:number; height:number }) =>
        x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height
      const mismatch = Array.from({ length: hull.height }, (_, y) =>
        Array.from({ length: hull.width }, (_, x) => {
          const expected = bands.some(band => inRect(x, y, band)) && !voids.some(gap => inRect(x, y, gap))
          const actual = closedHullPoint({ x: x * 1024 + 512, y: y * 1024 + 512 }, deck.facilityEnvelope.geometry)
          return actual === expected ? null : [x, y]
        })).flat().filter(point => point !== null)
      expect(mismatch, variant).toEqual([])

      const accepted = acceptGeneratedMapV2(result.map!)
      if (!accepted.success) throw new Error(`${variant}: generation could not be opened`)
      const draft = buildAcceptedGenerationPreview(accepted.accepted, plan).applyDocument
      const store = createEditorStore()
      store.getState().loadDocumentBaseline(draft)
      const editableDeck = draft.decks[0]
      const editableRoom = editableDeck.rooms.find(room => room.type !== 'airlock')!
      const name = 'Release check room'
      expect(store.getState().executeTransaction({ commands: [{
        type: 'UpdateRoomDetails', deckId: editableDeck.id, roomId: editableRoom.id, name, roomType: editableRoom.type,
      }] }).status, variant).toBe('ready')
      const saved = serializeEditorProject(store.getState().document!)
      const opened = parseEditorProjectJson(saved)
      expect(opened, variant).toMatchObject({ ok: true, document: { facilityCompositions: [plan] } })
      if (opened.ok) {
        expect(opened.document.decks[0].rooms.find(room => room.id === editableRoom.id)?.name, variant).toBe(name)
        expect(serializeEditorProject(opened.document)).toBe(saved)
      }
      const { svg } = exportCanonicalDeckSvg(draft, undefined, { theme: 'print' })
      expect(svg.match(/class="section"/g), variant).toHaveLength(hull.sections.length)
      const { svg: overview } = exportCanonicalDeckSvg(draft, undefined, { theme: 'print', compositionOverview: true })
      expect(overview, variant).toContain('class="overview-route"')
      expect(overview.match(/class="overview-hatch"/g), variant).toHaveLength(1)

      const alternate = generateMap({ seed: `${seed}:alternate`, facilityHull: plan, qualityProfile: 'draft' }, dependencies)
      expect(alternate.success, `${variant}, alternate seed: ${JSON.stringify(alternate.issues)}`).toBe(true)
      expect(alternate.map?.decks[0].facilityEnvelope.geometry, variant).toEqual(deck.facilityEnvelope.geometry)
      expect(alternate.map?.meta.ttrpgMetrics, variant).toMatchObject({ connectedRoomPercent: 100, exteriorHatchCount: 1 })
    }
  }, 30000)
})
