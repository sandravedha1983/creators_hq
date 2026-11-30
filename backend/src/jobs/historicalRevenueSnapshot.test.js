jest.mock('../config/supabase', () => ({
  supabase: { rpc: jest.fn() }
}));

const { supabase } = require('../config/supabase');
const { runHistoricalRevenueSnapshot } = require('./historicalRevenueSnapshot');

describe('historical revenue snapshot worker', () => {
  beforeEach(() => jest.clearAllMocks());

  test('delegates idempotent and locked insertion to the database function', async () => {
    supabase.rpc.mockResolvedValue({ data: 2, error: null });
    await expect(runHistoricalRevenueSnapshot('2026-11-29')).resolves.toEqual({ snapshotDate: '2026-11-29', inserted: 2 });
    expect(supabase.rpc).toHaveBeenCalledWith('create_revenue_snapshots_for_date', { p_snapshot_date: '2026-11-29' });
  });

  test('rejects malformed dates and surfaces database errors', async () => {
    await expect(runHistoricalRevenueSnapshot('yesterday')).rejects.toThrow('snapshotDate must be YYYY-MM-DD');
    supabase.rpc.mockResolvedValue({ data: null, error: new Error('database unavailable') });
    await expect(runHistoricalRevenueSnapshot('2026-11-29')).rejects.toThrow('database unavailable');
  });
});
