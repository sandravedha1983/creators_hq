jest.mock('../../config/supabase', () => ({ supabase: {} }));

describe('billing payment safety guards', () => {
  let controllers;

  beforeEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    jest.resetModules();
    controllers = require('./controllers');
  });

  const response = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
  });

  test('rejects invalid payment amounts before provider access', async () => {
    const res = response();
    await controllers.createPaymentIntent({ body: { amount: 0 }, get: jest.fn() }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });

  test('does not simulate checkout when the provider is not configured', async () => {
    const res = response();
    await controllers.createPaymentIntent({ body: { amount: 499, plan: 'pro' }, get: jest.fn() }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Payments are not configured.' }));
  });

  test('rejects unsigned webhooks when provider verification is unavailable', async () => {
    const res = response();
    await controllers.handleWebhook({ body: Buffer.from('{}'), get: jest.fn() }, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });
});
