import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Upload, RotateCw, Brush, Eraser } from 'lucide-react'
import { useAuthStore } from '@/store/useAuthStore'
import { supabase, supabaseReady } from '@/lib/supabase'
import { refreshCredits } from './account'
import { CREDIT_COSTS } from '@/lib/entitlements'
import { readPhoto, pictures, type GalleryItem } from './media'
const choices={Stil:['Warmes Japandi','Skandinavisch','Minimalistisch','Industrial','Klassisch'],Farbe:['Original','Sand und Eiche','Salbeigrün','Indigoblau','Terrakotta'],Beleuchtung:['Tageslicht','Morgenlicht','Goldene Stunde','Abendlicht'],Aufräumen:['Beibehalten','Oberflächen freiräumen','Dekoration reduzieren'],Entfernen:['Beibehalten','Markierte Objekte entfernen']}
type Category=keyof typeof choices
type StudioProps = { credits: number | null; reserved: number; billing: () => void }

export default function AIStudio({ credits, reserved, billing }: StudioProps){
  const user=useAuthStore(s=>s.user)
  const [img,setImg]=useState<HTMLImageElement|null>(null),[phase,setPhase]=useState<'crop'|'style'>('crop')
  const [angle,setAngle]=useState(0),[crop,setCrop]=useState(100),[left,setLeft]=useState(50),[top,setTop]=useState(50)
  const base=useRef<HTMLCanvasElement>(null),mask=useRef<HTMLCanvasElement>(null)
  const [brush,setBrush]=useState(false),[eraser,setEraser]=useState(false),[radius,setRadius]=useState(32)
  const [tab,setTab]=useState<Category>('Stil')
  const [params,setParams]=useState<Record<Category,string>>({Stil:choices.Stil[0],Farbe:'Original',Beleuchtung:'Tageslicht',Aufräumen:'Beibehalten',Entfernen:'Beibehalten'})
  const [prompt,setPrompt]=useState(''),[hd,setHd]=useState(false),[message,setMessage]=useState('')
  const [kind,setKind]=useState('redesign')
  const price=(kind==='redesign'?CREDIT_COSTS.redesign:CREDIT_COSTS.floorRender)+(hd?CREDIT_COSTS.hd:0)
  const insufficient=credits!==null && price>credits
  const [busy,setBusy]=useState(false),[items,setItems]=useState<GalleryItem[]>([])
  const [job,setJob]=useState(''),[result,setResult]=useState(''),[status,setStatus]=useState('')
  const painting=useRef(false),hasMask=useRef(false)
  const requestId=useRef('')
  useEffect(()=>{pictures().then(setItems).catch(()=>{})},[])
  async function load(url:string){
    const im=new Image();im.src=url;await im.decode();setImg(im);setAngle(0);setCrop(100);setTop(50);setLeft(50);setPhase('crop');setBrush(false);setJob('');setResult('');setMessage('')
  }
  useEffect(()=>{
    if(!base.current||!mask.current||!img)return
    const rotated=angle%180!==0,w=rotated?img.height:img.width,h=rotated?img.width:img.height
    const width=Math.max(1,Math.round(w*crop/100)),height=Math.max(1,Math.round(h*crop/100))
    const b=base.current;b.width=width;b.height=height
    mask.current.width=width;mask.current.height=height;hasMask.current=false
    const ctx=b.getContext('2d')!
    ctx.translate(w/2-(w-width)*left/100,h/2-(h-height)*top/100)
    ctx.rotate(angle*Math.PI/180);ctx.drawImage(img,-img.width/2,-img.height/2)
  },[img,angle,crop,left,top])
  useEffect(()=>{
    if(!job||!user||status==='done'||status==='failed')return
    let disposed=false
    async function refresh(){
      const {data,error}=await supabase.from('ai_jobs').select('status,error,output_path').eq('id',job).single()
      if(disposed||error||!data)return
      if(data.status==='done'){
        const {data:link}=await supabase.storage.from('renders').createSignedUrl(data.output_path,3600)
        if(disposed)return
        if(link)setResult(link.signedUrl)
        else setMessage('Das Bild ist in deiner Mediathek. Die Vorschau konnte nicht geladen werden.')
      }
      if(data.status==='failed')setMessage(data.error||'Der Auftrag konnte nicht abgeschlossen werden.')
      setStatus(data.status)
      if(data.status!=='running')refreshCredits()
    }
    void refresh()
    const channel=supabase.channel('atelier-job-'+job).on('postgres_changes',{event:'UPDATE',schema:'public',table:'ai_jobs',filter:'id=eq.'+job},refresh).subscribe()
    const timer=setInterval(refresh,10000)
    return()=>{disposed=true;clearInterval(timer);void supabase.removeChannel(channel)}
  },[job,user,status])
  function paint(e:React.PointerEvent<HTMLCanvasElement>){
    if(!painting.current)return
    const c=e.currentTarget,rect=c.getBoundingClientRect(),ctx=c.getContext('2d')!
    ctx.globalCompositeOperation=eraser?'destination-out':'source-over'
    ctx.fillStyle='#317bd1';ctx.beginPath();ctx.arc((e.clientX-rect.left)*c.width/rect.width,(e.clientY-rect.top)*c.height/rect.height,radius,0,Math.PI*2);ctx.fill();hasMask.current=true
  }
  async function generate(){
    if(!user||!supabaseReady||!base.current||!mask.current||busy||insufficient)return
    setBusy(true);setMessage('')
    const id=requestId.current||crypto.randomUUID();requestId.current=id
    try{
      const payload={id,kind,image:base.current.toDataURL('image/jpeg',.9),mask:hasMask.current?mask.current.toDataURL('image/png'):null,params:{...params,prompt,quality:hd?'hd':'standard'}}
      const {data,error}=await supabase.functions.invoke('ai-jobs',{body:payload})
      if(error||!data?.id)throw Error(data?.error||'Auftrag nicht bestätigt. Prüfe Verbindung und Guthaben.')
      setJob(data.id);setStatus('running');refreshCredits();requestId.current=''
    }catch(e){refreshCredits();setMessage(e instanceof Error?e.message:'Auftrag fehlgeschlagen.')}
    finally{setBusy(false)}
  }
  return <section className="at-studio">
    <div className="at-account"><h1>KI-Redesign</h1>
      <button onClick={billing}>{credits===null?'Pro & Credits':credits+' Credits verfügbar'}</button>
    </div>
    {reserved>0&&<p role="status">{reserved} Credits für laufende Aufträge reserviert.</p>}
    <p>Wähle ein Raumfoto oder einen Grundriss, den du umgestalten möchtest.</p>
    <label className="at-upload"><Upload/><span><strong>Foto hochladen</strong><small>JPG, PNG oder WebP · bis 24 MB</small></span><input aria-label="Foto hochladen" type="file" accept="image/png,image/jpeg,image/webp" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(f)try{await load((await readPhoto(f)).image)}catch{setMessage('Dieses Bild lässt sich nicht öffnen.')}}}/></label>
    {!!items.length&&<label>Aus der Mediathek<select value="" onChange={e=>{const p=items.find(i=>i.id===e.target.value);if(p)void load(p.image)}}><option value="">Raumansicht wählen</option>{items.map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></label>}
    {img&&<><h2>{phase==='crop'?'Foto anpassen':'Gestaltung'}</h2><div className="at-image-stage"><div><canvas ref={base}/><canvas ref={mask} className={'at-mask '+(brush?'brush':'')} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);painting.current=true;paint(e)}} onPointerMove={paint} onPointerUp={()=>{painting.current=false}} onPointerCancel={()=>{painting.current=false}}/></div></div>
      {phase==='crop'?<><div className="at-row"><button className="at-pill alt" onClick={()=>setAngle((angle+90)%360)}><RotateCw size={17}/>Drehen</button><label>Ausschnitt {crop} %<input type="range" min="35" max="100" value={crop} onChange={e=>setCrop(+e.target.value)}/></label>{crop<100&&<><label>Horizontal<input type="range" value={left} onChange={e=>setLeft(+e.target.value)}/></label><label>Vertikal<input type="range" value={top} onChange={e=>setTop(+e.target.value)}/></label></>}</div><button className="at-pill" onClick={()=>setPhase('style')}>Weiter zur Gestaltung</button></>:<>
        <div className="at-row"><button className="at-pill alt" onClick={()=>{setBrush(false);setPhase('crop')}}>Ausschnitt ändern</button><button className="at-pill alt" aria-pressed={brush} onClick={()=>setBrush(!brush)}><Brush size={16}/> Bereich auswählen</button>{brush&&<><label>Pinselgröße<input type="range" min="4" max="120" value={radius} onChange={e=>setRadius(+e.target.value)}/></label><button aria-pressed={eraser} onClick={()=>setEraser(!eraser)}><Eraser size={18}/>Radierer</button><button onClick={()=>{const c=mask.current!;c.getContext('2d')!.clearRect(0,0,c.width,c.height);hasMask.current=false}}>Zurücksetzen</button></>}</div>
        <div className="at-tabs">{(Object.keys(choices) as Category[]).map(k=><button key={k} aria-pressed={tab===k} onClick={()=>setTab(k)}>{k}</button>)}</div><div className="at-chips">{choices[tab].map(v=><button key={v} aria-pressed={params[tab]===v} onClick={()=>setParams({...params,[tab]:v})}>{v}</button>)}</div>
        <label>Was soll sich ändern?<textarea maxLength={200} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
        <div className="at-row"><select aria-label="Verarbeitung" value={kind} onChange={e=>setKind(e.target.value)}><option value="redesign">Raum umgestalten</option><option value="floor-render">Grundriss rendern</option></select><label><input type="checkbox" checked={hd} onChange={e=>setHd(e.target.checked)}/>HD-Qualität</label>
        <button className="at-pill" disabled={!supabaseReady||!user||busy||insufficient||!!job} onClick={generate}>
          {busy?'Auftrag wird übermittelt …':'Generieren · '+price+(price===1?' Credit':' Credits')}
        </button></div>
        {!job&&credits!==null&&<p role="status">
          {insufficient?'Deine Credits reichen für diesen Auftrag nicht aus.':'Nach erfolgreichem Auftrag verfügbar · '+(credits-price)+' Credits'}
        </p>}
        {!supabaseReady?<p>Die Bildgenerierung benötigt eine eingerichtete Cloud-Verbindung. Dein Foto bleibt bis zum Start eines Auftrags auf diesem Gerät.</p>:!user?<Link className="at-pill alt" to="/login">Für die Generierung anmelden</Link>:null}
      </>}
    </>}
    {job&&<p role="status">{status==='done'?'Dein Bild ist fertig.':status==='failed'?'Auftrag fehlgeschlagen.':'Dein Bild wird erstellt. Du kannst diese Seite verlassen.'} <Link to="/app/galerie">Zur Mediathek ↗</Link></p>}
    {status==='failed'&&job&&<button className="at-pill alt" onClick={()=>{setJob('');setStatus('');setMessage('')}}>Auftrag neu vorbereiten</button>}
    {result&&<><img className="at-result" src={result} alt="Dein KI-Redesign"/><button className="at-pill" onClick={()=>void load(result)}>Variante weiterbearbeiten</button></>}
    {message&&<p role="status">{message}</p>}
  </section>
}
