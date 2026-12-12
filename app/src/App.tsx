import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { StartScreen } from '@/components/ui/StartScreen'
import { AuthGate } from '@/components/auth/AuthGate'
import { ToastViewport } from '@/components/ui/Toast'
import { CommandPalette } from '@/components/ui/CommandPalette'
import { KeyboardHelp } from '@/components/ui/KeyboardHelp'
import { RouteFallback } from '@/components/ui/RouteFallback'
import { ensureAuthInit } from '@/store/useAuthStore'
import { useUIStore } from '@/store/useUIStore'
import { AmbientScene } from '@/components/ui/AmbientScene'
import { InsightsDialog } from '@/components/insights/InsightsDialog'
import { ComposerWizard } from '@/components/composer/ComposerWizard'
import { OmegaSideBubble } from '@/components/assistant/OmegaSideBubble'
import type { CleaningChain, FloorplanMutation } from '@/services/universalIntentRouter'

// Keep the existing store and robot client out of the eager route bundle.
const planOmegaIntent = async (input: string) => (await import('@/services/omegaAssistantActions')).planAssistantIntent(input)
const executeOmegaCleaning = async (chain: CleaningChain, confirmedFloor: boolean) =>
  (await import('@/services/omegaAssistantActions')).executeCleaningChain(chain, confirmedFloor)
const applyOmegaMutation = async (mutation: FloorplanMutation) =>
  (await import('@/services/omegaAssistantActions')).applyFloorplanMutation(mutation)

/**
 * Lazily-loaded routes. Each becomes its own chunk, so the heavy Editor (and
 * its canvas/dialog dependencies) no longer ships in the initial bundle for
 * users landing on Start / Login / Plans. The pages use named exports, hence
 * the `default` re-map required by `React.lazy`.
 *
 * StartScreen stays eager: it is the "/" landing route and must paint without
 * an extra round-trip.
 */
const LandingPage = lazy(() => import('@/pages/Landing').then((m) => ({ default: m.LandingPage })))
const FunctionsPage = lazy(() => import('@/pages/MarketingPages').then((m) => ({ default: m.FunctionsPage })))
const ExamplesPage = lazy(() => import('@/pages/MarketingPages').then((m) => ({ default: m.ExamplesPage })))
const ResourcesPage = lazy(() => import('@/pages/MarketingPages').then((m) => ({ default: m.ResourcesPage })))
const ResourceArticlePage = lazy(() => import('@/pages/MarketingPages').then((m) => ({ default: m.ResourceArticlePage })))
const PricingPage = lazy(() => import('@/pages/MarketingPages').then((m) => ({ default: m.PricingPage })))
const AboutPage = lazy(() => import('@/pages/MarketingPages').then((m) => ({ default: m.AboutPage })))
const ContactPage = lazy(() => import('@/pages/MarketingPages').then((m) => ({ default: m.ContactPage })))
const LoginPage = lazy(() => import('@/pages/Login').then((m) => ({ default: m.LoginPage })))
const PasswordRecoveryPage = lazy(() => import('@/pages/PasswordRecovery').then(m => ({ default: m.PasswordRecoveryPage })))
const PlansPage = lazy(() => import('@/pages/Plans').then((m) => ({ default: m.PlansPage })))
const EditorPage = lazy(() => import('@/pages/Editor').then((m) => ({ default: m.EditorPage })))
const SettingsPage = lazy(() => import('@/pages/Settings').then((m) => ({ default: m.SettingsPage })))
const AtelierShell = lazy(() => import('@/atelier/Shell'))
function AppRedirect({to}:{to:string}) {
  const {search,hash} = useLocation()
  return <Navigate replace to={to+search+hash}/>
}
const RobotPage = lazy(() => import('@/pages/Robot').then((m) => ({ default: m.RobotPage })))
const SaugroboterPage = lazy(() => import('@/pages/Saugroboter').then((m) => ({ default: m.SaugroboterPage })))
const ImpressumPage = lazy(() => import('@/pages/Legal').then((m) => ({ default: m.ImpressumPage })))
const DatenschutzPage = lazy(() => import('@/pages/Legal').then((m) => ({ default: m.DatenschutzPage })))
const AGBPage = lazy(() => import('@/pages/Legal').then((m) => ({ default: m.AGBPage })))
const OpenSourcePage = lazy(() => import('@/pages/OpenSource').then((m) => ({ default: m.OpenSourcePage })))

// Landing-Labor (EPIC L): drei Hero-Richtungen zur Auswahl — nur im Dev-Server.
const LandingLab = import.meta.env.DEV ? lazy(() => import('@/pages/LandingLab')) : null
// Katalog-Fotostudio (EPIC E4): rendert die Möbel-Vorschaubilder aus der Engine — nur im Dev-Server.
const CatalogStudio = import.meta.env.DEV ? lazy(() => import('@/pages/CatalogStudio')) : null

// Image-Blaster-3D studio: heavy (three.js exporters, R3F preview) and only
// loaded on first open — mounted globally so it works from every page.
const ImageBlasterStudio = lazy(() =>
  import('@/features/imageBlaster/ImageBlasterStudio').then((m) => ({ default: m.ImageBlasterStudio })),
)

/**
 * The ambient background belongs to the app surfaces, not the landing page —
 * the public page stays deliberately still, so no permanent motion runs there.
 */
function RouteAmbient() {
  const { pathname } = useLocation()
  if (pathname.startsWith('/app') || pathname.startsWith('/plan/') || pathname.startsWith('/lab/') || ['/', '/login', '/funktionen', '/beispiele', '/ressourcen', '/preise', '/ueber-uns', '/kontakt', '/saugroboter'].includes(pathname) || pathname.startsWith('/ressourcen/')) return null
  return <AmbientScene />
}

// Planning actions belong beside the workspace, never on a public sales page.
function WorkspaceAssistant() {
  const { pathname } = useLocation()
  if (!/^\/(app|plan|saugroboter|robot|konfigurator|settings)(\/|$)/.test(pathname)) return null
  return (
    <OmegaSideBubble
      onPlanIntent={planOmegaIntent}
      onExecuteCleaningChain={executeOmegaCleaning}
      onApplyFloorplanMutation={applyOmegaMutation}
    />
  )
}

/**
 * Application root. Mounts routes, auth initialisation, global toast viewport.
 */
export default function App() {
  useEffect(() => { ensureAuthInit() }, [])
  const blasterOpen = useUIStore((s) => s.blasterOpen)
  const setBlasterOpen = useUIStore((s) => s.setBlasterOpen)

  return (
    <>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <RouteAmbient />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/funktionen" element={<FunctionsPage />} />
          <Route path="/beispiele" element={<ExamplesPage />} />
          <Route path="/ressourcen" element={<ResourcesPage />} />
          <Route path="/ressourcen/:slug" element={<ResourceArticlePage />} />
          <Route path="/preise" element={<PricingPage />} />
          <Route path="/ueber-uns" element={<AboutPage />} />
          <Route path="/kontakt" element={<ContactPage />} />
          <Route path="/konfigurator" element={<AuthGate><PlansPage configure3D /></AuthGate>} />
          <Route path="/start" element={<StartScreen />} />
          {LandingLab && <Route path="/lab/landing" element={<LandingLab />} />}
          {CatalogStudio && <Route path="/lab/katalog" element={<CatalogStudio />} />}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/login/passwort" element={<PasswordRecoveryPage />} />
          <Route path="/impressum" element={<ImpressumPage />} />
          <Route path="/datenschutz" element={<DatenschutzPage />} />
          <Route path="/agb" element={<AGBPage />} />
          <Route path="/open-source" element={<OpenSourcePage />} />
          <Route path="/app/projektverwaltung" element={<AuthGate><PlansPage /></AuthGate>} />
          <Route path="/app/*" element={<AuthGate><AtelierShell /></AuthGate>} />
          <Route path="/plans" element={<AppRedirect to="/app/entwuerfe"/>} />
          <Route
            path="/plan/:id"
            element={
              <AuthGate>
                <EditorPage />
              </AuthGate>
            }
          />
          <Route path="/dashboard" element={<AppRedirect to="/app"/>} />
          <Route path="/saugroboter" element={<SaugroboterPage />} />
          <Route path="/wohnung" element={<Navigate replace to="/saugroboter?live&plan=wohnung&ansicht=moebel" />} />
          <Route
            path="/robot"
            element={
              <AuthGate>
                <RobotPage />
              </AuthGate>
            }
          />
          <Route
            path="/settings"
            element={
              <AuthGate>
                <SettingsPage />
              </AuthGate>
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
      <ToastViewport />
      <CommandPalette />
      <KeyboardHelp />
      <InsightsDialog />
      <ComposerWizard />
      {blasterOpen && (
        <Suspense fallback={null}>
          <ImageBlasterStudio open={blasterOpen} onClose={() => setBlasterOpen(false)} />
        </Suspense>
      )}
      <WorkspaceAssistant />
    </BrowserRouter>
    </>
  )
}
