import { useMemo } from 'react'
import { RoundedBox } from '@react-three/drei'
import { Vector2, type Material } from 'three'
import { getTier } from '@/lib/quality'
import { backShell, backLining, textileGeometry, seatCord, type Textile } from './detailGeometry'

type Vec=[number,number,number]
type Piece={width:number; depth:number; fabric:Material; frame:Material; linen:Material}
function Pad({position,size,rotation,material,kind='seat',color}:{
  position:Vec;size:Vec;rotation?:Vec;material?:Material;kind?:Textile;color?:string
}){
  const level=getTier()
  const geometry=textileGeometry(kind,level==='ultra'?48:level==='high'?32:12)
  const [w,h,d]=size
  const cord=useMemo(()=>kind==='seat'&&(level==='high'||level==='ultra')?seatCord(w,d,h):null,[kind,level,w,h,d])
  return <group position={position} rotation={rotation}>
    <mesh scale={size} geometry={geometry} material={material} castShadow receiveShadow>
    {!material&&<meshStandardMaterial color={color} roughness={.95}/>}
    </mesh>
    {cord&&<mesh geometry={cord} material={material} receiveShadow/>}
  </group>
}

const sides=[-1,1]
function Feet({width:w,depth:d,material}:{width:number;depth:number;material:Material}){
  return <>{sides.flatMap(x=>sides.map(z=>
    <mesh key={x+':'+z} material={material} castShadow position={[x*w*.415,.06,z*d*.39]}>
      <cylinderGeometry args={[.044,.027,.12,20]}/>
    </mesh>))}</>
}

export function TailoredSofa({width,depth,corner,fabric,frame,linen}:Piece & {corner:boolean}){
  const turned=!corner && depth>width
  const w=turned?depth:width,d=turned?width:depth
  const seat=corner?Math.min(.98,.58*d):d
  const arm=Math.min(.17,w*.11)
  const count=w>2.2?3:w>1.3?2:1
  const span=(w-arm*2)/count
  const back=-d/2
  return <group rotation-y={turned?Math.PI/2:0}>
    <group position-z={back+seat/2}>
      <Feet width={w} depth={seat} material={frame}/>
      <RoundedBox args={[w-.08,.058,seat-.08]} position-y={.127} radius={.018} material={frame} castShadow/>
      <RoundedBox args={[w,.15,seat]} position-y={.213} radius={.045} material={fabric} castShadow receiveShadow/>
      <RoundedBox args={[w,.55,.13]} position={[0,.468,-seat/2+.065]} radius={.055} material={fabric} castShadow/>
    </group>
    {corner&&<group position={[-w/2+arm+span/2,.0,seat/2]}>
      <Feet width={span} depth={d-seat} material={frame}/>
      <RoundedBox args={[span,.18,d-seat]} position-y={.196} radius={.045} material={fabric} castShadow/>
    </group>}
    {sides.map(side=><RoundedBox key={side} position={[side*(w-arm)/2,.393,back+seat*.51]} args={[arm,.424,seat*.97]} radius={arm*.41} smoothness={5} material={fabric} castShadow receiveShadow/>)}
    {Array.from({length:count},(_,i)=>{
      const length=Math.max(.04,(i===0&&corner?d:seat)-.135)
      return <group key={i} position-x={(i-(count-1)/2)*span}>
        <Pad size={[span-.008,.193,length]} position={[0,.371,back+.149+length/2]} material={fabric}/>
        <Pad size={[span+.018,.25,.535]} position={[0,.63,back+.24]} rotation={[1.39,0,0]} material={fabric}/>
      </group>
    })}
    {w>1.3&&sides.map(side=><Pad key={side} size={[.398,.19,.405]} kind="pillow"
      rotation={[1.04,-.24*side,.35*side]} position={[side*(w/2-arm-.165),.62,back+.47]}
      material={side<0?linen:undefined} color="#996346"/>)}
  </group>
}

export function TailoredBed({width:w,depth:d,fabric,frame,linen,bedding}:Piece&{bedding:Material}){
  const count=w<1.32?1:2
  const channels=Math.max(3,Math.round(w/.225))
  return <group>
    <Feet width={w} depth={d} material={frame}/>
    <RoundedBox args={[w,.174,d]} radius={.042} position-y={.183} material={frame} castShadow receiveShadow/>
    <RoundedBox args={[w-.036,.175,Math.max(.05,d-.12)]} position={[0,.329,.055]} radius={.052} material={bedding} castShadow/>
    {Array.from({length:channels},(_,i)=><RoundedBox key={i} args={[w/channels-.002,.853,.123]} radius={.051}
      material={fabric} position={[(i+.5)*w/channels-w/2,.55,-d/2+.037]} castShadow receiveShadow/>)}
    {Array.from({length:count},(_,i)=><group key={i} position-x={((i+.5)/count-.5)*w}>
      <Pad kind="pillow" size={[w/count*.94,.189,.45]} rotation={[.94,.04*i,0]} position={[0,.583,-d/2+.26]} material={bedding}/>
      <Pad kind="pillow" size={[w/count*.84,.168,.409]} rotation={[.38,-.045+i*.1,0]} position={[0,.516,-d/2+.47]} material={linen}/>
    </group>)}
    <Pad kind="duvet" size={[w+.156,.118,d*.72]} position={[0,.456,d*.156]} material={bedding}/>
    <Pad kind="throw" size={[w+.19,.052,d*.25]} position={[0,.548,d*.31]} color="#777868"/>
  </group>
}

const plate=[[0,0],[.072,0],[.077,.003],[.094,.005],[.118,.017],[.127,.023],[.126,.026],[.117,.024],[.085,.01],[0,.008]].map(([x,y])=>new Vector2(x,y))
const cup=[[0,0],[.028,0],[.036,.01],[.044,.074],[.043,.078],[.04,.077],[.034,.02],[.029,.013],[0,.013]].map(([x,y])=>new Vector2(x,y))
export function PlaceSettings({length,depth,china,metal}:{length:number;depth:number;china:Material;metal:Material}){
  const n=Math.min(5,Math.floor(length/.52))
  if(depth<.74)return null
  return <>{sides.map(side=><group key={side} rotation-y={side<0?Math.PI:0}>
    {Array.from({length:n},(_,i)=><group key={i} position={[(i+.5-n/2)*length/n,.759,depth/2-.186]}>
      <mesh material={china} castShadow receiveShadow><latheGeometry args={[plate,48]}/></mesh>
      <mesh material={china} position={[.14,0,-.128]} castShadow><latheGeometry args={[cup,40]}/></mesh>
      {sides.map(x=><group key={x} position={[x*.159,.006,.02]}>
        <RoundedBox args={[.013,.008,.102]} radius={.003} material={metal} position-z={.037} smoothness={1}/>
        <mesh material={metal} scale={[.018,.006,.034]} position-z={-.04}><sphereGeometry args={[1,16,10]}/></mesh>
      </group>)}
    </group>)}
  </group>)}</>
}

export function DiningChair({width:w,depth:d,fabric,frame,brass}:{width:number;depth:number;fabric:Material;frame:Material;brass:Material}){
  return <group>
    <group position={[0,.757,-d*.418]}>
      <mesh geometry={backShell} scale={[w,.245,d]} material={frame} castShadow receiveShadow/>
      <mesh geometry={backLining} scale={[w*.893,.202,d*.89]} position-z={d*.065} material={fabric} castShadow receiveShadow/>
    </group>
    <RoundedBox args={[w*.947,.043,d*.78]} radius={.018} smoothness={3} position-y={.414} material={frame} castShadow/>
    <Pad size={[w*.98,.077,d*.825]} position={[0,.463,d*.012]} material={fabric}/>
    {sides.map(x=><group key={x}>
      <mesh position={[x*w*.347,.558,-d*.322]} rotation-x={-.27} material={frame} castShadow>
        <cylinderGeometry args={[.016,.025,.365,24]}/>
      </mesh>
      <mesh position={[x*w*.35,.373,0]} rotation-x={Math.PI/2} material={frame} castShadow>
        <cylinderGeometry args={[.019,.019,d*.682,20]}/>
      </mesh>
      {sides.map(z=><group key={z} position={[x*w*.389,.204,z*d*.371]} rotation={[-z*d*.26,0,x*w*.216]}>
        <mesh material={frame} castShadow><cylinderGeometry args={[.023,.012,.417,24]}/></mesh>
        <mesh position-y={-.186} material={brass}><cylinderGeometry args={[.0138,.0128,.032,24]}/></mesh>
      </group>)}
    </group>)}
  </group>
}

export function TrestleTable({length:l,depth:d,wood,joint,trim}:{
  length:number;depth:number;wood:Material;joint:Material;trim:Material
}){
  const inset=l*.322
  return <group>
    <RoundedBox args={[l,.042,d]} radius={.019} smoothness={5} position-y={.737} material={wood} castShadow receiveShadow/>
    <RoundedBox args={[l*.964,.018,d*.936]} radius={.008} position-y={.708} material={wood} castShadow/>
    <RoundedBox args={[l*.698,.082,.048]} radius={.008} position-y={.288} material={wood} castShadow/>
    {sides.map(side=><group key={side} position-x={side*inset}>
      <RoundedBox args={[.069,.058,d*.764]} radius={.009} position-y={.675} material={joint} castShadow/>
      <RoundedBox args={[.06,.107,d*.6]} radius={.009} position-y={.288} material={wood} castShadow/>
      {sides.map(z=><group key={z}>
        <group rotation-x={-z*Math.atan(d*.32)} position={[0,.34,z*d*.282]}>
          <RoundedBox args={[.076,.69*Math.hypot(1,d*.32),d*.106]} radius={.014} smoothness={3} material={wood} castShadow/>
        </group>
        <mesh position={[side*.04,.29,z*d*.29]} rotation-z={Math.PI/2} material={trim}>
          <cylinderGeometry args={[.013,.013,.006,24]}/>
        </mesh>
      </group>)}
    </group>)}
  </group>
}
