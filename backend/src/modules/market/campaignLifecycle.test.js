const marketRouter = require('./routes');

describe('campaign moderation input rules', () => {
  test('rejects incomplete campaigns', () => {
    expect(marketRouter.validateCampaignInput({ title: 'x', description: '', budget: '' }).length).toBeGreaterThan(0);
  });

  test('rejects a deadline in the past', () => {
    const errors = marketRouter.validateCampaignInput({ title: 'Valid title', description: 'A useful brief', budget: '1000', deadline: '2020-01-01' });
    expect(errors).toContain('deadline must be in the future');
  });

  test('accepts a complete future-dated campaign', () => {
    expect(marketRouter.validateCampaignInput({ title: 'Valid title', description: 'A useful brief', budget: '1000', deadline: '2099-01-01' })).toEqual([]);
  });
});
