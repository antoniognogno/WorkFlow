/** Coordinates authentication, workspace data, navigation, offline sync and app-wide reminders. */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Toaster, toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { AuthView } from '@/components/auth/AuthView'
import { BottomNav, type TabType } from '@/components/layout/BottomNav'
import { RegisterView } from '@/components/register/RegisterView'
import { OnboardingGuide } from '@/components/onboarding/OnboardingGuide'
import { Eye, EyeOff, UserRound, Wifi, WifiOff } from 'lucide-react'
import { db, type MutationQueueItem } from '@/db'
import { pendingMutations, queueMutation, syncPendingMutations } from '@/lib/offline-sync'
import { getDefaultJobColor } from '@/lib/job-colors'
import { toIsoDate } from '@/lib/utils'
import { overtimeRateForDate, rateForDate } from '@/lib/job-rates'
import { loadGoals, saveGoals, type WorkGoals } from '@/lib/goals'
import { saveRecurringShifts, type RecurringShift } from '@/lib/recurring-shifts'
import { isMissingTableError, loadWorkspaceData, type Client, type Entry, type Job, type Payment } from '@/lib/workflow-repository'
import { normalizeClientName } from '@/lib/clients'
import { mergeWorkspaceBackup } from '@/lib/workspace-backup-service'
import { createWorkspaceBackup, downloadWorkspaceBackup, parseWorkspaceBackup } from '@/lib/workspace-backup'
import { getDueReminderCandidates, loadReminderPreferences } from '@/lib/reminders'
import { getEntryWarnings } from '@/lib/entry-validation'

const ReportView = lazy(() =>
  import('@/components/report/ReportView').then((module) => ({ default: module.ReportView })),
)
const PaymentsView = lazy(() =>
  import('@/components/payments/PaymentsView').then((module) => ({ default: module.PaymentsView })),
)
const JobsView = lazy(() =>
  import('@/components/jobs/JobsView').then((module) => ({ default: module.JobsView })),
)
const ProfileView = lazy(() =>
  import('@/components/profile/ProfileView').then((module) => ({ default: module.ProfileView })),
)

export type Theme = 'dark' | 'light'

const tabIds: TabType[] = ['reg', 'rep', 'payments', 'jobs', 'profile']

const getStoredTab = (): TabType => {
  const urlTab = new URLSearchParams(window.location.search).get('tab')
  if (urlTab && tabIds.includes(urlTab as TabType)) return urlTab as TabType
  const storedTab = localStorage.getItem('workflow-current-tab')
  if (storedTab === 'msg') return 'rep'
  return tabIds.includes(storedTab as TabType) ? (storedTab as TabType) : 'reg'
}

/** Full-screen loading state while authentication is resolved. */
function AppLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background text-foreground">
      <div className="flex flex-col items-center gap-5" role="status" aria-label="Caricamento WorkFlow">
        <div className="relative">
          <div className="absolute inset-0 animate-ping rounded-[28px] bg-primary/15" />
          <img
            src="/workflow-logo.svg"
            alt="WorkFlow"
            className="relative h-24 w-24 rounded-[28px] shadow-[0_18px_50px_rgba(64,168,200,0.22)]"
          />
        </div>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-2 w-2 animate-bounce rounded-full bg-primary [animation-delay:-0.24s]" />
          <span className="h-2 w-2 animate-bounce rounded-full bg-primary [animation-delay:-0.12s]" />
          <span className="h-2 w-2 animate-bounce rounded-full bg-primary" />
        </div>
      </div>
    </main>
  )
}

/** Recovery screen for unsupported paths, returning the user to the app root. */
function AppNotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="view-enter w-full max-w-sm text-center">
        <img src="/workflow-logo.svg" alt="WorkFlow" className="mx-auto h-20 w-20 rounded-[24px] shadow-[0_16px_40px_rgba(64,168,200,0.18)]" />
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.2em] text-primary">404</p>
        <h1 className="mt-2 text-2xl font-black">Pagina non trovata</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Questo indirizzo non appartiene a WorkFlow. Puoi tornare alla tua ultima schermata salvata.</p>
        <button type="button" onClick={() => { window.history.replaceState({}, '', '/'); window.location.reload() }} className="mt-5 min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm">
          Torna a WorkFlow
        </button>
      </div>
    </main>
  )
}

const minutesBetween = (start: string, end: string) => {
  const [startHour, startMinute] = start.split(':').map(Number)
  const [endHour, endMinute] = end.split(':').map(Number)
  const result = endHour * 60 + endMinute - (startHour * 60 + startMinute)
  return result < 0 ? result + 1440 : result
}

const isMissingColumnError = (message: string | undefined, column: string) =>
  Boolean(message?.includes(column) && (message.includes('schema cache') || message.includes('does not exist')))

const mutationLabels: Record<string, string> = {
  createJob: 'Creazione lavoro',
  updateJob: 'Modifica lavoro',
  deleteJob: 'Eliminazione lavoro',
  addPreset: 'Aggiunta preset',
  deletePreset: 'Rimozione preset',
  addEntry: 'Registrazione ore',
  updateEntry: 'Modifica registrazione',
  deleteEntry: 'Spostamento nel cestino',
  restoreEntry: 'Ripristino dal cestino',
  permanentlyDeleteEntry: 'Eliminazione definitiva',
  markEntriesPaid: 'Registrazione pagamento',
  updatePayment: 'Modifica pagamento',
  cancelPayment: 'Annullamento pagamento',
  updateGoals: 'Aggiornamento obiettivi',
  addRecurringShift: 'Aggiunta turno ricorrente',
  deleteRecurringShift: 'Rimozione turno ricorrente',
}

const isPotentialConflict = (message?: string) =>
  Boolean(message && /conflict|duplicate|already exists|concurrent|modified by another/i.test(message))

/**
 * Root application shell: resolves auth and routes the five main views, loads
 * the authenticated workspace, and coordinates offline writes, retries,
 * recurring shifts, onboarding, profile actions and cross-view navigation.
 */
export default function App() {
  const [session, setSession] = useState<Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [theme, setTheme] = useState<Theme>(() => localStorage.getItem('workflow-theme') === 'light' ? 'light' : 'dark')
  const [privacyMode, setPrivacyMode] = useState(() => localStorage.getItem('workflow-privacy-mode') === 'true')
  const [currentTab, setCurrentTab] = useState<TabType>(getStoredTab)
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const [jobs, setJobs] = useState<Job[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [entryWarning, setEntryWarning] = useState<string[] | null>(null)
  const entryWarningResolver = useRef<((allow: boolean) => void) | null>(null)
  const [trashEntries, setTrashEntries] = useState<Entry[]>([])
  const [recurringShifts, setRecurringShifts] = useState<RecurringShift[]>([])
  const [loading, setLoading] = useState(true)
  const [pendingSyncCount, setPendingSyncCount] = useState(0)
  const [pendingSyncItems, setPendingSyncItems] = useState<MutationQueueItem[]>([])
  const [pendingSyncError, setPendingSyncError] = useState<string | null>(null)
  const [showSyncDetails, setShowSyncDetails] = useState(false)
  const [goals, setGoals] = useState<WorkGoals>(() => loadGoals())
  const [workspaceUserId, setWorkspaceUserId] = useState<string | null>(null)
  const [onboardingDismissedUserId, setOnboardingDismissedUserId] = useState<string | null>(null)
  const sessionUserId = session?.user.id
  const showOnboarding = Boolean(
    sessionUserId
    && !loading
    && workspaceUserId === sessionUserId
    && entries.length === 0
    && (jobs.length === 0 || localStorage.getItem(`workflow-onboarding-started:${sessionUserId}`) === 'true')
    && onboardingDismissedUserId !== sessionUserId
    && localStorage.getItem(`workflow-onboarding-dismissed:${sessionUserId}`) !== 'true',
  )
  const displayName = session?.user.user_metadata?.display_name
    || localStorage.getItem('workflow-display-name')
    || session?.user.email?.split('@')[0]
    || 'utente'

  const refreshPendingCount = async () => {
    const items = await pendingMutations()
    setPendingSyncItems(items)
    setPendingSyncCount(items.length)
  }

  const updateDisplayName = async (nextName: string) => {
    const { data, error } = await supabase.auth.updateUser({ data: { display_name: nextName } })
    if (error) {
      toast.error(error.message)
      return
    }
    localStorage.setItem('workflow-display-name', nextName)
    if (data.user) setSession((current) => current ? { ...current, user: data.user } : current)
    toast.success('Nome aggiornato')
  }

  const updatePassword = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      toast.error(error.message)
      return
    }
    toast.success('Password aggiornata')
  }

  const updateGoals = async (nextGoals: WorkGoals) => {
    setGoals(nextGoals)
    saveGoals(nextGoals)
    if (!navigator.onLine) {
      await queueMutation('updateGoals', {
        values: {
          monthly_hours_goal: nextGoals.monthlyHours,
          monthly_earnings_goal: nextGoals.monthlyEarnings,
          weekly_hours_goal: nextGoals.weeklyHours,
          job_monthly_earnings_goals: nextGoals.jobMonthlyEarnings,
        },
      })
      await refreshPendingCount()
      toast.success('Obiettivi salvati offline')
      return
    }
    if (!session) return
    const { error } = await supabase.from('settings').upsert({
      user_id: session.user.id,
      monthly_hours_goal: nextGoals.monthlyHours,
      monthly_earnings_goal: nextGoals.monthlyEarnings,
      weekly_hours_goal: nextGoals.weeklyHours,
      job_monthly_earnings_goals: nextGoals.jobMonthlyEarnings,
    })
    if (error) {
      toast.error(error.message)
      return
    }
    toast.success('Obiettivi aggiornati')
  }

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthLoading(false)
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  const changeTab = (tab: TabType) => {
    setCurrentTab(tab)
    localStorage.setItem('workflow-current-tab', tab)
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }

  useEffect(() => {
    const online = () => {
      setIsOnline(true)
    }
    const offline = () => setIsOnline(false)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.style.colorScheme = theme
    localStorage.setItem('workflow-theme', theme)
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.privacy = privacyMode ? 'true' : 'false'
    localStorage.setItem('workflow-privacy-mode', String(privacyMode))
  }, [privacyMode])

  const togglePrivacyMode = () => {
    const next = !privacyMode
    document.documentElement.dataset.privacy = next ? 'true' : 'false'
    localStorage.setItem('workflow-privacy-mode', String(next))
    setPrivacyMode(next)
  }

  const loadData = useCallback(async () => {
    if (!session) return
    setLoading(true)
    try {
      const workspace = await loadWorkspaceData(session.user.id, navigator.onLine)
      setClients(workspace.clients)
      setJobs(workspace.jobs)
      setEntries(workspace.entries)
      setPayments(workspace.payments)
      setTrashEntries(workspace.trashEntries)
      setRecurringShifts(workspace.recurringShifts)
      setWorkspaceUserId(session.user.id)
      if (workspace.goals) {
        setGoals(workspace.goals)
        saveGoals(workspace.goals)
      }
      workspace.notices.forEach((notice) => {
        if (notice.severity === 'info') toast.info(notice.message)
        else toast.error(notice.message)
      })
      await refreshPendingCount()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossibile caricare i dati')
    } finally {
      setLoading(false)
    }
  }, [session])

  // Loading remote data is the synchronization boundary for the authenticated session.
  // Loading data synchronizes component state with the authenticated workspace.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadData() }, [loadData])

  useEffect(() => {
    let active = true
    let retryTimer: number | undefined

    const synchronizePending = async () => {
      const result = await syncPendingMutations()
      if (!active) return
      setPendingSyncCount(result.pending)
      setPendingSyncError(result.lastError)
      setPendingSyncItems(await pendingMutations())
      if (result.synced > 0) {
        toast.success(`${result.synced} modifiche sincronizzate`)
        await loadData()
      }
      if (result.pending > 0 && navigator.onLine) {
        const delay = result.nextAttemptAt
          ? Math.max(1000, Date.parse(result.nextAttemptAt) - Date.now())
          : 30000
        retryTimer = window.setTimeout(() => void synchronizePending(), delay)
      }
    }

    const initialize = async () => {
      await refreshPendingCount()
      if (sessionUserId && navigator.onLine) await synchronizePending()
    }

    void initialize()
    return () => {
      active = false
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
    }
  }, [sessionUserId, isOnline, loadData])

  useEffect(() => {
    if (!sessionUserId) return

    const checkReminders = () => {
      const preferences = loadReminderPreferences(sessionUserId)
      const candidates = getDueReminderCandidates(preferences, jobs, entries, recurringShifts, new Date())
      candidates.forEach((candidate) => {
        const key = `workflow-reminder-shown:${sessionUserId}:${candidate.id}`
        if (localStorage.getItem(key) === 'true') return
        localStorage.setItem(key, 'true')
        toast.info(candidate.message)
      })
    }

    checkReminders()
    const interval = window.setInterval(checkReminders, 60000)
    window.addEventListener('focus', checkReminders)
    window.addEventListener('workflow-reminders-changed', checkReminders)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', checkReminders)
      window.removeEventListener('workflow-reminders-changed', checkReminders)
    }
  }, [sessionUserId, jobs, entries, recurringShifts])

  const syncNow = async () => {
    if (!navigator.onLine) {
      toast.info('Torni online per sincronizzare le modifiche')
      return
    }
    const result = await syncPendingMutations({ force: true })
    setPendingSyncCount(result.pending)
    setPendingSyncError(result.lastError)
    await refreshPendingCount()
    await loadData()
    if (result.synced > 0) toast.success(`${result.synced} modifiche sincronizzate`)
    if (result.lastError) toast.error(`Sincronizzazione non completata: ${result.lastError}`)
  }

  const dismissOnboarding = () => {
    if (sessionUserId) localStorage.setItem(`workflow-onboarding-dismissed:${sessionUserId}`, 'true')
    setOnboardingDismissedUserId(sessionUserId ?? null)
  }

  const exportBackup = () => {
    const incompletePaymentHistory = payments.some((payment) => payment.allocations.length === 0 || payment.events.length === 0)
      || entries.some((entry) => entry.amountPaid > 0 && !payments.some((payment) =>
        payment.allocations.some((allocation) => allocation.entryId === entry.id),
      ))
    if (incompletePaymentHistory) {
      toast.error('Cronologia pagamenti non completa su questo dispositivo. Riconnettiti e ricarica WorkFlow prima di esportare il backup.')
      return
    }
    const backup = createWorkspaceBackup({ clients, jobs, entries, trashEntries, payments, recurringShifts, goals })
    downloadWorkspaceBackup(backup)
    toast.success('Backup WorkFlow esportato')
  }

  const importBackup = async (file: File) => {
    if (!session) return
    if (!navigator.onLine) {
      toast.error('Per ripristinare il backup devi essere online.')
      return
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error('Il backup supera il limite di 20 MB.')
      return
    }
    try {
      const backup = parseWorkspaceBackup(JSON.parse(await file.text()))
      const result = await mergeWorkspaceBackup(session.user.id, backup)
      await loadData()
      result.notices.forEach((notice) => toast.info(notice))
      toast.success(
        `Backup unito: ${result.clientsAdded} clienti, ${result.jobsAdded} lavori, ${result.rateVersionsAdded} tariffe storiche, ${result.entriesAdded} registrazioni e ${result.paymentsAdded} pagamenti aggiunti senza sovrascrivere i dati presenti.`,
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossibile importare il backup.')
      await loadData()
    }
  }

  const cacheRecurringShifts = (next: RecurringShift[]) => {
    if (session) saveRecurringShifts(session.user.id, next)
    setRecurringShifts(next)
  }

  const addRecurringShift = async (shift: Omit<RecurringShift, 'id'>) => {
    if (!session) return
    const nextShift: RecurringShift = { ...shift, id: crypto.randomUUID() }
    const next = [...recurringShifts, nextShift]
    const payload = {
      id: nextShift.id,
      user_id: session.user.id,
      job_id: nextShift.jobId,
      weekday: nextShift.weekday,
      start_time: nextShift.start,
      end_time: nextShift.end,
      break_minutes: nextShift.breakMinutes,
    }

    if (!navigator.onLine) {
      await queueMutation('addRecurringShift', payload)
      cacheRecurringShifts(next)
      await refreshPendingCount()
      toast.success('Turno salvato offline')
      return
    }

    const { error } = await supabase.from('recurring_shifts').upsert(payload, { onConflict: 'id' })
    if (!error) {
      cacheRecurringShifts(next)
      toast.success('Turno ricorrente aggiunto')
      return
    }
    if (isMissingTableError(error.message, 'recurring_shifts')) {
      cacheRecurringShifts(next)
      toast.error('Turno salvato su questo dispositivo. Esegui la migration Supabase per sincronizzarlo.')
      return
    }
    toast.error(error.message)
  }

  const removeRecurringShift = async (id: string) => {
    const next = recurringShifts.filter((shift) => shift.id !== id)
    if (!navigator.onLine) {
      await queueMutation('deleteRecurringShift', { id })
      cacheRecurringShifts(next)
      await refreshPendingCount()
      toast.success('Turno rimosso offline')
      return
    }

    const { error } = await supabase.from('recurring_shifts').delete().eq('id', id)
    if (!error) {
      cacheRecurringShifts(next)
      toast.success('Turno ricorrente rimosso')
      return
    }
    if (isMissingTableError(error.message, 'recurring_shifts')) {
      cacheRecurringShifts(next)
      toast.error('Turno rimosso da questo dispositivo. La sincronizzazione richiede la migration Supabase.')
      return
    }
    toast.error(error.message)
  }

  if (authLoading) return <AppLoading />
  if (
    window.location.pathname !== '/' &&
    window.location.pathname !== '/index.html' &&
    !window.location.pathname.endsWith('/index.html')
  ) return <AppNotFound />
  const isPasswordRecovery = window.location.hash.includes('type=recovery') || new URLSearchParams(window.location.search).get('recovery') === '1'
  if (isPasswordRecovery) return <AuthView recovery />
  if (!session) return <AuthView />

  const saveClient = async (
    details: { name: string; email: string; phone: string; billingAddress: string; taxId: string },
    id?: string,
  ) => {
    const name = details.name.trim().replace(/\s+/g, ' ')
    const normalizedName = normalizeClientName(name)
    if (!name || !normalizedName) return
    const duplicate = clients.find((client) => normalizeClientName(client.name) === normalizedName && client.id !== id)
    if (duplicate) {
      toast.error(`Esiste già il cliente “${duplicate.name}”. Selezionalo invece di duplicarlo.`)
      return
    }
    const clientId = id && !id.startsWith('legacy:') ? id : crypto.randomUUID()
    const clientData = {
      id: clientId,
      user_id: session.user.id,
      name,
      normalized_name: normalizedName,
      email: details.email.trim(),
      phone: details.phone.trim(),
      billing_address: details.billingAddress.trim(),
      tax_id: details.taxId.trim(),
    }
    if (!navigator.onLine) {
      await db.clients.put({
        id: clientId,
        name,
        email: clientData.email,
        phone: clientData.phone,
        billingAddress: clientData.billing_address,
        taxId: clientData.tax_id,
        synced: false,
        updatedAt: new Date().toISOString(),
      })
      if (id) await db.jobs.where('clientId').equals(id).modify({ clientId, client: name, synced: false, updatedAt: new Date().toISOString() })
      await queueMutation(id && !id.startsWith('legacy:') ? 'updateClient' : 'createClient', {
        id: clientId,
        ...(id && !id.startsWith('legacy:') ? { values: Object.fromEntries(Object.entries(clientData).filter(([key]) => key !== 'id' && key !== 'user_id')) } : clientData),
      })
      await loadData()
      await refreshPendingCount()
      toast.success(id ? 'Cliente aggiornato offline' : 'Cliente salvato offline')
      return
    }

    const result = id && !id.startsWith('legacy:')
      ? await supabase.from('clients').update({
        name,
        normalized_name: normalizedName,
        email: clientData.email,
        phone: clientData.phone,
        billing_address: clientData.billing_address,
        tax_id: clientData.tax_id,
        updated_at: new Date().toISOString(),
      }).eq('id', id)
      : await supabase.from('clients').insert(clientData)
    if (result.error) {
      if (isMissingTableError(result.error.message, 'clients')) {
        toast.error('Prima di gestire l’anagrafica, esegui supabase/migration-clients.sql nel SQL Editor.')
      } else {
        toast.error(result.error.message)
      }
      return
    }
    if (id && !id.startsWith('legacy:')) {
      const { error: jobError } = await supabase.from('jobs').update({ client: name }).eq('client_id', id)
      if (jobError) {
        toast.error(`Cliente aggiornato, ma non è stato possibile aggiornare i lavori collegati: ${jobError.message}`)
        return
      }
    }
    toast.success(id ? 'Cliente aggiornato' : 'Cliente creato')
    await loadData()
  }

  const resolveClientId = async (rawName: string): Promise<string | null | false> => {
    const name = rawName.trim().replace(/\s+/g, ' ')
    const normalizedName = normalizeClientName(name)
    if (!normalizedName) return null
    const existing = clients.find((client) => normalizeClientName(client.name) === normalizedName)
    if (existing && !existing.id.startsWith('legacy:')) return existing.id
    if (!navigator.onLine) {
      const id = existing?.id.startsWith('legacy:') ? crypto.randomUUID() : existing?.id ?? crypto.randomUUID()
      await db.clients.put({
        id,
        name,
        email: existing?.email ?? '',
        phone: existing?.phone ?? '',
        billingAddress: existing?.billingAddress ?? '',
        taxId: existing?.taxId ?? '',
        synced: false,
        updatedAt: new Date().toISOString(),
      })
      await queueMutation('createClient', {
        id,
        user_id: session.user.id,
        name,
        normalized_name: normalizedName,
        email: existing?.email ?? '',
        phone: existing?.phone ?? '',
        billing_address: existing?.billingAddress ?? '',
        tax_id: existing?.taxId ?? '',
      })
      return id
    }
    const id = crypto.randomUUID()
    const { data, error } = await supabase.from('clients').insert({
      id,
      user_id: session.user.id,
      name,
      normalized_name: normalizedName,
    }).select('id').single()
    if (error) {
      if (isMissingTableError(error.message, 'clients')) {
        toast.error('Per collegare i lavori all’anagrafica, esegui supabase/migration-clients.sql nel SQL Editor.')
        return null
      }
      toast.error(error.message)
      return false
    }
    return data.id
  }

  const saveJobRate = async (
    jobId: string,
    rate: number,
    overtimeEnabled: boolean,
    overtimeMultiplier: number,
    effectiveFrom: string,
  ) => {
    const payload = {
      id: crypto.randomUUID(),
      user_id: session.user.id,
      job_id: jobId,
      effective_from: effectiveFrom,
      rate,
      overtime_enabled: overtimeEnabled,
      overtime_multiplier: overtimeMultiplier,
    }
    if (!navigator.onLine) {
      const localJob = await db.jobs.get(jobId)
      if (localJob) {
        const history = (localJob.rateHistory ?? []).filter((version) => version.effectiveFrom !== effectiveFrom)
        await db.jobs.update(jobId, {
          rateHistory: [...history, {
            id: payload.id,
            effectiveFrom,
            rate,
            overtimeEnabled,
            overtimeMultiplier,
          }],
        })
      }
      await queueMutation('upsertJobRate', payload)
      return
    }
    const { error } = await supabase.from('job_rate_history').upsert(payload, { onConflict: 'job_id,effective_from' })
    if (error) {
      toast.error(isMissingTableError(error.message, 'job_rate_history')
        ? 'Per conservare lo storico tariffe, esegui supabase/migration-job-rate-history.sql.'
        : error.message)
    }
  }

  const createJob = async (name: string, client: string, rate: number, overtimeEnabled: boolean, overtimeMultiplier: number, color?: string) => {
    const jobColor = color || getDefaultJobColor(jobs.length)
    const clientId = await resolveClientId(client)
    if (clientId === false) return
    const id = crypto.randomUUID()
    if (!navigator.onLine) {
      await db.jobs.put({
        id, name, client, clientId, rate, overtimeEnabled, overtimeMultiplier,
        rateHistory: [{ id: crypto.randomUUID(), effectiveFrom: toIsoDate(new Date()), rate, overtimeEnabled, overtimeMultiplier }],
        color: jobColor, synced: false, updatedAt: new Date().toISOString(),
      })
      await queueMutation('createJob', { id, user_id: session.user.id, name, client: client || null, client_id: clientId, rate, overtime_enabled: overtimeEnabled, overtime_multiplier: overtimeMultiplier, color: jobColor })
      await saveJobRate(id, rate, overtimeEnabled, overtimeMultiplier, toIsoDate(new Date()))
      await loadData()
      await refreshPendingCount()
      toast.success('Lavoro salvato offline')
      return
    }
    let { error } = await supabase.from('jobs').insert({ id, user_id: session.user.id, name, client: client || null, client_id: clientId, rate, overtime_enabled: overtimeEnabled, overtime_multiplier: overtimeMultiplier, color: jobColor })
    if (error?.message.includes('overtime_enabled')) {
      const fallback = await supabase.from('jobs').insert({ id, user_id: session.user.id, name, client: client || null, client_id: clientId, rate })
      error = fallback.error
    }
    if (error) {
      toast.error(error.message)
      return
    }
    await saveJobRate(id, rate, overtimeEnabled, overtimeMultiplier, toIsoDate(new Date()))
    toast.success('Lavoro creato!')
    await loadData()
  }

  const updateJob = async (id: string, name: string, client: string, rate: number, overtimeEnabled: boolean, overtimeMultiplier: number, applyToEntries: boolean, color: string, effectiveFrom: string) => {
    const clientId = await resolveClientId(client)
    if (clientId === false) return
    const originalJob = jobs.find((job) => job.id === id)
    if (!navigator.onLine) {
      const localJob = await db.jobs.get(id)
      if (localJob) await db.jobs.put({ ...localJob, name, client, clientId, rate, overtimeEnabled, overtimeMultiplier, color, synced: false, updatedAt: new Date().toISOString() })
      if (applyToEntries) {
        const pastBefore = toIsoDate(new Date())
        const pastEntries = await db.entries.where('jobId').equals(id).filter((entry) => entry.date < pastBefore).toArray()
        await db.entries.bulkUpdate(pastEntries.map((entry) => ({
          key: entry.id,
          changes: {
            rate,
            overtimeRate: overtimeEnabled ? rate * overtimeMultiplier : rate,
            synced: false,
            updatedAt: new Date().toISOString(),
          },
        })))
      }
      await queueMutation('updateJob', { id, values: { name, client: client || null, client_id: clientId, rate, overtime_enabled: overtimeEnabled, overtime_multiplier: overtimeMultiplier, color } })
      if (applyToEntries) {
        await queueMutation('updateEntry', { id: '__apply_job_entries__', values: { rate, overtime_rate: overtimeEnabled ? rate * overtimeMultiplier : rate }, jobId: id, applyToJobEntries: true, dateBefore: toIsoDate(new Date()) })
      }
      if (originalJob && (originalJob.rate !== rate || originalJob.overtimeEnabled !== overtimeEnabled || originalJob.overtimeMultiplier !== overtimeMultiplier)) {
        await saveJobRate(id, rate, overtimeEnabled, overtimeMultiplier, effectiveFrom)
      }
      await loadData()
      await refreshPendingCount()
      toast.success('Lavoro aggiornato offline')
      return
    }
    const { error } = await supabase.from('jobs').update({
      name,
      client: client || null,
      client_id: clientId,
      rate,
      overtime_enabled: overtimeEnabled,
      overtime_multiplier: overtimeMultiplier,
      color,
    }).eq('id', id)
    if (error) {
      toast.error(error.message)
      return
    }
    if (applyToEntries) {
      const { error: entriesError } = await supabase.from('entries').update({
        rate,
        overtime_rate: overtimeEnabled ? rate * overtimeMultiplier : rate,
      }).eq('job_id', id).lt('date', toIsoDate(new Date()))
      if (entriesError) {
        toast.error(entriesError.message)
        return
      }
    }
    if (originalJob && (originalJob.rate !== rate || originalJob.overtimeEnabled !== overtimeEnabled || originalJob.overtimeMultiplier !== overtimeMultiplier)) {
      await saveJobRate(id, rate, overtimeEnabled, overtimeMultiplier, effectiveFrom)
    }
    toast.success(applyToEntries ? 'Lavoro e registrazioni aggiornati' : 'Lavoro aggiornato')
    await loadData()
  }

  const deleteJob = async (id: string) => {
    if (!navigator.onLine) {
      await db.jobs.delete(id)
      await db.presets.where('jobId').equals(id).delete()
      await queueMutation('deleteJob', { id })
      await loadData()
      await refreshPendingCount()
      return
    }
    const { error } = await supabase.from('jobs').delete().eq('id', id)
    if (error) {
      toast.error('Non puoi eliminare un lavoro con registrazioni collegate.')
      return
    }
    toast.success('Lavoro eliminato')
    await loadData()
  }

  const addPreset = async (jobId: string, start: string, end: string) => {
    if (!navigator.onLine) {
      const id = crypto.randomUUID()
      await db.presets.put({ id, jobId, startTime: start, endTime: end, synced: false })
      await queueMutation('addPreset', { id, job_id: jobId, user_id: session.user.id, start_time: start, end_time: end })
      await loadData()
      await refreshPendingCount()
      return
    }
    const { error } = await supabase.from('presets').insert({ job_id: jobId, user_id: session.user.id, start_time: start, end_time: end })
    if (error) {
      toast.error(error.message)
      return
    }
    toast.success('Preset aggiunto')
    await loadData()
  }

  const deletePreset = async (id: string) => {
    if (!navigator.onLine) {
      await db.presets.delete(id)
      await queueMutation('deletePreset', { id })
      await loadData()
      await refreshPendingCount()
      return
    }
    const { error } = await supabase.from('presets').delete().eq('id', id)
    if (error) {
      toast.error(error.message)
      return
    }
    toast.success('Preset rimosso')
    await loadData()
  }

  const addEntries = async (
    jobId: string,
    dates: string[],
    start: string,
    end: string,
    breakMinutes: number,
    overtimeMinutes: number = 0,
    note: string = '',
  ) => {
    const uniqueDates = [...new Set(dates)].sort()
    if (uniqueDates.length === 0) return true

    const validationEntries = entries.map(({ id, jobId: currentJobId, date, start: currentStart, end: currentEnd, deletedAt }) => ({
      id,
      jobId: currentJobId,
      date,
      start: currentStart,
      end: currentEnd,
      deletedAt,
    }))
    const warningSet = new Set<string>()
    uniqueDates.forEach((date, index) => {
      const draft = { jobId, date, start, end }
      getEntryWarnings(draft, validationEntries).forEach((warning) => warningSet.add(warning))
      validationEntries.push({ id: `batch-${index}`, ...draft, deletedAt: null })
    })
    const warnings = [...warningSet]
    if (warnings.length > 0) {
      const allowed = await new Promise<boolean>((resolve) => {
        entryWarningResolver.current?.(false)
        entryWarningResolver.current = resolve
        setEntryWarning(warnings)
      })
      if (!allowed) return false
    }
    const job = jobs.find((item) => item.id === jobId)
    const now = new Date().toISOString()
    const newEntries = uniqueDates.map((date) => {
      const rate = job ? rateForDate(job.rateHistory, job.rate, date) : 0
      const overtimeRate = job ? overtimeRateForDate(job.rateHistory, job, date) : 0
      return {
        id: crypto.randomUUID(),
        date,
        minutes: Math.max(0, minutesBetween(start, end) - breakMinutes - overtimeMinutes),
        rate,
        overtimeRate,
      }
    })
    if (!navigator.onLine) {
      await db.entries.bulkPut(newEntries.map((item) => ({
        id: item.id,
        jobId,
        date: item.date,
        startTime: start,
        endTime: end,
        minutes: item.minutes,
        rate: item.rate,
        paid: false,
        amountPaid: 0,
        paidAt: null,
        paymentMethod: null,
        paymentNote: null,
        breakMinutes,
        overtimeMinutes,
        overtimeRate: item.overtimeRate,
        deletedAt: null,
        synced: false,
        note: note.trim(),
        updatedAt: now,
      })))
      for (const item of newEntries) {
        await queueMutation('addEntry', {
          id: item.id,
          user_id: session.user.id,
          job_id: jobId,
          date: item.date,
          start_time: start,
          end_time: end,
          minutes: item.minutes,
          rate: item.rate,
          break_minutes: breakMinutes,
          overtime_minutes: overtimeMinutes,
          overtime_rate: item.overtimeRate,
          paid: false,
          note: note.trim(),
        })
      }
      await loadData()
      await refreshPendingCount()
      toast.success(uniqueDates.length === 1 ? 'Registrazione salvata offline' : `${uniqueDates.length} registrazioni salvate offline`)
      return true
    }
    const rows = newEntries.map((item) => ({
      id: item.id,
      user_id: session.user.id,
      job_id: jobId,
      date: item.date,
      start_time: start,
      end_time: end,
      minutes: item.minutes,
      rate: item.rate,
      break_minutes: breakMinutes,
      overtime_minutes: overtimeMinutes,
      overtime_rate: item.overtimeRate,
      paid: false,
      note: note.trim(),
    }))
    let { error } = await supabase.from('entries').insert(rows)
    if (error?.message.includes('break_minutes') || error?.message.includes('note')) {
      const fallback = await supabase.from('entries').insert(newEntries.map((item) => ({
        id: item.id,
        user_id: session.user.id,
        job_id: jobId,
        date: item.date,
        start_time: start,
        end_time: end,
        minutes: item.minutes,
        rate: job?.rate ?? 0,
        paid: false,
      })))
      error = fallback.error
    }
    if (error) {
      toast.error(error.message)
      return false
    }
    toast.success(uniqueDates.length === 1 ? 'Ore registrate' : `${uniqueDates.length} turni registrati`)
    await loadData()
    return true
  }

  const addEntry = (
    jobId: string,
    date: string,
    start: string,
    end: string,
    breakMinutes: number,
    overtimeMinutes: number,
    note: string = '',
  ) => addEntries(jobId, [date], start, end, breakMinutes, overtimeMinutes, note)

  const updateEntry = async (id: string, jobId: string, date: string, start: string, end: string, breakMinutes: number, overtimeMinutes: number, note: string = '') => {
    const warnings = getEntryWarnings({ id, jobId, date, start, end }, entries)
    if (warnings.length > 0) {
      const allowed = await new Promise<boolean>((resolve) => {
        entryWarningResolver.current?.(false)
        entryWarningResolver.current = resolve
        setEntryWarning(warnings)
      })
      if (!allowed) return false
    }
    const job = jobs.find((item) => item.id === jobId)
    const rate = job ? rateForDate(job.rateHistory, job.rate, date) : 0
    const overtimeRate = job ? overtimeRateForDate(job.rateHistory, job, date) : 0
    if (!navigator.onLine) {
      const localEntry = await db.entries.get(id)
      if (localEntry) await db.entries.put({
        ...localEntry, jobId, date, startTime: start, endTime: end,
        minutes: Math.max(0, minutesBetween(start, end) - breakMinutes - overtimeMinutes),
        rate, breakMinutes, overtimeMinutes,
        overtimeRate,
        note: note.trim(),
        synced: false, updatedAt: new Date().toISOString(),
      })
      await queueMutation('updateEntry', {
        id,
        values: {
          job_id: jobId, date, start_time: start, end_time: end,
          minutes: Math.max(0, minutesBetween(start, end) - breakMinutes - overtimeMinutes),
          rate, break_minutes: breakMinutes, overtime_minutes: overtimeMinutes,
          overtime_rate: overtimeRate,
          note: note.trim(),
        },
      })
      await loadData()
      await refreshPendingCount()
      toast.success('Registrazione aggiornata offline')
      return true
    }
    let { error } = await supabase.from('entries').update({
      job_id: jobId, date, start_time: start, end_time: end,
      minutes: Math.max(0, minutesBetween(start, end) - breakMinutes - overtimeMinutes),
      rate, break_minutes: breakMinutes, overtime_minutes: overtimeMinutes,
      overtime_rate: overtimeRate,
      note: note.trim(),
    }).eq('id', id)
    if (error?.message.includes('break_minutes') || error?.message.includes('note')) {
      const fallback = await supabase.from('entries').update({
        job_id: jobId, date, start_time: start, end_time: end,
        minutes: Math.max(0, minutesBetween(start, end) - breakMinutes - overtimeMinutes),
        rate,
      }).eq('id', id)
      error = fallback.error
    }
    if (error) {
      toast.error(error.message)
      return false
    }
    toast.success('Registrazione aggiornata')
    await loadData()
    return true
  }

  const deleteEntry = async (id: string) => {
    if (!navigator.onLine) {
      const deletedAt = new Date().toISOString()
      await db.entries.update(id, { deletedAt, synced: false, updatedAt: deletedAt })
      await queueMutation('deleteEntry', { id, deleted_at: deletedAt })
      await loadData()
      await refreshPendingCount()
      return
    }
    const { error } = await supabase.from('entries').update({ deleted_at: new Date().toISOString() }).eq('id', id)
    if (error) {
      if (isMissingColumnError(error.message, 'deleted_at')) {
        toast.error('Il cestino non è ancora attivo. Esegui supabase/migration-entries-features.sql nel SQL Editor di Supabase, poi ricarica l’app.')
        return
      }
      toast.error(error.message)
      return
    }
    await loadData()
  }

  const restoreEntry = async (id: string) => {
    if (!navigator.onLine) {
      await db.entries.update(id, { deletedAt: null, synced: false, updatedAt: new Date().toISOString() })
      await queueMutation('restoreEntry', { id })
      await loadData()
      await refreshPendingCount()
      return
    }
    const { error } = await supabase.from('entries').update({ deleted_at: null }).eq('id', id)
    if (error) {
      if (isMissingColumnError(error.message, 'deleted_at')) {
        toast.error('Il cestino non è ancora attivo. Esegui supabase/migration-entries-features.sql nel SQL Editor di Supabase, poi ricarica l’app.')
        return
      }
      toast.error(error.message)
      return
    }
    toast.success('Registrazione recuperata')
    await loadData()
  }

  const permanentlyDeleteEntry = async (id: string) => {
    if (!navigator.onLine) {
      await db.entries.delete(id)
      await queueMutation('permanentlyDeleteEntry', { id })
      await loadData()
      await refreshPendingCount()
      return
    }
    const { error } = await supabase.from('entries').delete().eq('id', id)
    if (error) {
      toast.error(error.message)
      return
    }
    await loadData()
  }

  const markEntriesPaid = async (ids: string[], paidDate: string, paymentMethod: string | null, paymentNote: string | null) => {
    const selected = entries.filter((entry) => ids.includes(entry.id) && !entry.deletedAt)
    const byJob = new Map<string, Entry[]>()
    selected.forEach((entry) => byJob.set(entry.jobId, [...(byJob.get(entry.jobId) ?? []), entry]))
    let allSaved = true
    for (const [jobId, items] of byJob) {
      const amount = items.reduce((sum, entry) => {
        const gross = Math.round(((entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)) * 100) / 100
        return sum + Math.max(0, gross - (entry.amountPaid ?? 0))
      }, 0)
      if (amount > 0 && !await recordPayment(jobId, amount, paidDate, paymentMethod, paymentNote, items.map((entry) => entry.id))) {
        allSaved = false
      }
    }
    return allSaved
  }

  const recordPayment = async (
    jobId: string,
    amount: number,
    paidDate: string,
    paymentMethod: string | null,
    paymentNote: string | null,
    entryIds: string[] | null = null,
  ) => {
    if (!navigator.onLine) {
      toast.error('Per registrare un pagamento serve una connessione internet. Il registro delle ore resta disponibile offline.')
      return false
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Inserisci un importo maggiore di zero.')
      return false
    }
    const { error } = await supabase.rpc('record_job_payment', {
      p_payment_id: crypto.randomUUID(),
      p_job_id: jobId,
      p_amount: Math.round(amount * 100) / 100,
      p_paid_at: paidDate,
      p_payment_method: paymentMethod,
      p_payment_note: paymentNote,
      p_entry_ids: entryIds,
    })
    if (error) {
      toast.error(isMissingTableError(error.message, 'payment_transactions') || error.message.includes('record_job_payment')
        ? 'Per registrare pagamenti parziali, esegui supabase/migration-partial-payments.sql nel SQL Editor.'
        : error.message)
      return false
    }
    toast.success('Pagamento registrato e ripartito sulle ore più vecchie')
    await loadData()
    return true
  }

  const cancelPaymentTransaction = async (id: string) => {
    if (!navigator.onLine) {
      toast.error('Per annullare un pagamento serve una connessione internet.')
      return false
    }
    const { error } = await supabase.rpc('cancel_job_payment', { p_payment_id: id })
    if (error) {
      toast.error(error.message)
      return false
    }
    toast.success('Pagamento annullato; l’operazione resta nella cronologia')
    await loadData()
    return true
  }

  const updatePayment = async (id: string, paidDate: string, paymentMethod: string | null, paymentNote: string | null) => {
    if (!navigator.onLine) {
      const paidAt = new Date(`${paidDate}T12:00:00`).toISOString()
      await db.entries.update(id, { paidAt, paymentMethod, paymentNote, synced: false, updatedAt: new Date().toISOString() })
      await queueMutation('updatePayment', { id, values: { paid_at: paidAt, payment_method: paymentMethod, payment_note: paymentNote } })
      await loadData()
      await refreshPendingCount()
      return
    }
    const { error } = await supabase.from('entries').update({
      paid_at: new Date(`${paidDate}T12:00:00`).toISOString(),
      payment_method: paymentMethod,
      payment_note: paymentNote,
    }).eq('id', id)
    if (error) {
      toast.error(error.message)
      return
    }
    toast.success('Dettagli pagamento aggiornati')
    await loadData()
  }

  const cancelPayment = async (id: string) => {
    if (!navigator.onLine) {
      await db.entries.update(id, { paid: false, paidAt: null, paymentMethod: null, paymentNote: null, synced: false, updatedAt: new Date().toISOString() })
      await queueMutation('cancelPayment', { id })
      await loadData()
      await refreshPendingCount()
      return
    }
    const { error } = await supabase.from('entries').update({
      paid: false,
      paid_at: null,
      payment_method: null,
      payment_note: null,
    }).eq('id', id)
    if (error) {
      toast.error(error.message)
      return
    }
    toast.success('Pagamento annullato: voce nuovamente da ricevere')
    await loadData()
  }

  const resolveEntryWarning = (allow: boolean) => {
    const resolve = entryWarningResolver.current
    entryWarningResolver.current = null
    setEntryWarning(null)
    resolve?.(allow)
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-background text-foreground">
      <Toaster position="top-center" richColors />
      <header className="sticky top-0 z-40 border-b border-border/50 bg-background/75 backdrop-blur-2xl">
        <div className="mx-auto flex h-13 max-w-md items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight">WorkFlow</h1>
            <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${isOnline ? 'text-emerald-500' : 'text-amber-500'}`}>
              {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}{isOnline ? 'Online' : 'Offline'}
            </span>
            {pendingSyncCount > 0 && (
              <button type="button" onClick={() => setShowSyncDetails((open) => !open)} aria-expanded={showSyncDetails} className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-500 transition-colors hover:bg-amber-500/25" title={pendingSyncError ? `Ultimo errore: ${pendingSyncError}` : 'Mostra le modifiche in attesa'} aria-label={`${pendingSyncCount} modifiche da sincronizzare`}>
                {pendingSyncCount} da sincronizzare
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePrivacyMode}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-95 ${
                privacyMode ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              }`}
              aria-label={privacyMode ? 'Mostra importi' : 'Nascondi importi'}
              title={privacyMode ? 'Mostra importi' : 'Nascondi importi'}
            >
              {privacyMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
            <button type="button" className="inline-flex max-w-36 items-center gap-1.5 truncate rounded-full bg-surface-raised/70 px-2.5 py-1 text-right text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground" onClick={() => changeTab('profile')} aria-label="Apri profilo">
              <UserRound className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="truncate">{displayName}</span>
            </button>
          </div>
        </div>
        {showSyncDetails && pendingSyncCount > 0 && (
          <section aria-label="Stato sincronizzazione" className="absolute left-1/2 top-full z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-b-2xl border border-t-0 border-border bg-card p-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold">Modifiche da sincronizzare</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Le operazioni restano salvate sul dispositivo. Gli errori e i possibili conflitti sono mostrati qui.</p>
              </div>
              <button type="button" onClick={() => setShowSyncDetails(false)} className="rounded-full px-2 py-1 text-xs text-muted-foreground hover:bg-muted" aria-label="Chiudi stato sincronizzazione">Chiudi</button>
            </div>
            <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto">
              {pendingSyncItems.map((item) => {
                const conflict = isPotentialConflict(item.lastError)
                return (
                  <li key={item.id} className="rounded-xl border border-border/70 bg-background/60 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold">{mutationLabels[item.operation] ?? item.operation}</p>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${conflict ? 'bg-destructive/10 text-destructive' : item.lastError ? 'bg-amber-500/10 text-amber-600' : 'bg-muted text-muted-foreground'}`}>
                        {conflict ? 'Possibile conflitto' : item.lastError ? 'Da riprovare' : 'In attesa'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">In coda {new Date(item.createdAt).toLocaleString('it-IT')} · tentativi: {item.attempts}</p>
                    {item.lastError && <p className="mt-1 break-words text-xs text-destructive">{item.lastError}</p>}
                    {item.nextAttemptAt && !conflict && <p className="mt-1 text-[11px] text-muted-foreground">Prossimo tentativo: {new Date(item.nextAttemptAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</p>}
                  </li>
                )
              })}
            </ul>
            <button type="button" onClick={() => void syncNow()} disabled={!isOnline} className="mt-3 min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50">
              Riprova sincronizzazione
            </button>
          </section>
        )}
      </header>
      <main className="mx-auto w-full max-w-md flex-1 p-4">
        {!loading && showOnboarding && (
          <OnboardingGuide
            hasJobs={jobs.length > 0}
            hasEntries={entries.length > 0}
            onCreateJob={() => {
              if (sessionUserId) localStorage.setItem(`workflow-onboarding-started:${sessionUserId}`, 'true')
              changeTab('jobs')
            }}
            onLogHours={() => {
              if (sessionUserId) localStorage.setItem(`workflow-onboarding-started:${sessionUserId}`, 'true')
              changeTab('reg')
            }}
            onDismiss={dismissOnboarding}
          />
        )}
        {loading ? (
          <div className="flex min-h-48 items-center justify-center" role="status" aria-label="Caricamento dati">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-primary [animation-delay:-0.24s]" />
              <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-primary [animation-delay:-0.12s]" />
              <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-primary" />
            </div>
          </div>
        ) : <div key={currentTab} className="tab-enter">
          <Suspense fallback={
            <div className="view-enter flex min-h-48 items-center justify-center" role="status" aria-label="Caricamento vista">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-primary [animation-delay:-0.24s]" />
                <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-primary [animation-delay:-0.12s]" />
                <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-primary" />
              </div>
            </div>
          }>
            {currentTab === 'reg' && (
              <RegisterView
                jobs={jobs}
                entries={entries}
                trashEntries={trashEntries}
                recurringShifts={recurringShifts}
                goals={goals}
                onAddEntry={addEntry}
                onAddEntries={addEntries}
                onUpdateEntry={updateEntry}
                onDeleteEntry={deleteEntry}
                onRestoreEntry={restoreEntry}
                onPermanentlyDeleteEntry={permanentlyDeleteEntry}
                onCreateJob={createJob}
                onAddRecurringShift={addRecurringShift}
                onRemoveRecurringShift={removeRecurringShift}
                onOpenClientPayments={(client) => {
                  localStorage.setItem('workflow-payments-client', client)
                  changeTab('payments')
                }}
              />
            )}
            {currentTab === 'rep' && (
              <ReportView
                jobs={jobs}
                entries={entries}
                onAddForDate={(date) => {
                  localStorage.setItem('workflow-selected-entry-date', date)
                  changeTab('reg')
                }}
                onPayClient={(client) => {
                  localStorage.setItem('workflow-payments-client', client)
                  changeTab('payments')
                }}
              />
            )}
            {currentTab === 'payments' && <PaymentsView
              jobs={jobs}
              entries={entries}
              payments={payments}
              onMarkEntriesPaid={markEntriesPaid}
              onRecordPartialPayment={(jobId, amount, paidDate, method, note) => recordPayment(jobId, amount, paidDate, method, note)}
              onCancelPaymentTransaction={cancelPaymentTransaction}
              onUpdatePayment={updatePayment}
              onCancelPayment={cancelPayment}
            />}
            {currentTab === 'jobs' && <JobsView jobs={jobs} clients={clients} onCreateJob={createJob} onUpdateJob={updateJob} onDeleteJob={deleteJob} onAddPreset={addPreset} onDeletePreset={deletePreset} onCreateClient={(details) => saveClient(details)} onUpdateClient={(id, details) => saveClient(details, id)} />}
            {currentTab === 'profile' && <ProfileView key={session.user.id} userId={session.user.id} email={session.user.email ?? 'utente'} displayName={displayName} theme={theme} jobsCount={jobs.length} entriesCount={entries.length} onThemeChange={setTheme} onSignOut={() => void supabase.auth.signOut()} onDisplayNameChange={updateDisplayName} onPasswordChange={updatePassword} goals={goals} jobs={jobs.map((job) => ({ id: job.id, name: job.name, client: job.client }))} allJobs={jobs} allEntries={entries} onGoalsChange={updateGoals} onExportBackup={exportBackup} onImportBackup={importBackup} />}
          </Suspense>
        </div>}
      </main>
      {entryWarning && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/45 p-4 backdrop-blur-sm sm:items-center" role="presentation">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="entry-warning-title"
            className="view-enter w-full max-w-sm rounded-[24px] border border-border/70 bg-card p-5 shadow-2xl"
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-muted sm:hidden" />
            <h2 id="entry-warning-title" className="text-lg font-bold">Controlla questa registrazione</h2>
            <p className="mt-1 text-xs text-muted-foreground">Abbiamo trovato possibili incongruenze. Verifica prima di continuare.</p>
            <ul className="mt-3 space-y-2">
              {entryWarning.map((warning) => (
                <li key={warning} className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">{warning}</li>
              ))}
            </ul>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => resolveEntryWarning(false)} className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm font-semibold">Rivedi</button>
              <button type="button" onClick={() => resolveEntryWarning(true)} className="min-h-11 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground">Salva comunque</button>
            </div>
          </section>
        </div>
      )}
      <BottomNav currentTab={currentTab} onTabChange={changeTab} />
    </div>
  )
}
