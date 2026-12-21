import {createServer} from 'vite'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const server=await createServer({server:{middlewareMode:true},appType:'custom'})
try{
  const {openPlan,roomTypes,shapes,makeRoom}=await server.ssrLoadModule('/src/data/roomTypes.ts')
  const {coercePlan}=await server.ssrLoadModule('/src/lib/planSchema.ts')
  const {createBlankPlan}=await server.ssrLoadModule('/src/data/templates.ts')
  assert.equal(createBlankPlan().floors[0].walls.length,0)
  assert.equal(makeRoom(openPlan).floors[0].walls.length,0)
  const presets=[openPlan,...roomTypes]
  for(const type of presets)for(const shape of shapes){
    const doc=makeRoom(type,shape.vertices),f=doc.floors[0]
    assert.equal(f.walls.length,shape.vertices.length)
    assert.equal(f.walls.filter(w=>w.subtype==='door').length,1)
    f.walls.forEach((w,i)=>assert.deepEqual(w.b,f.walls[(i+1)%f.walls.length].a))
    assert.deepEqual(coercePlan(doc).floors[0].rooms,f.rooms)
  }
  console.log(presets.length*shapes.length+' Raum-/Formkombinationen schließen und überstehen den Import.')
  const {placeInPlan}=await server.ssrLoadModule('/src/atelier/placement.ts')
  const piece={size:[200,80],rotation:90,position:{x:10,y:15}}
  const bounds={width:500,height:300}
  const rotated=placeInPlan(piece,{x:2,y:299},bounds,10).position
  assert.ok(Math.abs(rotated.x-40)<.001 && rotated.y===200)
  assert.deepEqual(placeInPlan(piece,{x:239,y:133},bounds,25).position,{x:250,y:125})
  assert.deepEqual(piece.position,{x:10,y:15})
  const {sculptTextile,textileGeometry,seatCord}=await server.ssrLoadModule('/src/components/3d/detailGeometry.ts')
  const {studioPose,studioFill}=await server.ssrLoadModule('/src/components/3d/studioPose.ts')
  const {PerspectiveCamera,Vector3}=await import('three')
  for(const kind of ['seat','pillow','duvet','throw']){
    let faces=0
    for(const level of [12,32,48]){
      const geo=sculptTextile(kind,level)
      assert.ok(geo.index.count/3>faces)
      faces=geo.index.count/3
      assert(geo.getAttribute('position').array.every(Number.isFinite))
      const normals=geo.getAttribute('normal'),v=new Vector3()
      for(let i=0;i<normals.count;i++){
        assert.ok(Math.abs(v.fromBufferAttribute(normals,i).length()-1)<.001,kind+' normal '+i)
      }
      geo.dispose()
    }
    assert.ok(faces>10000)
  }
  assert.equal(textileGeometry('seat',32),textileGeometry('seat',32))
  const cord=seatCord(.88,.9,.195)
  assert.ok(cord.getAttribute('normal').array.every(Number.isFinite))
  cord.dispose()
  let shots=0
  for(const [w,h] of [[320,540],[390,740],[844,314],[688,1222],[1024,710],[1440,840]]){
    const fill=studioFill(h,w)
    for(const [width,depth] of [[14,10],[4,6],[1.5,50],[30,4]]) for(const mode of ['home','room','top']){
      const {pos,target}=studioPose(14,-7,width,depth,w/h,fill,mode==='top',mode==='room')
      const camera=new PerspectiveCamera(38,w/h,.05,2000)
      camera.position.copy(pos)
      camera.lookAt(target)
      camera.updateMatrixWorld()
      for(const x of [-1,1]) for(const z of [-1,1]) for(const y of [-.42,2.74]){
        const v=new Vector3(14+x*(width/2+.16),y,-7+z*(depth/2+.16)).project(camera)
        assert.ok(Math.abs(v.x)<=.901 && Math.abs(v.y)<=fill+.001 && Math.abs(v.z)<1)
      }
      shots++
    }
  }
  console.log('12 Textilgeometrien und '+shots+' Kamerapositionen geprüft.')
  if(process.argv[2]){
    const docs=JSON.parse(await readFile(process.argv[2],'utf8'))
    for(const src of docs){
      const imported=coercePlan(src)
      assert(imported);assert.equal(imported.floors.length,src.floors.length)
      for(const [i,f] of imported.floors.entries()){
        assert.equal(f.rooms.length,src.floors[i].rooms.length)
        assert(f.walls.length)
        assert.equal(f.walls.filter(w=>w.subtype==='door'||w.subtype==='window').length,src.floors[i].openings.length)
        assert.equal(f.devices.length,src.floors[i].devices?.length??0)
      }
    }
    console.log(docs.length+' Übergabepläne mit Raum-, Geräte- und Öffnungsprüfung importiert.')
  }
}finally{await server.close()}
