-- Adds a transactional payment ledger with oldest-first allocations and audit events.
ALTER TABLE public.entries
  ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(10, 2) NOT NULL DEFAULT 0.00;

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE RESTRICT,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  paid_at DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_method TEXT,
  payment_note TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'cancelled')),
  legacy_entry_id UUID UNIQUE REFERENCES public.entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.payment_allocations (
  payment_id UUID NOT NULL REFERENCES public.payment_transactions(id) ON DELETE CASCADE,
  entry_id UUID NOT NULL REFERENCES public.entries(id) ON DELETE CASCADE,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (payment_id, entry_id)
);

CREATE TABLE IF NOT EXISTS public.payment_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payment_id UUID NOT NULL REFERENCES public.payment_transactions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('created', 'cancelled')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their own payments" ON public.payment_transactions;
CREATE POLICY "Users can manage their own payments"
  ON public.payment_transactions FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage their own payment allocations" ON public.payment_allocations;
CREATE POLICY "Users can manage their own payment allocations"
  ON public.payment_allocations FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.payment_transactions payment
    WHERE payment.id = payment_id AND payment.user_id = auth.uid()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.payment_transactions payment
    WHERE payment.id = payment_id AND payment.user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Users can read their own payment events" ON public.payment_events;
CREATE POLICY "Users can read their own payment events"
  ON public.payment_events FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can record their own payment events" ON public.payment_events;
CREATE POLICY "Users can record their own payment events"
  ON public.payment_events FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.payment_transactions payment
      WHERE payment.id = payment_id AND payment.user_id = auth.uid()
    )
  );

CREATE INDEX IF NOT EXISTS idx_payments_user_paid_at
  ON public.payment_transactions (user_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_job_status
  ON public.payment_transactions (job_id, status);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_entry
  ON public.payment_allocations (entry_id);

INSERT INTO public.payment_transactions (user_id, job_id, amount, paid_at, payment_method, payment_note, legacy_entry_id)
SELECT
  entry.user_id,
  entry.job_id,
  ROUND((entry.minutes::NUMERIC / 60) * entry.rate + (entry.overtime_minutes::NUMERIC / 60) * COALESCE(NULLIF(entry.overtime_rate, 0), entry.rate), 2),
  COALESCE(entry.paid_at::date, entry.date),
  entry.payment_method,
  entry.payment_note,
  entry.id
FROM public.entries entry
WHERE entry.paid
  AND NOT EXISTS (
    SELECT 1 FROM public.payment_transactions payment
    WHERE payment.legacy_entry_id = entry.id
       OR (
         payment.job_id = entry.job_id
         AND payment.status = 'completed'
         AND EXISTS (
           SELECT 1 FROM public.payment_allocations allocation
           WHERE allocation.payment_id = payment.id AND allocation.entry_id = entry.id
         )
       )
  )
  AND ROUND(
    (entry.minutes::NUMERIC / 60) * entry.rate
    + (entry.overtime_minutes::NUMERIC / 60) * COALESCE(NULLIF(entry.overtime_rate, 0), entry.rate),
    2
  ) > 0;

INSERT INTO public.payment_allocations (payment_id, entry_id, amount)
SELECT payment.id, payment.legacy_entry_id,
  ROUND((entry.minutes::NUMERIC / 60) * entry.rate + (entry.overtime_minutes::NUMERIC / 60) * COALESCE(NULLIF(entry.overtime_rate, 0), entry.rate), 2)
FROM public.payment_transactions payment
JOIN public.entries entry ON entry.id = payment.legacy_entry_id
WHERE payment.legacy_entry_id IS NOT NULL
ON CONFLICT (payment_id, entry_id) DO NOTHING;

INSERT INTO public.payment_events (user_id, payment_id, event_type, details, created_at)
SELECT payment.user_id, payment.id, 'created',
  jsonb_build_object('amount', payment.amount, 'legacy_entry_id', payment.legacy_entry_id),
  payment.created_at
FROM public.payment_transactions payment
WHERE payment.legacy_entry_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.payment_events event
    WHERE event.payment_id = payment.id AND event.event_type = 'created'
  );

UPDATE public.entries entry
SET amount_paid = COALESCE((
  SELECT SUM(allocation.amount)
  FROM public.payment_allocations allocation
  JOIN public.payment_transactions payment ON payment.id = allocation.payment_id
  WHERE allocation.entry_id = entry.id AND payment.status = 'completed'
), 0);

CREATE OR REPLACE FUNCTION public.record_job_payment(
  p_payment_id UUID,
  p_job_id UUID,
  p_amount NUMERIC,
  p_paid_at DATE,
  p_payment_method TEXT DEFAULT NULL,
  p_payment_note TEXT DEFAULT NULL,
  p_entry_ids UUID[] DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  work_entry RECORD;
  gross_amount NUMERIC(10, 2);
  due_amount NUMERIC(10, 2);
  applied_amount NUMERIC(10, 2);
  remaining_amount NUMERIC(10, 2) := ROUND(p_amount, 2);
BEGIN
  IF current_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Payment amount must be positive'; END IF;
  IF p_paid_at IS NULL THEN RAISE EXCEPTION 'Payment date is required'; END IF;
  IF EXISTS (SELECT 1 FROM public.payment_transactions WHERE id = p_payment_id AND user_id = current_user_id) THEN
    RETURN p_payment_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.jobs WHERE id = p_job_id AND user_id = current_user_id) THEN
    RAISE EXCEPTION 'Job not found';
  END IF;

  INSERT INTO public.payment_transactions (id, user_id, job_id, amount, paid_at, payment_method, payment_note)
  VALUES (p_payment_id, current_user_id, p_job_id, ROUND(p_amount, 2), p_paid_at, p_payment_method, p_payment_note);

  FOR work_entry IN
    SELECT entry.*
    FROM public.entries entry
    WHERE entry.user_id = current_user_id
      AND entry.job_id = p_job_id
      AND entry.deleted_at IS NULL
      AND (p_entry_ids IS NULL OR entry.id = ANY(p_entry_ids))
    ORDER BY entry.date, entry.start_time, entry.id
    FOR UPDATE
  LOOP
    gross_amount := ROUND(
      (work_entry.minutes::NUMERIC / 60) * work_entry.rate
      + (work_entry.overtime_minutes::NUMERIC / 60) * COALESCE(NULLIF(work_entry.overtime_rate, 0), work_entry.rate),
      2
    );
    due_amount := GREATEST(gross_amount - work_entry.amount_paid, 0);
    IF due_amount <= 0 THEN CONTINUE; END IF;
    applied_amount := LEAST(due_amount, remaining_amount);
    IF applied_amount > 0 THEN
      INSERT INTO public.payment_allocations (payment_id, entry_id, amount)
      VALUES (p_payment_id, work_entry.id, applied_amount);
      UPDATE public.entries
      SET amount_paid = amount_paid + applied_amount,
          paid = amount_paid + applied_amount >= gross_amount,
          paid_at = CASE WHEN amount_paid + applied_amount >= gross_amount THEN p_paid_at::timestamptz ELSE NULL END,
          payment_method = CASE WHEN amount_paid + applied_amount >= gross_amount THEN p_payment_method ELSE NULL END,
          payment_note = CASE WHEN amount_paid + applied_amount >= gross_amount THEN p_payment_note ELSE NULL END
      WHERE id = work_entry.id;
      remaining_amount := remaining_amount - applied_amount;
    END IF;
    EXIT WHEN remaining_amount <= 0;
  END LOOP;

  IF remaining_amount > 0 THEN
    RAISE EXCEPTION 'Payment exceeds the outstanding balance for this job';
  END IF;

  INSERT INTO public.payment_events (user_id, payment_id, event_type, details)
  VALUES (current_user_id, p_payment_id, 'created', jsonb_build_object('amount', ROUND(p_amount, 2), 'job_id', p_job_id));
  RETURN p_payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_job_payment(p_payment_id UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  payment_record public.payment_transactions%ROWTYPE;
  allocation RECORD;
  paid_amount NUMERIC(10, 2);
  gross_amount NUMERIC(10, 2);
  last_paid_at DATE;
BEGIN
  IF current_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO payment_record
  FROM public.payment_transactions
  WHERE id = p_payment_id AND user_id = current_user_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF payment_record.status = 'cancelled' THEN RAISE EXCEPTION 'Payment is already cancelled'; END IF;

  UPDATE public.payment_transactions
  SET status = 'cancelled', cancelled_at = NOW()
  WHERE id = p_payment_id;

  FOR allocation IN
    SELECT entry_id FROM public.payment_allocations WHERE payment_id = p_payment_id
  LOOP
    SELECT
      COALESCE(SUM(active_allocation.amount), 0),
      MAX(active_payment.paid_at)
    INTO paid_amount, last_paid_at
    FROM public.payment_allocations active_allocation
    JOIN public.payment_transactions active_payment ON active_payment.id = active_allocation.payment_id
    WHERE active_allocation.entry_id = allocation.entry_id
      AND active_payment.status = 'completed';

    SELECT ROUND(
      (entry.minutes::NUMERIC / 60) * entry.rate
      + (entry.overtime_minutes::NUMERIC / 60) * COALESCE(NULLIF(entry.overtime_rate, 0), entry.rate),
      2
    )
    INTO gross_amount
    FROM public.entries entry
    WHERE entry.id = allocation.entry_id;

    UPDATE public.entries
    SET amount_paid = paid_amount,
        paid = paid_amount >= gross_amount,
        paid_at = CASE WHEN paid_amount >= gross_amount THEN last_paid_at::timestamptz ELSE NULL END,
        payment_method = NULL,
        payment_note = NULL
    WHERE id = allocation.entry_id;
  END LOOP;

  INSERT INTO public.payment_events (user_id, payment_id, event_type, details)
  VALUES (current_user_id, p_payment_id, 'cancelled', jsonb_build_object('amount', payment_record.amount));
END;
$$;

REVOKE ALL ON FUNCTION public.record_job_payment(UUID, UUID, NUMERIC, DATE, TEXT, TEXT, UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_job_payment(UUID, UUID, NUMERIC, DATE, TEXT, TEXT, UUID[]) TO authenticated;
REVOKE ALL ON FUNCTION public.cancel_job_payment(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_job_payment(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
