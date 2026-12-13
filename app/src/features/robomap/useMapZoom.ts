import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { V2 } from './model'
import type { Camera } from './studioGeometry'

type Frame = V2 & { zoom: number }
const fit = { x: 0, y: 0, zoom: 1 }
const limit = (z: number) => Math.min(4, Math.max(1, z))
function bound({ x, y, zoom }: Frame) {
  const edge = (1 - 1 / zoom) / 2
  const clamp = (n: number) => Math.min(edge, Math.max(-edge, n))
  return { x: clamp(x), y: clamp(y), zoom }
}
function gesture(points: Map<number, V2>) {
  const [a, b] = points.values()
  if (!b) return { ...a, span: 0 }
  return { x: (a.x+b.x)/2, y: (a.y+b.y)/2, span: Math.max(1, Math.hypot(a.x-b.x, a.y-b.y)) }
}

/** Centre offsets are fractions of the fitted map, independent of screen size.
 * The pinch midpoint stays over the same map point, including in letterbox space. */
export function useMapZoom(camera: Camera, size: { width: number; height: number }) {
  const [frame, setFrame] = useState(fit)
  const current = useRef(fit)
  const target = useRef(1)
  const animation = useRef(0)
  const fingers = useRef(new Map<number, V2>())
  const start = useRef({ x: 0, y: 0, span: 0, frame: fit })
  const moved = useRef(false)
  const units = Math.max(camera.width / Math.max(1, size.width), camera.height / Math.max(1, size.height))
  const sx = units / camera.width, sy = units / camera.height
  useEffect(() => () => cancelAnimationFrame(animation.current), [])

  function apply(next: Frame) {
    current.current = bound(next)
    setFrame(current.current)
  }
  function animate(to: Frame) {
    cancelAnimationFrame(animation.current)
    target.current = to.zoom
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return apply(to)
    const from = current.current, since = performance.now()
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - since) / 280)), ease = 1 - (1 - t) ** 3
      const mix = (a: number, b: number) => a + ease * (b - a)
      if (t >= 1) return apply(to)
      apply({ x: mix(from.x, to.x), y: mix(from.y, to.y), zoom: 1 / mix(1/from.zoom, 1/to.zoom) })
      animation.current = requestAnimationFrame(step)
    }
    animation.current = requestAnimationFrame(step)
  }
  function zoomBy(delta: number) {
    animate(bound({ ...current.current, zoom: limit(target.current + delta) }))
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || fingers.current.size >= 2) return
    const box = e.currentTarget.getBoundingClientRect()
    cancelAnimationFrame(animation.current)
    target.current = current.current.zoom
    fingers.current.set(e.pointerId, { x: e.clientX - box.left - box.width/2, y: e.clientY - box.top - box.height/2 })
    moved.current = fingers.current.size > 1
    start.current = { ...gesture(fingers.current), frame: current.current }
    // Preserve the original click target for a tap on a room.
    if (e.target instanceof Element) e.target.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!fingers.current.has(e.pointerId)) return
    const box = e.currentTarget.getBoundingClientRect()
    fingers.current.set(e.pointerId, { x: e.clientX - box.left - box.width/2, y: e.clientY - box.top - box.height/2 })
    const g = gesture(fingers.current), a = start.current, f = a.frame
    if (!moved.current && Math.hypot(g.x-a.x, g.y-a.y) < 5) return
    moved.current = true
    const zoom = a.span ? limit(f.zoom * g.span / a.span) : f.zoom
    target.current = zoom
    apply({ zoom, x: f.x + (a.x/f.zoom - g.x/zoom) * sx, y: f.y + (a.y/f.zoom - g.y/zoom) * sy })
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (fingers.current.delete(e.pointerId) && fingers.current.size) {
      start.current = { ...gesture(fingers.current), frame: current.current }
    }
  }
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    const f = current.current
    if (e.key === '+' || e.key === '=') zoomBy(.5)
    else if (e.key === '-') zoomBy(-.5)
    else if (e.key === '0') animate(fit)
    else if (f.zoom > 1 && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
      cancelAnimationFrame(animation.current)
      target.current = f.zoom
      const shift = 56 / f.zoom
      apply({ ...f, x: f.x + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0)*shift*sx,
        y: f.y + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0)*shift*sy })
    } else return
    e.preventDefault()
  }
  const { zoom, x, y } = frame
  const width = camera.width / zoom, height = camera.height / zoom
  return {
    zoom, px: units / zoom, moved, zoomBy, reset: () => animate(fit),
    recenter: () => animate({ ...fit, zoom: target.current }),
    box: `${x*camera.width-width/2} ${y*camera.height-height/2-camera.rise*10} ${width} ${height}`,
    events: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onLostPointerCapture: up, onKeyDown: keys },
  }
}
