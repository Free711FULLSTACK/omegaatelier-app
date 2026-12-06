export const readActions = ['robot.status','robot.capabilities','robot.rooms','robot.last-cleaning'] as const
export const writeActions = ['robot.start','robot.pause','robot.resume','robot.stop','robot.home','robot.fan','robot.water','robot.clean-rooms','robot.clean-zone'] as const
export const actions = [...readActions,...writeActions]
export type Action = typeof actions[number]
export function validAction(value:unknown):value is Action { return typeof value==='string' && (actions as readonly string[]).includes(value) }
export function validate(action:Action, input:unknown):boolean {
  if (!input || typeof input!=='object' || Array.isArray(input)) return false
  const p=input as Record<string,unknown>
  const allowed:Record<string,string[]>={
    'robot.fan':['level'],'robot.water':['level'],
    'robot.clean-rooms':['rooms','revision','confirmedFloor'],
    'robot.clean-zone':['rect','revision','confirmedFloor'],
  }
  if(Object.keys(p).some(k=>!(allowed[action]??[]).includes(k))) return false
  if(action==='robot.fan'||action==='robot.water') return typeof p.level==='string' && /^[a-z_]{1,24}$/.test(p.level)
  if(action==='robot.clean-rooms'||action==='robot.clean-zone') {
    if(p.confirmedFloor!==true||typeof p.revision!=='string'||p.revision.length<1||p.revision.length>180)return false
    if(action==='robot.clean-rooms')return Array.isArray(p.rooms)&&p.rooms.length>0&&p.rooms.length<=32&&new Set(p.rooms).size===p.rooms.length&&p.rooms.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=255)
    return Array.isArray(p.rect)&&p.rect.length===4&&p.rect.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000)&&p.rect[0]<p.rect[2]&&p.rect[1]<p.rect[3]
  }
  return true
}
