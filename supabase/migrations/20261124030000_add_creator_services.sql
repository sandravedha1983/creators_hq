-- V1.5 creator services marketplace.
CREATE TABLE IF NOT EXISTS public.creator_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  price NUMERIC(12,2) NOT NULL CHECK (price > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','paused','archived')),
  turnaround_days INTEGER NOT NULL DEFAULT 7 CHECK (turnaround_days > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.service_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES public.creator_services(id) ON DELETE RESTRICT,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  brief TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','accepted','in_progress','delivered','completed','cancelled','disputed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_creator_services_creator ON public.creator_services(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_creator_services_category ON public.creator_services(category, status);
CREATE INDEX IF NOT EXISTS idx_service_orders_buyer ON public.service_orders(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_orders_creator ON public.service_orders(creator_id, created_at DESC);

DROP TRIGGER IF EXISTS set_creator_services_updated_at ON public.creator_services;
CREATE TRIGGER set_creator_services_updated_at BEFORE UPDATE ON public.creator_services FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
DROP TRIGGER IF EXISTS set_service_orders_updated_at ON public.service_orders;
CREATE TRIGGER set_service_orders_updated_at BEFORE UPDATE ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.creator_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Published services are publicly readable" ON public.creator_services;
CREATE POLICY "Published services are publicly readable" ON public.creator_services FOR SELECT TO anon, authenticated USING (status = 'published' OR creator_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Creators manage own services" ON public.creator_services;
CREATE POLICY "Creators manage own services" ON public.creator_services FOR ALL TO authenticated USING (creator_id = auth.uid() OR public.is_admin()) WITH CHECK (creator_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Order participants can view orders" ON public.service_orders;
CREATE POLICY "Order participants can view orders" ON public.service_orders FOR SELECT TO authenticated USING (buyer_id = auth.uid() OR creator_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "Verified buyers can order services" ON public.service_orders;
CREATE POLICY "Verified buyers can order services" ON public.service_orders FOR INSERT TO authenticated WITH CHECK (buyer_id = auth.uid() AND creator_id <> auth.uid() AND EXISTS (SELECT 1 FROM public.creator_services s WHERE s.id = service_id AND s.creator_id = creator_id AND s.status = 'published'));
DROP POLICY IF EXISTS "Order participants update orders" ON public.service_orders;
CREATE POLICY "Order participants update orders" ON public.service_orders FOR UPDATE TO authenticated USING (buyer_id = auth.uid() OR creator_id = auth.uid() OR public.is_admin()) WITH CHECK (buyer_id = auth.uid() OR creator_id = auth.uid() OR public.is_admin());

CREATE OR REPLACE FUNCTION public.protect_service_order_fields()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN RETURN NEW; END IF;
  IF NEW.service_id IS DISTINCT FROM OLD.service_id OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id OR NEW.creator_id IS DISTINCT FROM OLD.creator_id OR NEW.amount IS DISTINCT FROM OLD.amount OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'Service order commercial fields are immutable';
  END IF;
  IF auth.uid() = OLD.buyer_id AND NEW.status NOT IN ('cancelled','disputed','completed') THEN
    RAISE EXCEPTION 'Buyers cannot advance creator fulfilment status';
  END IF;
  IF auth.uid() = OLD.creator_id AND NEW.status NOT IN ('accepted','in_progress','delivered','completed','cancelled','disputed') THEN
    RAISE EXCEPTION 'Creators cannot set this service order status';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_protect_service_order_fields ON public.service_orders;
CREATE TRIGGER trg_protect_service_order_fields BEFORE UPDATE ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.protect_service_order_fields();
