/**
 * Тести чистої логіки керування плеєром (винесена з LampaPlayer.vue).
 * Запуск: npm test (kino-app)
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  PLAYBACK_RATES,
  normalizeStoredVolume,
  isInteractiveTarget,
  shouldHandlePlayerKey,
  clampSeek,
  nextPlaybackRate,
  normalizeAudioTracks,
  normalizeResolvedSources,
} from '../src/lib/playerControls.js'

const hlsState = { hasStarted: true, isHlsMode: true, menuOpen: false }
const iframeState = { hasStarted: true, isHlsMode: false, menuOpen: false }

// ─── normalizeStoredVolume ────────────────────────────────────────

test('новий користувач отримує типову гучність 85%, а не 0', () => {
  assert.equal(normalizeStoredVolume(null), 0.85)
  assert.equal(normalizeStoredVolume(undefined), 0.85)
  assert.equal(normalizeStoredVolume(''), 0.85)
})

test('normalizeStoredVolume приймає лише число в діапазоні 0..1', () => {
  assert.equal(normalizeStoredVolume('0'), 0)
  assert.equal(normalizeStoredVolume('0.35'), 0.35)
  assert.equal(normalizeStoredVolume('1'), 1)
  assert.equal(normalizeStoredVolume('1.5'), 0.85)
  assert.equal(normalizeStoredVolume('bad'), 0.85)
})

// ─── isInteractiveTarget ──────────────────────────────────────────

test('isInteractiveTarget розпізнає кнопки та поля вводу', () => {
  assert.equal(isInteractiveTarget({ tagName: 'BUTTON' }), true)
  assert.equal(isInteractiveTarget({ tagName: 'INPUT' }), true)
  assert.equal(isInteractiveTarget({ tagName: 'A' }), true)
  assert.equal(isInteractiveTarget({ tagName: 'DIV' }), false)
  assert.equal(isInteractiveTarget(null), false)
})

test('isInteractiveTarget працює з DOM-вузлами через closest', () => {
  const button = { closest: (selector) => selector.includes('button') ? {} : null }
  const div = { closest: () => null }
  assert.equal(isInteractiveTarget(button), true)
  assert.equal(isInteractiveTarget(div), false)
})

test('isInteractiveTarget розпізнає role="button" і contenteditable', () => {
  assert.equal(isInteractiveTarget({ tagName: 'DIV', role: 'button' }), true)
  assert.equal(isInteractiveTarget({ tagName: 'DIV', isContentEditable: true }), true)
})

// ─── shouldHandlePlayerKey ────────────────────────────────────────

test('гарячі клавіші не працюють до запуску плеєра', () => {
  assert.equal(shouldHandlePlayerKey({ key: ' ' }, { ...hlsState, hasStarted: false }), false)
})

test('гарячі клавіші не перехоплюють Ctrl/Meta/Alt', () => {
  assert.equal(shouldHandlePlayerKey({ key: 'f', ctrlKey: true }, hlsState), false)
  assert.equal(shouldHandlePlayerKey({ key: ' ', metaKey: true }, hlsState), false)
  assert.equal(shouldHandlePlayerKey({ key: 'ArrowLeft', altKey: true }, hlsState), false)
})

test('пробіл на сфокусованій кнопці не подвоює play/pause', () => {
  assert.equal(shouldHandlePlayerKey({ key: ' ', target: { tagName: 'BUTTON' } }, hlsState), false)
})

test('в iframe-режимі керування відео не спрацьовує (пустий <video>)', () => {
  assert.equal(shouldHandlePlayerKey({ key: ' ' }, iframeState), false)
  assert.equal(shouldHandlePlayerKey({ key: 'ArrowRight' }, iframeState), false)
  assert.equal(shouldHandlePlayerKey({ key: 'm' }, iframeState), false)
  assert.equal(shouldHandlePlayerKey({ key: '5' }, iframeState), false)
})

test('повний екран доступний і в iframe-режимі', () => {
  assert.equal(shouldHandlePlayerKey({ key: 'f' }, iframeState), true)
  assert.equal(shouldHandlePlayerKey({ key: 'F' }, hlsState), true)
})

test('з відкритим меню клавіші не керують відтворенням, крім Escape', () => {
  const menuOpen = { ...hlsState, menuOpen: true }
  assert.equal(shouldHandlePlayerKey({ key: 'ArrowLeft' }, menuOpen), false)
  assert.equal(shouldHandlePlayerKey({ key: 'Escape' }, menuOpen), true)
  assert.equal(shouldHandlePlayerKey({ key: 'Escape' }, hlsState), false)
})

test('Escape закриває меню, навіть якщо фокус на кнопці-тригері', () => {
  const menuOpen = { ...hlsState, menuOpen: true }
  assert.equal(shouldHandlePlayerKey({ key: 'Escape', target: { tagName: 'BUTTON' } }, menuOpen), true)
  assert.equal(shouldHandlePlayerKey({ key: 'Escape', target: { tagName: 'BUTTON' } }, hlsState), false)
})

test('швидкість змінюється клавішами [ і ]', () => {
  assert.equal(shouldHandlePlayerKey({ key: '[' }, hlsState), true)
  assert.equal(shouldHandlePlayerKey({ key: ']' }, hlsState), true)
  assert.equal(shouldHandlePlayerKey({ key: '[' }, iframeState), false)
})

// ─── clampSeek ────────────────────────────────────────────────────

test('clampSeek обмежує перемотку тривалістю та нулем', () => {
  assert.equal(clampSeek(100, 10, 120), 110)
  assert.equal(clampSeek(118, 10, 120), 120)
  assert.equal(clampSeek(5, -10, 120), 0)
})

test('clampSeek не ламається на nonexistent duration/NaN', () => {
  assert.equal(clampSeek(5, 10, 0), 15)
  assert.equal(clampSeek(5, 10, NaN), 15)
  assert.equal(clampSeek(NaN, 10, 120), 10)
  assert.equal(clampSeek(5, NaN, 120), 5)
})

// ─── nextPlaybackRate ─────────────────────────────────────────────

test('nextPlaybackRate проходить по шкалі швидкостей', () => {
  assert.deepEqual(PLAYBACK_RATES, [0.5, 0.75, 1, 1.25, 1.5, 2])
  assert.equal(nextPlaybackRate(1, 1), 1.25)
  assert.equal(nextPlaybackRate(1, -1), 0.75)
  assert.equal(nextPlaybackRate(2, 1), 2)
  assert.equal(nextPlaybackRate(0.5, -1), 0.5)
  assert.equal(nextPlaybackRate('unknown', 1), 1.25)
})

// ─── normalizeAudioTracks ─────────────────────────────────────────

test('normalizeAudioTracks повертає доріжки з id-індексом для hls.js', () => {
  assert.deepEqual(
    normalizeAudioTracks([
      { name: 'Українська', lang: 'uk' },
      { name: 'Оригінал', lang: 'en' },
    ]),
    [
      { id: 0, label: 'Українська', lang: 'uk' },
      { id: 1, label: 'Оригінал', lang: 'en' },
    ]
  )
})

test('normalizeAudioTracks має запасні підписи і не падає на порожньому списку', () => {
  assert.deepEqual(normalizeAudioTracks(null), [])
  assert.deepEqual(normalizeAudioTracks([{ lang: 'uk' }, {}]), [
    { id: 0, label: 'uk', lang: 'uk' },
    { id: 1, label: 'Доріжка 2', lang: '' },
  ])
})

// ─── normalizeResolvedSources ─────────────────────────────────────

test('normalizeResolvedSources приймає лише підписані relay-URL', () => {
  const out = normalizeResolvedSources({ sources: [
    { id: 'ua_stream', label: 'UA', hlsUrl: '/api/hls?url=x&sig=y' },
    { id: 'bad', label: 'Bad', hlsUrl: 'https://evil.tld/x.m3u8' },
  ] })
  assert.equal(out.length, 1)
  assert.equal(out[0].id, 'ua_stream')
})

test('normalizeResolvedSources приймає абсолютний same-origin /api/hls URL, який віддає сервер', () => {
  const out = normalizeResolvedSources({ sources: [
    { id: 'core_0', label: 'Core', hlsUrl: 'https://app.example/api/hls?url=https%3A%2F%2Fhdvbua.pro%2Fx.m3u8&sig=abc', quality: '1080p', audioTracks: ['Українська'] },
  ] })
  assert.equal(out.length, 1)
  assert.deepEqual(out[0], {
    id: 'core_0', label: 'Core',
    hlsUrl: 'https://app.example/api/hls?url=https%3A%2F%2Fhdvbua.pro%2Fx.m3u8&sig=abc',
    quality: '1080p', audioTracks: ['Українська'], type: 'hls',
  })
})

test('normalizeResolvedSources позначає прогресивний MP4-потік', () => {
  const out = normalizeResolvedSources({ sources: [
    { id: 'core_mp4', label: 'Sniplyo', hlsUrl: '/api/hls?url=x&sig=y', type: 'mp4' },
  ] })
  assert.equal(out.length, 1)
  assert.equal(out[0].type, 'mp4')
})

test('normalizeResolvedSources відкидає порожню або пошкоджену відповідь', () => {
  assert.deepEqual(normalizeResolvedSources(null), [])
  assert.deepEqual(normalizeResolvedSources({}), [])
  assert.deepEqual(normalizeResolvedSources({ sources: [null, {}, { id: 1, label: 'X', hlsUrl: '/api/hls?url=x&sig=y' }] }), [])
})
