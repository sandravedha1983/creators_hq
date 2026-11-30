# Disposable Supabase testing

Database and Storage RLS claims require an actual disposable database. Never run these checks against production or a developer's real project.

## Option A: local Supabase CLI

1. Install Supabase CLI and start Docker Desktop.
2. From the repository root run `supabase start`.
3. Run `supabase db reset` to apply every migration to the disposable local database.
4. Execute the pgTAP files in `supabase/tests/`, including `financial_operations_security.test.sql`.
5. Create test users for creator, brand and admin roles, upload a fixture to the private `digital_products` bucket, and run authenticated API/E2E tests.
6. Run `supabase stop` when complete.

## Option B: disposable hosted Supabase project

Create a separate temporary Supabase project with test-only credentials, link the CLI to that project, and run the same reset and pgTAP commands. Use a dedicated test email domain and fixture files. Revoke the project keys and delete the project after the run.

Required checks include cross-account reads/writes, duplicate refund and conversion attribution attempts, payout ownership, signed-download ownership/expiry/limits, private Storage access, webhook idempotency, and dispute evidence visibility.

The repository does not currently claim these checks passed because neither a disposable local database nor a disposable hosted project was available during this tranche.
