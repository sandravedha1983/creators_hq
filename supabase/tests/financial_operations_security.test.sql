BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT extensions.plan(8);

SELECT extensions.ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.creator_earnings'::regclass),
  'creator earnings has RLS enabled'
);
SELECT extensions.ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.disputes'::regclass),
  'disputes have RLS enabled'
);
SELECT extensions.ok(
  NOT has_function_privilege('authenticated', 'public.increment_affiliate_conversion(uuid,numeric)', 'EXECUTE'),
  'authenticated clients cannot call the privileged commission counter'
);
SELECT extensions.ok(
  has_function_privilege('service_role', 'public.increment_affiliate_conversion(uuid,numeric)', 'EXECUTE'),
  'only the server service role can call the commission counter'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'digital_products' AND public = false AND file_size_limit = 104857600),
  'digital product bucket is private and capped at 100 MiB'
);
SELECT extensions.ok(
  NOT has_table_privilege('anon', 'public.creator_earnings', 'SELECT'),
  'anonymous users cannot read creator earnings'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'uq_active_payment_refund'),
  'active refunds are protected by a unique payment index'
);
SELECT extensions.ok(
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'product_orders' AND column_name = 'download_count'),
  'product download counts are persisted for authorization limits'
);

SELECT extensions.finish();
ROLLBACK;
