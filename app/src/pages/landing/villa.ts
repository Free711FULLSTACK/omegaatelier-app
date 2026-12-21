import * as T from 'three'
import { isHQ } from '@/lib/quality'

export type VillaSettings = { hour:number; finish:number; open:boolean; inside:boolean; replay:number }
export const finishes = ['#b77846','#ece3d1','#434643']

/** A small, independent scene. Storeys can be assembled without changing any
 * plan data. All repeated parts of a storey share one draw per finish. */
export function mountVilla(canvas:HTMLCanvasElement, settings:VillaSettings) {
  const renderer = new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.15
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-10,10,8,-8,.1,95)
  const base=new T.Group(), ground=new T.Group(), upper=new T.Group(), cap=new T.Group()
  scene.add(base,ground,upper,cap)
  const sky=new T.HemisphereLight('#fff8eb','#d7b99b',1.25)
  const sun=new T.DirectionalLight('#ffddaf',3)
  sun.castShadow=true
  sun.shadow.mapSize.setScalar(isHQ()&&canvas.clientWidth>=560?1536:1024)
  // Camera movement alone does not invalidate the directional shadow.
  renderer.shadowMap.autoUpdate=false
  let shadowState=''
  Object.assign(sun.shadow.camera,{left:-12,right:12,top:12,bottom:-12,near:1,far:65})
  sun.shadow.normalBias=.018
  sun.shadow.bias=-.0002
  const rim=new T.DirectionalLight('#c3e1ff',1.6)
  rim.position.set(2,7,-10)
  scene.add(sky,sun,rim)
  const material=(color:string,roughness=.76)=>new T.MeshStandardMaterial({color,roughness})
  const stone=material('#e3daca'), dark=material('#2c2d2c'), frame=material('#181b1a')
  const board=material('#946544'), concrete=material('#a89c87'), trim=material('#685340')
  const skin=material(finishes[settings.finish]), bedding=material('#fff3dc'), sand=material('#dcc6a6')
  const glass=material('#86a2a3',.1)
  Object.assign(glass,{transparent:true,opacity:.22,depthWrite:false,side:T.DoubleSide})
  const strip=material('#ffdfaa')
  strip.emissive.set('#ffb25e')
  const water=material('#44857d',.15)
  const cube=new T.BoxGeometry()
  const batches=new Map<T.Group, Map<T.Material,T.Matrix4[]>>()
  const temp=new T.Object3D()
  function box(layer:T.Group,mat:T.Material,x:number,y:number,z:number,w:number,h:number,d:number,angle=0) {
    if(!batches.has(layer)) batches.set(layer,new Map())
    const batch=batches.get(layer)!
    if(!batch.has(mat)) batch.set(mat,[])
    temp.position.set(x,y,z);temp.scale.set(w,h,d);temp.rotation.set(0,angle,0)
    temp.updateMatrix()
    batch.get(mat)!.push(temp.matrix.clone())
  }
  // Travertine plinth, top joints, terrace and reflection pool.
  box(base,dark,0,-.43,0,14.4,.48,10.6)
  box(base,concrete,0,-.14,0,14.5,.24,10.7)
  for(let i=0;i<16;i++)for(let j=0;j<12;j++)
    box(base,stone,(i-7.5)*.906,0,(j-5.5)*.89,.896,.065,.88)
  box(base,frame,-2.16,.058,3.8,8.52,.083,2.1)
  box(base,water,-2.16,.114,3.8,8.34,.04,1.95)
  let seed=720
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const ripple=material('#79a99d')
  for(let i=0;i<150;i++)box(base,ripple,random()*7.65-6,.136,2.9+random()*1.8,.05+random()*.46,.003,.008+random()*.015,random()*.14)
  for(let i=0;i<3;i++)box(base,stone,3.65,.08+i*.1,4.14-i*.45,2.75,.10+i*.18,.55)
  box(base,trim,0,.24,-.56,11.86,.42,6.65)
  for(let i=0;i<65;i++)box(base,board,(i-32)*.18,.475,-.56,.171,.09,6.65)
  box(base,strip,0,.39,2.77,11.8,.025,.02)
  const lamps:T.PointLight[]=[]
  function lamp(group:T.Group,x:number,z:number) {
    const light=new T.PointLight('#ffb665',8,6,1.75)
    light.position.set(x,2.1,z);group.add(light);lamps.push(light)
    box(group,strip,x,2.83,z,1.62,.035,.075)
  }
  function windowWall(group:T.Group,x:number,z:number,w:number,count:number,side=false){
    box(group,glass,x,1.38,z,side?.026:w,2.73,side?w:.026)
    for(let i=0;i<=count;i++) {
      const dx=w*(i/count-.5)
      box(group,frame,x+(side?0:dx),1.4,z+(side?dx:0),.059,2.8,.059)
    }
    for(const y of [.056,2.73])box(group,frame,x,y,z,side?.065:w,.1,side?w:.065)
  }
  function screen(group:T.Group,x:number,z:number,w:number,side=false) {
    const n=Math.ceil(w/.137)
    box(group,trim,x,1.4,z,side?.14:w,2.8,side?w:.14)
    for(let i=0;i<n;i++){
      const d=(i+.5)*w/n-w/2
      box(group,skin,x+(side?.095:d),1.4,z+(side?d:.095),side?.15:.092,2.8,side?.092:.15)
    }
  }
  // The main volume is open to the pool. Recessed glazing sits behind the louvers.
  box(ground,stone,0,1.4,-3.42,10.8,2.8,.21)
  box(ground,stone,-5.3,1.4,-.79,.2,2.8,5.25)
  box(ground,stone,.82,1.4,-1.23,.15,2.8,4.31)
  box(ground,stone,3.33,1.4,-.85,.16,2.8,5.15)
  windowWall(ground,-1.21,1.68,7.99,6)
  windowWall(ground,5.3,-.88,5.08,4,true)
  screen(ground,4.07,1.77,2.54)
  screen(ground,-4.72,1.82,1.25)
  box(ground,dark,2.93,1.4,1.2,.75,2.8,.12)
  box(ground,strip,2.72,1.39,1.28,.018,1.3,.04)
  box(ground,concrete,-2,.026,-.4,4.35,.052,3.12)
  box(ground,sand,-2,.37,-1.55,3.82,.74,.92)
  for(let i=0;i<3;i++){
    box(ground,bedding,-3.2+i*1.2,.54,-1.36,1.15,.22,.93)
    box(ground,bedding,-3.2+i*1.2,.83,-1.82,1.15,.55,.24)
  }
  box(ground,trim,-2,.24,-.05,1.87,.39,.86)
  box(ground,stone,-2,.47,-.05,2,.08,.92)
  for(let i=0;i<14;i++)box(ground,board,1.12+i*.26,.10+i*.209,-2.47,.28,.14,1.03)
  // The cutaway reveals the kitchen, oak fins, dining nook and pool deck.
  const enamel=material('#455b51',.44), brass=material('#c89f63',.31)
  brass.metalness=.6
  box(ground,enamel,4.24,1.31,-2.84,1.48,2.62,.75)
  for(let i=0;i<5;i++)box(ground,skin,3.68+.283*i,1.29,-2.45,.269,2.56,.04)
  box(ground,trim,4.27,.48,-.77,1.1,.94,2.31)
  box(ground,stone,4.27,.98,-.77,1.23,.078,2.42)
  box(ground,dark,4.32,1.025,-1.34,.68,.019,.75)
  box(ground,brass,4.56,1.19,-.25,.04,.32,.04)
  box(ground,brass,4.46,1.34,-.25,.22,.038,.04)
  for(let i=0;i<10;i++)box(ground,board,.66,1.4,-3.04+i*.154,.11,2.8,.069)
  box(ground,board,2.17,.77,-.34,1.03,.095,2.14)
  for(const z of [-1.12,-.34,.44])for(const side of [-1,1]){
    box(ground,enamel,2.17+side*.68,.455,z,.47,.12,.48)
    box(ground,trim,2.17+side*.91,.72,z,.05,.57,.49)
    for(const t of [-1,1])box(ground,frame,2.17+side*.68,.20,z+t*.18,.35,.40,.038)
    box(ground,bedding,2.17+side*.28,.832,z,.31,.025,.32)
  }
  for(const z of [-1.02,.37]){
    box(ground,frame,2.17,.356,z,.8,.71,.056)
    box(ground,frame,2.17,2.35,z,.018,.95,.018)
    box(ground,brass,2.17,1.86,z,.55,.13,.55)
    box(ground,strip,2.17,1.78,z,.47,.034,.47)
  }
  for(const z of [1.32,-.37]){
    box(upper,board,4.53,.52,z,1.81,.16,.79)
    box(upper,sand,4.53,.68,z,1.78,.16,.76)
    box(upper,bedding,3.90,.84,z,.48,.16,.72)
    for(const x of [3.86,5.2])box(upper,dark,x,.38,z,.046,.16,.65)
  }
  for(let i=0;i<13;i++)box(base,strip,-6+i*.64,.128,4.78,.19,.018,.02)
  lamp(ground,-3,.41);lamp(ground,.07,-.24);lamp(ground,4.45,-1.15)
  box(upper,stone,0,.095,-.63,12.12,.33,6.8)
  box(upper,dark,0,.293,-.63,12,.065,6.68)
  box(upper,stone,-1.33,1.69,-3.57,8.87,2.77,.25)
  box(upper,stone,-5.66,1.69,-.88,.21,2.77,5.6)
  box(upper,stone,-1.72,1.69,-1.2,.19,2.77,4.84)
  windowWall(upper,-1.3,1.93,8.48,6)
  windowWall(upper,2.95,-.84,5.5,4,true)
  screen(upper,-4.51,2.06,2.42)
  screen(upper,1.72,2.06,2.52)
  screen(upper,3.11,-2.4,2.6,true)
  box(upper,board,.06,.6,-1.6,2.55,.55,2.8)
  box(upper,bedding,.93,-.9+1.85,-1.35,.54,.22,2.12)
  box(upper,bedding,-.33,.98,-1.42,1.98,.25,2.14)
  for(const z of [-3.4,2.4])box(upper,glass,4.56,.88,z,2.72,1,.04)
  box(upper,glass,5.91,.88,-.5,.04,1,5.83)
  box(upper,frame,5.91,1.39,-.5,.04,.05,5.83)
  lamp(upper,-2.45,.25);lamp(upper,1.22,.55)
  box(cap,stone,-1.31,0,-.7,9.44,.34,6.19)
  box(cap,dark,-1.31,.21,-.7,9.38,.08,6.12)
  box(cap,concrete,-1.31,.26,-.7,9.07,.04,5.81)
  for(let i=0;i<6;i++)box(cap,trim,-1.31,.284,-3.1+i*.96,9,.008,.018)
  box(cap,strip,-1.27,-.17,2.25,8.7,.04,.06)
  // Jointed parapet with a recessed roof terrace, rather than a solid slab.
  for(const z of [-3.69,2.29])box(cap,stone,-1.31,.353,z,9.37,.19,.11)
  for(const x of [-5.945,3.325])box(cap,stone,x,.353,-.7,.11,.19,5.91)
  for(let i=0;i<10;i++)box(cap,trim,-5.36+i*.9,.284,-.7,.012,.008,5.76)
  for(let i=0;i<3;i++){
    box(cap,frame,-3.53+i*1.25,.344,-1.59,1.19,.13,2.29)
    box(cap,glass,-3.53+i*1.25,.422,-1.59,1.12,.03,2.2)
    for(let n=0;n<5;n++)box(cap,concrete,-3.53+i*1.25,.44,-2.4+n*.4,1.11,.01,.012)
  }
  // Seeded branching and instanced leaf clusters, with a different silhouette per tree.
  const leaves:T.Matrix4[]=[], tones:T.Color[]=[]
  const bark=material('#595342')
  function tree(x:number,z:number,h:number) {
    box(base,concrete,x,.32,z,1.08,.56,1.08)
    box(base,trim,x,.61,z,1,.02,1)
    box(base,bark,x,h*.34,z,.092,h*.68,.105)
    for(let k=0;k<23;k++){
      const a=k*2.39, r=(.07+random()*.24)*h
      const end=new T.Vector3(x+Math.cos(a)*r,h*(.65+.36*random())-.24*r,z+Math.sin(a)*r)
      const start=new T.Vector3(x,h*(.32+.25*random()),z)
      const length=start.distanceTo(end)
      temp.position.copy(end).lerp(start,.5);temp.scale.set(.047,length,.042)
      temp.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),start.subVectors(end,start).normalize())
      temp.updateMatrix();batches.get(base)!.get(bark)!.push(temp.matrix.clone())
      for(let j=0;j<(isHQ()?92:37);j++){
        const s=(.012+random()*.019)*h
        temp.position.set(random()-.5,random()-.5,random()-.5).multiplyScalar(h*.22).add(end)
        temp.rotation.set(random()*3,random()*6,random()*6)
        temp.scale.set(s,s*.28,s*.63);temp.updateMatrix()
        leaves.push(temp.matrix.clone())
        tones.push(new T.Color().setHSL(.19+.067*random(),.27,.065+random()*.18))
      }
    }
  }
  tree(-6.34,-2.43,5.52);tree(6.31,1.92,4.15);tree(6.49,-3.94,3.32)
  const crown=new T.InstancedMesh(new T.IcosahedronGeometry(1),material('#ffffff'),leaves.length)
  leaves.forEach((m,i)=>{crown.setMatrixAt(i,m);crown.setColorAt(i,tones[i])})
  crown.castShadow=crown.receiveShadow=true;base.add(crown)
  for(const [layer,parts] of batches) for(const [mat,matrices] of parts){
    const mesh=new T.InstancedMesh(cube,mat,matrices.length)
    matrices.forEach((m,i)=>mesh.setMatrixAt(i,m))
    mesh.castShadow=!mat.transparent && mat!==strip
    mesh.receiveShadow=true
    layer.add(mesh)
  }

  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const target=new T.Color(),warm=new T.Color('#ffb166'),day=new T.Color('#fff6de')
  const damp=T.MathUtils.damp, clamp=T.MathUtils.clamp
  let yaw=.56,goal=yaw,angle=.41,desired=angle,hour=settings.hour,lift=0,cut=0
  let intro=reduced.matches?1:0,rafId=0,last=0,visible=false,removed=false
  const ease=(v:number)=>1-Math.pow(1-clamp(v,0,1),4)
  function request(){
    if(!rafId && visible && !document.hidden && !removed)rafId=requestAnimationFrame(draw)
  }
  function draw(now:number){
    rafId=0
    if(!visible || document.hidden || removed)return
    const dt=Math.min(.05,(now-last)/1000);last=now
    const still=reduced.matches
    const follow=(a:number,b:number,k=9)=>still||Math.abs(a-b)<.0008?b:damp(a,b,k,dt)
    yaw=follow(yaw,goal);angle=follow(angle,desired)
    hour=follow(hour,settings.hour,7)
    lift=follow(lift,settings.open?1:0,6)
    cut=follow(cut,settings.inside?1:0,6.5)
    intro=still?1:Math.min(1,intro+dt/2.5)
    const assembly=ease(intro*1.35), fly=ease(intro)
    base.position.y=-1.9*(1-assembly)
    ground.position.y=.52
    ground.scale.y=Math.max(.001,ease((intro-.04)*1.95))
    upper.position.y=3.33+lift*1.95+cut**2*16
    upper.visible=cut<.95
    upper.scale.y=Math.max(.001,ease((intro-.2)*1.8))
    cap.position.y=upper.position.y+3.19+lift*1.65+(1-ease((intro-.44)*1.85))*3
    cap.scale.x=cap.scale.z=Math.max(.001,ease((intro-.44)*2.1))
    cap.visible=intro>.44&&cut<.92
    const az=yaw+(1-fly)*.98, el=angle+.41*(1-fly)+lift*.11
    const focus=2.57+lift*1.72-cut*1.6
    camera.position.set(28*Math.sin(az)*Math.cos(el),focus+28*Math.sin(el),28*Math.cos(az)*Math.cos(el))
    camera.lookAt(0,focus,0)
    const aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight)
    const radius=Math.max(9.75,(7+lift*1.4+cut*1.2)*aspect)+1.55*(1-fly)
    camera.left=-radius;camera.right=radius;camera.top=radius/aspect;camera.bottom=-camera.top
    camera.updateProjectionMatrix()
    const phase=clamp((hour-6)/14,0,1)*Math.PI
    const light=Math.max(0,Math.sin(phase)), night=1-clamp((20.5-hour)/3,0,1)
    sun.position.set(Math.cos(phase)*17,3+light*17,10)
    sun.intensity= .12+Math.min(1,light*2.2)*3.25
    sun.color.copy(warm).lerp(day,light)
    sky.color.set('#fff7e6').lerp(new T.Color('#869fc4'),night)
    sky.intensity=1.42-night*.98;rim.intensity=1.6-night*.91
    strip.emissiveIntensity=.3+night*2.3
    lamps.forEach(item=>{item.intensity=1.5+night*17})
    water.emissive.set('#4dafa1').multiplyScalar(.22*night)
    target.set(finishes[settings.finish])
    skin.color.lerp(target,still?1:1-Math.exp(-dt*8))
    const shadowKey=[hour,intro,lift,cut].join('/')
    if(shadowState!==shadowKey){
      renderer.shadowMap.needsUpdate=true
      shadowState=shadowKey
    }
    renderer.render(scene,camera)
    canvas.dataset.ready='true'
    if(intro<1 || cut!==Number(settings.inside) || yaw!==goal || angle!==desired || lift!==Number(settings.open) || hour!==settings.hour ||
      Math.abs(skin.color.r-target.r)+Math.abs(skin.color.g-target.g)+Math.abs(skin.color.b-target.b)>.002) request()
  }
  const resize=new ResizeObserver(()=>{
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,isHQ()?2:1.45))
    renderer.setSize(Math.max(1,canvas.clientWidth),Math.max(1,canvas.clientHeight),false)
    request()
  })
  resize.observe(canvas)
  const bounds=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;request()})
  bounds.observe(canvas)
  document.addEventListener('visibilitychange',request)
  reduced.addEventListener('change',request)
  return {
    move(dx:number,dy:number){
      goal+=dx
      desired=clamp(desired+dy,.11,1.23)
      request()
    },
    update(next:VillaSettings){
      if(next.inside!==settings.inside){
        goal+=Math.atan2(Math.sin((next.inside?.12:.56)-goal),Math.cos((next.inside?.12:.56)-goal))
        desired=next.inside?1.13:.41
      }
      if(next.replay!==settings.replay){goal=.56;desired=.41;intro=reduced.matches?1:0}
      settings=next;request()
    },
    dispose(){
      removed=true;cancelAnimationFrame(rafId);bounds.disconnect();resize.disconnect()
      document.removeEventListener('visibilitychange',request)
      reduced.removeEventListener('change',request)
      const clean=new Set<T.BufferGeometry|T.Material>()
      scene.traverse(n=>{if(n instanceof T.InstancedMesh){n.dispose();clean.add(n.geometry);clean.add(n.material)}})
      clean.forEach(r=>r.dispose());sun.shadow.dispose();renderer.dispose()
    },
  }
}
