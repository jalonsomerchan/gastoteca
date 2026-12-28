import test from 'node:test'
import assert from 'node:assert/strict'
import { analyticsAllowed, setAnalyticsAllowed, createPageViewTracker } from '../src/lib/analytics.js'

function browser({ origin = 'https://gastoteca.alon.one', visibilityState = 'visible', prerendering = false, ...navigator } = {}) {
  const calls = []
  const listeners = new Map()
  const preferences = new Map()
  const doc = {
    visibilityState, prerendering,
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
  }
  const b = {
    location: { origin, pathname: '/private', search: '?private=secret' },
    navigator, document: doc,
    localStorage: {
      getItem: key => preferences.get(key) ?? null,
      setItem: (key, value) => preferences.set(key, value),
      removeItem: key => preferences.delete(key),
    },
    fetch: (url, opts) => { calls.push({ url, opts }); return Promise.resolve({ ok: true }) },
  }
  return { b, calls, emit: name => listeners.get(name)?.(), preferences }
}

test('one visible document counts exactly once, with only fixed project and event', () => {
  const { b, calls, emit } = browser({ visibilityState: 'hidden', prerendering: true })
  const start = createPageViewTracker()
  start(b)
  assert.equal(calls.length, 0)
  b.document.prerendering = false
  b.document.visibilityState = 'visible'
  emit('visibilitychange')
  emit('prerenderingchange')
  start(b)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://idbuslad-express-alonapi.apps-5.websson.cloud/analytics/v1/events')
  assert.deepEqual(JSON.parse(calls[0].opts.body), { game_slug: 'gastoteca', event: 'page_view' })
  assert.equal(calls[0].opts.credentials, 'omit')
  assert.equal(calls[0].opts.referrerPolicy, 'no-referrer')
  assert.deepEqual(calls[0].opts.headers, { 'Content-Type': 'application/json' })
})

test('no events on HTTP, alternate domains, DNT/GPC or offline', () => {
  for (const opts of [{ origin: 'http://gastoteca.alon.one' }, { origin: 'https://localhost' }, { origin: 'https://gastroteca.alon.one' }, { doNotTrack: '1' }, { doNotTrack: 'yes' }, { globalPrivacyControl: true }, { onLine: false }]) {
    const { b, calls } = browser(opts)
    createPageViewTracker()(b)
    assert.equal(calls.length, 0, JSON.stringify(opts))
  }
})

test('preference is a local boolean opt-out only; inaccessible storage means no tracking', () => {
  const { b, calls, preferences } = browser()
  assert.equal(setAnalyticsAllowed(b, false), false)
  assert.deepEqual([...preferences.values()], ['true'])
  createPageViewTracker()(b)
  assert.equal(calls.length, 0)
  assert.equal(setAnalyticsAllowed(b, true), true)
  assert.equal(preferences.size, 0)
  createPageViewTracker()(b)
  assert.equal(calls.length, 1)
  b.localStorage.getItem = () => { throw new Error('storage blocked') }
  assert.equal(analyticsAllowed(b), false)
  createPageViewTracker()(b)
  assert.equal(calls.length, 1)
})

test('request failure does not interrupt the app or retry', async () => {
  const { b, emit } = browser()
  let calls = 0
  b.fetch = () => { calls++; return Promise.reject(new Error('offline')) }
  const start = createPageViewTracker()
  assert.doesNotThrow(() => start(b))
  await Promise.resolve()
  emit('visibilitychange')
  start(b)
  assert.equal(calls, 1)
})
