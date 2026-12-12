import { useId } from 'react'
import type { Floor, PlacedFurniture, Wall } from '@/types'
import type { RoomLights } from './smartHomeModel'

/** Architectural axonometry of the demo floor. All geometry is in plan cm.
 *  Under the projection below (32, -60) is a vertical rise of 59 screen units. */
function WallSection({ wall }: { wall: Wall }) {
  const { a, b, thickness, subtype } = wall
  const dx = b.x - a.x, dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  const gap = Math.min(length, wall.openingWidth ?? 0)
  const jamb = (length - gap) / 2
  const sections = gap ? [[0, jamb], [length - jamb, length]] : [[0, length]]
  return <>
    {subtype === 'window' && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#bceafa" strokeWidth="10" opacity=".8" />}
    {sections.map(([from, to], i) => {
      if (from >= to) return null
      const x = a.x + dx * from / length, y = a.y + dy * from / length
      const w = dx * (to - from) / length, h = dy * (to - from) / length
      return <g key={i}>
        <path d={`M${x},${y}l${w},${h} 32,-60 ${-w},${-h}Z`} fill={dx ? '#918371' : '#655e55'} stroke="#585044" strokeWidth={thickness * .61} strokeLinejoin="round" />
        <path d={`M${x + 32},${y - 60}l${w},${h}`} stroke="#fff1d2" strokeWidth={thickness} strokeLinecap="square" />
      </g>
    })}
  </>
}

function Fixture({ item }: { item: PlacedFurniture }) {
  if (!item.size || item.hidden) return null
  const [width, height] = item.size
  const id = item.furnitureId
  const pool = id.startsWith('pool')
  const plant = id.startsWith('plant')
  const seat = id.startsWith('sofa') || id.includes('chair')
  const bed = id.startsWith('bed-')
  const table = id.includes('table') || id.startsWith('kitchen')
  const x = -width / 2, y = -height / 2
  const radius = plant || id === 'barstool' ? width / 2 : seat || bed ? 17 : 5
  const color = pool ? '#437684' : plant ? '#758973' : seat || bed ? '#cfc2ac' : table ? '#987858' : '#837b6e'
  return <g transform={`translate(${item.position.x} ${item.position.y}) rotate(${item.rotation || 0})`}>
    <rect x={x - 6} y={y + 10} width={width} height={height} rx={radius} fill="#090d12" opacity=".62" />
    <rect x={x} y={y} width={width} height={height} rx={radius} fill={color} stroke={pool ? '#9aebf4' : '#f6e1ba'} strokeOpacity=".67" strokeWidth={pool ? 9 : 3} />
    {pool && <path d={`M${x + 20},${y + 20} h${width - 40} v${height - 40} h${40 - width}Z`} fill="none" stroke="#75cbda" strokeWidth="5" />}
    {seat && <path d={`M${x + 16},${-y}v${20 - height}h${width - 32}v${height - 20}`} fill="none" stroke="#847465" strokeWidth="6" />}
    {bed && <path d={`M${x},${y + 53}h${width}M0,${y}v53`} stroke="#8f8577" strokeWidth="6" />}
  </g>
}

interface HouseLightsProps {
  floor: Floor
  groups: RoomLights[]
  toggle: (group: RoomLights) => void
}

export function HouseLights({ floor, groups, toggle }: HouseLightsProps) {
  const id = useId()
  const { width, height } = floor.extent
  const slabs = floor.rooms.map(room => ({
    room, points: room.polygon.map(p => p.x + ',' + p.y).join(' '),
    group: groups.find(g => g.room.id === room.id),
  }))
  return (
    <svg className="sh-plan" role="group" aria-label={'Lichtschalter im Grundriss · ' + floor.name}
      viewBox={`-85 ${-.25 * width - 125} ${width + .53 * height + 170} ${.25 * width + .85 * height + 230}`}>
      <defs>
        <pattern id={id + 'grain'} patternUnits="userSpaceOnUse" width="160" height="48">
          <path d="M0 0h160M0 24h160M65 0v24M0 24v24" fill="none" stroke="#ede2cf" strokeWidth="3" opacity=".09" />
        </pattern>
        <linearGradient id={id + 'oak'} x2="1" y2="1">
          <stop stopColor="#5a5148" /><stop offset="1" stopColor="#292621" />
        </linearGradient>
        <radialGradient id={id + 'light'}>
          <stop stopColor="#fffcda" /><stop offset=".2" stopColor="#ffd898" stopOpacity=".84" />
          <stop offset="1" stopColor="#ffad46" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform="matrix(1 -.25 .53 .85 0 0)">
        {slabs.map(({room, points}) => <polygon key={room.id} points={points} fill="#141619" stroke="#141619" strokeWidth="30" transform="translate(-18 34)" />)}
        {slabs.map(({room, points, group}) => (
          <g key={room.id}>
            <polygon points={points} fill={room.zoneType === 'outdoor' ? '#3b4844' : `url(#${id}oak)`} stroke="#83796a" strokeWidth="7" />
            <polygon points={points} fill={`url(#${id}grain)`} />
            <polygon className="sh-light" points={points} fill="#ffc16f" opacity={(group?.brightness ?? 0) * .006} />
          </g>
        ))}
        {floor.furniture.filter(item => !item.furnitureId.startsWith('rug')).map(item => <Fixture key={item.id} item={item} />)}
        {groups.flatMap(g => g.fixtures.map(light => <circle key={light.deviceId} className="sh-light"
          cx={light.position.x} cy={light.position.y} r="325" fill={`url(#${id}light)`} opacity={light.on ? Math.sqrt(light.intensity) : 0} />
        ))}
        {floor.walls.map(wall => <WallSection key={wall.id} wall={wall} />)}
        {groups.flatMap(g => g.fixtures.map(light => (
          <g key={light.deviceId} transform={`translate(${light.position.x} ${light.position.y})`}>
            <circle r="39" fill="#141415" opacity=".65" />
            <circle r="32" fill={light.on ? light.color : '#383735'} stroke={light.on ? '#fff6db' : '#bab09b'} strokeWidth="5" />
            <circle r="14" fill={light.on ? '#fff9de' : '#161616'} />
          </g>
        )))}
        {slabs.map(({room, points, group}) => group && (
          <polygon key={room.id} className="sh-toggle-zone" points={points}
            role="switch" aria-label={room.name + ' im Grundriss'} aria-checked={group.lit.length > 0}
            tabIndex={0} onClick={() => toggle(group)}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                if (!event.repeat) toggle(group)
              }
            }}>
            <title>{room.name + ' · Licht ' + (group.lit.length ? 'ausschalten' : 'einschalten')}</title>
          </polygon>
        ))}
      </g>
    </svg>
  )
}
