const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const router = express.Router();
const { authenticate, authorize } = require('../../middleware/auth');
const { requireVerified } = require('../../middleware/requireVerified');
const { createNotification } = require('../notifications/controllers');
const { supabase } = require('../../config/supabase');
const { createAgreementPdf } = require('../../utils/agreementPdf');

const upload = multer({ storage: multer.memoryStorage(), limits: { files: 5, fileSize: 50 * 1024 * 1024 }, fileFilter: (_req, file, callback) => {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'video/mp4', 'video/quicktime'];
  callback(null, allowed.includes(file.mimetype));
} });

const hashTerms = terms => crypto.createHash('sha256').update(JSON.stringify(terms || {})).digest('hex');

router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    const { data, error } = await req.supabase.from('collaboration_agreements').select('*').or(`brand_id.eq.${req.user.id},creator_id.eq.${req.user.id}`).order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { data, error } = await req.supabase.from('collaboration_agreements').select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, message: 'Agreement not found' });
    if (data.brand_id !== req.user.id && data.creator_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Not authorized' });
    return res.json({ success: true, data });
  } catch (error) { next(error); }
});

router.patch('/:id/status', requireVerified, async (req, res, next) => {
  try {
    const { status } = req.body || {};
    if (!['creator_accepted', 'brand_accepted', 'active', 'completed', 'cancelled'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid agreement status.' });
    const { data: agreement, error: fetchError } = await req.supabase.from('collaboration_agreements').select('*').eq('id', req.params.id).maybeSingle();
    if (fetchError) throw fetchError;
    if (!agreement) return res.status(404).json({ success: false, message: 'Agreement not found' });
    const isBrand = agreement.brand_id === req.user.id;
    const isCreator = agreement.creator_id === req.user.id;
    if (!isBrand && !isCreator && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Not authorized' });
    if (status === 'creator_accepted' && !isCreator && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Only the creator can accept this agreement.' });
    if (status === 'brand_accepted' && !isBrand && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Only the brand can accept this agreement.' });
    if (status === 'active' && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'The agreement becomes active after both parties accept it.' });
    if (status === 'completed' && !isBrand && !isCreator && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Only agreement participants can complete it.' });
    const nextStatus = (agreement.status === 'creator_accepted' && status === 'brand_accepted') ||
      (agreement.status === 'brand_accepted' && status === 'creator_accepted') ? 'active' : status;
    const allowed = (agreement.status === 'proposed' && ['creator_accepted', 'brand_accepted'].includes(nextStatus)) ||
      (agreement.status === 'creator_accepted' && nextStatus === 'active') ||
      (agreement.status === 'brand_accepted' && nextStatus === 'active') ||
      (agreement.status === 'active' && ['completed', 'cancelled'].includes(nextStatus)) ||
      req.user.role === 'admin';
    if (!allowed) return res.status(409).json({ success: false, message: `Cannot transition agreement from ${agreement.status} to ${status}.` });
    const now = new Date().toISOString();
    const acceptance = {};
    if (status === 'creator_accepted' && !agreement.creator_accepted_at) Object.assign(acceptance, { creator_accepted_at: now, creator_accepted_by: req.user.id });
    if (status === 'brand_accepted' && !agreement.brand_accepted_at) Object.assign(acceptance, { brand_accepted_at: now, brand_accepted_by: req.user.id });
    const { data: updated, error } = await req.supabase.from('collaboration_agreements').update({ status: nextStatus, ...acceptance }).eq('id', agreement.id).eq('status', agreement.status).select().single();
    if (error) throw error;
    const target = req.user.id === agreement.creator_id ? agreement.brand_id : agreement.creator_id;
    await createNotification(target, 'Agreement updated', `The collaboration agreement is now ${nextStatus.replace('_', ' ')}.`, 'collaboration', '/collaborations');
    return res.json({ success: true, data: updated });
  } catch (error) { next(error); }
});

router.get('/:id/deliverables', async (req, res, next) => {
  try {
    const { data, error } = await req.supabase.from('deliverable_submissions').select('*').eq('agreement_id', req.params.id).order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (error) { next(error); }
});

router.get('/:id/pdf', async (req, res, next) => {
  try {
    const { data: agreement, error } = await req.supabase.from('collaboration_agreements').select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!agreement) return res.status(404).json({ success: false, message: 'Agreement not found' });
    if (agreement.brand_id !== req.user.id && agreement.creator_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Not authorized' });
    const { data: versions, error: versionsError } = await req.supabase.from('collaboration_agreement_versions').select('version').eq('agreement_id', agreement.id).order('version', { ascending: false });
    if (versionsError) throw versionsError;
    const pdf = createAgreementPdf({ title: agreement.title, terms: agreement.terms, agreement, versions: versions?.length || 1 });
    const path = `${agreement.id}/v${agreement.terms_version}.pdf`;
    const { error: uploadError } = await supabase.storage.from('agreement_pdfs').upload(path, pdf, { contentType: 'application/pdf', upsert: true });
    if (uploadError) throw uploadError;
    const { data: signed, error: signedError } = await supabase.storage.from('agreement_pdfs').createSignedUrl(path, 300);
    if (signedError) throw signedError;
    return res.json({ success: true, data: { signedUrl: signed.signedUrl, expiresIn: 300, version: agreement.terms_version } });
  } catch (error) { next(error); }
});

router.post('/:id/deliverables', authorize('creator'), requireVerified, async (req, res, next) => {
  try {
    const { title, description = '', file_path = null, external_url = null } = req.body || {};
    if (typeof title !== 'string' || title.trim().length < 2 || (!file_path && !external_url)) return res.status(400).json({ success: false, message: 'title and file_path or external_url are required.' });
    const { data: agreement, error: agreementError } = await req.supabase.from('collaboration_agreements').select('id, creator_id, brand_id, status').eq('id', req.params.id).maybeSingle();
    if (agreementError) throw agreementError;
    if (!agreement) return res.status(404).json({ success: false, message: 'Agreement not found' });
    if (agreement.creator_id !== req.user.id) return res.status(403).json({ success: false, message: 'Only the assigned creator can submit deliverables.' });
    if (!['creator_accepted', 'brand_accepted', 'active'].includes(agreement.status)) return res.status(409).json({ success: false, message: 'Agreement is not active for deliverables.' });
    const { data: previous } = await req.supabase.from('deliverable_submissions').select('version').eq('agreement_id', agreement.id).order('version', { ascending: false }).limit(1).maybeSingle();
    const { data: submission, error } = await req.supabase.from('deliverable_submissions').insert({ agreement_id: agreement.id, creator_id: req.user.id, version: (previous?.version || 0) + 1, title: title.trim(), description, file_path, external_url }).select().single();
    if (error) throw error;
    await createNotification(agreement.brand_id, 'Deliverable submitted', `A new deliverable version was submitted for review.`, 'collaboration', '/collaborations');
    return res.status(201).json({ success: true, data: submission });
  } catch (error) { next(error); }
});

router.post('/:id/deliverables/upload', authorize('creator'), requireVerified, upload.array('files', 5), async (req, res, next) => {
  try {
    const { title, description = '' } = req.body || {};
    if (typeof title !== 'string' || title.trim().length < 2 || !req.files?.length) return res.status(400).json({ success: false, message: 'title and at least one valid file are required.' });
    const { data: agreement, error: agreementError } = await req.supabase.from('collaboration_agreements').select('id, creator_id, brand_id, status').eq('id', req.params.id).maybeSingle();
    if (agreementError) throw agreementError;
    if (!agreement) return res.status(404).json({ success: false, message: 'Agreement not found' });
    if (agreement.creator_id !== req.user.id) return res.status(403).json({ success: false, message: 'Only the assigned creator can submit deliverables.' });
    if (!['creator_accepted', 'brand_accepted', 'active'].includes(agreement.status)) return res.status(409).json({ success: false, message: 'Agreement is not active for deliverables.' });
    const { data: previous } = await req.supabase.from('deliverable_submissions').select('version').eq('agreement_id', agreement.id).order('version', { ascending: false }).limit(1).maybeSingle();
    const version = (previous?.version || 0) + 1;
    const attachments = [];
    for (const file of req.files) {
      const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${agreement.id}/${req.user.id}/v${version}-${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from('deliverables').upload(path, file.buffer, { contentType: file.mimetype, upsert: false });
      if (uploadError) throw uploadError;
      attachments.push({ path, name: safeName, mimeType: file.mimetype, size: file.size });
    }
    const { data: submission, error } = await req.supabase.from('deliverable_submissions').insert({ agreement_id: agreement.id, creator_id: req.user.id, version, title: title.trim(), description, file_path: attachments[0].path, attachments }).select().single();
    if (error) throw error;
    await createNotification(agreement.brand_id, 'Deliverable uploaded', `A new deliverable version with ${attachments.length} attachment(s) was submitted for review.`, 'collaboration', '/collaborations');
    return res.status(201).json({ success: true, data: submission });
  } catch (error) { next(error); }
});

router.get('/deliverables/:submissionId/attachments/:attachmentIndex', async (req, res, next) => {
  try {
    const { data: submission, error } = await req.supabase.from('deliverable_submissions').select('attachments, creator_id, agreement:agreement_id(brand_id,creator_id)').eq('id', req.params.submissionId).maybeSingle();
    if (error) throw error;
    if (!submission) return res.status(404).json({ success: false, message: 'Deliverable not found' });
    const agreement = submission.agreement;
    if (req.user.role !== 'admin' && req.user.id !== submission.creator_id && req.user.id !== agreement.brand_id) return res.status(403).json({ success: false, message: 'Not authorized' });
    const attachment = submission.attachments?.[Number(req.params.attachmentIndex)];
    if (!attachment?.path) return res.status(404).json({ success: false, message: 'Attachment not found' });
    const { data: signed, error: signedError } = await supabase.storage.from('deliverables').createSignedUrl(attachment.path, 300);
    if (signedError) throw signedError;
    return res.json({ success: true, data: { signedUrl: signed.signedUrl, expiresIn: 300, name: attachment.name } });
  } catch (error) { next(error); }
});

router.patch('/deliverables/:submissionId/review', authorize('brand', 'admin'), requireVerified, async (req, res, next) => {
  try {
    const { decision, feedback = '' } = req.body || {};
    if (!['approved', 'changes_requested', 'rejected'].includes(decision)) return res.status(400).json({ success: false, message: 'Invalid deliverable decision.' });
    const { data: submission, error: fetchError } = await req.supabase.from('deliverable_submissions').select('*, agreement:agreement_id(*)').eq('id', req.params.submissionId).maybeSingle();
    if (fetchError) throw fetchError;
    if (!submission) return res.status(404).json({ success: false, message: 'Deliverable not found' });
    const agreement = submission.agreement;
    if (req.user.role !== 'admin' && agreement.brand_id !== req.user.id) return res.status(403).json({ success: false, message: 'Only the campaign brand can review deliverables.' });
    const { data: updated, error } = await req.supabase.from('deliverable_submissions').update({ status: decision }).eq('id', submission.id).select().single();
    if (error) throw error;
    const { error: reviewError } = await req.supabase.from('deliverable_reviews').insert({ submission_id: submission.id, reviewer_id: req.user.id, decision, feedback });
    if (reviewError) throw reviewError;
    await createNotification(submission.creator_id, `Deliverable ${decision.replace('_', ' ')}`, feedback || `Your deliverable was ${decision.replace('_', ' ')}.`, 'collaboration', '/collaborations');
    return res.json({ success: true, data: updated });
  } catch (error) { next(error); }
});

module.exports = router;
