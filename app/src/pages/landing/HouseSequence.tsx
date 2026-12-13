import { useEffect, useRef, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'

const duration = 8800
const motion = '(prefers-reduced-motion: reduce)'
type Transport = { toggle(): void; seek(t: number): void; pause(): void }
type State = 'loading' | 'paused' | 'playing' | 'ended' | 'poster'

/** One continuous shot. Time on the dial, camera pose and lighting all
 * follow the same playhead. Rendering is idle between interactions. */
export function useHouseSequence(active: boolean) {
  const poster = useRef<HTMLImageElement>(null)
  const screen = useRef<HTMLCanvasElement>(null)
  const range = useRef<HTMLInputElement>(null)
  const clock = useRef<HTMLSpanElement>(null)
  const controls = useRef<Transport>()
  const onStage = useRef(active)
  const [state, setState] = useState<State>('loading')
  useEffect(() => {
    onStage.current = active
    if (!active) controls.current?.pause()
  },[active])
  useEffect(() => {
    const canvas = screen.current, photo = poster.current
    if (!canvas || !photo) return
    const preference = matchMedia(motion)
    let off = false, frame = 0, t = 0, previous = 0, playing = false, ready = false
    let visible = false
    let renderer: ReturnType<typeof import('./houseCamera').houseCamera> = null
    function draw() {
      renderer?.draw(t)
      const mins = 18 * 60 + Math.round(180 * t)
      const stamp = Math.floor(mins/60) + ':' + String(mins%60).padStart(2,'0')
      if (clock.current && clock.current.textContent !== stamp) clock.current.textContent = stamp
      if (range.current) {
        range.current.value = String(Math.round(t*1000))
        range.current.setAttribute('aria-valuetext',stamp + ' Uhr')
      }
    }
    function tick(now: number) {
      if (previous) t = Math.min(1,t+Math.min(now-previous,80)/duration)
      previous = now
      draw()
      if (t < 1) frame = requestAnimationFrame(tick)
      else pause()
    }
    function pause() {
      cancelAnimationFrame(frame)
      playing = false
      if (ready) setState(t === 1 ? 'ended' : 'paused')
    }
    function play() {
      if (!ready || !visible || !onStage.current || document.hidden || playing) return
      if (t === 1) t = 0
      previous = 0
      playing = true
      setState('playing')
      frame = requestAnimationFrame(tick)
    }
    function fallback() {
      pause()
      ready = false
      canvas?.removeAttribute('data-painted')
      setState('poster')
    }
    function visibility() { if (document.hidden) pause() }
    const save = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (!visible) pause()
      else if (!loading && !preference.matches && !save) void prepare(false)
    })
    observer.observe(canvas)
    const resize = new ResizeObserver(() => {
      if (!ready) return
      renderer?.resize()
      draw()
    })
    resize.observe(canvas)
    canvas.addEventListener('webglcontextlost', fallback)
    document.addEventListener('visibilitychange',visibility)
    preference.addEventListener('change',pause)
    setState('loading')
    let loading = false
    async function prepare(manual: boolean) {
      if (!canvas || !photo || loading) return
      loading = true
      try {
        const [module] = await Promise.all([import('./houseCamera'), photo.decode()])
        if (off) return
        renderer = module.houseCamera(canvas,photo)
        if (!renderer) return fallback()
        draw()
        canvas.dataset.painted = 'true'
        ready = true
        setState('paused')
        if (manual || !preference.matches) play()
      } catch {
        if (!off) fallback()
      }
    }
    controls.current = {
      pause,
      toggle: () => { if (!ready) void prepare(true); else if (playing) pause(); else play() },
      seek: value => { pause(); t = value; draw(); setState(t === 1 ? 'ended' : 'paused') },
    }
    return () => {
      off = true
      controls.current = undefined
      cancelAnimationFrame(frame)
      observer.disconnect()
      resize.disconnect()
      canvas.removeEventListener('webglcontextlost',fallback)
      document.removeEventListener('visibilitychange',visibility)
      preference.removeEventListener('change',pause)
      renderer?.dispose()
    }
  },[])

  const playing = state === 'playing', over = state === 'ended'
  const title = playing ? 'Abendlicht anhalten' : over ? 'Abendlicht wiederholen' : 'Abendlicht abspielen'
  return {
    poster, screen,
    transport: state !== 'poster' && <div className="oa-time" hidden={!active} data-state={state}>
      <button type="button" aria-label={title} title={title} onClick={() => controls.current?.toggle()}>
        {playing ? <Pause size={15} fill="currentColor"/> : over ? <RotateCcw size={17}/> : <Play size={15} fill="currentColor"/>}
      </button>
      <input ref={range} type="range" min="0" max="1000" defaultValue="0"
        disabled={state === 'loading'} aria-label="Tageszeit im Titelbild"
        onInput={e => controls.current?.seek(e.currentTarget.valueAsNumber/1000)}/>
      <span ref={clock} aria-hidden="true">18:00</span>
    </div>,
  }
}
