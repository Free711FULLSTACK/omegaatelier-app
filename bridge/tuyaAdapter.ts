import type { HrCaps, HrState, HrVectorMap } from '../app/src/features/robomap/homerun.ts'
import { decodeTuyaMap } from './tuyaMapDecoder.ts'

export interface TuyaAdapterOptions { baseUrl?: string; token?: string; fetcher?: typeof fetch }
/** No direct Tuya writes, keys or cloud SDK: reuse the verified Python bridge. */
export class TuyaAdapter {
  private baseUrl: string
  private token?: string
  private fetcher: typeof fetch
  constructor(options: TuyaAdapterOptions = {}) {
    const url = new URL(options.baseUrl ?? 'http://127.0.0.1:8787')
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !['http:', 'https:'].includes(url.protocol) ||
        url.username || url.password || url.search || url.hash) throw new Error('TuyaAdapter requires a loopback Python bridge URL')
    this.baseUrl = url.href.replace(/\/+$/, '')
    this.token = options.token
    this.fetcher = options.fetcher ?? fetch
  }
  private async request<T>(path: string): Promise<T> {
    const response = await this.fetcher(this.baseUrl + path, {
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
      signal: AbortSignal.timeout(10_000), redirect: 'error', cache: 'no-store',
    })
    if (!response.ok) throw new Error(`Local Python bridge returned HTTP ${response.status}`)
    const raw = await response.text()
    if (raw.length > 16_000_000) throw new Error('Bridge payload exceeds size limit')
    const data = JSON.parse(raw) as { ok?: boolean }
    if (data?.ok === false) throw new Error('Local Python bridge rejected the request')
    return data as T
  }
  state = () => this.request<HrState>('/api/state')
  capabilities = () => this.request<HrCaps>('/api/capabilities')
  async map(force = false): Promise<HrVectorMap> {
    return decodeTuyaMap(await this.request<unknown>('/api/map/vector' + (force ? '?force=1' : '')))
  }
}
