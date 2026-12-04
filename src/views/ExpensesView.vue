<script setup>
import { computed } from 'vue'
import { sumMoney } from '../domain/money.js'
import { recentMonthRange } from '../domain/dates.js'
import ExpenseCard from '../components/expenses/ExpenseCard.vue'
import { useGastotecaContext } from '../composables/gastotecaContext.js'
import { PhFunnel, PhReceipt, PhPlus } from '@phosphor-icons/vue'

const {
  router,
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
const lastMonthExpenses = computed(() => {
  const range = recentMonthRange()
  return sumMoney(expenseItems.value.filter(expense => {
    const occurredAt = String(expense.occurred_at || '').replace('T', ' ')
    return !expense.confirmation_pending && occurredAt >= range.from && occurredAt <= range.to
  }).map(expense => expense.amount))
})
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
      <article class="balance-card overview-card overview-card-neutral desktop-overview-card">
        <span>Gastos del último mes</span>
        <strong>{{ money(lastMonthExpenses) }}</strong>
      </article>
      <article class="balance-card overview-card overview-card-total desktop-overview-card">
        <span>Total gastado</span>
        <strong>{{ money(totalExpenses) }}</strong>
      </article>
    </div>
  </section>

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
    <ExpenseCard
      v-for="expense in visibleExpenses"
      :key="expense.id"
      :expense="expense"
      :category="category(expense.category)"
      :place-icon="establishmentIcon(expense.place)"
      :payer-name="memberLabel(expense.paid_by_uid)"
      :participant-names="expense.applies_to_all ? '' : expense.participant_uids.map(memberLabel).join(', ')"
      :current-uid="user?.uid || ''"
      :is-new="newExpenseIds.includes(expense.id)"
      @edit="openExpense(expense)"
    />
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
  <button class="floating-add"
          type="button"
          title="Nuevo movimiento"
          aria-label="Nuevo movimiento"
          @click="openExpense()"
  >
    <PhPlus aria-hidden="true" :size="30" weight="bold" />
  </button>
</template>
