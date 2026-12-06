import { usePlanStore } from '@/store/usePlanStore'
import { shareDraft } from '@/atelier/drafts'
import { useEffect, useState } from 'react'
import { Link as LinkIcon, Globe, UserPlus, Trash2, Eye, Pencil } from 'lucide-react'
import { Dialog } from '@/ui'
import { supabase, supabaseReady } from '@/lib/supabase'
import { useUIStore } from '@/store/useUIStore'
import type { CollaboratorRole } from '@/types'

interface Props {
  open: boolean
  onClose: () => void
  planRowId: string | undefined
}

interface CollaboratorRow {
  user_id: string
  role: CollaboratorRole
  email?: string | null
  display_name?: string | null
}

export function ShareDialog({ open, onClose, planRowId }: Props) {
  const doc = usePlanStore(s => s.doc)
  const pushToast = useUIStore((s) => s.pushToast)
  const [isPublic, setIsPublic] = useState(false)
  /** Datenschutz (Runde 15): Ein Plan mit Lage verrät die Wohnadresse samt Grundriss — erst nach ausdrücklicher Bestätigung öffentlich. */
  const [geoWarn, setGeoWarn] = useState(false)
  const [collabs, setCollabs] = useState<CollaboratorRow[]>([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<CollaboratorRole>('viewer')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open || !planRowId || !supabaseReady) return
    void (async () => {
      const { data: planRow } = await supabase.from('plans').select('is_public').eq('id', planRowId).maybeSingle()
      if (planRow) setIsPublic(!!planRow.is_public)
      const { data: crows } = await supabase
        .from('plan_collaborators')
        .select('user_id, role, profiles:user_id(email, display_name)')
        .eq('plan_id', planRowId)
      if (crows) {
        type ProfileRow = { email?: string; display_name?: string }
        type CollabRow = { user_id: string; role: CollaboratorRole; profiles?: ProfileRow | ProfileRow[] | null }
        setCollabs((crows as CollabRow[]).map((c) => ({
          user_id: c.user_id,
          role: c.role,
          email: Array.isArray(c.profiles) ? c.profiles[0]?.email : c.profiles?.email,
          display_name: Array.isArray(c.profiles) ? c.profiles[0]?.display_name : c.profiles?.display_name,
        })))
      }
    })()
  }, [open, planRowId])

  if (!open) return null

  const togglePublic = async (confirmed = false) => {
    if (!planRowId) return
    const next = !isPublic
    if (next && doc?.geo && !confirmed) { setGeoWarn(true); return }
    setGeoWarn(false)
    setIsPublic(next)
    const { error } = await supabase.from('plans').update({ is_public: next }).eq('id', planRowId)
    if (error) pushToast({ kind: 'error', title: 'Fehler', description: error.message })
  }

  const copyLink = async () => {
    const link = `${window.location.origin}/plan/${planRowId}`
    await navigator.clipboard.writeText(link)
    pushToast({ kind: 'success', title: 'Link kopiert', description: link })
  }

  const invite = async () => {
    if (!inviteEmail || !planRowId) return
    setLoading(true)
    // Find profile by email
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, email, display_name')
      .eq('email', inviteEmail.toLowerCase().trim())
      .maybeSingle()
    if (!profile) {
      pushToast({ kind: 'error', title: 'Nicht gefunden', description: 'Kein Benutzer mit dieser E-Mail.' })
      setLoading(false)
      return
    }
    const { error } = await supabase
      .from('plan_collaborators')
      .upsert({ plan_id: planRowId, user_id: profile.id, role: inviteRole })
    if (error) {
      pushToast({ kind: 'error', title: 'Fehler', description: error.message })
    } else {
      pushToast({ kind: 'success', title: 'Eingeladen', description: profile.email ?? '' })
      setCollabs((prev) => {
        const other = prev.filter((c) => c.user_id !== profile.id)
        return [...other, {
          user_id: profile.id, role: inviteRole,
          email: profile.email, display_name: profile.display_name,
        }]
      })
      setInviteEmail('')
    }
    setLoading(false)
  }

  const removeCollab = async (userId: string) => {
    if (!planRowId) return
    await supabase.from('plan_collaborators').delete().eq('plan_id', planRowId).eq('user_id', userId)
    setCollabs((prev) => prev.filter((c) => c.user_id !== userId))
  }

  const fileAction = doc && <div className="surface mb-4 p-3">
    <button className="btn btn-primary" onClick={() => void shareDraft(doc).catch(() =>
      pushToast({ kind: 'error', title: 'Projektdatei konnte nicht geteilt werden.' }))}>
      Projektdatei teilen oder herunterladen
    </button>
    <p className="mt-2 text-sm">Die Datei enthält den aktuellen Entwurf. Empfänger können sie unter „Meine Entwürfe“ über „Projektdatei öffnen“ importieren.</p>
  </div>

  return (
    <Dialog open={open} onClose={onClose} title="Plan teilen" size="md">
      {fileAction}
      {planRowId && supabaseReady && <>
      {/* Link */}
        <div className="surface p-3 mb-4">
          <div className="flex items-center gap-3">
            <LinkIcon size={16} className="text-[color:var(--accent)]" />
            <div className="flex-1">
              <div className="text-sm">Share-Link</div>
              <div className="font-mono text-xs text-[color:var(--muted)] truncate">
                {window.location.origin}/plan/{planRowId}
              </div>
            </div>
            <button onClick={copyLink} className="btn btn-outline btn-sm">Kopieren</button>
          </div>
        </div>

        {/* Public toggle */}
        <div className="surface p-3 mb-4 flex items-center gap-3">
          <Globe size={16} className="text-[color:var(--accent)]" />
          <div className="flex-1">
            <div className="text-sm">Öffentlich zugänglich</div>
            <div className="text-xs text-[color:var(--muted)]">
              Jeder mit dem Link kann ansehen (schreibgeschützt).
            </div>
          </div>
          <label className="relative inline-flex cursor-pointer items-center">
            <input type="checkbox" checked={isPublic} onChange={() => void togglePublic()} className="peer sr-only" aria-label="Öffentlich zugänglich" />
            <span className="h-6 w-11 rounded-full bg-[color:var(--surface-2)] peer-checked:bg-[color:var(--accent)] transition" />
            <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition peer-checked:translate-x-5" />
          </label>
        </div>
        {geoWarn && (
          <div role="alertdialog" aria-labelledby="geo-warn-t" className="surface p-3 mb-4 border border-[color:var(--warn,#FFB13D)]">
            <div id="geo-warn-t" className="text-sm mb-1">Dieser Plan enthält einen echten Standort</div>
            <p className="text-sm text-[color:var(--muted)] mb-3">
              Wer den Link hat, sieht {doc?.geo?.label ? <strong>„{doc.geo.label}“</strong> : 'die genaue Lage'} zusammen mit dem Grundriss.
              Für einen Entwurf ohne Adresse nutze „Entwurf veröffentlichen“ in der Galerie.
            </p>
            <div className="flex gap-2">
              <button className="at-pill alt" onClick={() => setGeoWarn(false)} autoFocus>Abbrechen</button>
              <button className="at-pill" onClick={() => void togglePublic(true)}>Trotzdem öffentlich machen</button>
            </div>
          </div>
        )}

        {/* Invite */}
        <div className="mb-4">
          <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-[color:var(--muted)]">
            <UserPlus size={12} /> Kollaborator einladen
          </div>
          <div className="flex gap-2">
            <input
              className="input flex-1"
              placeholder="E-Mail-Adresse"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              type="email"
            />
            <select
              className="input !w-32"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as CollaboratorRole)}
            >
              <option value="viewer">Ansehen</option>
              <option value="editor">Bearbeiten</option>
            </select>
            <button onClick={invite} disabled={loading} className="btn btn-primary btn-sm">
              +
            </button>
          </div>
          <p className="mt-1 text-[11px] text-[color:var(--muted)]">
            Die Person muss bereits ein OMEGA-Atelier-Konto haben.
          </p>
        </div>

        {/* Collaborators list */}
        {collabs.length > 0 && (
          <div>
            <div className="mb-2 text-xs uppercase tracking-wider text-[color:var(--muted)]">
              Aktuelle Kollaboratoren
            </div>
            <div className="space-y-1">
              {collabs.map((c) => (
                <div key={c.user_id} className="flex items-center gap-3 rounded-md border border-[color:var(--border)] p-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">{c.display_name ?? c.email ?? c.user_id.slice(0, 8)}</div>
                    {c.email && <div className="text-xs text-[color:var(--muted)] truncate">{c.email}</div>}
                  </div>
                  <span className="chip">
                    {c.role === 'editor' ? <><Pencil size={10} /> Editor</> : <><Eye size={10} /> Viewer</>}
                  </span>
                  <button
                    onClick={() => removeCollab(c.user_id)}
                    className="text-[color:var(--muted)] hover:text-[color:var(--color-omega-danger)]"
                    title="Entfernen"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </>}
    </Dialog>
  )
}
