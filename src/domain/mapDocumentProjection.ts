import {
  createMapDocumentV2,
  type LayerElementRef,
  type LockEntityKind,
  type MapDocumentV2,
  type MapDocumentV2Content,
} from './mapDocumentV2'
import type { MapDocumentV3, RouteProfileV1 } from './mapDocumentV3'

export type EnvelopeProjectionErrorCode =
  | 'section-graph'
  | 'polygon-room'
  | 'facility-membership'
  | 'facility-layer-reference'
  | 'facility-lock-reference'
  | 'non-default-route-profile'
  | 'invalid-pressure-downgrade'

export class EnvelopeProjectionError extends TypeError {
  declare readonly entityId?: string

  constructor(
    readonly code: EnvelopeProjectionErrorCode,
    readonly deckId: string,
    entityId: string | undefined,
    message: string,
  ) {
    super(`${code}: ${message}`)
    this.name = 'EnvelopeProjectionError'
    if (entityId !== undefined) this.entityId = entityId
  }
}

function fail(
  code: EnvelopeProjectionErrorCode,
  deckId: string,
  entityId: string | undefined,
  message: string,
): never {
  throw new EnvelopeProjectionError(code, deckId, entityId, message)
}

function isDefaultV2Profile(profile: RouteProfileV1, routeKind: string): boolean {
  return profile.version === 1
    && profile.purpose === routeKind
    && profile.traversalMode === 'walk'
    && profile.exposure === 'interior'
    && profile.accessRole === undefined
    && profile.hazardRoles.length === 0
    && profile.scenarioRoles.length === 0
}

function preflightProjection(document: MapDocumentV3): void {
  for (const deck of document.decks) {
    if (deck.facilityAuthorship.kind !== 'envelope-authored') {
      fail('section-graph', deck.id, undefined, `Deck ${deck.id} uses section-graph authorship`)
    }
    for (const room of deck.rooms) {
      if (room.geometry.kind === 'polygon') {
        fail('polygon-room', deck.id, room.id, `Room ${room.id} on deck ${deck.id} uses polygon geometry`)
      }
      if (room.facilitySectionId !== undefined) {
        fail(
          'facility-membership',
          deck.id,
          room.id,
          `Entity ${room.id} on deck ${deck.id} has facility membership`,
        )
      }
    }
    if (deck.pressure !== undefined) {
      if (deck.pressure.version !== 2) {
        fail(
          'invalid-pressure-downgrade',
          deck.id,
          deck.pressure.outsideCompartmentId,
          `Pressure entity ${deck.pressure.outsideCompartmentId} on deck ${deck.id} cannot downgrade to V1`,
        )
      }
      for (const compartment of deck.pressure.compartments) {
        if (
          compartment.facilitySectionIds.length > 0
          || compartment.facilityConnectionIds.length > 0
        ) {
          fail(
            'facility-membership',
            deck.id,
            compartment.id,
            `Entity ${compartment.id} on deck ${deck.id} has facility membership`,
          )
        }
      }
    }
    for (const layer of deck.layers) {
      for (const element of layer.elements) {
        if (element.kind === 'facilitySection' || element.kind === 'facilityConnection') {
          fail(
            'facility-layer-reference',
            deck.id,
            element.id,
            `Layer entity ${element.id} on deck ${deck.id} references facility structure`,
          )
        }
      }
    }
    for (const route of deck.routes) {
      if (!isDefaultV2Profile(route.profile, route.kind)) {
        fail(
          'non-default-route-profile',
          deck.id,
          route.id,
          `Route ${route.id} on deck ${deck.id} has a non-default V2 profile`,
        )
      }
    }
    for (const lock of document.locks) {
      if (
        lock.target.kind === 'entity'
        && lock.target.deckId === deck.id
        && (lock.target.entityKind === 'facilitySection'
          || lock.target.entityKind === 'facilityConnection')
      ) {
        fail(
          'facility-lock-reference',
          deck.id,
          lock.id,
          `Lock ${lock.id} on deck ${deck.id} references facility structure`,
        )
      }
    }
  }
}

export function projectEnvelopeAuthoredV3ToV2(document: MapDocumentV3): MapDocumentV2 {
  preflightProjection(document)
  const source = structuredClone(document)

  return createMapDocumentV2({
    id: source.id,
    archetype: source.archetype,
    generatorVersion: source.generatorVersion,
    provenance: source.provenance,
    locks: source.locks.map(lock => ({
      id: lock.id,
      scope: lock.scope,
      target: lock.target.kind === 'document'
        ? { kind: 'document' }
        : lock.target.kind === 'deck'
          ? { kind: 'deck', deckId: lock.target.deckId }
          : {
              kind: 'entity',
              deckId: lock.target.deckId,
              entityKind: lock.target.entityKind as LockEntityKind,
              entityId: lock.target.entityId,
            },
      ...(lock.reason === undefined ? {} : { reason: lock.reason }),
    })),
    decks: source.decks.map(deck => ({
      id: deck.id,
      name: deck.name,
      level: deck.level,
      facilityEnvelope: deck.facilityEnvelope,
      structuralVoids: deck.structuralVoids,
      zonePolygons: deck.zonePolygons,
      rooms: deck.rooms.map(room => {
        const { facilitySectionId: _facilitySectionId, ...base } = room
        return base
      }),
      doors: deck.doors,
      routes: deck.routes.map(route => {
        const { profile: _profile, ...base } = route
        return base
      }),
      junctions: deck.junctions,
      ...(deck.pressure === undefined
        ? {}
        : {
            pressure: {
              version: 1 as const,
              outsideCompartmentId: deck.pressure.outsideCompartmentId,
              externalEnvironment: deck.pressure.externalEnvironment,
              compartments: deck.pressure.compartments.map(compartment => {
                const {
                  facilitySectionIds: _facilitySectionIds,
                  facilityConnectionIds: _facilityConnectionIds,
                  ...base
                } = compartment
                return base
              }),
              exteriorHatchDoorIds: deck.pressure.exteriorHatchDoorIds,
              interlockGroups: deck.pressure.interlockGroups,
            },
          }),
      layers: deck.layers.map(layer => ({
        ...layer,
        elements: layer.elements as readonly LayerElementRef[],
      })),
    })) as MapDocumentV2Content['decks'],
  })
}
