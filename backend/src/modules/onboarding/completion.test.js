const { completionFor } = require('./completion');

describe('profile-derived onboarding completion', () => {
  test('recognizes a complete brand profile from persisted fields', () => {
    const result = completionFor('brand', { name: 'Brand owner' }, {
      company_name: 'NovaNest Technologies', industry: 'Technology', location: 'Bengaluru',
      description: 'A technology company', objectives: 'Creator partnerships', budget: '50000'
    });
    expect(result.isOnboarded).toBe(true);
    expect(result.checks).toEqual({ profile: true, brand_profile: true });
  });

  test('does not treat a missing required brand value as onboarded', () => {
    const result = completionFor('brand', { name: 'Brand owner' }, { company_name: 'NovaNest Technologies' });
    expect(result.isOnboarded).toBe(false);
  });
});
