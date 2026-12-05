import {createServer} from 'vite'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const server=await createServer({server:{middlewareMode:true},appType:'custom'})
try{
  const {roomTypes,shapes,makeRoom}=await server.ssrLoadModule('/src/data/roomTypes.ts')
  const {coercePlan}=await server.ssrLoadModule('/src/lib/planSchema.ts')
  for(const type of roomTypes)for(const shape of shapes){
    const doc=makeRoom(type,shape.vertices),f=doc.floors[0]
    assert.equal(f.walls.length,shape.vertices.length)
    assert.equal(f.walls.filter(w=>w.subtype==='door').length,1)
    f.walls.forEach((w,i)=>assert.deepEqual(w.b,f.walls[(i+1)%f.walls.length].a))
    assert.deepEqual(coercePlan(doc).floors[0].rooms,f.rooms)
  }
  console.log(roomTypes.length*shapes.length+' Raum-/Formkombinationen schließen und überstehen den Import.')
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
