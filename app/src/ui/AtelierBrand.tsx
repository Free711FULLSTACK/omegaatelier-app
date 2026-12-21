import { Link } from 'react-router-dom'
import './atelier-brand.css'

/** One mark for the public entry and the workspace. */
export function AtelierBrand() {
  return <Link className="omega-wordmark" to="/" aria-label="Omega Atelier – Startseite">
    <span aria-hidden="true">Ω</span>
    <strong>Omega<i>Atelier</i></strong>
  </Link>
}
