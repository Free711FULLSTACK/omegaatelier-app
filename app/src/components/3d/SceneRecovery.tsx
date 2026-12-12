import { Component, type ReactNode } from 'react'
import { Box, RefreshCw, LayoutGrid } from 'lucide-react'

interface BoundaryProps {
  onFailure: () => void
  children: ReactNode
}

/** R3F propagates renderer initialization and scene errors to its DOM parent.
 * Keep the editor, pending changes and history alive when that happens. */
export class SceneBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onFailure() }
  render() { return this.state.failed ? null : this.props.children }
}

export function SceneRecovery({ restart, fallback }: { restart: () => void; fallback?: () => void }) {
  return (
    <div className="oa-scene-recovery" role="alert">
      <Box size={30} aria-hidden />
      <h3>3D-Ansicht unterbrochen</h3>
      <p>Der Browser konnte die Szene nicht zeichnen. Dein Entwurf bleibt geöffnet.</p>
      <div>
        <button type="button" onClick={restart}><RefreshCw size={15} />Erneut versuchen</button>
        {fallback && <button type="button" onClick={fallback}><LayoutGrid size={15} />In 2D weiterarbeiten</button>}
      </div>
    </div>
  )
}
