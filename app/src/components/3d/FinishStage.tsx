import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { ContactShadows, OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { MathUtils, type Group } from 'three'
import { prefersReducedMotion } from '@/lib/quality'

/** Reuse the editor's renderer. A turn here never changes the plan angle. */
export function FinishStage({width,depth,turn,children}:{width:number;depth:number;turn:number;children:ReactNode}){
  const {camera,size,invalidate}=useThree()
  const spin=useRef<Group>(null)
  const reduced=useMemo(prefersReducedMotion,[])
  const span=Math.max(1.56,Math.hypot(width,depth))
  const distance=Math.max(span*1.52,span*1.68*size.height/size.width)
  const target=useMemo<[number,number,number]>(()=>[0,.45,0],[])
  useLayoutEffect(()=>{
    camera.position.set(distance*.41,.45+distance*.38,distance*.829)
    camera.lookAt(...target)
    invalidate()
  },[distance,camera,invalidate,target])
  const goal=turn*Math.PI/4
  useLayoutEffect(()=>{
    if(reduced&&spin.current)spin.current.rotation.y=goal
    invalidate()
  },[goal,reduced,invalidate])
  useFrame((_,dt)=>{
    const g=spin.current
    if(!g||g.rotation.y===goal)return
    g.rotation.y=MathUtils.damp(g.rotation.y,goal,9,Math.min(dt,.05))
    if(Math.abs(g.rotation.y-goal)<.001)g.rotation.y=goal
    invalidate()
  })
  return <>
    <color attach="background" args={['#dadad1']}/>
    <hemisphereLight args={['#fff8ed','#abada7',1.45]}/>
    <directionalLight position={[4,6,3]} intensity={2.25} color="#fff4e1"/>
    <directionalLight position={[-4,3,-4]} intensity={1.7} color="#dceeff"/>
    <group ref={spin}>
      {children}
      <ContactShadows scale={span*1.6} far={1.5} blur={2.7} resolution={512} opacity={.72} frames={1} color="#3c3028" position-y={-.005}/>
    </group>
    <OrbitControls makeDefault enableDamping enablePan={false} minDistance={.6} maxDistance={distance*1.5}
      maxPolarAngle={Math.PI/2-.025} target={target}/>
  </>
}
