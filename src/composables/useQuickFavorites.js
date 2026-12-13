import { computed, ref, watch } from 'vue'
import { useGastotecaContext } from './gastotecaContext.js'

export function useQuickFavorites() {
  const { group, user, quickExpenseTemplates } = useGastotecaContext()
  const key = computed(() => 'gastoteca.favorites.' + group.value?.id + '.' + user.value?.uid)
  const ids = ref([])
  const id = item => JSON.stringify([item.created_by || user.value?.uid, item.id])
  watch(key, value => {
    ids.value = []
    try {
      const stored = JSON.parse(localStorage.getItem(value))
      if (Array.isArray(stored)) ids.value = stored
    } catch { /* Local preferences unavailable */ }
  }, { immediate:true })
  const isFavorite = item => ids.value.includes(id(item))
  function toggleFavorite(item) {
    ids.value = isFavorite(item) ? ids.value.filter(value => value !== id(item)) : [...ids.value, id(item)]
    try { localStorage.setItem(key.value, JSON.stringify(ids.value)) } catch { /* Session only */ }
  }
  const favorites = computed(() => {
    const active = quickExpenseTemplates.value.filter(t => t.active !== false)
    const pinned = active.filter(isFavorite)
    return pinned.length ? pinned : active
  })
  return { isFavorite, toggleFavorite, favorites }
}
