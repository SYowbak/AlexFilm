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
