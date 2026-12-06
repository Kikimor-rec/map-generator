import { generateStableId } from '../generators/rng'
import type { MapJSONV2, MapJSONV2Room } from '../generators/mapJsonV2'
import { normalizeEditorDocument, type EditorDocument } from '../domain/editorDocument'
import type { EditorVerticalConnection } from '../domain/editorVerticalConnections'
import { stableId, type MapDocumentV2 } from '../domain/mapDocumentV2'
import {
  GENERATED_VERTICAL_FEATURE,
  parseGeneratedVerticalTag,
  type GeneratedVerticalTag,
} from '../generators/generatedVerticalTags'

type MarkedStop = {
  payloadDeckId: string
  payloadRoom: MapJSONV2Room
  tag: GeneratedVerticalTag
}

/** Reifies strict generated vertical tags after the V2 payload has been projected into an editor document. */
export function reifyGeneratedVerticalConnections(
  payload: Readonly<MapJSONV2>,
  document: MapDocumentV2,
): EditorDocument {
  const metadataTags = payload.meta.tags.filter(tag => tag.startsWith('maptool:vertical:'))
  const markedStops = collectMarkedStops(payload)
  if (metadataTags.length === 0 && markedStops.length === 0) return document as EditorDocument
  if (metadataTags.length !== 1 || metadataTags[0] !== GENERATED_VERTICAL_FEATURE) {
    throw new TypeError('Generated vertical room tags require the current feature marker')
  }
  if (markedStops.length === 0) throw new TypeError('Generated vertical feature marker has no landing stops')

  const connections = [...groupStopsByShaft(markedStops, payload, document).values()].map(group => {
    const connectionId = stableId(generateStableId('generated-vertical-connection', group.tag.shaftId, 0))
    const stops = group.stops.map(stop => ({
      id: stableId(generateStableId('generated-vertical-stop', `${group.tag.shaftId}:${stop.payloadDeckId}`, 0)),
      deckId: stableId(stop.payloadDeckId),
      roomId: stableId(stop.payloadRoom.id),
    }))
    return {
      id: connectionId,
      name: defaultName(group.tag.kind),
      kind: group.tag.kind === 'service' ? 'service-shaft' : group.tag.kind,
      access: group.tag.access,
      visibility: group.tag.visibility,
      stops,
    } satisfies EditorVerticalConnection
  })

  const existing = (document as EditorDocument).verticalConnections ?? []
  return normalizeEditorDocument({ ...document, verticalConnections: [...existing, ...connections] })
}

function collectMarkedStops(payload: Readonly<MapJSONV2>): MarkedStop[] {
  const stops: MarkedStop[] = []
  for (const deck of payload.decks) for (const room of deck.rooms) {
    const reserved = room.tags.filter(tag => tag.startsWith('maptool:vertical:'))
    if (reserved.length > 1) throw new TypeError('A generated vertical landing needs exactly one vertical tag')
    if (reserved.length === 1) stops.push({ payloadDeckId: deck.id, payloadRoom: room, tag: parseGeneratedVerticalTag(reserved[0])! })
  }
  return stops
}

function groupStopsByShaft(
  stops: readonly MarkedStop[],
  payload: Readonly<MapJSONV2>,
  document: MapDocumentV2,
): Map<string, { tag: GeneratedVerticalTag; stops: MarkedStop[] }> {
  const groups = new Map<string, { tag: GeneratedVerticalTag; stops: MarkedStop[] }>()
  for (const stop of stops) {
    assertProjectedLanding(payload, document, stop)
    const group = groups.get(stop.tag.shaftId)
    if (!group) {
      groups.set(stop.tag.shaftId, { tag: stop.tag, stops: [stop] })
      continue
    }
    if (group.tag.kind !== stop.tag.kind || group.tag.access !== stop.tag.access || group.tag.visibility !== stop.tag.visibility) {
      throw new TypeError('Generated vertical shaft tags must agree on kind, access, and visibility')
    }
    group.stops.push(stop)
  }
  for (const group of groups.values()) {
    if (group.stops.length < 2 || group.stops.length > 16) throw new TypeError('Generated vertical shaft needs 2–16 stops')
    const deckIds = new Set(group.stops.map(stop => stop.payloadDeckId))
    if (deckIds.size !== group.stops.length || deckIds.size !== payload.decks.length) {
      throw new TypeError('Generated vertical shaft needs exactly one stop on every payload deck')
    }
  }
  return groups
}

function assertProjectedLanding(payload: Readonly<MapJSONV2>, document: MapDocumentV2, stop: MarkedStop): void {
  const payloadDeck = payload.decks.find(deck => deck.id === stop.payloadDeckId)
  const documentDeck = document.decks.find(deck => deck.id === stop.payloadDeckId)
  const documentRoom = documentDeck?.rooms.find(room => room.id === stop.payloadRoom.id)
  if (!payloadDeck || !documentDeck || !documentRoom || documentRoom.geometry.kind !== 'rect' || stop.payloadRoom.geometry.kind !== 'rect'
    || !sameRect(documentRoom.geometry, stop.payloadRoom.geometry)) {
    throw new TypeError('Generated vertical landing does not match the projected payload room')
  }
}

function sameRect(
  left: { kind: 'rect'; x: number; y: number; width: number; height: number },
  right: { kind: 'rect'; x: number; y: number; width: number; height: number },
): boolean {
  return left.x === right.x && left.y === right.y && left.width === right.width && left.height === right.height
}

function defaultName(kind: GeneratedVerticalTag['kind']): string {
  if (kind === 'lift') return 'Main lift'
  if (kind === 'service') return 'Service shaft'
  return 'Stairs'
}
