export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  const register = () => {
    const baseUrl = import.meta.env.BASE_URL || '/'
    const hadController = Boolean(navigator.serviceWorker.controller)
    let reloading = false

    if (hadController) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return
        reloading = true
        window.location.reload()
      }, { once: true })
    }

    navigator.serviceWorker
      .register(`${baseUrl}sw.js`, { scope: baseUrl, updateViaCache: 'none' })
      .then((registration) => {
        const checkForUpdate = () => {
          if (document.visibilityState !== 'visible' || navigator.onLine === false) return
          registration.update().catch(() => {})
        }

        checkForUpdate()
        window.addEventListener('pageshow', checkForUpdate)
        document.addEventListener('visibilitychange', checkForUpdate)
        window.addEventListener('online', checkForUpdate)
      })
      .catch((reason) => console.warn('No se pudo registrar La Gastoteca como PWA.', reason))
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}
