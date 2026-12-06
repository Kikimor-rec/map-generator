import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createMapDocumentV2,
  createMapDocumentV3,
  migrateMapDocumentV2ToV3,
  type MapDocumentV2,
  type MapDocumentV3,
} from '../../domain'
import {
  MAX_MAP_DOCUMENT_JSON_CHARACTERS,
  parseMapDocument,
  parseMapDocumentJson,
  parseMapDocumentV2,
  parseMapDocumentV2Json,
  parseMapDocumentV3,
  parseMapDocumentV3Json,
  prepareDocumentImport,
  serializeMapDocumentV2,
  serializeMapDocumentV3,
} from '..'
import {
  MAX_MAP_DOCUMENT_JSON_CHARACTERS as DIRECT_MAX_MAP_DOCUMENT_JSON_CHARACTERS,
  parseMapDocumentV2 as parseMapDocumentV2Direct,
  parseMapDocumentV2Json as parseMapDocumentV2JsonDirect,
  serializeMapDocumentV2 as serializeMapDocumentV2Direct,
} from '../mapDocumentV2Persistence'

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

function v2DeckLimitFixture(deckCount: number): MapDocumentV2 {
  return createMapDocumentV2({
    id: `v2-${deckCount}-deck-document`,
    archetype: 'station',
    provenance: { source: 'test', sourceVersion: 'v2', stages: [] },
    locks: [],
    decks: Array.from({ length: deckCount }, (_, index) => ({
      id: `deck-${index}`,
      name: `Deck ${index}`,
      level: index,
      facilityEnvelope: {
        id: `envelope-${index}`,
        archetype: 'station' as const,
        geometry: rectangle(index * 16 * U, 0, 8 * U, 8 * U),
      },
      structuralVoids: [],
      zonePolygons: [],
      rooms: [{
        id: `room-${index}`,
        type: 'module',
        name: `Room ${index}`,
        geometry: {
          kind: 'rect' as const,
          x: index * 16 * U + U,
          y: U,
          width: 2 * U,
          height: 2 * U,
        },
        ports: [],
      }],
      doors: [],
      routes: [],
      junctions: [],
      layers: [{
        id: `layer-${index}`,
        role: 'structure',
        name: `Structure ${index}`,
        visible: true,
        locked: false,
        opacity: 1,
        order: index,
        elements: [
          { kind: 'envelope' as const, id: `envelope-${index}` },
          { kind: 'room' as const, id: `room-${index}` },
        ],
      }],
    })),
  })
}

function expectFailure(result: ReturnType<typeof parseMapDocumentV2>) {
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error('Expected parse failure')
  expect(() => JSON.stringify(result.diagnostics)).not.toThrow()
  return result.diagnostics
}

const U = 256

function rectangle(x: number, y: number, width: number, height: number) {
  return {
    polygons: [{
      outer: [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ],
      holes: [],
    }],
  }
}

function oversizedUnreadArray(onRead: () => void): unknown[] {
  return new Proxy(Array(32_769), {
    get(target, property, receiver) {
      if (typeof property === 'string' && /^\d+$/.test(property)) {
        onRead()
        throw new Error('oversized element must not be read')
      }
      return Reflect.get(target, property, receiver)
    },
  })
}

function v3Envelope() {
  return {
    polygons: [{
      outer: [
        { x: 0, y: 0 },
        { x: 6 * U, y: 0 },
        { x: 6 * U, y: 3 * U },
        { x: 10 * U, y: 3 * U },
        { x: 10 * U, y: 0 },
        { x: 16 * U, y: 0 },
        { x: 16 * U, y: 8 * U },
        { x: 10 * U, y: 8 * U },
        { x: 10 * U, y: 5 * U },
        { x: 6 * U, y: 5 * U },
        { x: 6 * U, y: 8 * U },
        { x: 0, y: 8 * U },
      ],
      holes: [],
    }],
  }
}

function v3Fixture(): MapDocumentV3 {
  return createMapDocumentV3({
    id: 'v3-fixture',
    archetype: 'ship',
    provenance: { source: 'test', sourceVersion: 'v3', stages: [] },
    locks: [
      {
        id: 'section-lock',
        scope: 'geometry',
        target: {
          kind: 'entity',
          deckId: 'deck-v3',
          entityKind: 'facilitySection',
          entityId: 'section-command',
        },
      },
      {
        id: 'connection-lock',
        scope: 'connections',
        target: {
          kind: 'entity',
          deckId: 'deck-v3',
          entityKind: 'facilityConnection',
          entityId: 'connection-spine',
        },
      },
    ],
    decks: [{
      id: 'deck-v3',
      name: 'V3 Deck',
      level: 0,
      facilityEnvelope: { id: 'envelope-v3', archetype: 'ship', geometry: v3Envelope() },
      facilityAuthorship: {
        kind: 'section-graph',
        compilerVersion: 1,
        sections: [
          {
            id: 'section-command',
            role: 'command',
            geometry: rectangle(0, 0, 6 * U, 8 * U),
            pressureCompartmentId: 'pressure-inside',
          },
          {
            id: 'section-engineering',
            role: 'engineering',
            geometry: rectangle(10 * U, 0, 6 * U, 8 * U),
            pressureCompartmentId: 'pressure-outside',
          },
        ],
        connections: [{
          id: 'connection-spine',
          kind: 'covered-link',
          geometry: rectangle(6 * U, 3 * U, 4 * U, 2 * U),
          pressureCompartmentId: 'pressure-outside',
          from: {
            id: 'portal-command',
            sectionId: 'section-command',
            position: { x: 6 * U, y: 4 * U },
            width: 2 * U,
            pressureBoundary: true,
            pressureRole: 'bulkhead',
            fromCompartmentId: 'pressure-inside',
            toCompartmentId: 'pressure-outside',
            accessRole: 'crew-secure',
          },
          to: {
            id: 'portal-engineering',
            sectionId: 'section-engineering',
            position: { x: 10 * U, y: 4 * U },
            width: 2 * U,
            pressureBoundary: false,
            accessRole: 'service',
          },
        }],
      },
      structuralVoids: [],
      zonePolygons: [],
      rooms: [{
        id: 'room-command',
        type: 'bridge',
        name: 'Command',
        geometry: { kind: 'rect', x: U, y: U, width: 2 * U, height: 2 * U },
        ports: [],
        exterior: false,
        tags: ['critical'],
        circulationRole: 'destination',
        pressureCompartmentId: 'pressure-inside',
        facilitySectionId: 'section-command',
      }],
      doors: [],
      routes: [{
        id: 'route-spine',
        kind: 'corridor',
        layerId: 'layer-v3',
        width: 2 * U,
        clearance: 0,
        startAnchor: { kind: 'free', position: { x: 4 * U, y: 4 * U } },
        endAnchor: { kind: 'free', position: { x: 12 * U, y: 4 * U } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'route-point-a', position: { x: 4 * U, y: 4 * U }, locked: false },
            { id: 'route-point-b', position: { x: 12 * U, y: 4 * U }, locked: false },
          ],
          segmentIds: ['route-segment'],
        },
        linkedRouteIds: [],
        profile: {
          version: 1,
          purpose: 'crew-primary',
          traversalMode: 'walk',
          exposure: 'covered',
          accessRole: 'crew-secure',
          hazardRoles: ['decompression'],
          scenarioRoles: ['chokepoint'],
        },
      }],
      junctions: [],
      pressure: {
        version: 2,
        outsideCompartmentId: 'pressure-outside',
        externalEnvironment: 'vacuum',
        compartments: [
          {
            id: 'pressure-outside',
            label: 'Outside',
            kind: 'exterior',
            nominalState: 'vacuum',
            roomIds: [],
            facilitySectionIds: ['section-engineering'],
            facilityConnectionIds: ['connection-spine'],
          },
          {
            id: 'pressure-inside',
            label: 'Inside',
            kind: 'pressurized',
            nominalState: 'pressurized',
            roomIds: ['room-command'],
            facilitySectionIds: ['section-command'],
            facilityConnectionIds: [],
          },
        ],
        exteriorHatchDoorIds: [],
        interlockGroups: [],
      },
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
          { kind: 'facilitySection', id: 'section-command' },
          { kind: 'facilitySection', id: 'section-engineering' },
          { kind: 'facilityConnection', id: 'connection-spine' },
          { kind: 'room', id: 'room-command' },
          { kind: 'route', id: 'route-spine' },
        ],
      }],
    }],
  })
}

function nestedRecord(value: unknown, path: readonly (string | number)[]): Record<string, unknown> {
  let current = value
  for (const part of path) current = Reflect.get(current as object, part)
  if (typeof current !== 'object' || current === null || Array.isArray(current)) {
    throw new Error(`Expected record at ${path.join('.')}`)
  }
  return current as Record<string, unknown>
}

function largeEnvelopeV2Input(): Record<string, unknown> {
  const input = fixtureRecord()
  const tags = Array<string>(524_289).fill('x')
  tags[0] = 'a'
  tags[tags.length - 1] = 'z'
  nestedRecord(input, ['decks', 0, 'rooms', 0]).tags = tags
  return input
}

function serializerBoundaryV2Document(tagCount: number, tag = 'x'): MapDocumentV2 {
  const input = fixtureRecord()
  nestedRecord(input, ['decks', 0, 'rooms', 0]).tags = Array<string>(tagCount).fill(tag)
  const parsed = parseMapDocumentV2(input)
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics))
  return parsed.document
}

function expectLargeTags(document: MapDocumentV3): void {
  const tags = document.decks[0].rooms[0].tags
  expect(tags).toHaveLength(524_289)
  expect(tags[0]).toBe('a')
  expect(tags[tags.length - 1]).toBe('z')
}

function addOversizedUnknownSectionGraph(input: Record<string, unknown>): void {
  nestedRecord(input, ['decks', 0]).facilityAuthorship = {
    kind: 'section-graph',
    compilerVersion: 1,
    sections: Array(33),
    connections: [],
  }
}

function isUpgradedVersionPath(path: string): boolean {
  return path === '$.schemaVersion' || /^\$\.decks\[\d+\]\.pressure\.version$/.test(path)
}

function assertPreservedTreeIsIdentityDisjoint(source: unknown, target: unknown, path = '$'): void {
  if (path === '$.units') {
    expect(target, `${path} is the intentionally shared immutable units singleton`).toBe(source)
    return
  }
  if (source === null || typeof source !== 'object') {
    if (!isUpgradedVersionPath(path)) expect(target, path).toBe(source)
    return
  }

  expect(target, `${path} must remain an object or array`).not.toBeNull()
  expect(typeof target, `${path} must remain an object or array`).toBe('object')
  expect(target, `${path} must be detached from normalized V2 input`).not.toBe(source)
  if (Array.isArray(source)) {
    expect(Array.isArray(target), `${path} must remain an array`).toBe(true)
    if (!Array.isArray(target)) return
    expect(target, `${path} must preserve array length`).toHaveLength(source.length)
    source.forEach((item, index) => {
      assertPreservedTreeIsIdentityDisjoint(item, target[index], `${path}[${index}]`)
    })
    return
  }
  if (target === null || typeof target !== 'object') return
  for (const key of Object.keys(source)) {
    expect(Reflect.has(target, key), `${path}.${key} must remain present`).toBe(true)
    assertPreservedTreeIsIdentityDisjoint(
      Reflect.get(source, key),
      Reflect.get(target, key),
      `${path}.${key}`,
    )
  }
}

describe('MapDocumentV2 persistence boundary', () => {
  it('keeps direct and compatibility V2 results identical', () => {
    const valid = fixtureValue()
    const invalid = { ...fixtureRecord(), schemaVersion: 3 }

    expect(parseMapDocumentV2Direct(valid)).toEqual(parseMapDocumentV2(valid))
    expect(parseMapDocumentV2Direct(invalid)).toEqual(parseMapDocumentV2(invalid))
    expect(parseMapDocumentV2JsonDirect(fixtureText)).toEqual(parseMapDocumentV2Json(fixtureText))
    expect(DIRECT_MAX_MAP_DOCUMENT_JSON_CHARACTERS).toBe(MAX_MAP_DOCUMENT_JSON_CHARACTERS)
  })

  it('keeps direct and compatibility V2 hostile and size-limit diagnostics identical', () => {
    const hostile = () => Object.defineProperty({}, 'format', {
      enumerable: true,
      get() {
        throw new Error('isolated hostile getter')
      },
    })
    const oversized = ' '.repeat(MAX_MAP_DOCUMENT_JSON_CHARACTERS + 1)

    expect(parseMapDocumentV2Direct(hostile())).toEqual(parseMapDocumentV2(hostile()))
    expect(parseMapDocumentV2JsonDirect(oversized)).toEqual(parseMapDocumentV2Json(oversized))
  })

  it('keeps direct and compatibility V2 serialization bytes and reparsing identical', () => {
    const parsed = parseMapDocumentV2(fixtureValue())
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics))

    const direct = serializeMapDocumentV2Direct(parsed.document)
    const compatibility = serializeMapDocumentV2(parsed.document)
    expect(direct).toBe(compatibility)
    expect(parseMapDocumentV2JsonDirect(direct)).toEqual(parseMapDocumentV2Json(compatibility))
  })

  it('isolates V2 persistence ownership from generic, V3, migration, and barrel imports', () => {
    const isolated = readFileSync(new URL('../mapDocumentV2Persistence.ts', import.meta.url), 'utf8')
    const generic = readFileSync(new URL('../mapDocumentParser.ts', import.meta.url), 'utf8')

    expect(/from ['"]\.\.\/domain\/mapDocumentV2['"]/.test(isolated)).toBe(true)
    expect(isolated).toMatch(/const mapDocumentV2Schema/)
    expect(isolated).not.toMatch(/from ['"]\.['"]|from ['"]\.\.\/domain['"]|mapDocumentParser|mapDocumentV3|MapDocumentV3|mapDocumentMigration/)
    expect(generic).not.toMatch(/const mapDocumentV2Schema|const deckSchema =/)
  })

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
    expect(serialized).toBe(`${JSON.stringify(first.document, null, 2)}\n`)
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
    ['V2 JSON parser', parseMapDocumentV2Json],
    ['V3 JSON parser', parseMapDocumentV3Json],
    ['generic JSON parser', parseMapDocumentJson],
  ] as const)('rejects oversized text before JSON parsing in the %s', (_label, parse) => {
    const result = parse(' '.repeat(MAX_MAP_DOCUMENT_JSON_CHARACTERS + 1))

    expect(result).toEqual({
      ok: false,
      diagnostics: [{
        code: 'document-json-size-budget',
        path: [],
        message: `Map document JSON exceeds ${MAX_MAP_DOCUMENT_JSON_CHARACTERS} characters`,
      }],
    })
  })

  it.each([
    ['V2 JSON parser', parseMapDocumentV2Json],
    ['V3 JSON parser', parseMapDocumentV3Json],
    ['generic JSON parser', parseMapDocumentJson],
  ] as const)('lets at-limit malformed text reach JSON.parse in the %s', (_label, parse) => {
    const result = parse(`${' '.repeat(MAX_MAP_DOCUMENT_JSON_CHARACTERS - 1)}{`)

    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'invalid_json', path: [] })],
    })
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

  it.each([
    ['V2 parser', parseMapDocumentV2],
    ['V3 parser', parseMapDocumentV3],
    ['generic parser', parseMapDocument],
  ] as const)('contains revoked proxies at the %s object boundary', (_label, parse) => {
    const revoked = Proxy.revocable({}, {})
    revoked.revoke()

    expect(parse(revoked.proxy)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'boundary_error', path: [] })],
    })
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
  it('uses a populated V3 persistence fixture for every V3-specific branch', () => {
    const fixture = v3Fixture()
    const deck = fixture.decks[0]
    expect(deck.facilityAuthorship).toMatchObject({
      kind: 'section-graph',
      sections: [{ pressureCompartmentId: expect.any(String) }, expect.any(Object)],
      connections: [{
        from: { pressureRole: 'bulkhead', accessRole: expect.any(String) },
        to: { sectionId: expect.any(String) },
      }],
    })
    expect(deck.rooms[0]).toMatchObject({ facilitySectionId: expect.any(String) })
    expect(deck.routes[0].profile).toMatchObject({
      accessRole: expect.any(String),
      hazardRoles: [expect.any(String)],
      scenarioRoles: [expect.any(String)],
    })
    expect(deck.pressure).toMatchObject({
      version: 2,
      compartments: [
        { facilitySectionIds: expect.any(Array), facilityConnectionIds: expect.any(Array) },
        { facilitySectionIds: expect.any(Array), facilityConnectionIds: expect.any(Array) },
      ],
    })
    expect(deck.layers[0].elements).toEqual(expect.arrayContaining([
      { kind: 'facilitySection', id: 'section-command' },
      { kind: 'facilityConnection', id: 'connection-spine' },
    ]))
    expect(fixture.locks).toHaveLength(2)
  })

  it('strictly parses a V3 section graph', () => {
    const fixture = v3Fixture()
    const result = parseMapDocumentV3(structuredClone(fixture))

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    expect(result.document.schemaVersion).toBe(3)
    expect(result.document).toEqual(fixture)
    expect(Object.isFrozen(result.document)).toBe(true)

    const dispatched = parseMapDocument(structuredClone(fixture))
    expect(dispatched.ok).toBe(true)
    if (!dispatched.ok) throw new Error(JSON.stringify(dispatched.diagnostics))
    expect(dispatched.document).toEqual(fixture)
    expect(dispatched.document).not.toBe(fixture)
  })

  it.each([
    ['version-specific parser', parseMapDocumentV3],
    ['generic parser', parseMapDocument],
  ] as const)('reads top-level V3 decks once through the %s', (_label, parse) => {
    const input = structuredClone(v3Fixture())
    const decks = input.decks
    let reads = 0
    Object.defineProperty(input, 'decks', {
      enumerable: true,
      get() {
        reads += 1
        return reads === 1 ? decks : Array(17)
      },
    })

    const result = parse(input)
    expect(result.ok).toBe(true)
    expect(reads).toBe(1)
  })

  it.each([
    ['sections', (input: MapDocumentV3, next: (target: object, key: string, value: unknown) => void) => {
      next(input.decks[0].facilityAuthorship, 'sections', Array(33))
    }],
    ['connections', (input: MapDocumentV3, next: (target: object, key: string, value: unknown) => void) => {
      next(input.decks[0].facilityAuthorship, 'connections', Array(33))
    }],
    ['rooms', (input: MapDocumentV3, next: (target: object, key: string, value: unknown) => void) => {
      next(input.decks[0], 'rooms', Array(513))
    }],
    ['route paths', (input: MapDocumentV3, next: (target: object, key: string, value: unknown) => void) => {
      next(input.decks[0].routes[0], 'path', { points: Array(8_193), segmentIds: [] })
    }],
    ['route points', (input: MapDocumentV3, next: (target: object, key: string, value: unknown) => void) => {
      next(input.decks[0].routes[0].path, 'points', Array(8_193))
    }],
    ['zones', (input: MapDocumentV3, next: (target: object, key: string, value: unknown) => void) => {
      next(input.decks[0], 'zonePolygons', Array(32_769))
    }],
    ['pressure', (input: MapDocumentV3, next: (target: object, key: string, value: unknown) => void) => {
      next(input.decks[0], 'pressure', { compartments: Array(32_769), interlockGroups: [] })
    }],
    ['layers', (input: MapDocumentV3, next: (target: object, key: string, value: unknown) => void) => {
      next(input.decks[0], 'layers', Array(32_769))
    }],
  ] as const)('uses one snapshot value for an ordinary nested V3 %s getter', (_label, install) => {
    const input = structuredClone(v3Fixture())
    let reads = 0
    install(input, (target, key, secondValue) => {
      const firstValue = (target as Record<string, unknown>)[key]
      Object.defineProperty(target, key, {
        enumerable: true,
        get() {
          reads += 1
          return reads === 1 ? firstValue : secondValue
        },
      })
    })

    const result = parseMapDocumentV3(input)
    expect(result.ok).toBe(true)
    expect(reads).toBe(1)
  })

  it('leaves malformed V3 structure to addressable Zod diagnostics', () => {
    const result = parseMapDocumentV3({})

    expect(result).toEqual({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'invalid_type', path: ['decks'] }),
      ]),
    })
  })

  it.each([
    ['null section', (input: MapDocumentV3) => {
      input.decks[0].facilityAuthorship.sections[0] = null as never
    }, ['decks', 0, 'facilityAuthorship', 'sections', 0]],
    ['missing section geometry', (input: MapDocumentV3) => {
      delete (input.decks[0].facilityAuthorship.sections[0] as unknown as { geometry?: unknown }).geometry
    }, ['decks', 0, 'facilityAuthorship', 'sections', 0, 'geometry']],
    ['missing route path', (input: MapDocumentV3) => {
      delete (input.decks[0].routes[0] as unknown as { path?: unknown }).path
    }, ['decks', 0, 'routes', 0, 'path']],
    ['malformed pressure entry', (input: MapDocumentV3) => {
      input.decks[0].pressure!.compartments[0] = null as never
    }, ['decks', 0, 'pressure', 'compartments', 0]],
    ['malformed layer entry', (input: MapDocumentV3) => {
      input.decks[0].layers[0] = null as never
    }, ['decks', 0, 'layers', 0]],
    ['missing zone outer beside small holes', (input: MapDocumentV3) => {
      input.decks[0].zonePolygons = [{
        id: 'missing-zone-outer',
        role: 'forbidden',
        geometry: { polygons: [{ holes: [[]] }] },
        adjacencyConstraints: [],
      }] as never
    }, ['decks', 0, 'zonePolygons', 0, 'geometry', 'polygons', 0, 'outer']],
    ['malformed route points beside small path arrays', (input: MapDocumentV3) => {
      input.decks[0].routes[0].path.points = null as never
      input.decks[0].routes[0].path.segmentIds = []
      input.decks[0].routes[0].linkedRouteIds = []
    }, ['decks', 0, 'routes', 0, 'path', 'points']],
    ['malformed source array beside small deck collections', (input: MapDocumentV3) => {
      input.decks[0].facilityAuthorship.sections = null as never
      input.decks[0].layers[0].elements = []
    }, ['decks', 0, 'facilityAuthorship', 'sections']],
    ['malformed pressure sibling beside small groups', (input: MapDocumentV3) => {
      input.decks[0].pressure!.compartments = null as never
      input.decks[0].pressure!.interlockGroups = []
    }, ['decks', 0, 'pressure', 'compartments']],
    ['malformed layer sibling beside small elements', (input: MapDocumentV3) => {
      input.decks[0].layers[0].name = null as never
      input.decks[0].layers[0].elements = []
    }, ['decks', 0, 'layers', 0, 'name']],
  ] as const)('defers %s to its strict Zod path', (_label, mutate, path) => {
    const input = structuredClone(v3Fixture())
    mutate(input)

    const result = parseMapDocumentV3(input)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected malformed V3 failure')
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'invalid_type',
      path: [...path],
    }))
    expect(result.diagnostics.every(diagnostic => diagnostic.code !== 'boundary_error')).toBe(true)
  })

  it.each([
    ['missing zone outer and oversized holes', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].zonePolygons = [{
        id: 'oversized-zone-holes',
        role: 'forbidden',
        geometry: { polygons: [{ holes: values }] },
        adjacencyConstraints: [],
      }] as never
    }],
    ['malformed zone outer and oversized hole ring', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].zonePolygons = [{
        id: 'oversized-zone-hole-ring',
        role: 'forbidden',
        geometry: { polygons: [{ outer: null, holes: [values] }] },
        adjacencyConstraints: [],
      }] as never
    }],
    ['malformed source outer and oversized holes', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].facilityAuthorship.sections[0].geometry = {
        polygons: [{ outer: null, holes: values }],
      } as never
    }],
    ['malformed room outer and oversized holes', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].rooms[0].geometry = {
        kind: 'polygon',
        geometry: { polygons: [{ outer: null, holes: values }] },
      } as never
    }],
    ['malformed route path and oversized linked routes', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].routes[0].path = null as never
      input.decks[0].routes[0].linkedRouteIds = values as string[]
    }],
    ['malformed route points and oversized segments', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].routes[0].path.points = null as never
      input.decks[0].routes[0].path.segmentIds = values as string[]
    }],
    ['malformed source array and oversized layer elements', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].facilityAuthorship.sections = null as never
      input.decks[0].layers[0].elements = values as never
    }],
    ['malformed source array and oversized pressure groups', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].facilityAuthorship.connections = null as never
      input.decks[0].pressure!.interlockGroups = values as never
    }],
    ['malformed pressure sibling and oversized groups', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].pressure!.compartments = null as never
      input.decks[0].pressure!.interlockGroups = values as never
    }],
    ['malformed layer sibling and oversized elements', (input: MapDocumentV3, values: unknown[]) => {
      input.decks[0].layers[0].name = null as never
      input.decks[0].layers[0].elements = values as never
    }],
  ] as const)('rejects %s by cardinality without element reads', (_label, mutate) => {
    const input = structuredClone(v3Fixture())
    let elementReads = 0
    mutate(input, oversizedUnreadArray(() => { elementReads += 1 }))

    const result = parseMapDocumentV3(input)
    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        message: expect.stringContaining('facility-validator-cardinality-budget'),
      })],
    })
    expect(elementReads).toBe(0)
  })

  it.each([
    ['null zone', (zone: Record<string, unknown>, zones: unknown[]) => {
      zones[0] = null
    }, ['decks', 0, 'zonePolygons', 0]],
    ['missing zone geometry', (zone: Record<string, unknown>) => {
      delete zone.geometry
    }, ['decks', 0, 'zonePolygons', 0, 'geometry']],
    ['invalid zone adjacency entry', (zone: Record<string, unknown>) => {
      zone.adjacencyConstraints = [null]
    }, ['decks', 0, 'zonePolygons', 0, 'adjacencyConstraints', 0]],
  ] as const)('defers %s to its strict Zod path', (_label, mutate, path) => {
    const input = structuredClone(v3Fixture())
    const zone: Record<string, unknown> = {
      id: 'malformed-zone',
      role: 'forbidden',
      geometry: rectangle(0, 0, 2 * U, 2 * U),
      adjacencyConstraints: [],
    }
    const zones: unknown[] = [zone]
    ;(input.decks[0] as unknown as { zonePolygons: unknown[] }).zonePolygons = zones
    mutate(zone, zones)

    const result = parseMapDocumentV3(input)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected malformed V3 zone failure')
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'invalid_type',
      path: [...path],
    }))
    expect(result.diagnostics.every(diagnostic => diagnostic.code !== 'boundary_error')).toBe(true)
  })

  it('contains an actually throwing V3 nested getter as a boundary error', () => {
    const input = structuredClone(v3Fixture())
    Object.defineProperty(input.decks[0].routes[0], 'path', {
      get() {
        throw new Error('hostile V3 path getter')
      },
    })

    expect(parseMapDocumentV3(input)).toEqual({
      ok: false,
      diagnostics: [{ code: 'boundary_error', path: [], message: 'hostile V3 path getter' }],
    })
  })

  it('rejects raw V3 source cardinality before Zod reads a source or portal', () => {
    const input = structuredClone(v3Fixture())
    let sourceReads = 0
    input.decks[0].facilityAuthorship.connections = new Proxy(Array(31), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          sourceReads += 1
          throw new Error('parser source and portal must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as typeof input.decks[0]['facilityAuthorship']['connections']

    const result = parseMapDocumentV3(input)
    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        message: expect.stringContaining('facility-compiler-source-budget'),
      })],
    })
    expect(sourceReads).toBe(0)
  })

  it('rejects raw V3 deck 17 before Zod reads a deck element', () => {
    const input = structuredClone(v3Fixture())
    let deckReads = 0
    input.decks = new Proxy(Array(17), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          deckReads += 1
          throw new Error('parser deck element must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as typeof input.decks

    const result = parseMapDocumentV3(input)
    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        message: expect.stringContaining('facility-validator-cardinality-budget'),
      })],
    })
    expect(deckReads).toBe(0)
  })

  it('rejects raw V3 route-point cardinality before Zod reads a point', () => {
    const input = structuredClone(v3Fixture())
    let pointReads = 0
    input.decks[0].routes[0].path.points = new Proxy(Array(8_193), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          pointReads += 1
          throw new Error('parser route point must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as typeof input.decks[0]['routes'][number]['path']['points']

    const result = parseMapDocumentV3(input)
    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        message: expect.stringContaining('facility-validator-cardinality-budget'),
      })],
    })
    expect(pointReads).toBe(0)
  })

  it.each([
    ['section', ['decks', 0, 'facilityAuthorship', 'sections', 0]],
    ['connection portal', ['decks', 0, 'facilityAuthorship', 'connections', 0, 'from']],
    ['route profile', ['decks', 0, 'routes', 0, 'profile']],
    ['pressure compartment', ['decks', 0, 'pressure', 'compartments', 0]],
  ] as const)('rejects unknown V3 fields on a nested %s', (_label, path) => {
    const input = structuredClone(v3Fixture())
    nestedRecord(input, path).unexpected = true

    const result = parseMapDocumentV3(input)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected strict V3 parse failure')
    expect(result.diagnostics[0]).toEqual(expect.objectContaining({
      code: 'unrecognized_keys',
      path: [...path],
    }))
  })

  it('dispatches V2 through a recursively detached migration while the V2 API stays on V2', () => {
    const versionSpecific = parseMapDocumentV2(fixtureValue())
    expect(versionSpecific.ok).toBe(true)
    if (!versionSpecific.ok) throw new Error(JSON.stringify(versionSpecific.diagnostics))

    const dispatched = parseMapDocument(versionSpecific.document)
    expect(dispatched).toMatchObject({ ok: true, document: { schemaVersion: 3 } })
    if (!dispatched.ok) throw new Error(JSON.stringify(dispatched.diagnostics))
    assertPreservedTreeIsIdentityDisjoint(versionSpecific.document, dispatched.document)
  })

  it('round-trips a large envelope-authored document below the JSON text cap', () => {
    const input = largeEnvelopeV2Input()
    const compactV2Json = JSON.stringify(input)
    expect(compactV2Json.length).toBeLessThan(MAX_MAP_DOCUMENT_JSON_CHARACTERS)

    const parsedV2 = parseMapDocumentV2(input)
    expect(parsedV2.ok).toBe(true)
    if (!parsedV2.ok) throw new Error(JSON.stringify(parsedV2.diagnostics))

    const migrated = migrateMapDocumentV2ToV3(parsedV2.document)
    expectLargeTags(migrated)

    const serialized = serializeMapDocumentV3(migrated)
    expect(serialized.length).toBeLessThan(MAX_MAP_DOCUMENT_JSON_CHARACTERS)

    const versionSpecific = parseMapDocumentV3Json(serialized)
    expect(versionSpecific.ok).toBe(true)
    if (!versionSpecific.ok) throw new Error(JSON.stringify(versionSpecific.diagnostics))
    expectLargeTags(versionSpecific.document)

    const generic = parseMapDocumentJson(serialized)
    expect(generic.ok).toBe(true)
    if (!generic.ok) throw new Error(JSON.stringify(generic.diagnostics))
    expectLargeTags(generic.document)
  }, 30_000)

  it.each([
    ['V2', () => fixtureRecord()],
    ['V3', () => structuredClone(v3Fixture()) as unknown as Record<string, unknown>],
  ] as const)('dispatches %s from one detached top-level snapshot', (_label, createInput) => {
    const input = createInput()
    const first = {
      format: input.format,
      schemaVersion: input.schemaVersion,
      decks: input.decks,
    }
    const reads = { format: 0, schemaVersion: 0, decks: 0 }
    const second = {
      format: 'changed-format',
      schemaVersion: 99,
      decks: Array(17),
    }
    for (const property of ['format', 'schemaVersion', 'decks'] as const) {
      Object.defineProperty(input, property, {
        enumerable: true,
        get() {
          reads[property] += 1
          return reads[property] === 1 ? first[property] : second[property]
        },
      })
    }

    const result = parseMapDocument(input)
    expect(result.ok).toBe(true)
    expect(reads).toEqual({ format: 1, schemaVersion: 1, decks: 1 })
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    expect(result.document.decks).toHaveLength((first.decks as unknown[]).length)
  })

  it('dispatches V2 before interpreting unknown section-graph-shaped fields', () => {
    const input = fixtureRecord()
    addOversizedUnknownSectionGraph(input)

    const result = parseMapDocument(input)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected strict V2 parse failure')
    expect(result.diagnostics[0]).toEqual(expect.objectContaining({
      code: 'unrecognized_keys',
      path: ['decks', 0],
      message: expect.stringContaining('facilityAuthorship'),
    }))
  })

  it('returns unsupported format before interpreting section-graph-shaped fields', () => {
    const input = fixtureRecord()
    input.format = 'unknown-map-document'
    addOversizedUnknownSectionGraph(input)

    expect(parseMapDocument(input)).toEqual({
      ok: false,
      diagnostics: [{
        code: 'unsupported_format',
        path: ['format'],
        message: 'Unsupported map document format: unknown-map-document',
      }],
    })
  })

  it('returns unsupported version before interpreting section-graph-shaped fields', () => {
    const input = fixtureRecord()
    input.schemaVersion = 99
    addOversizedUnknownSectionGraph(input)

    expect(parseMapDocument(input)).toEqual({
      ok: false,
      diagnostics: [{
        code: 'unsupported_version',
        path: ['schemaVersion'],
        message: 'Unsupported map document schema version: 99',
      }],
    })
  })

  it('runs section-graph preflight after generic dispatch selects V3', () => {
    const input = structuredClone(v3Fixture())
    input.decks[0].facilityAuthorship.sections = Array(33) as never

    expect(parseMapDocument(input)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        path: [],
        message: expect.stringContaining('facility-compiler-source-budget'),
      })],
    })
  })

  it('contains cyclic materialized input as a bounded diagnostic', () => {
    const cyclic = structuredClone(v3Fixture()) as unknown as Record<string, unknown>
    cyclic.cycle = cyclic
    expect(parseMapDocument(cyclic)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        message: expect.stringContaining('cycle'),
      })],
    })
  })

  it('contains over-depth materialized input as a bounded diagnostic', () => {
    const deep = structuredClone(v3Fixture()) as unknown as Record<string, unknown>
    let current = deep
    for (let depth = 0; depth < 258; depth += 1) {
      const next: Record<string, unknown> = {}
      current.extra = next
      current = next
    }
    expect(parseMapDocument(deep)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        message: expect.stringContaining('nesting limit'),
      })],
    })
  })

  it('migrates 16 detached V2 decks and rejects deck 17 at the V3 boundary', () => {
    const atLimit = v2DeckLimitFixture(16)
    const migrated = migrateMapDocumentV2ToV3(atLimit)

    expect(migrated.decks).toHaveLength(16)
    expect(migrated.decks.map(deck => deck.id)).toEqual(
      Array.from({ length: 16 }, (_, index) => `deck-${index}`),
    )
    migrated.decks.forEach((deck, index) => {
      expect(deck).not.toBe(atLimit.decks[index])
      expect(deck.facilityEnvelope).not.toBe(atLimit.decks[index].facilityEnvelope)
    })

    expect(() => migrateMapDocumentV2ToV3(v2DeckLimitFixture(17))).toThrow(
      'facility-validator-cardinality-budget',
    )
  })

  it('dispatches V2 deck limits as V3 success or a structured semantic diagnostic', () => {
    const atLimit = parseMapDocument(v2DeckLimitFixture(16))
    expect(atLimit).toMatchObject({
      ok: true,
      document: { schemaVersion: 3 },
    })
    if (!atLimit.ok) throw new Error(JSON.stringify(atLimit.diagnostics))
    expect(atLimit.document.decks).toHaveLength(16)

    const overLimitInput = v2DeckLimitFixture(17)
    expect(() => parseMapDocument(overLimitInput)).not.toThrow()
    expect(parseMapDocument(overLimitInput)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        path: [],
        message: expect.stringContaining('facility-validator-cardinality-budget'),
      })],
    })
  })

  it('rejects generic V2 deck 17 from raw length before reading a deck element', () => {
    const input = structuredClone(v2DeckLimitFixture(1))
    let deckReads = 0
    input.decks = new Proxy(Array(17), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          deckReads += 1
          throw new Error('generic V2 dispatch must not read a deck element')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as unknown as typeof input.decks

    expect(parseMapDocument(input)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        path: [],
        message: expect.stringContaining('facility-validator-cardinality-budget'),
      })],
    })
    expect(deckReads).toBe(0)
  })

  it('reads a throwing parent decks getter once before rejecting V2 deck 17', () => {
    const input = structuredClone(v2DeckLimitFixture(1))
    let decksReads = 0
    Object.defineProperty(input, 'decks', {
      get() {
        decksReads += 1
        if (decksReads === 1) return Array(17)
        throw new Error('generic V2 dispatch read parent decks twice')
      },
    })

    expect(parseMapDocument(input)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        path: [],
        message: expect.stringContaining('facility-validator-cardinality-budget'),
      })],
    })
    expect(decksReads).toBe(1)
  })

  it('cannot evade the V2 deck limit with a bounded second parent decks value', () => {
    const input = structuredClone(v2DeckLimitFixture(1))
    const validDecks = input.decks
    let decksReads = 0
    Object.defineProperty(input, 'decks', {
      get() {
        decksReads += 1
        return decksReads === 1 ? Array(17) : validDecks
      },
    })

    expect(parseMapDocument(input)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'semantic_validation',
        path: [],
        message: expect.stringContaining('facility-validator-cardinality-budget'),
      })],
    })
    expect(decksReads).toBe(1)
  })

  it('contains a first-read parent decks getter failure as a boundary error', () => {
    const input = structuredClone(v2DeckLimitFixture(1))
    let decksReads = 0
    Object.defineProperty(input, 'decks', {
      get() {
        decksReads += 1
        throw new Error('hostile parent decks getter')
      },
    })

    expect(parseMapDocument(input)).toEqual({
      ok: false,
      diagnostics: [{ code: 'boundary_error', path: [], message: 'hostile parent decks getter' }],
    })
    expect(decksReads).toBe(1)
  })

  it('rejects direct V2 migration from deck length before reading a deck element', () => {
    const input = structuredClone(v2DeckLimitFixture(1))
    let deckReads = 0
    let mapReads = 0
    input.decks = new Proxy(Array(17), {
      get(target, property, receiver) {
        if (property === 'map') {
          mapReads += 1
          throw new Error('direct V2 migration must not call decks.map')
        }
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          deckReads += 1
          throw new Error('direct V2 migration must not read a deck element')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as unknown as typeof input.decks

    expect(() => migrateMapDocumentV2ToV3(input)).toThrow(
      'facility-validator-cardinality-budget',
    )
    expect(mapReads).toBe(0)
    expect(deckReads).toBe(0)
  })

  it('keeps version-specific V2 parsing compatible with 17 valid decks', () => {
    const result = parseMapDocumentV2(v2DeckLimitFixture(17))

    expect(result).toMatchObject({ ok: true, document: { schemaVersion: 2 } })
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    expect(result.document.decks).toHaveLength(17)
  })

  it('contains hostile generic snapshot access without Proxy structural guarantees', () => {
    const hostileGetter = Object.defineProperty({}, 'format', {
      enumerable: true,
      get() {
        throw new Error('hostile dispatch getter')
      },
    })
    expect(() => parseMapDocument(hostileGetter)).not.toThrow()
    expect(parseMapDocument(hostileGetter)).toEqual({
      ok: false,
      diagnostics: [{ code: 'boundary_error', path: [], message: 'hostile dispatch getter' }],
    })

    const reads: PropertyKey[] = []
    const hostileProxy = new Proxy({}, {
      get(_target, property) {
        reads.push(property)
        if (property === 'format') return 'sci-fi-map-document'
        throw new Error('hostile dispatch proxy')
      },
    })
    expect(() => parseMapDocument(hostileProxy)).not.toThrow()
    reads.length = 0
    expect(parseMapDocument(hostileProxy)).toEqual({
      ok: false,
      diagnostics: [{
        code: 'unsupported_format',
        path: ['format'],
        message: 'Unsupported map document format: undefined',
      }],
    })
    expect(reads).toEqual([])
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

  it('returns a semantic diagnostic for envelope-authored room section membership', () => {
    const input = structuredClone(v3Fixture())
    input.decks[0].facilityAuthorship = { kind: 'envelope-authored' }
    input.decks[0].layers[0].elements = input.decks[0].layers[0].elements.filter(
      element => element.kind !== 'facilitySection' && element.kind !== 'facilityConnection',
    )
    input.decks[0].pressure!.compartments.forEach(compartment => {
      compartment.facilitySectionIds = []
      compartment.facilityConnectionIds = []
    })
    input.locks = []

    expect(parseMapDocumentV3(input)).toEqual({
      ok: false,
      diagnostics: [{
        code: 'semantic_validation',
        path: [],
        message: expect.stringMatching(
          /facility-section-membership-forbidden.*room-command.*envelope-authored/,
        ),
      }],
    })
  })

  it('serializes V3 with one trailing newline and round-trips it', () => {
    const serialized = serializeMapDocumentV3(v3Fixture())
    expect(serialized.endsWith('\n')).toBe(true)
    expect(serialized.endsWith('\n\n')).toBe(false)

    const reparsed = parseMapDocumentJson(serialized)
    expect(reparsed.ok).toBe(true)
    if (!reparsed.ok) throw new Error(JSON.stringify(reparsed.diagnostics))
    expect(reparsed.document).toEqual(v3Fixture())
    expect(parseMapDocumentV3Json(serialized)).toMatchObject({
      ok: true,
      document: { schemaVersion: 3 },
    })
    expect(serializeMapDocumentV3(reparsed.document)).toBe(serialized)
  })

  it.each([
    ['V2', () => serializerBoundaryV2Document(1_000_000), serializeMapDocumentV2],
    [
      'V3',
      () => migrateMapDocumentV2ToV3(serializerBoundaryV2Document(1_000_000)),
      serializeMapDocumentV3,
    ],
  ] as const)('falls back to reopenable compact %s JSON when pretty JSON exceeds the cap', (
    version,
    createDocument,
    serialize,
  ) => {
    const document = createDocument()
    expect(`${JSON.stringify(document, null, 2)}\n`.length).toBeGreaterThan(
      MAX_MAP_DOCUMENT_JSON_CHARACTERS,
    )

    const serialized = serialize(document as never)
    const compact = `${JSON.stringify(document)}\n`
    expect(serialized === compact).toBe(true)
    expect(serialized.length).toBeLessThanOrEqual(MAX_MAP_DOCUMENT_JSON_CHARACTERS)
    expect(serialized.endsWith('\n')).toBe(true)
    expect(serialized.endsWith('\n\n')).toBe(false)

    const versionSpecific = version === 'V2'
      ? parseMapDocumentV2Json(serialized)
      : parseMapDocumentV3Json(serialized)
    expect(versionSpecific.ok).toBe(true)
    if (!versionSpecific.ok) throw new Error(JSON.stringify(versionSpecific.diagnostics))
    expect(versionSpecific.document).toEqual(document)

    const generic = parseMapDocumentJson(serialized)
    expect(generic.ok).toBe(true)
    if (!generic.ok) throw new Error(JSON.stringify(generic.diagnostics))
    expect(generic.document).toEqual(
      version === 'V2' ? migrateMapDocumentV2ToV3(document as MapDocumentV2) : document,
    )
  }, 30_000)

  it.each([
    [
      'V2',
      () => serializerBoundaryV2Document(1, 'x'.repeat(MAX_MAP_DOCUMENT_JSON_CHARACTERS)),
      serializeMapDocumentV2,
    ],
    [
      'V3',
      () => migrateMapDocumentV2ToV3(
        serializerBoundaryV2Document(1, 'x'.repeat(MAX_MAP_DOCUMENT_JSON_CHARACTERS)),
      ),
      serializeMapDocumentV3,
    ],
  ] as const)('rejects %s serialization when compact JSON exceeds the parser cap', (
    _version,
    createDocument,
    serialize,
  ) => {
    const document = createDocument()
    expect(`${JSON.stringify(document)}\n`.length).toBeGreaterThan(
      MAX_MAP_DOCUMENT_JSON_CHARACTERS,
    )

    expect(() => serialize(document as never)).toThrow(
      expect.objectContaining({
        name: 'TypeError',
        message: expect.stringContaining('document-json-size-budget'),
      }),
    )
  }, 30_000)
})
