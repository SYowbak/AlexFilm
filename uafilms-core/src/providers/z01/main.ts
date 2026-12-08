import type { Provider, ProviderGetOptions, ProviderSearchOptions } from '../../types/provider.js'
import type { ProviderResult, SearchResult } from '../../types/media.js'
import { searchZ01 } from './search.js'
import { getZ01Streams } from './get.js'

export class Z01Provider implements Provider {
  readonly name = 'z01'
  readonly cdns = ['z01'] as const

  async search(query: string, options?: ProviderSearchOptions): Promise<SearchResult[]> {
    return searchZ01(query, options)
  }

  async get(target: SearchResult | string, options?: ProviderGetOptions): Promise<ProviderResult | null> {
    return getZ01Streams(target, options)
  }
}

export const z01Provider = new Z01Provider()
export { Z01Provider }