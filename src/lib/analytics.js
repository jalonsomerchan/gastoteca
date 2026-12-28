// Independent of the financial API, Firebase authentication, router, and application state.
const ORIGIN = 'https://gastoteca.alon.one'
const ENDPOINT = 'https://idbuslad-express-alonapi.apps-5.websson.cloud/analytics/v1/events'
const PREFERENCE = 'gastoteca.analytics.disabled'

export function browserPrivacyRequested(browser) {
  const nav = browser?.navigator
  return nav?.globalPrivacyControl === true ||
    [nav?.doNotTrack, browser?.doNotTrack, nav?.msDoNotTrack].some(value =>
      ['1', 'yes'].includes(String(value ?? '').toLowerCase()))
}

export function analyticsAllowed(browser) {
  if (!browser || browserPrivacyRequested(browser)) return false
  try { return browser.localStorage.getItem(PREFERENCE) !== 'true' }
  catch { return false } // If preferences cannot be read, do not send anything.
}

export function setAnalyticsAllowed(browser, allowed) {
  try {
    if (allowed) browser.localStorage.removeItem(PREFERENCE)
    else browser.localStorage.setItem(PREFERENCE, 'true')
  } catch { return analyticsAllowed(browser) }
  return analyticsAllowed(browser)
}

// Once per actual visible document, without identifying this browser or visiting its routes.
export function createPageViewTracker() {
  let initialized = false
  let attempted = false
  return function start(browser = globalThis.window) {
    if (initialized || browser?.location.origin !== ORIGIN) return
    initialized = true
    const doc = browser.document
    function onVisible() {
      if (attempted || doc.prerendering || doc.visibilityState !== 'visible') return
      attempted = true
      doc.removeEventListener('visibilitychange', onVisible)
      doc.removeEventListener('prerenderingchange', onVisible)
      if (!analyticsAllowed(browser) || browser.navigator.onLine === false) return
      try {
        void browser.fetch(ENDPOINT, {
          method: 'POST',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game_slug: 'gastoteca', event: 'page_view' }),
        }).catch(() => {})
      } catch {
        // Statistics are best-effort and must never disrupt the app or its offline queue.
      }
    }
    doc.addEventListener('visibilitychange', onVisible)
    doc.addEventListener('prerenderingchange', onVisible)
    onVisible()
  }
}
export const startAnalytics = createPageViewTracker()
