<script setup>
import { ref, onMounted } from 'vue'
import { analyticsAllowed, browserPrivacyRequested, setAnalyticsAllowed } from '../../lib/analytics.js'
const enabled = ref(false)
const browserBlocked = ref(false)
const storageUnavailable = ref(false)
const saveFailed = ref(false)

onMounted(() => {
  browserBlocked.value = browserPrivacyRequested(window)
  enabled.value = analyticsAllowed(window)
  try { window.localStorage.getItem('gastoteca.analytics.disabled') }
  catch { storageUnavailable.value = true }
})

function update(event) {
  const wanted = event.target.checked
  enabled.value = setAnalyticsAllowed(window, wanted)
  event.target.checked = enabled.value
  saveFailed.value = wanted !== enabled.value
}
</script>

<template>
  <div class="analytics-preference">
    <p>Las estadísticas anónimas cuentan únicamente las aperturas de Gastoteca y las categorías generales de navegador y dispositivo. No enviamos gastos, importes, datos de tu cuenta, rutas ni identificadores personales. No usamos cookies de analítica.</p>
    <label class="analytics-choice">
      <input type="checkbox" :checked="enabled" :disabled="browserBlocked || storageUnavailable" @change="update" />
      Compartir estadísticas anónimas de uso
    </label>
    <p v-if="browserBlocked">Has activado DNT o GPC en el navegador; respetamos esta preferencia.</p>
    <p v-else-if="storageUnavailable">No es posible guardar preferencias en este navegador; no se envían estadísticas.</p>
    <p v-else-if="saveFailed" role="status">No se ha podido guardar el cambio. También puedes desactivar las estadísticas con DNT o GPC en el navegador.</p>
    <p v-else>Puedes desactivarlas para futuras aperturas desde aquí o en Ajustes.</p>
  </div>
</template>

<style scoped>
.analytics-preference { font-size: .85rem; line-height: 1.5; text-align: left; }
.analytics-preference p { margin: .55rem 0; }
.analytics-choice { display: flex; gap: .55rem; align-items: flex-start; font-weight: 600; cursor: pointer; }
.analytics-choice input { flex-shrink: 0; margin-top: .2em; }
</style>
