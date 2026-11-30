const express = require('express');
const crypto = require('crypto');
const { authenticate, authorize } = require('../../middleware/auth');
const { requireOnboarded } = require('../../middleware/requireOnboarded');
const { supabase } = require('../../config/supabase');
const gateway = require('../billing/gateway');
const { createInvoicePdf } = require('../../utils/invoicePdf');

const router = express.Router();
const money = value => Number.isFinite(Number(value)) && Number(value) > 0;

router.use(authenticate);
router.use(requireOnboarded);

router.post('/refunds', async (req, res, next) => {
  try {
    const { paymentId, amount, reason = '' } = req.body || {};
    const { data: payment, error } = await req.supabase.from('payment_records').select('*').eq('id', paymentId).eq('user_id', req.user.id).maybeSingle();
    if (error) throw error;
    if (!payment || payment.status !== 'succeeded') return res.status(409).json({ success: false, message: 'Only settled payments can be refunded.' });
    const { data: existing } = await req.supabase.from('payment_refunds').select('id').eq('payment_id', payment.id).in('status', ['requested', 'processing', 'succeeded']).maybeSingle();
    if (existing) return res.status(409).json({ success: false, message: 'A refund is already active for this payment.' });
    const requestedAmount = amount === undefined ? Number(payment.amount) : Number(amount);
    if (!money(requestedAmount) || requestedAmount > Number(payment.amount)) return res.status(400).json({ success: false, message: 'Refund amount is invalid.' });
    const { data, error: insertError } = await req.supabase.from('payment_refunds').insert({ payment_id: payment.id, requested_by: req.user.id, amount: requestedAmount, currency: payment.currency, reason: String(reason).slice(0, 1000), status: 'requested' }).select().single();
    if (insertError) { if (insertError.code === '23505') return res.status(409).json({ success: false, message: 'A refund is already active for this payment.' }); throw insertError; }
    res.status(201).json({ success: true, data });
  } catch (e) { next(e); }
});

router.get('/refunds', async (req, res, next) => { try { const { data, error } = await req.supabase.from('payment_refunds').select('*').eq('requested_by', req.user.id).order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });

router.post('/cancellations', async (req, res, next) => {
  try {
    const { resourceType, resourceId, reason = '' } = req.body || {};
    const table = resourceType === 'product_order' ? 'product_orders' : resourceType === 'service_order' ? 'service_orders' : null;
    if (!table) return res.status(400).json({ success: false, message: 'Unsupported cancellation resource.' });
    const { data: order, error } = await req.supabase.from(table).select('*').eq('id', resourceId).maybeSingle(); if (error) throw error;
    if (!order || order.buyer_id !== req.user.id) return res.status(403).json({ success: false, message: 'Only the buyer can request cancellation.' });
    const eligible = resourceType === 'product_order' ? ['payment_pending', 'paid'] : ['requested', 'accepted', 'in_progress'];
    if (!eligible.includes(order.status)) return res.status(409).json({ success: false, message: 'This order is no longer eligible for cancellation.' });
    const { data: updated, error: updateError } = await req.supabase.from(table).update({ status: 'cancelled' }).eq('id', order.id).eq('status', order.status).select().single(); if (updateError) throw updateError;
    let refund = null;
    if (order.payment_id) {
      const { data: refundData, error: refundError } = await req.supabase.from('payment_refunds').insert({ payment_id: order.payment_id, requested_by: req.user.id, amount: order.amount, currency: order.currency, reason: String(reason || 'Order cancellation').slice(0, 1000), status: 'requested' }).select().single();
      if (refundError && refundError.code !== '23505') throw refundError;
      refund = refundData || null;
    }
    res.json({ success: true, data: { order: updated, refund } });
  } catch (e) { next(e); }
});

router.get('/payouts/balance', authorize('creator'), async (req, res, next) => {
  try {
    const { data: earnings, error } = await req.supabase.from('creator_earnings').select('amount:net_amount,status,currency').eq('creator_id', req.user.id).in('status', ['available', 'requested', 'reserved']);
    if (error) throw error;
    const available = (earnings || []).filter(e => e.status === 'available').reduce((sum, e) => sum + Number(e.amount), 0);
    const pending = (earnings || []).filter(e => ['requested', 'reserved'].includes(e.status)).reduce((sum, e) => sum + Number(e.amount), 0);
    res.json({ success: true, data: { available, pending, currency: earnings?.[0]?.currency || 'INR' } });
  } catch (e) { next(e); }
});

router.post('/payouts', authorize('creator'), async (req, res, next) => {
  try {
    const requested = Number(req.body?.amount);
    if (!money(requested)) return res.status(400).json({ success: false, message: 'A positive payout amount is required.' });
    const { data: profile } = await req.supabase.from('profiles').select('id').eq('id', req.user.id).maybeSingle();
    const { data: currencyRow } = await req.supabase.from('creator_earnings').select('currency').eq('creator_id', req.user.id).eq('status', 'available').limit(1).maybeSingle();
    const { data: payoutId, error } = await supabase.rpc('create_payout_request_atomic', { p_creator_id: profile.id, p_amount: requested, p_currency: currencyRow?.currency || 'INR' });
    if (error) { if (error.message?.includes('already pending')) return res.status(409).json({ success: false, message: 'A payout is already pending for this creator.' }); if (error.message?.includes('exceeds available')) return res.status(409).json({ success: false, message: 'Payout exceeds available balance.' }); throw error; }
    const { data: payout, error: fetchError } = await supabase.from('payout_records').select('*').eq('id', payoutId).single(); if (fetchError) throw fetchError;
    res.status(201).json({ success: true, data: payout });
  } catch (e) { next(e); }
});

router.get('/payouts', authorize('creator'), async (req, res, next) => { try { const { data, error } = await req.supabase.from('payout_records').select('*').eq('creator_id', req.user.id).order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });

router.post('/affiliates/conversions', authorize('brand'), async (req, res, next) => {
  try {
    const { referralCode, externalConversionId, saleAmount } = req.body || {};
    if (!referralCode || !externalConversionId || !money(saleAmount)) return res.status(400).json({ success: false, message: 'Referral, conversion and sale details are required.' });
    const { data: referral, error } = await req.supabase.from('affiliate_referrals').select('id,creator_id,opportunity_id').eq('referral_code', referralCode).maybeSingle(); if (error) throw error;
    if (!referral) return res.status(404).json({ success: false, message: 'Referral not found.' });
    const { data: opportunity, error: opportunityError } = await req.supabase.from('affiliate_opportunities').select('brand_id,commission_type,commission_value,currency,status').eq('id', referral.opportunity_id).eq('brand_id', req.user.id).maybeSingle(); if (opportunityError) throw opportunityError;
    if (!opportunity || opportunity.status !== 'approved') return res.status(403).json({ success: false, message: 'Conversion is not attributable to this brand opportunity.' });
    const commission = opportunity.commission_type === 'percentage' ? Number(saleAmount) * Number(opportunity.commission_value) / 100 : Number(opportunity.commission_value);
    const { data: conversion, error: conversionError } = await req.supabase.from('affiliate_conversions').insert({ referral_id: referral.id, opportunity_id: referral.opportunity_id, creator_id: referral.creator_id, brand_id: req.user.id, external_conversion_id: String(externalConversionId), sale_amount: Number(saleAmount), commission_amount: commission, currency: opportunity.currency, status: 'verified', verified_by: req.user.id, verified_at: new Date().toISOString() }).select().single();
    if (conversionError) { if (conversionError.code === '23505') return res.status(409).json({ success: false, message: 'This conversion was already attributed.' }); throw conversionError; }
    const { error: counterError } = await supabase.rpc('increment_affiliate_conversion', { referral_id: referral.id, commission });
    if (counterError) throw counterError;
    await req.supabase.from('creator_earnings').insert({ creator_id: referral.creator_id, source_type: 'affiliate_conversion', source_id: conversion.id, gross_amount: commission, net_amount: commission, currency: opportunity.currency, status: 'available' });
    res.status(201).json({ success: true, data: conversion });
  } catch (e) { next(e); }
});

router.get('/affiliates/report', async (req, res, next) => { try { const { data, error } = await req.supabase.from('affiliate_conversions').select('*').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });
router.post('/affiliates/conversions/:id/reverse', async (req, res, next) => { try { const { data: conversion, error } = await supabase.from('affiliate_conversions').select('*').eq('id', req.params.id).maybeSingle(); if (error) throw error; if (!conversion || (req.user.role !== 'admin' && conversion.brand_id !== req.user.id)) return res.status(404).json({ success: false, message: 'Conversion not found.' }); if (conversion.status !== 'verified') return res.status(409).json({ success: false, message: 'Only verified conversions can be reversed.' }); const { data: event, error: eventError } = await supabase.from('affiliate_commission_events').insert({ conversion_id: conversion.id, event_type: req.body?.eventType || 'reversed', amount: conversion.commission_amount, reason: String(req.body?.reason || 'Conversion reversed').slice(0, 1000), actor_id: req.user.id }).select().single(); if (eventError) { if (eventError.code === '23505') return res.status(409).json({ success: false, message: 'Conversion reversal already recorded.' }); throw eventError; } await supabase.from('affiliate_conversions').update({ status: 'reversed' }).eq('id', conversion.id).eq('status', 'verified'); await supabase.from('creator_earnings').update({ status: 'reversed' }).eq('source_type', 'affiliate_conversion').eq('source_id', conversion.id).eq('status', 'available'); await supabase.from('affiliate_referrals').update({ conversions: Math.max(0, Number((await supabase.from('affiliate_referrals').select('conversions').eq('id', conversion.referral_id).single()).data?.conversions || 0) - 1), commission_earned: 0 }).eq('id', conversion.referral_id); res.json({ success: true, data: event }); } catch (e) { next(e); } });

router.get('/products/orders/:id/download', async (req, res, next) => {
  try {
    const { data: order, error } = await supabase.from('product_orders').select('id,buyer_id,status,download_count,product_id').eq('id', req.params.id).eq('buyer_id', req.user.id).maybeSingle(); if (error) throw error;
    if (!order || !['paid', 'fulfilled'].includes(order.status)) return res.status(403).json({ success: false, message: 'A paid and fulfilled order is required.' });
    const { data: product, error: productError } = await supabase.from('digital_products').select('storage_path,max_downloads').eq('id', order.product_id).maybeSingle(); if (productError) throw productError;
    if (!product?.storage_path || order.download_count >= (product.max_downloads || 3)) return res.status(403).json({ success: false, message: 'Download limit reached or product file is unavailable.' });
    const allowed = /\.(pdf|zip|png|jpe?g|txt)$/i.test(product.storage_path); if (!allowed) return res.status(415).json({ success: false, message: 'Product file type is not allowed.' });
    const { data: signed, error: signedError } = await supabase.storage.from('digital_products').createSignedUrl(product.storage_path, 300); if (signedError) throw signedError;
    await supabase.from('product_orders').update({ download_count: order.download_count + 1 }).eq('id', order.id).eq('download_count', order.download_count);
    res.json({ success: true, data: { signedUrl: signed.signedUrl, expiresIn: 300 } });
  } catch (e) { next(e); }
});

router.post('/disputes', async (req, res, next) => { try { const { paymentId, resourceType, resourceId, reason, counterpartyId } = req.body || {}; if (!resourceType || !resourceId || typeof reason !== 'string' || reason.trim().length < 10) return res.status(400).json({ success: false, message: 'Dispute details are required.' }); const { data, error } = await req.supabase.from('disputes').insert({ payment_id: paymentId || null, opened_by: req.user.id, counterparty_id: counterpartyId || null, resource_type, resource_id: resourceId, reason: reason.trim() }).select().single(); if (error) throw error; await req.supabase.from('dispute_events').insert({ dispute_id: data.id, actor_id: req.user.id, action: 'opened', details: {} }); res.status(201).json({ success: true, data }); } catch (e) { next(e); } });
router.get('/disputes', async (req, res, next) => { try { const { data, error } = await req.supabase.from('disputes').select('*').or(`opened_by.eq.${req.user.id},counterparty_id.eq.${req.user.id}`).order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });
router.post('/disputes/:id/evidence', async (req, res, next) => { try { const { evidence } = req.body || {}; if (typeof evidence !== 'string' || evidence.trim().length < 10) return res.status(400).json({ success: false, message: 'Evidence is required.' }); const { data, error } = await req.supabase.from('dispute_evidence').insert({ dispute_id: req.params.id, submitted_by: req.user.id, evidence: evidence.trim().slice(0, 5000) }).select().single(); if (error) throw error; res.status(201).json({ success: true, data }); } catch (e) { next(e); } });

router.get('/invoices/:id/pdf', async (req, res, next) => { try { const { data: invoice, error } = await req.supabase.from('invoices').select('*').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle(); if (error) throw error; if (!invoice) return res.status(404).json({ success: false, message: 'Invoice not found.' }); const { data: payment, error: paymentError } = await req.supabase.from('payment_records').select('provider_payment_id,purpose,amount,currency').eq('id', invoice.payment_id).maybeSingle(); if (paymentError) throw paymentError; const pdf = createInvoicePdf({ invoice, payment }); res.type('application/pdf').set('Content-Disposition', `attachment; filename="${invoice.invoice_number}.pdf"`).send(pdf); } catch (e) { next(e); } });

router.get('/admin/refunds', authorize('admin'), async (req, res, next) => { try { const { data, error } = await supabase.from('payment_refunds').select('*,payment_records(*)').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });
router.patch('/admin/refunds/:id', authorize('admin'), async (req, res, next) => { try { const decision = req.body?.decision; if (!['approve','reject'].includes(decision)) return res.status(400).json({ success: false, message: 'Invalid refund decision.' }); const { data: refund } = await supabase.from('payment_refunds').select('*,payment_records(*)').eq('id', req.params.id).eq('status', 'requested').maybeSingle(); if (!refund) return res.status(404).json({ success: false, message: 'Pending refund not found.' }); if (decision === 'reject') { const { data, error } = await supabase.from('payment_refunds').update({ status: 'cancelled', decision_by: req.user.id, decision_at: new Date().toISOString() }).eq('id', refund.id).eq('status', 'requested').select().single(); if (error) throw error; return res.json({ success: true, data }); } const providerRefund = await gateway.refundPayment({ paymentId: refund.payment_records.provider_payment_id, amount: refund.amount, currency: refund.currency, metadata: { refundId: refund.id } }); const refundStatus = providerRefund.status === 'succeeded' ? 'succeeded' : 'processing'; const { data, error } = await supabase.from('payment_refunds').update({ status: refundStatus, provider_refund_id: providerRefund.id, decision_by: req.user.id, decision_at: new Date().toISOString(), provider_metadata: { provider_status: providerRefund.status } }).eq('id', refund.id).eq('status', 'requested').select().single(); if (error) throw error; if (refundStatus === 'succeeded') await supabase.from('payment_records').update({ status: Number(refund.amount) >= Number(refund.payment_records.amount) ? 'refunded' : 'partially_refunded' }).eq('id', refund.payment_id); res.json({ success: true, data }); } catch (e) { next(e); } });
router.get('/admin/payouts', authorize('admin'), async (req, res, next) => { try { const { data, error } = await supabase.from('payout_records').select('*').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });
router.patch('/admin/payouts/:id', authorize('admin'), async (req, res, next) => { try { const decision = req.body?.decision; const { data: payout } = await supabase.from('payout_records').select('*').eq('id', req.params.id).eq('status', 'pending').maybeSingle(); if (!payout) return res.status(404).json({ success: false, message: 'Pending payout not found.' }); const { data: allocations } = await supabase.from('payout_allocations').select('earning_id,amount').eq('payout_id', payout.id); if (decision === 'reject') { const { data, error } = await supabase.from('payout_records').update({ status: 'cancelled' }).eq('id', payout.id).eq('status', 'pending').select().single(); if (error) throw error; return res.json({ success: true, data }); } if (decision !== 'approve') return res.status(400).json({ success: false, message: 'Invalid payout decision.' }); const providerPayout = await gateway.createPayout({ payoutId: payout.id, amount: payout.amount, currency: payout.currency, metadata: { creatorId: payout.creator_id } }); const nextStatus = providerPayout.status === 'paid' ? 'paid' : 'processing'; const { data, error } = await supabase.from('payout_records').update({ status: nextStatus, provider_payout_id: providerPayout.id }).eq('id', payout.id).eq('status', 'pending').select().single(); if (error) throw error; await supabase.from('payout_settlements').insert({ payout_id: payout.id, creator_id: payout.creator_id, amount: payout.amount, currency: payout.currency, provider: gateway.useMock() ? 'mock' : 'stripe', provider_payout_id: providerPayout.id, status: providerPayout.status }); if (providerPayout.status === 'paid') for (const allocation of allocations || []) await supabase.from('creator_earnings').update({ status: 'paid' }).eq('id', allocation.earning_id).eq('status', 'available'); res.json({ success: true, data }); } catch (e) { next(e); } });
router.get('/admin/disputes', authorize('admin'), async (req, res, next) => { try { const { data, error } = await supabase.from('disputes').select('*').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });
router.patch('/admin/disputes/:id', authorize('admin'), async (req, res, next) => { try { const { status, resolution } = req.body || {}; if (!['under_review','resolved_refund','resolved_release','rejected','closed'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid dispute status.' }); const { data: dispute, error: disputeError } = await supabase.from('disputes').select('*').eq('id', req.params.id).maybeSingle(); if (disputeError) throw disputeError; if (!dispute) return res.status(404).json({ success: false, message: 'Dispute not found.' }); const { data, error } = await supabase.from('disputes').update({ status, resolution: String(resolution || '').slice(0, 2000), resolved_by: ['resolved_refund','resolved_release','rejected','closed'].includes(status) ? req.user.id : null, resolved_at: ['resolved_refund','resolved_release','rejected','closed'].includes(status) ? new Date().toISOString() : null }).eq('id', req.params.id).select().single(); if (error) throw error; if (status === 'resolved_refund' && dispute.payment_id) { const { data: payment } = await supabase.from('payment_records').select('user_id,amount,currency,status').eq('id', dispute.payment_id).maybeSingle(); const { data: activeRefund } = await supabase.from('payment_refunds').select('id').eq('payment_id', dispute.payment_id).in('status', ['requested','processing','succeeded']).maybeSingle(); if (payment?.status === 'succeeded' && !activeRefund) await supabase.from('payment_refunds').insert({ payment_id: dispute.payment_id, requested_by: payment.user_id, amount: payment.amount, currency: payment.currency, reason: `Dispute ${dispute.id} resolution`, status: 'requested' }); } await supabase.from('dispute_events').insert({ dispute_id: req.params.id, actor_id: req.user.id, action: `status_${status}`, details: { resolution } }); res.json({ success: true, data }); } catch (e) { next(e); } });

module.exports = router;
