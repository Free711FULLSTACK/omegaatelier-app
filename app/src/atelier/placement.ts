import type { Floor, PlacedFurniture, Point } from '@/types'

export type Placement = { piece:PlacedFurniture; existing:boolean }

/** Centimetres, in plan coordinates. Project the rotated footprint before
 * clamping so the user can still move a rotated rectangular piece to an edge. */
export function placeInPlan(piece:PlacedFurniture,point:Point,extent:Floor['extent'],step:number) {
  const [w,h]=piece.size??[60,60]
  const angle=(piece.rotation??0)*Math.PI/180
  const c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle))
  function axis(n:number,size:number,span:number) {
    const inset=Math.min(span,size)/2
    const snapped=step>0?Math.round(n/step)*step:Math.round(n)
    return Math.max(inset,Math.min(span-inset,snapped))
  }
  return {...piece,position:{
    x:axis(point.x,w*c+h*s,extent.width),
    y:axis(point.y,h*c+w*s,extent.height),
  }}
}
