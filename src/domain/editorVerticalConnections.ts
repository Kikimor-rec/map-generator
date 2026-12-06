import { stableId, type MapDocumentV2, type StableId, type RectRoomGeometry } from './mapDocumentV2'
import type { EditorDocument } from './editorDocument'
import type { IntPoint } from '../geometry/types'

export const MAX_VERTICAL_CONNECTIONS = 128
export const MAX_VERTICAL_STOPS = 16
export const VERTICAL_KINDS = ['lift', 'stairs', 'service-shaft'] as const
export type VerticalConnectionKind = typeof VERTICAL_KINDS[number]
/** Explicit vertical ports; their position is the centre of the referenced landing. */
export interface VerticalConnectionStop { readonly id: StableId; readonly deckId: StableId; readonly roomId: StableId }
export interface EditorVerticalConnection {
  readonly id: StableId
  readonly name: string
  readonly kind: VerticalConnectionKind
  readonly access: 'public' | 'restricted'
  /** Filters the connection symbol; the landing rooms have their own visibility. */
  readonly visibility: 'player' | 'gm'
  readonly stops: readonly VerticalConnectionStop[]
}

export function verticalConnectionIds(document: MapDocumentV2 & Pick<EditorDocument, 'verticalConnections'>): StableId[] {
  return (document.verticalConnections ?? []).flatMap(connection => [connection.id, ...connection.stops.map(stop => stop.id)])
}
export function verticalConnectionForRoom(document: MapDocumentV2 & Pick<EditorDocument, 'verticalConnections'>, deckId: string, roomId: string) {
  return document.verticalConnections?.find(connection => connection.stops.some(stop => stop.deckId === deckId && stop.roomId === roomId))
}
export function normalizeVerticalConnections(map: MapDocumentV2, input: readonly EditorVerticalConnection[], usedIds: Set<string>): readonly EditorVerticalConnection[] {
  if (!Array.isArray(input) || input.length > MAX_VERTICAL_CONNECTIONS) throw new TypeError('A project supports at most 128 vertical connections')
  const owners = new Set<string>()
  const reserve = (value: string) => {
    const id = stableId(value)
    if (id.length > 128 || usedIds.has(id)) throw new TypeError('Vertical connection and stop IDs must be unique and at most 128 characters')
    usedIds.add(id)
    return id
  }
  return Object.freeze(input.map((connection:EditorVerticalConnection) => {
    if (!connection || typeof connection.name !== 'string' || !connection.name.trim() || connection.name.length > 128
      || !VERTICAL_KINDS.includes(connection.kind) || !['public','restricted'].includes(connection.access)
      || !['player','gm'].includes(connection.visibility)) throw new TypeError('Invalid vertical connection details')
    if (!Array.isArray(connection.stops) || connection.stops.length < 2 || connection.stops.length > MAX_VERTICAL_STOPS) throw new TypeError('A vertical connection needs 2–16 stops')
    const id=reserve(connection.id),decks=new Set<string>(),levels=new Set<number>()
    let footprint: string | undefined
    const stops=connection.stops.map((stop:VerticalConnectionStop) => {
      const stopId=reserve(stop.id),deck=map.decks.find(deck=>deck.id===stop.deckId),room=deck?.rooms.find(room=>room.id===stop.roomId)
      if (!deck || !room || room.geometry.kind !== 'rect') throw new TypeError('Vertical stops need existing rectangular landing rooms')
      const key=JSON.stringify([deck.id,room.id])
      if (decks.has(deck.id) || levels.has(deck.level) || owners.has(key)) throw new TypeError('Vertical stops need distinct decks/levels and cannot reuse a landing')
      decks.add(deck.id);levels.add(deck.level);owners.add(key)
      const shape=JSON.stringify(room.geometry)
      if (footprint !== undefined && shape !== footprint) throw new TypeError('Vertical landing footprints must stay aligned on every deck')
      footprint=shape
      return Object.freeze({id:stopId,deckId:deck.id,roomId:room.id})
    })
    return Object.freeze({id,name:connection.name,kind:connection.kind,access:connection.access,visibility:connection.visibility,stops:Object.freeze(stops)})
  }))
}

export function verticalStopDrawing(document: EditorDocument, connection: EditorVerticalConnection, stop: VerticalConnectionStop) {
  const room=document.decks.find(deck=>deck.id===stop.deckId)!.rooms.find(room=>room.id===stop.roomId)!
  const {x,y,width,height}=room.geometry as RectRoomGeometry
  const centre=x+width/2,size=Math.min(width,height)*0.34,top=y+height*0.12
  const lines:IntPoint[][]=[]
  if(connection.kind==='lift') {
    for(const sign of [-1,1]) {
      const left=centre+sign*size*0.24,head=sign<0?top:top+size
      lines.push([{x:left,y:top},{x:left,y:top+size}],[{x:left-size*0.14,y:head-sign*size*0.2},{x:left,y:head},{x:left+size*0.14,y:head-sign*size*0.2}])
    }
  } else {
    for(let index=0;index<6;index++) {
      const step=connection.kind==='stairs'?index*size/6:0
      lines.push([{x:centre-size/2+step,y:top+index*size/6},{x:centre+size/2,y:top+index*size/6}])
    }
    if(connection.kind==='service-shaft') for(const side of [-1,1]) lines.push([{x:centre+side*size/2,y:top},{x:centre+side*size/2,y:top+size}])
  }
  const kind=connection.kind==='lift'?'Lift':connection.kind==='stairs'?'Stairs':'Shaft'
  const levels=connection.stops.filter(value=>value.id!==stop.id).map(value=>document.decks.find(deck=>deck.id===value.deckId)!.level).sort((a,b)=>a-b)
  const destinations=`${kind} to ${levels.map(level=>`L${level}`).join(', ')}${connection.access==='restricted'?' [restricted]':''}`
  const fontSize=Math.min(384,height*0.14,width*0.8/Math.max(1,room.name.length,destinations.length)*1.4)
  return {lines,name:room.name,destinations,fontSize,maxWidth:width*0.86,x:centre,nameY:y+height*0.66,levelsY:y+height*0.85}
}
