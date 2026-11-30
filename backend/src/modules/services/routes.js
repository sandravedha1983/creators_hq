const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../../middleware/auth');
const { requireVerified } = require('../../middleware/requireVerified');
const { supabase } = require('../../config/supabase');
const { createNotification } = require('../notifications/controllers');

router.get('/', async (req, res, next) => {
  try {
    const { category, search } = req.query;
    let query = supabase.from('creator_services').select('*').eq('status', 'published').order('created_at', { ascending: false });
    if (category) query = query.eq('category', category);
    if (search) query = query.or(`title.ilike.%${search}%,description.ilike.%${search}%`);
    const { data, error } = await query;
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (error) { next(error); }
});

router.use(authenticate);
router.get('/mine', authorize('creator'), async (req, res, next) => {
  try { const { data, error } = await req.supabase.from('creator_services').select('*').eq('creator_id', req.user.id).order('created_at', { ascending: false }); if (error) throw error; return res.json({ success: true, data: data || [] }); }
  catch (error) { next(error); }
});

router.post('/', authorize('creator'), requireVerified, async (req, res, next) => {
  try {
    const { title, description, category = 'other', price, currency = 'INR', turnaround_days = 7, status = 'draft' } = req.body || {};
    if (typeof title !== 'string' || title.trim().length < 3 || typeof description !== 'string' || description.trim().length < 10 || !Number.isFinite(Number(price)) || Number(price) <= 0 || !['draft', 'pending_review'].includes(status)) return res.status(400).json({ success: false, message: 'Valid title, description, price and status are required.' });
    const { data, error } = await req.supabase.from('creator_services').insert({ creator_id: req.user.id, title: title.trim(), description: description.trim(), category, price: Number(price), currency: String(currency).toUpperCase(), turnaround_days: Number(turnaround_days), status }).select().single();
    if (error) throw error;
    return res.status(201).json({ success: true, data });
  } catch (error) { next(error); }
});

router.get('/moderation/all', authorize('admin'), async (req, res, next) => { try { const { data, error } = await supabase.from('creator_services').select('*').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });
router.patch('/moderation/:id', authorize('admin'), async (req, res, next) => { try { const status = req.body?.status; if (!['published', 'rejected', 'paused'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid service moderation status.' }); const { data, error } = await supabase.from('creator_services').update({ status }).eq('id', req.params.id).eq('status', 'pending_review').select().single(); if (error) throw error; res.json({ success: true, data }); } catch (e) { next(e); } });

router.patch('/:id', authorize('creator'), requireVerified, async (req, res, next) => {
  try {
    const allowed = ['title', 'description', 'category', 'price', 'currency', 'turnaround_days', 'status'];
    const updates = Object.fromEntries(Object.entries(req.body || {}).filter(([key]) => allowed.includes(key)));
    if (updates.status === 'published') updates.status = 'pending_review';
    if (updates.status !== undefined && !['draft', 'pending_review', 'paused'].includes(updates.status)) return res.status(400).json({ success: false, message: 'Invalid service status.' });
    if (updates.price !== undefined && (!Number.isFinite(Number(updates.price)) || Number(updates.price) <= 0)) return res.status(400).json({ success: false, message: 'Price must be positive.' });
    const { data, error } = await req.supabase.from('creator_services').update(updates).eq('id', req.params.id).eq('creator_id', req.user.id).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, message: 'Service not found' });
    return res.json({ success: true, data });
  } catch (error) { next(error); }
});

router.get('/orders', async (req, res, next) => {
  try { const { data, error } = await req.supabase.from('service_orders').select('*').or(`buyer_id.eq.${req.user.id},creator_id.eq.${req.user.id}`).order('created_at', { ascending: false }); if (error) throw error; return res.json({ success: true, data: data || [] }); }
  catch (error) { next(error); }
});

router.post('/:id/orders', authorize('brand'), requireVerified, async (req, res, next) => {
  try {
    const { brief = '' } = req.body || {};
    const { data: service, error: serviceError } = await supabase.from('creator_services').select('*').eq('id', req.params.id).eq('status', 'published').maybeSingle();
    if (serviceError) throw serviceError;
    if (!service) return res.status(404).json({ success: false, message: 'Published service not found' });
    const { data: order, error } = await req.supabase.from('service_orders').insert({ service_id: service.id, buyer_id: req.user.id, creator_id: service.creator_id, amount: service.price, currency: service.currency, brief }).select().single();
    if (error) throw error;
    await createNotification(service.creator_id, 'New service order', `A brand ordered your service: ${service.title}.`, 'collaboration', '/services');
    return res.status(201).json({ success: true, data: order });
  } catch (error) { next(error); }
});

router.patch('/orders/:id/status', requireVerified, async (req, res, next) => {
  try {
    const { status } = req.body || {};
    if (!['accepted', 'in_progress', 'delivered', 'completed', 'cancelled', 'disputed'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid service order status.' });
    const { data: order, error: fetchError } = await req.supabase.from('service_orders').select('*').eq('id', req.params.id).maybeSingle();
    if (fetchError) throw fetchError;
    if (!order) return res.status(404).json({ success: false, message: 'Service order not found' });
    if (req.user.id !== order.creator_id && req.user.id !== order.buyer_id && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Not authorized' });
    if (req.user.id === order.buyer_id && !['completed', 'cancelled', 'disputed'].includes(status) && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Only the creator can advance fulfilment.' });
    const { data, error } = await req.supabase.from('service_orders').update({ status }).eq('id', order.id).eq('status', order.status).select().single();
    if (error) throw error;
    if (status === 'completed') await supabase.from('creator_earnings').update({ status: 'available' }).eq('source_type', 'service_order').eq('source_id', order.id).eq('status', 'reserved');
    const target = req.user.id === order.creator_id ? order.buyer_id : order.creator_id;
    await createNotification(target, 'Service order updated', `Your service order is now ${status.replace('_', ' ')}.`, 'collaboration', '/services');
    return res.json({ success: true, data });
  } catch (error) { next(error); }
});

module.exports = router;
