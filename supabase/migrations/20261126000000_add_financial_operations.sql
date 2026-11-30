-- Financial operations: refunds, creator earnings/payouts, affiliate conversion
-- attribution, private product delivery and disputes. No sensitive payout
-- credentials are stored; providers receive credentials outside this schema.

ALTER TABLE public.payment_refunds ADD COLUMN IF NOT EXISTS decision_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.payment_refunds ADD COLUMN IF NOT EXISTS decision_at TIMESTAMPTZ;
ALTER TABLE public.payment_refunds ADD COLUMN IF NOT EXISTS provider_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_payment_refund ON public.payment_refunds(payment_id) WHERE status IN ('requested','processing','succeeded');

CREATE TABLE IF NOT EXISTS public.creator_earnings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payment_id UUID REFERENCES public.payment_records(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('service_order','product_order','collaboration','affiliate_conversion')),
  source_id UUID NOT NULL,
  gross_amount NUMERIC(12,2) NOT NULL CHECK (gross_amount > 0),
  platform_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
  net_amount NUMERIC(12,2) NOT NULL CHECK (net_amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('reserved','available','requested','paid','reversed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(source_type, source_id)
);

CREATE TABLE IF NOT EXISTS public.payout_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id UUID NOT NULL REFERENCES public.payout_records(id) ON DELETE RESTRICT,
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  provider TEXT NOT NULL DEFAULT 'mock',
  provider_payout_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','paid','failed')),
  provider_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.affiliate_conversions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id UUID NOT NULL REFERENCES public.affiliate_referrals(id) ON DELETE RESTRICT,
  opportunity_id UUID NOT NULL REFERENCES public.affiliate_opportunities(id) ON DELETE RESTRICT,
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  brand_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  external_conversion_id TEXT NOT NULL UNIQUE,
  sale_amount NUMERIC(12,2) NOT NULL CHECK (sale_amount > 0),
  commission_amount NUMERIC(12,2) NOT NULL CHECK (commission_amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'verified' CHECK (status IN ('pending','verified','reversed','rejected')),
  verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID REFERENCES public.payment_records(id) ON DELETE SET NULL,
  opened_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  counterparty_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','under_review','resolved_refund','resolved_release','rejected','closed')),
  resolution TEXT,
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dispute_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id UUID NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
  submitted_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  evidence TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dispute_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id UUID NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.creator_services DROP CONSTRAINT IF EXISTS creator_services_status_check;
ALTER TABLE public.creator_services ADD CONSTRAINT creator_services_status_check CHECK (status IN ('draft','pending_review','published','paused','archived'));
ALTER TABLE public.digital_products ADD COLUMN IF NOT EXISTS max_downloads INTEGER NOT NULL DEFAULT 3 CHECK (max_downloads > 0 AND max_downloads <= 10);
ALTER TABLE public.product_orders ADD COLUMN IF NOT EXISTS download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0);

CREATE INDEX IF NOT EXISTS idx_creator_earnings_creator_status ON public.creator_earnings(creator_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversions_creator ON public.affiliate_conversions(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_disputes_status ON public.disputes(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dispute_events_dispute ON public.dispute_events(dispute_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.increment_affiliate_conversion(referral_id UUID, commission NUMERIC)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.affiliate_referrals SET conversions = conversions + 1, commission_earned = commission_earned + commission WHERE id = referral_id;
$$;
REVOKE ALL ON FUNCTION public.increment_affiliate_conversion(UUID, NUMERIC) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.increment_affiliate_conversion(UUID, NUMERIC) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.increment_affiliate_conversion(UUID, NUMERIC) TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('digital_products', 'digital_products', false, 104857600, ARRAY['application/pdf','application/zip','image/png','image/jpeg','text/plain']::text[])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 104857600, allowed_mime_types = ARRAY['application/pdf','application/zip','image/png','image/jpeg','text/plain']::text[];

ALTER TABLE public.creator_earnings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Creators view own earnings" ON public.creator_earnings;
CREATE POLICY "Creators view own earnings" ON public.creator_earnings FOR SELECT TO authenticated USING (creator_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Creators view own settlements" ON public.payout_settlements;
CREATE POLICY "Creators view own settlements" ON public.payout_settlements FOR SELECT TO authenticated USING (creator_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Affiliate parties view conversions" ON public.affiliate_conversions;
CREATE POLICY "Affiliate parties view conversions" ON public.affiliate_conversions FOR SELECT TO authenticated USING (creator_id = auth.uid() OR brand_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Dispute participants view disputes" ON public.disputes;
CREATE POLICY "Dispute participants view disputes" ON public.disputes FOR SELECT TO authenticated USING (opened_by = auth.uid() OR counterparty_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Dispute participants view evidence" ON public.dispute_evidence;
CREATE POLICY "Dispute participants view evidence" ON public.dispute_evidence FOR SELECT TO authenticated USING (submitted_by = auth.uid() OR EXISTS (SELECT 1 FROM public.disputes d WHERE d.id = dispute_id AND (d.opened_by = auth.uid() OR d.counterparty_id = auth.uid() OR public.is_admin())));
DROP POLICY IF EXISTS "Dispute participants view events" ON public.dispute_events;
CREATE POLICY "Dispute participants view events" ON public.dispute_events FOR SELECT TO authenticated USING (actor_id = auth.uid() OR EXISTS (SELECT 1 FROM public.disputes d WHERE d.id = dispute_id AND (d.opened_by = auth.uid() OR d.counterparty_id = auth.uid() OR public.is_admin())));
DROP POLICY IF EXISTS "Participants submit disputes" ON public.disputes;
CREATE POLICY "Participants submit disputes" ON public.disputes FOR INSERT TO authenticated WITH CHECK (opened_by = auth.uid());
DROP POLICY IF EXISTS "Participants submit evidence" ON public.dispute_evidence;
CREATE POLICY "Participants submit evidence" ON public.dispute_evidence FOR INSERT TO authenticated WITH CHECK (submitted_by = auth.uid() AND EXISTS (SELECT 1 FROM public.disputes d WHERE d.id = dispute_id AND (d.opened_by = auth.uid() OR d.counterparty_id = auth.uid())));

DROP POLICY IF EXISTS "Product owners can read private product files" ON storage.objects;
CREATE POLICY "Product owners can read private product files" ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'digital_products' AND EXISTS (
    SELECT 1 FROM public.product_orders o JOIN public.digital_products p ON p.id = o.product_id
    WHERE p.storage_path = name AND o.buyer_id = auth.uid() AND o.status IN ('paid','fulfilled') AND o.download_count < p.max_downloads
  )
);
DROP POLICY IF EXISTS "Creators upload own private products" ON storage.objects;
CREATE POLICY "Creators upload own private products" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'digital_products' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Creators update own private products" ON storage.objects;
CREATE POLICY "Creators update own private products" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'digital_products' AND (storage.foldername(name))[1] = auth.uid()::text) WITH CHECK (bucket_id = 'digital_products' AND (storage.foldername(name))[1] = auth.uid()::text);
