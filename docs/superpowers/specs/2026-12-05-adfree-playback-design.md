# Ad-free playback design (2026-12-05)

## Context

`kino-app` displays films from TMDB. Playback currently has two paths:

1. Own HLS player (`LampaPlayer.vue`) with a Ukrainian stream found by `proxy-server` `/api/stream/ua`. No ads.
2. Third-party `<iframe>` embeds (`vidsrc.me`, `2embed`, `vidsrc.buzz`, `2embed.skin`) and an emergency iframe of the UA site. These show ads.

Goal: **no ads on the site by construction**, while films still play in our own player. Approved approach: never create ad-supported iframes; use the already-present `uafilms-core` (in `uafilms-core/`) as a second, server-side source resolver that returns direct HLS streams.

## Constraints and non-goals

- Site JavaScript cannot block ads inside a cross-origin iframe. Service Workers of our origin do not control cross-origin documents.
- No rewriting of third-party embed pages: fragile and violates their terms.
- No browser extension / DNS as the solution: those are outside the site.
- 100% coverage for every TMDB title cannot be guaranteed without a licensed catalogue. The promise is: **every film that has a resolvable stream plays in our player without ads**; if there is no stream, the UI says so honestly.

## Architecture

```
Browser (kino-app)
  └─ LampaPlayer.vue
       ├─ GET /api/stream/resolve?tmdbId=…&type=movie[&season=&episode=]
       │     (proxy-server, same origin as app)
       │      ├─ existing UA search (Ashdi / Zetvideo / HDVB) → signed /api/hls relay
       │      └─ uafilms-core GET /v1/movies/:id?platform=web
       │            → OmssSourceResponse.sources[].url
       │            → signed /api/hls relay (core origin allow-listed via env)
       └─ hls.js plays the returned HLS URL; no <iframe> is ever created
```

`uafilms-core` is deployed as a **second free Render web service** in the same `render.yaml`. Its OMSS endpoint is public (CORS `*`, no API key for reads); its stream routes have their own rate limits. Proxy-server calls it server-side with a hard timeout, so a cold start or rate limit cannot hang our player.

## API contract

New endpoint in `proxy-server/server.js`: `GET /api/stream/resolve`

Query: `tmdbId` (digits), `type` (`movie|series`), optional `season`, `episode`, `title`, `orig`, `year`.

Response:

```json
{
  "success": true,
  "sources": [
    {
      "id": "ua_stream",
      "label": "Український дубляж",
      "hlsUrl": "<signed /api/hls?url=…&sig=…>",
      "quality": "1080p BDRip",
      "audioTracks": ["Українська"],
      "provider": "UASerials"
    }
  ]
}
```

Rules:

- Reuse the existing `/api/stream/ua` search and quality/identity gates unchanged.
- If UA returns a usable `hlsUrl`, it stays first in `sources`.
- Then query `uafilms-core` `/v1/movies/:id?platform=web` (or `/v1/tv/:id/seasons/:s/episodes/:e` for series), with a 20 s timeout and `AbortController`.
- Normalize each `OmssSource` (`src/api/types.ts`: `id`, `url`, `quality`, `audioTracks`, `provider`, `studio`) into the shape above. Skip non-HLS/non-MP4 URLs, cap at 6 sources, prefer Ukrainian tracks and higher `quality`.
- Core URLs are accepted **only** when their origin equals `UAFILMS_CORE_ORIGIN` (server env; never user input). The URL is then wrapped with the existing `buildHlsProxyUrl()` so the browser only ever sees our signed relay. This keeps the current `/api/hls` allow-list and manifest rewriting in one place.
- On any resolver failure return `{ success: false, sources: [] }` with a non-500 status where appropriate; the player shows the no-source panel.

Security: existing `safeEmbedUrl`, `verifyHlsTargetSignature`, identity gate, and signed relay remain in force. No new unauthenticated proxy of arbitrary URLs.

## Player changes (`kino-app/src/components/LampaPlayer.vue`)

- Remove `GLOBAL_FALLBACK_ORDER`/`buildEmbedUrl` usage, `showIframe()`, UA emergency iframe, iframe load/embed watchdog timers, and all `fallbackToGlobal()` / `fallbackToUaFrame()` call sites. **No `<iframe>` element is created anywhere in the player.**
- Replace source loading with one resolver call. The source menu is built from `sources[]` returned by `/api/stream/resolve`; default selection is the first (UA when available).
- HLS failure handling: try the lowest ABR level once (existing), then switch to the next resolved source; if all fail, show the no-source panel. No iframe fallback at any step.
- If the resolver returns no sources, show an in-site panel: honest message plus existing `uaSearchLinks` (UAFLIX, UAkino, UASerials, Eneyida).
- Keep all current player functionality: quality, subtitles, audio track selection, speed, resume, volume persistence, keyboard/remote control, PiP, fullscreen, Samsung live-session restore.
- Remove the two remaining YouTube trailer iframes as well (`TrailerModal.vue`, `ExploreView.vue`); YouTube embeds can show ads. Replace them with an explicit external link "Трейлер на YouTube" that opens a new tab. The site then contains no `<iframe>` at all.
- `kino-app/src/lib/embedFallback.js` can keep `buildEmbedIframeAttributes`/`isEmbedPlayerAlive` only if still used by tests; otherwise remove the file and its tests together with the iframe code.

## Deployment

`render.yaml` adds:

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
      sync: false          # operator supplies the token
```

The existing `alexfilm` service is unchanged: it still builds `kino-app` and starts `proxy-server`; it only gains `UAFILMS_CORE_ORIGIN` (the Render URL of the core service). The frontend keeps its existing `VITE_API_URL` setup. `uafilms-core` is built and started by its own service with the commands above.

README/DEPLOY.md get a short section explaining the two services and the ad-free guarantee.

## Testing

- `proxy-server/test/resolve.test.js`: unit tests for normalization (valid/invalid core URLs, origin check, Ukrainian preference, cap of 6, failure response) using a stubbed core fetch.
- `kino-app/test/playerControls.test.js`: extend for the new source-list selection helper if logic is extracted.
- Browser smoke (local dev): run proxy + Vite, open a film, confirm playback starts, source menu has no ad providers, `document.querySelectorAll('iframe').length === 0`, console has no errors.
- `npm test` (root) and `npm run build` (kino-app) must pass.

## Order of work

1. Proxy resolver endpoint + tests.
2. Player refactor to HLS-only playback + tests.
3. `render.yaml` / docs.
4. Browser smoke, full test suite, build, commit.
