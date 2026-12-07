/** Validates the configured Supabase environment and exports the shared client. */
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Supabase non configurato: aggiungi VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY a .env.local')
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey)