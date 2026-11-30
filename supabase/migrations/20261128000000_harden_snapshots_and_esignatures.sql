-- Historical revenue snapshots are append-only facts. Re-running a date is
-- intentionally a no-op, and existing facts must never be edited or deleted.
CREATE OR REPLACE FUNCTION public.prevent_revenue_snapshot_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Revenue snapshots are immutable';
END;
$$;

DROP TRIGGER IF EXISTS revenue_snapshots_immutable ON public.revenue_snapshots;
CREATE TRIGGER revenue_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.revenue_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.prevent_revenue_snapshot_mutation();

ALTER TABLE public.esignature_requests
  DROP CONSTRAINT IF EXISTS esignature_requests_status_check;
ALTER TABLE public.esignature_requests
  ADD CONSTRAINT esignature_requests_status_check
  CHECK (status IN ('draft','sent','partially_signed','completed','declined','expired','failed','cancelled'));

CREATE INDEX IF NOT EXISTS idx_creator_earnings_created_owner_currency
  ON public.creator_earnings(creator_id, currency, created_at);
CREATE INDEX IF NOT EXISTS idx_payment_refunds_successful_payment
  ON public.payment_refunds(payment_id, status, created_at);

CREATE OR REPLACE FUNCTION public.create_revenue_snapshots_for_date(p_snapshot_date DATE)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  IF NOT pg_has_role(current_user, 'service_role', 'member') THEN
    RAISE EXCEPTION 'Only the service role may create revenue snapshots';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_snapshot_date::text, 9417));

  INSERT INTO revenue_snapshots
    (owner_id, snapshot_date, gross_amount, fees_amount, refunds_amount,
     commissions_amount, net_amount, currency)
  WITH earnings AS (
    SELECT creator_id, currency, SUM(gross_amount) AS gross_amount,
      SUM(platform_fee) AS fees_amount
    FROM creator_earnings
    WHERE created_at < (p_snapshot_date + 1)::timestamptz
    GROUP BY creator_id, currency
  ), refunds AS (
    SELECT e.creator_id, e.currency, SUM(r.amount) AS refunds_amount
    FROM creator_earnings e
    JOIN payment_refunds r ON r.payment_id = e.payment_id
    WHERE r.status = 'succeeded' AND r.created_at < (p_snapshot_date + 1)::timestamptz
    GROUP BY e.creator_id, e.currency
  ), commissions AS (
    SELECT creator_id, currency, SUM(commission_amount) AS commissions_amount
    FROM affiliate_conversions
    WHERE status = 'verified' AND created_at < (p_snapshot_date + 1)::timestamptz
    GROUP BY creator_id, currency
  )
  SELECT e.creator_id, p_snapshot_date,
    ROUND(e.gross_amount, 2), ROUND(e.fees_amount, 2),
    ROUND(COALESCE(r.refunds_amount, 0), 2),
    ROUND(COALESCE(c.commissions_amount, 0), 2),
    ROUND(e.gross_amount - e.fees_amount - COALESCE(r.refunds_amount, 0)
      - COALESCE(c.commissions_amount, 0), 2), e.currency
  FROM earnings e
  LEFT JOIN refunds r ON r.creator_id = e.creator_id AND r.currency = e.currency
  LEFT JOIN commissions c ON c.creator_id = e.creator_id AND c.currency = e.currency
  ON CONFLICT (owner_id, snapshot_date, currency) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.create_revenue_snapshots_for_date(DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_revenue_snapshots_for_date(DATE) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.create_revenue_snapshots_for_date(DATE) TO service_role;
