import {validate,type Action} from './actions'
type Get=<T=Record<string,any>>(path:string,body?:unknown)=>Promise<T>
export async function supported(get:Get) {
 const caps=await get('/api/capabilities')
 const health=await get('/api/health')
 if(health.profile==='sim'||caps.profile==='sim')return [] as Action[]
 const features=caps.features as string[]|undefined
 if(!Array.isArray(features))return ['robot.status','robot.capabilities'] as Action[]
 const table:Record<string,Action[]>={start:['robot.start'],pause:['robot.pause'],resume:['robot.resume'],stop:['robot.stop'],home:['robot.home'],fan:['robot.fan'],water:['robot.water'],map:['robot.rooms'],rooms:['robot.clean-rooms'],room_target:['robot.clean-rooms'],zones:['robot.clean-zone'],target_clean:['robot.clean-zone'],runs:['robot.last-cleaning']}
 return [...new Set(['robot.status','robot.capabilities',...Object.entries(table).flatMap(([feature,list])=>features.includes(feature)?list:[])])] as Action[]
}
export async function executeRobot(action:Action,input:Record<string,any>,get:Get) {
 if(!validate(action,input))throw Error('invalid_parameters')
 const available=await supported(get)
 if(!available.includes(action))throw Error('unsupported')
 if(action==='robot.capabilities')return {actions:available}
 const state=await get('/api/state')
 if(action==='robot.status') {
  const states:Record<string,string>={cleaning:'reinigt',paused:'ist pausiert',docked:'steht an der Station',charging:'lädt',returning:'fährt zur Station',idle:'ist bereit',error:'meldet eine Störung',unknown:'hat einen unbekannten Zustand'}
  const online=state.online??state.connected??false
  return {online,state:state.state,battery:state.battery??null,area:state.clean_area??null,minutes:state.clean_time??null,error:state.error??null,updatedAt:state.last_update??null,
    speech:online?'Der Roboter '+(states[state.state]??'hat einen unbekannten Zustand')+(typeof state.battery==='number'?'. Akku '+Math.round(state.battery)+' Prozent.':'.'):'Der Roboter ist gerade nicht erreichbar.'}
 }
 if(action==='robot.last-cleaning') {
  const history=await get('/api/map/runs')
  return {runs:Array.isArray(history.runs)?history.runs.slice(0,1):[]}
 }
 if(action==='robot.rooms') {
  const map=await get('/api/map/vector')
  if(!map.ok||!map.layout_revision)throw Error('map_unavailable')
  return {revision:map.layout_revision,requiresFloorConfirmation:map.map_source!=='realtime',rooms:map.rooms.map((r:any)=>({id:r.id,name:r.name}))}
 }
 if(!(state.online??state.connected))throw Error('robot_offline')
 if(action==='robot.clean-rooms'||action==='robot.clean-zone') {
  const map=await get('/api/map/vector?force=1')
  if(!map.ok||map.layout_revision!==input.revision)throw Error('map_changed')
  if(action==='robot.clean-rooms'&&!input.rooms.every((id:number)=>map.rooms.some((r:any)=>r.id===id)))throw Error('room_missing')
  if(action==='robot.clean-zone'&&(input.rect[2]>=map.width||input.rect[3]>=map.height))throw Error('zone_outside_map')
  return get('/api/map/target-clean',{mode:action==='robot.clean-rooms'?'rooms':'zone',target:input.rooms??input.rect,revision:input.revision,passes:1,confirm_floor:true})
 }
 if(action==='robot.fan'||action==='robot.water') {
  const caps=await get('/api/capabilities'),kind=action.split('.')[1]
  if(!caps[kind+'_levels']?.includes(input.level))throw Error('level_unsupported')
  return get('/api/'+kind,{level:input.level})
 }
 return get('/api/command',{action:action.split('.')[1]})
}
