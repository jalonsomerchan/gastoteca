import { possibleDuplicate } from '../domain/activity.js'
import { allocateUnits, toCents } from '../domain/money.js'
import { isPositiveAmount, splitValidation, equalShareCents } from '../domain/validation.js'
import { postJson } from '../lib/api.js'
import { historyFieldLabels, paymentMethodLabel } from '../domain/catalogs.js'
import { money, dateLabel, normalizeName } from '../utils/formatters.js'
import { computed, nextTick, ref, watch } from 'vue'

function hasEqualParticipantShares(expense) {
  const participants = expense.participants || []
  if (!participants.length) return false

  const count = participants.length
  const expected = Array.from({ length: count }, (_, index) => equalShareCents(expense.amount, count, index)).sort((a, b) => a - b)
  const actual = participants.map(participant => toCents(participant.share_amount)).sort((a, b) => a - b)
  return actual.length === expected.length && actual.every((amount, index) => amount === expected[index])
}

function participantSharesForDraft(expense, shareMode) {
  const participants = expense.participants || []
  if (shareMode !== 'percent') {
    return Object.fromEntries(participants.map(participant => [participant.uid, Number(participant.share_amount).toFixed(2)]))
  }

  const weights = participants.map(participant => Math.max(0, toCents(participant.share_amount) || 0))
  const percentages = allocateUnits(10000, weights.some(weight => weight > 0) ? weights : participants.map(() => 1))
  return Object.fromEntries(participants.map((participant, index) => [participant.uid, (percentages[index] / 100).toFixed(2)]))
}

export function useExpenses({
  error,
  expenseHistoryForId,
  expenseHistoryEntries,
  quickExpenseMode,
  quickAmount,
  quickExpenseTemplates,
  quickTemplateEditorOpen,
  quickTemplateEditorReturnToManager,
  quickTemplatePromptOpen,
  quickTemplateDraft,
  quickTemplatePrompt,
  tagInput,
  draft,
  emptyDraft,
  currentMember,
  memberOptions,
  group,
  modalOpen,
  locationStatus,
  expenseHistoryLoading,
  freshToken,
  category,
  memberLabel,
  quickAmountInput,
  saving,
  expenses,
  stats,
  settlements,
  pairBalances,
  flash,
  splitMembers,
  deleteTarget,
  loadNotifications,
}) {
  let expenseHistoryRequestId = 0
  const ownedQuickExpenseTemplates = computed(() => quickExpenseTemplates.value.filter(canEditQuickExpenseTemplate))

  function canEditQuickExpenseTemplate(template) {
    return template.can_edit !== false && (!template.created_by || template.created_by === currentMember.value?.uid)
  }

  function requireOwnQuickExpenseTemplate(template) {
    if (canEditQuickExpenseTemplate(template)) return true
    error.value = 'Solo quien creó este gasto rápido puede modificarlo.'
    return false
  }

  const duplicate = computed(() => possibleDuplicate(expenses.value, draft))
  const recovered = ref(null)
  const draftKey = computed(() => 'gastoteca.draft.' + group.value?.id + '.' + currentMember.value?.uid)
  function discardDraft() {
    recovered.value = null
    try { localStorage.removeItem(draftKey.value) } catch { /* Storage unavailable */ }
  }
  function resumeDraft() {
    Object.assign(draft, editableFields(recovered.value))
    recovered.value = null
  }
  watch(draft, () => {
    if (!modalOpen.value || !currentMember.value?.uid || draft.id || recovered.value || quickExpenseMode.value ||
        quickTemplateEditorOpen.value || quickTemplatePromptOpen.value || !draft.transaction_type) return
    try { localStorage.setItem(draftKey.value, JSON.stringify(editableFields(draft))) } catch { /* Storage unavailable */ }
  })
  function openExpense(expense = null) {
    recovered.value = null
    if (!expense && currentMember.value?.uid) {
      try { recovered.value = JSON.parse(localStorage.getItem(draftKey.value)) } catch { /* No draft */ }
    }
    error.value = ''
    expenseHistoryForId.value = 0
    expenseHistoryEntries.value = []
    quickExpenseMode.value = false
    quickTemplateEditorOpen.value = false
    quickTemplatePromptOpen.value = false
    quickAmount.value = ''
    tagInput.value = ''
    const defaultPayerUid = currentMember.value?.uid || memberOptions.value[0]?.uid || ''
    const shareMode = expense
      ? ['equal', 'amount', 'percent'].includes(expense.share_mode)
        ? expense.share_mode
        : hasEqualParticipantShares(expense) ? 'equal' : 'amount'
      : 'equal'
    const participantShares = expense ? participantSharesForDraft(expense, shareMode) : {}
    const defaults = emptyDraft()
    for (const key of Object.keys(draft)) if (!(key in defaults)) delete draft[key]
    Object.assign(draft, defaults, expense ? {
      ...expense,
      transaction_type: expense.transaction_type || 'expense',
      amount: Number(expense.amount).toFixed(2),
      occurred_at: expense.occurred_at.replace(' ', 'T').slice(0, 16),
      participant_uids: [...(expense.participant_uids || expense.participants?.map(participant => participant.uid) || [])],
      participant_shares: participantShares,
      share_mode: shareMode,
      tags: [...(expense.tags || [])],
      recurrence: 'none',
    } : {
      paid_by_type: 'person',
      paid_by_uid: defaultPayerUid,
    })
    if (!draft.paid_by_uid) draft.paid_by_uid = defaultPayerUid
    if (!expense) draft.city = group.value?.default_city || ''
    modalOpen.value = true
    locationStatus.value = ''
  }

  function editableFields(row) {
    return Object.fromEntries(Object.keys(emptyDraft()).filter(k => k in row).map(k => [k, row[k]]))
  }

  function duplicateExpense(row) {
    const copy = editableFields(row)
    openExpense({ ...copy, id: '', occurred_at: emptyDraft().occurred_at, is_quick: false,
      participants: row.participants })
    delete draft.participants
  }

  const undoAvailable = ref(false)
  let undo, timer
  function remember(row, removed = false) {
    clearTimeout(timer)
    undo = null
    undoAvailable.value = false
    if (!row || row.confirmation_pending || row.offline_pending) return
    const snapshot = JSON.parse(JSON.stringify(row))
    undo = { snapshot, removed, owner: currentMember.value?.uid, groupId: group.value?.id,
      after: JSON.stringify(expenses.value.find(r => r.id === row.id)) }
    undoAvailable.value = true
    timer = setTimeout(() => { undo = null; undoAvailable.value = false }, 8000)
    timer.unref?.()
  }

  async function undoExpense() {
    if (!undo || saving.value) return
    const { snapshot, removed, owner, groupId, after } = undo
    remember(null)
    if (owner !== currentMember.value?.uid || groupId !== group.value?.id ||
        after !== JSON.stringify(expenses.value.find(r => r.id === snapshot.id))) {
      error.value = 'El movimiento ha cambiado. Revisa el listado antes de continuar.'
      return
    }
    saving.value = true
    try {
      const mode = snapshot.share_mode || (hasEqualParticipantShares(snapshot) ? 'equal' : 'amount')
      const data = await postJson('gastoteca/save_expense', await freshToken(true), {
        ...editableFields(snapshot), id: removed ? '' : snapshot.id, recurrence: 'none',
        occurred_at: snapshot.occurred_at.replace(' ', 'T'), share_mode: mode,
        participant_uids: snapshot.participant_uids || snapshot.participants?.map(p => p.uid) || [],
        participant_shares: participantSharesForDraft(snapshot, mode),
      })
      expenses.value = data.expenses
      stats.value = data.stats
      settlements.value = data.settlements || settlements.value
      pairBalances.value = data.pair_balances || null
      if (data.group) group.value = data.group
      flash(removed ? 'Movimiento recuperado como nuevo.' : 'Cambios deshechos.')
    } catch (reason) { error.value = reason.message }
    finally { saving.value = false }
  }

  function closeExpenseModal() {
    if (modalOpen.value && !draft.id && !recovered.value && !quickTemplateEditorOpen.value && !quickExpenseMode.value) discardDraft()
    modalOpen.value = false
    quickExpenseMode.value = false
    quickTemplateEditorOpen.value = false
    quickTemplateEditorReturnToManager.value = false
    quickTemplatePromptOpen.value = false
    quickAmount.value = ''
    expenseHistoryForId.value = 0
    expenseHistoryEntries.value = []
  }

  async function loadExpenseHistory(expenseId) {
    const requestId = ++expenseHistoryRequestId
    expenseHistoryForId.value = Number(expenseId)
    expenseHistoryEntries.value = []
    expenseHistoryLoading.value = true
    try {
      const data = await postJson('gastoteca/expense_history', await freshToken(true), { id: expenseId })
      if (requestId === expenseHistoryRequestId) expenseHistoryEntries.value = data.history || []
    } catch (reason) {
      error.value = reason.message
      expenseHistoryForId.value = 0
    } finally {
      if (requestId === expenseHistoryRequestId) expenseHistoryLoading.value = false
    }
  }

  function historyChangeEntries(entry) {
    return Object.entries(entry.changes || {}).map(([field, values]) => ({ field, label: historyFieldLabels[field] || field, ...values }))
  }

  function historyValue(field, value) {
    if (value === null || value === undefined || value === '') return '—'
    if (field === 'amount') return money(value)
    if (field === 'transaction_type') return value === 'income' ? 'Ingreso' : 'Gasto'
    if (field === 'share_mode') return ({ equal: 'Dividir igualmente', amount: 'Por cantidad', percent: 'Por porcentaje' })[value] || String(value)
    if (field === 'category') return category(value).label
    if (field === 'occurred_at') return dateLabel(value)
    if (field === 'payment_method') return paymentMethodLabel(value)
    if (field === 'paid_by_type') return value === 'all' ? 'Todo el grupo' : 'Una persona'
    if (field === 'paid_by_uid') return memberLabel(value)
    if (field === 'applies_to_all' || field === 'is_quick') return value ? 'Sí' : 'No'
    if (field === 'participant_uids') return value.length ? value.map(memberLabel).join(', ') : 'Nadie'
    if (field === 'participants') return value.length ? value.map((item) => `${memberLabel(item.uid)}: ${money(item.share_amount)}`).join(' · ') : 'Sin reparto'
    if (field === 'tags') return value.length ? value.join(', ') : 'Sin etiquetas'
    return Array.isArray(value) ? value.join(', ') : String(value)
  }

  function startQuickExpense() {
    quickTemplateEditorOpen.value = false
    quickTemplatePromptOpen.value = false
    quickExpenseMode.value = true
    quickAmount.value = ''
    nextTick(() => quickAmountInput.value?.focus())
  }

  function openQuickTemplateEditor(template = null, returnToManager = false) {
    error.value = ''
    if (template && !requireOwnQuickExpenseTemplate(template)) return
    quickTemplateEditorReturnToManager.value = returnToManager
    if (returnToManager) modalOpen.value = true
    quickExpenseMode.value = false
    quickTemplatePromptOpen.value = false
    quickTemplateEditorOpen.value = true
    const defaultPayerUid = currentMember.value?.uid || memberOptions.value[0]?.uid || ''
    Object.assign(quickTemplateDraft, {
      id: template?.id || '',
      title: template?.title || '',
      icon: template?.icon || 'mdi:lightning-bolt-outline',
      visibility: template?.visibility === 'group' ? 'group' : 'private',
      active: template?.active !== false,
      sort_order: template?.sort_order ?? ownedQuickExpenseTemplates.value.length,
      fields: [...(template?.fields || ['name', 'amount', 'category', 'paid_by_type'])],
      name: template?.name || '',
      amount: template?.amount ?? '',
      category: template?.category || 'other',
      place: template?.place || '',
      city: template?.city || group.value?.default_city || '',
      details: template?.details || '',
      payment_method: template?.payment_method || group.value?.default_payment_method || 'card',
      paid_by_type: template?.paid_by_type || 'person',
      paid_by_uid: template?.paid_by_uid || defaultPayerUid,
      applies_to_all: template?.applies_to_all ?? true,
      participant_uids: [...(template?.participant_uids || [])],
      share_mode: template?.share_mode || 'equal',
      participant_shares: { ...(template?.participant_shares || {}) },
      tags_text: (template?.tags || []).join(', '),
      recurrence: template?.recurrence || 'none',
      occurred_at: template?.occurred_at || '',
    })
  }

  function cancelQuickTemplateEditor() {
    if (quickTemplateEditorReturnToManager.value) closeExpenseModal()
    else quickTemplateEditorOpen.value = false
  }

  async function saveQuickExpenseTemplates(templates, notice = '') {
    if (saving.value) return false
    saving.value = true
    error.value = ''
    const orderedTemplates = templates.filter(canEditQuickExpenseTemplate).map((template, sort_order) => ({
      ...template,
      active: template.active !== false,
      sort_order,
    }))
    try {
      const data = await postJson('gastoteca/save_quick_expense_templates', await freshToken(true), { templates: orderedTemplates })
      quickExpenseTemplates.value = data.templates || [...orderedTemplates, ...quickExpenseTemplates.value.filter(template => !canEditQuickExpenseTemplate(template))]
      if (notice) flash(notice)
      return true
    } catch (reason) {
      error.value = reason.message
      return false
    } finally {
      saving.value = false
    }
  }

  async function saveQuickExpenseTemplate() {
    if (saving.value) return
    error.value = ''
    const template = quickTemplateDraft
    const cleanText = value => String(value ?? '').trim()
    const fields = [...new Set(template.fields)]
    const title = cleanText(template.title).slice(0, 60)
    const name = cleanText(template.name)
    if (!title) {
      error.value = 'Pon un nombre para este gasto rápido.'
      return
    }
    if (!fields.length) {
      error.value = 'Elige al menos un campo para guardar automáticamente.'
      return
    }
    if (fields.includes('name') && !name) {
      error.value = 'Añade el nombre del gasto o desmarca ese campo.'
      return
    }
    if (fields.includes('amount') && !isPositiveAmount(template.amount)) {
      error.value = 'Añade un importe válido o desmarca ese campo.'
      return
    }
    if (fields.includes('paid_by_type') && template.paid_by_type === 'person' && !memberOptions.value.some(member => member.uid === template.paid_by_uid)) {
      error.value = 'Selecciona quién paga este gasto rápido.'
      return
    }
    const participantUids = template.applies_to_all
      ? memberOptions.value.map(member => member.uid)
      : template.participant_uids.filter(uid => memberOptions.value.some(member => member.uid === uid))
    if (fields.includes('participants') && !participantUids.length) {
      error.value = 'Selecciona al menos una persona para repartir este gasto.'
      return
    }
    if (!template.id && ownedQuickExpenseTemplates.value.length >= 12) {
      error.value = 'Ya has creado el máximo de 12 gastos rápidos.'
      return
    }

    const savedTemplate = {
      id: template.id || globalThis.crypto?.randomUUID?.() || `quick-${Date.now()}`,
      title,
      icon: template.icon || 'mdi:lightning-bolt-outline',
      visibility: template.visibility === 'group' ? 'group' : 'private',
      created_by: currentMember.value?.uid || '',
      fields,
      name,
      amount: template.amount === '' ? '' : Number(template.amount).toFixed(2),
      category: template.category || 'other',
      place: cleanText(template.place),
      city: cleanText(template.city),
      details: cleanText(template.details),
      payment_method: template.payment_method,
      paid_by_type: template.paid_by_type,
      paid_by_uid: template.paid_by_type === 'person' ? template.paid_by_uid : '',
      applies_to_all: template.applies_to_all,
      participant_uids: template.applies_to_all ? [] : participantUids,
      share_mode: template.share_mode,
      participant_shares: template.share_mode === 'equal' ? {} : { ...template.participant_shares },
      tags: cleanText(template.tags_text).split(',').map(tag => tag.trim()).filter(Boolean).slice(0, 10),
      recurrence: template.recurrence,
      occurred_at: template.occurred_at,
      active: template.active !== false,
      sort_order: Number.isInteger(template.sort_order) ? template.sort_order : ownedQuickExpenseTemplates.value.length,
    }

    const templates = [...ownedQuickExpenseTemplates.value]
    const existingIndex = templates.findIndex(item => item.id === savedTemplate.id)
    if (existingIndex >= 0) templates[existingIndex] = savedTemplate
    else templates.push(savedTemplate)
    if (!await saveQuickExpenseTemplates(templates)) return
    quickTemplateEditorOpen.value = false
    if (quickTemplateEditorReturnToManager.value) closeExpenseModal()
    flash('Gasto rápido guardado.')
  }

  async function deleteQuickExpenseTemplate(template) {
    if (!requireOwnQuickExpenseTemplate(template)) return false
    const templates = ownedQuickExpenseTemplates.value.filter(item => item.id !== template.id)
    return saveQuickExpenseTemplates(templates, `«${template.title}» eliminado.`)
  }

  async function applyQuickExpenseTemplate(template) {
    quickTemplateEditorOpen.value = false
    quickTemplatePromptOpen.value = false
    const fields = new Set(template.fields || [])
    const defaultPayerUid = currentMember.value?.uid || memberOptions.value[0]?.uid || ''
    Object.assign(draft, emptyDraft(), {
      transaction_type: 'expense',
      name: fields.has('name') ? template.name : '',
      amount: fields.has('amount') ? String(template.amount) : '',
      category: fields.has('category') ? template.category : 'other',
      place: fields.has('place') ? template.place : '',
      city: fields.has('city') ? template.city : (group.value?.default_city || ''),
      details: fields.has('details') ? template.details : '',
      payment_method: fields.has('payment_method') ? template.payment_method : (group.value?.default_payment_method || 'card'),
      paid_by_type: fields.has('paid_by_type') ? template.paid_by_type : 'person',
      paid_by_uid: fields.has('paid_by_type') && template.paid_by_type === 'person' && memberOptions.value.some(member => member.uid === template.paid_by_uid)
        ? template.paid_by_uid
        : defaultPayerUid,
      applies_to_all: fields.has('participants') ? Boolean(template.applies_to_all) : true,
      participant_uids: fields.has('participants') && !template.applies_to_all
        ? template.participant_uids.filter(uid => memberOptions.value.some(member => member.uid === uid))
        : [],
      participant_shares: fields.has('participants') ? { ...(template.participant_shares || {}) } : {},
      share_mode: fields.has('participants') ? (template.share_mode || 'equal') : 'equal',
      tags: fields.has('tags') ? [...(template.tags || [])] : [],
      recurrence: fields.has('recurrence') ? template.recurrence : 'none',
      occurred_at: fields.has('occurred_at') && template.occurred_at ? template.occurred_at : emptyDraft().occurred_at,
      is_quick: false,
    })
    quickExpenseMode.value = false
    modalOpen.value = true
    locationStatus.value = ''
    if (!fields.has('name')) return

    const askAmount = !fields.has('amount')
    const askPayer = !fields.has('paid_by_type')
    if (askAmount || askPayer) {
      Object.assign(quickTemplatePrompt, {
        templateId: template.id,
        title: template.title,
        askAmount,
        askPayer,
        amount: '',
        paid_by_type: 'person',
        paid_by_uid: currentMember.value?.uid || memberOptions.value[0]?.uid || '',
      })
      quickTemplatePromptOpen.value = true
      return
    }
    if (duplicate.value) { quickTemplatePromptOpen.value = false; return }
    await saveExpense()
  }

  async function saveQuickExpenseTemplatePrompt() {
    if (saving.value) return
    error.value = ''
    if (quickTemplatePrompt.askAmount) {
      if (!isPositiveAmount(quickTemplatePrompt.amount)) {
        error.value = 'Añade un importe entre 0,01 y 99.999.999 €, con un máximo de dos decimales.'
        return
      }
      draft.amount = Number(quickTemplatePrompt.amount).toFixed(2)
    }
    if (quickTemplatePrompt.askPayer) {
      if (quickTemplatePrompt.paid_by_type === 'person' && !memberOptions.value.some(member => member.uid === quickTemplatePrompt.paid_by_uid)) {
        error.value = 'Selecciona quién ha pagado el gasto.'
        return
      }
      draft.paid_by_type = quickTemplatePrompt.paid_by_type === 'all' ? 'all' : 'person'
      draft.paid_by_uid = draft.paid_by_type === 'all' ? '' : quickTemplatePrompt.paid_by_uid
    }
    if (duplicate.value) { quickTemplatePromptOpen.value = false; return }
    await saveExpense()
  }

  const quickDuplicate = computed(() => quickExpenseMode.value && possibleDuplicate(expenses.value, {
    name: 'Gasto rápido', amount: quickAmount.value, transaction_type: 'expense', occurred_at: emptyDraft().occurred_at,
  }))

  async function saveQuickExpense() {
    if (saving.value) return
    error.value = ''
    const amount = Number(quickAmount.value)
    if (!isPositiveAmount(quickAmount.value)) {
      error.value = 'Añade un importe entre 0,01 y 99.999.999 €, con un máximo de dos decimales.'
      return
    }

    saving.value = true
    try {
      const quickDraft = {
        ...emptyDraft(),
        transaction_type: 'expense',
        name: 'Gasto rápido',
        category: 'other',
        city: group.value?.default_city || 'Sin ciudad',
        amount: amount.toFixed(2),
        paid_by_type: 'person',
        paid_by_uid: currentMember.value?.uid || memberOptions.value[0]?.uid || '',
        applies_to_all: true,
        participant_uids: [],
        is_quick: true,
      }
      const data = await postJson('gastoteca/save_expense', await freshToken(true), quickDraft)
      expenses.value = data.expenses
      stats.value = data.stats
      settlements.value = data.settlements || settlements.value
      pairBalances.value = Array.isArray(data.pair_balances) ? data.pair_balances : null
      if (data.group) group.value = data.group
      closeExpenseModal()
      flash('Gasto rápido guardado. Puedes completarlo desde la lista.')
    } catch (reason) {
      error.value = reason.message
    } finally {
      saving.value = false
    }
  }

  function selectFrequentName(suggestion) {
    let profile = suggestion
    if (suggestion.items?.length) {
      const configurations = new Map()
      suggestion.items.forEach((item) => {
        const key = JSON.stringify([
          item.category,
          item.paid_by_type,
          item.paid_by_uid || '',
          Boolean(item.applies_to_all),
          item.participant_uids || [],
        ])
        if (!configurations.has(key)) configurations.set(key, { item, count: 0 })
        configurations.get(key).count += 1
      })
      profile = [...configurations.values()].sort((a, b) => b.count - a.count)[0].item
    }

    draft.name = suggestion.name
    draft.category = profile.category || 'other'
    draft.paid_by_type = profile.paid_by_type || 'person'
    draft.paid_by_uid = memberOptions.value.some((member) => member.uid === profile.paid_by_uid)
      ? profile.paid_by_uid
      : (currentMember.value?.uid || memberOptions.value[0]?.uid || '')
    draft.applies_to_all = profile.applies_to_all ?? true
    const validParticipants = (profile.participant_uids || []).filter((uid) => memberOptions.value.some((member) => member.uid === uid))
    draft.participant_uids = validParticipants
    if (!draft.applies_to_all && !validParticipants.length) draft.applies_to_all = true
  }

  function setShareMode(mode) {
    const previousMode = draft.share_mode
    const members = splitMembers.value
    const previousValues = members.map((member, index) => toCents(shareValue(member, index)) || 0)
    draft.share_mode = mode
    if (mode === 'equal') return
    const target = mode === 'percent' ? 10000 : toCents(draft.amount) || 0
    const weights = previousValues.some(value => value > 0) ? previousValues : members.map(() => 1)
    const shares = previousMode === mode ? previousValues : allocateUnits(target, weights)
    draft.participant_shares = Object.fromEntries(members.map((member, index) => [member.uid, (shares[index] / 100).toFixed(2)]))
  }

  function shareValue(member, index) {
    if (draft.share_mode === 'equal') {
      const original = expenses.value.find(expense => expense.id === draft.id && expense.share_mode === 'equal')
      const participants = original?.participants || []
      if (original && toCents(original.amount) === toCents(draft.amount) && participants.length === splitMembers.value.length &&
          participants.every(participant => toCents(participant.share_amount) >= 0 && splitMembers.value.some(member => member.uid === participant.uid)) &&
          participants.reduce((sum, participant) => sum + toCents(participant.share_amount), 0) === toCents(draft.amount)) {
        return Number(participants.find(participant => participant.uid === member.uid).share_amount).toFixed(2)
      }
      return (equalShareCents(draft.amount, splitMembers.value.length, index) / 100).toFixed(2)
    }
    const value = draft.participant_shares[member.uid]
    if (value !== undefined) return value
    return (equalShareCents(draft.share_mode === 'percent' ? 100 : draft.amount, splitMembers.value.length, index) / 100).toFixed(2)
  }

  function addDraftTag(value = tagInput.value) {
    const name = String(value || '').trim().slice(0, 40)
    if (!name || draft.tags.some((tag) => normalizeName(tag) === normalizeName(name)) || draft.tags.length >= 10) return
    draft.tags.push(name)
    tagInput.value = ''
  }

  async function saveExpense(confirmAfterSave = false) {
    if (saving.value) return
    error.value = ''
    if (!draft.transaction_type) {
      error.value = 'Selecciona si es un gasto o un ingreso.'
      return
    }
    if (!draft.name.trim() || !isPositiveAmount(draft.amount)) {
      error.value = 'Añade un nombre y un importe entre 0,01 y 99.999.999 €, con un máximo de dos decimales.'
      return
    }
    if (!draft.applies_to_all && !draft.participant_uids.length) {
      error.value = 'Selecciona al menos una persona a la que se aplica el movimiento.'
      return
    }
    if (draft.transaction_type === 'income' && !splitMembers.value.length) {
      error.value = 'Selecciona al menos una persona a quien aplicar el ingreso.'
      return
    }
    if (draft.share_mode !== 'equal' && !splitMembers.value.length) {
      error.value = 'Selecciona participantes antes de personalizar el reparto.'
      return
    }
    if (draft.paid_by_type === 'person' && !memberOptions.value.some(member => member.uid === draft.paid_by_uid)) {
      error.value = 'Selecciona quién ha pagado o recibido el movimiento.'
      return
    }
    if (draft.share_mode !== 'equal') {
      error.value = splitValidation(splitMembers.value.map((member, index) => shareValue(member, index)), draft.share_mode === 'percent' ? 100 : draft.amount, draft.share_mode === 'percent')
      if (error.value) return
    }
    saving.value = true
    try {
      // Stored percentages cannot always be reconstructed from rounded cents.
      // A nonfinancial edit must retain the original cent allocation.
      const original = expenses.value.find(expense => expense.id === draft.id)
      const originalInputs = original ? participantSharesForDraft(original, draft.share_mode) : {}
      const preserveShares = original && original.share_mode === draft.share_mode &&
        original.transaction_type === draft.transaction_type && toCents(original.amount) === toCents(draft.amount) &&
        original.participants?.length === splitMembers.value.length && splitMembers.value.every((member, index) =>
          original.participants.some(participant => participant.uid === member.uid) &&
          (draft.share_mode === 'equal' || toCents(shareValue(member, index)) === toCents(originalInputs[member.uid])))
      const data = await postJson('gastoteca/save_expense', await freshToken(true), {
        ...draft,
        preserve_participant_shares: Boolean(preserveShares),
        city: draft.city || group.value?.default_city || 'Sin ciudad',
        details: draft.details || '',
        occurred_at: draft.occurred_at || emptyDraft().occurred_at,
        participant_shares: Object.fromEntries(splitMembers.value.map((member, index) => [member.uid, Number(shareValue(member, index)) || 0])),
        is_quick: false,
      })
      expenses.value = data.expenses
      stats.value = data.stats
      settlements.value = data.settlements || settlements.value
      pairBalances.value = Array.isArray(data.pair_balances) ? data.pair_balances : null
      if (data.group) group.value = data.group
      if (confirmAfterSave) {
        const confirmed = await postJson('gastoteca/confirm_expense', await freshToken(true), { id: draft.id })
        expenses.value = confirmed.expenses || expenses.value
        stats.value = confirmed.stats || stats.value
        settlements.value = confirmed.settlements || settlements.value
        pairBalances.value = Array.isArray(confirmed.pair_balances) ? confirmed.pair_balances : pairBalances.value
        if (confirmed.group) group.value = confirmed.group
        closeExpenseModal()
        await loadNotifications()
        flash('Movimiento confirmado y compartido con el grupo.')
      } else {
        closeExpenseModal()
        const movement = draft.transaction_type === 'income' ? 'Ingreso' : 'Gasto'
        remember(original)
        flash(draft.id ? `${movement} actualizado.` : `${movement} añadido.`)
      }
    } catch (reason) {
      error.value = reason.message
    } finally {
      saving.value = false
    }
  }

  async function removeExpense() {
    if (saving.value) return
    const target = deleteTarget.value
    if (!target) return
    const original = expenses.value.find(r => r.id === target.id)
    const movement = target.transaction_type === 'income' ? 'Ingreso' : 'Gasto'
    saving.value = true
    try {
      const data = await postJson('gastoteca/delete_expense', await freshToken(true), { id: target.id })
      expenses.value = data.expenses
      stats.value = data.stats
      settlements.value = data.settlements || settlements.value
      pairBalances.value = Array.isArray(data.pair_balances) ? data.pair_balances : null
      deleteTarget.value = null
      closeExpenseModal()
      remember(original, true)
      flash(`${movement} eliminado.`)
    } catch (reason) {
      error.value = reason.message
    } finally {
      saving.value = false
    }
  }

  return { quickDuplicate, duplicate, recovered, resumeDraft, discardDraft, duplicateExpense, undoExpense, undoAvailable, openExpense, closeExpenseModal, loadExpenseHistory, historyChangeEntries, historyValue, startQuickExpense, saveQuickExpense, ownedQuickExpenseTemplates, canEditQuickExpenseTemplate, openQuickTemplateEditor, saveQuickExpenseTemplate, saveQuickExpenseTemplates, cancelQuickTemplateEditor, applyQuickExpenseTemplate, saveQuickExpenseTemplatePrompt, deleteQuickExpenseTemplate, selectFrequentName, setShareMode, shareValue, addDraftTag, saveExpense, removeExpense }
}
