import { lazy, Suspense, useState } from 'react'
import type { Floor } from '@/types'
import { computeRoboSim } from './compute'
import { DemoStudio } from './RobotStudio'

const Detail = lazy(() => import('./RoboMapView').then(m => ({ default: m.RoboMapView })))

interface Props {
  floor: Floor
  ownPlan: Floor | null
  title: string
  onClose: () => void
  initial?: 'overview' | 'detail' | 'live'
}

/** Share the editor's in-memory floor without opening a new tab or saving a draft. */
export function RobotWorkspace({ initial = 'overview', onClose, ...plan }: Props) {
  const [mode, setMode] = useState<'overview' | 'detail' | 'connect' | 'live'>(initial)
  if (mode === 'overview') return <DemoStudio floor={plan.floor} title={plan.title}
    onSwitch={() => setMode('connect')} onDetails={() => setMode('detail')} onClose={onClose}/>
  const back = () => setMode('overview')
  return <Suspense fallback={<main className="rs-studio"><div className="rs-empty" role="status">Roboteransicht wird geladen …</div></main>}>
    <Detail {...plan} compute={computeRoboSim} live={mode !== 'detail'} setupFirst={mode === 'connect'}
      onOverview={back} onClose={mode === 'live' ? onClose : back}/>
  </Suspense>
}
