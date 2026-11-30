const crypto = require('crypto');

// The mock gateway is deliberately server-side and disabled in production. It
// is useful for disposable environments and tests without pretending a browser
// confirmation is a settlement signal.
const useMock = () => process.env.PAYMENT_PROVIDER === 'mock' && process.env.NODE_ENV !== 'production';

async function createPayment({ amount, currency, metadata, idempotencyKey }) {
  if (useMock()) {
    const seed = `${idempotencyKey || crypto.randomUUID()}:${amount}:${currency}`;
    return { id: `mock_pi_${crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24)}`, client_secret: null, status: 'requires_payment_method', metadata, provider: 'mock' };
  }
  if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes('your_')) throw new Error('Payments are not configured.');
  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  const intent = await stripe.paymentIntents.create({ amount: Math.round(Number(amount) * 100), currency: currency.toLowerCase(), metadata }, idempotencyKey ? { idempotencyKey } : undefined);
  return { ...intent, provider: 'stripe' };
}

async function retrievePayment(id) {
  if (useMock() && id.startsWith('mock_pi_')) return { id, status: 'succeeded', metadata: {} };
  if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes('your_')) throw new Error('Payments are not configured.');
  return require('stripe')(process.env.STRIPE_SECRET_KEY).paymentIntents.retrieve(id);
}

async function refundPayment({ paymentId, amount, currency, metadata }) {
  if (useMock() && paymentId.startsWith('mock_pi_')) return { id: `mock_re_${paymentId.slice(-16)}`, status: 'succeeded', amount: Math.round(Number(amount) * 100), currency: currency.toLowerCase(), metadata };
  if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes('your_')) throw new Error('Refund provider is not configured.');
  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  return stripe.refunds.create({ payment_intent: paymentId, amount: Math.round(Number(amount) * 100), metadata });
}

async function createPayout({ payoutId, amount, currency, metadata }) {
  if (useMock()) return { id: `mock_po_${payoutId}`, status: 'paid', amount: Math.round(Number(amount) * 100), currency: currency.toLowerCase(), metadata };
  throw new Error('Payout provider is not configured. Live payouts remain disabled.');
}

async function createSubscription({ userId, plan }) {
  if (useMock()) return { id: `mock_sub_${crypto.randomUUID()}`, status: 'active', plan, metadata: { userId } };
  throw new Error('Subscription provider is not configured. Live billing remains disabled.');
}

async function cancelSubscription(providerSubscriptionId) {
  if (useMock() && providerSubscriptionId.startsWith('mock_sub_')) return { id: providerSubscriptionId, status: 'cancelled' };
  throw new Error('Subscription provider is not configured.');
}

module.exports = { createPayment, retrievePayment, refundPayment, createPayout, createSubscription, cancelSubscription, useMock };
