BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(12);

-- This suite is intended to run after all migrations against a disposable Supabase test database.
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'campaigns_status_check' AND pg_get_constraintdef(oid) LIKE '%pending_review%'),
  'campaigns support moderation states'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'campaign_applications_status_check' AND pg_get_constraintdef(oid) LIKE '%selected%'),
  'applications support creator selection'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_class WHERE relname = 'campaign_reviews' AND relrowsecurity),
  'campaign reviews have RLS enabled'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_class WHERE relname = 'collaboration_agreements' AND relrowsecurity),
  'agreements have RLS enabled'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_class WHERE relname = 'deliverable_submissions' AND relrowsecurity),
  'deliverable submissions have RLS enabled'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_class WHERE relname = 'deliverable_reviews' AND relrowsecurity),
  'deliverable reviews have RLS enabled'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'campaign_reviews' AND policyname = 'Only admins can create campaign reviews'),
  'only admins can create campaign reviews'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'deliverable_submissions' AND policyname = 'Creators can submit own deliverables'),
  'deliverable submissions require creator ownership'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_protect_campaign_workflow_fields'),
  'campaign moderation transitions are protected by a database trigger'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_protect_application_workflow_fields'),
  'application ownership and status transitions are protected by a database trigger'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_protect_agreement_fields'),
  'agreement participant and transition fields are protected by a database trigger'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_protect_deliverable_fields'),
  'deliverable ownership and review status are protected by a database trigger'
);

SELECT * FROM extensions.finish();
ROLLBACK;
