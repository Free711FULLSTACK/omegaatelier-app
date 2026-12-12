import type { RefObject } from 'react'
import { Crosshair, MapPinned, Navigation, TrafficCone } from 'lucide-react'
import { CITY_STYLES, CITY_STYLE_LABEL, type CityStyle } from '@/lib/world'
import type { SiteOverview } from './sitePlan'
import type { WorldSource } from './useNeighbourhood'
import './site-controls.css'

interface SiteControlsProps {
  overview: SiteOverview | null
  source: WorldSource
  city?: string
  loading: boolean
  style: CityStyle
  setStyle: (style: CityStyle) => void
  traffic: boolean
  toggleTraffic: () => void
  footprint: RefObject<SVGPathElement>
  compass: RefObject<HTMLDivElement>
  onCentre: () => void
  onOverhead: () => void
}

export function SiteControls({
  overview, source, city, loading, style, setStyle, traffic, toggleTraffic, footprint, compass, onCentre, onOverhead,
}: SiteControlsProps) {
  const generated = source === 'generated' && !city
  const label = city ? 'Kulisse · ' + city
    : loading ? 'Ortsdaten werden geladen …'
    : generated ? 'Modell' : 'Ortsdaten · ' + (source === 'osm' ? 'OpenStreetMap' : 'Kataster')
  return (
    <aside className="oa-site-controls" aria-label="Umgebung im Lageplan">
      <div className="oa-site-controls-source">
        <MapPinned size={16} aria-hidden />
        <span role="status">{label}</span>
        {generated && !loading && (
          <select aria-label="Baustil der Nachbarschaft" value={style}
            onChange={event => {
              const next = CITY_STYLES.find(s => s === event.target.value)
              if (next) setStyle(next)
            }}>
            {CITY_STYLES.map(s => <option value={s} key={s}>{CITY_STYLE_LABEL[s]}</option>)}
          </select>
        )}
      </div>
      <div className="oa-site-controls-tools" role="group" aria-label="Lageplan steuern">
        {!city && overview && <button className="oa-site-controls-map" title="Haus zentrieren" aria-label="Zum Haus zurückkehren" onClick={onCentre}>
          <svg aria-hidden viewBox={[-overview.radius, -overview.radius, 2 * overview.radius, 2 * overview.radius].join(' ')}>
            <path fill="none" stroke="#847f75" strokeWidth="4" strokeLinecap="round" d={overview.streets} />
            <path fill="#bcb8af" d={overview.buildings} />
            <path ref={footprint} className="oa-site-viewfield" fill="#efc68b" fillOpacity=".16" stroke="#ffe0a6" strokeWidth="1.5" />
            <rect width={overview.width} height={overview.depth} x={-overview.width / 2} y={-overview.depth / 2} fill="#eaba73" />
            <circle r={Math.max(11, Math.hypot(overview.width, overview.depth) * 0.65)} fill="none" stroke="#ffda94" strokeWidth="1.7" />
          </svg>
        </button>}
        <div className="oa-site-controls-actions">
          <button type="button" aria-label="Draufsicht nach Norden" title="Draufsicht nach Norden" onClick={onOverhead}>
            <div className="oa-site-controls-needle" ref={compass}><Navigation size={17} fill="currentColor" /></div>
            <span>Draufsicht</span>
          </button>
          <button type="button" aria-label="Haus zentrieren" title="Haus zentrieren" onClick={onCentre}>
            <Crosshair size={17} /><span>Zentrieren</span>
          </button>
          {!city && overview?.streets && <button type="button" aria-label="Straßenverkehr" title="Straßenverkehr" aria-pressed={traffic} onClick={toggleTraffic}>
            <TrafficCone size={17} /><span>Verkehr</span>
          </button>}
        </div>
      </div>
    </aside>
  )
}
