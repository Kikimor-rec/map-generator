import { normalizeEditorPreset, EDITOR_PRESET_FORMAT, type EditorPreset } from './editorPresets'
import { STANDARD_EDITOR_LAYERS } from './editorLayers'
import { createMapDocumentV2, stableId } from './mapDocumentV2'
import { planRoomFurnishing } from './interiorFurnishing'

let cached:readonly EditorPreset[]|undefined
export function builtinEditorPresets():readonly EditorPreset[] {
  if(cached) return cached
  const specifications=[
    {id:'airlock',name:'Airlock chamber · 5×5',type:'airlock',width:5,height:5},
    {id:'generator',name:'Power generator · 8×8',type:'power_core',width:8,height:8},
    {id:'bridge',name:'Standard bridge · 8×8',type:'bridge',width:8,height:8},
    {id:'mess',name:'Mess hall · 8×6',type:'rec_room',width:8,height:6},
    {id:'cabin',name:'Standard cabin · 6×6',type:'crew_quarters',width:6,height:6},
  ]
  const singleDeckPresets=specifications.map(spec=>{
    const id=stableId(`builtin-${spec.id}`),deckId=stableId(`${id}-deck`),roomId=stableId(`${id}-room`)
    const ports=(spec.id==='airlock'?['north','south'] as const:['north'] as const).map((side,index)=>({id:stableId(`${id}-port-${index}`),side,offset:.5,mode:'fixed' as const,routeIds:[],doorId:stableId(`${id}-door-${index}`)}))
    const layers=STANDARD_EDITOR_LAYERS.filter(layer=>['rooms','routes','props'].includes(layer.role)).map((layer,index)=>({id:stableId(`${id}-${layer.role}`),...layer,visible:true,locked:false,opacity:1,order:index,
      elements:layer.role==='rooms'?[{kind:'room' as const,id:roomId},...ports.map(port=>({kind:'port' as const,id:port.id}))]:layer.role==='routes'?ports.map(port=>({kind:'door' as const,id:port.doorId})):[]}))
    const document=createMapDocumentV2({id:`${id}-project`,archetype:'ship',provenance:{source:'preset',sourceVersion:'1',stages:[]},decks:[{
      id:deckId,name:'Preset',level:1,facilityEnvelope:{id:`${id}-envelope`,archetype:'ship',geometry:{polygons:[{outer:[{x:0,y:0},{x:spec.width*1024,y:0},{x:spec.width*1024,y:spec.height*1024},{x:0,y:spec.height*1024}],holes:[]}]}},
      rooms:[{id:roomId,name:spec.name.split(' · ')[0],type:spec.type,geometry:{kind:'rect',x:0,y:0,width:spec.width*1024,height:spec.height*1024},ports,
        ...(spec.id==='airlock'?{pressureCompartmentId:`${id}-chamber`}:{})}],
      doors:ports.map((port,index)=>({id:port.doorId,roomId,portId:port.id,semantic:'hatch',routeIds:[],pressureBoundary:spec.id==='airlock',exterior:false,
        ...(spec.id==='airlock'?{pressureRole:'inner-hatch' as const,interlockGroupId:`${id}-interlock`,fromCompartmentId:`${id}-chamber`,toCompartmentId:`${id}-inside-${index}`}:{})})),layers,
      ...(spec.id==='airlock'?{pressure:{version:1 as const,outsideCompartmentId:`${id}-outside`,externalEnvironment:'vacuum' as const,
        compartments:[{id:`${id}-outside`,label:'Outside',kind:'exterior' as const,nominalState:'vacuum' as const,roomIds:[]},
          {id:`${id}-chamber`,label:'Airlock chamber',kind:'airlock' as const,nominalState:'pressurized' as const,roomIds:[roomId]},
          ...ports.map((_port,index)=>({id:`${id}-inside-${index}`,label:`Inner side ${index+1}`,kind:'pressurized' as const,nominalState:'pressurized' as const,roomIds:[]}))],
        exteriorHatchDoorIds:[],interlockGroups:[{id:`${id}-interlock`,chamberRoomId:roomId,innerDoorIds:ports.map(port=>port.doorId)}]}}:{}),
    }]})
    const props=planRoomFurnishing(document,deckId,roomId,{seed:17,variant:0,idPrefix:stableId(`${id}-prop`),layerId:stableId(`${id}-props`)}).props
    return normalizeEditorPreset({format:EDITOR_PRESET_FORMAT,schemaVersion:1,id,name:spec.name,document:{...document,props}})
  })
  cached=Object.freeze([...singleDeckPresets,builtinTurbolift()])
  return cached
}

function builtinTurbolift():EditorPreset {
  const root='builtin-turbolift'
  const decks=[1,0].map((level,index)=>{
    const prefix=`${root}-${index}`,deckId=stableId(`${prefix}-deck`),roomId=stableId(`${prefix}-room`),portId=stableId(`${prefix}-port`),doorId=stableId(`${prefix}-door`)
    return {id:deckId,name:index===0?'Upper landing':'Lower landing',level,
      facilityEnvelope:{id:stableId(`${prefix}-envelope`),archetype:'ship' as const,geometry:{polygons:[{outer:[{x:0,y:0},{x:5120,y:0},{x:5120,y:5120},{x:0,y:5120}],holes:[]}]}},
      rooms:[{id:roomId,name:'Turbolift',type:'turbolift',geometry:{kind:'rect' as const,x:0,y:0,width:5120,height:5120},ports:[{id:portId,side:'east' as const,offset:.5,mode:'fixed' as const,routeIds:[],doorId}]}],
      doors:[{id:doorId,roomId,portId,semantic:'door' as const,routeIds:[],pressureBoundary:false,exterior:false}],
      layers:STANDARD_EDITOR_LAYERS.filter(layer=>['rooms','routes','props','labels'].includes(layer.role)).map((layer,order)=>({id:stableId(`${prefix}-${layer.role}`),name:layer.name,role:layer.role,order,visible:true,locked:false,opacity:1,
        elements:layer.role==='rooms'?[{kind:'room' as const,id:roomId},{kind:'port' as const,id:portId}]:layer.role==='routes'?[{kind:'door' as const,id:doorId}]:layer.role==='labels'?[{kind:'room' as const,id:roomId}]:[]})),
    }
  })
  const base=createMapDocumentV2({id:`${root}-project`,archetype:'ship',provenance:{source:'preset',sourceVersion:'2',stages:[]},decks})
  const props=base.decks.flatMap((deck,index)=>planRoomFurnishing(base,deck.id,deck.rooms[0].id,{seed:17,variant:0,idPrefix:stableId(`${root}-${index}-prop`),layerId:deck.layers.find(layer=>layer.role==='props')!.id}).props)
  return normalizeEditorPreset({format:EDITOR_PRESET_FORMAT,schemaVersion:2,id:stableId(root),name:'Turbolift · 2 floors',anchorDeckId:base.decks[0].id,
    document:{...base,props,verticalConnections:[{id:stableId(`${root}-connection`),name:'Turbolift',kind:'lift',access:'public',visibility:'player',stops:base.decks.map((deck,index)=>({id:stableId(`${root}-stop-${index}`),deckId:deck.id,roomId:deck.rooms[0].id}))}]}})
}
