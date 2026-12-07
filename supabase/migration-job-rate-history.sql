-- Stores effective-dated job rates without changing historical entry snapshots.
CREATE TABLE IF NOT EXISTS public.job_rate_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  effective_from DATE NOT NULL,
  rate NUMERIC(10, 2) NOT NULL CHECK (rate >= 0),
  overtime_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  overtime_multiplier NUMERIC(4, 2) NOT NULL DEFAULT 1.50,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (job_id, effective_from)
);

ALTER TABLE public.job_rate_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their own job rate history" ON public.job_rate_history;
CREATE POLICY "Users can manage their own job rate history"
  ON public.job_rate_history
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_job_rate_history_job_date
  ON public.job_rate_history (job_id, effective_from DESC);

INSERT INTO public.job_rate_history (user_id, job_id, effective_from, rate, overtime_enabled, overtime_multiplier)
SELECT user_id, id, COALESCE(created_at::date, CURRENT_DATE), rate, overtime_enabled, overtime_multiplier
FROM public.jobs
ON CONFLICT (job_id, effective_from) DO NOTHING;

NOTIFY pgrst, 'reload schema';
