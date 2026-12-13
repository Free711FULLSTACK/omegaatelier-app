/**
 * Bibliothek am linken Rand des 2D-Editors (Claude, Runde 8/9 · EPIC E4, Zielbild Nico).
 *
 * Aufbau wie im Mockup: Reiter Bibliothek | Favoriten, Suche, Raum-Chips, dann Abschnitte
 * „Möbel" (kompakte Bildkacheln aus der eigenen Engine), „Räume (Vorlagen)" (fertige Räume
 * mit Wänden in einem Schritt), „Bauelemente" (Wand, Tür, Fenster, Treppe) und „Smart Home".
 * Klicken → im Plan absetzen (Möbel/Geräte) bzw. in der Bildmitte einfügen (Räume);
 * Ziehen auf den Plan → an der Ablagestelle (`LIBRARY_DND`). Nur am Desktop (ab 1024 px).
 */
import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { AppWindow, ChevronDown, DoorOpen, PenLine, Search, Star, X } from 'lucide-react'
import type { Tool } from '@/types'
import { FURNITURE } from '@/data/furniture'
import { DEVICES } from '@/data/devices'
import { CATEGORY_LABELS } from '@/lib/constants'
import { LIBRARY_DND } from '@/components/editor/Canvas'
import { CatalogThumb } from './CatalogThumb'

type Furn = (typeof FURNITURE)[number]
const ROOMS = ['Alle', 'Wohnen', 'Küche', 'Schlafen', 'Bad', 'Büro', 'Flur', 'Außen', 'Deko'] as const
const FEATURED = ['sofa-3seat', 'armchair', 'bed-180', 'table-dining-6', 'pendant-lamp', 'plant-large', 'tv-sideboard', 'rug-large']

/** Zu welchem Raum ein Möbel gehört (für die Chips) — nach ID, sonst nach Kategorie. */
function roomOf(f: Furn): string {
  const id = f.id
  if (/^(desk|office-chair|chair-office)/.test(id)) return 'Büro'
  if (/^(entrance-door|shoe|coat-rail|intercom|jordan-box|stairs)/.test(id)) return 'Flur'
  if (/^(bed|crib|wardrobe|dresser|nightstand)/.test(id)) return 'Schlafen'
  if (/^(kitchen|fridge|oven|dishwasher|sink$|barstool)/.test(id)) return 'Küche'
  if (/^(bath|shower|toilet|bidet|sink-bath|washer|washing-machine|towel|mirror)/.test(id)) return 'Bad'
  if (f.category === 'outdoor' || /^(pool|grill|sunbed|outdoor)/.test(id)) return 'Außen'
  if (f.category === 'decor' && !/^(piano|grand-piano|fireplace)/.test(id)) return 'Deko'
  return 'Wohnen'
}
const FURN: Furn[] = [...new Map(FURNITURE.map((i) => [i.id, i] as const)).values()].filter((f) => !/^stairs/.test(f.id))
const DEVS = [...new Map(DEVICES.map((i) => [i.id, i] as const)).values()]

/** Räume (Vorlagen): fertige Räume mit Wänden, Maße in cm. */
export const ROOM_PRESETS = [
  { key: 'wohnzimmer', name: 'Wohnzimmer', w: 500, d: 450 },
  { key: 'kueche', name: 'Küche', w: 350, d: 300 },
  { key: 'schlafzimmer', name: 'Schlafzimmer', w: 420, d: 380 },
  { key: 'bad', name: 'Bad', w: 260, d: 240 },
  { key: 'buero', name: 'Büro', w: 320, d: 300 },
  { key: 'ankleide', name: 'Ankleide', w: 220, d: 180 },
] as const
type Preset = (typeof ROOM_PRESETS)[number]

/** Kleine Linienzeichnung je Raumvorlage (Wände, Tür, ein typisches Möbel). */
function RoomIcon({ k }: { k: Preset['key'] }) {
  const inner: Record<string, ReactNode> = {
    wohnzimmer: <><rect x="10" y="9" width="20" height="7" rx="2" /><rect x="34" y="20" width="14" height="10" rx="1.5" /></>,
    kueche: <><path d="M8 8h44v6H8z" /><path d="M8 14v12" /><circle cx="44" cy="26" r="4" /></>,
    schlafzimmer: <><rect x="16" y="8" width="20" height="22" rx="2" /><path d="M18 13h16" /></>,
    bad: <><rect x="8" y="8" width="10" height="22" rx="4" /><circle cx="42" cy="12" r="4" /></>,
    buero: <><rect x="12" y="8" width="26" height="8" rx="1" /><circle cx="25" cy="22" r="4" /></>,
    ankleide: <><path d="M8 9h44M8 14h44" /><path d="M14 9v5M22 9v5M30 9v5M38 9v5M46 9v5" /></>,
  }
  return (
    <svg viewBox="0 0 60 40" width="60" height="40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
      <rect x="4" y="4" width="52" height="32" strokeWidth="2.6" />
      <path d="M20 36v-1M30 36a10 10 0 0 0-10-10" strokeWidth="1" />
      {inner[k]}
    </svg>
  )
}
function StairsIcon() {
  return (
    <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M6 34h8v-6h7v-6h7v-6h7v-6h-4" />
      <path d="M6 34h29" opacity=".4" />
    </svg>
  )
}

function Section({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="at-lib-sec">
      <button className="at-lib-sec-h" aria-expanded={open} onClick={onToggle}><span>{title}</span><ChevronDown size={15} /></button>
      {open && children}
    </section>
  )
}

export function Library({ unit, onPick, onTool, onRoom, onClose }: {
  unit: 'm' | 'cm'
  onPick: (id: string, device: boolean) => void
  onTool: (t: Tool) => void
  onRoom: (p: Preset) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'bib' | 'fav'>('bib')
  const [chip, setChip] = useState<string>('Alle')
  const roomFilter = useSelectionMotion<HTMLDivElement>(chip)
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    try { return { moebel: true, raeume: true, bau: true, smart: false, ...JSON.parse(localStorage.getItem('omega.bibliothek.offen') || '{}') } } catch { return { moebel: true, raeume: true, bau: true, smart: false } }
  })
  const toggle = (k: string) => setOpen((o) => { const n = { ...o, [k]: !o[k] }; try { localStorage.setItem('omega.bibliothek.offen', JSON.stringify(n)) } catch { /* privat */ } return n })
  const [fav, setFav] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('omega.favoriten') || '[]') } catch { return [] } })
  const star = (id: string) => setFav((f) => { const n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id]; try { localStorage.setItem('omega.favoriten', JSON.stringify(n)) } catch { /* privat */ } return n })
  const q = term.trim().toLocaleLowerCase('de')
  const hit = (...t: (string | undefined)[]) => !q || t.some((x) => x?.toLocaleLowerCase('de').includes(q))
  const fmt = (cm: number) => unit === 'cm' ? `${cm}` : (cm / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })
  const size = (w: number, d: number) => `${fmt(w)} × ${fmt(d)} ${unit}`
  const furn = useMemo(() => FURN.filter((f) => (tab === 'fav' ? fav.includes(f.id) : chip === 'Alle' || roomOf(f) === chip) && hit(f.name, roomOf(f))), [chip, q, tab, fav]) // eslint-disable-line react-hooks/exhaustive-deps
  const devs = useMemo(() => DEVS.filter((d) => (tab === 'fav' ? fav.includes(d.id) : true) && hit(d.name, d.brand, CATEGORY_LABELS[d.category])), [q, tab, fav]) // eslint-disable-line react-hooks/exhaustive-deps
  const rooms = ROOM_PRESETS.filter((r) => tab === 'bib' && hit(r.name, 'raum vorlage'))
  // Wie im Zielbild: ohne Suche/Filter zuerst acht Lieblingsstücke, damit „Räume“ und
  // „Bauelemente“ ohne Scrollen sichtbar sind; „Alle anzeigen“ klappt den Katalog auf.
  const [allFurn, setAllFurn] = useState(false)
  const compact = tab === 'bib' && chip === 'Alle' && !q && !allFurn
  const shown = compact ? FEATURED.map((id) => furn.find((f) => f.id === id)).filter((f): f is Furn => !!f) : furn
  const drag = (payload: string) => (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.setData(LIBRARY_DND, payload)
    e.dataTransfer.effectAllowed = 'copy'
    const img = e.currentTarget.querySelector('img,canvas,svg') as HTMLElement | null
    if (img) e.dataTransfer.setDragImage(img, img.clientWidth / 2, img.clientHeight / 2)
  }
  const tile = (f: Furn) => (
    <div key={f.id} className="at-lib-tile" draggable onDragStart={drag('furniture:' + f.id)} title={`${f.name} · ${size(f.size[0], f.size[1])} — klicken und im Plan absetzen oder auf den Plan ziehen`}>
      <button className="at-lib-tile-hit" onClick={() => onPick(f.id, false)} aria-label={`${f.name} einsetzen`}>
        <CatalogThumb kind="furniture" id={f.id} size={f.size} px={64} />
      </button>
      <button className="at-lib-star" aria-pressed={fav.includes(f.id)} aria-label={fav.includes(f.id) ? `${f.name} aus Favoriten entfernen` : `${f.name} zu Favoriten`} onClick={() => star(f.id)}><Star size={12} /></button>
      <span>{f.name}</span>
    </div>
  )
  return (
    <aside className="at-lib" aria-label="Bibliothek">
      <div className="at-lib-tabs2" role="tablist">
        <button role="tab" aria-selected={tab === 'bib'} onClick={() => setTab('bib')}>Bibliothek</button>
        <button role="tab" aria-selected={tab === 'fav'} onClick={() => setTab('fav')}><Star size={14} />Favoriten{fav.length ? ` (${fav.length})` : ''}</button>
        <button className="at-lib-close" aria-label="Bibliothek schließen" onClick={onClose}><X size={15} /></button>
      </div>
      <label className="at-lib-search">
        <Search size={15} />
        <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Möbel, Objekte, Räume …" aria-label="Bibliothek durchsuchen" />
      </label>
      {tab === 'bib' && (
        <div className="at-lib-chips ui-selection" ref={roomFilter} role="group" aria-label="Filter nach Raum">
          {ROOMS.map((c) => <button key={c} aria-pressed={chip === c} onClick={() => setChip(c)}>{c}</button>)}
        </div>
      )}
      <div className="at-lib-list">
        {(tab === 'fav' && !fav.length) && <p className="at-lib-empty">Noch keine Favoriten. Stern an einer Kachel antippen.</p>}
        {furn.length > 0 && (
          <Section title="Möbel" open={open.moebel} onToggle={() => toggle('moebel')}>
            <div className="at-lib-grid4">{shown.map(tile)}</div>
            {tab === 'bib' && chip === 'Alle' && !q && (
              <button className="at-lib-more" onClick={() => setAllFurn((v) => !v)}>{allFurn ? 'Weniger anzeigen' : `Alle ${furn.length} Möbel anzeigen`}</button>
            )}
          </Section>
        )}
        {rooms.length > 0 && (
          <Section title="Räume (Vorlagen)" open={open.raeume} onToggle={() => toggle('raeume')}>
            <div className="at-lib-grid3">
              {rooms.map((r) => (
                <button key={r.key} className="at-lib-room" draggable onDragStart={drag(`room:${r.w}x${r.d}:${r.name}`)} onClick={() => onRoom(r)} title={`${r.name} ${size(r.w, r.d)} — mit Wänden einfügen oder auf den Plan ziehen`}>
                  <RoomIcon k={r.key} />
                  <span>{r.name}</span>
                </button>
              ))}
            </div>
          </Section>
        )}
        {tab === 'bib' && hit('wand tür fenster treppe bauelemente') && (
          <Section title="Bauelemente" open={open.bau} onToggle={() => toggle('bau')}>
            <div className="at-lib-grid4">
              <button className="at-lib-el" onClick={() => onTool('wall')} title="Wand zeichnen (W) – von Ecke zu Ecke klicken"><PenLine size={26} strokeWidth={1.4} /><span>Wand</span></button>
              <button className="at-lib-el" onClick={() => onTool('door')} title="Tür einsetzen (D) – auf eine Wand setzen"><DoorOpen size={26} strokeWidth={1.4} /><span>Tür</span></button>
              <button className="at-lib-el" onClick={() => onTool('window')} title="Fenster einsetzen (F) – auf eine Wand setzen"><AppWindow size={26} strokeWidth={1.4} /><span>Fenster</span></button>
              <button className="at-lib-el" draggable onDragStart={drag('furniture:stairs-straight')} onClick={() => onPick('stairs-straight', false)} title="Gerade Treppe 1,00 × 3,00 m – im Plan absetzen"><StairsIcon /><span>Treppe</span></button>
            </div>
          </Section>
        )}
        {devs.length > 0 && (
          <Section title="Smart Home" open={open.smart || !!q || tab === 'fav'} onToggle={() => toggle('smart')}>
            <div className="at-lib-grid4">
              {devs.slice(0, q || tab === 'fav' ? 80 : 48).map((d) => (
                <div key={d.id} className="at-lib-tile dev" draggable onDragStart={drag('device:' + d.id)} title={`${d.name} · ${d.brand}${d.price ? ' · ' + d.price + ' €' : ''}`}>
                  <button className="at-lib-tile-hit" onClick={() => onPick(d.id, true)} aria-label={`${d.name} einsetzen`}><CatalogThumb kind="device" id={d.id} category={d.category} px={44} /></button>
                  <button className="at-lib-star" aria-pressed={fav.includes(d.id)} aria-label={fav.includes(d.id) ? `${d.name} aus Favoriten entfernen` : `${d.name} zu Favoriten`} onClick={() => star(d.id)}><Star size={12} /></button>
                  <span>{d.name}</span>
                </div>
              ))}
            </div>
          </Section>
        )}
        {!furn.length && !rooms.length && !devs.length && tab === 'bib' && <p className="at-lib-empty">Keine Treffer.</p>}
      </div>
    </aside>
  )
}
