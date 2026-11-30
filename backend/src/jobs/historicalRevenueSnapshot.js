const { supabase } = require('../config/supabase');

/**
 * Create one immutable snapshot for a UTC date. The database function owns the
 * advisory lock and conflict handling, so overlapping worker invocations are
 * safe and re-running a date is idempotent.
 */
async function runHistoricalRevenueSnapshot(snapshotDate = new Date().toISOString().slice(0, 10)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(snapshotDate)) throw new Error('snapshotDate must be YYYY-MM-DD');
  const { data, error } = await supabase.rpc('create_revenue_snapshots_for_date', { p_snapshot_date: snapshotDate });
  if (error) throw error;
  return { snapshotDate, inserted: Number(data) || 0 };
}

if (require.main === module) {
  runHistoricalRevenueSnapshot(process.argv[2])
    .then(result => { console.log(JSON.stringify(result)); })
    .catch(error => { console.error(error.message || error); process.exitCode = 1; });
}

module.exports = { runHistoricalRevenueSnapshot };
