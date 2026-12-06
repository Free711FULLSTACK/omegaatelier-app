import { useEffect, useCallback, useRef, useState, lazy, Suspense } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { PlanWorkspace } from '@/atelier/PlanWorkspace'
import { archiveDraft, draftKey } from '@/atelier/drafts'
import { parsePlanJSON } from '@/lib/planSchema'
import { Topbar } from '@/components/layout/Topbar'
import { MobileNav } from '@/components/layout/MobileNav'
import { OmegaFloorCanvas } from '@/components/editor/Canvas'
import { CinematicLayer } from '@/components/editor/CinematicLayer'
import { SnapBar } from '@/components/editor/SnapBar'
import { LivingHome } from '@/components/editor/LivingHome'
import { SoundScape } from '@/components/editor/SoundScape'
import { RadioMesh } from '@/components/editor/RadioMesh'
import { EditorToolbar } from '@/components/editor/Toolbar'
import { FloorTabs } from '@/components/editor/FloorTabs'
import { HistoryTimeline } from '@/components/editor/HistoryTimeline'
import { LayerPanel } from '@/components/editor/LayerPanel'
import { PropertyPanel } from '@/components/editor/PropertyPanel'
import { ModesPanel } from '@/components/modes/ModesPanel'
import { WorkspaceRail, RailReopenTab, InspectorPanel, LibraryPanel } from '@/features/workspace'
import { OnboardingTour } from '@/components/ui/OnboardingTour'
import { ShortcutsHelp } from '@/components/ui/ShortcutsHelp'
import { loadLocalPlan, usePlanStore } from '@/store/usePlanStore'
import { useUIStore } from '@/store/useUIStore'
import { useGlobalHotkeys } from '@/hooks/useHotkeys'
import { useRealtimePlan } from '@/hooks/useRealtimePlan'
import { useAuthStore } from '@/store/useAuthStore'
import { supabase, supabaseReady } from '@/lib/supabase'
import type { PlanRow } from '@/types'
import { X } from 'lucide-react'
import { createDemoPlan } from '@/data/demoPlan'
import { coercePlan } from '@/lib/planSchema'

// Heavy & seldom-needed → split out into their own chunks.
const ExportDialog = lazy(() =>
  import('@/components/export/ExportDialog').then((m) => ({ default: m.ExportDialog })),
)
const ShareDialog = lazy(() =>
  import('@/components/plans/ShareDialog').then((m) => ({ default: m.ShareDialog })),
)
const ThreeDView = lazy(() =>
  import('@/components/3d/ThreeDView').then((m) => ({ default: m.ThreeDView })),
)
const DigitalTwinView = lazy(() =>
  import('@/components/twin/DigitalTwinView').then((m) => ({ default: m.DigitalTwinView })),
)
const DeviceInspector = lazy(() =>
  import('@/components/devices/DeviceInspector').then((m) => ({ default: m.DeviceInspector })),
)
const ConnectorManager = lazy(() =>
  import('@/components/connectors/ConnectorManager').then((m) => ({ default: m.ConnectorManager })),
)
const VacuumRobotView = lazy(() =>
  import('@/components/vacuum/VacuumRobotView').then((m) => ({ default: m.VacuumRobotView })),
)

import { MobilePlacement } from '@/components/editor/MobilePlacement'

export function EditorPage() {
  const { id } = useParams()
  const navigate = useNavigate()

  const doc = usePlanStore((s) => s.doc)
  const loadDocument = usePlanStore((s) => s.loadDocument)
  const saveToCloud = usePlanStore((s) => s.saveToCloud)
  const user = useAuthStore((s) => s.user)
  const mobilePanel = useUIStore((s) => s.mobilePanel)
  const openMobilePanel = useUIStore((s) => s.openMobilePanel)
  const viewMode = useUIStore((s) => s.viewMode)
  const leftRailOpen = useUIStore((s) => s.leftRailOpen)
  const rightRailOpen = useUIStore((s) => s.rightRailOpen)
  const toggleLeftRail = useUIStore((s) => s.toggleLeftRail)
  const toggleRightRail = useUIStore((s) => s.toggleRightRail)

  const [exportOpen, setExportOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [devicesOpen, setDevicesOpen] = useState(false)
  const [connectorsOpen, setConnectorsOpen] = useState(false)
  const [vacuumOpen, setVacuumOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [advanced,setAdvanced]=useState(false)
  const draftId=id?.startsWith("draft-") ? id.slice(6) : undefined
  const planRowId = !draftId && id && id !== 'new' && id !== 'local' ? id : undefined

  const save = useCallback(async () => {
    const store = usePlanStore.getState()
    if (!store.doc || store.isSaving) return
    const toast = useUIStore.getState().pushToast
    try {
      archiveDraft(store.doc)
    } catch {
      toast({ kind: 'error', title: 'Lokaler Speicher voll oder nicht verfügbar', description: 'Über Teilen kannst du eine Projektdatei sichern.' })
      return
    }
    if (!supabaseReady || !user) {
      toast({ kind: 'success', title: 'Unter „Meine Entwürfe“ auf diesem Gerät gespeichert.' })
      return
    }
    const result = await store.saveToCloud(planRowId)
    if (typeof result === 'string') {
      toast({ kind: 'success', title: 'Lokal und in der Cloud gespeichert.' })
      if (!planRowId && usePlanStore.getState().doc?.id === store.doc.id) navigate('/plan/' + result, { replace: true })
    } else {
      toast({ kind: 'warning', title: 'Lokal gespeichert', description: result ? 'Die Cloud enthält eine neuere Version.' : 'Cloud-Synchronisierung fehlgeschlagen.' })
    }
  }, [planRowId, user, navigate])
  useGlobalHotkeys(save)

  // Realtime collaboration
  const { cursors, publishCursor } = useRealtimePlan(planRowId)

  const [loadedRow,setLoadedRow]=useState<string>()
  useEffect(() => {
    let current=true
    setLoadedRow(undefined)
    setError(null)
    setLoading(false)
    if (!planRowId) return
    if (!supabaseReady) {
      setError('Dieser Cloud-Entwurf benötigt eine eingerichtete Cloud-Verbindung.')
      return
    }
    setLoading(true)
    void (async () => {
      const {data,error}=await supabase.from('plans').select('*').eq('id',planRowId).maybeSingle()
      // Runde 18: Fremde öffentliche Pläne kommen ohne Standort/Geräte/Fotos aus der View public_plans.
      // Fehlt die View noch (Migration nicht angewendet), bleibt es beim bisherigen Weg.
      let row=data as PlanRow|null
      if(!error && !row){ const pub=await supabase.from('public_plans').select('id,title,doc').eq('id',planRowId).maybeSingle(); if(!pub.error && pub.data) row=pub.data as unknown as PlanRow }
      if(!current)return
      const safe=!error && row ? coercePlan(row.doc) : null
      if(safe){loadDocument(safe,true);setLoadedRow(planRowId)}
      else setError('Dieser Cloud-Entwurf konnte nicht geöffnet werden.')
      setLoading(false)
    })()
    return ()=>{current=false}
  }, [planRowId,loadDocument])

  // Bug #1 Fix: Load demo plan for /plan/new or /plan/local
  useEffect(() => {
    if(draftId && draftId!==doc?.id){
      const local=parsePlanJSON(localStorage.getItem(draftKey(draftId)))
      if(local){loadDocument(local,false);const last=localStorage.getItem('omega.view.'+local.id);useUIStore.getState().setViewMode(last==='3d'||last==='twin'?last:'2d')}
      else setError('Dieser lokale Entwurf ist auf dem Gerät nicht verfügbar.')
      return
    }
    if (!doc && !planRowId && !draftId) {
      const saved = loadLocalPlan()
      if (saved) loadDocument(saved, false)
      else if (id === 'local') setError('Der lokale Grundriss ist nicht verfügbar.')
      else loadDocument(createDemoPlan(), false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, planRowId, id])

  // Auto-save: when authenticated and planRowId is set, debounce-save the doc
  // 1.5s after the last change. Skips local-only / new sessions.
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pushToast = useUIStore((s) => s.pushToast)
  const reloadFromCloud = usePlanStore((s) => s.reloadFromCloud)
  useEffect(() => {
    if (!doc || !planRowId || loadedRow!==planRowId || !supabaseReady || !user) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = setTimeout(async () => {
      const result = await saveToCloud(planRowId)
      if (result && typeof result === 'object' && 'conflict' in result) {
        pushToast({
          kind: 'warning',
          title: 'Konflikt beim Speichern',
          description: 'Eine andere Sitzung war schneller. Klick „Neu laden", um den aktuellen Stand zu holen.',
          duration: 12000,
        })
      }
    }, 1500)
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    }
  }, [doc?.updatedAt, loadedRow, planRowId, user, saveToCloud, doc, pushToast, reloadFromCloud])

  if (loading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4">
        <div className="w-16 h-16 rounded-full border-2 border-[color:var(--border)] border-t-[color:var(--accent)] animate-spin" />
        <p className="text-sm text-[color:var(--muted)] animate-pulse">Lade deinen Smart-Home Plan...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3">
        <p className="text-sm text-[color:var(--color-omega-danger)]">{error}</p>
        <button onClick={() => navigate('/plans')} className="btn btn-outline">Zur Übersicht</button>
      </div>
    )
  }

  if (!doc || (draftId && draftId!==doc.id)) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3">
        <p className="text-sm text-[color:var(--muted)]">Kein Plan geladen.</p>
        <button onClick={() => navigate('/plans')} className="btn btn-outline">Zur Übersicht</button>
      </div>
    )
  }

  if(!advanced)return <>
    <PlanWorkspace key={doc.id} cursors={cursors} publishCursor={publishCursor} save={save} advanced={()=>setAdvanced(true)} share={()=>setShareOpen(true)} exportFile={()=>setExportOpen(true)}/>
    <Suspense fallback={null}>
      {shareOpen&&<ShareDialog open onClose={()=>setShareOpen(false)} planRowId={planRowId}/>}
      {exportOpen&&<ExportDialog open onClose={()=>setExportOpen(false)}/>}
    </Suspense>
  </>

  return (
    <div className="at-editor at-advanced flex h-screen flex-col overflow-hidden">
      <MobilePlacement />
      <OnboardingTour />
      <ShortcutsHelp />
      <CinematicLayer />
      
      <Topbar
        onSimple={()=>setAdvanced(false)}
        onSave={save}
        onOpenExport={() => setExportOpen(true)}
        onOpenShare={() => setShareOpen(true)}
        onOpenDevices={() => setDevicesOpen(true)}
        onOpenConnectors={() => setConnectorsOpen(true)}
        onOpenVacuum={() => setVacuumOpen(true)}
      />

      {/* Toolbar — responsive, not overlapping */}
      <div className="shrink-0 z-20 flex items-center gap-2 px-3 py-2 bg-[color:var(--glass-bg)] backdrop-blur-[18px] border-b border-[color:var(--border)] overflow-x-auto no-select">
        <EditorToolbar />
        <div className="mx-2 w-px h-6 bg-[color:var(--border)]" />
        <FloorTabs />
        {/* View tabs live in the Topbar (reference layout); the toolbar row
            keeps tools + floors only. */}
      </div>

      <div className="relative flex flex-1 overflow-hidden min-h-0">
        {/* LEFT RAIL — library (collapsible, desktop lg+) */}
        <div className="hidden lg:flex">
          <WorkspaceRail
            side="left"
            open={leftRailOpen}
            onToggle={toggleLeftRail}
            title="Bibliothek"
            width="var(--sidebar-width)"
          >
            <LibraryPanel />
          </WorkspaceRail>
        </div>

        {/* MAIN CANVAS — silent workspace. 2D floor plan, or the 3D scene
            embedded right here (framed by the rails) when viewMode is '3d'. */}
        <div className="relative flex-1 min-w-0">
          {viewMode === '2d' ? (
            <>
              <OmegaFloorCanvas cursors={cursors} publishCursor={publishCursor} />
              <HistoryTimeline />
              <SnapBar />
              <LivingHome />
              <SoundScape />
              <RadioMesh />
            </>
          ) : viewMode === 'twin' ? (
            <Suspense fallback={
              <div className="absolute inset-0 flex items-center justify-center bg-[color:var(--bg)]">
                <div className="w-12 h-12 rounded-full border-2 border-[color:var(--border)] border-t-[color:var(--accent)] animate-spin" />
              </div>
            }>
              <DigitalTwinView />
            </Suspense>
          ) : (
            <Suspense fallback={
              <div className="absolute inset-0 flex items-center justify-center bg-[color:var(--bg)]">
                <div className="w-12 h-12 rounded-full border-2 border-[color:var(--border)] border-t-[color:var(--accent)] animate-spin" />
              </div>
            }>
              <ThreeDView embedded />
            </Suspense>
          )}
          {/* Edge affordances when a rail is collapsed */}
          {!leftRailOpen && (
            <RailReopenTab side="left" onClick={toggleLeftRail} label="Bibliothek einblenden" className="hidden lg:flex" />
          )}
          {!rightRailOpen && (
            <RailReopenTab side="right" onClick={toggleRightRail} label="Inspector einblenden" className="hidden xl:flex" />
          )}
        </div>

        {/* RIGHT RAIL — inspector (collapsible, desktop xl+) */}
        <div className="hidden xl:flex">
          <WorkspaceRail
            side="right"
            open={rightRailOpen}
            onToggle={toggleRightRail}
            title="Inspector"
            width="var(--inspector-width)"
          >
            <InspectorPanel />
          </WorkspaceRail>
        </div>
      </div>

      <MobileNav />

      {/* Mobile bottom sheet */}
      {mobilePanel && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/60 animate-fade-in"
          onClick={() => openMobilePanel(null)}
        >
          <div
            className="absolute inset-x-0 bottom-0 max-h-[80vh] surface rounded-t-2xl overflow-hidden animate-slide-up safe-bottom"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 70px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3 border-b border-[color:var(--border)]">
              <div className="font-display text-base font-semibold capitalize">{panelLabel(mobilePanel)}</div>
              <button onClick={() => openMobilePanel(null)} className="btn btn-ghost btn-icon touch-target">
                <X size={20} />
              </button>
            </div>
            <div className="max-h-[65vh] overflow-y-auto omega-scroll">
              {mobilePanel === 'library' && (
                <div className="h-[60vh]"><LibraryPanel /></div>
              )}
              {mobilePanel === 'modes' && <div className="p-3"><ModesPanel /></div>}
              {mobilePanel === 'layers' && <div className="p-3"><LayerPanel /></div>}
              {mobilePanel === 'properties' && <div className="p-3"><PropertyPanel /></div>}
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {exportOpen && <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />}
        {shareOpen && <ShareDialog open={shareOpen} onClose={() => setShareOpen(false)} planRowId={planRowId} />}
        {devicesOpen && <DeviceInspector onClose={() => setDevicesOpen(false)} />}
        {connectorsOpen && <ConnectorManager onClose={() => setConnectorsOpen(false)} />}
        {vacuumOpen && (
          <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c0d10]"><div className="w-12 h-12 rounded-full border-2 border-[color:var(--border)] border-t-[color:var(--accent)] animate-spin" /></div>}>
            <VacuumRobotView onClose={() => setVacuumOpen(false)} />
          </Suspense>
        )}
      </Suspense>
    </div>
  )
}

function panelLabel(p: string): string {
  switch (p) {
    case 'library':    return 'Bibliothek'
    case 'modes':      return 'Omega-Modi'
    case 'layers':     return 'Ebenen'
    case 'properties': return 'Eigenschaften'
    default:           return p
  }
}
