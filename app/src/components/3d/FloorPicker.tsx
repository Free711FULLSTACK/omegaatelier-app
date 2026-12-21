import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { Point } from '@/types'

/** In placement mode, a tap always targets the horizontal floor. Orbit and
 * pinch stay available even when the pointer starts over a piece of furniture. */
export function FloorPicker({onPoint}:{onPoint:(p:Point)=>void}){
  const {gl,camera,get,setEvents}=useThree()
  useEffect(()=>{
    const canvas=gl.domElement
    const enabled=get().events.enabled
    const cursor=canvas.style.cursor
    setEvents({enabled:false})
    canvas.style.cursor='crosshair'
    const ground=new Plane(new Vector3(0,1,0),0)
    const ray=new Raycaster()
    const hit=new Vector3()
    let down:PointerEvent|undefined
    const start=(e:PointerEvent)=>{down=e.isPrimary && e.button===0 ? e : undefined}
    const clear=()=>{down=undefined}
    const move=(e:PointerEvent)=>{
      if(down && Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>6)clear()
    }
    const finish=(e:PointerEvent)=>{
      move(e)
      if(!down || e.pointerId!==down.pointerId)return
      clear()
      const rect=canvas.getBoundingClientRect()
      const x=(e.clientX-rect.left)/rect.width
      const y=(e.clientY-rect.top)/rect.height
      ray.setFromCamera(new Vector2(x*2-1,1-y*2),camera)
      if(ray.ray.intersectPlane(ground,hit))onPoint({x:hit.x*100,y:hit.z*100})
    }
    canvas.addEventListener('pointerdown',start,true)
    canvas.addEventListener('pointermove',move,true)
    canvas.addEventListener('pointercancel',clear,true)
    canvas.addEventListener('pointerup',finish,true)
    return ()=>{
      setEvents({enabled})
      canvas.style.cursor=cursor
      canvas.removeEventListener('pointerdown',start,true)
      canvas.removeEventListener('pointermove',move,true)
      canvas.removeEventListener('pointercancel',clear,true)
      canvas.removeEventListener('pointerup',finish,true)
    }
  },[gl,camera,get,setEvents,onPoint])
  return null
}
