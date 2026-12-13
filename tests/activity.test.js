import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarMonth, monthlyReport, possibleDuplicate, totals, variation } from '../src/domain/activity.js'

const row = { name:'Cena', transaction_type:'expense', category:'food', amount:'12.45', occurred_at:'2024-02-29 21:00:00', place:'Bar' }

test('calendar periods cross new year and leap days', () => {
  assert.deepEqual(calendarMonth(-1,'2026-01-21'), { from:'2025-12-01', to:'2025-12-31' })
  assert.equal(calendarMonth(-1,'2024-03-30').to,'2024-02-29')
  assert.equal(variation(10,0),'Sin base de comparación')
})

test('reports separate income and pending items and aggregate category savings in cents', () => {
  const rows = [row, {...row, amount:0.05}, {...row, confirmation_pending:true}, {...row, offline_pending:true}, {...row,transaction_type:'income'}]
  assert.deepEqual(totals(rows), { spent:12.5, received:12.45 })
  const result = monthlyReport([...rows,{...row,amount:20,occurred_at:'2024-01-11'}],[{category:'food',monthly_limit:12.50}],'2024-03-10')
  assert.equal(result.freeDays,28)
  assert.equal(result.met,1)
  assert.deepEqual(result.saving,['food',750])
  assert.deepEqual(result.place,['Bar',2])
})

test('similar payments require matching type, cents, name or place and time', () => {
  assert.equal(possibleDuplicate([row],{...row,name:'Otra cena',occurred_at:'2024-02-29T21:59'}),row)
  for (const change of [{id:1},{transaction_type:'income'},{amount:12.46},{place:'Otro',name:'Otro'},{occurred_at:'2024-02-29T22:01'}])
    assert.ok(!possibleDuplicate([row],{...row,...change}))
})
