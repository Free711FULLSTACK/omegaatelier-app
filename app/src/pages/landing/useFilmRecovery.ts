import { useRef, useState } from 'react'

/** After decoding has begun, browsers no longer try the next <source>.
 * Switch once, keeping the time and the viewer's play/pause decision. */
export function useFilmRecovery() {
  const [failed,setFailed]=useState(false)
  const wanted=useRef(false)
  const recovered=useRef(false)
  const resume=useRef<number|null>(null)
  function recover(video:HTMLVideoElement){
    const next=Array.from(video.querySelectorAll('source')).find(s=>s.src!==video.currentSrc&&video.canPlayType(s.type))
    if(recovered.current||!next){setFailed(true);return}
    recovered.current=true
    resume.current=video.currentTime
    video.src=next.src
    video.load()
  }
  function loaded(video:HTMLVideoElement){
    if(resume.current===null)return
    if(resume.current>0)video.currentTime=resume.current
    resume.current=null
    if(wanted.current&&!document.hidden&&video.getBoundingClientRect().bottom>0&&video.getBoundingClientRect().top<innerHeight)
      void video.play().catch(()=>{wanted.current=false})
  }
  function retry(video:HTMLVideoElement){
    recovered.current=false
    wanted.current=true
    resume.current=null
    setFailed(false)
    video.removeAttribute('src')
    video.load()
    void video.play().catch(()=>{wanted.current=false})
  }
  return {failed,retry,events:{
    onPlay:()=>{wanted.current=true},
    onPause:({currentTarget:v}:{currentTarget:HTMLVideoElement})=>{if(!v.error&&resume.current===null)wanted.current=false},
    onLoadedMetadata:({currentTarget:v}:{currentTarget:HTMLVideoElement})=>loaded(v),
    onError:({target,currentTarget:v}:{target:EventTarget;currentTarget:HTMLVideoElement})=>{
      if(target===v)recover(v)
      else if(target===v.lastElementChild)setFailed(true)
    },
  }}
}
