-- Remaining platform completion foundations. This migration is additive and
-- intentionally keeps live provider activation disabled.

CREATE TABLE IF NOT EXISTS public.collaboration_payment_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES public.collaboration_agreements(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  condition TEXT NOT NULL DEFAULT 'approved_deliverable',
  deliverable_submission_id UUID REFERENCES public.deliverable_submissions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','eligible','release_requested','released','failed','cancelled')),
  payment_id UUID REFERENCES public.payment_records(id) ON DELETE SET NULL,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(agreement_id, sequence)
);

CREATE TABLE IF NOT EXISTS public.collaboration_payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  milestone_id UUID NOT NULL REFERENCES public.collaboration_payment_milestones(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  provider_event_id TEXT UNIQUE,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payout_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id UUID NOT NULL REFERENCES public.payout_records(id) ON DELETE CASCADE,
  earning_id UUID NOT NULL REFERENCES public.creator_earnings(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(payout_id, earning_id)
);

CREATE TABLE IF NOT EXISTS public.affiliate_commission_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversion_id UUID NOT NULL REFERENCES public.affiliate_conversions(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('verified','reversed','chargeback','refund')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL DEFAULT '',
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(conversion_id, event_type)
);

ALTER TABLE public.ai_generations ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE public.ai_generations ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE public.ai_generations ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '365 days');

CREATE TABLE IF NOT EXISTS public.lead_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.lead_followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','cancelled')),
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.revenue_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  snapshot_date DATE NOT NULL,
  gross_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  fees_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  refunds_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  commissions_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(owner_id, snapshot_date, currency)
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'mock',
  provider_subscription_id TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL CHECK (plan IN ('free','pro')),
  status TEXT NOT NULL CHECK (status IN ('trialing','active','past_due','paused','cancelled','incomplete')),
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  provider_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscription_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_event_id TEXT NOT NULL UNIQUE,
  subscription_id UUID REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tax_breakdowns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payment_records(id) ON DELETE RESTRICT UNIQUE,
  jurisdiction TEXT NOT NULL,
  tax_name TEXT NOT NULL,
  rate NUMERIC(7,4) NOT NULL CHECK (rate >= 0),
  taxable_amount NUMERIC(12,2) NOT NULL CHECK (taxable_amount >= 0),
  tax_amount NUMERIC(12,2) NOT NULL CHECK (tax_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(12,2);
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS tax_jurisdiction TEXT;

CREATE TABLE IF NOT EXISTS public.onboarding_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  step_key TEXT NOT NULL,
  completed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(user_id, step_key)
);

CREATE TABLE IF NOT EXISTS public.esignature_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES public.collaboration_agreements(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'mock',
  provider_request_id TEXT NOT NULL UNIQUE,
  document_version INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','partially_signed','completed','declined','expired','failed')),
  signed_document_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.esignature_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.esignature_requests(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('creator','brand')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','signed','declined')),
  signed_at TIMESTAMPTZ,
  provider_participant_id TEXT,
  UNIQUE(request_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.esignature_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_event_id TEXT NOT NULL UNIQUE,
  request_id UUID REFERENCES public.esignature_requests(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('signed_documents', 'signed_documents', false, 52428800, ARRAY['application/pdf']::text[])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 52428800, allowed_mime_types = ARRAY['application/pdf']::text[];

CREATE OR REPLACE FUNCTION public.create_payout_request_atomic(p_creator_id UUID, p_amount NUMERIC, p_currency TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_payout_id UUID;
  v_remaining NUMERIC := p_amount;
  v_earning RECORD;
  v_alloc NUMERIC;
  v_allocated NUMERIC;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Payout amount must be positive'; END IF;
  IF NOT pg_has_role(current_user, 'service_role', 'member') THEN RAISE EXCEPTION 'Only the service role may allocate payouts'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_creator_id::text, 9371));
  IF EXISTS (SELECT 1 FROM payout_records WHERE creator_id = p_creator_id AND status IN ('pending','approved','processing')) THEN
    RAISE EXCEPTION 'A payout is already pending for this creator';
  END IF;
  INSERT INTO payout_records (creator_id, amount, currency, status) VALUES (p_creator_id, p_amount, p_currency, 'pending') RETURNING id INTO v_payout_id;
  FOR v_earning IN SELECT e.* FROM creator_earnings e WHERE e.creator_id = p_creator_id AND e.status = 'available' ORDER BY e.created_at FOR UPDATE LOOP
    EXIT WHEN v_remaining <= 0;
    SELECT COALESCE(SUM(amount), 0) INTO v_allocated FROM payout_allocations WHERE earning_id = v_earning.id AND payout_id IN (SELECT id FROM payout_records WHERE status IN ('pending','approved','processing'));
    v_alloc := LEAST(v_remaining, GREATEST(v_earning.net_amount - v_allocated, 0));
    IF v_alloc > 0 THEN INSERT INTO payout_allocations (payout_id, earning_id, amount) VALUES (v_payout_id, v_earning.id, v_alloc); v_remaining := v_remaining - v_alloc; END IF;
  END LOOP;
  IF v_remaining > 0 THEN DELETE FROM payout_records WHERE id = v_payout_id; RAISE EXCEPTION 'Payout exceeds available balance'; END IF;
  RETURN v_payout_id;
END; $$;
REVOKE ALL ON FUNCTION public.create_payout_request_atomic(UUID, NUMERIC, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_payout_request_atomic(UUID, NUMERIC, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.create_payout_request_atomic(UUID, NUMERIC, TEXT) TO service_role;

CREATE INDEX IF NOT EXISTS idx_collab_milestones_agreement ON public.collaboration_payment_milestones(agreement_id, sequence);
CREATE INDEX IF NOT EXISTS idx_payout_allocations_payout ON public.payout_allocations(payout_id);
CREATE INDEX IF NOT EXISTS idx_revenue_snapshots_owner_date ON public.revenue_snapshots(owner_id, snapshot_date DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_steps_user ON public.onboarding_steps(user_id);

ALTER TABLE public.collaboration_payment_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collaboration_payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_commission_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.revenue_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_breakdowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onboarding_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esignature_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esignature_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esignature_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Agreement participants view milestones" ON public.collaboration_payment_milestones FOR SELECT TO authenticated USING (public.is_admin() OR EXISTS (SELECT 1 FROM collaboration_agreements a WHERE a.id = agreement_id AND (a.brand_id = auth.uid() OR a.creator_id = auth.uid())));
CREATE POLICY "Agreement participants view payment events" ON public.collaboration_payment_events FOR SELECT TO authenticated USING (public.is_admin() OR actor_id = auth.uid() OR EXISTS (SELECT 1 FROM collaboration_payment_milestones m JOIN collaboration_agreements a ON a.id = m.agreement_id WHERE m.id = milestone_id AND (a.brand_id = auth.uid() OR a.creator_id = auth.uid())));
CREATE POLICY "Creators view own payout allocations" ON public.payout_allocations FOR SELECT TO authenticated USING (public.is_admin() OR EXISTS (SELECT 1 FROM payout_records p JOIN creator_earnings e ON e.creator_id = p.creator_id WHERE p.id = payout_id AND e.id = earning_id AND e.creator_id = auth.uid()));
CREATE POLICY "Affiliate parties view commission events" ON public.affiliate_commission_events FOR SELECT TO authenticated USING (public.is_admin() OR EXISTS (SELECT 1 FROM affiliate_conversions c WHERE c.id = conversion_id AND (c.creator_id = auth.uid() OR c.brand_id = auth.uid())));
CREATE POLICY "Lead owners manage notes" ON public.lead_notes FOR ALL TO authenticated USING (user_id = auth.uid() OR public.is_admin()) WITH CHECK (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "Lead owners manage followups" ON public.lead_followups FOR ALL TO authenticated USING (user_id = auth.uid() OR public.is_admin()) WITH CHECK (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "Owners view snapshots" ON public.revenue_snapshots FOR SELECT TO authenticated USING (owner_id = auth.uid() OR public.is_admin());
CREATE POLICY "Users view own subscriptions" ON public.subscriptions FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "Users view own tax breakdowns" ON public.tax_breakdowns FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM payment_records p WHERE p.id = payment_id AND (p.user_id = auth.uid() OR public.is_admin())));
CREATE POLICY "Users manage onboarding steps" ON public.onboarding_steps FOR ALL TO authenticated USING (user_id = auth.uid() OR public.is_admin()) WITH CHECK (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "Agreement participants view signature requests" ON public.esignature_requests FOR SELECT TO authenticated USING (public.is_admin() OR EXISTS (SELECT 1 FROM collaboration_agreements a WHERE a.id = agreement_id AND (a.brand_id = auth.uid() OR a.creator_id = auth.uid())));
CREATE POLICY "Signature participants view own records" ON public.esignature_participants FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "Signature participants view events" ON public.esignature_events FOR SELECT TO authenticated USING (public.is_admin() OR EXISTS (SELECT 1 FROM esignature_requests r JOIN collaboration_agreements a ON a.id = r.agreement_id WHERE r.id = request_id AND (a.brand_id = auth.uid() OR a.creator_id = auth.uid())));
DROP POLICY IF EXISTS "Agreement participants read signed documents" ON storage.objects;
CREATE POLICY "Agreement participants read signed documents" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'signed_documents' AND EXISTS (SELECT 1 FROM esignature_requests r JOIN collaboration_agreements a ON a.id = r.agreement_id WHERE r.signed_document_path = name AND (a.brand_id = auth.uid() OR a.creator_id = auth.uid() OR public.is_admin())));
