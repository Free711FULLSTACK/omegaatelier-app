export interface GalleryItem { id: string; title: string; image: string; createdAt: string }
function galleryDB(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open('omega.atelier.media',1)
    request.onupgradeneeded = () => request.result.createObjectStore('pictures',{keyPath:'id'})
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}
export async function savePicture(title: string, image: string) {
  const db = await galleryDB()
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx = db.transaction('pictures','readwrite')
      tx.objectStore('pictures').add({id:crypto.randomUUID(),title,image,createdAt:new Date().toISOString()})
      tx.oncomplete=()=>resolve()
      tx.onabort=()=>reject(tx.error)
    })
  } finally { db.close() }
}
export async function pictures(): Promise<GalleryItem[]> {
  const db=await galleryDB()
  try { return await new Promise<GalleryItem[]>((resolve,reject)=>{
    const req=db.transaction('pictures').objectStore('pictures').getAll()
    req.onsuccess=()=>resolve((req.result as GalleryItem[]).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)))
    req.onerror=()=>reject(req.error)
  }) } finally { db.close() }
}
export async function readPhoto(file: File) {
  if(file.size > 24*1024*1024) throw Error('Bitte wähle ein Bild unter 24 MB.')
  const url=URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src=url
    await img.decode()
    const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    return {image:canvas.toDataURL('image/jpeg',.84),width:canvas.width,height:canvas.height}
  } finally {URL.revokeObjectURL(url)}
}
export async function readUnderlay(file:File){
  if(file.type!=='application/pdf'&&!file.name.toLowerCase().endsWith('.pdf'))return readPhoto(file)
  if(file.size>24*1024*1024)throw Error('Das PDF ist zu groß.')
  const base=import.meta.env.BASE_URL+'vendor/pdfjs/'
  const pdf=await import(/* @vite-ignore */ base+'pdf.min.mjs')
  pdf.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs'
  const documentTask=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,useSystemFonts:true})
  const doc=await documentTask.promise
  try{
    const page=await doc.getPage(1),original=page.getViewport({scale:1})
    const viewport=page.getViewport({scale:1600/Math.max(original.width,original.height)})
    const c=document.createElement('canvas')
    c.width=Math.ceil(viewport.width);c.height=Math.ceil(viewport.height)
    await page.render({canvas:c,viewport}).promise
    return {image:c.toDataURL('image/jpeg',.9),width:c.width,height:c.height}
  }finally{await doc.destroy()}
}
