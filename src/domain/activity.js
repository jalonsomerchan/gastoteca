import { madridDateTime } from './dates.js'
import { sumMoney, toCents } from './money.js'

export function calendarMonth(offset = 0, today = madridDateTime()) {
  const [year, month] = today.split('-').map(Number)
  const date = day => new Date(Date.UTC(year, month - 1 + offset, day)).toISOString().slice(0, 10)
  return { from: date(1), to: new Date(Date.UTC(year, month + offset, 0)).toISOString().slice(0, 10) }
}

export function totals(rows) {
  const expenses = [], incomes = []
  for (const row of rows) {
    if (row.confirmation_pending || row.offline_pending) continue
    ;(row.transaction_type === 'income' ? incomes : expenses).push(row.amount)
  }
  return { spent: sumMoney(expenses), received: sumMoney(incomes) }
}

export function variation(current, previous) {
  if (!previous) return current ? 'Sin base de comparación' : 'Sin cambios'
  return ((current / previous - 1) * 100).toLocaleString('es', { maximumFractionDigits: 1, signDisplay: 'exceptZero' }) + ' %'
}

export function monthlyReport(rows, budgets = [], today = madridDateTime()) {
  const range = calendarMonth(-1, today)
  const prior = calendarMonth(-2, today)
  const byCategory = new Map(), places = new Map(), dates = new Set()
  const valid = rows.filter(r => !r.confirmation_pending && !r.offline_pending && r.transaction_type !== 'income')
  const month = valid.filter(r => r.occurred_at.startsWith(range.from.slice(0,7)))
  const previous = valid.filter(r => r.occurred_at.startsWith(prior.from.slice(0,7)))
  for (const r of month) {
    byCategory.set(r.category, (byCategory.get(r.category) || 0) + toCents(r.amount))
    if (r.place) places.set(r.place, (places.get(r.place) || 0) + 1)
    dates.add(r.occurred_at.slice(0,10))
  }
  const top = map => [...map].sort((a,b) => b[1] - a[1])[0]
  const spent = totals(month).spent
  const savings = new Map()
  for (const r of previous) savings.set(r.category, (savings.get(r.category) || 0) + toCents(r.amount))
  for (const [key, cents] of byCategory) savings.set(key, (savings.get(key) || 0) - cents)
  return {
    month: range.from.slice(0,7), spent, change: variation(spent, totals(previous).spent),
    count: month.length, freeDays: Number(range.to.slice(-2)) - dates.size,
    category: top(byCategory), saving: top(savings), place: top(places),
    met: budgets.filter(b => (byCategory.get(b.category) || 0) <= toCents(b.monthly_limit)).length,
    limits: budgets.length,
  }
}

export function possibleDuplicate(rows, draft) {
  const norm = s => String(s || '').trim().toLowerCase()
  const time = s => Date.parse(String(s).replace(' ', 'T') + 'Z')
  return !draft.id && Number(draft.amount) > 0 && rows.find(row =>
    (row.transaction_type || 'expense') === draft.transaction_type &&
    toCents(row.amount) === toCents(draft.amount) &&
    Math.abs(time(row.occurred_at) - time(draft.occurred_at)) <= 3600000 &&
    ((norm(draft.name) && norm(row.name) === norm(draft.name)) ||
     (norm(draft.place) && norm(row.place) === norm(draft.place))))
}
