interface ImageInput {image:string;mask?:string;prompt:string;quality:string}
export interface ImageAIProvider {generate(input:ImageInput):Promise<{data:string;mime:string}>}
export const gemini:ImageAIProvider={
  async generate({image,mask,prompt,quality}){
    const model=Deno.env.get('GEMINI_IMAGE_MODEL'),key=Deno.env.get('GEMINI_API_KEY')
    if(!model||!key)throw Error('Anbieter nicht eingerichtet')
    const parts:unknown[]=[{text:prompt},{inlineData:{mimeType:'image/jpeg',data:image}}]
    if(mask)parts.push({text:'The following transparency mask identifies the editable region. Keep all other areas unchanged.'},{inlineData:{mimeType:'image/png',data:mask}})
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{
      method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},signal:AbortSignal.timeout(105000),
      body:JSON.stringify({contents:[{parts}],generationConfig:{responseModalities:['IMAGE'],imageConfig:{imageSize:quality==='hd'?'2K':'1K'}}})
    })
    if(!response.ok)throw Error('Bilddienst derzeit nicht verfügbar')
    const data=await response.json()
    const out=data.candidates?.[0]?.content?.parts?.find((p:{inlineData?:unknown})=>p.inlineData)?.inlineData
    if(!out?.data||!['image/png','image/jpeg','image/webp'].includes(out.mimeType))throw Error('Kein Bild zurückgegeben')
    return {data:out.data,mime:out.mimeType}
  }
}

export async function detectWalls(image:string){
  const model=Deno.env.get('GEMINI_VISION_MODEL'),key=Deno.env.get('GEMINI_API_KEY')
  if(!model||!key)throw Error('Erkennung nicht eingerichtet')
  const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{
    method:'POST',signal:AbortSignal.timeout(90000),headers:{'Content-Type':'application/json','x-goog-api-key':key},
    body:JSON.stringify({contents:[{parts:[{text:'Identify only architectural wall centerlines in this plan. Output JSON with key segments, an array of [x1,y1,x2,y2]. Coordinates are normalized to 0..1 relative to image width and height, origin top left. Omit furniture, outlines of text, and dimensions.'},{inlineData:{mimeType:'image/jpeg',data:image}}]}],generationConfig:{responseMimeType:'application/json'}})
  })
  if(!response.ok)throw Error('Erkennung fehlgeschlagen')
  const data=await response.json(),parts=data.candidates?.[0]?.content?.parts??[]
  const parsed=JSON.parse(parts.map((p:{text?:string})=>p.text??'').join(''))
  if(!Array.isArray(parsed.segments)||!parsed.segments.length||parsed.segments.length>500)throw Error('Keine verwendbaren Wände')
  return parsed.segments.filter((s:unknown)=>Array.isArray(s)&&s.length===4&&s.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&Math.hypot(s[0]-s[2],s[1]-s[3])>.002)
}
