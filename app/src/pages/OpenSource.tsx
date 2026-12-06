import { AccountLink } from '@/components/auth/AccountLink'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

type LicenseRow = { name: string; license: string; modified: boolean }

const COMPONENTS: LicenseRow[] = [
  { name: 'Charts', license: 'Apache v2.0', modified: false },
  { name: 'CocoaAsyncSocket', license: 'BSD License', modified: false },
  { name: 'DACircularProgress', license: 'MIT Licensed', modified: false },
  { name: 'dsBridge', license: 'MIT Licensed', modified: false },
  { name: 'EZAudio', license: 'MIT Licensed', modified: true },
  { name: 'FLAnimatedImage', license: 'MIT Licensed', modified: false },
  { name: 'HMSegmentedControl', license: 'MIT Licensed', modified: true },
  { name: 'IQKeyboardManager', license: 'MIT Licensed', modified: false },
  { name: 'KSCrash', license: 'MIT Licensed', modified: true },
  { name: 'libextobjc', license: 'MIT Licensed', modified: false },
  { name: 'lottie-ios', license: 'Apache v2.0', modified: false },
  { name: 'Masonry', license: 'MIT Licensed', modified: false },
  { name: 'MBProgressHUD', license: 'MIT Licensed', modified: true },
  { name: 'MJRefresh', license: 'MIT Licensed', modified: false },
  { name: 'MMKV', license: 'BSD 3-Clause License', modified: false },
  { name: 'MQTTClient', license: 'EPL-1.0', modified: false },
  { name: 'OpenSSL-Universal', license: 'Apache v2.0', modified: false },
  { name: 'Reachability', license: 'BSD 2-Clause License', modified: false },
  { name: 'SSZipArchive', license: 'MIT Licensed', modified: false },
  { name: 'UICKeyChainStore', license: 'MIT Licensed', modified: false },
  { name: 'YYModel', license: 'MIT Licensed', modified: false },
  { name: 'TZImagePickerController', license: 'MIT Licensed', modified: false },
  { name: 'react-native', license: 'MIT Licensed', modified: true },
  { name: 'FFMPeg', license: 'LGPLv2.1', modified: false },
  { name: 'Manrope (Font)', license: 'Open Font License', modified: false },
  { name: 'libwebp', license: 'BSD License', modified: false },
  { name: 'mbedtls', license: 'Apache 2.0', modified: false },
  { name: 'libuv', license: 'MIT License', modified: false },
  { name: 'libsrtp', license: 'License', modified: false },
  { name: 'cjson', license: 'MIT License', modified: false },
  { name: 'kcp', license: 'MIT License', modified: false },
  { name: 'curl', license: 'License', modified: false },
  { name: 'rapidjson', license: 'MIT License', modified: false },
  { name: 'opencv', license: '3-clause BSD License', modified: false },
  { name: 'openH264', license: 'BSD 2', modified: false },
  { name: 'webrtc', license: 'Attribution 4.0 International (CC BY 4.0)', modified: true },
  { name: 'SQLCipher', license: 'MIT Licensed', modified: false },
  { name: 'opus', license: 'BSD', modified: false },
  { name: 'sbc', license: 'LGPLv2.1', modified: false },
  { name: 'SocketRocket', license: 'BSD License', modified: false },
  { name: 'Protobuf', license: 'Google Inc', modified: false },
  { name: 'spdlog', license: 'MIT', modified: false },
  { name: 'ncnn', license: 'BSD 3-Clause License', modified: false },
  { name: 'Firebase', license: 'Apache 2.0', modified: false },
  { name: 'LAME', license: 'LGPLv2.0', modified: false },
  { name: 'TensorFlowLiteC', license: 'Apache 2.0', modified: false },
  { name: 'TensorFlowLiteTaskVision', license: 'Apache 2.0', modified: false },
]

const SPDX: Record<string, string> = {
  'Apache v2.0': 'Apache-2.0',
  'Apache 2.0': 'Apache-2.0',
  'MIT Licensed': 'MIT',
  'MIT License': 'MIT',
  MIT: 'MIT',
  'BSD 3-Clause License': 'BSD-3-Clause',
  '3-clause BSD License': 'BSD-3-Clause',
  'BSD 2-Clause License': 'BSD-2-Clause',
  'BSD 2': 'BSD-2-Clause',
  'EPL-1.0': 'EPL-1.0',
  'Attribution 4.0 International (CC BY 4.0)': 'CC-BY-4.0',
}

function LicenseText({ value }: { value: string }) {
  const id = SPDX[value]
  if (!id) return <>{value}</>
  return (
    <a href={`https://spdx.org/licenses/${id}.html`} target="_blank" rel="noreferrer" className="text-[color:var(--accent)] underline underline-offset-2">
      {value}
    </a>
  )
}

export function OpenSourcePage() {
  return (
    <div className="omega-noise omega-scroll h-screen overflow-y-auto">
      <header className="flex h-14 items-center gap-3 border-b border-[color:var(--border)] bg-[color:var(--bg)] px-4 safe-top">
        <Link to="/" className="btn btn-ghost btn-icon" aria-label="Zurück zum Start"><ArrowLeft size={16} /></Link>
        <div className="font-display text-lg">OMEGA Atelier</div>
        <AccountLink className="btn btn-ghost btn-sm ml-auto" />
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-5 py-10">
        <div className="space-y-2">
          <h1 className="font-display text-3xl">Open-Source-Komponenten</h1>
          <p className="text-sm text-[color:var(--muted)]">Lizenzübersicht zu Komponenten der Philips/Versuni-App nach der bereitgestellten Herstellerübersicht.</p>
        </div>
        <div className="surface space-y-3 p-4 text-sm leading-relaxed text-[color:var(--muted)]">
          <p>Diese Übersicht wurde aus der bereitgestellten Philips/Versuni-Lizenzliste übernommen. Sie ist keine geprüfte Abhängigkeitsliste von OMEGA Atelier. Die Angaben „Geändert“ werden unverändert wiedergegeben.</p>
          <p>Unterstrichene Lizenznamen öffnen den passenden Lizenztext bei SPDX. Wo die Übersicht nur „BSD“, „License“ oder eine Organisation nennt, bleibt der Eintrag unverlinkt, weil daraus keine eindeutige Lizenzfassung hervorgeht.</p>
        </div>
        <div className="surface overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-left text-sm">
            <thead className="bg-[color:var(--surface-2)] text-[color:var(--fg)]">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Name</th>
                <th scope="col" className="px-4 py-3 font-medium">Lizenz</th>
                <th scope="col" className="px-4 py-3 text-center font-medium">Geändert</th>
              </tr>
            </thead>
            <tbody>
              {COMPONENTS.map((component, index) => (
                <tr key={component.name} className={index % 2 ? 'bg-[color:var(--surface-2)]/45' : ''}>
                  <th scope="row" className="px-4 py-3 font-normal text-[color:var(--fg)]">{component.name}</th>
                  <td className="px-4 py-3 text-[color:var(--muted)]"><LicenseText value={component.license} /></td>
                  <td className="px-4 py-3 text-center text-[color:var(--muted)]">{component.modified ? 'Ja' : 'Nein'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="border-t border-[color:var(--border)] pt-6 text-center text-xs text-[color:var(--muted)]">
          <span>© {new Date().getFullYear()} OMEGA Atelier</span>
          <span className="mx-3">·</span>
          <Link to="/impressum" className="text-[color:var(--accent)] hover:underline">Impressum</Link>
        </footer>
      </main>
    </div>
  )
}
