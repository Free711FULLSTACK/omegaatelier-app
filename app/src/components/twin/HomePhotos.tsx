import { useEffect, useState } from 'react'
import { api } from './privateApi'
import type { Floor } from '@/types'

/* Fotos der Wohnung nach Räumen (Claude, Runde 17). Die Bilder liegen nur auf Nicos Mac
   (.git/omega-private/photos) und kommen wie alles Private über ein kurzlebiges Mac-Ticket. */

type Info = Record<string, { room?: string; title?: string }>

function Thumb({ id, owner, title, onOpen }: { id: string; owner: string; title: string; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState(''), [failed, setFailed] = useState(false)
  useEffect(() => {
    const c = new AbortController()
    let objectUrl = ''
    api('photo', owner, c.signal, id).then((r) => r.blob()).then((blob) => {
      if (!c.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) }
    }).catch(() => { if (!c.signal.aborted) setFailed(true) })
    return () => { c.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [id, owner])
  return <button className="oh-photo" disabled={!url} onClick={() => onOpen(url)}>
    {url ? <img src={url} alt={title} loading="lazy" /> : <span className="oh-photo-wait">{failed ? 'nicht verfügbar' : 'lädt …'}</span>}
    <span>{title}</span>
  </button>
}

export function HomePhotos({ owner, floor, reachable }: { owner: string; floor: Floor; reachable: boolean }) {
  const [list, setList] = useState<string[] | null>(null), [info, setInfo] = useState<Info>({})
  const [err, setErr] = useState(''), [more, setMore] = useState(false)
  const [open, setOpen] = useState<{ url: string; title: string } | null>(null)
  useEffect(() => {
    if (!reachable) return
    const c = new AbortController()
    api('overview', owner, c.signal).then((r) => r.json()).then((o) => {
      if (c.signal.aborted) return
      setList(Array.isArray(o.photos) ? o.photos : [])
      setInfo(o.photoInfo && typeof o.photoInfo === 'object' ? o.photoInfo : {})
    }).catch(() => { if (!c.signal.aborted) setErr('Die Fotos konnten gerade nicht vom Mac geladen werden.') })
    return () => c.abort()
  }, [owner, reachable])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key)
  }, [open])
  if (!reachable) return <p role="status">Deine Wohnungsfotos liegen nur auf deinem Mac. Öffne „Meine Wohnung“ dort, dann erscheinen sie hier nach Räumen sortiert.</p>
  if (err) return <p role="status">{err}</p>
  if (!list) return <p role="status">Fotos werden vom Mac geholt …</p>
  const groups = floor.rooms.map((r) => ({ id: r.id, name: r.name, ids: list.filter((id) => info[id]?.room === r.id) })).filter((g) => g.ids.length)
  const rest = list.filter((id) => !info[id]?.room || !floor.rooms.some((r) => r.id === info[id]?.room))
  return <div className="oh-photos">
    <p className="oh-source">{list.length} Fotos · liegen nur auf deinem Mac, nicht in der Cloud</p>
    {groups.map((g) => <section key={g.id}><h3>{g.name}</h3>
      <div className="oh-photo-grid">{g.ids.map((id) => <Thumb key={id} id={id} owner={owner} title={info[id]?.title ?? id} onOpen={(url) => setOpen({ url, title: info[id]?.title ?? id })} />)}</div>
    </section>)}
    {rest.length > 0 && <section><h3>Weitere Referenzbilder</h3>
      {more ? <div className="oh-photo-grid">{rest.map((id) => <Thumb key={id} id={id} owner={owner} title={info[id]?.title ?? id} onOpen={(url) => setOpen({ url, title: info[id]?.title ?? id })} />)}</div>
        : <button className="at-pill alt" onClick={() => setMore(true)}>{rest.length} weitere Bilder zeigen</button>}
    </section>}
    {open && <div className="oh-dialog oh-lightbox" role="dialog" aria-modal="true" aria-label={open.title} onClick={() => setOpen(null)}>
      <figure onClick={(e) => e.stopPropagation()}><img src={open.url} alt={open.title} /><figcaption>{open.title}<button className="at-pill alt" onClick={() => setOpen(null)}>Schließen</button></figcaption></figure>
    </div>}
  </div>
}
