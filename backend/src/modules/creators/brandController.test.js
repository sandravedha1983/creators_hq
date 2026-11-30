jest.mock('../../config/supabase', () => ({ supabase: {} }));
jest.mock('../onboarding/completion', () => ({ syncOnboarding: jest.fn().mockResolvedValue({ isOnboarded: false }) }));

const { updateMyBrandProfile, serializeBrandProfile } = require('./brandController');

const chain = result => ({
  upsert: jest.fn().mockReturnValue({
    select: jest.fn().mockReturnValue({ single: jest.fn().mockResolvedValue(result) })
  })
});

describe('brand profile contract', () => {
  test('maps companyName to company_name without writing omitted fields', async () => {
    const upsertResult = { data: { user_id: 'brand-1', company_name: 'NovaNest Technologies' }, error: null };
    const from = jest.fn().mockReturnValue(chain(upsertResult));
    const req = { user: { id: 'brand-1', role: 'brand' }, body: { companyName: 'NovaNest Technologies' }, supabase: { from } };
    const res = { json: jest.fn() };
    const next = jest.fn();
    await updateMyBrandProfile(req, res, next);
    expect(from).toHaveBeenCalledWith('brand_profiles');
    expect(from.mock.results[0].value.upsert).toHaveBeenCalledWith({ user_id: 'brand-1', company_name: 'NovaNest Technologies' }, { onConflict: 'user_id' });
    expect(res.json.mock.calls[0][0].data.companyName).toBe('NovaNest Technologies');
    expect(next).not.toHaveBeenCalled();
  });

  test('serializes persisted snake_case values on reload', () => {
    expect(serializeBrandProfile({ company_name: 'NovaNest Technologies' }).companyName).toBe('NovaNest Technologies');
  });
});
