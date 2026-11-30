const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { supabase } = require('../../config/supabase');
const { requiredFor, syncOnboarding } = require('./completion');
const router = express.Router();

router.use(authenticate);
router.get('/', async (req, res, next) => { try { const { data: steps, error } = await req.supabase.from('onboarding_steps').select('*').eq('user_id', req.user.id); if (error) throw error; const status = req.user.role === 'admin' ? { isOnboarded: true, checks: {} } : await syncOnboarding(req.user.id, req.user.role, supabase); res.json({ success: true, data: { required: requiredFor(req.user.role), steps: steps || [], isOnboarded: status.isOnboarded, checks: status.checks } }); } catch (e) { next(e); } });
router.post('/:step/complete', async (req, res, next) => {
  try {
    const required = requiredFor(req.user.role); if (!required.includes(req.params.step)) return res.status(400).json({ success: false, message: 'Unknown onboarding step.' });
    const { data, error } = await supabase.from('onboarding_steps').upsert({ user_id: req.user.id, step_key: req.params.step, completed_at: new Date().toISOString(), metadata: req.body?.metadata || {} }, { onConflict: 'user_id,step_key' }).select().single(); if (error) throw error;
    const status = await syncOnboarding(req.user.id, req.user.role, supabase);
    res.json({ success: true, data, isOnboarded: status.isOnboarded, checks: status.checks });
  } catch (e) { next(e); }
});
module.exports = router;
