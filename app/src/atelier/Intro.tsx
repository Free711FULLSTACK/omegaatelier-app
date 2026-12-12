import { useEffect, useRef } from 'react'
import { SkipForward } from 'lucide-react'
import { useModalA11y } from '@/ui/useModalA11y'

export function Intro({ finish }: { finish: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useModalA11y({ open: true, containerRef: panel, onClose: finish })
  useEffect(() => {
    try { sessionStorage.setItem('omega.intro.seen', '1') } catch { /* ephemeral session */ }
    const timer = setTimeout(finish, 1850)
    return () => clearTimeout(timer)
  }, [finish])
  return (
    <div ref={panel} className="atelier-intro" role="dialog" aria-modal="true" aria-label="Willkommen im Omega Atelier">
      <svg viewBox="0 0 760 420" fill="none" aria-hidden="true">
        <path pathLength="1" d="M25 333H735 M76 360V130L493 102V234L678 241V343 M47 211L679 224L710 245V332L678 343L47 332V211L82 202 M493 102L533 132V222 M140 128V331 M275 116V334 M385 110V337 M549 217V337 M598 217V340 M56 237L686 249 M25 355L739 355"/>
        <path pathLength="1" d="M36 86H661 M58 70V372 M706 96V382 M98 46V360 M508 41V262 M17 196H735 M35 350H735"/>
      </svg>
      <div><b>Ω</b><span>Omega Atelier</span></div>
      <button onClick={finish}>Überspringen <SkipForward size={14}/></button>
    </div>
  )
}
