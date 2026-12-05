# Ad-free Playback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove every ad-bearing iframe from AlexFilm and play films only through our own HLS player, using the existing UA resolver plus `uafilms-core` as a server-side fallback source.

**Architecture:** `proxy-server` gains `/api/stream/resolve`, which merges the current UA search with direct HLS sources from `uafilms-core`, signing all HLS targets through the existing `/api/hls` relay. `LampaPlayer.vue` becomes HLS-only: no iframe renderer, no embed fallback chain. `uafilms-core` is deployed as a second free Render service.

**Tech Stack:** Node 20+, Express (`proxy-server`), Vue 3 + Vite (`kino-app`), hls.js, Hono/TypeScript (`uafilms-core`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-05-adfree-playback-design.md`

## Global Constraints

- Never create an `<iframe>` anywhere in `kino-app/src` — including YouTube trailers.
- Every HLS URL given to the browser must be a signed same-origin `/api/hls?url=…&sig=…` URL.
- Only hosts in the server allow-list may be relayed; `UAFILMS_CORE_ORIGIN` is the sole new source of trust and must come from server env, never from a query parameter.
- Existing identity/quality gates in `/api/stream/ua` stay unchanged.
- All user-facing copy stays Ukrainian.
- Commits: Conventional Commits (`feat(stream):`, `refactor(player):`, `docs(deploy):`), one per task.

---

### Task 1: Pure core-source normalizer

**Files:**
- Create: `proxy-server/coreResolver.js`
- Test: `proxy-server/test/coreResolver.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces: `parseCoreOrigin(raw)`, `coreApiUrl(origin, tmdbId, type, season, episode)`, `normalizeCoreSources(payload, coreOrigin)` → array of `{id, label, upstreamUrl, quality, audioTracks, provider, uaPreferred}`.

- [ ] **Step 1: Write the failing tests**

```js
// proxy-server/test/coreResolver.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCoreOrigin, coreApiUrl, normalizeCoreSources } from '../coreResolver.js'

test('parseCoreOrigin приймає лише origin без шляху/credentials', () => {
  assert.equal(parseCoreOrigin('https://core.example.onrender.com'), 'https://core.example.onrender.com')
  assert.equal(parseCoreOrigin('http://localhost:3000/'), 'http://localhost:3000')
  assert.equal(parseCoreOrigin('https://u:p@core.example/x'), null)
  assert.equal(parseCoreOrigin('https://core.example/api'), null)
  assert.equal(parseCoreOrigin('ftp://core.example'), null)
  assert.equal(parseCoreOrigin(''), null)
})

test('coreApiUrl будує OMSS-шляхи для фільму та серіалу', () => {
  assert.equal(coreApiUrl('https://core.example', '603', 'movie'), 'https://core.example/v1/movies/603?platform=web')
  assert.equal(coreApiUrl('https://core.example', '603', 'series', 2, 5), 'https://core.example/v1/tv/603/seasons/2/episodes/5?platform=web')
  assert.equal(coreApiUrl('https://core.example', 'not-a-number', 'movie'), null)
})

test('normalizeCoreSources відкидає не-HLS і ставить українську доріжку першою', () => {
  const payload = { sources: [
    { id: 'en', url: '/play.m3u8?cdn=x&id=1', quality: '1080p', audioTracks: ['English'], provider: { name: 'Vidsrc' } },
    { id: 'ua', url: 'https://core.example/play.m3u8?cdn=y&id=2', quality: '720p', audioTracks: ['Українська'], provider: { name: 'Ashdi' } },
    { id: 'bad', url: 'javascript:alert(1)', audioTracks: [], provider: {} },
  ] }
  const out = normalizeCoreSources(payload, 'https://core.example')
  assert.deepEqual(out.map(s => s.id), ['core_ua', 'core_en'])
  assert.equal(out[0].uaPreferred, true)
  assert.equal(out[0].upstreamUrl, 'https://core.example/play.m3u8?cdn=y&id=2')
  assert.equal(out[1].upstreamUrl, 'https://core.example/play.m3u8?cdn=x&id=1')
})

test('normalizeCoreSources не падає на порожньому/кривому payload і обмежує список', () => {
  assert.deepEqual(normalizeCoreSources(null, 'https://core.example'), [])
  const many = Array.from({ length: 10 }, (_, i) => ({ id: String(i), url: `https://core.example/p${i}.m3u8`, audioTracks: [] }))
  assert.equal(normalizeCoreSources({ sources: many }, 'https://core.example').length, 6)
})
```

- [ ] **Step 2: Run the tests**

Run: `npm --prefix proxy-server test -- --test-name-pattern="core|normalizeCore|coreApiUrl"`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `proxy-server/coreResolver.js`**

```js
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
```

- [ ] **Step 4: Run the tests**
Run: `npm --prefix proxy-server test -- --test-name-pattern="core|normalizeCore|coreApiUrl"`
Expected: PASS.

- [ ] **Step 5: Commit**
`git add proxy-server/coreResolver.js proxy-server/test/coreResolver.test.js && git commit -m "feat(stream): normalize uafilms-core sources"`

---

### Task 2: `/api/stream/resolve` endpoint and trusted core origin

**Files:**
- Modify: `proxy-server/server.js:137` (allow-list), after line 1657 (shared UA search helper), after line 1789 (new route), line 2307 (exports)
- Test: `proxy-server/test/server.test.js` (route tests using the existing local `startTestServer`)

**Interfaces:**
- Consumes: `parseCoreOrigin`, `coreApiUrl`, `normalizeCoreSources` from Task 1; existing `searchUASerials`, `searchUafix`, `searchEneyida`, `pickBestStreamResult`, `buildHlsProxyUrl`, `requestContext`.
- Produces: `GET /api/stream/resolve` → `{ success, sources: [{id,label,hlsUrl,quality,audioTracks,provider}] }`.

- [ ] **Step 1: Add failing route tests**

```js
test('GET /api/stream/resolve без tmdbId повертає 400', async (t) => {
  const { port } = (await startTestServer(t)).address()
  const res = await fetch(`http://127.0.0.1:${port}/api/stream/resolve?type=movie`)
  assert.equal(res.status, 400)
})

test('GET /api/stream/resolve не звертається до core без UAFILMS_CORE_ORIGIN', async (t) => {
  const { port } = (await startTestServer(t)).address()
  const res = await fetch(`http://127.0.0.1:${port}/api/stream/resolve?tmdbId=603&type=movie&title=X&year=1999`)
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.ok(Array.isArray(body.sources))
})
```

- [ ] **Step 2: Run tests, confirm failure**
Run: `npm --prefix proxy-server test -- --test-name-pattern="resolve"`
Expected: FAIL — 404.

- [ ] **Step 3: Implement allow-list and shared UA search**

At the top of `server.js`:

```js
const { parseCoreOrigin, coreApiUrl, normalizeCoreSources } = require('./coreResolver.js')
const CORE_ORIGIN = process.env.UAFILMS_CORE_ORIGIN ? parseCoreOrigin(process.env.UAFILMS_CORE_ORIGIN) : null
const CORE_HOST = CORE_ORIGIN ? new URL(CORE_ORIGIN).hostname : null
const ALLOWED_EMBED_HOSTS = ['ashdi.vip', 'zetvideo.net', 'hdvbua.pro', ...(CORE_HOST ? [CORE_HOST] : [])]
```

Extract the parallel search block from the existing `/api/stream/ua` handler into:

```js
async function runUaSearch({ title, orig, year, type, signal, origin }) {
  return requestContext.run({ signal, origin }, async () => {
    const settled = await Promise.allSettled([
      searchUASerials(title, orig, year, type),
      searchUafix(title, orig, year, type),
      searchEneyida(title, orig, year, type),
    ])
    const candidates = []
    for (const s of settled) {
      if (s.status === 'fulfilled') { if (s.value) candidates.push(s.value); continue }
      const err = s.reason
      if (err && (err.name === 'AbortError' || err.type === 'aborted')) throw err
      console.warn('[Stream Search] джерело недоступне:', sanitizeLog(err?.message || String(err)))
    }
    return pickBestStreamResult(candidates)
  })
}
```

Replace the inline block in `/api/stream/ua` (lines ~1729–1758) with `const result = await runUaSearch({ title, orig, year, type, signal: controller.signal, origin: reqOrigin })`. Behaviour must stay identical.

- [ ] **Step 4: Add the resolver route**

```js
app.get('/api/stream/resolve', async (req, res) => {
  const tmdbId = typeof req.query.tmdbId === 'string' ? req.query.tmdbId.trim() : ''
  if (!/^\d+$/.test(tmdbId)) return res.status(400).json({ error: 'Потрібно вказати коректний tmdbId' })
  const type = req.query.type === 'series' ? 'series' : 'movie'
  const title = String(req.query.title || '').slice(0, MAX_TITLE_LEN)
  const orig = String(req.query.orig || '').slice(0, MAX_TITLE_LEN)
  const year = parseYear(String(req.query.year || ''))
  const reqOrigin = getReqOrigin(req)
  const sources = []
  const controller = new AbortController()
  res.on('close', () => { if (!res.writableEnded) controller.abort() })

  if (title || orig) {
    try {
      const ua = await runUaSearch({ title, orig, year: year || 0, type, signal: controller.signal, origin: reqOrigin })
      if (ua?.hlsUrl) {
        const hlsUrl = buildHlsProxyUrl(ua.hlsUrl, reqOrigin)
        if (hlsUrl) sources.push({
          id: 'ua_stream', label: ua.sourceName || 'Український дубляж', hlsUrl,
          quality: ua.qualityBadge || ua.quality || '',
          audioTracks: [ua.language || 'Українська'], provider: ua.sourceName || 'UA',
        })
      }
    } catch (err) {
      if (err?.name !== 'AbortError') console.warn('[Resolve] UA search failed:', sanitizeLog(err?.message || err))
    }
  }

  if (CORE_ORIGIN && !controller.signal.aborted) {
    const api = coreApiUrl(CORE_ORIGIN, tmdbId, type, req.query.season, req.query.episode)
    const coreController = new AbortController()
    const coreTimeout = setTimeout(() => coreController.abort(), 20000)
    controller.signal.addEventListener('abort', () => coreController.abort(), { once: true })
    try {
      const response = await fetch(api, { signal: coreController.signal, headers: { Accept: 'application/json' } })
      if (response.ok) {
        const payload = await response.json()
        for (const src of normalizeCoreSources(payload, CORE_ORIGIN)) {
          const hlsUrl = buildHlsProxyUrl(src.upstreamUrl, reqOrigin)
          if (hlsUrl) sources.push({ ...src, hlsUrl })
        }
      }
    } catch (err) {
      console.warn('[Resolve] uafilms-core недоступний:', sanitizeLog(err?.message || err))
    } finally {
      clearTimeout(coreTimeout)
    }
  }

  return res.json({ success: sources.length > 0, sources })
})
```

Add `runUaSearch` to `module.exports`.

- [ ] **Step 5: Run all proxy tests**
Run: `npm --prefix proxy-server test`
Expected: PASS (all previous tests still green; route tests pass).

- [ ] **Step 6: Commit**
`git add proxy-server/server.js proxy-server/test/server.test.js && git commit -m "feat(stream): add ad-free source resolver endpoint"`

---

### Task 3: Player loads only resolved HLS sources

**Files:**
- Modify: `kino-app/src/components/LampaPlayer.vue` (state, template source menus, `loadSource`, `changeSource`, failure handling)
- Modify: `kino-app/src/utils/config.js` (optional `VITE_UAFILMS_CORE_HOST`)
- Test: `kino-app/test/playerControls.test.js` (add `normalizeResolvedSources` helper test)

**Interfaces:**
- Consumes: `/api/stream/resolve` response from Task 2.
- Produces: `sourceList`, `currentSource`, `playSource()` used by the template.

- [ ] **Step 1: Add a pure helper and its failing test**

```js
// in kino-app/src/lib/playerControls.js
export function normalizeResolvedSources(payload) {
  if (!payload || !Array.isArray(payload.sources)) return []
  return payload.sources.filter(s =>
    s && typeof s.id === 'string' && typeof s.label === 'string' &&
    typeof s.hlsUrl === 'string' && s.hlsUrl.startsWith('/api/hls?')
  ).map(s => ({
    id: s.id,
    label: s.label,
    hlsUrl: s.hlsUrl,
    quality: typeof s.quality === 'string' ? s.quality : '',
    audioTracks: Array.isArray(s.audioTracks) ? s.audioTracks : [],
  }))
}
```

Test:

```js
test('normalizeResolvedSources приймає лише підписані relay-URL', () => {
  const out = normalizeResolvedSources({ sources: [
    { id: 'ua_stream', label: 'UA', hlsUrl: '/api/hls?url=x&sig=y' },
    { id: 'bad', label: 'Bad', hlsUrl: 'https://evil.tld/x.m3u8' },
  ] })
  assert.equal(out.length, 1)
  assert.equal(out[0].id, 'ua_stream')
})
```

- [ ] **Step 2: Run the test, confirm failure**
Run: `npm --prefix kino-app test -- --test-name-pattern="normalizeResolved"`
Expected: FAIL.

- [ ] **Step 3: Implement the helper, run test, confirm PASS**

- [ ] **Step 4: Replace the client allow-list and source state**

In `LampaPlayer.vue`:

```js
import { normalizeResolvedSources } from '../lib/playerControls.js'
const RELAY_ORIGIN = getApiOrigin()
const RESOLVE_PATH = '/api/stream/resolve'
const CORE_HOST = (import.meta.env.VITE_UAFILMS_CORE_HOST || '').trim().toLowerCase()
const ALLOWED_HLS_HOSTS = ['ashdi.vip', 'zetvideo.net', 'hdvbua.pro', ...(CORE_HOST ? [CORE_HOST] : [])]
const sourceList = ref([])          // [{id,label,hlsUrl,quality,audioTracks}]
const currentSource = ref('')
const noSourceMessage = ref('')
```

Replace `SOURCES`, `availableSources`, `currentSourceLabel` with:

```js
const currentSourceLabel = computed(() =>
  sourceList.value.find(s => s.id === currentSource.value)?.label || 'Автоматичний вибір'
)
```

- [ ] **Step 5: Replace `loadSource` with resolver-based loading**

```js
let resolveController = null
const loadSources = async () => {
  const generation = ++loadGeneration
  resolveController?.abort()
  resolveController = new AbortController()
  destroyHls()
  isHlsMode.value = false
  isBuffering.value = true
  noSourceMessage.value = ''
  sourceList.value = []
  const url = new URL(RESOLVE_PATH, RELAY_ORIGIN)
  url.searchParams.set('tmdbId', String(props.tmdbId))
  url.searchParams.set('type', props.type)
  if (props.title) url.searchParams.set('title', props.title)
  if (props.originalTitle) url.searchParams.set('orig', props.originalTitle)
  if (props.year) url.searchParams.set('year', String(props.year))
  if (props.season) url.searchParams.set('season', String(props.season))
  if (props.episode) url.searchParams.set('episode', String(props.episode))
  try {
    const res = await fetch(url.href, { signal: resolveController.signal })
    const data = await res.json()
    if (generation !== loadGeneration) return
    sourceList.value = normalizeResolvedSources(data)
    if (!sourceList.value.length) {
      isBuffering.value = false
      noSourceMessage.value = 'Для цього фільму немає джерела без реклами'
      return
    }
    currentSource.value = sourceList.value[0].id
    await playSource(currentSource.value)
  } catch (err) {
    if (generation !== loadGeneration || err?.name === 'AbortError') return
    isBuffering.value = false
    noSourceMessage.value = 'Не вдалося отримати список джерел'
  }
}

const playSource = (id) => {
  const src = sourceList.value.find(s => s.id === id)
  if (!src || !isAllowedHlsUrl(src.hlsUrl)) return false
  currentSource.value = id
  releaseQuality.value = src.quality
  selectedAudio.value = src.audioTracks[0] || 'Українська (Дубляж)'
  return playHlsStream(src.hlsUrl)
}

const changeSource = (id) => {
  openMenu.value = null
  playSource(id)
}
```

Keep `mediaGeneration`, timeline resets and all existing `playHlsStream` logic untouched.

- [ ] **Step 6: Update templates to iterate `sourceList`**

Both the HLS-panel dropdown and the pre-start bar:

```html
<button v-for="src in sourceList" :key="src.id" type="button" ... @click="changeSource(src.id)">
  {{ src.label }}
</button>
```

Add the no-source panel inside `.lampa-player-container`, next to `.lampa-center-start`:

```html
<div v-if="noSourceMessage" class="lampa-no-source">
  <p>{{ noSourceMessage }}</p>
  <div class="ua-fallback__links">
    <button v-for="link in uaSearchLinks" :key="link.name" type="button"
            class="ua-fallback__link" @click="openUaSearchLink(link.url)">{{ link.name }}</button>
  </div>
</div>
```

CSS: `.lampa-no-source { position:absolute; inset:0; z-index:9; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:0.75rem; color:#e2e8f0; background:rgba(0,0,0,0.85); padding:1rem; text-align:center; }`.

- [ ] **Step 7: Start playback and lifecycle**

- `startPlayback()` calls `loadSources()` instead of `loadSource(currentSource.value)`.
- `retryUaSearch()` calls `checkUaStream(true)` then `loadSources()` (no iframe discovery).
- Watch on film identity calls `loadSources`-safe reset (existing reset block) and removes `tryClientUaDiscovery()`.
- HLS fatal failure: after lowest-level attempt, advance to the next `sourceList` entry; if none, set `noSourceMessage` and clear buffering. Remove every `fallbackToGlobal()`/`fallbackToUaFrame()` call.

- [ ] **Step 8: Run tests and build**
Run: `npm --prefix kino-app test && npm --prefix kino-app run build`
Expected: PASS.

- [ ] **Step 9: Commit**
`git add kino-app/src && git commit -m "refactor(player): HLS-only playback without ad embeds"`

---

### Task 4: Delete the iframe renderers and YouTube trailer iframes

**Files:**
- Modify: `kino-app/src/components/LampaPlayer.vue` (delete `showIframe`, `removeIframe`, iframe timers/watchdogs, UA relay discovery, `embedFallback` import)
- Modify: `kino-app/src/components/TrailerModal.vue`
- Modify: `kino-app/src/views/ExploreView.vue`
- Delete: `kino-app/src/lib/embedFallback.js`, `kino-app/test/embedFallback.test.js`

**Interfaces:**
- Consumes: nothing new.
- Produces: `document.querySelectorAll('iframe').length === 0` on every page.

- [ ] **Step 1: Delete iframe-only code from `LampaPlayer.vue`**

Remove: `buildEmbedUrl`, `buildEmbedIframeAttributes`, `isEmbedPlayerAlive`, `GLOBAL_FALLBACK_ORDER`, `GLOBAL_EMBED_HOSTS`, `nextFallbackSource` imports; `UA_RELAYS`, `UA_EMBED_HOST_RE`, `uaEmbedUrl`, `uaSearching`, `tryClientUaDiscovery`, `extractEmbedUrl`, `fetchViaRelay`, `watch([uaChecked,lastUaData])` fallback branch, `iframeEl`, `hideTimer` iframe paths, `removeIframe`, `showIframe`, `fallbackToGlobal`, `fallbackToUaFrame`, `iframeLoadTimer`, `embedPlayerTimer`, `IFRAME_LOAD_TIMEOUT_MS`, `EMBED_PLAYER_TIMEOUT_MS`, `EMBED_PLAYER_POLL_MS`, `ALLOWED_FRAME_HOSTS`, `isAllowedFrameUrl`, `isAllowedUaFrameUrl`, and all related cleanup calls in `onBeforeUnmount` / identity watch. Keep `isSafeUrl` and `isAllowedHlsUrl` — they still validate HLS relay URLs.

Keep `isAllowedHlsUrl`, `RELAY_SIGNATURE_RE`, `sanitizeLog`, `checkUaStream` (still used to enrich UA metadata).

- [ ] **Step 2: Replace trailer iframes with external links**

In `TrailerModal.vue`, replace the `<iframe>` block with:

```html
<a class="trailer-link" :href="`https://www.youtube.com/watch?v=${videoKey}`"
   target="_blank" rel="noopener noreferrer">
  Трейлер на YouTube ↗
</a>
```

In `ExploreView.vue`, replace the `<div v-if="trailerKey" class="trailer-wrapper">…<iframe …></iframe>…</div>` with the same anchor using `trailerKey`. Remove the wrapper CSS if empty.

- [ ] **Step 3: Remove dead files**
Delete `kino-app/src/lib/embedFallback.js` and `kino-app/test/embedFallback.test.js`. Verify no imports remain:
Run: `grep -R "embedFallback\|createElement('iframe')\|<iframe" kino-app/src kino-app/test` (PowerShell: `Select-String -Recurse`)
Expected: no matches.

- [ ] **Step 4: Verify**
Run: `npm --prefix kino-app test && npm --prefix kino-app run build`
Expected: PASS.

- [ ] **Step 5: Commit**
`git add -A kino-app && git commit -m "refactor(player): remove all iframe playback and trailers"`

---

### Task 5: Deployment configuration and docs

**Files:**
- Modify: `render.yaml`
- Modify: `DEPLOY.md`
- Modify: `kino-app/.env.example` (create if missing)

**Interfaces:**
- Consumes: endpoints from Tasks 2–4.
- Produces: deployed two-service setup with `UAFILMS_CORE_ORIGIN` and `VITE_UAFILMS_CORE_HOST`.

- [ ] **Step 1: Add the second service**

Append to `render.yaml`:

```yaml
  - type: web
    name: uafilms-core
    runtime: node
    plan: free
    region: frankfurt
    buildCommand: cd uafilms-core && npm install && npm run build
    startCommand: cd uafilms-core && npm start
    healthCheckPath: /api
    envVars:
      - key: TMDB_TOKEN
        sync: false
```

Add to the existing `alexfilm` service:

```yaml
      - key: UAFILMS_CORE_ORIGIN
        sync: false
      - key: VITE_UAFILMS_CORE_HOST
        sync: false
```

- [ ] **Step 2: Document the setup**

Add a section to `DEPLOY.md`: create the core service first, copy its URL into `UAFILMS_CORE_ORIGIN` (full origin) and `VITE_UAFILMS_CORE_HOST` (hostname only) of the `alexfilm` service, redeploy, then verify `/api/stream/resolve?tmdbId=603&type=movie&title=Matrix&year=1999` returns `sources[]`.

Add `kino-app/.env.example`:

```
VITE_API_URL=http://127.0.0.1:3001
VITE_UAFILMS_CORE_HOST=localhost
```

- [ ] **Step 3: Verify YAML parses**

Run: `node -e "const y=require('fs').readFileSync('render.yaml','utf8'); if(!y.includes('uafilms-core')) process.exit(1); console.log('ok')"`
Expected: `ok`.

- [ ] **Step 4: Commit**
`git add render.yaml DEPLOY.md kino-app/.env.example && git commit -m "docs(deploy): add uafilms-core service for ad-free streams"`

---

### Task 6: End-to-end verification

**Files:** none (verification only).

- [ ] **Step 1: Start local servers** with a 600000 ms background timeout:
  - `node server.js` in `proxy-server`
  - `npm run dev` in `kino-app`

- [ ] **Step 2: Check resolver**
Run: `Invoke-RestMethod 'http://127.0.0.1:3001/api/stream/resolve?tmdbId=603&type=movie&title=Matrix&year=1999'`
Expected: JSON with `sources[]`, each `hlsUrl` starts with `/api/hls?` or `http://127.0.0.1:3001/api/hls?`.

- [ ] **Step 3: Browser smoke**
Open `http://127.0.0.1:5173/movie/603` in the in-app browser, start playback, and evaluate:
`({ videos: document.querySelectorAll('video').length, frames: document.querySelectorAll('iframe').length, playing: !document.querySelector('.lampa-video').paused })`
Expected: `frames: 0`, `playing: true`.

- [ ] **Step 4: Full suite and build**
Run: `npm test` (root) and `npm --prefix kino-app run build`.
Expected: all tests pass, build succeeds.

- [ ] **Step 5: Stop local servers** by killing the listeners on ports 5173 and 3001.

- [ ] **Step 6: Commit if any small fixes were needed**, otherwise report clean tree.

---

## Self-review

- Spec coverage: all five spec sections map to Tasks 1–5; verification is Task 6.
- Placeholder scan: no TBD/TODO; every code step contains concrete code or exact commands.
- Type consistency: `sources[].{id,label,hlsUrl,quality,audioTracks}` is the same shape produced in Task 1 (`upstreamUrl` is renamed to `hlsUrl` only when signed in Task 2) and consumed in Task 3; `normalizeResolvedSources` filters on the same field names.
