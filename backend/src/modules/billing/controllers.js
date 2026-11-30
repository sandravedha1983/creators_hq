const { supabase } = require('../../config/supabase');
const gateway = require('./gateway');

let stripe = null;
if (process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes('your_')) {
  stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
}

const validMoney = value => Number.isFinite(Number(value)) && Number(value) > 0;
const providerConfigured = () => Boolean(stripe && process.env.STRIPE_WEBHOOK_SECRET);
const configuredTaxRate = jurisdiction => { try { const rates = JSON.parse(process.env.CREATORSHQ_TAX_RATES_JSON || '{}'); const rate = Number(rates[String(jurisdiction || '').toUpperCase()] || 0); return Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : 0; } catch { return 0; } };

const createPaymentIntent = async (req, res, next) => {
  try {
    let { amount, currency = 'inr', plan = 'pro', purpose = 'subscription', resourceType = null, resourceId = null, taxJurisdiction = null } = req.body || {};
    const idempotencyKey = req.get('Idempotency-Key');
    if (purpose === 'subscription' && plan !== 'pro') return res.status(400).json({ success: false, message: 'Unsupported subscription plan.' });
    if (resourceType && resourceId) {
      const table = resourceType === 'product_order' ? 'product_orders' : resourceType === 'service_order' ? 'service_orders' : null;
      if (!table) return res.status(400).json({ success: false, message: 'Unsupported payment resource.' });
      const { data: resource, error: resourceError } = await req.supabase.from(table).select('amount,currency,buyer_id,status').eq('id', resourceId).maybeSingle();
      if (resourceError) throw resourceError;
      if (!resource || resource.buyer_id !== req.user.id || !['payment_pending', 'requested'].includes(resource.status)) return res.status(403).json({ success: false, message: 'Payment resource is not payable by this account.' });
      amount = resource.amount; currency = resource.currency;
    }
    if (!validMoney(amount)) return res.status(400).json({ success: false, message: 'Invalid payment amount' });
    const subtotalAmount = Number(amount);
    const taxRate = configuredTaxRate(taxJurisdiction);
    const taxAmount = Number((subtotalAmount * taxRate).toFixed(2));
    amount = Number((subtotalAmount + taxAmount).toFixed(2));
    if (!stripe && !gateway.useMock()) return res.status(503).json({ success: false, message: 'Payments are not configured.' });
    if (idempotencyKey && !/^[\w:.\-]{8,128}$/.test(idempotencyKey)) return res.status(400).json({ success: false, message: 'Invalid Idempotency-Key.' });

    if (idempotencyKey) {
      const { data: existing } = await supabase.from('payment_records').select('*').eq('user_id', req.user.id).eq('idempotency_key', idempotencyKey).maybeSingle();
      if (existing) return res.json({ success: true, data: existing, reused: true });
    }
    const paymentIntent = await gateway.createPayment({ amount, currency, idempotencyKey, metadata: { userId: req.user.id, plan, purpose, resourceType, resourceId, taxJurisdiction, taxRate, subtotalAmount, taxAmount } });
    const { data: payment, error } = await supabase.from('payment_records').insert({
      user_id: req.user.id, provider_payment_id: paymentIntent.id, idempotency_key: idempotencyKey || null,
      amount: Number(amount), currency: currency.toUpperCase(), plan: purpose === 'subscription' ? plan : null, purpose, resource_type: resourceType, resource_id: resourceId, status: 'pending', provider_metadata: { provider: paymentIntent.provider || 'stripe', taxJurisdiction, taxRate, subtotalAmount, taxAmount }
    }).select().single();
    if (error) throw error;
    return res.status(201).json({ success: true, clientSecret: paymentIntent.client_secret, paymentIntentId: paymentIntent.id, tax: { jurisdiction: taxJurisdiction, rate: taxRate, subtotal: subtotalAmount, amount: taxAmount }, data: payment });
  } catch (error) { return next(error); }
};

// Compatibility endpoint: it verifies with Stripe, but final truth remains the
// provider webhook (or a server-side retrieval of a succeeded intent).
const processPayment = async (req, res, next) => {
  try {
    const { paymentToken } = req.body || {};
    if ((!stripe && !gateway.useMock()) || typeof paymentToken !== 'string' || (!paymentToken.startsWith('pi_') && !paymentToken.startsWith('mock_pi_'))) return res.status(503).json({ success: false, message: 'A verified payment authorization is required.' });
    const intent = await gateway.retrievePayment(paymentToken);
    const { data: paymentRecord } = await supabase.from('payment_records').select('*').eq('provider_payment_id', paymentToken).maybeSingle();
    if (!paymentRecord || paymentRecord.user_id !== req.user.id) return res.status(403).json({ success: false, message: 'Payment does not belong to this account.' });
    if (intent.status !== 'succeeded') return res.status(202).json({ success: false, status: intent.status, message: 'Payment is not settled yet; awaiting provider confirmation.' });
    await applyPaymentIntentSucceeded({ ...intent, metadata: { ...(paymentRecord.provider_metadata || {}), ...(intent.metadata || {}), userId: paymentRecord.user_id, purpose: paymentRecord.purpose, resourceType: paymentRecord.resource_type, resourceId: paymentRecord.resource_id } });
    return res.json({ success: true, status: 'succeeded' });
  } catch (error) { return next(error); }
};

async function applyPaymentIntentSucceeded(intent) {
  const userId = intent.metadata?.userId;
  if (!userId) throw new Error('Payment intent is missing the owning user.');
  const { data: payment, error } = await supabase.from('payment_records').upsert({
    user_id: userId, provider: 'stripe', provider_payment_id: intent.id, amount: Number(intent.amount) / 100,
    currency: String(intent.currency).toUpperCase(), plan: intent.metadata?.plan || null, purpose: intent.metadata?.purpose || 'subscription',
    status: 'succeeded', resource_type: intent.metadata?.resourceType || null, resource_id: intent.metadata?.resourceId || null, provider_metadata: { payment_intent_status: intent.status, provider: intent.provider || 'stripe' }
  }, { onConflict: 'provider,provider_payment_id' }).select().single();
  if (error) throw error;
  if (payment.plan === 'pro') {
    const { error: profileError } = await supabase.from('profiles').update({ plan: 'pro' }).eq('id', userId);
    if (profileError) throw profileError;
  }
  if (payment.resource_type === 'product_order' && payment.resource_id) {
    await supabase.from('product_orders').update({ status: 'paid', payment_id: payment.id }).eq('id', payment.resource_id).eq('status', 'payment_pending');
    const { data: order } = await supabase.from('product_orders').select('creator_id,amount,currency').eq('id', payment.resource_id).maybeSingle();
    if (order) await supabase.from('creator_earnings').upsert({ creator_id: order.creator_id, payment_id: payment.id, source_type: 'product_order', source_id: payment.resource_id, gross_amount: order.amount, platform_fee: 0, net_amount: order.amount, currency: order.currency, status: 'reserved' }, { onConflict: 'source_type,source_id' });
  }
  if (payment.resource_type === 'service_order' && payment.resource_id) {
    await supabase.from('service_orders').update({ status: 'accepted' }).eq('id', payment.resource_id).eq('status', 'requested');
    const { data: order } = await supabase.from('service_orders').select('creator_id,amount,currency').eq('id', payment.resource_id).maybeSingle();
    if (order) await supabase.from('creator_earnings').upsert({ creator_id: order.creator_id, payment_id: payment.id, source_type: 'service_order', source_id: payment.resource_id, gross_amount: order.amount, platform_fee: 0, net_amount: order.amount, currency: order.currency, status: 'reserved' }, { onConflict: 'source_type,source_id' });
  }
  if (payment.resource_type === 'collaboration_milestone' && payment.resource_id) {
    const { data: milestone } = await supabase.from('collaboration_payment_milestones').select('amount,currency,agreement_id,agreement:agreement_id(creator_id)').eq('id', payment.resource_id).maybeSingle();
    if (milestone) {
      await supabase.from('collaboration_payment_milestones').update({ status: 'released', released_at: new Date().toISOString() }).eq('id', payment.resource_id).eq('status', 'release_requested');
      await supabase.from('creator_earnings').upsert({ creator_id: milestone.agreement.creator_id, payment_id: payment.id, source_type: 'collaboration', source_id: payment.resource_id, gross_amount: milestone.amount, platform_fee: 0, net_amount: milestone.amount, currency: milestone.currency, status: 'available' }, { onConflict: 'source_type,source_id' });
      await supabase.from('collaboration_payment_events').insert({ milestone_id: payment.resource_id, event_type: 'released', details: { paymentId: payment.id } });
    }
  }
  const invoiceNumber = `CHQ-${payment.id.slice(0, 8).toUpperCase()}`;
  const taxRate = Number(intent.metadata?.taxRate || 0); const subtotalAmount = Number(intent.metadata?.subtotalAmount || payment.amount); const taxAmount = Number(intent.metadata?.taxAmount || 0);
  await supabase.from('tax_breakdowns').upsert({ payment_id: payment.id, jurisdiction: intent.metadata?.taxJurisdiction || 'UNCONFIGURED', tax_name: taxRate ? 'configured_sales_tax' : 'not_configured', rate: taxRate, taxable_amount: subtotalAmount, tax_amount: taxAmount }, { onConflict: 'payment_id' });
  await supabase.from('invoices').upsert({ payment_id: payment.id, user_id: userId, invoice_number: invoiceNumber, amount: payment.amount, subtotal_amount: subtotalAmount, tax_amount: taxAmount, tax_jurisdiction: intent.metadata?.taxJurisdiction || null, currency: payment.currency, status: 'paid' }, { onConflict: 'invoice_number' });
  return payment;
}

async function applySubscriptionEvent(subscription, eventType) {
  const providerId = subscription.id;
  const userId = subscription.metadata?.userId;
  const statusMap = { 'customer.subscription.created': 'active', 'customer.subscription.updated': subscription.status || 'active', 'customer.subscription.deleted': 'cancelled' };
  const status = statusMap[eventType] || subscription.status || 'incomplete';
  const { data: existing } = await supabase.from('subscriptions').select('id,user_id,plan').eq('provider_subscription_id', providerId).maybeSingle();
  const owner = existing?.user_id || userId;
  if (!owner) throw new Error('Subscription webhook missing account owner.');
  const { data: record, error } = await supabase.from('subscriptions').upsert({ user_id: owner, provider: 'stripe', provider_subscription_id: providerId, plan: subscription.metadata?.plan || existing?.plan || 'pro', status, current_period_start: subscription.current_period_start ? new Date(subscription.current_period_start * 1000).toISOString() : null, current_period_end: subscription.current_period_end ? new Date(subscription.current_period_end * 1000).toISOString() : null, cancel_at_period_end: Boolean(subscription.cancel_at_period_end), provider_metadata: { eventType } }, { onConflict: 'provider_subscription_id' }).select().single();
  if (error) throw error;
  await supabase.from('profiles').update({ plan: status === 'active' || status === 'trialing' ? record.plan : 'free' }).eq('id', owner);
  return record;
}

async function handleWebhook(req, res) {
  if (!providerConfigured()) return res.status(503).json({ success: false, message: 'Payment webhooks are not configured.' });
  const signature = req.get('stripe-signature');
  if (!signature || !Buffer.isBuffer(req.body)) return res.status(400).json({ success: false, message: 'A signed raw webhook body is required.' });
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, signature, process.env.STRIPE_WEBHOOK_SECRET); } catch { return res.status(400).json({ success: false, message: 'Invalid webhook signature.' }); }

  const { data: claimed, error: claimError } = await supabase.from('payment_webhook_events').insert({ provider: 'stripe', provider_event_id: event.id, event_type: event.type, payload: event }).select().maybeSingle();
  if (claimError && claimError.code === '23505') return res.json({ received: true, duplicate: true });
  if (claimError || !claimed) return res.status(500).json({ success: false, message: 'Unable to record webhook event.' });
  try {
    if (event.type === 'payment_intent.succeeded') await applyPaymentIntentSucceeded(event.data.object);
    if (event.type === 'payment_intent.payment_failed' || event.type === 'payment_intent.canceled') {
      const intent = event.data.object;
      await supabase.from('payment_records').update({ status: event.type.endsWith('canceled') ? 'cancelled' : 'failed', failure_code: intent.last_payment_error?.code || null, failure_message: intent.last_payment_error?.message || null }).eq('provider_payment_id', intent.id);
      const failedPayment = (await supabase.from('payment_records').select('id').eq('provider_payment_id', intent.id).maybeSingle()).data;
      if (failedPayment) await supabase.from('collaboration_payment_milestones').update({ status: 'failed' }).eq('payment_id', failedPayment.id).in('status', ['release_requested']);
    }
    if (event.type === 'refund.succeeded' || event.type === 'refund.failed') {
      const refund = event.data.object;
      await supabase.from('payment_refunds').update({ status: event.type === 'refund.succeeded' ? 'succeeded' : 'failed', provider_metadata: { provider_status: refund.status } }).eq('provider_refund_id', refund.id);
    }
    if (event.type.startsWith('customer.subscription.')) await applySubscriptionEvent(event.data.object, event.type);
    await supabase.from('payment_webhook_events').update({ processed_at: new Date().toISOString() }).eq('id', claimed.id);
    return res.json({ received: true });
  } catch (error) {
    await supabase.from('payment_webhook_events').update({ processing_error: 'Webhook processing failed.' }).eq('id', claimed.id);
    console.error('[PAYMENT WEBHOOK ERROR]', error.message || error);
    return res.status(500).json({ success: false, message: 'Webhook processing failed.' });
  }
}

const getHistory = async (req, res, next) => {
  try {
    const { data, error } = await req.supabase.from('transactions').select('*').or(`sender_id.eq.${req.user.id},recipient_id.eq.${req.user.id}`).order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (error) { return next(error); }
};

const getPaymentRecords = async (req, res, next) => {
  try {
    const { data, error } = await req.supabase.from('payment_records').select('id,provider_payment_id,amount,currency,purpose,plan,status,failure_code,created_at,updated_at').eq('user_id', req.user.id).order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (error) { return next(error); }
};

module.exports = { processPayment, createPaymentIntent, getHistory, getPaymentRecords, handleWebhook, applyPaymentIntentSucceeded, applySubscriptionEvent };
