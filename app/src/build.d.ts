/** Vom Build eingesetzt (siehe `define` in vite.config.ts). */
declare const __BUILD_TIME__: string
declare const __BUILD_COMMIT__: string
/** true nur bei Builds auf Vercel (VERCEL=1) — schaltet Vercel Analytics/Speed Insights ein. */
declare const __ON_VERCEL__: boolean

declare const __HAS_PROMO__: boolean
