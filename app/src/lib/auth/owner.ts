// Compared after email confirmation; only the account fingerprint ships in the browser.
const ownerFingerprint = '09e3b73da526707a9f054255fe9b47a12a2409e268851124d782dff28726dedb'

export async function matchesOwner(user?: { email?: string; email_confirmed_at?: string | null } | null) {
  if (!user?.email_confirmed_at || !user.email) return false
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user.email.trim().toLowerCase()))
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('') === ownerFingerprint
}
