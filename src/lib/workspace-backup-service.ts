/** Restores validated workspace backups as additive, duplicate-safe Supabase inserts. */
import { isMissingColumnError, isMissingTableError } from '@/lib/workflow-repository'
import {
  loadRecurringShifts,
  markRecurringShiftImportPending,
  saveRecurringShifts,
} from '@/lib/recurring-shifts'
import { supabase } from '@/lib/supabase'
import type { WorkspaceBackup } from '@/lib/workspace-backup'

export interface BackupMergeResult {
  jobsAdded: number
  clientsAdded: number
  rateVersionsAdded: number
  presetsAdded: number
  entriesAdded: number
  paymentsAdded: number
  recurringShiftsAdded: number
  goalsImported: boolean
  notices: string[]
}

const existingIds = async (
  table: 'jobs' | 'presets' | 'entries' | 'payment_transactions' | 'clients' | 'job_rate_history',
  ids: string[],
) => {
  if (ids.length === 0) return new Set<string>()
  const { data, error } = await supabase.from(table).select('id').in('id', ids)
  if (error) throw new Error(error.message)
  return new Set((data ?? []).flatMap((row) => typeof row.id === 'string' ? [row.id] : []))
}

/**
 * Merges a validated backup additively: existing IDs are left untouched, and
 * new parent jobs are inserted before their presets and work entries.
 */
export const mergeWorkspaceBackup = async (
  userId: string,
  backup: WorkspaceBackup,
): Promise<BackupMergeResult> => {
  const notices: string[] = []
  const clientIds = backup.clients.map((client) => client.id)
  const clientsAlreadyPresent = await existingIds('clients', clientIds)
  const clientsToAdd = backup.clients.filter((client) => !clientsAlreadyPresent.has(client.id))
  if (clientsToAdd.length > 0) {
    const { error } = await supabase.from('clients').insert(clientsToAdd.map((client) => ({
      id: client.id,
      user_id: userId,
      name: client.name,
      email: client.email || null,
      phone: client.phone || null,
      billing_address: client.billingAddress || null,
      tax_id: client.taxId || null,
    })))
    if (error) throw new Error(`Clienti non importati: ${error.message}`)
  }

  const jobIds = backup.jobs.map((job) => job.id)
  const jobsAlreadyPresent = await existingIds('jobs', jobIds)
  const jobsToAdd = backup.jobs.filter((job) => !jobsAlreadyPresent.has(job.id))

  if (jobsToAdd.length > 0) {
    const { error } = await supabase.from('jobs').insert(jobsToAdd.map((job) => ({
      id: job.id,
      user_id: userId,
      name: job.name,
      client: job.client || null,
      ...(backup.clients.length > 0 || job.clientId ? { client_id: job.clientId } : {}),
      rate: job.rate,
      overtime_enabled: job.overtimeEnabled,
      overtime_multiplier: job.overtimeMultiplier,
      color: job.color,
    })))
    if (error) throw new Error(`Lavori non importati: ${error.message}`)
  }

  const rateVersions = backup.jobs.flatMap((job) => job.rateHistory.map((version) => ({
    ...version,
    jobId: job.id,
  })))
  const existingRateIds = await existingIds('job_rate_history', rateVersions.map((version) => version.id))
  const rateVersionsToAdd = rateVersions.filter((version) => !existingRateIds.has(version.id)).map((version) => ({
    id: version.id,
    user_id: userId,
    job_id: version.jobId,
    effective_from: version.effectiveFrom,
    rate: version.rate,
    overtime_enabled: version.overtimeEnabled,
    overtime_multiplier: version.overtimeMultiplier,
  }))
  if (rateVersionsToAdd.length > 0) {
    const { error } = await supabase.from('job_rate_history').insert(rateVersionsToAdd)
    if (error) throw new Error(`Storico tariffe non importato: ${error.message}`)
  }

  const backupPresets = backup.jobs.flatMap((job) => job.presets.map((preset) => ({
    id: preset.id,
    job_id: job.id,
    user_id: userId,
    start_time: preset.start,
    end_time: preset.end,
  })))
  const presetIds = await existingIds('presets', backupPresets.map((preset) => preset.id))
  const presetsToAdd = backupPresets.filter((preset) => !presetIds.has(preset.id))
  if (presetsToAdd.length > 0) {
    const { error } = await supabase.from('presets').insert(presetsToAdd)
    if (error) throw new Error(`Preset non importati: ${error.message}`)
  }

  const entryIds = await existingIds('entries', backup.entries.map((entry) => entry.id))
  const entriesToAdd = backup.entries.filter((entry) => !entryIds.has(entry.id)).map((entry) => ({
    id: entry.id,
    user_id: userId,
    job_id: entry.jobId,
    date: entry.date,
    start_time: entry.start,
    end_time: entry.end,
    minutes: entry.minutes,
    rate: entry.rate,
    paid: entry.paid,
    paid_at: entry.paidAt,
    payment_method: entry.paymentMethod,
    payment_note: entry.paymentNote,
    break_minutes: entry.breakMinutes,
    overtime_minutes: entry.overtimeMinutes,
    overtime_rate: entry.overtimeRate,
    ...(backup.payments.length > 0 || entry.amountPaid > 0 ? { amount_paid: entry.amountPaid } : {}),
    deleted_at: entry.deletedAt,
    note: entry.note,
  }))
  if (entriesToAdd.length > 0) {
    const { error } = await supabase.from('entries').insert(entriesToAdd)
    if (error && isMissingColumnError(error.message, 'amount_paid')) {
      const compatibleEntries = entriesToAdd.map((entry) =>
        Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'amount_paid')),
      )
      const { error: fallbackError } = await supabase.from('entries').insert(compatibleEntries)
      if (fallbackError) throw new Error(`Registrazioni non importate: ${fallbackError.message}`)
    } else if (error) {
      throw new Error(`Registrazioni non importate: ${error.message}`)
    }
  }

  const paymentIds = backup.payments.map((payment) => payment.id)
  const paymentsAlreadyPresent = await existingIds('payment_transactions', paymentIds)
  const paymentsToAdd = backup.payments.filter((payment) => !paymentsAlreadyPresent.has(payment.id))
  if (paymentsToAdd.length > 0) {
    const { error } = await supabase.from('payment_transactions').insert(paymentsToAdd.map((payment) => ({
      id: payment.id,
      user_id: userId,
      job_id: payment.jobId,
      amount: payment.amount,
      paid_at: payment.paidAt,
      payment_method: payment.paymentMethod,
      payment_note: payment.paymentNote,
      status: payment.status,
      cancelled_at: payment.cancelledAt,
    })))
    if (error) throw new Error(`Pagamenti non importati: ${error.message}`)
  }

  if (paymentIds.length > 0) {
    const { data: existingAllocations, error: allocationReadError } = await supabase
      .from('payment_allocations')
      .select('payment_id,entry_id')
      .in('payment_id', paymentIds)
    if (allocationReadError) throw new Error(`Ripartizioni dei pagamenti non verificate: ${allocationReadError.message}`)
    const allocationKeys = new Set((existingAllocations ?? []).map((allocation) => `${allocation.payment_id}:${allocation.entry_id}`))
    const allocationsToAdd = backup.payments.flatMap((payment) => payment.allocations
      .filter((allocation) => !allocationKeys.has(`${payment.id}:${allocation.entryId}`))
      .map((allocation) => ({
        payment_id: payment.id,
        entry_id: allocation.entryId,
        amount: allocation.amount,
      })))
    if (allocationsToAdd.length > 0) {
      const { error } = await supabase.from('payment_allocations').insert(allocationsToAdd)
      if (error) throw new Error(`Ripartizioni dei pagamenti non importate: ${error.message}`)
    }

    const backupEvents = backup.payments.flatMap((payment) => payment.events.map((event) => ({
      ...event,
      paymentId: payment.id,
    })))
    const eventIds = backupEvents.map((event) => event.id)
    if (eventIds.length > 0) {
      const { data: existingEvents, error: eventReadError } = await supabase
        .from('payment_events')
        .select('id')
        .in('id', eventIds)
      if (eventReadError) throw new Error(`Cronologia pagamenti non verificata: ${eventReadError.message}`)
      const existingEventIds = new Set((existingEvents ?? []).map((event) => event.id))
      const eventsToAdd = backupEvents.filter((event) => !existingEventIds.has(event.id)).map((event) => ({
        id: event.id,
        user_id: userId,
        payment_id: event.paymentId,
        event_type: event.eventType,
        details: event.details,
        created_at: event.createdAt,
      }))
      if (eventsToAdd.length > 0) {
        const { error } = await supabase.from('payment_events').insert(eventsToAdd)
        if (error) throw new Error(`Cronologia pagamenti non importata: ${error.message}`)
      }
    }
  }

  const { data: currentSettings, error: settingsReadError } = await supabase
    .from('settings')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle()
  if (settingsReadError) throw new Error(`Obiettivi non verificati: ${settingsReadError.message}`)
  const goalsImported = !currentSettings
  if (goalsImported) {
    const { error } = await supabase.from('settings').upsert({
      user_id: userId,
      monthly_hours_goal: backup.goals.monthlyHours,
      monthly_earnings_goal: backup.goals.monthlyEarnings,
      weekly_hours_goal: backup.goals.weeklyHours,
      job_monthly_earnings_goals: backup.goals.jobMonthlyEarnings,
    })
    if (error) throw new Error(`Obiettivi non importati: ${error.message}`)
  } else {
    notices.push('Gli obiettivi attuali sono stati mantenuti per non sovrascrivere le tue preferenze.')
  }

  let recurringShiftsAdded = 0
  const shiftIds = backup.recurringShifts.map((shift) => shift.id)
  if (shiftIds.length > 0) {
    const { data, error } = await supabase.from('recurring_shifts').select('id').in('id', shiftIds)
    if (error && isMissingTableError(error.message, 'recurring_shifts')) {
      const local = loadRecurringShifts(userId)
      const merged = [...local, ...backup.recurringShifts.filter((shift) => !local.some((item) => item.id === shift.id))]
      saveRecurringShifts(userId, merged)
      markRecurringShiftImportPending(userId)
      notices.push('I turni sono stati salvati sul dispositivo; esegui la migration Supabase per sincronizzarli.')
    } else if (error) {
      throw new Error(`Turni ricorrenti non importati: ${error.message}`)
    } else {
      const existingShiftIds = new Set((data ?? []).flatMap((shift) => typeof shift.id === 'string' ? [shift.id] : []))
      const shiftsToAdd = backup.recurringShifts.filter((shift) => !existingShiftIds.has(shift.id)).map((shift) => ({
        id: shift.id,
        user_id: userId,
        job_id: shift.jobId,
        weekday: shift.weekday,
        start_time: shift.start,
        end_time: shift.end,
        break_minutes: shift.breakMinutes,
      }))
      if (shiftsToAdd.length > 0) {
        const { error: insertError } = await supabase.from('recurring_shifts').insert(shiftsToAdd)
        if (insertError) throw new Error(`Turni ricorrenti non importati: ${insertError.message}`)
      }
      recurringShiftsAdded = shiftsToAdd.length
    }
  }

  return {
    jobsAdded: jobsToAdd.length,
    clientsAdded: clientsToAdd.length,
    rateVersionsAdded: rateVersionsToAdd.length,
    presetsAdded: presetsToAdd.length,
    entriesAdded: entriesToAdd.length,
    paymentsAdded: paymentsToAdd.length,
    recurringShiftsAdded,
    goalsImported,
    notices,
  }
}
