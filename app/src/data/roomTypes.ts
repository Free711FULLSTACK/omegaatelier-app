import { createBlankPlan } from './templates'
import { uuid } from '@/lib/utils'
import type { Point, RoomZone } from '@/types'

function preset(id: string, label: string, width: number, depth: number, item: string, aiContext: string, zone: RoomZone = 'indoor') {
  return { id, label, width, depth, item, aiContext, zone, height: 250,
    floorMaterialId: zone === 'wet' ? 'floor-ceramic-light' : zone === 'technical' ? 'floor-concrete' : zone === 'outdoor' ? 'floor-slate' : 'floor-oak-parquet',
    wallMaterialId: 'wall-plaster' }
}
export const openPlan = preset('offen','Grundriss oder offener Plan',700,500,'sofa-2seat','open plan')
export const roomTypes = [
  preset('schlafzimmer','Schlafzimmer',400,350,'bed-140','bedroom'),
  preset('wohnzimmer','Wohnzimmer',520,420,'sofa-2seat','living room'),
  preset('kueche','Küche',390,330,'kitchen-island','kitchen'),
  preset('terrasse','Hof oder Terrasse',600,450,'outdoor-table','patio','outdoor'),
  preset('kinderzimmer','Kinderzimmer',360,330,'bed-90','nursery'),
  preset('badezimmer','Badezimmer',360,300,'bathtub','bathroom','wet'),
  preset('wandschrank','Wandschrank',280,220,'bookshelf','walk-in closet'),
  preset('geschaeft','Geschäft',700,540,'bookshelf-wide','shop'),
  preset('arbeitszimmer','Arbeitszimmer',350,300,'desk-office','study'),
  preset('heimkino','Heimkino',550,420,'wall-screen','home cinema'),
  preset('cafe','Café & Bar',760,530,'table-dining-6','cafe'),
  preset('garage','Garage',600,360,'bookshelf','garage','technical'),
  preset('flur','Flur',460,210,'shoe-bench','hallway'),
  preset('esszimmer','Esszimmer',450,360,'table-dining-6','dining room'),
  preset('fitnessstudio','Fitnessstudio',680,520,'gym-rings','gym'),
  preset('waesche','Wäsche',270,250,'washer','laundry','wet'),
  preset('empfang','Empfang',550,410,'armchair','reception'),
  preset('buero','Büro',600,450,'desk-office','office'),
  preset('beauty-salon','Beauty-Salon',520,430,'mirror','beauty salon'),
  preset('veranstaltungsraum','Veranstaltungsraum',1000,700,'grand-piano','event hall'),
]
export type Preset = typeof openPlan
type Vertex = [number, number]
const rounded: Vertex[] = Array.from({length: 9}, (_, i) => {
  const angle = i * Math.PI / 16
  return [.65 + .35 * Math.cos(angle), .65 + .35 * Math.sin(angle)]
})
export const shapes: {label: string; vertices: Vertex[]}[] = [
  { label: 'Rechteck', vertices: [[0,0],[1,0],[1,1],[0,1]] },
  { label: 'L-Form', vertices: [[0,0],[1,0],[1,.55],[.55,.55],[.55,1],[0,1]] },
  { label: 'T-Form', vertices: [[0,0],[1,0],[1,.4],[.7,.4],[.7,1],[.3,1],[.3,.4],[0,.4]] },
  { label: 'Ausschnitt', vertices: [[0,0],[.35,0],[.35,.4],[.65,.4],[.65,0],[1,0],[1,1],[0,1]] },
  { label: 'Rundungen', vertices: [[0,0],[1,0],...rounded,[0,1]] },
  { label: 'Z-Form', vertices: [[0,0],[.7,0],[.7,.35],[1,.35],[1,1],[.3,1],[.3,.65],[0,.65]] },
]
export function makeRoom(type: Preset, vertices?: Vertex[]) {
  const doc = createBlankPlan(type.label)
  doc.roomType = type.id
  doc.settings.theme = 'light'
  doc.settings.gridSize = 100
  const floor = doc.floors[0]
  floor.extent = { width: type.width + 140, height: type.depth + 140 }
  if (!vertices) return doc
  const polygon: Point[] = vertices.map(([x, y]) => ({ x: Math.round(70+x*type.width), y: Math.round(70+y*type.depth) }))
  floor.rooms.push({ id: uuid(), name: type.label, polygon, zoneType: type.zone, floorMaterialId: type.floorMaterialId, wallMaterialId: type.wallMaterialId })
  floor.walls = polygon.map((a, i) => ({ id: uuid(), a: {...a}, b: {...polygon[(i+1)%polygon.length]}, thickness: 14, height: type.height }))
  const length = (w: typeof floor.walls[number]) => Math.hypot(w.b.x-w.a.x,w.b.y-w.a.y)
  const door = floor.walls.reduce((a,b) => length(a) > length(b) ? a : b)
  Object.assign(door, {subtype:'door', openingWidth:90, openingHeight:210})
  return doc
}
