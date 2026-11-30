const { createSubscription, cancelSubscription } = require('./gateway');

describe('sandbox subscription lifecycle', () => {
  const oldProvider = process.env.PAYMENT_PROVIDER;
  const oldEnv = process.env.NODE_ENV;
  beforeAll(() => { process.env.PAYMENT_PROVIDER = 'mock'; process.env.NODE_ENV = 'test'; });
  afterAll(() => { process.env.PAYMENT_PROVIDER = oldProvider; process.env.NODE_ENV = oldEnv; });
  test('creates and cancels a mock subscription without live credentials', async () => {
    const subscription = await createSubscription({ userId: 'user-1', plan: 'pro' });
    expect(subscription.status).toBe('active');
    expect((await cancelSubscription(subscription.id)).status).toBe('cancelled');
  });
});
