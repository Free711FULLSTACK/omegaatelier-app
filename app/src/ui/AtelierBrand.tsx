import { Link } from 'react-router-dom'
import './atelier-brand.css'

/** The jambs of an arched opening also draw the feet of the omega. */
export function AtelierMark() {
  return <svg viewBox="0 0 36 36" width="32" height="32" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M3 30h10v-2a12 12 0 1 1 10 0v2h10" strokeWidth="2.75"/>
    <path d="M13 28V17a5 5 0 0 1 10 0v11M18 12v17" strokeWidth="1.5"/>
  </svg>
}

/** One mark for the public entry and the workspace. */
export function AtelierBrand() {
  return <Link className="omega-wordmark" to="/" aria-label="Omega Atelier – Startseite">
    <span aria-hidden="true"><AtelierMark/></span>
    <strong>Omega<i>Atelier</i></strong>
  </Link>
}
