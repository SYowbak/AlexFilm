import { getHtml } from '../../../utils/http.js'
import { runWithProvider } from '../../../utils/proxyManager.js'
import { Z01_BASE_URL, Z01_PLAYER_PATH, Z01_TIMEOUT_MS, Z01_USER_AGENT } from './config.js'
import type { Z01PlayerResponse } from './types.js'
import type { ProviderResult, SearchResult } from '../../types/media.js'
import type { ProviderGetOptions } from '../../types/provider.js'

export async function getZ01Streams(
  target: SearchResult | string,
  options?: ProviderGetOptions
): Promise<ProviderResult | null> {
  const id = typeof target === 'string' ? target : target.id
  const type = (options as any)?.type === 'tv' ? 'series' : 'movie'
  const season = (options as any)?.season
  const episode = (options as any)?.episode

  return runWithProvider('z01', async () => {
    try {
      const url = new URL(Z01_BASE_URL + Z01_PLAYER_PATH)
      url.searchParams.set('id', id)
      url.searchParams.set('type', type === 'series' ? 'tv' : 'movie')
      if (type === 'series') {
        url.searchParams.set('season', String(season || 1))
        url.searchParams.set('episode', String(episode || 1))
      }

      const html = await getHtml(url.toString(), {
        signal: options?.signal,
        timeout: Z01_TIMEOUT_MS,
        headers: { 'User-Agent': Z01_USER_AGENT },
      })

      // Try parsing as JSON first
      let data: Z01PlayerResponse
      try {
        data = JSON.parse(html)
      } catch {
        // If not JSON, return empty result
        return { provider: 'z01', type: type === 'series' ? 'tv' : 'movie', sources: [] }
      }

      const sources = data.streams?.map((stream) => ({
        title: stream.quality || 'Auto',
        url: stream.url,
        mime: stream.mime || 'application/x-mpegURL',
        quality: stream.quality,
        headers: stream.headers,
      })) || []

      return {
        provider: 'z01',
        type: type === 'series' ? 'tv' : 'movie',
        sources,
      }
    } catch {
      return { provider: 'z01', type: type === 'series' ? 'tv' : 'movie', sources: [] }
    }
  })
}