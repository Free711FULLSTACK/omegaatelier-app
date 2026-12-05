import { Layers } from 'lucide-react'
import type { Floor } from '@/types'
/**
 * Miniature floor-plan rendering — walls and rooms of the first floor drawn
 * as a warm architectural line sketch. Replaces the empty template boxes and
 * the Ω placeholder on cloud cards with a real preview of the layout.
 */
export function FloorThumb({ floor, floorCount = 1 }: { floor: Floor; floorCount?: number }) {
  const { width: w, height: h } = floor.extent
  const pad = Math.max(w, h) * 0.08
  const vb = `${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`
  const grid = Math.max(w, h) / 6
  const gridLines: React.ReactNode[] = []
  for (let x = grid; x < w; x += grid) gridLines.push(<line key={`gx${x}`} x1={x} y1={0} x2={x} y2={h} />)
  for (let y = grid; y < h; y += grid) gridLines.push(<line key={`gy${y}`} x1={0} y1={y} x2={w} y2={y} />)
  return (
    <div className="relative h-full w-full">
      <svg viewBox={vb} className="h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        {/* Floor slab */}
        <rect x={0} y={0} width={w} height={h} rx={Math.max(w, h) * 0.01}
          className="fill-[color:var(--surface-2)]" />
        {/* Grid whisper */}
        <g className="stroke-[color:var(--border)]" strokeWidth={Math.max(w, h) * 0.004} opacity={0.5}>{gridLines}</g>
        {/* Rooms as soft fills */}
        {floor.rooms.map((r) => (
          <polygon key={r.id} points={r.polygon.map((pt) => `${pt.x},${pt.y}`).join(' ')}
            className="fill-[color:var(--accent)]" opacity={0.07} />
        ))}
        {/* Walls — the architectural ink lines */}
        <g strokeLinecap="round" className="stroke-[color:var(--muted)] transition-colors group-hover:stroke-[color:var(--accent)]">
          {floor.walls.map((wl) => (
            <line key={wl.id} x1={wl.a.x} y1={wl.a.y} x2={wl.b.x} y2={wl.b.y} strokeWidth={wl.thickness * 1.4} />
          ))}
        </g>
      </svg>
      {floorCount > 1 && (
        <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-md border border-[color:var(--border)] bg-[color:var(--surface)]/85 px-1.5 py-0.5 text-[10px] text-[color:var(--muted)] backdrop-blur-sm">
          <Layers size={10} /> {floorCount}
        </span>
      )}
    </div>
  )
}

