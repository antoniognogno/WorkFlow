-- Creates reusable client records and links existing jobs by normalized name.
CREATE TABLE IF NOT EXISTS public.clients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  billing_address TEXT NOT NULL DEFAULT '',
  tax_id TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, normalized_name)
);

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their own clients" ON public.clients;
CREATE POLICY "Users can manage their own clients"
  ON public.clients
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL;

INSERT INTO public.clients (user_id, name, normalized_name)
SELECT
  grouped.user_id,
  grouped.display_name,
  grouped.normalized_name
FROM (
  SELECT
    user_id,
    MIN(BTRIM(client)) AS display_name,
    LOWER(REGEXP_REPLACE(BTRIM(client), '\s+', ' ', 'g')) AS normalized_name
  FROM public.jobs
  WHERE client IS NOT NULL AND BTRIM(client) <> ''
  GROUP BY user_id, LOWER(REGEXP_REPLACE(BTRIM(client), '\s+', ' ', 'g'))
) AS grouped
ON CONFLICT (user_id, normalized_name) DO NOTHING;

UPDATE public.jobs AS job
SET client_id = client_record.id
FROM public.clients AS client_record
WHERE job.user_id = client_record.user_id
  AND LOWER(REGEXP_REPLACE(BTRIM(job.client), '\s+', ' ', 'g')) = client_record.normalized_name
  AND job.client_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_clients_user_name ON public.clients (user_id, name);
CREATE INDEX IF NOT EXISTS idx_jobs_client_id ON public.jobs (client_id);

NOTIFY pgrst, 'reload schema';
