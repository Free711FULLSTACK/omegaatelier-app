import { BoxGeometry, Vector3, TubeGeometry, CatmullRomCurve3 } from 'three'

export type Textile = 'seat' | 'pillow' | 'duvet' | 'throw'
const bell = (x:number) => Math.exp(-x*x)

/** Shape a closed mesh in local fabric coordinates. The UV islands stay
 * separate, but the normal is shared at each coincident edge vertex. */
export function sculptTextile(kind:Textile, resolution:number) {
  const draped = kind==='duvet' || kind==='throw'
  const n=resolution*(draped?2:1)
  const geometry=new BoxGeometry(2,2,2,n,draped?6:resolution/2,kind==='throw'?resolution:n)
  const p=geometry.getAttribute('position')
  const seams=new Map<string,number[]>()
  const exponent=kind==='pillow'?3.45:draped?11:7
  for(let i=0;i<p.count;i++){
    const a=p.getX(i), b=p.getY(i), c=p.getZ(i)
    if(+(Math.abs(a)===1) + +(Math.abs(b)===1) + +(Math.abs(c)===1)>1){
      const key=[a,b,c].join('/')
      const edge=seams.get(key)??[]
      edge.push(i)
      seams.set(key,edge)
    }
    const r=(Math.abs(a)**exponent+Math.abs(b)**exponent+Math.abs(c)**exponent)**(-1/exponent)
    let x=a*r, y=b*r, z=c*r
    if(draped){
      // Low-frequency sag at the mattress edges, finer gathers at the hem.
      const ridge=bell((z+.76)*14)
      const ripples=Math.sin(x*16+z*2)+.45*Math.sin(29*x-3*z)+.27*Math.cos(8*z+39*x)
      const fold=bell(13*(z+.49-.16*x*x))*.17
      const drop= Math.pow(x,12)*1.85+1.15*Math.pow(Math.max(0,z),10)
      if(kind==='duvet') y+=.14*ripples+ridge*.63-fold-drop
      else y+=.52*ripples+.18*Math.cos(28*z+2*x)-drop*4.4
      z+=.013*Math.sin(4*x+z*2)
    }else{
      const pillow=kind==='pillow'
      const edge=(x**6+z**6)
      const pucker= Math.sin(24*x+4*z)*z**8 + Math.cos(28*z+5*x)*x**8
      const tension=bell(y*10)
      const welting=bell((Math.abs(y)-.27)*14)
      const pinch=1-(pillow?.074:.019)*tension+.008*welting
      y*=1+.04*pucker-.05*edge
      if(!pillow && y>0) y*=1-.09*bell(x*2)*bell(z*2.7)-.12*bell((Math.abs(x)-.46)*11)*bell(z*9)
      if(pillow) y*=1-.17*bell((x+.08*z)*5)*bell((z+.8)*4)
      x*=pinch
      z*=pinch
    }
    p.setXYZ(i,x*.5,y*.5,z*.5)
  }
  geometry.computeVertexNormals()
  const normal=geometry.getAttribute('normal')
  const sum=new Vector3(), v=new Vector3()
  for(const seam of seams.values()){
    sum.set(0,0,0)
    for(const i of seam)sum.add(v.fromBufferAttribute(normal,i))
    sum.normalize()
    for(const i of seam)normal.setXYZ(i,sum.x,sum.y,sum.z)
  }
  return geometry
}

// At most four textiles per quality tier. The geometry is immutable after
// construction. Instances and the static batcher both read the same source.
const collection=new Map<string,BoxGeometry>()
export function textileGeometry(kind:Textile, level:12|32|48){
  const key=kind+level
  let geometry=collection.get(key)
  if(!geometry){
    geometry=sculptTextile(kind,level)
    collection.set(key,geometry)
  }
  return geometry
}

/** Raised cord stitched into the seat gusset, on the same superellipse as the pad. */
export function seatCord(width:number,depth:number,thickness:number){
  const path:Vector3[]=[]
  for(let i=0;i<80;i++){
    const a=2*Math.PI*i/80
    const x=Math.cos(a),z=Math.sin(a)
    const r=(Math.abs(x)**7+Math.abs(z)**7)**(-1/7)
    path.push(new Vector3(x*r*width*.504,thickness*.132,z*r*depth*.504))
  }
  return new TubeGeometry(new CatmullRomCurve3(path,true),144,.0037,7,true)
}

// A continuous bent-ply shell. Keep UVs on the undeformed blank so the
// grain follows the bend. All widths share one immutable pair of meshes.
function bendBack(inlay:boolean) {
  const panel=new BoxGeometry(2,2,2,56,14,4)
  const p=panel.attributes.position
  for(let i=0;i<p.count;i++){
    const a=p.getX(i), b=p.getY(i), c=p.getZ(i)
    const r=(a**8+b**8+c**8)**(-1/8)
    const angle=a*r*1.12
    const radius=1+(inlay?.085:.047)*c*r
    p.setXYZ(i,Math.sin(angle)*radius*.53,b*r*.5-.19*(1-Math.cos(angle)),
      (1-radius*Math.cos(angle))*.52-.065*b*r)
  }
  panel.computeVertexNormals()
  return panel
}
export const backShell=bendBack(false)
export const backLining=bendBack(true)
