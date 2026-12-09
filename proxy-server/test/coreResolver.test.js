const test = require('node:test')
const assert = require('node:assert/strict')
const { parseCoreOrigin, coreApiUrl, normalizeCoreSources } = require('../coreResolver')

test('parseCoreOrigin приймає лише origin без шляху/credentials', () => {
  assert.equal(parseCoreOrigin('https://core.example.onrender.com'), 'https://core.example.onrender.com')
  assert.equal(parseCoreOrigin('http://localhost:3000/'), 'http://localhost:3000')
  assert.equal(parseCoreOrigin('https://u:p@core.example/x'), null)
  assert.equal(parseCoreOrigin('https://core.example/api'), null)
  assert.equal(parseCoreOrigin('ftp://core.example'), null)
  assert.equal(parseCoreOrigin(''), null)
})

test('coreApiUrl будує OMSS-шляхи для фільму та серіалу', () => {
  const movie = new URL(coreApiUrl('https://core.example', '603', 'movie'))
  assert.equal(movie.pathname, '/v1/movies/603')
  assert.equal(movie.searchParams.get('platform'), 'web')
  assert.equal(movie.searchParams.get('timeout'), '10000')

  const tv = new URL(coreApiUrl('https://core.example', '603', 'series', 2, 5))
  assert.equal(tv.pathname, '/v1/tv/603/seasons/2/episodes/5')
  assert.equal(tv.searchParams.get('platform'), 'web')
  assert.equal(tv.searchParams.get('timeout'), '10000')

  assert.equal(coreApiUrl('https://core.example', 'not-a-number', 'movie'), null)
})

test('coreApiUrl передає назву/рік для роботи без TMDB_TOKEN', () => {
  const url = coreApiUrl('https://core.example', '603', 'movie', 0, 0, {
    title: 'Матриця',
    orig: 'The Matrix',
    year: 1999,
  })
  const parsed = new URL(url)
  assert.equal(parsed.pathname, '/v1/movies/603')
  assert.equal(parsed.searchParams.get('platform'), 'web')
  assert.equal(parsed.searchParams.get('title'), 'Матриця')
  assert.equal(parsed.searchParams.get('orig'), 'The Matrix')
  assert.equal(parsed.searchParams.get('year'), '1999')

  const noYear = new URL(coreApiUrl('https://core.example', '603', 'movie', 0, 0, { title: 'X', year: 0 }))
  assert.equal(noYear.searchParams.has('year'), false)
})

test('normalizeCoreSources відкидає не-HLS і ставить українську доріжку першою', () => {
  const payload = { sources: [
    { id: 'en', url: '/play.m3u8?cdn=x&id=1', quality: '1080p', audioTracks: ['English'], provider: { name: 'Vidsrc' } },
    { id: 'ua', url: 'https://core.example/play.m3u8?cdn=y&id=2', quality: '720p', audioTracks: ['Українська'], provider: { name: 'Ashdi' } },
    { id: 'mp4', url: 'https://core.example/video.mp4?url=x', quality: 'Auto', audioTracks: [], provider: { name: 'Sniplyo' } },
    { id: 'bad', url: 'javascript:alert(1)', audioTracks: [], provider: {} },
  ] }
  const out = normalizeCoreSources(payload, 'https://core.example')
  assert.deepEqual(out.map(s => s.id), ['core_ua', 'core_en', 'core_mp4'])
  assert.equal(out[0].uaPreferred, true)
  assert.equal(out[0].upstreamUrl, 'https://core.example/play.m3u8?cdn=y&id=2')
  assert.equal(out[1].upstreamUrl, 'https://core.example/play.m3u8?cdn=x&id=1')
  assert.equal(out[2].type, 'mp4')
  assert.equal(out[0].type, 'hls')
})

test('normalizeCoreSources не падає на порожньому/кривому payload і обмежує список', () => {
  assert.deepEqual(normalizeCoreSources(null, 'https://core.example'), [])
  const many = Array.from({ length: 10 }, (_, i) => ({ id: String(i), url: `https://core.example/p${i}.m3u8`, audioTracks: [] }))
  assert.equal(normalizeCoreSources({ sources: many }, 'https://core.example').length, 8)
})
