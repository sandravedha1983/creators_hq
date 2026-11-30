-- V1.5/V2 affiliate discovery and digital products.
-- Listings are moderated before public discovery. Orders remain pending until a
-- trusted payment transition marks them paid; no card or bank data is stored.
CREATE TABLE IF NOT EXISTS public.affiliate_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  destination_url TEXT NOT NULL,
  commission_type TEXT NOT NULL DEFAULT 'percentage' CHECK (commission_type IN ('percentage','fixed')),
  commission_value NUMERIC(12,2) NOT NULL CHECK (commission_value > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('draft','pending_review','approved','rejected','paused','archived')),
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.affiliate_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.affiliate_opportunities(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(opportunity_id, creator_id)
);

CREATE TABLE IF NOT EXISTS public.affiliate_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.affiliate_opportunities(id) ON DELETE RESTRICT,
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  referral_code TEXT NOT NULL UNIQUE,
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  conversions INTEGER NOT NULL DEFAULT 0 CHECK (conversions >= 0),
  commission_earned NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (commission_earned >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.digital_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  price NUMERIC(12,2) NOT NULL CHECK (price > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  storage_path TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_review','approved','rejected','paused','archived')),
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.digital_products(id) ON DELETE RESTRICT,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'payment_pending' CHECK (status IN ('payment_pending','paid','fulfilled','cancelled','refunded','disputed')),
  payment_id UUID REFERENCES public.payment_records(id) ON DELETE SET NULL,
  access_granted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_records ADD COLUMN IF NOT EXISTS resource_type TEXT;
ALTER TABLE public.payment_records ADD COLUMN IF NOT EXISTS resource_id UUID;
CREATE INDEX IF NOT EXISTS idx_affiliate_opportunities_status ON public.affiliate_opportunities(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_applications_creator ON public.affiliate_applications(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_creator ON public.affiliate_referrals(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_digital_products_status ON public.digital_products(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_orders_buyer ON public.product_orders(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_orders_creator ON public.product_orders(creator_id, created_at DESC);

ALTER TABLE public.affiliate_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.digital_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Approved affiliate opportunities are public" ON public.affiliate_opportunities;
CREATE POLICY "Approved affiliate opportunities are public" ON public.affiliate_opportunities FOR SELECT TO anon, authenticated USING (status = 'approved' OR brand_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Brands manage affiliate opportunities" ON public.affiliate_opportunities;
CREATE POLICY "Brands manage affiliate opportunities" ON public.affiliate_opportunities FOR ALL TO authenticated USING (brand_id = auth.uid() OR public.is_admin()) WITH CHECK (brand_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Affiliate participants read applications" ON public.affiliate_applications;
CREATE POLICY "Affiliate participants read applications" ON public.affiliate_applications FOR SELECT TO authenticated USING (creator_id = auth.uid() OR EXISTS (SELECT 1 FROM public.affiliate_opportunities o WHERE o.id = opportunity_id AND o.brand_id = auth.uid()) OR public.is_admin());
DROP POLICY IF EXISTS "Creators apply to affiliates" ON public.affiliate_applications;
CREATE POLICY "Creators apply to affiliates" ON public.affiliate_applications FOR INSERT TO authenticated WITH CHECK (creator_id = auth.uid());
DROP POLICY IF EXISTS "Approved products are public" ON public.digital_products;
CREATE POLICY "Approved products are public" ON public.digital_products FOR SELECT TO anon, authenticated USING (status = 'approved' OR creator_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Creators manage products" ON public.digital_products;
CREATE POLICY "Creators manage products" ON public.digital_products FOR ALL TO authenticated USING (creator_id = auth.uid() OR public.is_admin()) WITH CHECK (creator_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Product order participants read" ON public.product_orders;
CREATE POLICY "Product order participants read" ON public.product_orders FOR SELECT TO authenticated USING (buyer_id = auth.uid() OR creator_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Buyers create product orders" ON public.product_orders;
CREATE POLICY "Buyers create product orders" ON public.product_orders FOR INSERT TO authenticated WITH CHECK (buyer_id = auth.uid() AND creator_id <> auth.uid());

CREATE OR REPLACE FUNCTION public.protect_product_order_fields() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_admin() THEN RETURN NEW; END IF;
  IF NEW.product_id IS DISTINCT FROM OLD.product_id OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id OR NEW.creator_id IS DISTINCT FROM OLD.creator_id OR NEW.amount IS DISTINCT FROM OLD.amount OR NEW.currency IS DISTINCT FROM OLD.currency OR NEW.payment_id IS DISTINCT FROM OLD.payment_id THEN RAISE EXCEPTION 'Product order commercial fields are immutable'; END IF;
  IF auth.uid() = OLD.buyer_id AND NEW.status NOT IN ('cancelled','disputed') THEN RAISE EXCEPTION 'Buyer cannot advance product fulfilment'; END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_protect_product_order_fields ON public.product_orders;
CREATE TRIGGER trg_protect_product_order_fields BEFORE UPDATE ON public.product_orders FOR EACH ROW EXECUTE FUNCTION public.protect_product_order_fields();

CREATE OR REPLACE FUNCTION public.increment_affiliate_click(referral_id UUID) RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.affiliate_referrals SET clicks = clicks + 1 WHERE id = referral_id;
$$;
