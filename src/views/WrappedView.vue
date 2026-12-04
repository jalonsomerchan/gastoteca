<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGastotecaContext } from '../composables/gastotecaContext.js'
import { PhArrowDown } from '@phosphor-icons/vue'

const { expenses, user, group, category } = useGastotecaContext()
const year = 2026
const wrappedPage = ref(null)
const activeStep = ref(0)
let stepObserver
const wrappedCurrency = new Intl.NumberFormat('es-ES', {
  style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0,
})
const wrappedMoney = value => wrappedCurrency.format(Number(value || 0))
const monthNames = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(new Date(year, index, 1)))
const now = new Date()
const completedMonthCount = year < now.getFullYear() ? 12 : year === now.getFullYear() ? now.getMonth() : 0
const completedMonthNames = monthNames.slice(0, completedMonthCount)

const yearExpenses = computed(() => expenses.value.filter(expense => {
  return (expense.transaction_type || 'expense') === 'expense' &&
    !expense.confirmation_pending && String(expense.occurred_at || '').slice(0, 4) === String(year)
}))
const yearIncomes = computed(() => expenses.value.filter(expense => {
  return expense.transaction_type === 'income' &&
    !expense.confirmation_pending && String(expense.occurred_at || '').slice(0, 4) === String(year)
}))

const groupTotal = computed(() => yearExpenses.value.reduce((sum, expense) => sum + Number(expense.amount || 0), 0))

function personalShare(expense) {
  const uid = user.value?.uid
  if (!uid) return 0
  const assignedShare = (expense.participants || []).find(participant => participant.uid === uid)
  if (assignedShare) return Number(assignedShare.share_amount || 0)
  if (Array.isArray(expense.participant_uids) && expense.participant_uids.includes(uid)) {
    return Number(expense.amount || 0) / expense.participant_uids.length
  }
  return 0
}

const personalTotal = computed(() => yearExpenses.value.reduce((sum, expense) => sum + personalShare(expense), 0))
const personalExpenseCount = computed(() => yearExpenses.value.filter(expense => personalShare(expense) > 0).length)
const cobeeExpenses = computed(() => yearExpenses.value.filter(expense => expense.payment_method === 'cobee'))
const personalCobeeExpenseCount = computed(() => cobeeExpenses.value.filter(expense => personalShare(expense) > 0).length)
const personalCobeeSavings = computed(() => cobeeExpenses.value.reduce((sum, expense) => sum + personalShare(expense) * .3, 0))
const groupCobeeSavings = computed(() => cobeeExpenses.value.reduce((sum, expense) => sum + Number(expense.amount || 0) * .3, 0))

function soleParticipantUid(expense) {
  const uids = Array.isArray(expense.participant_uids) && expense.participant_uids.length
    ? expense.participant_uids
    : (expense.participants || []).map(participant => participant.uid)
  const uniqueUids = [...new Set(uids.filter(Boolean))]
  return expense.applies_to_all !== true && uniqueUids.length === 1 ? uniqueUids[0] : ''
}

const personalSoloExpenses = computed(() => yearExpenses.value
  .filter(expense => soleParticipantUid(expense) === user.value?.uid)
  .map(expense => ({ ...expense, spendAmount: personalShare(expense), displayTitle: expense.name || expense.place || category(expense.category).label }))
  .filter(expense => expense.spendAmount > 0)
  .sort((a, b) => b.spendAmount - a.spendAmount)
  .slice(0, 5))
const personalSoloCount = computed(() => yearExpenses.value.filter(expense => soleParticipantUid(expense) === user.value?.uid).length)
const personalSoloTotal = computed(() => yearExpenses.value.reduce((sum, expense) => sum + (soleParticipantUid(expense) === user.value?.uid ? personalShare(expense) : 0), 0))

function isBreakfast(expense) {
  const text = [expense.name, expense.details, ...(expense.tags || [])].filter(Boolean).join(' ')
  return /\b(desayun\w*|breakfasts?)\b/i.test(text)
}

const personalBreakfasts = computed(() => yearExpenses.value.filter(expense => isBreakfast(expense) && personalShare(expense) > 0))
const groupBreakfasts = computed(() => yearExpenses.value.filter(isBreakfast))
const personalBreakfastTotal = computed(() => personalBreakfasts.value.reduce((sum, expense) => sum + personalShare(expense), 0))
const groupBreakfastTotal = computed(() => groupBreakfasts.value.reduce((sum, expense) => sum + Number(expense.amount || 0), 0))

const groupIncomeTotal = computed(() => yearIncomes.value.reduce((sum, income) => sum + Number(income.amount || 0), 0))
const incomeByRecipient = computed(() => {
  const recipients = new Map()
  for (const income of yearIncomes.value) {
    const uid = income.paid_by_uid || 'group'
    const member = group.value?.members?.find(item => item.uid === uid)
    const current = recipients.get(uid) || { uid, name: member?.name || member?.email || (uid === 'group' ? 'Grupo' : 'Miembro'), count: 0, total: 0 }
    current.count += 1
    current.total += Number(income.amount || 0)
    recipients.set(uid, current)
  }
  return [...recipients.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'es'))
})

function largestExpenses(amountFor) {
  return yearExpenses.value
    .map(expense => ({
      ...expense,
      spendAmount: amountFor(expense),
      displayTitle: expense.name || expense.place || category(expense.category).label,
    }))
    .filter(expense => expense.spendAmount > 0)
    .sort((a, b) => b.spendAmount - a.spendAmount || String(b.occurred_at || '').localeCompare(String(a.occurred_at || '')))
    .slice(0, 5)
}

function grouped(field, labelFor, fallback, amountFor = expense => Number(expense.amount || 0)) {
  const totals = new Map()
  for (const expense of yearExpenses.value) {
    const amount = amountFor(expense)
    if (amount <= 0) continue
    const key = expense[field] || fallback
    totals.set(key, (totals.get(key) || 0) + amount)
  }
  return [...totals.entries()]
    .map(([key, total]) => ({ key, label: labelFor(key), total }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'es'))
}

const personalEstablishments = computed(() => grouped('place', value => value, 'Sin establecimiento', personalShare).slice(0, 5))
const groupEstablishments = computed(() => grouped('place', value => value, 'Sin establecimiento').slice(0, 5))
const personalCategories = computed(() => grouped('category', value => category(value).label, 'other', personalShare).slice(0, 5))
const groupCategories = computed(() => grouped('category', value => category(value).label, 'other').slice(0, 5))
const personalLargestExpenses = computed(() => largestExpenses(personalShare))
const groupLargestExpenses = computed(() => largestExpenses(expense => Number(expense.amount || 0)))
const personalMaxExpense = computed(() => personalLargestExpenses.value[0])
const groupMaxExpense = computed(() => groupLargestExpenses.value[0])

function monthlyTotals(amountFor) {
  return completedMonthNames.map((name, index) => {
    const month = String(index + 1).padStart(2, '0')
    const expensesInMonth = yearExpenses.value.filter(expense => String(expense.occurred_at || '').slice(0, 7) === `${year}-${month}`)
    const eligibleExpenses = expensesInMonth.filter(expense => amountFor(expense) > 0)
    const total = expensesInMonth.reduce((sum, expense) => sum + amountFor(expense), 0)
    return { month: name, total, expenseCount: eligibleExpenses.length }
  })
}

const personalMonthly = computed(() => monthlyTotals(personalShare))
const groupMonthly = computed(() => monthlyTotals(expense => Number(expense.amount || 0)))
const personalActiveMonths = computed(() => personalMonthly.value.filter(item => item.expenseCount > 0))
const groupActiveMonths = computed(() => groupMonthly.value.filter(item => item.expenseCount > 0))
const personalMonthlyAverage = computed(() => personalActiveMonths.value.length ? personalActiveMonths.value.reduce((sum, item) => sum + item.total, 0) / personalActiveMonths.value.length : 0)
const groupMonthlyAverage = computed(() => groupActiveMonths.value.length ? groupActiveMonths.value.reduce((sum, item) => sum + item.total, 0) / groupActiveMonths.value.length : 0)
const personalMaxMonth = computed(() => personalMonthly.value.reduce((best, item) => item.total > best.total ? item : best, { month: '', total: 0 }))
const groupMaxMonth = computed(() => groupMonthly.value.reduce((best, item) => item.total > best.total ? item : best, { month: '', total: 0 }))
const personalMaxCategory = computed(() => personalCategories.value[0])
const groupMaxCategory = computed(() => groupCategories.value[0])
const personalMaxEstablishment = computed(() => personalEstablishments.value[0])
const groupMaxEstablishment = computed(() => groupEstablishments.value[0])
const personalMaxMonthValue = computed(() => Math.max(1, ...personalMonthly.value.map(item => item.total)))
const groupMaxMonthValue = computed(() => Math.max(1, ...groupMonthly.value.map(item => item.total)))
const hasPersonalData = computed(() => personalExpenseCount.value > 0)

function scrollToStory() {
  const section = document.getElementById('wrapped-personal')
  if (!section) return
  section.scrollIntoView({ behavior: 'smooth', block: 'start' })
  section.focus({ preventScroll: true })
}

onMounted(() => {
  if (!wrappedPage.value || !('IntersectionObserver' in window)) return
  const steps = [...wrappedPage.value.querySelectorAll('.wrapped-step')]
  stepObserver = new IntersectionObserver(entries => {
    const mostVisible = entries
      .filter(entry => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
    if (mostVisible) activeStep.value = steps.indexOf(mostVisible.target)
  }, { root: wrappedPage.value, threshold: [0.55, 0.75] })
  steps.forEach(step => stepObserver.observe(step))
})

onBeforeUnmount(() => stepObserver?.disconnect())
</script>

<template>
  <div ref="wrappedPage" class="wrapped-page" role="region" aria-label="Wrapped 2026, historia por pasos">
    <section class="wrapped-cover wrapped-step" :class="{ 'is-active': activeStep === 0 }">
      <div class="wrapped-cover-top"><span class="wrapped-brand">La Gastoteca</span><span class="wrapped-edition">Edición {{ year }}</span></div>
      <p class="wrapped-eyebrow">Tu año en números</p>
      <h1>Tu Wrapped<br><span>{{ year }}</span></h1>
      <p class="wrapped-cover-copy">Tus gastos personales y los del grupo, en un recorrido por {{ year }}.</p>
      <button type="button" class="wrapped-scroll" @click="scrollToStory">Descubre tu año <PhArrowDown :size="18" weight="regular" /></button>
    </section>

    <section id="wrapped-personal" class="wrapped-part-intro wrapped-personal-intro wrapped-step" :class="{ 'is-active': activeStep === 1 }" tabindex="-1">
      <p class="wrapped-kicker">01 · Solo tú</p>
      <h2>Tu año, en primera persona</h2>
      <p>Solo cuentan los importes que te corresponden. Después, veremos cómo se movió el grupo entero.</p>
    </section>

    <section class="wrapped-story wrapped-total-story wrapped-step" :class="{ 'is-active': activeStep === 2 }">
      <p class="wrapped-kicker">01 · Tu total</p>
      <p class="wrapped-big-number">{{ wrappedMoney(personalTotal) }}</p>
      <h2>Esta es tu parte de los gastos de {{ year }}</h2>
      <p class="wrapped-detail">Repartida en {{ personalExpenseCount }} {{ personalExpenseCount === 1 ? 'gasto' : 'gastos' }} asignados a ti.</p>
      <p v-if="!hasPersonalData" class="wrapped-zero-note" role="status">Aún no hay gastos de {{ year }} asignados a ti.</p>
    </section>

    <section class="wrapped-story wrapped-cobee-story wrapped-cobee-personal wrapped-step" :class="{ 'is-active': activeStep === 3 }">
      <p class="wrapped-kicker">02 · Ahorros Cobee</p>
      <h2>Has ahorrado un total de</h2>
      <p class="wrapped-big-number">{{ wrappedMoney(personalCobeeSavings) }}</p>
      <p class="wrapped-detail">con Cobee, el 30 % de tu parte en {{ personalCobeeExpenseCount }} {{ personalCobeeExpenseCount === 1 ? 'gasto' : 'gastos' }} pagados con Cobee.</p>
    </section>

    <section class="wrapped-story wrapped-solo-story wrapped-step" :class="{ 'is-active': activeStep === 4 }">
      <p class="wrapped-kicker">03 · Gastos solo tuyos</p>
      <p class="wrapped-big-number">{{ wrappedMoney(personalSoloTotal) }}</p>
      <h2>Gastos que no se repartieron</h2>
      <p class="wrapped-detail">{{ personalSoloCount }} {{ personalSoloCount === 1 ? 'gasto asignado solo a ti' : 'gastos asignados solo a ti' }}, independientemente de quién los pagara. Se muestran los cinco mayores.</p>
      <ol v-if="personalSoloExpenses.length" class="wrapped-rank-list wrapped-spend-list">
        <li v-for="(item, index) in personalSoloExpenses" :key="item.id || item.occurred_at + item.displayTitle">
          <span class="wrapped-rank wrapped-spend-number">0{{ index + 1 }}</span><span class="wrapped-rank-description"><span class="wrapped-rank-label">{{ item.displayTitle }}</span><small>{{ item.place || 'Sin establecimiento' }} · {{ String(item.occurred_at || '').slice(0, 10) }}</small><span class="wrapped-rank-track" aria-hidden="true"><span :style="{ width: (item.spendAmount / personalSoloExpenses[0].spendAmount * 100) + '%' }"></span></span></span><strong>{{ wrappedMoney(item.spendAmount) }}</strong>
        </li>
      </ol>
      <p v-else class="wrapped-detail">No hay gastos individuales para mostrar.</p>
    </section>

    <section class="wrapped-story wrapped-breakfast-story wrapped-step" :class="{ 'is-active': activeStep === 5 }">
      <p class="wrapped-kicker">04 · Tus desayunos</p>
      <p class="wrapped-big-number">{{ personalBreakfasts.length }}</p>
      <h2>{{ personalBreakfasts.length === 1 ? 'desayuno' : 'desayunos' }} para ti</h2>
      <p class="wrapped-detail">Tu parte sumó {{ wrappedMoney(personalBreakfastTotal) }} en desayunos registrados.</p>
    </section>

    <section class="wrapped-story wrapped-highlight-story wrapped-highlight-expense wrapped-step" :class="{ 'is-active': activeStep === 6 }">
      <p class="wrapped-kicker">05 · Tu mayor gasto</p>
      <template v-if="personalMaxExpense">
        <h2>Tu gasto más alto del año</h2>
        <div class="wrapped-highlight-content"><strong>{{ wrappedMoney(personalMaxExpense.spendAmount) }}</strong><span>{{ personalMaxExpense.displayTitle }}</span><small>{{ personalMaxExpense.place || 'Sin establecimiento' }} · {{ String(personalMaxExpense.occurred_at || '').slice(0, 10) }}</small></div>
      </template>
      <p v-else class="wrapped-detail">Aún no tienes gastos asignados en {{ year }}.</p>
    </section>

    <section class="wrapped-story wrapped-ranking-story wrapped-spend-story wrapped-step" :class="{ 'is-active': activeStep === 7 }">
      <p class="wrapped-kicker">06 · Tus mayores gastos</p>
      <h2>Los gastos más grandes de tu parte</h2>
      <ol v-if="personalLargestExpenses.length" class="wrapped-rank-list wrapped-spend-list">
        <li v-for="(item, index) in personalLargestExpenses" :key="item.id || item.occurred_at + item.displayTitle">
          <span class="wrapped-rank wrapped-spend-number">0{{ index + 1 }}</span><span class="wrapped-rank-description"><span class="wrapped-rank-label">{{ item.displayTitle }}</span><small>{{ item.place || 'Sin establecimiento' }} · {{ String(item.occurred_at || '').slice(0, 10) }}</small><span class="wrapped-rank-track" aria-hidden="true"><span :style="{ width: (item.spendAmount / personalLargestExpenses[0].spendAmount * 100) + '%' }"></span></span></span><strong>{{ wrappedMoney(item.spendAmount) }}</strong>
        </li>
      </ol>
      <p v-else class="wrapped-detail">Aún no hay gastos asignados a ti.</p>
    </section>

    <section class="wrapped-story wrapped-highlight-story wrapped-highlight-place wrapped-step" :class="{ 'is-active': activeStep === 8 }">
      <p class="wrapped-kicker">07 · Donde más gastaste</p>
      <template v-if="personalMaxEstablishment">
        <h2>Este fue el lugar donde más gastaste</h2>
        <div class="wrapped-highlight-content"><strong>{{ wrappedMoney(personalMaxEstablishment.total) }}</strong><span>{{ personalMaxEstablishment.label }}</span><small>Tu establecimiento con mayor gasto acumulado</small></div>
      </template>
      <p v-else class="wrapped-detail">Aún no hay lugares con gastos asignados a ti.</p>
    </section>

    <section class="wrapped-story wrapped-ranking-story wrapped-step" :class="{ 'is-active': activeStep === 9 }">
      <p class="wrapped-kicker">08 · Tus establecimientos</p>
      <h2>Los lugares donde más gastaste</h2>
      <ol v-if="personalEstablishments.length" class="wrapped-rank-list">
        <li v-for="(item, index) in personalEstablishments" :key="item.key">
          <span class="wrapped-rank">0{{ index + 1 }}</span><span class="wrapped-rank-label">{{ item.label }}</span><strong>{{ wrappedMoney(item.total) }}</strong>
        </li>
      </ol>
      <p v-else class="wrapped-detail">Aún no hay establecimientos con importes asignados a ti.</p>
      <p v-if="personalMaxEstablishment" class="wrapped-punchline">{{ personalMaxEstablishment.label }} fue tu establecimiento principal</p>
    </section>

    <section class="wrapped-story wrapped-highlight-story wrapped-highlight-category wrapped-step" :class="{ 'is-active': activeStep === 10 }">
      <p class="wrapped-kicker">09 · Tu categoría principal</p>
      <template v-if="personalMaxCategory">
        <h2>La categoría en la que más gastaste</h2>
        <div class="wrapped-highlight-content"><strong>{{ wrappedMoney(personalMaxCategory.total) }}</strong><span>{{ personalMaxCategory.label }}</span><small>Tu categoría con mayor gasto acumulado</small></div>
      </template>
      <p v-else class="wrapped-detail">Aún no hay categorías con gastos asignados a ti.</p>
    </section>

    <section class="wrapped-story wrapped-category-story wrapped-step" :class="{ 'is-active': activeStep === 11 }">
      <p class="wrapped-kicker">10 · Tus categorías</p>
      <h2>Así repartiste tu parte de los gastos</h2>
      <div v-if="personalCategories.length" class="wrapped-category-grid">
        <article v-for="(item, index) in personalCategories" :key="item.key" class="wrapped-category-tile" :class="{ 'tile-1': index === 0 }">
          <span>{{ item.label }}</span><strong>{{ wrappedMoney(item.total) }}</strong>
        </article>
      </div>
      <p v-else class="wrapped-detail">Todavía no hay categorías con importes asignados a ti.</p>
      <p v-if="personalMaxCategory" class="wrapped-punchline">{{ personalMaxCategory.label }} fue tu categoría principal</p>
    </section>

    <section class="wrapped-story wrapped-month-story wrapped-step" :class="{ 'is-active': activeStep === 12 }">
      <p class="wrapped-kicker">11 · Tus meses</p>
      <h2>Tu año, mes a mes</h2>
      <div class="wrapped-month-insights">
        <article class="wrapped-month-average">
          <span>Media mensual</span>
          <strong>{{ wrappedMoney(personalMonthlyAverage) }}</strong>
          <small>En {{ personalActiveMonths.length }} {{ personalActiveMonths.length === 1 ? 'mes cerrado' : 'meses cerrados' }} con gastos asignados a ti</small>
        </article>
        <p v-if="personalMaxMonth.total" class="wrapped-month-callout">Tu mes más movido fue <strong>{{ personalMaxMonth.month }}</strong>, con {{ wrappedMoney(personalMaxMonth.total) }}.</p>
      </div>
      <div class="wrapped-month-chart" :style="{ gridTemplateColumns: 'repeat(' + Math.max(1, personalMonthly.length) + ', minmax(20px, 1fr))' }" role="img" aria-label="Tu parte de los gastos por mes, sin contar el mes en curso">
        <div v-for="(item, index) in personalMonthly" :key="item.month" class="wrapped-month-column" :class="{ 'is-peak': item.month === personalMaxMonth.month }" :title="item.month + ': ' + wrappedMoney(item.total)">
          <span class="wrapped-month-bar" :style="{ height: (item.total ? Math.max(5, item.total / personalMaxMonthValue * 100) : 2) + '%', '--bar-index': index }"></span>
          <span class="wrapped-month-label">{{ item.month.slice(0, 3) }}</span>
        </div>
      </div>
    </section>

    <section class="wrapped-part-intro wrapped-group-intro wrapped-step" :class="{ 'is-active': activeStep === 13 }">
      <p class="wrapped-kicker">02 · En equipo</p>
      <h2>El mismo año, visto por todo el grupo</h2>
      <p>Ahora sumamos el importe completo de cada gasto compartido.</p>
    </section>

    <section class="wrapped-story wrapped-group-story wrapped-step" :class="{ 'is-active': activeStep === 14 }">
      <p class="wrapped-kicker">01 · Total del grupo</p>
      <h2>Esto es lo que gastasteis entre todos</h2>
      <p class="wrapped-big-number">{{ wrappedMoney(groupTotal) }}</p>
      <p class="wrapped-detail">Suma de los gastos del grupo en {{ year }}.</p>
    </section>

    <section class="wrapped-story wrapped-cobee-story wrapped-cobee-group wrapped-step" :class="{ 'is-active': activeStep === 15 }">
      <p class="wrapped-kicker">02 · Ahorros Cobee del grupo</p>
      <h2>Habéis ahorrado un total de</h2>
      <p class="wrapped-big-number">{{ wrappedMoney(groupCobeeSavings) }}</p>
      <p class="wrapped-detail">con Cobee, el 30 % del total de {{ cobeeExpenses.length }} gastos pagados con Cobee.</p>
    </section>

    <section class="wrapped-story wrapped-breakfast-story wrapped-breakfast-group wrapped-step" :class="{ 'is-active': activeStep === 16 }">
      <p class="wrapped-kicker">03 · Desayunos del grupo</p>
      <p class="wrapped-big-number">{{ groupBreakfasts.length }}</p>
      <h2>{{ groupBreakfasts.length === 1 ? 'desayuno' : 'desayunos' }} en total</h2>
      <p class="wrapped-detail">El grupo sumó {{ wrappedMoney(groupBreakfastTotal) }} en desayunos registrados.</p>
    </section>

    <section class="wrapped-story wrapped-highlight-story wrapped-highlight-expense wrapped-step" :class="{ 'is-active': activeStep === 17 }">
      <p class="wrapped-kicker">04 · Mayor gasto del grupo</p>
      <template v-if="groupMaxExpense">
        <h2>Este fue el gasto más alto del grupo</h2>
        <div class="wrapped-highlight-content"><strong>{{ wrappedMoney(groupMaxExpense.spendAmount) }}</strong><span>{{ groupMaxExpense.displayTitle }}</span><small>{{ groupMaxExpense.place || 'Sin establecimiento' }} · {{ String(groupMaxExpense.occurred_at || '').slice(0, 10) }}</small></div>
      </template>
      <p v-else class="wrapped-detail">Aún no hay gastos registrados en {{ year }}.</p>
    </section>

    <section class="wrapped-story wrapped-ranking-story wrapped-spend-story wrapped-step" :class="{ 'is-active': activeStep === 18 }">
      <p class="wrapped-kicker">05 · Mayores gastos del grupo</p>
      <h2>Los gastos más grandes del grupo</h2>
      <ol v-if="groupLargestExpenses.length" class="wrapped-rank-list wrapped-spend-list">
        <li v-for="(item, index) in groupLargestExpenses" :key="item.id || item.occurred_at + item.displayTitle">
          <span class="wrapped-rank wrapped-spend-number">0{{ index + 1 }}</span><span class="wrapped-rank-description"><span class="wrapped-rank-label">{{ item.displayTitle }}</span><small>{{ item.place || 'Sin establecimiento' }} · {{ String(item.occurred_at || '').slice(0, 10) }}</small><span class="wrapped-rank-track" aria-hidden="true"><span :style="{ width: (item.spendAmount / groupLargestExpenses[0].spendAmount * 100) + '%' }"></span></span></span><strong>{{ wrappedMoney(item.spendAmount) }}</strong>
        </li>
      </ol>
      <p v-else class="wrapped-detail">Aún no hay gastos registrados.</p>
    </section>

    <section class="wrapped-story wrapped-highlight-story wrapped-highlight-place wrapped-step" :class="{ 'is-active': activeStep === 19 }">
      <p class="wrapped-kicker">06 · Lugar principal del grupo</p>
      <template v-if="groupMaxEstablishment">
        <h2>Este fue el lugar donde más gastó el grupo</h2>
        <div class="wrapped-highlight-content"><strong>{{ wrappedMoney(groupMaxEstablishment.total) }}</strong><span>{{ groupMaxEstablishment.label }}</span><small>Establecimiento con mayor gasto acumulado</small></div>
      </template>
      <p v-else class="wrapped-detail">Aún no hay lugares con gastos registrados.</p>
    </section>

    <section class="wrapped-story wrapped-ranking-story wrapped-step" :class="{ 'is-active': activeStep === 20 }">
      <p class="wrapped-kicker">07 · Establecimientos del grupo</p>
      <h2>Los lugares con más gasto del grupo</h2>
      <ol v-if="groupEstablishments.length" class="wrapped-rank-list">
        <li v-for="(item, index) in groupEstablishments" :key="item.key">
          <span class="wrapped-rank">0{{ index + 1 }}</span><span class="wrapped-rank-label">{{ item.label }}</span><strong>{{ wrappedMoney(item.total) }}</strong>
        </li>
      </ol>
      <p v-else class="wrapped-detail">Aún no hay establecimientos para mostrar.</p>
      <p v-if="groupMaxEstablishment" class="wrapped-punchline">{{ groupMaxEstablishment.label }} fue el establecimiento principal</p>
    </section>

    <section class="wrapped-story wrapped-highlight-story wrapped-highlight-category wrapped-step" :class="{ 'is-active': activeStep === 21 }">
      <p class="wrapped-kicker">08 · Categoría principal del grupo</p>
      <template v-if="groupMaxCategory">
        <h2>La categoría en la que más gastó el grupo</h2>
        <div class="wrapped-highlight-content"><strong>{{ wrappedMoney(groupMaxCategory.total) }}</strong><span>{{ groupMaxCategory.label }}</span><small>Categoría con mayor gasto acumulado</small></div>
      </template>
      <p v-else class="wrapped-detail">Aún no hay categorías con gastos registrados.</p>
    </section>

    <section class="wrapped-story wrapped-category-story wrapped-step" :class="{ 'is-active': activeStep === 22 }">
      <p class="wrapped-kicker">09 · Categorías del grupo</p>
      <h2>Así se repartió el gasto compartido</h2>
      <div v-if="groupCategories.length" class="wrapped-category-grid">
        <article v-for="(item, index) in groupCategories" :key="item.key" class="wrapped-category-tile" :class="{ 'tile-1': index === 0 }">
          <span>{{ item.label }}</span><strong>{{ wrappedMoney(item.total) }}</strong>
        </article>
      </div>
      <p v-else class="wrapped-detail">Todavía no hay categorías con gastos.</p>
      <p v-if="groupMaxCategory" class="wrapped-punchline">{{ groupMaxCategory.label }} fue la categoría principal</p>
    </section>

    <section class="wrapped-story wrapped-month-story wrapped-step" :class="{ 'is-active': activeStep === 23 }">
      <p class="wrapped-kicker">10 · Meses del grupo</p>
      <h2>Así se movió el gasto mes a mes</h2>
      <div class="wrapped-month-insights">
        <article class="wrapped-month-average">
          <span>Media mensual del grupo</span>
          <strong>{{ wrappedMoney(groupMonthlyAverage) }}</strong>
          <small>En {{ groupActiveMonths.length }} {{ groupActiveMonths.length === 1 ? 'mes cerrado' : 'meses cerrados' }} con gastos registrados</small>
        </article>
        <p v-if="groupMaxMonth.total" class="wrapped-month-callout">El mes más movido fue <strong>{{ groupMaxMonth.month }}</strong>, con {{ wrappedMoney(groupMaxMonth.total) }}.</p>
      </div>
      <div class="wrapped-month-chart" :style="{ gridTemplateColumns: 'repeat(' + Math.max(1, groupMonthly.length) + ', minmax(20px, 1fr))' }" role="img" aria-label="Gastos del grupo por mes, sin contar el mes en curso">
        <div v-for="(item, index) in groupMonthly" :key="item.month" class="wrapped-month-column" :class="{ 'is-peak': item.month === groupMaxMonth.month }" :title="item.month + ': ' + wrappedMoney(item.total)">
          <span class="wrapped-month-bar" :style="{ height: (item.total ? Math.max(5, item.total / groupMaxMonthValue * 100) : 2) + '%', '--bar-index': index }"></span>
          <span class="wrapped-month-label">{{ item.month.slice(0, 3) }}</span>
        </div>
      </div>
    </section>

    <section class="wrapped-story wrapped-income-story wrapped-step" :class="{ 'is-active': activeStep === 24 }">
      <p class="wrapped-kicker">11 · Ingresos del grupo</p>
      <p class="wrapped-big-number">{{ wrappedMoney(groupIncomeTotal) }}</p>
      <h2>{{ yearIncomes.length }} {{ yearIncomes.length === 1 ? 'ingreso registrado' : 'ingresos registrados' }}</h2>
      <p class="wrapped-detail">Así se repartieron entre quienes los recibieron.</p>
      <ol v-if="incomeByRecipient.length" class="wrapped-rank-list">
        <li v-for="(recipient, index) in incomeByRecipient" :key="recipient.uid">
          <span class="wrapped-rank">0{{ index + 1 }}</span><span class="wrapped-rank-label">{{ recipient.name }} · {{ recipient.count }} {{ recipient.count === 1 ? 'ingreso' : 'ingresos' }}</span><strong>{{ wrappedMoney(recipient.total) }}</strong>
        </li>
      </ol>
      <p v-else class="wrapped-detail">No hay ingresos registrados en {{ year }}.</p>
    </section>

    <footer class="wrapped-finale wrapped-step" :class="{ 'is-active': activeStep === 25 }"><p>Gracias por compartir este año<br><strong>Nos vemos en el siguiente</strong></p><span>La Gastoteca · {{ year }}</span></footer>
  </div>
</template>
