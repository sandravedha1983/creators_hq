const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { requireOnboarded } = require('../../middleware/requireOnboarded');

const router = express.Router();
router.use(authenticate);
router.use(requireOnboarded);

router.get('/', async (req, res, next) => {
  try {
    const { status, search } = req.query;
    let query = req.supabase
      .from('leads')
      .select('*')
      .eq('user_id', req.user.id);

    if (status && status !== 'all') query = query.eq('status', status);
    if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%,company.ilike.%${search}%`);

    const { data: leads, error } = await query.order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data: leads || [] });
  } catch (error) {
    return next(error);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { name, email, phone, company, status, value, notes, source } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Lead name is required' });

    const { data: lead, error } = await req.supabase
      .from('leads')
      .insert({
        user_id: req.user.id,
        name,
        email: email || '',
        phone: phone || '',
        company: company || '',
        status: status || 'Warm',
        value: value || '',
        notes: notes || '',
        source: source || 'manual'
      })
      .select()
      .single();
    if (error) throw error;
    return res.status(201).json({ success: true, data: lead });
  } catch (error) {
    return next(error);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const allowed = ['name', 'email', 'phone', 'company', 'status', 'value', 'notes', 'source'];
    const updates = {};
    for (const field of allowed) {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    }

    const { data: lead, error } = await req.supabase
      .from('leads')
      .update(updates)
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
    return res.json({ success: true, data: lead });
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const { data: lead, error } = await req.supabase
      .from('leads')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
    return res.json({ success: true, message: 'Lead deleted' });
  } catch (error) {
    return next(error);
  }
});

router.get('/:id/notes', async (req, res, next) => { try { const { data, error } = await req.supabase.from('lead_notes').select('*').eq('lead_id', req.params.id).eq('user_id', req.user.id).order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });
router.post('/:id/notes', async (req, res, next) => { try { if (!String(req.body?.note || '').trim()) return res.status(400).json({ success: false, message: 'Note is required.' }); const { data, error } = await req.supabase.from('lead_notes').insert({ lead_id: req.params.id, user_id: req.user.id, note: String(req.body.note).trim().slice(0, 5000) }).select().single(); if (error) throw error; res.status(201).json({ success: true, data }); } catch (e) { next(e); } });
router.get('/:id/followups', async (req, res, next) => { try { const { data, error } = await req.supabase.from('lead_followups').select('*').eq('lead_id', req.params.id).eq('user_id', req.user.id).order('due_at', { ascending: true }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });
router.post('/:id/followups', async (req, res, next) => { try { const dueAt = new Date(req.body?.dueAt); if (Number.isNaN(dueAt.valueOf())) return res.status(400).json({ success: false, message: 'A valid dueAt is required.' }); const { data, error } = await req.supabase.from('lead_followups').insert({ lead_id: req.params.id, user_id: req.user.id, due_at: dueAt.toISOString(), note: String(req.body?.note || '').slice(0, 2000) }).select().single(); if (error) throw error; res.status(201).json({ success: true, data }); } catch (e) { next(e); } });
router.patch('/:id/followups/:followupId', async (req, res, next) => { try { const status = req.body?.status; if (!['open','completed','cancelled'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid follow-up status.' }); const { data, error } = await req.supabase.from('lead_followups').update({ status }).eq('id', req.params.followupId).eq('lead_id', req.params.id).eq('user_id', req.user.id).select().maybeSingle(); if (error) throw error; if (!data) return res.status(404).json({ success: false, message: 'Follow-up not found.' }); res.json({ success: true, data }); } catch (e) { next(e); } });

module.exports = router;
