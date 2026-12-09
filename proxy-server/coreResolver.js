const MAX_CORE_SOURCES = 8

function parseCoreOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (u.username || u.password) return null
    if (u.pathname !== '/' || u.search || u.hash) return null
    return u.origin
  } catch (_) { return null }
}

function coreApiUrl(origin, tmdbId, type, season, episode, meta = {}) {
  const id = String(tmdbId ?? '')
  if (!/^\d+$/.test(id)) return null
  const base = origin.replace(/\/+$/, '')
  const params = new URLSearchParams({ platform: 'web' })
  const title = typeof meta.title === 'string' ? meta.title.trim() : ''
  const orig = typeof meta.orig === 'string' ? meta.orig.trim() : ''
  const year = Number(meta.year)
  // Назва/рік потрібні, коли в uafilms-core не заданий TMDB_TOKEN:
  // без них core не знає, що шукати, і повертає порожній список.
  if (title) params.set('title', title)
  if (orig) params.set('orig', orig)
  if (Number.isFinite(year) && year > 0) params.set('year', String(year))
  // Обмежуємо повільні провайдери на боці core, щоб плеєр не чекав хвилинами.
  // 10 с — компроміс: ashdi/hdvb встигають, а fallback-провайдери, які
  // висять до таймауту, не затримують старт відтворення надовго.
  params.set('timeout', '10000')
  if (type === 'series') {
    const s = Number(season) > 0 ? Number(season) : 1
    const e = Number(episode) > 0 ? Number(episode) : 1
    return `${base}/v1/tv/${id}/seasons/${s}/episodes/${e}?${params.toString()}`
  }
  return `${base}/v1/movies/${id}?${params.toString()}`
}

function normalizeCoreSources(payload, coreOrigin) {
  if (!payload || !Array.isArray(payload.sources)) return []
  return payload.sources.slice(0, MAX_CORE_SOURCES).map((source, i) => {
    let parsed
    try { parsed = new URL(source?.url || '', coreOrigin) } catch (_) { return null }
    if (!['http:', 'https:'].includes(parsed.protocol)) return null
    const pathname = parsed.pathname
    const isHls = /\.m3u8(\?|$)/i.test(pathname) || /\/play(\.m3u8)?$/i.test(pathname)
    // Sniplyo/moviestape віддає прогресивний MP4 через core-проксі
    // /video.mp4?url=... — це теж ad-free джерело, просто не HLS.
    const isMp4 = /\.mp4$/i.test(pathname)
    if (!isHls && !isMp4) return null
    const audioTracks = Array.isArray(source.audioTracks)
      ? source.audioTracks.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim())
      : []
    const uaIndex = audioTracks.findIndex(t => /укр|ukrain/i.test(t))
    return {
      id: `core_${source.id || i}`,
      label: `${source.provider?.name || 'Власне джерело'}${uaIndex >= 0 ? ' · Українська' : ''}`,
      upstreamUrl: parsed.href,
      quality: typeof source.quality === 'string' ? source.quality : '',
      audioTracks,
      provider: source.provider?.name || '',
      uaPreferred: uaIndex >= 0,
      type: isMp4 ? 'mp4' : 'hls',
    }
  }).filter(Boolean).sort((a, b) => Number(b.uaPreferred) - Number(a.uaPreferred))
}

module.exports = { parseCoreOrigin, coreApiUrl, normalizeCoreSources }
