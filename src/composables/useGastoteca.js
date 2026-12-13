import { allocateUnits, toCents } from '../domain/money.js'
import { useGroupCatalogs } from './useGroupCatalogs.js'
import { createGastotecaState } from '../state/createGastotecaState.js'
import { useRoute, useRouter } from 'vue-router'
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { notificationOptions, paymentMethods, paymentMethodLabel } from '../domain/catalogs.js'
import { money, dateLabel, notificationDateLabel, monthLabel, expenseLocation } from '../utils/formatters.js'
import { ApiError, getJson, postJson } from '../lib/api.js'
import { signInWithGoogle, hasFirebaseConfig, observeAuth, signOut } from '../lib/firebase.js'
import { navigationItems, moreNavigationItems } from '../config/navigation.js'
import { useIconPicker } from './useIconPicker.js'
import { useBalances } from './useBalances.js'
import { useExpenseSuggestions } from './useExpenseSuggestions.js'
import { useLocation } from './useLocation.js'
import { useNotifications } from './useNotifications.js'
import { useExpenses } from './useExpenses.js'
import { useSettlements } from './useSettlements.js'
import { useBudgets } from './useBudgets.js'
import { useDebts, debtStatuses, debtStatusLabel } from './useDebts.js'
import { useRecurring } from './useRecurring.js'
import { useTags } from './useTags.js'
import { useNotificationSettings } from './useNotificationSettings.js'
import { useBackups } from './useBackups.js'
import { useSummaries, summaryOptions } from './useSummaries.js'
import { useGroup } from './useGroup.js'
import { useOffline } from './useOffline.js'

// One instance per application. Feature modules receive explicit reactive dependencies.
export function useGastoteca() {
  const route = useRoute()
  const router = useRouter()
  const {
    brandIconUrl,
    menuOpen,
    loading,
    routeLoading,
    signingIn,
    saving,
    user,
    token,
    error,
    notice,
    expenses,
    newExpenseIds,
    settlements,
    pairBalances,
    notifications,
    unreadNotificationCount,
    notificationsOpen,
    markingNotificationIds,
    markingAllNotifications,
    group,
    stats,
    modalOpen,
    dataEditorOpen,
    quickExpenseMode,
    quickAmount,
    quickAmountInput,
    quickExpenseTemplates,
    quickTemplateEditorOpen,
    quickTemplateEditorReturnToManager,
    quickTemplatePromptOpen,
    quickTemplateDraft,
    quickTemplatePrompt,
    tagInput,
    deleteTarget,
    settlementTarget,
    recurringDeleteTarget,
    tagDeleteTarget,
    expenseHistoryForId,
    expenseHistoryEntries,
    expenseHistoryLoading,
    settlementDraft,
    budgetDraft,
    debtDraft,
    tagDraft,
    telegramNotificationTypes,
    appNotificationTypes,
    telegramConfigured,
    telegramConnected,
    telegramUsername,
    telegramLinkUrl,
    telegramSaving,
    telegramTesting,
    notificationSaving,
    backupDraft,
    backupStatus,
    backupSaving,
    backupSending,
    summaryDraft,
    summaryStatus,
    summaryPeriod,
    summarySaving,
    summarySending,
    filters,
    filtersOpen,
    visibleExpenseCount,
    loadMoreSentinel,
    inviteEmail,
    inviteSending,
    joinCode,
    defaultCityDraft,
    defaultPaymentMethodDraft,
    detectingCity,
    locationStatus,
    detectedCity,
    catalogDraft,
    emptyDraft,
    draft,
    recurringDraft,
  } = createGastotecaState()
  const routeLoadFailed = ref(false)
  let expenseObserver = null
  let routeDataRequestId = 0
  let notificationsPollTimer = null
  let unsubscribeAuth = null
  let disposed = false
  let noticeTimer = null
  const { offline, startOffline, stopOffline, prepareOfflineData, syncOffline, exportOfflineChanges, discardOfflineChanges } = useOffline({
    user, group, expenses, settlements, pairBalances, stats, quickExpenseTemplates, notifications, unreadNotificationCount, freshToken, error,
  })

  const filteredExpenses = computed(() => expenses.value.filter((expense) => {
    const term = filters.search.trim().toLowerCase()
    if (filters.kind === 'mine' && (expense.paid_by_type === 'all' || expense.paid_by_uid !== user.value?.uid || expense.transaction_type === 'income')) return false
    if (filters.kind === 'pending' && !expense.confirmation_pending && !expense.is_quick) return false
    if (filters.kind === 'income' && expense.transaction_type !== 'income') return false
    return (!term || `${expense.name} ${expense.details || ''} ${expense.place} ${expense.city || ''} ${(expense.tags || []).join(' ')}`.toLowerCase().includes(term)) &&
      (!filters.category || expense.category === filters.category) &&
      (!filters.from || expense.occurred_at.slice(0, 10) >= filters.from) &&
      (!filters.to || expense.occurred_at.slice(0, 10) <= filters.to)
  }))

  const visibleExpenses = computed(() => {
    const newlySeenIds = new Set(newExpenseIds.value)
    const newExpenses = filteredExpenses.value.filter((expense) => !expense.offline_pending && newlySeenIds.has(expense.id))
    const previouslySeenExpenses = filteredExpenses.value.filter((expense) => !expense.offline_pending && !newlySeenIds.has(expense.id))
    return [...newExpenses, ...previouslySeenExpenses.slice(0, visibleExpenseCount.value)]
      .sort((a,b) => b.occurred_at.localeCompare(a.occurred_at))
  })
  const hasMoreExpenses = computed(() => {
    const newlySeenIds = new Set(newExpenseIds.value)
    return filteredExpenses.value.filter((expense) => !expense.offline_pending && !newlySeenIds.has(expense.id)).length > visibleExpenseCount.value
  })
  const activeFilterCount = computed(() => Object.values(filters).filter(Boolean).length)

  function flash(message) {
    notice.value = message
    window.clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => { if (notice.value === message) notice.value = '' }, 8000)
  }

  function clearFilters() {
    Object.assign(filters, { search: '', category: '', from: '', to: '', kind: '' })
  }
  const {
    categories,
    memberOptions,
    currentMember,
    maxCategoryTotal,
    budgetSummary,
    categoryOptions,
    tagOptions,
    splitMembers,
    recurringSplitMembers,
    cityOptions,
    establishmentOptions,
    catalogEstablishments,
    category,
    memberLabel,
    establishmentIcon,
  } = useGroupCatalogs({
    group,
    user,
    stats,
    draft,
    recurringDraft,
    detectedCity,
    expenses,
  })
  const { iconPickerOpen, iconPickerTarget, iconPickerSearch, iconPickerCollectionCategory, iconPickerCollection, iconPickerData, iconPickerResults, iconPickerSearchHasMore, iconPickerLoading, iconPickerError, iconPickerLimit, iconPickerCollectionCategories, iconPickerVisibleCollections, iconPickerGroups, iconPickerSearchCollections, openIconPicker, setIconPickerCategory, setIconPickerCollection, chooseIcon, loadMoreIconPickerSearchResults, closeIconPicker } = useIconPicker()
  const {
    balanceSummary,
    netBalance,
    netBalanceTitle,
    balanceBreakdown,
  } = useBalances({
    expenses,
    settlements,
    user,
    serverPairBalances: pairBalances,
  })
  const { frequentNames, frequentEstablishments, frequentCities } = useExpenseSuggestions({ expenses, draft })
  const { detectCurrentCity } = useLocation({ detectedCity, draft, locationStatus, detectingCity, group })
  const {
    loadNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    openNotification,
  } = useNotifications({
    user,
    freshToken,
    notifications,
    unreadNotificationCount,
    markingNotificationIds,
    error,
    markingAllNotifications,
    notificationsOpen,
    menuOpen,
    route,
    router,
  })
  const {
    quickDuplicate, duplicate, recovered, resumeDraft, discardDraft, duplicateExpense, undoExpense, undoAvailable,
    openExpense,
    closeExpenseModal,
    loadExpenseHistory,
    historyChangeEntries,
    historyValue,
    startQuickExpense,
    saveQuickExpense,
    ownedQuickExpenseTemplates,
    canEditQuickExpenseTemplate,
    openQuickTemplateEditor,
    saveQuickExpenseTemplate,
    saveQuickExpenseTemplates,
    cancelQuickTemplateEditor,
    applyQuickExpenseTemplate,
    saveQuickExpenseTemplatePrompt,
    deleteQuickExpenseTemplate,
    selectFrequentName,
    setShareMode,
    shareValue,
    addDraftTag,
    saveExpense,
    confirmExpense,
    removeExpense,
  } = useExpenses({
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
  })
  function openConfirmationFromRoute() {
    const expenseId = Number(route.query.confirm_expense)
    if (!expenseId) return
    const expense = expenses.value.find((item) => Number(item.id) === expenseId && item.confirmation_pending)
    if (expense) openExpense(expense)
    const query = { ...route.query }
    delete query.confirm_expense
    router.replace({ path: route.path, query })
  }

  const {
    openSettlement,
    saveSettlement,
  } = useSettlements({
    settlementTarget,
    settlementDraft,
    user,
    group,
    error,
    saving,
    freshToken,
    settlements,
    pairBalances,
    flash,
  })
  const { saveBudget, deleteBudget } = useBudgets({ error, saving, freshToken, budgetDraft, group, flash })
  const { debts, pendingDebtTotal, startDebt, saveDebt, deleteDebt } = useDebts({ error, saving, freshToken, debtDraft, group, memberOptions, currentMember, flash })
  const {
    toggleRecurring,
    startRecurringRule,
    resetRecurringShares,
    setRecurringShareMode,
    saveRecurring,
    removeRecurring,
  } = useRecurring({
    freshToken,
    group,
    flash,
    error,
    memberOptions,
    recurringDraft,
    emptyDraft,
    currentMember,
    recurringSplitMembers,
    saving,
    recurringDeleteTarget,
    loadNotifications,
  })
  const { saveTag, removeTag } = useTags({ error, tagDraft, saving, freshToken, group, flash, tagDeleteTarget })
  const {
    saveTelegramSettings,
    saveNotificationSettings,
    testTelegram,
    beginTelegramLink,
    refreshTelegramStatus,
  } = useNotificationSettings({
    telegramSaving,
    telegramTesting,
    error,
    freshToken,
    telegramNotificationTypes,
    flash,
    notificationSaving,
    appNotificationTypes,
    telegramLinkUrl,
    telegramConfigured,
    telegramConnected,
    telegramUsername,
  })
  const { applyBackupSettings, saveBackupSettings, sendBackupNow } = useBackups({
    backupDraft, backupStatus, backupSaving, backupSending, freshToken, error, flash,
  })
  const { applySummarySettings, saveSummarySettings, sendSummaryNow } = useSummaries({
    summaryDraft, summaryStatus, summaryPeriod, summarySaving, summarySending, freshToken, error, flash,
  })
  const {
    invite,
    saveGroupSettings,
    prepareCatalogDraft,
    saveCatalogIcons,
    saveCatalogItem,
    joinGroup,
    leaveGroup,
  } = useGroup({
    inviteEmail,
    error,
    inviteSending,
    freshToken,
    group,
    flash,
    saving,
    defaultCityDraft,
    defaultPaymentMethodDraft,
    catalogDraft,
    catalogEstablishments,
    categories,
    joinCode,
    expenses,
    stats,
    settlements,
    pairBalances,
    loadNotifications,
  })

  // Location is requested only from the explicit 'Usar mi ubicación' action.

  async function freshToken(force = false, requireNetwork = false) {
    if (!user.value) throw new Error('Debes iniciar sesión.')
    if (!requireNetwork && (navigator.onLine === false || offline.serverUnavailable)) return token.value || user.value.accessToken || `offline:${user.value.uid}`
    const requestedUser = user.value
    let timer
    try {
      const value = await Promise.race([
        requestedUser.getIdToken(force),
        new Promise((resolve, reject) => { timer = setTimeout(() => reject(new ApiError('No se pudo renovar la sesión. Se reintentará al recuperar la conexión.', 0, 'AUTH_NETWORK_ERROR')), 12000) }),
      ])
      if (user.value?.uid !== requestedUser.uid) throw new Error('La sesión ha cambiado.')
      token.value = value
      return value
    } catch (reason) {
      if (reason.code === 'auth/network-request-failed' || reason.status === 0) {
        if (!requireNetwork) return token.value || requestedUser.accessToken || `offline:${requestedUser.uid}`
        throw new ApiError(reason.message, 0, 'AUTH_NETWORK_ERROR')
      }
      throw reason
    } finally { clearTimeout(timer) }
  }

  async function loadRouteData(routeName) {
    if (!user.value) return

    const requestId = ++routeDataRequestId
    routeLoading.value = true
    routeLoadFailed.value = false
    error.value = ''

    try {
      const authToken = await freshToken()
      const requests = [getJson('gastoteca/group', authToken)]
      let quickTemplateRequestIndex = -1

      if (routeName === 'expenses' || routeName === 'balance' || routeName === 'bulk-edit' || routeName === 'wrapped') {
        requests.push(getJson(routeName === 'expenses' ? 'gastoteca/expense_feed' : 'gastoteca/expenses', authToken))
      }
      if (routeName === 'expenses' || routeName === 'quick-expenses') {
        quickTemplateRequestIndex = requests.length
        requests.push(getJson('gastoteca/quick_expense_templates', authToken))
      }
      if (routeName === 'stats') {
        requests.push(getJson('gastoteca/statistics', authToken))
      }
      const featureRequest = routeName === 'settings' ? Promise.all([
          getJson('gastoteca/telegram_settings', authToken),
          getJson('menudiario/telegram_status', authToken).catch(() => null),
          getJson('gastoteca/notification_settings', authToken),
          getJson('gastoteca/backup_settings', authToken),
          getJson('gastoteca/summary_settings', authToken),
        ]) : Promise.resolve(null)

      const [requestData, featureData] = await Promise.all([Promise.all(requests), featureRequest])
      const groupData = requestData[0]
      const pageData = requestData[1]
      if (requestId !== routeDataRequestId || route.name !== routeName || !user.value) return

      group.value = groupData.group
      if (quickTemplateRequestIndex >= 0) quickExpenseTemplates.value = requestData[quickTemplateRequestIndex]?.templates || []
      if (routeName === 'expenses' || routeName === 'balance' || routeName === 'bulk-edit' || routeName === 'wrapped') {
        expenses.value = pageData.expenses || []
        settlements.value = pageData.settlements || []
        pairBalances.value = Array.isArray(pageData.pair_balances) ? pageData.pair_balances : null
        newExpenseIds.value = routeName === 'expenses' ? pageData.new_expense_ids || [] : []
        if (routeName === 'expenses') openConfirmationFromRoute()
      }
      if (routeName === 'stats') stats.value = pageData.stats || { total: 0, count: 0, average: 0, current_month_total: 0, by_category: [], by_member: [], by_participant: [], by_title: [], by_establishment: [], by_payment_method: [], monthly: [] }
      if (routeName === 'settings' && featureData) {
        telegramNotificationTypes.value = featureData[0]?.notification_types || notificationOptions.map((item) => item.value)
        telegramConfigured.value = Boolean(featureData[0]?.telegram_configured)
        telegramConnected.value = Boolean(featureData[1]?.telegram?.connected)
        telegramUsername.value = featureData[1]?.telegram?.username || featureData[1]?.telegram?.first_name || ''
        appNotificationTypes.value = featureData[2]?.notification_types || notificationOptions.map((item) => item.value)
        applyBackupSettings(featureData[3])
        applySummarySettings(featureData[4])
      }
      await loadNotifications()
    } catch (reason) {
      if (requestId === routeDataRequestId && route.name === routeName) {
        error.value = reason.message
        routeLoadFailed.value = true
      }
    } finally {
      if (requestId === routeDataRequestId) routeLoading.value = false
    }
  }

  async function login() {
    error.value = ''
    signingIn.value = true
    try {
      const result = await signInWithGoogle()
      const idToken = await result.user.getIdToken(true)
      await postJson('auth/login', idToken, { id_token: idToken })
    } catch (reason) {
      error.value = reason.message || 'No se pudo iniciar sesión.'
    } finally {
      signingIn.value = false
    }
  }

  let listPosition = 0
  watch(user, () => { listPosition = 0 })
  watch(routeLoading, busy => {
    if (!busy && route.name === 'expenses' && listPosition) window.scrollTo({ top: listPosition, behavior: 'instant' })
  }, { flush: 'post' })
  watch(() => route.name, (_, previous) => {
    if (previous === 'expenses') listPosition = window.scrollY
    menuOpen.value = false
    notificationsOpen.value = false
    error.value = ''
    if (route.name === 'establishments' || route.name === 'categories') prepareCatalogDraft()
    window.scrollTo({ top: 0, behavior: 'instant' })
    if (user.value) loadRouteData(route.name)
  })

  watch(() => [route.name, route.query.confirm_expense], ([routeName, expenseId], [previousRouteName]) => {
    if (routeName === previousRouteName && routeName === 'expenses' && expenseId && expenses.value.some((expense) => Number(expense.id) === Number(expenseId) && expense.confirmation_pending))
      openConfirmationFromRoute()
  })

  watch(() => group.value, () => {
    if (route.name === 'establishments' || route.name === 'categories') prepareCatalogDraft()
    if (!recurringDraft.id && !recurringDraft.paid_by_uid) recurringDraft.paid_by_uid = currentMember.value?.uid || memberOptions.value[0]?.uid || ''
  })

  watch(() => group.value?.id, () => {
    quickExpenseTemplates.value = []
  }, { flush: 'sync' })

  watch(() => group.value?.default_city, (city) => { defaultCityDraft.value = city || '' }, { immediate: true })

  watch(() => group.value?.default_payment_method, (method) => {
    defaultPaymentMethodDraft.value = method || 'card'
    if (!recurringDraft.id) recurringDraft.payment_method = method || 'card'
  }, { immediate: true })

  watch(() => splitMembers.value.map((member) => member.uid).join('|'), () => {
    if (draft.share_mode === 'equal' || !splitMembers.value.length) return
    const members = splitMembers.value
    const target = draft.share_mode === 'percent' ? 10000 : toCents(draft.amount) || 0
    let values = members.map((member, index) => toCents(shareValue(member, index)) || 0)
    const total = values.reduce((sum, value) => sum + value, 0)
    const lastIndex = values.length - 1
    if (values[lastIndex] + target - total >= 0) {
      values[lastIndex] += target - total
    } else {
      values = allocateUnits(target, total > 0 ? values : members.map(() => 1))
    }
    members.forEach((member, index) => { draft.participant_shares[member.uid] = (values[index] / 100).toFixed(2) })
  })

  watch(() => [filters.search, filters.category, filters.from, filters.to, filters.kind], () => { visibleExpenseCount.value = 20 })

  watch(loadMoreSentinel, (element) => {
    expenseObserver?.disconnect()
    if (!element || typeof IntersectionObserver === 'undefined') return
    expenseObserver = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && hasMoreExpenses.value) visibleExpenseCount.value += 20
    }, { rootMargin: '300px 0px' })
    expenseObserver.observe(element)
  })

  onBeforeUnmount(() => {
    disposed = true
    stopOffline()
    unsubscribeAuth?.()
    window.clearTimeout(noticeTimer)
    expenseObserver?.disconnect()
    window.clearInterval(notificationsPollTimer)
    window.removeEventListener('keydown', handleHeaderEscape)
    window.removeEventListener('online', handleConnectionChange)
    window.removeEventListener('offline', handleConnectionChange)
    document.removeEventListener('visibilitychange', refreshNotificationsWhenVisible)
  })

  function refreshNotificationsWhenVisible() {
    if (document.visibilityState === 'visible' && user.value) {
      loadNotifications()
      if (offline.pending || offline.serverUnavailable) syncOffline()
    }
  }

  function handleConnectionChange() {
    offline.offline = navigator.onLine === false
    if (!offline.offline && user.value) syncOffline().then(() => prepareOfflineData())
  }

  function dismissHeaderMenu() {
    menuOpen.value = false
    notificationsOpen.value = false
  }

  function dismissSmartSelectOutside(event) {
    const activeElement = document.activeElement
    const activeSelect = activeElement?.closest?.('.smart-select')

    if (activeSelect && !activeSelect.contains(event.target)) {
      activeElement.blur()
    }
  }

  function handleHeaderEscape(event) {
    if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
    if (iconPickerOpen.value) {
      closeIconPicker()
      return
    }
    if (notificationsOpen.value) {
      notificationsOpen.value = false
      document.querySelector('.notification-trigger')?.focus()
      return
    }
    if (!menuOpen.value) return
    dismissHeaderMenu()
    document.querySelector('.menu-trigger')?.focus()
  }

  function navigateTo(path) {
    menuOpen.value = false
    notificationsOpen.value = false
    router.push(path)
  }

  async function retryRouteLoad() {
    if (!user.value) return
    if (offline.pending || offline.serverUnavailable) await syncOffline()
    if (user.value) return loadRouteData(route.name)
  }

  function refreshExpenses() {
    if (route.name !== 'expenses' || !user.value) return
    return retryRouteLoad()
  }

  onMounted(async () => {
    window.addEventListener('keydown', handleHeaderEscape)
    window.addEventListener('online', handleConnectionChange)
    window.addEventListener('offline', handleConnectionChange)
    if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(() => { if (!disposed) offline.shellReady = true }).catch(() => {})
    document.addEventListener('visibilitychange', refreshNotificationsWhenVisible)
    notificationsPollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && user.value) {
        loadNotifications()
        if (offline.pending || offline.serverUnavailable) syncOffline()
      }
    }, 30000)
    if (!hasFirebaseConfig()) {
      error.value = 'Falta configurar Firebase en .env.local.'
      loading.value = false
      return
    }
    try {
      unsubscribeAuth = await observeAuth(async (firebaseUser) => {
        if (disposed) return
        if (user.value?.uid !== firebaseUser?.uid) token.value = ''
        user.value = firebaseUser
        error.value = ''
        if (firebaseUser) {
          const cached = await startOffline()
          if (disposed || user.value?.uid !== firebaseUser.uid) return
          if (cached?.group) {
            applyBackupSettings(cached.backup_settings)
            applySummarySettings(cached.summary_settings)
            loading.value = false
          }
          await prepareOfflineData()
          if (disposed || user.value?.uid !== firebaseUser.uid) return
          await loadRouteData(route.name)
        } else {
          stopOffline()
          token.value = ''
          routeDataRequestId += 1
          routeLoading.value = false
          expenses.value = []
          newExpenseIds.value = []
          quickExpenseTemplates.value = []
          settlements.value = []
          pairBalances.value = null
          group.value = null
          notifications.value = []
          unreadNotificationCount.value = 0
          applyBackupSettings()
          applySummarySettings()
          stats.value = { total: 0, count: 0, average: 0, current_month_total: 0, by_category: [], by_member: [], by_participant: [], by_title: [], by_establishment: [], by_payment_method: [], monthly: [] }
        }
        loading.value = false
      })
      if (disposed) unsubscribeAuth()
    } catch (reason) {
      error.value = reason.message
      loading.value = false
    }
  })
  return {
    offline,
    freshToken,
    syncOffline,
    exportOfflineChanges,
    discardOfflineChanges,
    routeLoadFailed,
    retryRouteLoad,
    refreshExpenses,
    loadMoreExpenses: () => { visibleExpenseCount.value += 20 },
    signOut,
    route,
    router,
    brandIconUrl,
    menuOpen,
    loading,
    routeLoading,
    signingIn,
    saving,
    user,
    error,
    notice,
    expenses,
    newExpenseIds,
    settlements,
    pairBalances,
    notifications,
    unreadNotificationCount,
    notificationsOpen,
    markingNotificationIds,
    markingAllNotifications,
    group,
    stats,
    modalOpen,
    dataEditorOpen,
    quickExpenseMode,
    quickAmount,
    quickAmountInput,
    quickExpenseTemplates,
    quickTemplateEditorOpen,
    quickTemplateEditorReturnToManager,
    quickTemplatePromptOpen,
    quickTemplateDraft,
    quickTemplatePrompt,
    tagInput,
    deleteTarget,
    settlementTarget,
    recurringDeleteTarget,
    tagDeleteTarget,
    expenseHistoryForId,
    expenseHistoryEntries,
    expenseHistoryLoading,
    settlementDraft,
    budgetDraft,
    debtDraft,
    debts,
    pendingDebtTotal,
    debtStatuses,
    debtStatusLabel,
    startDebt,
    saveDebt,
    deleteDebt,
    tagDraft,
    telegramNotificationTypes,
    appNotificationTypes,
    telegramConfigured,
    telegramConnected,
    telegramUsername,
    telegramLinkUrl,
    telegramSaving,
    telegramTesting,
    notificationSaving,
    backupDraft,
    backupStatus,
    backupSaving,
    backupSending,
    summaryDraft,
    summaryStatus,
    summaryPeriod,
    summarySaving,
    summarySending,
    summaryOptions,
    filters,
    filtersOpen,
    loadMoreSentinel,
    inviteEmail,
    inviteSending,
    joinCode,
    defaultCityDraft,
    defaultPaymentMethodDraft,
    detectingCity,
    locationStatus,
    catalogDraft,
    iconPickerOpen,
    iconPickerTarget,
    iconPickerSearch,
    iconPickerCollectionCategory,
    iconPickerCollection,
    iconPickerData,
    iconPickerResults,
    iconPickerSearchHasMore,
    iconPickerLoading,
    iconPickerError,
    iconPickerLimit,
    notificationOptions,
    paymentMethods,
    paymentMethodLabel,
    categories,
    draft,
    memberOptions,
    recurringDraft,
    maxCategoryTotal,
    budgetSummary,
    categoryOptions,
    tagOptions,
    splitMembers,
    recurringSplitMembers,
    cityOptions,
    establishmentOptions,
    filteredExpenses,
    frequentNames,
    frequentEstablishments,
    frequentCities,
    iconPickerCollectionCategories,
    iconPickerVisibleCollections,
    iconPickerGroups,
    iconPickerSearchCollections,
    visibleExpenses,
    hasMoreExpenses,
    activeFilterCount,
    balanceSummary,
    netBalance,
    netBalanceTitle,
    balanceBreakdown,
    navigationItems,
    moreNavigationItems,
    category,
    memberLabel,
    establishmentIcon,
    money,
    dateLabel,
    notificationDateLabel,
    monthLabel,
    expenseLocation,
    clearFilters,
    detectCurrentCity,
    markNotificationRead,
    markAllNotificationsRead,
    openNotification,
    login,
    quickDuplicate, duplicate, recovered, resumeDraft, discardDraft, duplicateExpense, undoExpense, undoAvailable,
    openExpense,
    closeExpenseModal,
    loadExpenseHistory,
    historyChangeEntries,
    historyValue,
    startQuickExpense,
    saveQuickExpense,
    ownedQuickExpenseTemplates,
    canEditQuickExpenseTemplate,
    openQuickTemplateEditor,
    saveQuickExpenseTemplate,
    saveQuickExpenseTemplates,
    cancelQuickTemplateEditor,
    applyQuickExpenseTemplate,
    saveQuickExpenseTemplatePrompt,
    deleteQuickExpenseTemplate,
    selectFrequentName,
    setShareMode,
    shareValue,
    addDraftTag,
    openSettlement,
    saveSettlement,
    saveBudget,
    deleteBudget,
    toggleRecurring,
    startRecurringRule,
    resetRecurringShares,
    setRecurringShareMode,
    saveRecurring,
    removeRecurring,
    saveTag,
    removeTag,
    saveTelegramSettings,
    saveNotificationSettings,
    testTelegram,
    beginTelegramLink,
    refreshTelegramStatus,
    saveExpense,
    saveBackupSettings,
    sendBackupNow,
    saveSummarySettings,
    sendSummaryNow,
    confirmExpense,
    removeExpense,
    invite,
    saveGroupSettings,
    openIconPicker,
    setIconPickerCategory,
    setIconPickerCollection,
    chooseIcon,
    loadMoreIconPickerSearchResults,
    closeIconPicker,
    saveCatalogIcons,
    saveCatalogItem,
    joinGroup,
    leaveGroup,
    dismissHeaderMenu,
    dismissSmartSelectOutside,
    navigateTo,
  }
}
