const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { supabase } = require('../../config/supabase');
const router = express.Router();
const requiredFor = role => role === 'creator' ? ['profile', 'creator_profile', 'verification'] : ['profile', 'brand_profile'];

router.use(authenticate);
router.get('/', async (req, res, next) => { try { const { data: steps, error } = await req.supabase.from('onboarding_steps').select('*').eq('user_id', req.user.id); if (error) throw error; res.json({ success: true, data: { required: requiredFor(req.user.role), steps: steps || [], isOnboarded: req.user.isOnboarded } }); } catch (e) { next(e); } });
router.post('/:step/complete', async (req, res, next) => {
  try {
    const required = requiredFor(req.user.role); if (!required.includes(req.params.step)) return res.status(400).json({ success: false, message: 'Unknown onboarding step.' });
    const { data, error } = await supabase.from('onboarding_steps').upsert({ user_id: req.user.id, step_key: req.params.step, completed_at: new Date().toISOString(), metadata: req.body?.metadata || {} }, { onConflict: 'user_id,step_key' }).select().single(); if (error) throw error;
    const { data: steps } = await supabase.from('onboarding_steps').select('step_key').eq('user_id', req.user.id).not('completed_at', 'is', null); const complete = required.every(step => (steps || []).some(item => item.step_key === step));
    if (complete) { const { error: profileError } = await supabase.from('profiles').update({ is_onboarded: true }).eq('id', req.user.id); if (profileError) throw profileError; }
    res.json({ success: true, data, isOnboarded: complete });
  } catch (e) { next(e); }
});
module.exports = router;
