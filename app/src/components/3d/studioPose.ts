import { Vector3 } from 'three'

/** Project every corner onto the camera axes. The closest corner has less
 * space than the centre, so a simple extent multiplier won't fit a tall screen. */
export function studioPose(cx:number,cz:number,width:number,depth:number,aspect:number,
  fill=.78,top=false,room=false,height=2.74) {
  const yaw=top?0:room?-.34:.49
  const pitch=top?Math.PI/2-.002:room?1.06:.83
  const eye=new Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
  const right=new Vector3(Math.cos(yaw),0,-Math.sin(yaw))
  const up=new Vector3().crossVectors(eye,right)
  const target=new Vector3(cx,height*.42,cz)
  const tangent=Math.tan(19*Math.PI/180)
  let distance=2
  for(const x of [-1,1]) for(const z of [-1,1]) for(const y of [-.42,height]){
    const corner=new Vector3(x*(width/2+.16),y-target.y,z*(depth/2+.16))
    const dx=Math.abs(right.dot(corner))/(.9*Math.max(.1,aspect))
    const dy=Math.abs(up.dot(corner))/fill
    distance=Math.max(distance,eye.dot(corner)+Math.max(dx,dy)/tangent)
  }
  return {target,pos:eye.multiplyScalar(distance).add(target)}
}

export function studioFill(height:number,width:number) {
  const inset=width<621?196:width<1024?148:97
  return Math.min(.83,Math.max(.38,1-2*inset/Math.max(1,height)))
}
