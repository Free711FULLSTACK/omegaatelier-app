import { FURNITURE } from '@/data/furniture'
import { drawFurnitureGlyph, drawWall, readTheme } from './canvasGlyphs'
import type { Floor, PlanDocument, Point } from '@/types'

const width = 1684
const height = 1190
const sizes = new Map(FURNITURE.map(item => [item.id, item.size]))

/** Render from the document so all floors export even when the editor shows 3D. */
function floorPage(title: string, floor: Floor, page: string) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Zeichenfläche nicht verfügbar.')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#243a30'
  ctx.font = 'bold 42px sans-serif'
  ctx.fillText(title, 64, 86, width - 128)
  ctx.font = '26px sans-serif'
  ctx.fillText(floor.name, 64, 133, width - 128)
  ctx.font = '20px sans-serif'
  ctx.fillText('OmegaAtelier', 64, height - 46)
  ctx.textAlign = 'right'
  ctx.fillText(page, width - 64, height - 46)

  let left = 0, top = 0, right = Math.max(1, floor.extent.width), bottom = Math.max(1, floor.extent.height)
  function include(p: Point, margin = 0) {
    left = Math.min(left, p.x - margin)
    top = Math.min(top, p.y - margin)
    right = Math.max(right, p.x + margin)
    bottom = Math.max(bottom, p.y + margin)
  }
  floor.rooms.forEach(r => r.polygon.forEach(p => include(p)))
  floor.walls.forEach(w => { include(w.a, w.thickness); include(w.b, w.thickness) })
  floor.devices.forEach(d => include(d.position))
  floor.labels.forEach(l => include(l.position))
  floor.furniture.forEach(f => include(f.position, Math.hypot(...(f.size ?? sizes.get(f.furnitureId) ?? [60, 60])) / 2))
  const scale = Math.min((width - 150) / (right - left), (height - 282) / (bottom - top))
  const x = (n: number) => width / 2 + (n - (right + left) / 2) * scale
  const y = (n: number) => (height + 100) / 2 + (n - (bottom + top) / 2) * scale
  const theme = { ...readTheme(), wallFill: '#303b35', wallEdge: '#303b35', furnFill: '#eceae2', furnStroke: '#778179', furnDetail: '#b3b8ad', shadow: '#00000018' }
  for (const room of floor.rooms) {
    if (!room.polygon.length) continue
    ctx.beginPath()
    room.polygon.forEach((p, i) => i ? ctx.lineTo(x(p.x), y(p.y)) : ctx.moveTo(x(p.x), y(p.y)))
    ctx.closePath()
    ctx.fillStyle = room.zoneType === 'outdoor' ? '#e5ecd9' : room.color || '#f4f1e9'
    ctx.fill()
  }
  for (const w of floor.walls) {
    const length = Math.hypot(w.a.x - w.b.x, w.a.y - w.b.y)
    drawWall(ctx, x(w.a.x), y(w.a.y), x(w.b.x), y(w.b.y), w.thickness * scale, false, theme, w.subtype, (w.openingWidth ?? 0) / (length || 1))
  }
  for (const f of floor.furniture.filter(f => !f.hidden)) {
    const [w, h] = f.size ?? sizes.get(f.furnitureId) ?? [60, 60]
    ctx.save()
    ctx.translate(x(f.position.x), y(f.position.y))
    ctx.rotate((f.rotation ?? 0) * Math.PI / 180)
    drawFurnitureGlyph(ctx, f.furnitureId, w * scale, h * scale, false, false, theme, scale)
    ctx.restore()
  }
  for (const device of floor.devices) {
    ctx.beginPath()
    ctx.arc(x(device.position.x), y(device.position.y), 5, 0, Math.PI * 2)
    ctx.fillStyle = '#926c37'
    ctx.fill()
  }
  ctx.textAlign = 'center'
  ctx.fillStyle = '#23392a'
  ctx.font = '18px sans-serif'
  for (const label of floor.labels.filter(l => !l.hidden)) ctx.fillText(label.text, x(label.position.x), y(label.position.y))
  for (const room of floor.rooms) {
    const n = room.polygon.length
    if (!n) continue
    const cx = x(room.polygon.reduce((s, p) => s + p.x / n, 0))
    const cy = y(room.polygon.reduce((s, p) => s + p.y / n, 0))
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 3
    ctx.strokeText(room.name, cx, cy)
    ctx.fillText(room.name, cx, cy)
  }
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('PDF-Seite konnte nicht gerendert werden.')), 'image/jpeg', 0.94))
}

/** A4 landscape, one JPEG image stream per page. Offsets are measured in bytes. */
export async function planPdf(doc: PlanDocument) {
  const data: BlobPart[] = []
  const offsets = [0]
  let length = 0
  function append(part: string | Blob) {
    data.push(part)
    length += typeof part === 'string' ? part.length : part.size
  }
  function object(id: number, header: string) {
    offsets[id] = length
    append(id + ' 0 obj\n' + header)
  }
  append('%PDF-1.4\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  const pages = doc.floors.map((_, i) => (3 + 3 * i) + ' 0 R')
  object(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.join(' ') + '] >>\nendobj\n')
  for (const [i, floor] of doc.floors.entries()) {
    const id = 3 + 3 * i
    const image = await floorPage(doc.title, floor, (i + 1) + ' / ' + pages.length)
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /Im ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>\nendobj\n`)
    object(id + 1, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.size} >>\nstream\n`)
    append(image)
    append('\nendstream\nendobj\n')
    const draw = 'q 842 0 0 595 0 0 cm /Im Do Q\n'
    object(id + 2, `<< /Length ${draw.length} >>\nstream\n${draw}endstream\nendobj\n`)
  }
  const xref = length
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
  offsets.slice(1).forEach(n => append(String(n).padStart(10, '0') + ' 00000 n \n'))
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(data, { type: 'application/pdf' })
}
