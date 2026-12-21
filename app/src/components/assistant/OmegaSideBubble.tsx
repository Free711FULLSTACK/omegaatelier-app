import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Sparkles, X } from 'lucide-react'
import type { CleaningChain, FloorplanMutation, UniversalIntent } from '@/services/universalIntentRouter'
import './OmegaSideBubble.css'

export interface OmegaSideBubbleProps {
  onPlanIntent: (input: string) => Promise<UniversalIntent>
  onExecuteCleaningChain?: (chain: CleaningChain, confirmedFloor: boolean) => Promise<string>
  onApplyFloorplanMutation?: (mutation: FloorplanMutation) => string | Promise<string>
}
export function OmegaSideBubble({ onPlanIntent, onExecuteCleaningChain, onApplyFloorplanMutation }: OmegaSideBubbleProps) {
  const { pathname, search } = useLocation()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [intent, setIntent] = useState<UniversalIntent | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmedFloor, setConfirmedFloor] = useState(false)
  const editor = pathname.startsWith('/plan/')
  const [right, setRight] = useState(editor ? 236 : 14)
  const [bottom, setBottom] = useState(14)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const request = useRef(0)
  const inFlight = useRef(false)

  useEffect(() => {
    request.current++
    setIntent(null); setOpen(false); setStatus(''); setConfirmedFloor(false)
  }, [pathname, search])
  useEffect(() => () => { request.current++ }, [])
  useEffect(() => {
    if (!open) return
    textarea.current?.focus()
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && panel.current?.contains(event.target as Node)) {
        event.stopPropagation(); setOpen(false); button.current?.focus()
      }
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [open])

  // Only move our new button if a wider existing Zoom bar actually collides.
  // No existing component, CSS rule, viewport or scroll position is changed.
  useEffect(() => {
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        let next = editor && !document.querySelector('.at-editor') ? 236 : 14
        const y1 = innerHeight - 14 - 42, y2 = innerHeight - 14
        for (const zoom of document.querySelectorAll<HTMLElement>('.at-bzoom')) {
          const rect = zoom.getBoundingClientRect()
          if (rect.width && rect.height && rect.top < y2 && rect.bottom > y1 &&
              rect.right > innerWidth - 236 - 42 && rect.left < innerWidth - 236) {
            next = Math.max(next, innerWidth - rect.left + 8)
          }
        }
        const nextRight = Math.min(next, Math.max(0, innerWidth - 54))
        let nextBottom = 14
        if (innerWidth < 1024) {
          for (const toolbar of document.querySelectorAll<HTMLElement>('.at-mobile, .draw-dock, .at-tools.bottom, nav.fixed.bottom-0')) {
            const rect = toolbar.getBoundingClientRect()
            if (rect.width && rect.height && rect.right > innerWidth - nextRight - 42 &&
                rect.left < innerWidth - nextRight && rect.bottom > y1 && rect.top < y2) {
              nextBottom = Math.max(nextBottom, innerHeight - rect.top + 8)
            }
          }
        }
        setRight(nextRight); setBottom(nextBottom)
      })
    }
    const observer = new MutationObserver(measure)
    // App navigation is static. Do not force layout on each scene or telemetry tick.
    if (editor) observer.observe(document.getElementById('root') ?? document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['class'],
    })
    window.addEventListener('resize', measure); measure()
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); cancelAnimationFrame(frame) }
  }, [editor, pathname])

  async function plan() {
    if (inFlight.current || !input.trim()) return
    inFlight.current = true
    const id = ++request.current
    setBusy(true); setStatus(''); setIntent(null); setConfirmedFloor(false)
    try {
      const result = await onPlanIntent(input)
      if (id === request.current) setIntent(result)
    } catch (error) {
      if (id === request.current) setStatus(error instanceof Error ? error.message : 'Auftrag konnte nicht geplant werden.')
    } finally { inFlight.current = false; setBusy(false) }
  }
  async function execute() {
    if (inFlight.current || !intent || intent.kind === 'message') return
    if (intent.kind === 'cleaning' && intent.requiresFloorConfirmation && !confirmedFloor) return
    inFlight.current = true
    const id = ++request.current
    const proposal = intent
    // Consume before sending; a double click or failure never retries a write.
    setIntent(null); setBusy(true); setStatus('')
    try {
      let result: string
      if (proposal.kind === 'cleaning') {
        if (!onExecuteCleaningChain) throw new Error('Reinigungssteuerung ist nicht angebunden. Kein Befehl wurde gesendet.')
        result = await onExecuteCleaningChain(proposal.chain, confirmedFloor)
      } else {
        if (!onApplyFloorplanMutation) throw new Error('Grundrissänderungen sind nicht angebunden. Es wurde nichts geändert.')
        result = await onApplyFloorplanMutation(proposal.mutation)
      }
      if (id === request.current) setStatus(result)
    } catch (error) {
      if (id === request.current) setStatus(error instanceof Error ? error.message : 'Aktion fehlgeschlagen. Bitte vor einem neuen Auftrag den Zustand prüfen.')
    } finally { inFlight.current = false; setBusy(false) }
  }
  const close = () => { setOpen(false); button.current?.focus() }
  const actionable = intent && intent.kind !== 'message'
  return (
    <div className="omega-side-bubble" data-omega-assistant>
      {open && <section ref={panel} id="omega-side-bubble-panel" className="omega-side-bubble__panel" role="dialog" aria-modal="false" aria-labelledby="omega-side-bubble-title"
        style={{ bottom: Math.max(70, bottom + 56), maxHeight: `calc(100dvh - ${Math.max(98, bottom + 84)}px)` }}
        onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
        <header><div><h2 id="omega-side-bubble-title">Omega Assistent</h2><p>Lokal · Vorschau vor jeder Aktion</p></div>
          <button type="button" className="omega-side-bubble__close" onClick={close} aria-label="Assistent schließen"><X size={17} aria-hidden="true" /></button>
        </header>
        <label htmlFor="omega-side-bubble-input">Was möchtest du tun?</label>
        <textarea ref={textarea} id="omega-side-bubble-input" rows={3} maxLength={1000} value={input} disabled={busy}
          placeholder="Reinige Küche und Flur zweimal"
          onChange={e => { request.current++; setInput(e.target.value); setIntent(null); setStatus(''); setConfirmedFloor(false) }} />
        <button type="button" className="omega-side-bubble__primary" onClick={() => void plan()} disabled={busy || !input.trim()}>{busy ? 'Bitte warten …' : 'Auftrag prüfen'}</button>
        <div className="omega-side-bubble__result" role="status" aria-live="polite" aria-atomic="true">{status || intent?.summary || 'Unterstützt Reinigung, Raumumbenennung und das Verschieben ausgewählter Möbel. Unbekannte Aufträge ändern nichts.'}</div>
        {intent?.kind === 'cleaning' && intent.requiresFloorConfirmation && <label className="omega-side-bubble__check">
          <input type="checkbox" checked={confirmedFloor} onChange={e => setConfirmedFloor(e.target.checked)} />
          <span>Ich habe geprüft, dass der Roboter auf der angezeigten Etage „{intent.chain.steps[0].kind === 'rooms' ? intent.chain.steps[0].map.floor ?? intent.chain.steps[0].map.floor_id ?? 'Gerätekarte' : 'Gerätekarte'}“ steht.</span>
        </label>}
        {actionable && <button type="button" className="omega-side-bubble__primary" disabled={busy || (intent.kind === 'cleaning' && intent.requiresFloorConfirmation && !confirmedFloor)}
          onClick={() => void execute()}>{intent.kind === 'cleaning' ? 'Roboterauftrag bestätigen' : 'Grundrissänderung bestätigen'}</button>}
      </section>}
      <button ref={button} type="button" className="omega-side-bubble__trigger right-[236px] bottom-3.5" style={{ right, bottom }}
        aria-label={open ? 'Omega Assistent schließen' : 'Omega Assistent öffnen'} title="Omega Assistent · lokal" aria-expanded={open} aria-controls="omega-side-bubble-panel"
        onClick={() => setOpen(value => !value)}><Sparkles size={18} strokeWidth={1.5} aria-hidden="true" /></button>
    </div>
  )
}
