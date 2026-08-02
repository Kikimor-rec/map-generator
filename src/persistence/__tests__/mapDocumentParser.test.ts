import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createMapDocumentV3,
  type MapDocumentV3,
} from '../../domain'
import {
  parseMapDocument,
  parseMapDocumentJson,
  parseMapDocumentV2,
  parseMapDocumentV2Json,
  parseMapDocumentV3,
  prepareDocumentImport,
  serializeMapDocumentV2,
  serializeMapDocumentV3,
} from '..'

const fixtureText = readFileSync(
  new URL('../fixtures/canonical-map-document-v2.json', import.meta.url),
  'utf8'
)

function fixtureValue(): unknown {
  return JSON.parse(fixtureText)
}

function fixtureRecord(): Record<string, unknown> {
  const value = fixtureValue()
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Canonical fixture must be an object')
  }
  return value
}

function expectFailure(result: ReturnType<typeof parseMapDocumentV2>) {
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error('Expected parse failure')
  expect(() => JSON.stringify(result.diagnostics)).not.toThrow()
  return result.diagnostics
}

function v3Fixture(): MapDocumentV3 {
  const geometry = {
    polygons: [{
      outer: [
        { x: 0, y: 0 },
        { x: 1024, y: 0 },
        { x: 1024, y: 1024 },
        { x: 0, y: 1024 },
      ],
      holes: [],
    }],
  }
  return createMapDocumentV3({
    id: 'v3-fixture',
    archetype: 'ship',
    provenance: { source: 'test', sourceVersion: 'v3', stages: [] },
    locks: [{
      id: 'section-lock',
      scope: 'geometry',
      target: {
        kind: 'entity',
        deckId: 'deck-v3',
        entityKind: 'facilitySection',
        entityId: 'section-v3',
      },
    }],
    decks: [{
      id: 'deck-v3',
      name: 'V3 Deck',
      level: 0,
      facilityEnvelope: { id: 'envelope-v3', archetype: 'ship', geometry },
      facilityAuthorship: {
        kind: 'section-graph',
        compilerVersion: 1,
        sections: [{ id: 'section-v3', role: 'command', geometry }],
        connections: [],
      },
      structuralVoids: [],
      zonePolygons: [],
      rooms: [],
      doors: [],
      routes: [],
      junctions: [],
      layers: [{
        id: 'layer-v3',
        role: 'structure',
        name: 'Structure',
        visible: true,
        locked: false,
        opacity: 1,
        order: 0,
        elements: [
          { kind: 'envelope', id: 'envelope-v3' },
          { kind: 'facilitySection', id: 'section-v3' },
        ],
      }],
    }],
  })
}

describe('MapDocumentV2 persistence boundary', () => {
  it('parses the complete fixture and returns the validated domain document', () => {
    const result = parseMapDocumentV2(fixtureValue())
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Fixture did not parse')

    expect(result.document.decks[0].rooms[0].type).toBe(' future-airlock-room ')
    expect(result.document.decks[0].rooms[0]).toMatchObject({
      zoneId: 'zone-1',
      exterior: true,
      tags: [' docking ', ' airlock '],
      circulationRole: ' threshold ',
    })
    expect(result.document.decks[0].routes[0].kind).toBe('future-primary-route')
    expect(result.document.decks[0].routes[2].startAnchor).toMatchObject({
      kind: 'corridorPoint',
      sourcePointId: 'production-point-byte-exact',
    })
    expect(result.document.decks[0].layers[0].role).toBe('future-architecture-layer')
    expect(result.document.decks[0].pressure?.exteriorHatchDoorIds).toEqual(['outer-door'])
    expect(result.document.provenance).toMatchObject({
      subtype: ' deep-space-carrier ',
      sizeTier: ' capital ',
      generatedAt: ' 2026-07-30T18:00:00Z ',
    })
    expect(Object.isFrozen(result.document)).toBe(true)
  })

  it('round-trips to deterministic plain JSON', () => {
    const first = parseMapDocumentV2Json(fixtureText)
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error('Fixture did not parse')

    const serialized = serializeMapDocumentV2(first.document)
    const reparsed = parseMapDocumentV2Json(serialized)
    expect(reparsed.ok).toBe(true)
    if (!reparsed.ok) throw new Error('Serialized fixture did not parse')

    expect(reparsed.document).toEqual(first.document)
    expect(serializeMapDocumentV2(reparsed.document)).toBe(serialized)
    expect(JSON.parse(serialized)).toEqual(reparsed.document)
    expect(serialized).toContain('"sourcePointId": "production-point-byte-exact"')
  })

  it('rejects whitespace-invalid corridor source point ids at their field path', () => {
    const input = fixtureRecord()
    const decks = input.decks
    if (!Array.isArray(decks)) throw new Error('Fixture decks changed')
    const routes = Reflect.get(decks[0] as object, 'routes')
    if (!Array.isArray(routes)) throw new Error('Fixture routes changed')
    const anchor = Reflect.get(routes[2] as object, 'startAnchor')
    if (typeof anchor !== 'object' || anchor === null) throw new Error('Fixture anchor changed')
    Reflect.set(anchor, 'sourcePointId', ' production-point-byte-exact ')

    expect(expectFailure(parseMapDocumentV2(input))[0].path).toEqual([
      'decks', 0, 'routes', 2, 'startAnchor', 'sourcePointId',
    ])
  })

  it('reports malformed JSON without throwing', () => {
    const result = parseMapDocumentV2Json('{"format":')
    const diagnostics = expectFailure(result)
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'invalid_json', path: [] }),
    ])
  })

  it.each([
    ['format', 'other-format'],
    ['schemaVersion', 3],
    ['archetype', 'moon'],
  ])('rejects an unknown closed document discriminator at %s', (field, value) => {
    const input = fixtureRecord()
    input[field] = value
    const diagnostics = expectFailure(parseMapDocumentV2(input))
    expect(diagnostics.some(item => item.path.join('.') === field)).toBe(true)
  })

  it('enforces exact units, nested discriminants, and strict objects', () => {
    const units = fixtureRecord()
    units.units = { kind: 'fixed-point-grid', unitsPerCell: 1000 }
    expect(expectFailure(parseMapDocumentV2(units))[0].path).toEqual(['units', 'unitsPerCell'])

    const anchor = fixtureRecord()
    const anchorDecks = anchor.decks
    if (!Array.isArray(anchorDecks)) throw new Error('Fixture decks changed')
    const anchorDeck = anchorDecks[0]
    if (typeof anchorDeck !== 'object' || anchorDeck === null) throw new Error('Fixture deck changed')
    const routes = Reflect.get(anchorDeck, 'routes')
    if (!Array.isArray(routes)) throw new Error('Fixture routes changed')
    Reflect.set(routes[0], 'startAnchor', { kind: 'teleport', targetId: 'x' })
    expect(expectFailure(parseMapDocumentV2(anchor))[0].path).toEqual([
      'decks', 0, 'routes', 0, 'startAnchor', 'kind',
    ])

    const extra = fixtureRecord()
    extra.unexpected = true
    expect(expectFailure(parseMapDocumentV2(extra))[0]).toEqual(
      expect.objectContaining({ code: 'unrecognized_keys', path: [] })
    )

    const nestedExtra = fixtureRecord()
    const nestedDecks = nestedExtra.decks
    if (!Array.isArray(nestedDecks)) throw new Error('Fixture decks changed')
    const nestedDeck = nestedDecks[0]
    if (typeof nestedDeck !== 'object' || nestedDeck === null) throw new Error('Fixture deck changed')
    const nestedRooms = Reflect.get(nestedDeck, 'rooms')
    if (!Array.isArray(nestedRooms)) throw new Error('Fixture rooms changed')
    const nestedGeometry = Reflect.get(nestedRooms[0], 'geometry')
    if (typeof nestedGeometry !== 'object' || nestedGeometry === null) throw new Error('Fixture geometry changed')
    Reflect.set(nestedGeometry, 'unexpected', true)
    expect(expectFailure(parseMapDocumentV2(nestedExtra))[0]).toEqual(
      expect.objectContaining({ code: 'unrecognized_keys', path: ['decks', 0, 'rooms', 0, 'geometry'] })
    )
  })

  it.each([
    ['roomPort', { kind: 'roomPort', roomId: 'airlock-room' }, 'portId'],
    ['junction', { kind: 'junction' }, 'junctionId'],
    ['corridorPoint', { kind: 'corridorPoint', corridorId: 'route-1', segmentId: 'route-segment-1' }, 'offset'],
  ])('validates required fields for the %s anchor kind', (_kind, anchorValue, missingField) => {
    const input = fixtureRecord()
    const decks = input.decks
    if (!Array.isArray(decks)) throw new Error('Fixture decks changed')
    const deck = decks[0]
    if (typeof deck !== 'object' || deck === null) throw new Error('Fixture deck changed')
    const routes = Reflect.get(deck, 'routes')
    if (!Array.isArray(routes)) throw new Error('Fixture routes changed')
    Reflect.set(routes[0], 'startAnchor', anchorValue)

    expect(expectFailure(parseMapDocumentV2(input))[0].path).toEqual([
      'decks', 0, 'routes', 0, 'startAnchor', missingField,
    ])
  })

  it('rejects non-integer geometry with an addressable diagnostic', () => {
    const input = fixtureRecord()
    const decks = input.decks
    if (!Array.isArray(decks)) throw new Error('Fixture decks changed')
    const deck = decks[0]
    if (typeof deck !== 'object' || deck === null) throw new Error('Fixture deck changed')
    const rooms = Reflect.get(deck, 'rooms')
    if (!Array.isArray(rooms)) throw new Error('Fixture rooms changed')
    const geometry = Reflect.get(rooms[0], 'geometry')
    if (typeof geometry !== 'object' || geometry === null) throw new Error('Fixture geometry changed')
    Reflect.set(geometry, 'x', 1.5)

    const diagnostics = expectFailure(parseMapDocumentV2(input))
    expect(diagnostics[0].path).toEqual(['decks', 0, 'rooms', 0, 'geometry', 'x'])
  })

  it.each([
    ['unsafe integer', Number.MAX_SAFE_INTEGER + 1, ['decks', 0, 'rooms', 0, 'geometry', 'x']],
    ['NaN geometry', Number.NaN, ['decks', 0, 'rooms', 0, 'geometry', 'x']],
    ['infinite geometry', Number.POSITIVE_INFINITY, ['decks', 0, 'rooms', 0, 'geometry', 'x']],
    ['negative offset', -0.01, ['decks', 0, 'rooms', 0, 'ports', 0, 'offset']],
    ['oversized offset', 1.01, ['decks', 0, 'rooms', 0, 'ports', 0, 'offset']],
    ['negative weight', -0.01, ['decks', 0, 'zonePolygons', 0, 'adjacencyConstraints', 0, 'weight']],
    ['infinite weight', Number.POSITIVE_INFINITY, ['decks', 0, 'zonePolygons', 0, 'adjacencyConstraints', 0, 'weight']],
    ['NaN opacity', Number.NaN, ['decks', 0, 'layers', 0, 'opacity']],
    ['oversized opacity', 1.01, ['decks', 0, 'layers', 0, 'opacity']],
  ])('rejects %s', (_label, value, expectedPath) => {
    const input = fixtureRecord()
    const decks = input.decks
    if (!Array.isArray(decks)) throw new Error('Fixture decks changed')
    const deck = decks[0] as Record<string, unknown>
    const path = expectedPath.slice(2)
    let target: unknown = deck
    for (const part of path.slice(0, -1)) target = Reflect.get(target as object, part)
    Reflect.set(target as object, path.at(-1)!, value)

    expect(expectFailure(parseMapDocumentV2(input))[0].path).toEqual(expectedPath)
  })

  it('rejects whitespace-padded IDs and whitespace-only semantic strings without normalizing', () => {
    const idInput = fixtureRecord()
    idInput.id = ' fixture-document '
    expect(expectFailure(parseMapDocumentV2(idInput))[0].path).toEqual(['id'])

    const semanticInput = fixtureRecord()
    semanticInput.generatorVersion = ' \t '
    expect(expectFailure(parseMapDocumentV2(semanticInput))[0].path).toEqual(['generatorVersion'])
  })

  it('requires explicit persisted room exterior and tags fields', () => {
    for (const field of ['exterior', 'tags']) {
      const input = fixtureRecord()
      const decks = input.decks
      if (!Array.isArray(decks)) throw new Error('Fixture decks changed')
      const rooms = Reflect.get(decks[0] as object, 'rooms')
      if (!Array.isArray(rooms)) throw new Error('Fixture rooms changed')
      Reflect.deleteProperty(rooms[0], field)

      expect(expectFailure(parseMapDocumentV2(input))[0].path).toEqual([
        'decks', 0, 'rooms', 0, field,
      ])
    }
  })

  it('accepts an internal interlock without an outer door', () => {
    const input = fixtureRecord()
    const decks = input.decks
    if (!Array.isArray(decks)) throw new Error('Fixture decks changed')
    const deck = decks[0] as Record<string, unknown>
    const doors = deck.doors
    const pressure = deck.pressure
    if (!Array.isArray(doors) || typeof pressure !== 'object' || pressure === null) {
      throw new Error('Fixture pressure topology changed')
    }
    const outerDoor = doors[0] as Record<string, unknown>
    outerDoor.pressureRole = 'inner-hatch'
    outerDoor.toCompartmentId = 'main-compartment'
    outerDoor.exterior = false
    const groups = Reflect.get(pressure, 'interlockGroups')
    if (!Array.isArray(groups)) throw new Error('Fixture interlocks changed')
    const group = groups[0] as Record<string, unknown>
    group.innerDoorIds = ['outer-door', 'inner-door']
    Reflect.deleteProperty(group, 'outerDoorId')
    Reflect.set(pressure, 'exteriorHatchDoorIds', [])

    const result = parseMapDocumentV2(input)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    expect(result.document.decks[0].pressure?.interlockGroups[0]).toEqual({
      id: 'interlock-1',
      chamberRoomId: 'airlock-room',
      innerDoorIds: ['outer-door', 'inner-door'],
    })
  })

  it('returns a boundary diagnostic when hostile property access throws', () => {
    const hostile = Object.defineProperty({}, 'format', {
      enumerable: true,
      get() {
        throw new Error('hostile getter')
      },
    })

    expect(() => parseMapDocumentV2(hostile)).not.toThrow()
    expect(expectFailure(parseMapDocumentV2(hostile))).toEqual([
      expect.objectContaining({ code: 'boundary_error', path: [], message: 'hostile getter' }),
    ])

    const hostileProxy = new Proxy({}, {
      ownKeys() {
        throw new Error('hostile proxy')
      },
    })
    expect(() => parseMapDocumentV2(hostileProxy)).not.toThrow()
    expect(expectFailure(parseMapDocumentV2(hostileProxy))).toEqual([
      expect.objectContaining({ code: 'boundary_error', path: [], message: 'hostile proxy' }),
    ])
  })

  it('passes duplicate IDs and dangling references through semantic validation', () => {
    const duplicate = fixtureRecord()
    const decks = duplicate.decks
    if (!Array.isArray(decks)) throw new Error('Fixture decks changed')
    const deck = decks[0]
    if (typeof deck !== 'object' || deck === null) throw new Error('Fixture deck changed')
    const rooms = Reflect.get(deck, 'rooms')
    if (!Array.isArray(rooms)) throw new Error('Fixture rooms changed')
    Reflect.set(rooms[1], 'id', 'airlock-room')
    expect(expectFailure(parseMapDocumentV2(duplicate))[0]).toEqual(
      expect.objectContaining({ code: 'custom', path: ['decks', 0, 'rooms', 1, 'id'], message: expect.stringMatching(/Duplicate/) })
    )

    const dangling = fixtureRecord()
    const danglingDecks = dangling.decks
    if (!Array.isArray(danglingDecks)) throw new Error('Fixture decks changed')
    const danglingDeck = danglingDecks[0]
    if (typeof danglingDeck !== 'object' || danglingDeck === null) throw new Error('Fixture deck changed')
    const danglingRoutes = Reflect.get(danglingDeck, 'routes')
    if (!Array.isArray(danglingRoutes)) throw new Error('Fixture routes changed')
    Reflect.set(danglingRoutes[0], 'layerId', 'missing-layer')
    expect(expectFailure(parseMapDocumentV2(dangling))[0]).toEqual(
      expect.objectContaining({ code: 'custom', path: ['decks', 0, 'routes', 0, 'layerId'], message: expect.stringMatching(/dangling layer/) })
    )
  })

  it('prepares a detached candidate without mutating source or current document', () => {
    const currentResult = parseMapDocumentV2Json(fixtureText)
    expect(currentResult.ok).toBe(true)
    if (!currentResult.ok) throw new Error('Fixture did not parse')
    const currentBefore = serializeMapDocumentV2(currentResult.document)
    const source = fixtureRecord()

    const prepared = prepareDocumentImport(source, currentResult.document)
    expect(prepared.ok).toBe(true)
    if (!prepared.ok) throw new Error('Fixture did not prepare')
    expect(prepared.document).not.toBe(source)
    expect(prepared.document).not.toBe(currentResult.document)

    source.id = 'mutated-after-prepare'
    expect(prepared.document.id).toBe('fixture-document')
    expect(serializeMapDocumentV2(currentResult.document)).toBe(currentBefore)

    const invalid = fixtureRecord()
    invalid.schemaVersion = 999
    expect(prepareDocumentImport(invalid, currentResult.document).ok).toBe(false)
    expect(serializeMapDocumentV2(currentResult.document)).toBe(currentBefore)
  })
})

describe('MapDocument version dispatch', () => {
  it('strictly parses a V3 section graph', () => {
    const result = parseMapDocumentV3(structuredClone(v3Fixture()))

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    expect(result.document.schemaVersion).toBe(3)
    expect(result.document).toEqual(v3Fixture())
    expect(Object.isFrozen(result.document)).toBe(true)
  })

  it('rejects unknown V3 fields at the owning object', () => {
    const input = structuredClone(v3Fixture()) as unknown as Record<string, unknown>
    const decks = input.decks as Record<string, unknown>[]
    const authorship = decks[0].facilityAuthorship as Record<string, unknown>
    const sections = authorship.sections as Record<string, unknown>[]
    sections[0].unexpected = true

    const result = parseMapDocumentV3(input)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected strict V3 parse failure')
    expect(result.diagnostics[0]).toEqual(expect.objectContaining({
      code: 'unrecognized_keys',
      path: ['decks', 0, 'facilityAuthorship', 'sections', 0],
    }))
  })

  it('dispatches V2 through migration while the V2 API stays on V2', () => {
    const dispatched = parseMapDocument(fixtureValue())
    expect(dispatched).toMatchObject({ ok: true, document: { schemaVersion: 3 } })

    const versionSpecific = parseMapDocumentV2(fixtureValue())
    expect(versionSpecific).toMatchObject({ ok: true, document: { schemaVersion: 2 } })
  })

  it('returns the exact unsupported-version diagnostic', () => {
    expect(parseMapDocument({ ...v3Fixture(), schemaVersion: 99 })).toEqual({
      ok: false,
      diagnostics: [{
        code: 'unsupported_version',
        path: ['schemaVersion'],
        message: 'Unsupported map document schema version: 99',
      }],
    })
  })

  it('reports malformed JSON through the generic boundary without throwing', () => {
    expect(() => parseMapDocumentJson('{"format":')).not.toThrow()
    expect(parseMapDocumentJson('{"format":')).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'invalid_json', path: [] })],
    })
  })

  it('returns stale section graph failures as structured diagnostics', () => {
    const input = structuredClone(v3Fixture())
    input.decks[0].facilityEnvelope.geometry.polygons[0].outer[1].x = 768

    expect(() => parseMapDocumentV3(input)).not.toThrow()
    const result = parseMapDocumentV3(input)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected stale envelope failure')
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'semantic_validation',
        path: [],
        message: expect.stringContaining('facility-envelope-stale'),
      }),
    ])
  })

  it('serializes V3 with one trailing newline and round-trips it', () => {
    const serialized = serializeMapDocumentV3(v3Fixture())
    expect(serialized.endsWith('\n')).toBe(true)
    expect(serialized.endsWith('\n\n')).toBe(false)

    const reparsed = parseMapDocumentJson(serialized)
    expect(reparsed.ok).toBe(true)
    if (!reparsed.ok) throw new Error(JSON.stringify(reparsed.diagnostics))
    expect(reparsed.document).toEqual(v3Fixture())
    expect(serializeMapDocumentV3(reparsed.document)).toBe(serialized)
  })
})
