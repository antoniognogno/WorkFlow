/** Covers sign-in and account-creation form behavior. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const authMocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: { auth: authMocks },
}))

import { AuthView } from '@/components/auth/AuthView'

describe('authentication form', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authMocks.signInWithPassword.mockResolvedValue({ error: null })
    authMocks.signUp.mockResolvedValue({ error: null })
  })

  it('submits the entered credentials and displays authentication errors', async () => {
    authMocks.signInWithPassword.mockResolvedValue({ error: { message: 'Credenziali non valide' } })
    render(<AuthView />)

    fireEvent.change(screen.getByPlaceholderText('Email'), { target: { value: 'persona@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'password123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Accedi' }))

    await waitFor(() => expect(authMocks.signInWithPassword).toHaveBeenCalledWith({
      email: 'persona@example.com',
      password: 'password123',
    }))
    expect(await screen.findByText('Credenziali non valide')).toBeVisible()
  })

  it('shows the email confirmation message after registration', async () => {
    render(<AuthView />)
    fireEvent.click(screen.getByRole('button', { name: 'Non hai un account? Registrati' }))
    fireEvent.change(screen.getByPlaceholderText('Email'), { target: { value: 'persona@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'password123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crea account' }))

    await waitFor(() => expect(authMocks.signUp).toHaveBeenCalledWith({
      email: 'persona@example.com',
      password: 'password123',
    }))
    expect(await screen.findByText('Controlla la tua email per confermare l’account.')).toBeVisible()
  })
})
