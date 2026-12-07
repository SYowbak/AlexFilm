const MAX_CORE_SOURCES = 6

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

function coreApiUrl(origin, tmdbId, type, season, episode) {
  const id = String(tmdbId ?? '')
  if (!/^\d+$/.test(id)) return null
  const base = origin.replace(/\/+$/, '')
  if (type === 'series') {
    const s = Number(season) > 0 ? Number(season) : 1
    const e = Number(episode) > 0 ? Number(episode) : 1
    return `${base}/v1/tv/${id}/seasons/${s}/episodes/${e}?platform=web`
  }
  return `${base}/v1/movies/${id}?platform=web`
}

function normalizeCoreSources(payload, coreOrigin) {
  if (!payload || !Array.isArray(payload.sources)) return []
  return payload.sources.slice(0, MAX_CORE_SOURCES).map((source, i) => {
    let parsed
    try { parsed = new URL(source?.url || '', coreOrigin) } catch (_) { return null }
    if (!['http:', 'https:'].includes(parsed.protocol)) return null
    if (!/\.m3u8(\?|$)/i.test(parsed.pathname) && !/\/play(\.m3u8)?$/i.test(parsed.pathname)) return null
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
    }
  }).filter(Boolean).sort((a, b) => Number(b.uaPreferred) - Number(a.uaPreferred))
}

module.exports = { parseCoreOrigin, coreApiUrl, normalizeCoreSources }
