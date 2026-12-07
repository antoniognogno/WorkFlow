/** Guides first-time users through creating a job and recording their first shift. */
import { BriefcaseBusiness, Check, Clock3, Smartphone, X } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

interface OnboardingGuideProps {
  hasJobs: boolean
  hasEntries: boolean
  onCreateJob: () => void
  onLogHours: () => void
  onDismiss: () => void
}

/**
 * Dismissible first-run checklist linking new users to job creation and the
 * register, with platform-specific instructions for installing the PWA.
 */
export function OnboardingGuide({
  hasJobs,
  hasEntries,
  onCreateJob,
  onLogHours,
  onDismiss,
}: OnboardingGuideProps) {
  return (
    <Card className="view-enter mb-4 border-primary/20 bg-gradient-to-br from-card to-primary/[0.06]">
      <CardContent className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary">Primi passi</p>
            <h2 className="mt-1 text-lg font-bold tracking-tight">Inizia con WorkFlow</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Tre passaggi per tenere ore e compensi sempre in ordine.</p>
          </div>
          <button type="button" onClick={onDismiss} aria-label="Chiudi guida iniziale" className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${hasJobs ? 'bg-emerald-500/15 text-emerald-500' : 'bg-primary/10 text-primary'}`}>
              {hasJobs ? <Check className="h-4 w-4" /> : <BriefcaseBusiness className="h-4 w-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Crea un lavoro</p>
              <p className="text-xs text-muted-foreground">Aggiungi nome, cliente e tariffa.</p>
            </div>
            {!hasJobs && <Button size="sm" onClick={onCreateJob}>Crea</Button>}
          </div>

          <div className="flex items-center gap-3">
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${hasEntries ? 'bg-emerald-500/15 text-emerald-500' : 'bg-primary/10 text-primary'}`}>
              {hasEntries ? <Check className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Registra le ore</p>
              <p className="text-xs text-muted-foreground">Scegli il lavoro, inserisci orari e salva.</p>
            </div>
            {hasJobs && !hasEntries && <Button size="sm" variant="outline" onClick={onLogHours}>Apri registro</Button>}
          </div>

          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Smartphone className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold">Aggiungi WorkFlow alla Home</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Android: menu ⋮ del browser e “Installa app” o “Aggiungi a schermata Home”. iPhone: apri in Safari, tocca Condividi e “Aggiungi alla schermata Home”.
              </p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
