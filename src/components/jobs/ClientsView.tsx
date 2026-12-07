/** Manages reusable client contact and billing details in a focused subview. */
import { useState } from 'react'
import { ArrowLeft, Building2, Check, Pencil, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

export interface Client {
  id: string
  name: string
  email: string
  phone: string
  billingAddress: string
  taxId: string
}

export interface ClientDetails {
  name: string
  email: string
  phone: string
  billingAddress: string
  taxId: string
}

interface ClientsViewProps {
  clients: Client[]
  onCreateClient: (client: ClientDetails) => Promise<void>
  onUpdateClient: (id: string, client: ClientDetails) => Promise<void>
  onBack: () => void
}

const emptyClient: ClientDetails = { name: '', email: '', phone: '', billingAddress: '', taxId: '' }

export function ClientsView({ clients, onCreateClient, onUpdateClient, onBack }: ClientsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<ClientDetails>(emptyClient)
  const [saving, setSaving] = useState(false)

  const editClient = (client: Client) => {
    setEditingId(client.id)
    setDraft({
      name: client.name,
      email: client.email,
      phone: client.phone,
      billingAddress: client.billingAddress,
      taxId: client.taxId,
    })
  }

  const saveClient = async (event: React.FormEvent) => {
    event.preventDefault()
    const name = draft.name.trim()
    if (!name || saving) return
    const value = { ...draft, name }
    setSaving(true)
    try {
      if (editingId) await onUpdateClient(editingId, value)
      else await onCreateClient(value)
      setEditingId(null)
      setDraft(emptyClient)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="view-enter space-y-4 pb-24" aria-label="Anagrafica clienti">
      <button type="button" onClick={onBack} className="flex min-h-10 items-center gap-2 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Torna ai lavori
      </button>
      <header className="flex items-center gap-3">
        <div className="rounded-2xl bg-primary/10 p-2.5 text-primary"><Building2 className="h-5 w-5" /></div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Anagrafica</p>
          <h2 className="text-2xl font-black">Clienti</h2>
        </div>
      </header>
      <p className="text-xs leading-relaxed text-muted-foreground">Salva i dati una volta sola: potrai riutilizzare il cliente nei lavori e nei relativi report.</p>

      <div className="space-y-2">
        {clients.map((client) => (
          <Card key={client.id}>
            <CardContent className="flex items-center gap-3 p-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-bold text-primary">
                {client.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{client.name}</p>
                <p className="truncate text-xs text-muted-foreground">{client.email || client.phone || client.billingAddress || 'Aggiungi i dati di contatto'}</p>
              </div>
              <Button variant="ghost" size="icon" aria-label={`Modifica ${client.name}`} onClick={() => editClient(client)}><Pencil className="h-4 w-4" /></Button>
            </CardContent>
          </Card>
        ))}
        {clients.length === 0 && <p className="rounded-2xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">Non hai ancora clienti salvati. Creane uno qui sotto o aggiungilo mentre registri un lavoro.</p>}
      </div>

      <Card>
        <CardContent className="p-4">
          <h3 className="mb-3 text-sm font-bold">{editingId ? 'Modifica cliente' : 'Nuovo cliente'}</h3>
          <form onSubmit={(event) => void saveClient(event)} className="space-y-2.5">
            <label className="block text-xs font-medium text-muted-foreground">Nome / ragione sociale<Input className="mt-1" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} autoComplete="organization" required maxLength={120} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-muted-foreground">Email<Input className="mt-1" type="email" value={draft.email} onChange={(event) => setDraft((current) => ({ ...current, email: event.target.value }))} autoComplete="email" maxLength={254} /></label>
              <label className="block text-xs font-medium text-muted-foreground">Telefono<Input className="mt-1" type="tel" value={draft.phone} onChange={(event) => setDraft((current) => ({ ...current, phone: event.target.value }))} autoComplete="tel" maxLength={40} /></label>
            </div>
            <label className="block text-xs font-medium text-muted-foreground">Indirizzo di fatturazione<Input className="mt-1" value={draft.billingAddress} onChange={(event) => setDraft((current) => ({ ...current, billingAddress: event.target.value }))} autoComplete="street-address" maxLength={240} /></label>
            <label className="block text-xs font-medium text-muted-foreground">Codice fiscale / partita IVA<Input className="mt-1" value={draft.taxId} onChange={(event) => setDraft((current) => ({ ...current, taxId: event.target.value }))} autoComplete="off" maxLength={32} /></label>
            <div className="flex gap-2 pt-1">
              <Button type="submit" className="flex-1" disabled={saving}><Check className="mr-1.5 h-4 w-4" />{saving ? 'Salvataggio…' : editingId ? 'Salva modifiche' : 'Aggiungi cliente'}</Button>
              {editingId && <Button type="button" variant="outline" aria-label="Annulla modifica cliente" onClick={() => { setEditingId(null); setDraft(emptyClient) }}><X className="h-4 w-4" /></Button>}
              {!editingId && <Button type="button" variant="outline" aria-label="Svuota modulo cliente" onClick={() => setDraft(emptyClient)}><Plus className="h-4 w-4" /></Button>}
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  )
}
