import { Link } from 'react-router-dom'
import { useAuthStore } from '@/store/useAuthStore'
import { useTier } from '@/hooks/useTier'

export function AccountLink({ header = false, className }: { header?: boolean; className?: string }) {
  const signedIn = useAuthStore(s => !!s.user || s.localAdmin)
  const { admin } = useTier()
  const label = admin ? 'Admin' : signedIn ? 'Profil' : 'Anmelden'
  return <Link className={header ? 'oa-login' : className} to={signedIn ? '/app/profil' : '/login'}>
    {label}
    {header && <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M3 21h5V10l4-5 4 5v11h5M5 10l7-8 7 8M11 21v-6h3v6" />
    </svg>}
  </Link>
}
