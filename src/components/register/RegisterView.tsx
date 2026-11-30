import React, { useMemo, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { calculateMinutes, formatCurrency, formatDateItalian, formatDuration } from '@/lib/utils'
import { Archive, BriefcaseBusiness, ChevronDown, Clock3, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { Select } from '@/components/ui/select'

interface Job {
  id: string
  name: string
  client: string
  rate: number
  overtimeEnabled: boolean
  overtimeMultiplier: number
  color?: string
  presets: Array<{ id: string; start: string; end: string }>
}

interface Entry {
  id: string
  jobId: string
  date: string
  start: string
  end: string
  minutes: number
  rate: number
  paid: boolean
  breakMinutes: number
  overtimeMinutes: number
  overtimeRate: number
  note?: string
  deletedAt?: string | null
}

interface RegisterViewProps {
  jobs: Job[]
  entries: Entry[]
  trashEntries: Entry[]
  onAddEntry: (jobId: string, date: string, start: string, end: string, breakMinutes: number, overtimeMinutes: number, note: string) => Promise<void>
  onUpdateEntry: (id: string, jobId: string, date: string, start: string, end: string, breakMinutes: number, overtimeMinutes: number, note: string) => Promise<void>
  onDeleteEntry: (id: string) => Promise<void>
  onRestoreEntry: (id: string) => Promise<void>
  onPermanentlyDeleteEntry: (id: string) => Promise<void>
  onCreateJob: (name: string, client: string, rate: number, overtimeEnabled: boolean, overtimeMultiplier: number, color?: string) => Promise<void>
}

const emptyForm = { jobId: '', date: '', start: '16:00', end: '18:00', breakMinutes: '0', overtimeMinutes: '0', note: '' }

const formatDateInput = (isoDate: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : isoDate
}

const normalizeDateInput = (value: string) => {
  const digits = value.replace(/\D/g, '')
  if (digits.length !== 8) return null
  const day = digits.slice(0, 2)
  const month = digits.slice(2, 4)
  const year = digits.slice(4)
  const candidate = `${year}-${month}-${day}`
  const parsed = new Date(`${candidate}T12:00:00`)
  return parsed.getFullYear() === Number(year) && parsed.getMonth() + 1 === Number(month) && parsed.getDate() === Number(day)
    ? candidate
    : null
}

const normalizeTimeInput = (value: string) => {
  const digits = value.replace(/\D/g, '')
  if (digits.length !== 4) return null
  const hours = digits.slice(0, 2)
  const minutes = digits.slice(2)
  if (Number(hours) > 23 || Number(minutes) > 59) return null
  return `${hours}:${minutes}`
}

const formatTrashAge = (deletedAt?: string | null) => {
  if (!deletedAt) return 'Nel cestino'
  const deleted = new Date(deletedAt)
  if (Number.isNaN(deleted.getTime())) return 'Nel cestino'
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - deleted.getTime()) / 60000))
  if (elapsedMinutes < 1) return 'Nel cestino da ora'
  if (elapsedMinutes < 60) return `Nel cestino da ${elapsedMinutes} min`
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24) return `Nel cestino da ${elapsedHours} h`
  const elapsedDays = Math.floor(elapsedHours / 24)
  return `Nel cestino da ${elapsedDays} ${elapsedDays === 1 ? 'giorno' : 'giorni'}`
}

export const RegisterView: React.FC<RegisterViewProps> = ({
  jobs, entries, trashEntries, onAddEntry, onUpdateEntry, onDeleteEntry, onRestoreEntry, onPermanentlyDeleteEntry, onCreateJob,
}) => {
  const today = new Date().toISOString().slice(0, 10)
  const requestedDate = localStorage.getItem('workflow-selected-entry-date')
  const initialDate = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : today
  if (requestedDate) localStorage.removeItem('workflow-selected-entry-date')
  const [form, setForm] = useState({ ...emptyForm, jobId: jobs[0]?.id ?? '', date: initialDate })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [showTrash, setShowTrash] = useState(false)
  const [newJobName, setNewJobName] = useState('')
  const [newJobClient, setNewJobClient] = useState('')
  const [newJobRate, setNewJobRate] = useState('')
  const [newJobUnpaid, setNewJobUnpaid] = useState(false)
  const [newJobOvertime, setNewJobOvertime] = useState(false)
  const [newJobMultiplier, setNewJobMultiplier] = useState('1.5')
  const [dateInput, setDateInput] = useState(formatDateInput(initialDate))
  const [trashConfirmation, setTrashConfirmation] = useState<{ type: 'restore' | 'delete'; entry: Entry } | null>(null)
  const [showNotes, setShowNotes] = useState(false)
  const selectedJob = jobs.find((job) => job.id === form.jobId)
  const sortedEntries = useMemo(() => [...entries].sort((a, b) => `${b.date}${b.start}`.localeCompare(`${a.date}${a.start}`)), [entries])
  const visibleEntries = showAll ? sortedEntries : sortedEntries.slice(0, 5)
  const now = new Date()
  const monthKey = now.toISOString().slice(0, 7)
  const monthEntries = entries.filter((entry) => entry.date.startsWith(monthKey))
  const monthWorkdays = new Set(monthEntries.map((entry) => entry.date)).size
  const totalMinutes = (items: Entry[]) => items.reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0)
  const totalPay = (items: Entry[]) => items.reduce((sum, entry) => sum + (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate), 0)

  const updateForm = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const submitEntry = async (event: React.FormEvent) => {
    event.preventDefault()
    const date = normalizeDateInput(dateInput) ?? form.date
    const start = normalizeTimeInput(form.start)
    const end = normalizeTimeInput(form.end)
    if (!form.jobId || !date || !start || !end || calculateMinutes(start, end) <= 0) return
    const breakMinutes = Math.max(0, Number(form.breakMinutes) || 0)
    const overtimeMinutes = Math.max(0, Number(form.overtimeMinutes) || 0)
    if (editingId) await onUpdateEntry(editingId, form.jobId, date, start, end, breakMinutes, overtimeMinutes, form.note)
    else await onAddEntry(form.jobId, date, start, end, breakMinutes, overtimeMinutes, form.note)
    setEditingId(null)
    setShowNotes(false)
    setForm({ ...emptyForm, jobId: form.jobId, date: today })
    setDateInput(formatDateInput(today))
  }
  const startEdit = (entry: Entry) => {
    setEditingId(entry.id)
    setShowNotes(Boolean(entry.note?.trim()))
    setForm({ jobId: entry.jobId, date: entry.date, start: entry.start, end: entry.end, breakMinutes: String(entry.breakMinutes), overtimeMinutes: String(entry.overtimeMinutes), note: entry.note ?? '' })
    setDateInput(formatDateInput(entry.date))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const createJob = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!newJobName.trim()) return
    await onCreateJob(
      newJobName.trim(),
      newJobClient.trim(),
      newJobUnpaid ? 0 : Number(newJobRate) || 0,
      newJobUnpaid ? false : newJobOvertime,
      Number(newJobMultiplier) || 1.5,
    )
    setNewJobName('')
    setNewJobClient('')
    setNewJobRate('')
    setNewJobUnpaid(false)
    setNewJobOvertime(false)
  }
  const confirmTrashAction = async () => {
    if (!trashConfirmation) return
    if (trashConfirmation.type === 'restore') {
      await onRestoreEntry(trashConfirmation.entry.id)
    } else {
      await onPermanentlyDeleteEntry(trashConfirmation.entry.id)
    }
    setTrashConfirmation(null)
  }

  return (
    <div className="space-y-4 pb-24">
      <div><p className="text-sm text-muted-foreground">Panoramica</p><h2 className="text-2xl font-black">Le tue ore</h2></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="border-[#29445a] bg-[#12283a]">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#9bb6c8]">Questo mese</p>
            <p className="mt-2 text-3xl font-black text-[#edf6fb]">{formatDuration(totalMinutes(monthEntries))}</p>
            <p className="mt-1 text-lg font-bold text-[#9fd0bd]">{formatCurrency(totalPay(monthEntries))}</p>
          </CardContent>
        </Card>
        <Card className="border-[#51405b] bg-[#2a2432]">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#c2aecb]">Attività recenti</p>
            <p className="mt-2 text-3xl font-black text-[#edf6fb]">{monthWorkdays}</p>
            <p className="mt-1 text-xs text-[#c2aecb]">
              {monthWorkdays === 1 ? 'giorno lavorato' : 'giorni lavorati'} · {monthEntries.length} {monthEntries.length === 1 ? 'registrazione' : 'registrazioni'} · {trashEntries.length} nel cestino
            </p>
          </CardContent>
        </Card>
      </div>

      <Card><CardContent className="p-4">
        <div className="mb-3 flex items-center gap-2"><Clock3 className="h-4 w-4 text-primary" /><h3 className="font-bold">{editingId ? 'Modifica registrazione' : 'Registra attività'}</h3>{editingId && <button type="button" className="ml-auto text-muted-foreground" onClick={() => { setEditingId(null); setShowNotes(false); setForm({ ...emptyForm, jobId: form.jobId, date: today }); setDateInput(formatDateInput(today)) }}><X className="h-4 w-4" /></button>}</div>
        <form onSubmit={submitEntry} className="space-y-3">
          <Select value={form.jobId} onChange={(value) => updateForm('jobId', value)} required options={[{ value: '', label: 'Scegli un lavoro' }, ...jobs.map((job) => ({ value: job.id, label: `${job.name}${job.client ? ` · ${job.client}` : ' · Nessun cliente'} · ${job.rate === 0 ? 'Non retribuito' : `${formatCurrency(job.rate)}/h`}` }))]} />
          <div className="grid grid-cols-2 gap-2">
            <Input type="text" inputMode="numeric" autoComplete="off" placeholder="gg/mm/aaaa" aria-label="Data (giorno, mese, anno)" value={dateInput} onChange={(event) => setDateInput(event.target.value)} onBlur={() => { const normalized = normalizeDateInput(dateInput); if (normalized) { updateForm('date', normalized); setDateInput(formatDateInput(normalized)) } }} required />
            <div className="grid min-w-0 grid-cols-2 gap-2"><Input type="text" inputMode="numeric" autoComplete="off" placeholder="Inizio (hh:mm)" aria-label="Orario di inizio" value={form.start} onChange={(event) => updateForm('start', event.target.value)} onBlur={() => { const normalized = normalizeTimeInput(form.start); if (normalized) updateForm('start', normalized) }} required /><Input type="text" inputMode="numeric" autoComplete="off" placeholder="Fine (hh:mm)" aria-label="Orario di fine" value={form.end} onChange={(event) => updateForm('end', event.target.value)} onBlur={() => { const normalized = normalizeTimeInput(form.end); if (normalized) updateForm('end', normalized) }} required /></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted-foreground">Pausa / riposo (min)<Input className="mt-1" inputMode="numeric" type="number" min="0" step="5" value={form.breakMinutes} onChange={(event) => updateForm('breakMinutes', event.target.value)} /></label>
            <label className="text-xs text-muted-foreground">Straordinari (min)<Input className="mt-1" inputMode="numeric" type="number" min="0" step="15" value={form.overtimeMinutes} onChange={(event) => updateForm('overtimeMinutes', event.target.value)} /></label>
          </div>
          {selectedJob?.overtimeEnabled && <p className="text-xs text-muted-foreground">Straordinari pagati {selectedJob.overtimeMultiplier}× ({formatCurrency(selectedJob.rate * selectedJob.overtimeMultiplier)}/h)</p>}
          {selectedJob?.presets.length ? <div className="flex flex-wrap gap-2">{selectedJob.presets.map((preset) => <button key={preset.id} type="button" onClick={() => setForm((current) => ({ ...current, start: preset.start, end: preset.end }))} className="rounded-lg border border-border bg-muted/60 px-3 py-1.5 text-xs font-semibold text-foreground hover:border-primary/50">{preset.start} – {preset.end}</button>)}</div> : null}
          <div className="overflow-hidden rounded-xl border border-border bg-background/40">
            <button
              type="button"
              onClick={() => setShowNotes((value) => !value)}
              aria-expanded={showNotes}
              aria-controls="entry-notes"
              className="flex min-h-11 w-full items-center justify-between px-3 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
            >
              <span className="flex items-center gap-2">
                <Plus className={`h-4 w-4 transition-transform duration-200 ${showNotes ? 'rotate-45' : ''}`} />
                {showNotes ? 'Chiudi note' : form.note.trim() ? 'Modifica note' : 'Aggiungi note'}
              </span>
              {form.note.trim() && <span className="max-w-36 truncate rounded-full bg-primary/10 px-2 py-1 text-[10px] text-primary">{form.note.trim()}</span>}
              {!form.note.trim() && <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${showNotes ? 'rotate-180' : ''}`} />}
            </button>
            {showNotes && (
              <div id="entry-notes" className="view-enter border-t border-border p-3">
                <label className="block text-xs text-muted-foreground" htmlFor="entry-note">
                  Note attività
                  <textarea
                    id="entry-note"
                    value={form.note}
                    onChange={(event) => updateForm('note', event.target.value)}
                    placeholder="Cosa hai fatto oggi?"
                    maxLength={1000}
                    rows={3}
                    autoFocus
                    className="mt-2 w-full resize-none rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary"
                  />
                </label>
              </div>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={!selectedJob}>{editingId ? 'Salva modifiche' : 'Registra ora'}</Button>
        </form>
      </CardContent></Card>

      <Card><CardContent className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Attività</p>
            <p className="text-sm font-bold">Registrazioni recenti</p>
          </div>
          <Archive className="h-5 w-5 text-primary" />
        </div>
        <div className="space-y-2">
          {visibleEntries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center">
              <Clock3 className="mx-auto h-6 w-6 text-muted-foreground" />
              <p className="mt-2 text-sm text-muted-foreground">Nessuna attività registrata</p>
            </div>
          ) : visibleEntries.map((entry) => {
            const job = jobs.find((item) => item.id === entry.jobId)
            const amount = (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
            return (
              <div key={entry.id} className="group flex items-center gap-3 rounded-2xl border border-border/80 bg-background/40 p-3 transition-[border-color,background-color,transform] duration-200 active:scale-[0.995]">
                <div className="h-12 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: job?.color || '#7aa6bd' }} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{job?.name ?? 'Lavoro'}{job?.client ? ` · ${job.client}` : ''}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{formatDateItalian(entry.date)} · {entry.start}–{entry.end}</p>
                    </div>
                    {amount === 0 ? (
                      <p className="shrink-0 text-xs font-semibold text-muted-foreground">Non retribuito</p>
                    ) : (
                      <p className="shrink-0 text-sm font-black text-success">{formatCurrency(amount)}</p>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {formatDuration(entry.minutes)} lavorate{entry.overtimeMinutes ? ` · ${formatDuration(entry.overtimeMinutes)} extra` : ''}{entry.breakMinutes ? ` · pausa ${formatDuration(entry.breakMinutes)}` : ''}
                  </p>
                  {entry.note && <p className="mt-1 line-clamp-2 rounded-lg bg-muted/40 px-2 py-1 text-[11px] italic text-muted-foreground">{entry.note}</p>}
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Modifica entrata" onClick={() => startEdit(entry)}><Pencil className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Sposta nel cestino" onClick={() => void onDeleteEntry(entry.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                </div>
              </div>
            )
          })}
        </div>
        {sortedEntries.length > 5 && <button type="button" className="mt-3 w-full text-xs font-semibold text-primary" onClick={() => setShowAll((value) => !value)}>{showAll ? 'Mostra meno' : `Vedi tutte (${sortedEntries.length})`}</button>}
      </CardContent></Card>

      {trashEntries.length > 0 && <Card className="border-rose-900/60"><CardContent className="p-4">
        <button type="button" className="flex w-full items-center justify-between text-sm font-semibold" onClick={() => setShowTrash((value) => !value)}>Cestino ({trashEntries.length})<span className="text-xs text-muted-foreground">{showTrash ? 'Nascondi' : 'Apri'}</span></button>
        {showTrash && <div className="mt-2 divide-y divide-border">{trashEntries.map((entry) => {
          const job = jobs.find((item) => item.id === entry.jobId)
          return <div key={entry.id} className="flex items-center justify-between py-2 text-xs">
            <span>
              <span className="block">{formatDateItalian(entry.date)} · {job?.name ?? 'Lavoro'}</span>
              <span className="mt-0.5 block text-[10px] text-muted-foreground">{formatTrashAge(entry.deletedAt)}</span>
            </span>
            <span className="flex gap-2">
              <button type="button" className="trash-recover flex min-h-9 items-center gap-1 rounded-lg px-2.5 font-bold" onClick={() => setTrashConfirmation({ type: 'restore', entry })}><RotateCcw className="h-3.5 w-3.5" /> Recupera</button>
              <button type="button" className="trash-delete flex min-h-9 items-center rounded-lg px-2.5 font-bold" onClick={() => setTrashConfirmation({ type: 'delete', entry })}>Elimina</button>
            </span>
          </div>
        })}</div>}
      </CardContent></Card>}

      <Card><CardContent className="p-4"><div className="mb-3 flex items-center gap-2"><BriefcaseBusiness className="h-4 w-4 text-primary" /><h3 className="font-bold">Nuovo lavoro</h3></div><form onSubmit={createJob} className="space-y-2"><Input placeholder="Nome del lavoro" value={newJobName} onChange={(event) => setNewJobName(event.target.value)} required /><label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={newJobUnpaid} onChange={(event) => { const checked = event.target.checked; setNewJobUnpaid(checked); if (checked) { setNewJobRate('0'); setNewJobOvertime(false) } else if (newJobRate === '0') { setNewJobRate('') } }} /> Attività non retribuita (volontariato, tirocinio, gratis)</label><div className="grid grid-cols-2 gap-2"><Input placeholder="Cliente" value={newJobClient} onChange={(event) => setNewJobClient(event.target.value)} />{newJobUnpaid ? <p className="self-center text-[11px] text-muted-foreground">Nessun compenso (0 €/h)</p> : <Input inputMode="decimal" type="number" min="0" step="0.5" placeholder="€/ora" value={newJobRate} onChange={(event) => setNewJobRate(event.target.value)} required />}</div>{!newJobUnpaid && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={newJobOvertime} onChange={(event) => setNewJobOvertime(event.target.checked)} /> Straordinari maggiorati {newJobOvertime && <Input className="ml-auto h-9 w-20" inputMode="decimal" type="number" min="1" step="0.1" value={newJobMultiplier} onChange={(event) => setNewJobMultiplier(event.target.value)} />}</label>}<Button type="submit" className="w-full"><Plus className="mr-1 h-4 w-4" /> Crea lavoro</Button></form></CardContent></Card>

      {trashConfirmation && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="trash-confirmation-title">
          <Card className="w-full max-w-md animate-[view-enter_180ms_ease-out]">
            <CardContent className="space-y-4 p-5">
              <div className="flex items-start gap-3">
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${trashConfirmation.type === 'delete' ? 'trash-delete' : 'trash-recover'}`}>
                  {trashConfirmation.type === 'delete' ? <Trash2 className="h-5 w-5" /> : <RotateCcw className="h-5 w-5" />}
                </div>
                <div>
                  <h3 id="trash-confirmation-title" className="font-bold">
                    {trashConfirmation.type === 'delete' ? 'Eliminare definitivamente?' : 'Recuperare questa attività?'}
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {trashConfirmation.type === 'delete' ? 'L’attività verrà rimossa senza possibilità di recupero.' : 'L’attività tornerà tra le registrazioni attive.'}
                  </p>
                </div>
              </div>
              {(() => {
                const job = jobs.find((item) => item.id === trashConfirmation.entry.jobId)
                const amount = (trashConfirmation.entry.minutes / 60) * trashConfirmation.entry.rate + (trashConfirmation.entry.overtimeMinutes / 60) * (trashConfirmation.entry.overtimeRate || trashConfirmation.entry.rate)
                return (
                  <div className="rounded-2xl border border-border bg-background/60 p-3">
                    <p className="text-sm font-bold">{job?.name ?? 'Lavoro'}{job?.client ? ` · ${job.client}` : ''}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDateItalian(trashConfirmation.entry.date)} · {trashConfirmation.entry.start}–{trashConfirmation.entry.end}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDuration(trashConfirmation.entry.minutes)} lavorate{trashConfirmation.entry.overtimeMinutes ? ` + ${formatDuration(trashConfirmation.entry.overtimeMinutes)} extra` : ''}
                    </p>
                    {trashConfirmation.entry.note && <p className="mt-2 line-clamp-3 text-xs italic text-muted-foreground">{trashConfirmation.entry.note}</p>}
                    <p className="mt-2 text-right text-base font-black text-success">{formatCurrency(amount)}</p>
                  </div>
                )
              })()}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={() => setTrashConfirmation(null)}>Annulla</Button>
                <Button
                  className={trashConfirmation.type === 'delete'
                    ? 'trash-delete min-h-11 border-0'
                    : 'trash-recover min-h-11 border-0'}
                  onClick={() => void confirmTrashAction()}
                >
                  {trashConfirmation.type === 'delete' ? 'Elimina' : 'Recupera'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
