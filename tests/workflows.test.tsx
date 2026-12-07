/** Covers the main job, shift registration, payment and report user flows. */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { JobsView } from '@/components/jobs/JobsView'
import { RegisterView } from '@/components/register/RegisterView'
import { CalendarView } from '@/components/register/CalendarView'
import { PaymentsView } from '@/components/payments/PaymentsView'
import { ReportView } from '@/components/report/ReportView'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { toIsoDate } from '@/lib/utils'

const job = {
  id: 'job-1',
  name: 'Babysitter',
  client: 'Martina',
  rate: 15,
  overtimeEnabled: false,
  overtimeMultiplier: 1.5,
  color: '#7aa6bd',
  presets: [],
}

const entry = {
  id: 'entry-1',
  jobId: job.id,
  date: toIsoDate(new Date()),
  start: '16:00',
  end: '18:00',
  minutes: 120,
  rate: 15,
  paid: false,
  paidAt: null,
  paymentMethod: null,
  paymentNote: null,
  breakMinutes: 0,
  overtimeMinutes: 0,
  overtimeRate: 15,
}

const noopAsync = async () => {}
const noopPayment = async () => true
const noopRecordPartialPayment = async () => true

describe('main user workflows', () => {
  it('creates a job with its client and hourly rate', async () => {
    const user = userEvent.setup()
    const onCreateJob = vi.fn().mockResolvedValue(undefined)

    render(<JobsView jobs={[]} clients={[]} onCreateJob={onCreateJob} onUpdateJob={noopAsync} onDeleteJob={noopAsync} onAddPreset={noopAsync} onDeletePreset={noopAsync} onCreateClient={noopAsync} onUpdateClient={noopAsync} />)
    await user.type(screen.getByPlaceholderText('Nome (es. Ripetizioni)'), 'Pattinaggio')
    await user.type(screen.getByPlaceholderText('Cliente'), 'ASD Pieris')
    await user.type(screen.getByPlaceholderText('Tariffa €/ora'), '10')
    await user.click(screen.getByRole('button', { name: 'Crea' }))

    expect(onCreateJob).toHaveBeenCalledWith('Pattinaggio', 'ASD Pieris', 10, false, 1.5, '#7aa6bd')
  })

  it('edits a job without applying changes to historical entries', async () => {
    const user = userEvent.setup()
    const onUpdateJob = vi.fn().mockResolvedValue(undefined)

    render(<JobsView jobs={[job]} clients={[]} onCreateJob={noopAsync} onUpdateJob={onUpdateJob} onDeleteJob={noopAsync} onAddPreset={noopAsync} onDeletePreset={noopAsync} onCreateClient={noopAsync} onUpdateClient={noopAsync} />)
    await user.click(screen.getByRole('button', { name: 'Modifica Babysitter' }))
    const nameInput = screen.getByRole('textbox', { name: 'Nome del lavoro' })
    await user.clear(nameInput)
    await user.type(nameInput, 'Baby Sitter')
    await user.click(screen.getByRole('button', { name: /Salva/ }))

    expect(onUpdateJob).toHaveBeenCalledWith('job-1', 'Baby Sitter', 'Martina', 15, false, 1.5, false, '#7aa6bd', entry.date)
  })

  it('adds a work entry using the shared time sheet and break values', async () => {
    const user = userEvent.setup()
    const onAddEntry = vi.fn().mockResolvedValue(undefined)

    render(<RegisterView jobs={[job]} entries={[]} trashEntries={[]} recurringShifts={[]} onAddRecurringShift={noopAsync} onRemoveRecurringShift={noopAsync} onAddEntry={onAddEntry} onUpdateEntry={noopAsync} onDeleteEntry={noopAsync} onRestoreEntry={noopAsync} onPermanentlyDeleteEntry={noopAsync} onCreateJob={noopAsync} />)
    await user.click(screen.getByRole('button', { name: 'Orario di inizio' }))
    const startHours = screen.getByRole('spinbutton', { name: 'Ore' })
    for (let index = 0; index < 7; index += 1) fireEvent.keyDown(startHours, { key: 'ArrowUp' })
    await user.click(screen.getByRole('button', { name: 'Imposta orario' }))
    await user.click(screen.getByRole('button', { name: 'Orario di fine' }))
    const endHours = screen.getByRole('spinbutton', { name: 'Ore' })
    const endMinutes = screen.getByRole('spinbutton', { name: 'Minuti' })
    for (let index = 0; index < 7; index += 1) fireEvent.keyDown(endHours, { key: 'ArrowUp' })
    for (let index = 0; index < 30; index += 1) fireEvent.keyDown(endMinutes, { key: 'ArrowDown' })
    await user.click(screen.getByRole('button', { name: 'Imposta orario' }))
    await user.clear(screen.getByRole('spinbutton', { name: /Pausa/ }))
    await user.type(screen.getByRole('spinbutton', { name: /Pausa/ }), '15')
    await user.click(screen.getByRole('button', { name: 'Registra ora' }))

    expect(onAddEntry).toHaveBeenCalledWith('job-1', entry.date, '09:00', '11:30', 15, 0, '')
  })

  it('keeps the end at least an hour after a later start and supports overnight shifts', async () => {
    const user = userEvent.setup()
    const onAddEntry = vi.fn().mockResolvedValue(undefined)

    render(<RegisterView jobs={[job]} entries={[]} trashEntries={[]} recurringShifts={[]} onAddRecurringShift={noopAsync} onRemoveRecurringShift={noopAsync} onAddEntry={onAddEntry} onUpdateEntry={noopAsync} onDeleteEntry={noopAsync} onRestoreEntry={noopAsync} onPermanentlyDeleteEntry={noopAsync} onCreateJob={noopAsync} />)

    await user.click(screen.getByRole('button', { name: 'Orario di inizio' }))
    const startHours = screen.getByRole('spinbutton', { name: 'Ore' })
    for (let index = 0; index < 5; index += 1) fireEvent.keyDown(startHours, { key: 'ArrowDown' })
    await user.click(screen.getByRole('button', { name: 'Imposta orario' }))
    expect(screen.getByRole('button', { name: 'Orario di fine' })).toHaveTextContent('22:00')

    await user.click(screen.getByRole('button', { name: 'Orario di fine' }))
    const endHours = screen.getByRole('spinbutton', { name: 'Ore' })
    for (let index = 0; index < 12; index += 1) fireEvent.keyDown(endHours, { key: 'ArrowUp' })
    await user.click(screen.getByRole('button', { name: 'Imposta orario' }))
    expect(screen.getByText('Turno notturno: termina il giorno successivo.')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Registra ora' }))
    expect(onAddEntry).toHaveBeenCalledWith('job-1', entry.date, '21:00', '10:00', 0, 0, '')
  })

  it('shows and confirms a recurring shift in the quick agenda widget', async () => {
    const user = userEvent.setup()
    const onAddEntry = vi.fn().mockResolvedValue(undefined)
    const configKey = 'workflow-widgets-config-v2'
    const oldValue = localStorage.getItem(configKey)
    const recurringShift = {
      id: 'shift-1',
      jobId: job.id,
      weekday: new Date().getDay(),
      start: '09:00',
      end: '12:00',
      breakMinutes: 15,
    }
    localStorage.setItem(configKey, JSON.stringify({
      timer: false,
      quickLog: true,
      unpaidClients: false,
      weekStrip: true,
      agendaNext: true,
      overduePayments: false,
      monthComparison: false,
      goals: false,
    }))

    try {
      render(<RegisterView jobs={[job]} entries={[]} trashEntries={[]} recurringShifts={[recurringShift]} onAddRecurringShift={noopAsync} onRemoveRecurringShift={noopAsync} onAddEntry={onAddEntry} onUpdateEntry={noopAsync} onDeleteEntry={noopAsync} onRestoreEntry={noopAsync} onPermanentlyDeleteEntry={noopAsync} onCreateJob={noopAsync} />)

      expect(screen.getByText('Agenda di oggi')).toBeVisible()
      await user.click(screen.getAllByRole('button', { name: 'Conferma' })[0])

      expect(onAddEntry).toHaveBeenCalledWith('job-1', entry.date, '09:00', '12:00', 15, 0, '')
    } finally {
      if (oldValue === null) localStorage.removeItem(configKey)
      else localStorage.setItem(configKey, oldValue)
    }
  })

  it('highlights today and shows event dots with a job-color legend', () => {
    const today = toIsoDate(new Date())
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const emptyDateLabel = `${tomorrow.getDate()} ${tomorrow.toLocaleDateString('it-IT', { month: 'long' })}`
    const secondJob = { ...job, id: 'job-2', name: 'Lingue', color: '#b58bc4' }
    const calendarEntries = [
      { ...entry, id: 'calendar-1', date: today },
      { ...entry, id: 'calendar-2', date: today, start: '18:00', end: '19:00' },
      { ...entry, id: 'calendar-3', jobId: secondJob.id, date: today },
      { ...entry, id: 'calendar-4', jobId: secondJob.id, date: today, start: '19:00', end: '20:00' },
    ]
    const storageKey = 'workflow-calendar-month-v1'
    const oldMonth = localStorage.getItem(storageKey)
    localStorage.removeItem(storageKey)

    try {
      render(<CalendarView entries={calendarEntries} jobs={[job, secondJob]} onMoveEntry={async () => true} onBack={() => {}} />)

      const todayButton = screen.getByRole('button', { name: /oggi, 4 registrazioni/ })
      expect(todayButton).toHaveAttribute('aria-pressed', 'true')
      expect(todayButton).toHaveClass('ring-2')
      expect(screen.getByText('+1')).toBeVisible()
      expect(screen.getByText('Lavori del mese')).toBeVisible()
      expect(screen.getAllByText('Babysitter').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Lingue').length).toBeGreaterThan(0)
      expect(screen.getByRole('button', { name: `${emptyDateLabel}, 0 registrazioni` }).querySelector('[aria-hidden="true"]')).toBeNull()

      const dots = todayButton.querySelectorAll('[aria-hidden="true"] span.rounded-full')
      expect(dots[0]).toHaveClass('h-2', 'w-2', 'border-primary')
      fireEvent.click(screen.getByRole('button', { name: 'Babysitter' }))
      expect(screen.getByRole('button', { name: 'Babysitter' })).toHaveAttribute('aria-pressed', 'true')
      expect(dots[0]).toHaveClass('h-3', 'w-3')
      expect(dots[2]).toHaveClass('h-1.5', 'w-1.5', 'opacity-40')
      expect(screen.getAllByText('Babysitter · Martina').length).toBeGreaterThan(0)
      expect(screen.queryByText('Lingue · Martina')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Lingue' }))
      expect(screen.getByRole('button', { name: 'Lingue' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: 'Babysitter' })).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getAllByText('Lingue · Martina').length).toBeGreaterThan(0)
      fireEvent.click(screen.getByRole('button', { name: 'Mostra tutti' }))
      expect(screen.getAllByText('Babysitter · Martina').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Lingue · Martina').length).toBeGreaterThan(0)
    } finally {
      if (oldMonth === null) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, oldMonth)
    }
  })

  it('adds the same calendar shift to multiple selected days', async () => {
    const user = userEvent.setup()
    const onAddEntries = vi.fn().mockResolvedValue(true)
    const jobWithPreset = {
      ...job,
      presets: [{ id: 'preset-overnight', start: '21:00', end: '02:00' }],
    }
    const storageKey = 'workflow-calendar-month-v1'
    const oldMonth = localStorage.getItem(storageKey)
    localStorage.removeItem(storageKey)
    const today = toIsoDate(new Date())
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const tomorrowDate = toIsoDate(tomorrow)
    const tomorrowLabel = `${tomorrow.getDate()} ${tomorrow.toLocaleDateString('it-IT', { month: 'long' })}, 0 registrazioni`

    try {
      render(<CalendarView entries={[]} jobs={[jobWithPreset]} onMoveEntry={async () => true} onAddEntries={onAddEntries} onBack={() => {}} />)
      await user.click(screen.getByRole('button', { name: 'Aggiungi' }))
      expect(screen.getByRole('dialog', { name: 'Aggiungi una registrazione' })).toBeVisible()
      await user.click(screen.getByRole('button', { name: '21:00–02:00 (+1 giorno)' }))
      expect(screen.getByRole('button', { name: 'Inizio registrazione rapida' })).toHaveTextContent('21:00')
      expect(screen.getByRole('button', { name: 'Fine registrazione rapida' })).toHaveTextContent('02:00')
      expect(screen.getByText('Turno notturno: termina il giorno successivo.')).toBeVisible()
      await user.click(screen.getByRole('button', { name: 'Stessi orari su più giorni' }))
      expect(screen.queryByRole('dialog', { name: 'Aggiungi una registrazione' })).not.toBeInTheDocument()
      expect(screen.getByRole('region', { name: 'Selezione giorni' })).toBeVisible()
      await user.click(screen.getByRole('button', { name: tomorrowLabel }))
      await user.click(screen.getByRole('button', { name: 'Torna alla registrazione' }))
      expect(screen.getByRole('dialog', { name: 'Aggiungi una registrazione' })).toBeVisible()
      await user.click(screen.getByRole('button', { name: 'Aggiungi a 2 giorni' }))

      expect(onAddEntries).toHaveBeenCalledTimes(1)
      expect(onAddEntries).toHaveBeenCalledWith(job.id, [today, tomorrowDate], '21:00', '02:00', 0)
      expect(screen.getByRole('status')).toHaveTextContent('2 registrazioni aggiunte')
    } finally {
      if (oldMonth === null) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, oldMonth)
    }
  })

  it('lets the user return to the form after deselecting every day', async () => {
    const user = userEvent.setup()
    const storageKey = 'workflow-calendar-month-v1'
    const oldMonth = localStorage.getItem(storageKey)
    localStorage.removeItem(storageKey)
    const today = new Date()
    const todayLabel = new RegExp(`${today.getDate()} ${today.toLocaleDateString('it-IT', { month: 'long' })}, oggi, 0 registrazioni`)

    try {
      render(<CalendarView entries={[]} jobs={[job]} onMoveEntry={async () => true} onAddEntries={async () => true} onBack={() => {}} />)
      await user.click(screen.getByRole('button', { name: 'Aggiungi' }))
      await user.click(screen.getByRole('button', { name: 'Stessi orari su più giorni' }))
      await user.click(screen.getByRole('button', { name: todayLabel }))
      await user.click(screen.getByRole('button', { name: 'Torna alla registrazione' }))

      expect(screen.getByText('Seleziona almeno un giorno per continuare.')).toBeVisible()
      expect(screen.getByRole('button', { name: 'Aggiungi registrazione' })).toBeDisabled()
      await user.click(screen.getByRole('button', { name: 'Modifica giorni selezionati (0)' }))
      expect(screen.getByRole('region', { name: 'Selezione giorni' })).toBeVisible()
    } finally {
      if (oldMonth === null) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, oldMonth)
    }
  })

  it('lets the user choose a month, return to today, and remembers the last month', async () => {
    const user = userEvent.setup()
    const storageKey = 'workflow-calendar-month-v1'
    const oldMonth = localStorage.getItem(storageKey)
    localStorage.setItem(storageKey, '2022-09')

    try {
      const calendar = render(<CalendarView entries={[]} jobs={[]} onMoveEntry={async () => true} onBack={() => {}} />)
      const monthPicker = screen.getByRole('button', { name: 'Scegli mese e anno' })

      expect(monthPicker).toHaveTextContent('settembre 2022')
      expect(screen.getByRole('button', { name: '1 settembre, 0 registrazioni' })).not.toHaveAttribute('aria-pressed', 'true')
      fireEvent.click(monthPicker)
      expect(screen.getByRole('dialog', { name: 'Scegli mese e anno' })).toBeVisible()
      expect(screen.getByRole('spinbutton', { name: 'Anno' })).toHaveValue(2022)
      fireEvent.scroll(screen.getByRole('spinbutton', { name: 'Mese' }), { target: { scrollTop: 9 * 48 } })
      fireEvent.click(screen.getByRole('button', { name: 'Imposta mese' }))
      expect(screen.queryByRole('dialog', { name: 'Scegli mese e anno' })).not.toBeInTheDocument()
      expect(monthPicker).toHaveTextContent('ottobre 2022')
      expect(localStorage.getItem(storageKey)).toBe('2022-10')
      expect(screen.getByRole('button', { name: '1 ottobre, 0 registrazioni' })).not.toHaveAttribute('aria-pressed', 'true')

      calendar.unmount()
      render(<CalendarView entries={[]} jobs={[]} onMoveEntry={async () => true} onBack={() => {}} />)
      expect(screen.getByRole('button', { name: 'Scegli mese e anno' })).toHaveTextContent('ottobre 2022')

      await user.click(screen.getByRole('button', { name: 'Oggi' }))
      const now = new Date()
      expect(screen.getByRole('button', { name: 'Scegli mese e anno' })).toHaveTextContent(now.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }))
      expect(screen.getByRole('button', { name: /oggi, 0 registrazioni/ })).toHaveAttribute('aria-pressed', 'true')
    } finally {
      if (oldMonth === null) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, oldMonth)
    }
  })

  it('enables only quick log and week strip by default', async () => {
    const user = userEvent.setup()
    const onAddEntry = vi.fn().mockResolvedValue(undefined)
    const configKeys = ['workflow-widgets-config', 'workflow-widgets-config-v2']
    const oldValues = configKeys.map((key) => localStorage.getItem(key))
    configKeys.forEach((key) => localStorage.removeItem(key))

    try {
      render(<RegisterView jobs={[job]} entries={[]} trashEntries={[]} recurringShifts={[]} onAddRecurringShift={noopAsync} onRemoveRecurringShift={noopAsync} onAddEntry={onAddEntry} onUpdateEntry={noopAsync} onDeleteEntry={noopAsync} onRestoreEntry={noopAsync} onPermanentlyDeleteEntry={noopAsync} onCreateJob={noopAsync} />)
      await user.click(screen.getByRole('button', { name: /Personalizza/ }))

      expect(screen.getByLabelText('Log 1-Tap (preset e recenti)')).toBeChecked()
      expect(screen.getByLabelText('Settimana a colpo d’occhio')).toBeChecked()
      expect(screen.getByLabelText('Turno Live (cronometro)')).not.toBeChecked()
      expect(screen.getByLabelText('Da incassare per cliente')).not.toBeChecked()
      expect(screen.getByLabelText('Turni agenda di oggi')).not.toBeChecked()
      expect(screen.getByLabelText('Avviso pagamenti > 30 giorni')).not.toBeChecked()
      expect(screen.getByLabelText('Confronto mese scorso')).not.toBeChecked()
      expect(screen.getByLabelText('Progresso obiettivi')).not.toBeChecked()
    } finally {
      configKeys.forEach((key, index) => {
        if (oldValues[index] === null) localStorage.removeItem(key)
        else localStorage.setItem(key, oldValues[index]!)
      })
    }
  })

  it('shows the client when selecting between jobs with the same name', async () => {
    const user = userEvent.setup()
    const secondJob = { ...job, id: 'job-2', client: 'ASD Pieris' }

    render(<RegisterView jobs={[job, secondJob]} entries={[]} trashEntries={[]} recurringShifts={[]} onAddRecurringShift={noopAsync} onRemoveRecurringShift={noopAsync} onAddEntry={noopAsync} onUpdateEntry={noopAsync} onDeleteEntry={noopAsync} onRestoreEntry={noopAsync} onPermanentlyDeleteEntry={noopAsync} onCreateJob={noopAsync} />)
    const jobSelectButton = screen.getByRole('button', { name: /Babysitter · Martina ·/, has: undefined })
    await user.click(jobSelectButton)

    expect(screen.getByRole('option', { name: /Babysitter · Martina/ })).toBeVisible()
    expect(screen.getByRole('option', { name: /Babysitter · ASD Pieris/ })).toBeVisible()
  })

  it('opens an entry for editing and saves the updated times', async () => {
    const user = userEvent.setup()
    const onUpdateEntry = vi.fn().mockResolvedValue(undefined)

    render(<RegisterView jobs={[job]} entries={[entry]} trashEntries={[]} recurringShifts={[]} onAddRecurringShift={noopAsync} onRemoveRecurringShift={noopAsync} onAddEntry={noopAsync} onUpdateEntry={onUpdateEntry} onDeleteEntry={noopAsync} onRestoreEntry={noopAsync} onPermanentlyDeleteEntry={noopAsync} onCreateJob={noopAsync} />)
    await user.click(screen.getByRole('button', { name: 'Modifica entrata' }))
    await user.click(screen.getByRole('button', { name: 'Orario di inizio' }))
    const startHours = screen.getByRole('spinbutton', { name: 'Ore' })
    for (let index = 0; index < 6; index += 1) fireEvent.keyDown(startHours, { key: 'ArrowUp' })
    await user.click(screen.getByRole('button', { name: 'Imposta orario' }))
    await user.click(screen.getByRole('button', { name: 'Salva modifiche' }))

    expect(onUpdateEntry).toHaveBeenCalledWith('entry-1', 'job-1', entry.date, '10:00', '18:00', 0, 0, '')
  })

  it('selects a date from the shared bottom-sheet calendar', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<DateTimePicker mode="date" value="2024-01-15" onChange={onChange} label="Data test" />)
    await user.click(screen.getByRole('button', { name: 'Data test' }))
    fireEvent.scroll(screen.getByRole('spinbutton', { name: 'Giorno' }), { target: { scrollTop: 19 * 48 } })
    await user.click(screen.getByRole('button', { name: 'Imposta data' }))

    expect(onChange).toHaveBeenCalledWith('2024-01-20')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('wraps time wheels seamlessly at both ends', async () => {
    const user = userEvent.setup()

    render(<DateTimePicker mode="time" value="00:00" onChange={() => {}} label="Orario test" />)
    await user.click(screen.getByRole('button', { name: 'Orario test' }))
    const hours = screen.getByRole('spinbutton', { name: 'Ore' })
    const minutes = screen.getByRole('spinbutton', { name: 'Minuti' })

    fireEvent.keyDown(hours, { key: 'ArrowUp' })
    fireEvent.keyDown(minutes, { key: 'ArrowUp' })
    expect(hours).toHaveAttribute('aria-valuenow', '23')
    expect(minutes).toHaveAttribute('aria-valuenow', '59')

    fireEvent.keyDown(hours, { key: 'ArrowDown' })
    fireEvent.keyDown(minutes, { key: 'ArrowDown' })
    expect(hours).toHaveAttribute('aria-valuenow', '0')
    expect(minutes).toHaveAttribute('aria-valuenow', '0')
  })

  it('confirms a selected payment with optional details', async () => {
    const user = userEvent.setup()
    const onMarkEntriesPaid = vi.fn().mockResolvedValue(true)

    render(<PaymentsView jobs={[job]} entries={[entry]} payments={[]} onMarkEntriesPaid={onMarkEntriesPaid} onRecordPartialPayment={noopRecordPartialPayment} onCancelPaymentTransaction={noopPayment} onUpdatePayment={noopAsync} onCancelPayment={noopAsync} />)
    await user.click(screen.getByRole('checkbox', { name: 'Seleziona Babysitter' }))
    await user.click(screen.getByRole('button', { name: 'Aggiungi dettagli facoltativi' }))
    await user.click(screen.getByRole('button', { name: 'Conferma come pagato' }))

    expect(onMarkEntriesPaid).toHaveBeenCalledWith(['entry-1'], entry.date, null, null)
  })

  it('edits and can cancel an already received payment from a confirmation sheet', async () => {
    const user = userEvent.setup()
    const paidEntry = { ...entry, paid: true, paidAt: `${entry.date}T12:00:00.000Z`, paymentMethod: 'contanti', paymentNote: 'Ricevuta' }
    const onUpdatePayment = vi.fn().mockResolvedValue(undefined)
    const onCancelPayment = vi.fn().mockResolvedValue(undefined)

    render(<PaymentsView jobs={[job]} entries={[paidEntry]} payments={[]} onMarkEntriesPaid={noopPayment} onRecordPartialPayment={noopRecordPartialPayment} onCancelPaymentTransaction={noopPayment} onUpdatePayment={onUpdatePayment} onCancelPayment={onCancelPayment} />)
    await user.click(screen.getByRole('button', { name: /Già pagati/ }))
    await user.click(screen.getByRole('button', { name: 'Modifica dettagli pagamento' }))
    await user.click(screen.getByRole('button', { name: /Salva/ }))
    expect(onUpdatePayment).toHaveBeenCalledWith('entry-1', entry.date, 'contanti', 'Ricevuta')

    await user.click(screen.getByRole('button', { name: 'Annulla pagamento' }))
    const cancelDialog = screen.getByRole('dialog', { name: 'Annullare questo incasso?' })
    expect(within(cancelDialog).getByText(/Le ore registrate non verranno eliminate/)).toBeVisible()
    await user.click(within(cancelDialog).getByRole('button', { name: 'Annulla incasso' }))
    expect(onCancelPayment).toHaveBeenCalledWith('entry-1')
  })

  it('can group same-named jobs in the report breakdown', async () => {
    const user = userEvent.setup()
    const secondJob = { ...job, id: 'job-2', client: 'ASD Pieris' }
    const secondEntry = { ...entry, id: 'entry-2', jobId: secondJob.id }

    render(<ReportView jobs={[job, secondJob]} entries={[entry, secondEntry]} />)

    await user.click(screen.getByRole('button', { name: 'Dettaglio' }))
    await user.click(screen.getByRole('checkbox', { name: /Raggruppa nel riepilogo/ }))

    expect(screen.getAllByText('Babysitter').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/30,00/).length).toBeGreaterThan(0)
  })

  it('resets the dashboard calendar to day one when its month changes', async () => {
    const user = userEvent.setup()
    render(<ReportView jobs={[job]} entries={[]} />)

    await user.click(screen.getByRole('button', { name: 'Dashboard' }))

    const previousMonth = new Date()
    previousMonth.setDate(1)
    previousMonth.setMonth(previousMonth.getMonth() - 1)
    await user.click(screen.getByRole('button', { name: 'Mese precedente' }))
    expect(screen.getByText(previousMonth.toLocaleDateString('it-IT', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }))).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '15, 0 registrazioni' }))
    expect(screen.getByText(new Date(
      previousMonth.getFullYear(),
      previousMonth.getMonth(),
      15,
    ).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }))).toBeInTheDocument()

    previousMonth.setMonth(previousMonth.getMonth() - 1)
    await user.click(screen.getByRole('button', { name: 'Mese precedente' }))
    expect(screen.getByText(previousMonth.toLocaleDateString('it-IT', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }))).toBeInTheDocument()
  })

  it('filters report and exported message to unpaid entries by default and allows toggling all', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const paidEntry = {
      ...entry,
      id: 'entry-paid',
      start: '09:00',
      end: '11:00',
      paid: true,
      paidAt: `${entry.date}T12:00:00.000Z`,
    }

    render(<ReportView jobs={[job]} entries={[entry, paidEntry]} />)

    await user.click(screen.getByRole('button', { name: 'Dettaglio' }))
    const onlyUnpaidCheckbox = screen.getByRole('checkbox', { name: /Solo ore ancora da pagare/ })
    expect(onlyUnpaidCheckbox).toBeChecked()
    expect(screen.queryByText(/60,00/)).not.toBeInTheDocument()
    expect(screen.getAllByText(/30,00/).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'Copia report' }))
    expect(writeText).toHaveBeenCalledTimes(1)
    const copiedMessage = writeText.mock.calls[0][0] as string
    expect(copiedMessage).toContain('16:00–18:00')
    expect(copiedMessage).not.toContain('09:00–11:00')

    await user.click(screen.getByRole('button', { name: 'Copia report Martina' }))
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(writeText.mock.calls[1][0]).toContain('16:00–18:00')

    await user.click(onlyUnpaidCheckbox)
    expect(screen.getAllByText(/60,00/).length).toBeGreaterThan(0)
  })

  it('supports creating an unpaid volunteer/internship job and excludes zero-pay entries from payments', async () => {
    const user = userEvent.setup()
    const onCreateJob = vi.fn().mockResolvedValue(undefined)

    render(<JobsView jobs={[]} clients={[]} onCreateJob={onCreateJob} onUpdateJob={noopAsync} onDeleteJob={noopAsync} onAddPreset={noopAsync} onDeletePreset={noopAsync} onCreateClient={noopAsync} onUpdateClient={noopAsync} />)
    await user.type(screen.getByPlaceholderText('Nome (es. Ripetizioni)'), 'Croce Rossa')
    await user.click(screen.getByRole('checkbox', { name: /Attività non retribuita/ }))
    await user.click(screen.getByRole('button', { name: 'Crea' }))

    expect(onCreateJob).toHaveBeenCalledWith('Croce Rossa', '', 0, false, 1.5, '#7aa6bd')

    const volunteerJob = { ...job, id: 'job-vol', name: 'Croce Rossa', rate: 0 }
    const volunteerEntry = { ...entry, id: 'entry-vol', jobId: 'job-vol', rate: 0, overtimeRate: 0, paid: false }
    render(<PaymentsView jobs={[volunteerJob]} entries={[volunteerEntry]} payments={[]} onMarkEntriesPaid={noopPayment} onRecordPartialPayment={noopRecordPartialPayment} onCancelPaymentTransaction={noopPayment} onUpdatePayment={noopAsync} onCancelPayment={noopAsync} />)
    expect(screen.queryByRole('checkbox', { name: 'Seleziona Croce Rossa' })).not.toBeInTheDocument()
  })

  it('tracks partial advances and computes remaining amount due in PaymentsView', async () => {
    const user = userEvent.setup()

    render(<PaymentsView jobs={[job]} entries={[entry]} payments={[]} onMarkEntriesPaid={noopPayment} onRecordPartialPayment={noopRecordPartialPayment} onCancelPaymentTransaction={noopPayment} onUpdatePayment={noopAsync} onCancelPayment={noopAsync} />)
    await user.click(screen.getByRole('button', { name: 'Acconto' }))
    expect(screen.getByRole('dialog', { name: 'Registra un acconto' })).toBeVisible()
    await user.type(screen.getByRole('spinbutton', { name: 'Importo acconto' }), '10')
    await user.click(screen.getByRole('button', { name: 'Salva acconto' }))

    expect(screen.getAllByText(/20,00/).length).toBeGreaterThan(0)
  })

  it('records a partial payment against the selected job', async () => {
    const user = userEvent.setup()
    const onRecordPartialPayment = vi.fn().mockResolvedValue(true)

    render(<PaymentsView jobs={[job]} entries={[entry]} payments={[]} onMarkEntriesPaid={noopPayment} onRecordPartialPayment={onRecordPartialPayment} onCancelPaymentTransaction={noopPayment} onUpdatePayment={noopAsync} onCancelPayment={noopAsync} />)
    await user.click(screen.getByRole('button', { name: 'Registra' }))
    expect(screen.getByRole('dialog', { name: 'Registra un pagamento parziale' })).toBeVisible()
    await user.type(screen.getByRole('spinbutton', { name: 'Importo' }), '10')
    await user.click(screen.getByRole('button', { name: /Registra 10,00/ }))

    expect(onRecordPartialPayment).toHaveBeenCalledWith(job.id, 10, entry.date, null, null)
  })

  it('explains and confirms cancelling an income from payment history', async () => {
    const user = userEvent.setup()
    const onCancelPaymentTransaction = vi.fn().mockResolvedValue(true)
    const payment = {
      id: 'payment-1',
      jobId: job.id,
      amount: 10,
      paidAt: entry.date,
      paymentMethod: 'contanti',
      paymentNote: null,
      status: 'completed' as const,
      cancelledAt: null,
      createdAt: `${entry.date}T12:00:00.000Z`,
      events: [],
      allocations: [{ entryId: entry.id, amount: 10 }],
    }

    render(<PaymentsView jobs={[job]} entries={[entry]} payments={[payment]} onMarkEntriesPaid={noopPayment} onRecordPartialPayment={noopRecordPartialPayment} onCancelPaymentTransaction={onCancelPaymentTransaction} onUpdatePayment={noopAsync} onCancelPayment={noopAsync} />)
    await user.click(screen.getByRole('button', { name: 'Cronologia incassi (1)' }))
    await user.click(screen.getByRole('button', { name: 'Annulla incasso' }))
    const cancelDialog = screen.getByRole('dialog', { name: 'Annullare questo incasso?' })
    expect(within(cancelDialog).getByText(/tornerà tra gli importi da ricevere/)).toBeVisible()
    await user.click(within(cancelDialog).getByRole('button', { name: 'Annulla incasso' }))

    expect(onCancelPaymentTransaction).toHaveBeenCalledWith(payment.id)
  })

  it('does not re-list legacy fully paid entries while the partial-payment migration is pending', () => {
    const paidEntry = { ...entry, paid: true, amountPaid: 0, paidAt: `${entry.date}T12:00:00.000Z` }
    render(<PaymentsView jobs={[job]} entries={[paidEntry]} payments={[]} onMarkEntriesPaid={noopPayment} onRecordPartialPayment={noopRecordPartialPayment} onCancelPaymentTransaction={noopPayment} onUpdatePayment={noopAsync} onCancelPayment={noopAsync} />)

    expect(screen.queryByRole('checkbox', { name: 'Seleziona Babysitter' })).not.toBeInTheDocument()
  })

  it('logs a work entry in one tap from the quick log widget', async () => {
    const user = userEvent.setup()
    const onAddEntry = vi.fn().mockResolvedValue(undefined)
    const jobWithPreset = { ...job, presets: [{ id: 'p-1', start: '14:00', end: '16:00' }] }

    render(<RegisterView jobs={[jobWithPreset]} entries={[]} trashEntries={[]} recurringShifts={[]} onAddRecurringShift={noopAsync} onRemoveRecurringShift={noopAsync} onAddEntry={onAddEntry} onUpdateEntry={noopAsync} onDeleteEntry={noopAsync} onRestoreEntry={noopAsync} onPermanentlyDeleteEntry={noopAsync} onCreateJob={noopAsync} />)
    await user.click(screen.getByRole('button', { name: /Babysitter · 14:00–16:00/ }))

    expect(onAddEntry).toHaveBeenCalledWith('job-1', entry.date, '14:00', '16:00', 0, 0, '')
  })
})
