import { useEffect, useState } from 'react'
import * as THREE from 'three'

/** Standalone geometry keeps the tank visible from above and from the side. */
export function Aquarium({ width, depth }: { width: number; depth: number }) {
  const scale = Math.min(width / .53, depth / .35, 1)
  const [photo, setPhoto] = useState<THREE.Texture | null>(null)
  useEffect(() => {
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) return
    let disposed = false
    const texture = new THREE.TextureLoader().load('/__local/aquarium.jpg', loaded => {
      if (!disposed) { loaded.colorSpace = THREE.SRGBColorSpace; setPhoto(loaded) }
    }, undefined, () => {})
    return () => { disposed = true; texture.dispose() }
  }, [])
  return <group scale={scale} name="Aquarium auf dem Kühlschrank">
    <mesh position-y={.014}><boxGeometry args={[.53,.028,.35]} /><meshStandardMaterial color="#1c2524" /></mesh>
    <mesh position-y={.06}><boxGeometry args={[.505,.065,.325]} /><meshStandardMaterial color="#383128" roughness={.95}/></mesh>
    {photo && <mesh position={[0,.217,-.141]}><planeGeometry args={[.503,.298]}/><meshBasicMaterial map={photo}/></mesh>}
    {[0,1,2,3,4,5,6].map(i => <group key={i} position={[.155*Math.cos(i*2.7),.09,.085*Math.sin(i*2.1)]}>
      {[0,1,2].map(j=><mesh key={j} position={[.021*Math.sin(j*2.1),.061,0]} rotation-z={(j-1)*.49} scale={[.016,.085+.014*Math.sin(i),.01]}>
        <sphereGeometry args={[1,8,7]}/><meshStandardMaterial color={j===1?'#8fbd51':'#4c843e'}/></mesh>)}
    </group>)}
    {[-1,1].map(s=><group key={s} position={[s*.068,.106,.1]} rotation-y={s*.42}>
      <mesh scale={[.024,.008,.009]}><sphereGeometry args={[1,12,8]}/><meshStandardMaterial color="#16539a"/></mesh>
      <mesh position-x={-.018} rotation-z={-.75}><coneGeometry args={[.009,.022,6]}/><meshStandardMaterial color="#256bb8"/></mesh>
    </group>)}
    <mesh position-y={.207}><boxGeometry args={[.52,.36,.34]}/><meshStandardMaterial color="#9bdacb" transparent opacity={.21} roughness={.12} depthWrite={false}/></mesh>
    <mesh position-y={.4}><boxGeometry args={[.53,.035,.35]}/><meshStandardMaterial color="#202723" roughness={.32}/></mesh>
    <mesh position={[0,.383,.166]}><boxGeometry args={[.48,.006,.003]}/><meshBasicMaterial color="#d5efdc"/></mesh>
  </group>
}
