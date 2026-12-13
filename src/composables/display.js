import { ref, watchEffect } from 'vue'

export const privateMode = ref(false)
export const theme = ref('Sistema')
if (typeof window !== 'undefined' && window.matchMedia) {
  const scheme = window.matchMedia('(prefers-color-scheme: dark)')
  const dark = ref(scheme.matches)
  scheme.addEventListener('change', event => { dark.value = event.matches })
  try { theme.value = localStorage.getItem('gastoteca.theme') || 'Sistema' } catch { /* Storage unavailable */ }
  watchEffect(() => {
    document.documentElement.classList.toggle('dark', theme.value === 'Oscuro' || (theme.value === 'Sistema' && dark.value))
    document.documentElement.classList.toggle('private', privateMode.value)
    try { localStorage.setItem('gastoteca.theme', theme.value) } catch { /* Session only */ }
  })
}
