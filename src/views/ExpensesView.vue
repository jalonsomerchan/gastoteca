<script setup>
import { calendarMonth, monthlyReport, totals, variation } from '../domain/activity.js'
import { madridDateTime } from '../domain/dates.js'
import { computed, ref, onBeforeUnmount, onMounted } from 'vue'
import { sumMoney } from '../domain/money.js'
import { recentMonthRange } from '../domain/dates.js'
import BaseDialog from '../components/dialogs/BaseDialog.vue'
import { useQuickFavorites } from '../composables/useQuickFavorites.js'
import ExpenseCard from '../components/expenses/ExpenseCard.vue'
import { useGastotecaContext } from '../composables/gastotecaContext.js'
import { PhFunnel, PhReceipt, PhPlus } from '@phosphor-icons/vue'

const {
  router, group, applyQuickExpenseTemplate, duplicateExpense, deleteTarget,
  user,
  expenses,
  newExpenseIds,
  filters,
  filtersOpen,
  loadMoreSentinel,
  loadMoreExpenses,
  categories,
  filteredExpenses,
  visibleExpenses,
  hasMoreExpenses,
  activeFilterCount,
  netBalance,
  netBalanceTitle,
  category,
  memberLabel,
  establishmentIcon,
  money,

  clearFilters,
  openExpense,
} = useGastotecaContext()

const expenseItems = computed(() => expenses.value.filter((expense) => (expense.transaction_type || 'expense') === 'expense'))
const pendingExpenses = computed(() => expenses.value.filter(expense => expense.offline_pending))
const filteredSyncedExpenses = computed(() => filteredExpenses.value.filter(expense => !expense.offline_pending))
const newExpensesCount = computed(() => {
  const newIds = new Set(newExpenseIds.value)
  return filteredSyncedExpenses.value.filter((expense) => newIds.has(expense.id)).length
})
const newExpensesMessage = computed(() => newExpensesCount.value === 1
  ? 'Hay 1 movimiento que no habías visto; ya está marcado como visto.'
  : `Hay ${newExpensesCount.value} movimientos que no habías visto; ya están marcados como vistos.`)
const totalExpenses = computed(() => sumMoney(expenseItems.value.filter(expense => !expense.confirmation_pending).map(expense => expense.amount)))
const now = ref(new Date())
const currentMonthExpenses = computed(() => {
  const range = calendarMonth(0, madridDateTime(now.value).slice(0,10))
  return sumMoney(expenseItems.value.filter(expense => {
    const occurredAt = String(expense.occurred_at || '').replace('T', ' ').slice(0,10)
    return !expense.confirmation_pending && occurredAt >= range.from && occurredAt <= range.to
  }).map(expense => expense.amount))
})
const lastMonthExpenses = computed(() => {
  const range = recentMonthRange(now.value)
  return sumMoney(expenseItems.value.filter(expense => {
    const occurredAt = String(expense.occurred_at || '').replace('T', ' ')
    return !expense.confirmation_pending && occurredAt >= range.from && occurredAt <= range.to
  }).map(expense => expense.amount))
})
const today = computed(() => madridDateTime(now.value).slice(0,10))
let clock, hold
onMounted(() => { clock = setInterval(() => { now.value = new Date() }, 60000) })
onBeforeUnmount(() => { clearInterval(clock); clearTimeout(hold) })
const report = computed(() => monthlyReport(expenses.value, group.value?.budgets || [], today.value))
const comparison = computed(() => {
  const end = recentMonthRange(now.value).from
  const start = recentMonthRange(new Date(end.slice(0,10) + 'T12:00:00Z')).from.slice(0,10) + end.slice(10)
  const prior = expenseItems.value.filter(e => {
    const time = e.occurred_at.replace('T',' ')
    return !e.confirmation_pending && time >= start && time < end
  })
  return variation(lastMonthExpenses.value, sumMoney(prior.map(e => e.amount)))
})
const presets = [['','Todos'], ['current','Este mes'], ['previous','Mes anterior'], ['mine','Mis gastos'], ['pending','Pendientes'], ['income','Ingresos']]
function selectPreset(key) {
  clearFilters()
  if (['current','previous'].includes(key)) Object.assign(filters, calendarMonth(key === 'current' ? 0 : -1, today.value))
  else filters.kind = key
}
const selected = computed(() => {
  if (!activeFilterCount.value) return ''
  if (filters.kind) return filters.kind
  for (const [key,offset] of [['current',0],['previous',-1]]) {
    const range = calendarMonth(offset,today.value)
    if (filters.from === range.from && filters.to === range.to) return key
  }
  return null
})
const summary = computed(() => totals(filteredSyncedExpenses.value))
const days = computed(() => {
  const groups = new Map()
  for (const e of filteredSyncedExpenses.value) {
    const day = e.occurred_at.slice(0,10)
    if (!groups.has(day)) groups.set(day, [])
    groups.get(day).push(e)
  }
  return new Map([...groups].map(([key,rows]) => [key, totals(rows)]))
})
function dayLabel(day) {
  const delta = (Date.parse(today.value) - Date.parse(day))/86400000
  return delta === 0 ? 'Hoy' : delta === 1 ? 'Ayer' : new Date(day+'T12:00').toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long',year:day.slice(0,4) === today.value.slice(0,4) ? undefined : 'numeric'})
}
const quickOpen = ref(false)
const { favorites } = useQuickFavorites()
function startHold() {
  clearTimeout(hold)
  hold = setTimeout(() => { quickOpen.value = true }, 480)
}
function endHold() { clearTimeout(hold) }
const actionId = ref(null)
let origin
function swipe(event, id) {
  const touch = event.changedTouches[0]
  if (!origin || Math.abs(touch.clientY-origin.y)>35) return
  const dx = touch.clientX-origin.x
  if (Math.abs(dx)>55) actionId.value = dx < 0 ? id : null
  origin = null
}
</script>

<template>
  <section class="balance-section dashboard-balance-section" aria-label="Resumen del balance">
    <div class="balance-grid overview-grid">
      <button type="button"
              class="balance-card balance-summary-card"
              :class="netBalance < 0 ? 'balance-negative' : 'balance-positive'"
              :aria-label="`${netBalanceTitle}: ${money(Math.abs(netBalance))}. Ver desglose completo`"
              @click="router.push({ name: 'balance' })"
      >
        <span>{{ netBalanceTitle }}</span>
        <strong>{{ money(Math.abs(netBalance)) }}</strong>
      </button>
      <button class="balance-card overview-card overview-card-neutral desktop-overview-card" @click="router.push({name: 'stats', query: { period: 'recent' }})">
        <span>Gastos del último mes</span>
        <strong>{{ money(lastMonthExpenses) }}</strong>
        <small>{{ comparison }} · periodo anterior</small>
      </button>
      <article class="balance-card overview-card overview-card-total desktop-overview-card">
        <span>Total gastado</span>
        <strong>{{ money(totalExpenses) }}</strong>
      </article>
      <button class="balance-card overview-card overview-card-neutral mobile-month-card" @click="router.push({name: 'stats', query: { period: 'current-month' }})">
        <span>Gastos de este mes</span>
        <strong>{{ money(currentMonthExpenses) }}</strong>
      </button>
    </div>
  </section>

  <details v-if="report.count" class="month-note">
    <summary>Resumen de {{ new Date(report.month+'-01T12:00').toLocaleDateString('es',{month:'long',year:'numeric'}) }} · {{ money(report.spent) }}</summary>
    <p>{{ report.change }} frente al mes anterior · {{ report.count }} gastos · {{ report.freeDays }} días sin gastos</p>
    <p>Mayor gasto por categoría · {{ category(report.category[0]).label }} ({{ money(report.category[1]/100) }})</p>
    <p v-if="report.saving?.[1] > 0">{{ money(report.saving[1]/100) }} menos en {{ category(report.saving[0]).label }}</p>
    <p v-if="report.place">Establecimiento más frecuente · {{ report.place[0] }} ({{ report.place[1] }})</p>
    <p v-if="report.limits">{{ report.met }} de {{ report.limits }} presupuestos cumplidos con los límites actuales</p>
    <RouterLink to="/estadisticas?period=last-month">Ver estadísticas</RouterLink>
  </details>
  <section v-if="pendingExpenses.length" class="pending-expenses" aria-labelledby="pending-expenses-heading">
    <h2 id="pending-expenses-heading">Pendientes de sincronizar <span>{{ pendingExpenses.length }}</span></h2>
    <div class="expense-list">
      <ExpenseCard
        v-for="expense in pendingExpenses"
        :key="expense.id"
        :expense="expense"
        :category="category(expense.category)"
        :place-icon="establishmentIcon(expense.place)"
        :payer-name="memberLabel(expense.paid_by_uid)"
        :participant-names="expense.applies_to_all ? '' : expense.participant_uids.map(memberLabel).join(', ')"
        :current-uid="user?.uid || ''"
        @edit="openExpense(expense)"
      />
    </div>
  </section>

  <div class="expense-list-heading">
    <h1>Movimientos</h1><span aria-hidden="true">{{ filteredSyncedExpenses.length }}</span>
    <button class="filter-toggle expense-filter-toggle"
            type="button"
            :aria-expanded="filtersOpen"
            :aria-label="filtersOpen ? 'Ocultar filtros' : 'Mostrar filtros'"
            :title="filtersOpen ? 'Ocultar filtros' : 'Mostrar filtros'"
            aria-controls="expense-filters"
            @click="filtersOpen = !filtersOpen"
    >
      <PhFunnel aria-hidden="true" :size="20" />
      <b v-if="activeFilterCount" class="expense-filter-count">{{ activeFilterCount }}</b>
    </button>
  </div>
  <div class="choice-strip" aria-label="Filtros rápidos">
    <button v-for="[key,label] in presets" :key="key" :aria-pressed="selected === key" @click="selectPreset(key)">{{ label }}</button>
  </div>
  <p v-if="activeFilterCount" class="result-total" role="status">Gastos {{ money(summary.spent) }} · Ingresos {{ money(summary.received) }} · Solo confirmados</p>
  <section v-show="filtersOpen" id="expense-filters" class="filter-accordion expense-filter-panel">
    <div class="filter-content">
      <div class="filters">
        <label class="filter-field search-field" for="expense-search">
          <span>Buscar movimientos</span>
          <input id="expense-search" v-model="filters.search" type="search" placeholder="Nombre, lugar, ciudad o etiqueta" />
        </label>
        <label class="filter-field filter-field-category" for="expense-category">
          <span>Categoría</span>
          <select id="expense-category" v-model="filters.category">
            <option value="">Todas las categorías</option>
            <option v-for="item in categories" :key="item.id" :value="item.id">{{ item.label }}</option>
          </select>
        </label>
        <label class="filter-field" for="expense-from"><span>Desde</span><input id="expense-from" v-model="filters.from" type="date" :max="filters.to || undefined" /></label>
        <label class="filter-field" for="expense-to"><span>Hasta</span><input id="expense-to" v-model="filters.to" type="date" :min="filters.from || undefined" /></label>
      </div>
      <p v-if="filters.from && filters.to && filters.from > filters.to" class="filter-hint" role="alert">La fecha final debe ser igual o posterior a la inicial.</p>
      <button v-if="activeFilterCount"
              class="clear-filters"
              type="button"
              @click="clearFilters"
      >
        Limpiar filtros
      </button>
    </div>
  </section>
  <p v-if="newExpensesCount" class="new-expense-notice" role="status">{{ newExpensesMessage }}</p>
  <section v-if="filteredSyncedExpenses.length" class="expense-list" aria-label="Lista de movimientos">
    <TransitionGroup name="movement">
    <div v-for="(expense,index) in visibleExpenses" :key="expense.id" class="movement-row">
      <div v-if="expense.occurred_at.slice(0,10) !== visibleExpenses[index-1]?.occurred_at.slice(0,10)" class="day-line">
        <time>{{ dayLabel(expense.occurred_at.slice(0,10)) }}</time>
        <span>Gastos {{ money(days.get(expense.occurred_at.slice(0,10)).spent) }}</span>
      </div>
      <div @touchstart.passive="origin = { x: $event.touches[0].clientX, y: $event.touches[0].clientY }" @touchend.passive="swipe($event, expense.id)">
      <ExpenseCard
      :expense="expense"
      :category="category(expense.category)"
      :place-icon="establishmentIcon(expense.place)"
      :payer-name="memberLabel(expense.paid_by_uid)"
      :participant-names="expense.applies_to_all ? '' : expense.participant_uids.map(memberLabel).join(', ')"
      :current-uid="user?.uid || ''"
      :is-new="newExpenseIds.includes(expense.id)"
      @edit="openExpense(expense)"
    />
      <div v-if="actionId === expense.id" class="choice-strip">
        <button @click="actionId = null; duplicateExpense(expense)">Duplicar</button>
        <button @click="actionId = null; deleteTarget = expense">Eliminar</button>
        <button @click="actionId = null">Cerrar</button>
      </div>
      </div>
    </div>
    </TransitionGroup>
    <div v-if="hasMoreExpenses"
         ref="loadMoreSentinel"
         class="load-more"
         aria-label="Más movimientos"
    >
      <button type="button" class="secondary" @click="loadMoreExpenses">Mostrar más movimientos</button>
    </div>
  </section>
  <section v-else-if="!pendingExpenses.length || activeFilterCount" class="empty-state">
    <PhReceipt aria-hidden="true" :size="40" /><h2>{{ expenses.length ? 'No hay resultados' : 'Tu primer gasto empieza aquí' }}</h2><p>{{ expenses.length ? 'Prueba a cambiar los filtros.' : 'Añade una compra, una factura o una cena para empezar.' }}</p>
    <button type="button" class="primary" @click="expenses.length ? clearFilters() : openExpense()">{{ expenses.length ? 'Limpiar filtros' : 'Añadir el primer movimiento' }}</button>
  </section>
  <BaseDialog v-if="quickOpen" class="quick-overlay" labelled-by="favorites-title" @click.self="quickOpen = false" @close="quickOpen = false">
    <section>
      <strong id="favorites-title">Gastos rápidos</strong>
      <button v-for="t in favorites" :key="t.created_by + ':' + t.id" @click="quickOpen = false; openExpense(); applyQuickExpenseTemplate(t)">{{ t.title }} {{ t.fields?.includes('amount') ? money(t.amount) : '' }}</button>
      <RouterLink to="/gastos-rapidos">Gestionar gastos rápidos</RouterLink>
      <button @click="quickOpen = false">Cerrar</button>
    </section>
  </BaseDialog>
  <button class="floating-add"
          type="button"
          title="Nuevo movimiento · Mantén pulsado para ver gastos rápidos"
          aria-label="Nuevo movimiento"
          @pointerdown="startHold" @pointerup="endHold" @pointerleave="endHold" @pointercancel="endHold"
          @contextmenu.prevent="quickOpen = true" @keydown.down.prevent="quickOpen = true"
          @click="!quickOpen && openExpense()"
  >
    <PhPlus aria-hidden="true" :size="30" weight="bold" />
  </button>
</template>
