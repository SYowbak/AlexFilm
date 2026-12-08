import { getHtml } from '../../../utils/http.js'
import { runWithProvider } from '../../../utils/proxyManager.js'
import { Z01_BASE_URL, Z01_SEARCH_PATH, Z01_TIMEOUT_MS, Z01_USER_AGENT } from './config.js'
import type { Z01SearchResult } from './types.js'
import type { SearchResult } from '../../types/media.js'
import type { ProviderSearchOptions } from '../../types/provider.js'

export async function searchZ01(
  query: string,
  options?: ProviderSearchOptions
): Promise<SearchResult[]> {
  const cleanQuery = query.trim()
  if (!cleanQuery) return []

  return runWithProvider('z01', async () => {
    try {
      const url = new URL(Z01_BASE_URL + Z01_SEARCH_PATH)
      url.searchParams.set('q', cleanQuery)
      url.searchParams.set('type', options?.type === 'tv' ? 'tv' : 'movie')
      if (options?.year) {
        url.searchParams.set('year', String(options.year))
      }

      const html = await getHtml(url.toString(), {
        signal: options?.signal,
        timeout: Z01_TIMEOUT_MS,
        headers: { 'User-Agent': Z01_USER_AGENT },
      })

      // Try parsing as JSON first
      let data: Z01SearchResult[]
      try {
        data = JSON.parse(html)
      } catch {
        // If not JSON, return empty array (HTML parsing not implemented yet)
        return []
      }

      if (!Array.isArray(data)) return []

      return data.map((item) => ({
        id: item.id,
        title: item.title,
        originalTitle: item.original_title,
        year: item.year,
        type: item.type === 'series' ? 'tv' : 'movie',
        url: `${Z01_BASE_URL}/media/${item.id}`,
        poster: item.poster,
        details: {
          kinopoisk_id: item.kinopoisk_id,
          imdb_id: item.imdb_id,
        },
      }))
    } catch {
      return []
    }
  })
}