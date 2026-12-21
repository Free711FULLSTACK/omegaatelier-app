import { useMemo } from 'react'
import { Vector2 } from 'three'
import { RoundedBox } from '@react-three/drei'

/** The surroundings of the model are lit like a tabletop. A signed distance
 * to the plinth provides a continuous contact shadow even without GPU shadows. */
const vertexShader = `
varying vec2 world;
void main(){
  world=position.xy;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const fragmentShader = `
uniform vec2 extent;
uniform float span;
varying vec2 world;
void main(){
  vec2 p=world/ span;
  vec2 q=abs(world+vec2(.02,.025)*span)-extent;
  float d=max(0.,length(max(q,0.))+min(max(q.x,q.y),0.));
  float falloff=exp(-dot(p-vec2(-.34,.4),p-vec2(-.34,.4))*1.36);
  vec3 colour=mix(vec3(.049,.046,.045),vec3(.28,.26,.23),falloff);
  vec2 lines=abs(fract(world+.5)-.5)/max(fwidth(world),vec2(.0001));
  float grid=1.-min(min(lines.x,lines.y),1.);
  float marks=1.-min(max(lines.x,lines.y)*.45,1.);
  colour+=(grid*.007+marks*.078)*exp(-dot(p,p)*.8);
  // Fine, stationary grain in the surface of the model table.
  float grain=fract(52.982*fract(dot(floor(world*350.),vec2(.06711,.00583))));
  colour+=(grain-.5)*.009;
  colour*=1.-.72*exp(-d*19./span)-.19*exp(-d*5./span);
  gl_FragColor=vec4(colour,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`
export function StudioBase({width:w,depth:d}:{width:number;depth:number}){
  const uniforms=useMemo(()=>({extent:{value:new Vector2(w/2+.13,d/2+.13)},span:{value:Math.max(w,d)}}),[w,d])
  return <group position={[w/2,0,d/2]}>
    <mesh position-y={-.41} rotation-x={-Math.PI/2}>
      <planeGeometry args={[1800,1800]}/>
      <shaderMaterial vertexShader={vertexShader} fragmentShader={fragmentShader} uniforms={uniforms}/>
    </mesh>
    <RoundedBox position-y={-.227} args={[w+.224,.195,d+.224]} radius={.046} smoothness={3} receiveShadow>
      <meshStandardMaterial color="#302a26" roughness={.43} metalness={.34}/>
    </RoundedBox>
    <RoundedBox position-y={-.15} args={[w+.24,.036,d+.24]} radius={.016} smoothness={2}>
      <meshStandardMaterial color="#ddb591" roughness={.27} metalness={.64}/>
    </RoundedBox>
    <RoundedBox position-y={-.364} args={[w-.025,.09,d-.025]} radius={.033} smoothness={2}>
      <meshStandardMaterial color="#101719" roughness={.54}/>
    </RoundedBox>
  </group>
}
