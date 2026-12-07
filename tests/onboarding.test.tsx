/** Covers first-run onboarding guidance and its user-facing actions. */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { OnboardingGuide } from '@/components/onboarding/OnboardingGuide'

describe('onboarding guide', () => {
  it('guides a new user through work creation, logging, and PWA installation', () => {
    const onCreateJob = vi.fn()
    const onDismiss = vi.fn()

    render(
      <OnboardingGuide
        hasJobs={false}
        hasEntries={false}
        onCreateJob={onCreateJob}
        onLogHours={vi.fn()}
        onDismiss={onDismiss}
      />,
    )

    expect(screen.getByText('Crea un lavoro')).toBeVisible()
    expect(screen.getByText('Registra le ore')).toBeVisible()
    expect(screen.getByText(/Aggiungi WorkFlow alla Home/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Crea' }))
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi guida iniziale' }))
    expect(onCreateJob).toHaveBeenCalledOnce()
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('offers the register step after a job has been created', () => {
    const onLogHours = vi.fn()

    render(
      <OnboardingGuide
        hasJobs
        hasEntries={false}
        onCreateJob={vi.fn()}
        onLogHours={onLogHours}
        onDismiss={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Apri registro' }))
    expect(onLogHours).toHaveBeenCalledOnce()
  })
})
