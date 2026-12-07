/** Retries queued offline mutations and records attempts, errors and retry timing. */
import { supabase } from '@/lib/supabase'
import { db, type MutationQueueItem } from '@/db'

export const queueMutation = async (operation: string, payload: Record<string, unknown>) => {
  const item: MutationQueueItem = {
    id: crypto.randomUUID(),
    operation,
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  }
  await db.mutations.add(item)
  return item
}

export const pendingMutationsCount = () => db.mutations.count()
export const pendingMutations = () => db.mutations.orderBy('createdAt').toArray()

export interface SyncResult {
  synced: number
  pending: number
  lastError: string | null
  nextAttemptAt: string | null
}

const retryDelayMs = (attempt: number) => Math.min(5000 * (2 ** Math.min(attempt - 1, 6)), 300000)

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Errore imprevisto durante la sincronizzazione'

export const syncPendingMutations = async ({ force = false }: { force?: boolean } = {}): Promise<SyncResult> => {
  if (!navigator.onLine) {
    return { synced: 0, pending: await db.mutations.count(), lastError: null, nextAttemptAt: null }
  }

  const items = await db.mutations.orderBy('createdAt').toArray()
  let synced = 0
  let lastError: string | null = null
  let nextAttemptAt: string | null = null

  for (const item of items) {
    if (!force && item.nextAttemptAt && Date.parse(item.nextAttemptAt) > Date.now()) {
      if (!nextAttemptAt || Date.parse(item.nextAttemptAt) < Date.parse(nextAttemptAt)) {
        nextAttemptAt = item.nextAttemptAt
      }
      continue
    }

    const { operation, payload } = item
    let result: { error: { message: string } | null }

    try {
      switch (operation) {
        case 'createClient':
          result = await supabase.from('clients').upsert(payload, { onConflict: 'id' })
          break
        case 'updateClient':
          result = await supabase.from('clients').update(payload.values as Record<string, unknown>).eq('id', String(payload.id))
          break
        case 'upsertJobRate':
          result = await supabase.from('job_rate_history').upsert(payload, { onConflict: 'job_id,effective_from' })
          break
        case 'createJob':
          result = await supabase.from('jobs').upsert(payload, { onConflict: 'id' })
          break
        case 'updateJob':
          result = await supabase.from('jobs').update(payload.values as Record<string, unknown>).eq('id', String(payload.id))
          break
        case 'deleteJob':
          result = await supabase.from('jobs').delete().eq('id', String(payload.id))
          break
        case 'addPreset':
          result = await supabase.from('presets').upsert(payload, { onConflict: 'id' })
          break
        case 'deletePreset':
          result = await supabase.from('presets').delete().eq('id', String(payload.id))
          break
        case 'addEntry':
          result = await supabase.from('entries').upsert(payload, { onConflict: 'id' })
          break
        case 'updateEntry':
          if (payload.applyToJobEntries) {
            const update = supabase.from('entries').update(payload.values as Record<string, unknown>).eq('job_id', String(payload.jobId))
            result = payload.dateBefore ? await update.lt('date', String(payload.dateBefore)) : await update
          } else {
            result = await supabase.from('entries').update(payload.values as Record<string, unknown>).eq('id', String(payload.id))
          }
          break
        case 'deleteEntry':
          result = await supabase.from('entries').update({ deleted_at: payload.deleted_at }).eq('id', String(payload.id))
          break
        case 'restoreEntry':
          result = await supabase.from('entries').update({ deleted_at: null }).eq('id', String(payload.id))
          break
        case 'permanentlyDeleteEntry':
          result = await supabase.from('entries').delete().eq('id', String(payload.id))
          break
        case 'markEntriesPaid':
          result = await supabase.from('entries').update(payload.values as Record<string, unknown>).in('id', payload.ids as string[])
          break
        case 'updatePayment':
          result = await supabase.from('entries').update(payload.values as Record<string, unknown>).eq('id', String(payload.id))
          break
        case 'cancelPayment':
          result = await supabase.from('entries').update({ paid: false, paid_at: null, payment_method: null, payment_note: null }).eq('id', String(payload.id))
          break
        case 'updateGoals': {
          const { data: { user } } = await supabase.auth.getUser()
          result = user
            ? await supabase.from('settings').upsert({ user_id: user.id, ...(payload.values as Record<string, unknown>) })
            : { error: { message: 'Sessione non disponibile' } }
          break
        }
        case 'addRecurringShift':
          result = await supabase.from('recurring_shifts').upsert(payload, { onConflict: 'id' })
          break
        case 'deleteRecurringShift':
          result = await supabase.from('recurring_shifts').delete().eq('id', String(payload.id))
          break
        default:
          throw new Error(`Operazione offline non riconosciuta: ${operation}`)
      }

      if (result.error) throw new Error(result.error.message)
      await db.mutations.delete(item.id)
      synced += 1
    } catch (error) {
      const attempts = item.attempts + 1
      lastError = errorMessage(error)
      const retryAt = new Date(Date.now() + retryDelayMs(attempts)).toISOString()
      if (!nextAttemptAt || Date.parse(retryAt) < Date.parse(nextAttemptAt)) nextAttemptAt = retryAt
      await db.mutations.update(item.id, {
        attempts,
        lastError,
        nextAttemptAt: retryAt,
      })
    }
  }

  return {
    synced,
    pending: await db.mutations.count(),
    lastError,
    nextAttemptAt,
  }
}
