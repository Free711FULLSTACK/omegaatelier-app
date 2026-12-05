import { useEffect, useRef, useState } from 'react'
import { MonitorPlay, X } from 'lucide-react'
import { createPortal } from 'react-dom'

export function HomeRunWindow() {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const mounted = useRef(false)
  const active = useRef<MediaStream | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  function stop() {
    active.current?.getTracks().forEach(track => track.stop())
    active.current = null
    setStream(null)
    trigger.current?.focus()
  }
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; active.current?.getTracks().forEach(track => track.stop()) }
  }, [])
  useEffect(() => {
    if (!stream) return
    const end = () => stop()
    const track = stream.getVideoTracks()[0]
    track.addEventListener('ended', end)
    if (video.current) video.current.srcObject = stream
    if (track.readyState === 'ended') end()
    return () => track.removeEventListener('ended', end)
  }, [stream])
  async function open() {
    setMessage('')
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMessage('Öffne diese Seite auf dem Mac in einem Browser mit Fensterfreigabe.')
      return
    }
    setPending(true)
    try {
      const selected = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'window' }, audio: false })
      const surface = selected.getVideoTracks()[0]?.getSettings().displaySurface
      if (!mounted.current || surface !== 'window') {
        selected.getTracks().forEach(track => track.stop())
        if (mounted.current) setMessage('Bitte das einzelne Fenster „iPhone-Synchronisierung“ in Chrome auf dem Mac auswählen.')
        return
      }
      active.current = selected
      setStream(selected)
    } catch (e) {
      if (mounted.current) setMessage((e as Error).name === 'NotAllowedError'
        ? 'Kein Fenster freigegeben. Öffne die Karte in der iPhone-Synchronisierung und wähle dieses Fenster in der Freigabe.'
        : 'Das Fensterbild ist nicht verfügbar. Öffne die Karte in der iPhone-Synchronisierung und versuche es erneut.')
    } finally {
      if (mounted.current) setPending(false)
    }
  }
  // The video stays on this Mac. Nothing records the stream or sends it to a peer.
  return <>
    <button ref={trigger} type="button" className="rm-window-trigger" disabled={pending} onClick={stream ? stop : open}
      title="Auf dem Mac das Fenster der iPhone-Synchronisierung mit der Philips-Karte auswählen">
      <MonitorPlay size={16} />{pending ? 'Fenster wählen …' : stream ? 'Livebild schließen' : 'App-Livebild'}
    </button>
    {(stream || message) && createPortal(<aside className="rm-window-pane" aria-label="Philips-App-Fenster">
      <header><strong>{stream ? 'HomeRun · freigegebenes Fenster' : 'App-Livebild'}</strong>
        <button autoFocus type="button" aria-label="Fensteransicht schließen" onClick={() => { stop(); setMessage('') }}><X size={18} /></button></header>
      {stream ? <video ref={video} autoPlay muted playsInline /> : <p role="status">{message}</p>}
    </aside>, document.body)}
  </>
}
