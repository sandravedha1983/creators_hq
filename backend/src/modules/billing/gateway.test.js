const { createPayment, retrievePayment, refundPayment, createPayout, useMock } = require('./gateway');

describe('sandbox payment gateway', () => {
  const originalProvider = process.env.PAYMENT_PROVIDER;
  const originalNodeEnv = process.env.NODE_ENV;
  beforeEach(() => { process.env.PAYMENT_PROVIDER = 'mock'; process.env.NODE_ENV = 'test'; });
  afterAll(() => { process.env.PAYMENT_PROVIDER = originalProvider; process.env.NODE_ENV = originalNodeEnv; });

  test('creates deterministic idempotent mock intents without card data', async () => {
    expect(useMock()).toBe(true);
    const first = await createPayment({ amount: 25, currency: 'INR', idempotencyKey: 'test-key-1234', metadata: { userId: 'u1' } });
    const second = await createPayment({ amount: 25, currency: 'INR', idempotencyKey: 'test-key-1234', metadata: { userId: 'u1' } });
    expect(first.id).toBe(second.id);
    expect(first).not.toHaveProperty('card');
    expect((await retrievePayment(first.id)).status).toBe('succeeded');
  });

  test('never enables mock mode in production', () => {
    process.env.NODE_ENV = 'production';
    expect(useMock()).toBe(false);
  });

  test('mock refunds and payouts return provider statuses without credentials', async () => {
    process.env.NODE_ENV = 'test';
    const refund = await refundPayment({ paymentId: 'mock_pi_123', amount: 10, currency: 'INR', metadata: {} });
    const payout = await createPayout({ payoutId: 'payout-1', amount: 10, currency: 'INR', metadata: {} });
    expect(refund.status).toBe('succeeded');
    expect(payout.status).toBe('paid');
  });
});
