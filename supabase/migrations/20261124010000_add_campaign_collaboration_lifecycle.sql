-- Marketplace moderation and collaboration delivery lifecycle.

ALTER TABLE public.campaigns DROP CONSTRAINT IF EXISTS campaigns_status_check;
ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_status_check
  CHECK (status IN ('draft','pending_review','changes_requested','rejected','approved','open','active','paused','completed','cancelled'));

ALTER TABLE public.campaign_applications DROP CONSTRAINT IF EXISTS campaign_applications_status_check;
ALTER TABLE public.campaign_applications ADD CONSTRAINT campaign_applications_status_check
  CHECK (status IN ('pending','approved','selected','rejected','withdrawn'));

CREATE OR REPLACE FUNCTION public.protect_campaign_workflow_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- The service role and an authoritative admin may perform moderation actions.
  IF auth.uid() IS NULL OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'campaigns' THEN
    IF NEW.brand_id IS DISTINCT FROM OLD.brand_id THEN
      RAISE EXCEPTION 'Campaign ownership cannot be changed';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
      (OLD.status IN ('draft', 'changes_requested', 'rejected') AND NEW.status = 'pending_review')
      OR (OLD.status = 'open' AND NEW.status = 'paused')
      OR (OLD.status = 'paused' AND NEW.status = 'open')
    ) THEN
      RAISE EXCEPTION 'Only an admin can approve, reject or publish a campaign';
    END IF;
  ELSE
    IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id OR NEW.creator_id IS DISTINCT FROM OLD.creator_id THEN
      RAISE EXCEPTION 'Application ownership cannot be changed';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT EXISTS (
      SELECT 1 FROM public.campaigns c WHERE c.id = OLD.campaign_id AND c.brand_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'Only the campaign brand can change application status';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_campaign_workflow_fields ON public.campaigns;
CREATE TRIGGER trg_protect_campaign_workflow_fields BEFORE UPDATE ON public.campaigns FOR EACH ROW EXECUTE FUNCTION public.protect_campaign_workflow_fields();
DROP TRIGGER IF EXISTS trg_protect_application_workflow_fields ON public.campaign_applications;
CREATE TRIGGER trg_protect_application_workflow_fields BEFORE UPDATE ON public.campaign_applications FOR EACH ROW EXECUTE FUNCTION public.protect_campaign_workflow_fields();

CREATE TABLE IF NOT EXISTS public.campaign_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('approved','rejected','changes_requested')),
  feedback TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.collaboration_agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  application_id UUID NOT NULL REFERENCES public.campaign_applications(id) ON DELETE CASCADE UNIQUE,
  brand_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  terms JSONB NOT NULL DEFAULT '{}'::jsonb,
  terms_version INTEGER NOT NULL DEFAULT 1 CHECK (terms_version > 0),
  terms_hash TEXT NOT NULL DEFAULT '',
  creator_accepted_at TIMESTAMPTZ,
  creator_accepted_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  brand_accepted_at TIMESTAMPTZ,
  brand_accepted_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','creator_accepted','brand_accepted','active','completed','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.deliverable_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES public.collaboration_agreements(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  file_path TEXT,
  external_url TEXT,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','in_review','changes_requested','approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (file_path IS NOT NULL OR external_url IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.collaboration_agreement_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES public.collaboration_agreements(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  terms JSONB NOT NULL,
  terms_hash TEXT NOT NULL,
  changed_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(agreement_id, version)
);

CREATE TABLE IF NOT EXISTS public.deliverable_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.deliverable_submissions(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('approved','changes_requested','rejected')),
  feedback TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.protect_agreement_delivery_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_brand BOOLEAN;
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'collaboration_agreements' THEN
    IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id OR NEW.application_id IS DISTINCT FROM OLD.application_id
      OR NEW.brand_id IS DISTINCT FROM OLD.brand_id OR NEW.creator_id IS DISTINCT FROM OLD.creator_id THEN
      RAISE EXCEPTION 'Agreement participants and source records are immutable';
    END IF;
    IF OLD.status <> 'proposed' AND (NEW.terms IS DISTINCT FROM OLD.terms OR NEW.terms_version IS DISTINCT FROM OLD.terms_version OR NEW.terms_hash IS DISTINCT FROM OLD.terms_hash) THEN
      RAISE EXCEPTION 'Accepted agreement terms are immutable';
    END IF;
    v_is_brand := auth.uid() = OLD.brand_id;
    IF v_is_brand AND NOT ((OLD.status = 'proposed' AND NEW.status = 'brand_accepted') OR (OLD.status = 'creator_accepted' AND NEW.status = 'active') OR (OLD.status = 'active' AND NEW.status IN ('completed','cancelled'))) THEN
      RAISE EXCEPTION 'Invalid brand agreement transition';
    END IF;
    IF NOT v_is_brand AND auth.uid() = OLD.creator_id AND NOT ((OLD.status = 'proposed' AND NEW.status = 'creator_accepted') OR (OLD.status = 'brand_accepted' AND NEW.status = 'active') OR (OLD.status = 'active' AND NEW.status IN ('completed','cancelled'))) THEN
      RAISE EXCEPTION 'Invalid creator agreement transition';
    END IF;
  ELSE
    IF NEW.agreement_id IS DISTINCT FROM OLD.agreement_id OR NEW.creator_id IS DISTINCT FROM OLD.creator_id OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'Deliverable ownership and version are immutable';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id = OLD.agreement_id AND a.brand_id = auth.uid()) THEN
      RAISE EXCEPTION 'Only the campaign brand can review a deliverable';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_agreement_fields ON public.collaboration_agreements;
CREATE TRIGGER trg_protect_agreement_fields BEFORE UPDATE ON public.collaboration_agreements FOR EACH ROW EXECUTE FUNCTION public.protect_agreement_delivery_fields();
DROP TRIGGER IF EXISTS trg_protect_deliverable_fields ON public.deliverable_submissions;
CREATE TRIGGER trg_protect_deliverable_fields BEFORE UPDATE ON public.deliverable_submissions FOR EACH ROW EXECUTE FUNCTION public.protect_agreement_delivery_fields();

CREATE INDEX IF NOT EXISTS idx_campaign_reviews_campaign ON public.campaign_reviews(campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agreements_brand ON public.collaboration_agreements(brand_id, status);
CREATE INDEX IF NOT EXISTS idx_agreements_creator ON public.collaboration_agreements(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_deliverables_agreement ON public.deliverable_submissions(agreement_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deliverable_reviews_submission ON public.deliverable_reviews(submission_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agreement_versions_agreement ON public.collaboration_agreement_versions(agreement_id, version DESC);

DROP TRIGGER IF EXISTS set_collaboration_agreements_updated_at ON public.collaboration_agreements;
CREATE TRIGGER set_collaboration_agreements_updated_at BEFORE UPDATE ON public.collaboration_agreements FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
DROP TRIGGER IF EXISTS set_deliverable_submissions_updated_at ON public.deliverable_submissions;
CREATE TRIGGER set_deliverable_submissions_updated_at BEFORE UPDATE ON public.deliverable_submissions FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.campaign_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collaboration_agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliverable_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliverable_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collaboration_agreement_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Campaign participants or admins can view reviews" ON public.campaign_reviews;
CREATE POLICY "Campaign participants or admins can view reviews" ON public.campaign_reviews FOR SELECT TO authenticated USING (
  public.is_admin() OR reviewer_id = auth.uid() OR EXISTS (
    SELECT 1 FROM public.campaigns c WHERE c.id = campaign_id AND c.brand_id = auth.uid()
  )
);
DROP POLICY IF EXISTS "Only admins can create campaign reviews" ON public.campaign_reviews;
CREATE POLICY "Only admins can create campaign reviews" ON public.campaign_reviews FOR INSERT TO authenticated WITH CHECK (public.is_admin() AND reviewer_id = auth.uid());

DROP POLICY IF EXISTS "Agreement participants can view agreements" ON public.collaboration_agreements;
CREATE POLICY "Agreement participants can view agreements" ON public.collaboration_agreements FOR SELECT TO authenticated USING (public.is_admin() OR brand_id = auth.uid() OR creator_id = auth.uid());
DROP POLICY IF EXISTS "Brands can propose agreements" ON public.collaboration_agreements;
CREATE POLICY "Brands can propose agreements" ON public.collaboration_agreements FOR INSERT TO authenticated WITH CHECK (public.is_admin() OR (brand_id = auth.uid() AND EXISTS (SELECT 1 FROM public.campaigns c WHERE c.id = campaign_id AND c.brand_id = auth.uid())));
DROP POLICY IF EXISTS "Agreement participants can update agreements" ON public.collaboration_agreements;
CREATE POLICY "Agreement participants can update agreements" ON public.collaboration_agreements FOR UPDATE TO authenticated USING (public.is_admin() OR brand_id = auth.uid() OR creator_id = auth.uid()) WITH CHECK (public.is_admin() OR brand_id = auth.uid() OR creator_id = auth.uid());

DROP POLICY IF EXISTS "Agreement participants can view submissions" ON public.deliverable_submissions;
CREATE POLICY "Agreement participants can view submissions" ON public.deliverable_submissions FOR SELECT TO authenticated USING (public.is_admin() OR creator_id = auth.uid() OR EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id = agreement_id AND a.brand_id = auth.uid()));
DROP POLICY IF EXISTS "Creators can submit own deliverables" ON public.deliverable_submissions;
CREATE POLICY "Creators can submit own deliverables" ON public.deliverable_submissions FOR INSERT TO authenticated WITH CHECK (creator_id = auth.uid() AND EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id = agreement_id AND a.creator_id = auth.uid() AND a.status IN ('creator_accepted','brand_accepted','active')));
DROP POLICY IF EXISTS "Agreement participants can update submissions" ON public.deliverable_submissions;
CREATE POLICY "Agreement participants can update submissions" ON public.deliverable_submissions FOR UPDATE TO authenticated USING (public.is_admin() OR creator_id = auth.uid() OR EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id = agreement_id AND a.brand_id = auth.uid())) WITH CHECK (public.is_admin() OR creator_id = auth.uid() OR EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id = agreement_id AND a.brand_id = auth.uid()));

DROP POLICY IF EXISTS "Agreement participants can view deliverable reviews" ON public.deliverable_reviews;
CREATE POLICY "Agreement participants can view deliverable reviews" ON public.deliverable_reviews FOR SELECT TO authenticated USING (public.is_admin() OR reviewer_id = auth.uid() OR EXISTS (SELECT 1 FROM public.deliverable_submissions s JOIN public.collaboration_agreements a ON a.id = s.agreement_id WHERE s.id = submission_id AND (s.creator_id = auth.uid() OR a.brand_id = auth.uid())));
DROP POLICY IF EXISTS "Brands can review deliverables" ON public.deliverable_reviews;
CREATE POLICY "Brands can review deliverables" ON public.deliverable_reviews FOR INSERT TO authenticated WITH CHECK (public.is_admin() OR (reviewer_id = auth.uid() AND EXISTS (SELECT 1 FROM public.deliverable_submissions s JOIN public.collaboration_agreements a ON a.id = s.agreement_id WHERE s.id = submission_id AND a.brand_id = auth.uid())));

DROP POLICY IF EXISTS "Agreement participants can view terms history" ON public.collaboration_agreement_versions;
CREATE POLICY "Agreement participants can view terms history" ON public.collaboration_agreement_versions FOR SELECT TO authenticated USING (public.is_admin() OR EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id = agreement_id AND (a.brand_id = auth.uid() OR a.creator_id = auth.uid())));
DROP POLICY IF EXISTS "Participants can record terms history" ON public.collaboration_agreement_versions;
CREATE POLICY "Participants can record terms history" ON public.collaboration_agreement_versions FOR INSERT TO authenticated WITH CHECK (public.is_admin() OR changed_by = auth.uid());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('deliverables', 'deliverables', false, 52428800, ARRAY['image/jpeg','image/png','image/webp','application/pdf','video/mp4','video/quicktime']::text[])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 52428800, allowed_mime_types = EXCLUDED.allowed_mime_types;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('agreement_pdfs', 'agreement_pdfs', false, 5242880, ARRAY['application/pdf']::text[])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 5242880, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Creators upload agreement deliverables" ON storage.objects;
CREATE POLICY "Creators upload agreement deliverables" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'deliverables' AND (storage.foldername(name))[2] = auth.uid()::text AND EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id::text = (storage.foldername(name))[1] AND a.creator_id = auth.uid() AND a.status IN ('creator_accepted','brand_accepted','active')));
DROP POLICY IF EXISTS "Agreement participants read deliverables" ON storage.objects;
CREATE POLICY "Agreement participants read deliverables" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'deliverables' AND EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id::text = (storage.foldername(name))[1] AND (a.creator_id = auth.uid() OR a.brand_id = auth.uid() OR public.is_admin())));
DROP POLICY IF EXISTS "Creators update own deliverables" ON storage.objects;
CREATE POLICY "Creators update own deliverables" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'deliverables' AND (storage.foldername(name))[2] = auth.uid()::text) WITH CHECK (bucket_id = 'deliverables' AND (storage.foldername(name))[2] = auth.uid()::text);
DROP POLICY IF EXISTS "Creators or admins delete deliverables" ON storage.objects;
CREATE POLICY "Creators or admins delete deliverables" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'deliverables' AND ((storage.foldername(name))[2] = auth.uid()::text OR public.is_admin()));
DROP POLICY IF EXISTS "Agreement participants read agreement PDFs" ON storage.objects;
CREATE POLICY "Agreement participants read agreement PDFs" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'agreement_pdfs' AND EXISTS (SELECT 1 FROM public.collaboration_agreements a WHERE a.id::text = (storage.foldername(name))[1] AND (a.creator_id = auth.uid() OR a.brand_id = auth.uid() OR public.is_admin())));
