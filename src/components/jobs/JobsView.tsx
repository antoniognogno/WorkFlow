/** Lists, creates, edits and removes work assignments and their shift presets. */
import React, { useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { formatCurrency, toIsoDate } from '@/lib/utils'
import { Building2, Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { getDefaultJobColor, isValidJobColor, JOB_COLOR_PALETTE } from '@/lib/job-colors'
import { ClientsView, type ClientDetails } from '@/components/jobs/ClientsView'
import type { Client } from '@/lib/workflow-repository'

interface Preset {
  id: string
  start: string
  end: string
}

interface Job {
  id: string
  name: string
  client: string
  rate: number
  overtimeEnabled: boolean
  overtimeMultiplier: number
  rateHistory?: Array<{ id: string; effectiveFrom: string; rate: number; overtimeEnabled: boolean; overtimeMultiplier: number }>
  color: string
  presets: Preset[]
}

interface JobsViewProps {
  jobs: Job[]
  clients: Client[]
  onCreateJob: (name: string, client: string, rate: number, overtimeEnabled: boolean, overtimeMultiplier: number, color: string) => Promise<void>
  onUpdateJob: (id: string, name: string, client: string, rate: number, overtimeEnabled: boolean, overtimeMultiplier: number, applyToEntries: boolean, color: string, effectiveFrom: string) => Promise<void>
  onDeleteJob: (id: string) => Promise<void>
  onAddPreset: (jobId: string, start: string, end: string) => Promise<void>
  onDeletePreset: (id: string) => Promise<void>
  onCreateClient: (client: ClientDetails) => Promise<void>
  onUpdateClient: (id: string, client: ClientDetails) => Promise<void>
}

/**
 * Jobs page for creating, editing and deleting work/client definitions,
 * configuring rates, overtime and colors, and managing reusable time presets.
 * Data mutations are delegated to the callbacks supplied by the app shell.
 */
export const JobsView: React.FC<JobsViewProps> = ({ jobs, clients, onCreateJob, onUpdateJob, onDeleteJob, onAddPreset, onDeletePreset, onCreateClient, onUpdateClient }) => {
  const [name, setName] = useState('')
  const [client, setClient] = useState('')
  const [rate, setRate] = useState('')
  const [isUnpaid, setIsUnpaid] = useState(false)
  const [overtimeEnabled, setOvertimeEnabled] = useState(false)
  const [overtimeMultiplier, setOvertimeMultiplier] = useState('1.5')
  const [selectedColor, setSelectedColor] = useState<string>(() => getDefaultJobColor(jobs.length))

  const [presetStarts, setPresetStarts] = useState<Record<string, string>>({})
  const [presetEnds, setPresetEnds] = useState<Record<string, string>>({})
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValues, setEditValues] = useState<Record<string, { name: string; client: string; rate: string; isUnpaid: boolean; overtimeEnabled: boolean; overtimeMultiplier: string; color: string }>>({})
  const [rateChangeDecision, setRateChangeDecision] = useState<Record<string, 'future' | 'past' | undefined>>({})
  const [rateEffectiveFrom, setRateEffectiveFrom] = useState<Record<string, string>>({})
  const [confirmationText, setConfirmationText] = useState<Record<string, string>>({})
  const [showClients, setShowClients] = useState(false)

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return

    await onCreateJob(
      name.trim(),
      client.trim(),
      isUnpaid ? 0 : parseFloat(rate) || 0,
      isUnpaid ? false : overtimeEnabled,
      parseFloat(overtimeMultiplier) || 1.5,
      selectedColor,
    )

    setName('')
    setClient('')
    setRate('')
    setIsUnpaid(false)
    setOvertimeEnabled(false)
    setSelectedColor(getDefaultJobColor(jobs.length + 1))
    toast.success('Lavoro creato!')
  }

  const handleDeleteJob = async (id: string) => {
    await onDeleteJob(id)
    toast.success('Lavoro eliminato')
  }

  const handleAddPreset = async (jobId: string) => {
    const s = presetStarts[jobId] || '16:00'
    const en = presetEnds[jobId] || '18:00'

    await onAddPreset(jobId, s, en)
    toast.success('Preset aggiunto')
  }

  const handleDeletePreset = async (presetId: string) => {
    await onDeletePreset(presetId)
    toast.success('Preset rimosso')
  }

  const beginEdit = (job: Job) => {
    setEditingId(job.id)
    setEditValues((current) => ({ ...current, [job.id]: { name: job.name, client: job.client, rate: String(job.rate), isUnpaid: job.rate === 0, overtimeEnabled: job.overtimeEnabled, overtimeMultiplier: String(job.overtimeMultiplier), color: job.color } }))
    setRateChangeDecision((current) => ({ ...current, [job.id]: undefined }))
    setRateEffectiveFrom((current) => ({ ...current, [job.id]: toIsoDate(new Date()) }))
    setConfirmationText((current) => ({ ...current, [job.id]: '' }))
  }

  const hasRateChange = (job: Job) => {
    const values = editValues[job.id]
    return Boolean(values && (
      Number(values.rate) !== job.rate
      || values.isUnpaid !== (job.rate === 0)
      || values.overtimeEnabled !== job.overtimeEnabled
      || Number(values.overtimeMultiplier) !== job.overtimeMultiplier
    ))
  }

  const saveEdit = async (job: Job) => {
    const values = editValues[job.id]
    if (!values?.name.trim()) return
    const rateChanged = hasRateChange(job)
    const decision = rateChangeDecision[job.id]
    if (rateChanged && !decision) return
    if (rateChanged && decision === 'past' && confirmationText[job.id] !== 'Conferma') return
    const nextRate = values.isUnpaid ? 0 : Number(values.rate) || 0
    const nextOvertimeEnabled = values.isUnpaid ? false : values.overtimeEnabled
    await onUpdateJob(job.id, values.name.trim(), values.client.trim(), nextRate, nextOvertimeEnabled, Number(values.overtimeMultiplier) || 1.5, rateChanged && decision === 'past', isValidJobColor(values.color) ? values.color : getDefaultJobColor(0), rateEffectiveFrom[job.id] || toIsoDate(new Date()))
    setEditingId(null)
    setConfirmationText((current) => ({ ...current, [job.id]: '' }))
    setRateChangeDecision((current) => ({ ...current, [job.id]: undefined }))
  }

  if (showClients) {
    return (
      <ClientsView
        clients={clients}
        onCreateClient={onCreateClient}
        onUpdateClient={onUpdateClient}
        onBack={() => setShowClients(false)}
      />
    )
  }

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Organizzazione</p>
          <h2 className="text-2xl font-black tracking-tight">Lavori</h2>
        </div>
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setShowClients(true)}>
          <Building2 className="mr-1.5 h-4 w-4" /> Clienti
        </Button>
      </div>
      <datalist id="known-clients">
        {clients.map((client) => <option key={client.id} value={client.name} />)}
      </datalist>
      {/* Lista Lavori */}
      {jobs.map((j) => (
        <Card key={j.id}>
          <CardContent className="p-4 space-y-3">
            {editingId === j.id ? <div className="space-y-3">
              <label className="block text-xs font-semibold text-muted-foreground">Nome del lavoro<Input className="mt-1" value={editValues[j.id]?.name ?? j.name} onChange={(event) => setEditValues((current) => ({ ...current, [j.id]: { ...current[j.id], name: event.target.value } }))} aria-label="Nome del lavoro" /></label>
              <p className="-mt-2 text-[11px] text-muted-foreground">Il nome identifica l’attività nei registri, nei report e nei pagamenti.</p>
              <label className="block text-xs font-semibold text-muted-foreground">Cliente<Input className="mt-1" list="known-clients" value={editValues[j.id]?.client ?? j.client} onChange={(event) => setEditValues((current) => ({ ...current, [j.id]: { ...current[j.id], client: event.target.value } }))} placeholder="Nome del cliente" aria-label="Cliente" /></label>
              <p className="-mt-2 text-[11px] text-muted-foreground">Il cliente viene mostrato insieme al lavoro per distinguere i committenti.</p>
              <label className="flex items-center gap-2 rounded-lg border border-border p-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={Boolean(editValues[j.id]?.isUnpaid)}
                  onChange={(event) => {
                    const checked = event.target.checked
                    setRateChangeDecision((current) => ({ ...current, [j.id]: undefined }))
                    setConfirmationText((current) => ({ ...current, [j.id]: '' }))
                    setEditValues((current) => ({
                      ...current,
                      [j.id]: {
                        ...current[j.id],
                        isUnpaid: checked,
                        rate: checked ? '0' : (current[j.id]?.rate === '0' ? '' : current[j.id]?.rate),
                        overtimeEnabled: checked ? false : current[j.id]?.overtimeEnabled,
                      },
                    }))
                  }}
                />
                Attività non retribuita (volontariato, tirocinio, gratis)
              </label>
              {editValues[j.id]?.isUnpaid ? (
                <p className="text-[11px] text-muted-foreground">Nessun compenso: le ore restano nel registro e nei report, ma non compariranno tra i pagamenti.</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs font-semibold text-muted-foreground">Tariffa normale<Input className="mt-1" type="number" min="0" step="0.5" value={editValues[j.id]?.rate ?? j.rate} onChange={(event) => { setRateChangeDecision((current) => ({ ...current, [j.id]: undefined })); setConfirmationText((current) => ({ ...current, [j.id]: '' })); setEditValues((current) => ({ ...current, [j.id]: { ...current[j.id], rate: event.target.value } })) }} aria-label="Tariffa normale in euro all'ora" /></label>
                    <label className="block text-xs font-semibold text-muted-foreground">Moltiplicatore extra<Input className="mt-1" type="number" min="1" step="0.1" value={editValues[j.id]?.overtimeMultiplier ?? j.overtimeMultiplier} onChange={(event) => { setRateChangeDecision((current) => ({ ...current, [j.id]: undefined })); setConfirmationText((current) => ({ ...current, [j.id]: '' })); setEditValues((current) => ({ ...current, [j.id]: { ...current[j.id], overtimeMultiplier: event.target.value } })) }} aria-label="Moltiplicatore degli straordinari" /></label>
                  </div>
                  <p className="-mt-2 text-[11px] text-muted-foreground">La tariffa normale è l’importo orario base. Il moltiplicatore determina quanto vale un’ora straordinaria, se attivata.</p>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={editValues[j.id]?.overtimeEnabled ?? j.overtimeEnabled} onChange={(event) => { setRateChangeDecision((current) => ({ ...current, [j.id]: undefined })); setConfirmationText((current) => ({ ...current, [j.id]: '' })); setEditValues((current) => ({ ...current, [j.id]: { ...current[j.id], overtimeEnabled: event.target.checked } })) }} /> Attiva tariffa straordinari</label>
                  <p className="-mt-2 text-[11px] text-muted-foreground">Se attivo, i minuti indicati come straordinari vengono calcolati con la tariffa base moltiplicata.</p>
                </>
              )}
              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground">Colore del lavoro</p>
                <div className="flex flex-wrap gap-2">
                  {JOB_COLOR_PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Seleziona colore ${color}`}
                      onClick={() => setEditValues((current) => ({ ...current, [j.id]: { ...current[j.id], color } }))}
                      className={`h-9 w-9 rounded-xl border-2 transition-transform hover:scale-105 ${((editValues[j.id]?.color ?? j.color) === color) ? 'border-foreground scale-105' : 'border-transparent'}`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                  <label className="relative h-9 w-9 cursor-pointer overflow-hidden rounded-xl border border-border" title="Colore personalizzato">
                    <input
                      type="color"
                      value={editValues[j.id]?.color ?? j.color}
                      onChange={(event) => setEditValues((current) => ({ ...current, [j.id]: { ...current[j.id], color: event.target.value } }))}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      aria-label="Colore personalizzato"
                    />
                    <span className="absolute inset-0 border-4 border-card" style={{ backgroundColor: editValues[j.id]?.color ?? j.color }} />
                  </label>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Se cambi cliente, conviene creare un nuovo lavoro per mantenere separata la cronologia.</p>
              {hasRateChange(j) && (
                <div className="space-y-2 rounded-2xl border border-primary/25 bg-primary/5 p-3">
                  <p className="text-xs font-bold">La tariffa cambia. Da quando deve valere?</p>
                  <div className="space-y-1"><p className="text-xs font-medium text-muted-foreground">Data di efficacia</p><DateTimePicker mode="date" value={rateEffectiveFrom[j.id] ?? toIsoDate(new Date())} onChange={(value) => { setRateEffectiveFrom((current) => ({ ...current, [j.id]: value })); setRateChangeDecision((current) => ({ ...current, [j.id]: undefined })) }} label="Data di efficacia" /></div>
                  <button type="button" role="radio" aria-checked={rateChangeDecision[j.id] === 'future'} onClick={() => setRateChangeDecision((current) => ({ ...current, [j.id]: 'future' }))} className={`w-full rounded-xl border p-3 text-left text-xs ${rateChangeDecision[j.id] === 'future' ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}>
                    <span className="block font-bold">Solo per le nuove registrazioni</span>
                    <span className="mt-1 block text-muted-foreground">Le ore già inserite mantengono il compenso originale.</span>
                  </button>
                  <button type="button" role="radio" aria-checked={rateChangeDecision[j.id] === 'past'} onClick={() => setRateChangeDecision((current) => ({ ...current, [j.id]: 'past' }))} className={`w-full rounded-xl border p-3 text-left text-xs ${rateChangeDecision[j.id] === 'past' ? 'border-destructive/50 bg-destructive/5' : 'border-border bg-card'}`}>
                    <span className="block font-bold">Aggiorna anche le registrazioni passate</span>
                    <span className="mt-1 block text-muted-foreground">Modifica i compensi delle ore già registrate prima di oggi.</span>
                  </button>
                  {rateChangeDecision[j.id] === 'past' && <div className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3"><p className="text-xs font-semibold text-destructive">Questa scelta ricalcola importi storici. Scrivi “Conferma” per continuare.</p><Input value={confirmationText[j.id] ?? ''} onChange={(event) => setConfirmationText((current) => ({ ...current, [j.id]: event.target.value }))} placeholder="Conferma" aria-label="Conferma aggiornamento tariffe passate" /></div>}
                </div>
              )}
              {Boolean(j.rateHistory?.length) && <details className="rounded-xl border border-border/70 px-3 py-2"><summary className="cursor-pointer text-xs font-semibold">Storico tariffe ({j.rateHistory?.length})</summary><ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">{j.rateHistory?.slice().sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom)).map((item) => <li key={item.id} className="flex justify-between gap-2"><span>Dal {item.effectiveFrom}</span><span className="font-semibold text-foreground">{formatCurrency(item.rate)}/h{item.overtimeEnabled ? ` · straordinari ${item.overtimeMultiplier}×` : ''}</span></li>)}</ul></details>}
              <div className="flex gap-2"><Button size="sm" onClick={() => void saveEdit(j)} disabled={hasRateChange(j) && (!rateChangeDecision[j.id] || (rateChangeDecision[j.id] === 'past' && confirmationText[j.id] !== 'Conferma'))}><Check className="mr-1 h-4 w-4" /> Salva</Button><Button size="sm" variant="outline" onClick={() => setEditingId(null)}>Annulla</Button></div>
            </div> : <div className="flex justify-between items-start">
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="mt-1 h-9 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: j.color }} />
                <div>
                  <h3 className="font-bold text-base">{j.name}</h3>
                  <p className="text-xs text-muted-foreground">{j.client || 'Nessun cliente'}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className={`font-bold text-sm ${j.rate === 0 ? 'text-muted-foreground' : 'text-success'}`}>
                  {j.rate === 0 ? 'Non retribuito' : `${formatCurrency(j.rate)}/h`}
                </span>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-primary" onClick={() => beginEdit(j)} aria-label={`Modifica ${j.name}`}><Pencil className="h-4 w-4" /></Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  onClick={() => handleDeleteJob(j.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>}

            {/* Chip Preset */}
            <div className="flex flex-wrap gap-1.5">
              {j.presets.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-xs font-semibold text-foreground"
                >
                  {p.start}–{p.end}
                  <button type="button" aria-label={`Rimuovi preset ${p.start}–${p.end}`} onClick={() => handleDeletePreset(p.id)} className="text-muted-foreground hover:text-foreground">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>

            {/* Aggiunta Rapida Preset */}
            <div className="flex gap-2 items-center pt-1">
              <DateTimePicker
                mode="time"
                value={presetStarts[j.id] || '16:00'}
                onChange={(value) => setPresetStarts({ ...presetStarts, [j.id]: value })}
                label={`Ora iniziale del preset per ${j.name}`}
                className="h-8 text-xs px-2"
              />
              <DateTimePicker
                mode="time"
                value={presetEnds[j.id] || '18:00'}
                onChange={(value) => setPresetEnds({ ...presetEnds, [j.id]: value })}
                label={`Ora finale del preset per ${j.name}`}
                className="h-8 text-xs px-2"
              />
              <Button size="sm" className="h-8 bg-primary/20 text-foreground text-xs font-semibold hover:bg-primary/30" onClick={() => handleAddPreset(j.id)}>
                + Preset
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}

      {/* Creazione Nuovo Lavoro */}
      <Card>
        <CardContent className="p-4">
          <h4 className="font-bold text-sm mb-3">Nuovo lavoro</h4>
          <form onSubmit={handleCreateJob} className="space-y-2">
            <div className="flex gap-2">
              <Input placeholder="Nome (es. Ripetizioni)" value={name} onChange={(e) => setName(e.target.value)} required />
              <Input placeholder="Cliente" list="known-clients" value={client} onChange={(e) => setClient(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-border p-2 text-xs">
              <input
                type="checkbox"
                checked={isUnpaid}
                onChange={(e) => {
                  const checked = e.target.checked
                  setIsUnpaid(checked)
                  if (checked) {
                    setRate('0')
                    setOvertimeEnabled(false)
                  } else if (rate === '0') {
                    setRate('')
                  }
                }}
              />
              Attività non retribuita (volontariato, tirocinio, gratis)
            </label>
            {!isUnpaid && (
              <label className="flex items-center gap-2 rounded-lg border border-border p-2 text-xs">
                <input type="checkbox" checked={overtimeEnabled} onChange={(e) => setOvertimeEnabled(e.target.checked)} />
                Straordinari pagati di più
                {overtimeEnabled && (
                  <Input className="ml-auto h-9 w-20 text-xs" inputMode="decimal" type="number" min="1" step="0.1" value={overtimeMultiplier} onChange={(e) => setOvertimeMultiplier(e.target.value)} aria-label="Moltiplicatore straordinari" />
                )}
              </label>
            )}
            <div className="flex gap-2">
              {isUnpaid ? (
                <p className="flex-1 self-center text-[11px] text-muted-foreground">Nessun compenso (0 €/h): contato solo nelle ore.</p>
              ) : (
                <Input
                  type="number"
                  inputMode="decimal"
                  step="0.5"
                  placeholder="Tariffa €/ora"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                  required
                />
              )}
              <Button type="submit" className="font-bold shrink-0">
                <Plus className="h-4 w-4 mr-1" /> Crea
              </Button>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold text-muted-foreground">Colore del lavoro</p>
              <div className="flex flex-wrap gap-2">
                {JOB_COLOR_PALETTE.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Seleziona colore ${color}`}
                    onClick={() => setSelectedColor(color)}
                    className={`h-9 w-9 rounded-xl border-2 transition-transform hover:scale-105 ${selectedColor === color ? 'border-foreground scale-105' : 'border-transparent'}`}
                    style={{ backgroundColor: color }}
                  />
                ))}
                <label className="relative h-9 w-9 cursor-pointer overflow-hidden rounded-xl border border-border" title="Colore personalizzato">
                  <input type="color" value={selectedColor} onChange={(event) => setSelectedColor(event.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Colore personalizzato" />
                  <span className="absolute inset-0 border-4 border-card" style={{ backgroundColor: selectedColor }} />
                </label>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}