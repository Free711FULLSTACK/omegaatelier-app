import { useEffect, useRef, useState } from 'react'
import { drawDevicePin, drawFurnitureGlyph, glyphFrontReach, readTheme, type Theme } from '@/lib/canvasGlyphs'
import { FURNITURE_THUMBS, furnitureThumbUrl } from '@/data/catalogThumbs'

/**
 * Vorschaubild für einen Katalogeintrag.
 *
 * Möbel (Claude, Runde 8 · EPIC E4): fotorealistisches Bild aus der eigenen Engine —
 * dasselbe Modell mit denselben Materialien, das danach in der 3D-Ansicht steht
 * (`public/katalog/moebel/<id>.webp`, gerendert über `/lab/katalog`). Fehlt ein Bild,
 * zeichnet die Kachel wie bisher das Plansymbol aus dem 2D-Grundriss (22.11.).
 * Geräte zeigen weiter ihr Plansymbol.
 */
const PAPER: Partial<Theme> = { fg: '#222a24', muted: '#5a625b', surface: '#ffffff', accent: '#886c40' }

let cached: Theme | null = null
function paperTheme(): Theme {
  if (cached) return cached
  const host = document.querySelector('.at-editor') ?? document.documentElement
  cached = { ...readTheme(host), ...PAPER } as Theme
  return cached
}

type Props =
  | { kind: 'furniture'; id: string; size: [number, number]; px?: number }
  | { kind: 'device'; id: string; category: string; px?: number }

export function CatalogThumb(props: Props) {
  const SIZE = props.px ?? 56
  const photo = props.kind === 'furniture' && FURNITURE_THUMBS.has(props.id)
  const [broken, setBroken] = useState(false)
  if (photo && !broken) {
    return <img className="at-cat-thumb photo" src={furnitureThumbUrl(props.id)} width={SIZE} height={SIZE} loading="lazy" decoding="async" alt="" draggable={false} onError={() => setBroken(true)} />
  }
  return <GlyphThumb {...props} px={SIZE} />
}

function GlyphThumb(props: Props & { px: number }) {
  const SIZE = props.px
  const ref = useRef<HTMLCanvasElement>(null)
  const key = props.kind + ':' + props.id + ':' + SIZE
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    c.width = SIZE * dpr
    c.height = SIZE * dpr
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, SIZE, SIZE)
    const theme = paperTheme()
    if (props.kind === 'furniture') {
      const [w, d] = props.size
      // Wandobjekte zeichnen vor ihrer Front ein Symbol (Tür: Aufschlagbogen) —
      // das muss mit ins Bild, sonst wird es abgeschnitten.
      const front = glyphFrontReach(props.id, 1)
      const scale = (SIZE - 14) / Math.max(w, d + front * w, 1)
      ctx.save()
      ctx.translate(SIZE / 2, SIZE / 2 - (front * w * scale) / 2)
      drawFurnitureGlyph(ctx, props.id, w * scale, d * scale, false, false, theme, scale)
      ctx.restore()
    } else {
      drawDevicePin({
        ctx, cx: SIZE / 2, cy: SIZE / 2, r: Math.round(SIZE * 0.27), category: props.category, deviceId: props.id,
        selected: false, hovered: false, on: null, brightness: null, locked: null, armed: null, active: true, theme,
      })
    }
    // Die Props ändern sich nur über `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return <canvas ref={ref} className="at-cat-thumb" style={{ width: SIZE, height: SIZE }} aria-hidden="true" />
}
