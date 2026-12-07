/** Covers profile data portability controls and in-app reminder preferences. */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { ProfileView } from '@/components/profile/ProfileView'
import { defaultGoals } from '@/lib/goals'

vi.mock('@/components/pwa/PwaUpdateBanner', () => ({ PwaUpdatesView: () => null }))

const userId = 'profile-test-user'
const reminderKey = `workflow-reminder-preferences:${userId}`

const renderProfile = (overrides: Partial<ComponentProps<typeof ProfileView>> = {}) => render(
  <ProfileView
    userId={userId}
    email="persona@example.com"
    displayName="Persona"
    theme="dark"
    onThemeChange={vi.fn()}
    onSignOut={vi.fn()}
    onDisplayNameChange={vi.fn().mockResolvedValue(undefined)}
    onPasswordChange={vi.fn().mockResolvedValue(undefined)}
    goals={defaultGoals}
    jobs={[]}
    onGoalsChange={vi.fn().mockResolvedValue(undefined)}
    onExportBackup={vi.fn()}
    onImportBackup={vi.fn().mockResolvedValue(undefined)}
    jobsCount={0}
    entriesCount={0}
    {...overrides}
  />,
)

describe('profile portability and reminder settings', () => {
  beforeEach(() => {
    localStorage.removeItem(reminderKey)
  })

  it('exports a backup and imports a selected JSON file through callbacks', async () => {
    const user = userEvent.setup()
    const onExportBackup = vi.fn()
    const onImportBackup = vi.fn().mockResolvedValue(undefined)
    renderProfile({ onExportBackup, onImportBackup })

    await user.click(screen.getByRole('button', { name: /Esporta JSON/ }))
    const file = new File(['{}'], 'workflow-backup.json', { type: 'application/json' })
    await user.upload(screen.getByLabelText('Seleziona un backup WorkFlow'), file)

    expect(onExportBackup).toHaveBeenCalledOnce()
    await waitFor(() => expect(onImportBackup).toHaveBeenCalledWith(file))
  })

  it('saves opt-in reminder preferences per account', async () => {
    const user = userEvent.setup()
    renderProfile()
    await user.click(screen.getByRole('button', { name: /Promemoria/ }))
    await user.click(screen.getByRole('checkbox', { name: /Ricorda i turni ricorrenti/ }))

    expect(JSON.parse(localStorage.getItem(reminderKey) ?? '{}')).toMatchObject({
      shiftsEnabled: true,
      unpaidEnabled: false,
    })
    expect(screen.getByText(/Non inviamo notifiche se l’app è chiusa/)).toBeVisible()
  })
})
