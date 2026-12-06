import { privateSwitchBot } from '../../server/privateSwitchBot'
interface Env {
  SUPABASE_URL: string
  SUPABASE_ANON_KEY: string
  SWITCHBOT_OWNER_ID: string
  SWITCHBOT_TOKEN: string
  SWITCHBOT_SECRET: string
}

export function onRequest({ request, env }: { request: Request; env: Env }) {
  return privateSwitchBot(request, {
    authUrl: env.SUPABASE_URL, publicKey: env.SUPABASE_ANON_KEY,
    isOwner: async id => id === env.SWITCHBOT_OWNER_ID,
    credentials: async () => env.SWITCHBOT_TOKEN && env.SWITCHBOT_SECRET
      ? { token: env.SWITCHBOT_TOKEN, secret: env.SWITCHBOT_SECRET } : null,
  })
}
