const { supabase } = require('../../config/supabase');
const { createNotification } = require('../notifications/controllers');

const getAllUsers = async (req, res, next) => {
  try {
    const { data: profiles, error } = await supabase
      .from('profiles')
      .select('id, name, email, role, is_verified, is_blocked, is_suspended, social_handle, avatar, plan, is_onboarded, verification_status, created_at, updated_at')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return res.json({ success: true, data: profiles || [] });
  } catch (error) {
    return next(error);
  }
};

const deleteUser = async (req, res, next) => {
  try {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot delete the currently signed-in Admin account.' });
    }
    const { data: target, error: targetError } = await supabase
      .from('profiles')
      .select('id, role, is_blocked')
      .eq('id', req.params.id)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });
    if (target.role === 'admin') {
      return res.status(403).json({ success: false, message: 'Admin accounts cannot be deleted from user management.' });
    }
    const { data: documents, error: documentsError } = await supabase
      .from('verification_documents')
      .select('storage_path')
      .eq('user_id', target.id);
    if (documentsError) throw documentsError;

    const { error: auditError } = await supabase.from('audit_logs').insert({
      actor_id: req.user.id,
      action: 'admin_user_delete_attempted',
      entity_type: 'profile',
      entity_id: target.id,
      details: { target_user_id: target.id, target_role: target.role }
    });
    if (auditError) throw auditError;

    const { error } = await supabase.auth.admin.deleteUser(req.params.id);
    if (error) throw error;
    let documentCleanupComplete = true;
    if (documents?.length) {
      const { error: storageError } = await supabase.storage
        .from('verification_docs')
        .remove(documents.map(document => document.storage_path));
      if (storageError) {
        documentCleanupComplete = false;
        console.error('[ADMIN USER DOCUMENT CLEANUP ERROR]', storageError.message);
      }
    }
    const { error: completedAuditError } = await supabase.from('audit_logs').insert({
      actor_id: req.user.id,
      action: 'admin_user_deleted',
      entity_type: 'profile',
      entity_id: target.id,
      details: { target_user_id: target.id, target_role: target.role, completed: true }
    });
    if (completedAuditError) throw completedAuditError;
    return res.json({
      success: true,
      message: documentCleanupComplete
        ? 'User deleted successfully'
        : 'User deleted, but private verification document cleanup requires follow-up.',
      data: { documentCleanupComplete }
    });
  } catch (error) {
    return next(error);
  }
};

const blockUser = async (req, res, next) => {
  try {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot block or suspend the currently signed-in Admin account.' });
    }
    const { data: profile, error } = await supabase.rpc('set_account_block_status', {
      p_actor_id: req.user.id,
      p_target_id: req.params.id
    });
    if (error) {
      const message = error.message?.toLowerCase() || '';
      if (message.includes('user not found')) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      if (message.includes('admin accounts cannot be blocked') || message.includes('cannot block their own')) {
        return res.status(403).json({ success: false, message: error.message });
      }
      throw error;
    }
    return res.json({
      success: true,
      message: `User ${profile.is_blocked ? 'blocked' : 'unblocked'} successfully`,
      data: { id: profile.id, is_blocked: profile.is_blocked, is_suspended: profile.is_suspended }
    });
  } catch (error) {
    return next(error);
  }
};

const getCampaigns = async (req, res, next) => {
  try {
    const { data: campaigns, error } = await supabase
      .from('campaigns')
      .select('id, brand_id, title, description, budget, niche, status, created_at')
      .order('created_at', { ascending: false });

    if (error) throw error;
    const brandIds = [...new Set((campaigns || []).map(campaign => campaign.brand_id))];
    const { data: brands, error: brandsError } = brandIds.length
      ? await supabase.from('profiles').select('id, name, email').in('id', brandIds)
      : { data: [], error: null };
    if (brandsError) throw brandsError;

    const profilesById = new Map((brands || []).map(profile => [profile.id, profile]));
    return res.json({
      success: true,
      data: (campaigns || []).map(campaign => ({
        ...campaign,
        brand: profilesById.get(campaign.brand_id) || null
      }))
    });
  } catch (error) {
    return next(error);
  }
};

const getLeads = async (req, res, next) => {
  try {
    const { data: leads, error } = await supabase
      .from('leads')
      .select('id, user_id, name, email, phone, company, status, value, created_at')
      .order('created_at', { ascending: false });

    if (error) throw error;
    const userIds = [...new Set((leads || []).map(lead => lead.user_id))];
    const { data: users, error: usersError } = userIds.length
      ? await supabase.from('profiles').select('id, name, email, avatar, role').in('id', userIds)
      : { data: [], error: null };
    if (usersError) throw usersError;

    const profilesById = new Map((users || []).map(profile => [profile.id, profile]));
    return res.json({
      success: true,
      data: (leads || []).map(lead => ({ ...lead, user: profilesById.get(lead.user_id) || null }))
    });
  } catch (error) {
    return next(error);
  }
};

const reviewCampaign = async (req, res, next) => {
  try {
    const { decision, feedback = '' } = req.body || {};
    if (!['approved', 'rejected', 'changes_requested'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'decision must be approved, rejected or changes_requested' });
    }
    const { data: campaign, error: campaignError } = await supabase.from('campaigns').select('id, brand_id, title, status').eq('id', req.params.id).maybeSingle();
    if (campaignError) throw campaignError;
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found' });
    if (campaign.brand_id === req.user.id) return res.status(403).json({ success: false, message: 'An admin cannot approve their own campaign.' });
    if (campaign.status !== 'pending_review') return res.status(409).json({ success: false, message: 'Only campaigns pending review can be moderated.' });

    const nextStatus = decision === 'approved' ? 'open' : decision;
    const { data: updated, error: updateError } = await supabase.from('campaigns').update({ status: nextStatus }).eq('id', campaign.id).eq('status', 'pending_review').select().single();
    if (updateError) throw updateError;
    const { error: reviewError } = await supabase.from('campaign_reviews').insert({ campaign_id: campaign.id, reviewer_id: req.user.id, decision, feedback });
    if (reviewError) throw reviewError;
    const { error: auditError } = await supabase.from('audit_logs').insert({ actor_id: req.user.id, action: `campaign_${decision}`, entity_type: 'campaign', entity_id: campaign.id, details: { feedback } });
    if (auditError) throw auditError;
    await createNotification(campaign.brand_id, `Campaign ${decision.replace('_', ' ')}`, feedback || `Your campaign "${campaign.title}" was ${decision.replace('_', ' ')}.`, 'campaign', '/campaigns');
    return res.json({ success: true, data: updated, decision, feedback });
  } catch (error) { return next(error); }
};

const moderate = (table, id, decision) => ({ status: decision, reviewed_by: id, reviewed_at: new Date().toISOString() });
const getAffiliateOpportunities = async (req, res, next) => { try { const { data, error } = await supabase.from('affiliate_opportunities').select('*').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } };
const reviewAffiliateOpportunity = async (req, res, next) => { try { const status = req.body?.status; if (!['approved','rejected','paused'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid moderation status.' }); const { data, error } = await supabase.from('affiliate_opportunities').update(moderate('affiliate_opportunities', req.user.id, status)).eq('id', req.params.id).eq('status', 'pending_review').select().single(); if (error) throw error; res.json({ success: true, data }); } catch (e) { next(e); } };
const getDigitalProducts = async (req, res, next) => { try { const { data, error } = await supabase.from('digital_products').select('*').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } };
const reviewDigitalProduct = async (req, res, next) => { try { const status = req.body?.status; if (!['approved','rejected','paused'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid moderation status.' }); const { data, error } = await supabase.from('digital_products').update(moderate('digital_products', req.user.id, status)).eq('id', req.params.id).eq('status', 'pending_review').select().single(); if (error) throw error; res.json({ success: true, data }); } catch (e) { next(e); } };
const getProductOrders = async (req, res, next) => { try { const { data, error } = await supabase.from('product_orders').select('*').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } };
const getPaymentRecords = async (req, res, next) => { try { const { data, error } = await supabase.from('payment_records').select('*').order('created_at', { ascending: false }); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } };

module.exports = { getAllUsers, deleteUser, blockUser, getCampaigns, getLeads, reviewCampaign, getAffiliateOpportunities, reviewAffiliateOpportunity, getDigitalProducts, reviewDigitalProduct, getProductOrders, getPaymentRecords };
