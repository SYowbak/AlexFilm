/**
 * Чиста логіка керування плеєром — винесена з LampaPlayer.vue,
 * щоб її можна було покрити тестами без браузера й Vue.
 *
 * Тут немає ні DOM, ні Vue, ні побічних ефектів: лише рішення
 * «чи обробляти клавішу», обчислення перемотки, швидкості та
 * нормалізація доріжок озвучки з hls.js.
 */

/** Шкала швидкостей відтворення (нативний video.playbackRate). */
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]

/**
 * Гучність з localStorage.
 *
 * УВАГА: localStorage.getItem() повертає null для відсутнього ключа,
 * а Number(null) === 0 — без явної перевірки кожен новий користувач
 * отримував би беззвучне відтворення замість типових 85%.
 */
export function normalizeStoredVolume(raw, fallback = 0.85) {
  if (raw === null || raw === undefined || raw === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback
}

const INTERACTIVE_SELECTOR = 'button, a[href], input, select, textarea, [contenteditable="true"], [role="button"]'

/**
 * Чи є ціль події інтерактивним елементом.
 *
 * Пробіл/Enter на сфокусованій кнопці вже викликає її нативний click.
 * Якщо window-обробник ще й перемикає play/pause — виходить подвійний
 * toggle (button click + keydown), і відео щойно запустившись знову стає на паузу.
 *
 * Працює і з DOM-вузлами (closest), і з простими об'єктами в тестах.
 */
export function isInteractiveTarget(target) {
  if (!target || typeof target !== 'object') return false
  if (typeof target.closest === 'function') {
    return !!target.closest(INTERACTIVE_SELECTOR)
  }
  let node = target
  while (node) {
    const tag = String(node.tagName || '').toUpperCase()
    if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true
    if (node.isContentEditable === true || node.role === 'button') return true
    node = node.parentElement
  }
  return false
}

// Клавіші, які керують саме відтворенням HLS-потоку.
const PLAYBACK_KEYS = new Set([
  ' ', 'k', 'K', 'j', 'J', 'l', 'L',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'm', 'M', '[', ']',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  'MediaPlayPause', 'MediaRewind', 'MediaFastForward',
])

/**
 * Чи маємо обробляти цю подію клавіші як команду плеєра.
 *
 * @param {{key?: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, target?: unknown}} event
 * @param {{hasStarted: boolean, isHlsMode: boolean, menuOpen: boolean}} state
 */
export function shouldHandlePlayerKey(event, state = {}) {
  if (!state.hasStarted) return false
  const key = event?.key
  if (!key || event.ctrlKey || event.metaKey || event.altKey) return false

  // Escape має працювати НАВІТЬ коли фокус на кнопці, яка відкрила меню
  // (інакше advertised «Esc — закрити меню» не працював би). З закритим
  // меню подію лишаємо браузеру — зокрема для виходу з повного екрану.
  if (key === 'Escape') return state.menuOpen === true
  if (isInteractiveTarget(event?.target)) return false

  // Поки меню відкрите, стрілки мають лишатися в меню, а не смикати таймлайн.
  if (state.menuOpen) return false

  // Повний екран працює в обох режимах (і з HLS, і поверх iframe).
  if (key === 'f' || key === 'F') return true

  // В iframe-режимі наш <video> порожній: будь-яка «перемотка» або гучність
  // з OSD була б брехнею. Керування лишаємо самому embed'у.
  if (!state.isHlsMode) return false

  return PLAYBACK_KEYS.has(key)
}

/**
 * Безпечна перемотка: результат завжди скінченний і не виходить за [0, duration].
 * Якщо тривалість ще не відома (нативний HLS / до loadedmetadata) — обмежуємо лише нулем.
 */
export function clampSeek(currentTime, delta, duration) {
  const cur = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0
  const step = Number.isFinite(delta) ? delta : 0
  const dur = Number.isFinite(duration) && duration > 0 ? duration : null
  const target = cur + step
  if (dur !== null) return Math.min(dur, Math.max(0, target))
  return Math.max(0, target)
}

/** Наступна швидкість відтворення. Невідоме поточне значення = 1×. */
export function nextPlaybackRate(currentRate, direction) {
  const current = Number(currentRate)
  const idx = PLAYBACK_RATES.includes(current) ? PLAYBACK_RATES.indexOf(current) : PLAYBACK_RATES.indexOf(1)
  const next = Math.max(0, Math.min(PLAYBACK_RATES.length - 1, idx + (direction >= 0 ? 1 : -1)))
  return PLAYBACK_RATES[next]
}

/**
 * Доріжки озвучки з hls.js (audioTracks).
 *
 * hls.js задає/читає поточну доріжку за ІНДЕКСОМ в масиві (hls.audioTrack),
 * тому id = i — це напряму значення для призначення. Назва доріжки може
 * бути порожньою — тоді беремо lang або «Доріжка N».
 */
export function normalizeAudioTracks(tracks) {
  if (!Array.isArray(tracks)) return []
  return tracks.map((track, i) => {
    const name = String(track?.name || '').trim()
    const lang = String(track?.lang || '').trim()
    return {
      id: i,
      label: name || lang || `Доріжка ${i + 1}`,
      lang,
    }
  })
}

/**
 * Джерела з GET /api/stream/resolve: лише підписані relay-URL /api/hls.
 * Сирі upstream-URL у браузер не потрапляють — їх відсікає ще сервер.
 *
 * buildHlsProxyUrl() на сервері додає origin, тож реальна відповідь містить
 * АБСОЛЮТНИЙ same-origin URL. Відносна форма '/api/hls?...' теж підтримується.
 * Перевірку origins/підпису/allow-list остаточно робить isAllowedHlsUrl у плеєрі.
 */
export function normalizeResolvedSources(payload) {
  if (!payload || !Array.isArray(payload.sources)) return []
  return payload.sources.filter(s => {
    if (!s || typeof s.id !== 'string' || typeof s.label !== 'string' || typeof s.hlsUrl !== 'string') return false
    if (s.hlsUrl.startsWith('/api/hls?')) return true
    try {
      const url = new URL(s.hlsUrl)
      return url.pathname === '/api/hls'
        && !!url.searchParams.get('url')
        && !!url.searchParams.get('sig')
    } catch (_) {
      return false
    }
  }).map(s => ({
    id: s.id,
    label: s.label,
    hlsUrl: s.hlsUrl,
    quality: typeof s.quality === 'string' ? s.quality : '',
    audioTracks: Array.isArray(s.audioTracks) ? s.audioTracks : [],
  }))
}
