import { downloadBlob } from '@/lib/utils'
import { parsePlanJSON } from '@/lib/planSchema'
import type { PlanDocument } from '@/types'
const prefix = 'omega.atelier.draft.'
export const draftKey = (id: string) => prefix + id
export function localDrafts() {
  const all = new Map<string, PlanDocument>()
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix) && key !== 'omega.plan.current') continue
    const doc = parsePlanJSON(localStorage.getItem(key))
    if (doc && (!all.has(doc.id) || all.get(doc.id)!.updatedAt <= doc.updatedAt)) all.set(doc.id, doc)
  }
  return [...all.values()].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
}
export function archiveDraft(doc: PlanDocument) {
  localStorage.setItem(draftKey(doc.id), JSON.stringify(doc))
}
// The editor debounces subsequent changes. Commit the initial choice before
// navigation so an immediate reload or return to the start screen can resume it.
export function activateDraft(doc: PlanDocument) {
  const snapshot = JSON.stringify(doc)
  localStorage.setItem(draftKey(doc.id), snapshot)
  localStorage.setItem('omega.plan.current', snapshot)
}
export function relative(iso: string) {
  const minutes = Math.max(0, Math.floor((Date.now()-Date.parse(iso))/60000))
  if (minutes < 1) return 'gerade eben'
  const f = new Intl.RelativeTimeFormat('de', {numeric:'auto'})
  return minutes < 60 ? f.format(-minutes,'minute') : minutes < 1440 ? f.format(-Math.floor(minutes/60),'hour') : f.format(-Math.floor(minutes/1440),'day')
}

export async function shareDraft(doc: PlanDocument) {
  const file = new File([JSON.stringify(doc, null, 2)], doc.title + '.omega.json', { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: doc.title })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
    }
  } else downloadBlob(file, file.name)
}
