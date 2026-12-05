/** Local authoring entry point. Loaded from the Vite dev server only.
 * Call renderRoomCard with a room id and save the returned image as WebP. */
import * as React from 'react'
import {MemoryRouter} from 'react-router-dom'
import {createRoot} from 'react-dom/client'
import {ThreeDView} from '../src/components/3d/ThreeDView'
import {usePlanStore} from '../src/store/usePlanStore'
import {makeRoom,roomTypes,shapes} from '../src/data/roomTypes'
import '../src/styles/index.css'
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
let mount:ReturnType<typeof createRoot>|undefined
export async function renderRoomCard(id:string) {
  const preset=roomTypes.find(p=>p.id===id)!
  const plan=makeRoom(preset,shapes[0].vertices)
  plan.floors[0].walls[0].subtype='window'
  plan.floors[0].walls[0].openingWidth=Math.round(preset.width*.6)
  const store=usePlanStore.getState()
  store.loadDocument(plan)
  store.addFurniture(preset.item,{x:70+preset.width*.4,y:70+preset.depth*.4})
  store.addFurniture('plant',{x:70+preset.width*.84,y:70+preset.depth*.26})
  store.addFurniture('armchair',{x:70+preset.width*.76,y:70+preset.depth*.72})
  if(!mount){
    const host=document.createElement('div')
    Object.assign(host.style,{width:'1200px',height:'560px',position:'relative'})
    document.body.replaceChildren(host)
    mount=createRoot(host)
  }
  const capture:{current:(()=>string)|null}={current:null}
  const ready=new Promise<void>(resolve=>{
    mount!.render(<MemoryRouter><ThreeDView key={id} embedded preview atelier={{walk:false,hour:15,capture,onReady:(valid)=>{if(valid)resolve()}}}/></MemoryRouter>)
  })
  await Promise.race([ready,delay(25000).then(()=>{throw Error('Zeitlimit beim Szenenaufbau')})])
  await delay(1100)
  return capture.current!()
}
