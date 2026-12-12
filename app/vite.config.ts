import { privatePreview } from './server/privatePreview'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'node:path'
import fs from 'node:fs'
import { execSync } from 'node:child_process'
import { MODELS } from './src/assets/modelRegistry'

// Only advertise known, installed public GLBs. A source checkout without the
// optional media uses the built-in meshes without requesting the SPA's HTML.
const modelFiles = [
  ...Object.values(MODELS).map(model => model.file),
  ...['amsterdam', 'paris', 'dresden'].flatMap(city => [`city/${city}`, `city/${city}-2k`]),
].filter(file => fs.existsSync(path.resolve(__dirname, 'public', 'models', file + '.glb')))

/**
 * Stadtkulissen (public/models/city) stammen aus 3D Warehouse — Weitergabe
 * ungeklärt (docs/ASSET-HERKUNFT.md). Ein Produktions-Build enthält sie nur mit
 * `VITE_CITY_SCENES=1`; passend dazu blendet `src/components/3d/cities.ts` die
 * Stadtwahl aus. Der Dev-Server ist nicht betroffen.
 */
function omitCityScenes(): Plugin {
  let outDir = 'dist'
  return {
    name: 'omega-omit-city-scenes',
    apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir) },
    closeBundle() {
      // Bilder des Landing-Labors (/lab/landing, nur Dev) gehören nicht ins Produkt.
      fs.rmSync(path.join(outDir, 'marketing', 'lab'), { recursive: true, force: true })
      // Private Wohnungsdateien (z. B. public/wohnung-roboter.html) nie mit ausliefern (Claude, Runde 12).
      for (const f of fs.readdirSync(outDir)) if (/^wohnung/i.test(f)) fs.rmSync(path.join(outDir, f), { recursive: true, force: true })
      const leak = (dir: string): string | null => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, e.name)
          if (e.isDirectory()) { if (!['models', 'textures', 'katalog', 'fonts', 'vendor'].includes(e.name)) { const r = leak(p); if (r) return r } continue }
          if (!/\.(html|js|json|webmanifest)$/.test(e.name) || fs.statSync(p).size > 8e6) continue
          const s = fs.readFileSync(p, 'utf8')
          if (s.includes('"locationNote"') || s.includes('"roboLayout":"wohnung"') || s.includes('Nicos Wohnung')) return p
        }
        return null
      }
      const hit = leak(outDir)
      if (hit) throw new Error(`Private Wohnungsdaten im Build: ${path.relative(outDir, hit)}`)
      if (process.env.VITE_CITY_SCENES === '1') return
      fs.rmSync(path.join(outDir, 'models', 'city'), { recursive: true, force: true })
    },
  }
}

/**
 * Kurzer Commit-Hash, damit ein Build eindeutig zuordenbar ist.
 * `OMEGA_COMMIT` hat Vorrang, damit auch ein Build außerhalb des Repos
 * (oder in einer CI ohne Git-Historie) einen sinnvollen Stempel bekommt.
 */
function gitCommit(): string {
  if (process.env.OMEGA_COMMIT) return process.env.OMEGA_COMMIT
  try { return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() } catch { return 'unknown' }
}

export default defineConfig({
  define: {
    __OMEGA_MODELS__: JSON.stringify(modelFiles),
    __HAS_PROMO__: ['mp4', 'webm'].some(ext => fs.existsSync(path.resolve(__dirname, 'public', 'omega-promo.' + ext))),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')),
    __BUILD_COMMIT__: JSON.stringify(gitCommit()),
    // Vercel-Analytics nur auf Vercel (dort setzt der Build VERCEL=1). Auf Cloudflare Pages gäbe es
    // nur 404 für /_vercel/… bei jedem Seitenaufruf (Claude, Runde 8).
    __ON_VERCEL__: JSON.stringify(process.env.VERCEL === '1'),
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  plugins: [
    privatePreview(),
    react(),
    omitCityScenes(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'OMEGA Atelier 2.0',
        short_name: 'OMEGA',
        start_url: '/',
        display: 'standalone',
        background_color: '#070810',
        lang: 'de',
        scope: '/',
        description:
          'Architekturideen sichtbar machen — Grundrissplanung, räumliche Konzepte und moderne Visualisierung',
        theme_color: '#070810',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        categories: ['productivity', 'lifestyle', 'utilities'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Ship-shape precache: code + shell + icons only. The heavy media
        // (GLB models, PBR textures, promo video) stays out of the precache and
        // is served with long-lived HTTP caching by vercel.json instead.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // Architectural concept imagery loads on demand, not during PWA installation.
        globIgnores: ['marketing/**'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        /**
         * Ohne `clientsClaim` übernimmt der neue Service Worker die bereits
         * offene Seite **nicht**. Er aktiviert sich zwar sofort — das setzt
         * `registerType: 'autoUpdate'` über `skipWaiting` —, steuert danach
         * aber weiterhin nur neu geöffnete Clients. Ergebnis: nach jedem
         * Deploy brauchte es zwei Reloads, und der erste zeigte den alten
         * Stand.
         *
         * Das hat echten Schaden angerichtet: ein längst ausgelieferter Fix
         * galt zweimal als „immer noch kaputt", weil im Browser noch das alte
         * Bündel lief. Zusammen mit dem Reload auf `controllerchange` in
         * `main.tsx` ist ein Deploy jetzt nach einem Reload wirklich da.
         */
        clientsClaim: true,
        navigateFallbackDenylist: [/^\/api\//, /^\/wohnung(?:[/?]|$)/, /^\/__local\//],
        // Nachgemessen (Claude, Runde 8): ohne diese Zeile erzeugt der Build nur den
        // „SKIP_WAITING"-Nachrichtenweg — `registerSW.js` sendet die Nachricht aber nie, und der
        // neue Service Worker wartete, bis alle Tabs zu waren (Deploy erst nach Tab-Schließen sichtbar).
        skipWaiting: true,
        // Schriften liegen seit Runde 8 lokal unter /fonts (P1-4) — keine Google-Fonts-Regeln mehr.
      },
    }),
  ],
  build: {
    sourcemap: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          router: ['react-router-dom'],
          three: ['three'],
          state: ['zustand'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
})
