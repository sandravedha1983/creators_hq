const express = require('express');
const crypto = require('crypto');
const { authenticate } = require('../../middleware/auth');
const { supabase } = require('../../config/supabase');
const provider = require('./provider');
const router = express.Router();

router.post('/webhook', async (req, res, next) => { try { const raw = JSON.stringify(req.body || {}); if (!provider.verifyCallback(raw, req.get('x-esignature-signature'))) return res.status(400).json({ success: false, message: 'Invalid signature callback.' }); const { eventId, requestId, eventType, participantId, signedAt, signedDocumentPath } = req.body || {}; if (!eventId || !requestId || !eventType) return res.status(400).json({ success: false, message: 'Incomplete signature callback.' }); const { data: claimed, error: claimError } = await supabase.from('esignature_events').insert({ provider_event_id: eventId, request_id: requestId, event_type: eventType, payload: req.body }).select().maybeSingle(); if (claimError?.code === '23505') return res.json({ received: true, duplicate: true }); if (claimError || !claimed) throw claimError || new Error('Unable to record callback.'); if (participantId && eventType === 'participant.signed') await supabase.from('esignature_participants').update({ status: 'signed', signed_at: signedAt || new Date().toISOString() }).eq('id', participantId).eq('request_id', requestId); const { data: participants } = await supabase.from('esignature_participants').select('status').eq('request_id', requestId); const terminalStatuses = { 'envelope.completed': 'completed', 'envelope.declined': 'declined', 'envelope.expired': 'expired', 'envelope.cancelled': 'cancelled', 'envelope.failed': 'failed' }; const status = terminalStatuses[eventType] || ((participants || []).length > 0 && participants.every(p => p.status === 'signed') ? 'completed' : 'partially_signed'); await supabase.from('esignature_requests').update({ status, signed_document_path: signedDocumentPath || null }).eq('id', requestId); res.json({ received: true }); } catch (e) { next(e); } });

router.use(authenticate);
router.post('/agreements/:agreementId/requests', async (req, res, next) => { try { const { data: agreement, error } = await req.supabase.from('collaboration_agreements').select('*').eq('id', req.params.agreementId).maybeSingle(); if (error) throw error; if (!agreement || (agreement.brand_id !== req.user.id && agreement.creator_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ success: false, message: 'Agreement not found.' }); const existing = (await req.supabase.from('esignature_requests').select('id,status').eq('agreement_id', agreement.id).in('status', ['sent','partially_signed','completed']).maybeSingle()).data; if (existing) return res.status(409).json({ success: false, message: 'A signature request already exists for this agreement.' }); const request = await provider.createRequest({ agreementId: agreement.id, version: agreement.terms_version }); const { data, error: requestError } = await supabase.from('esignature_requests').insert({ agreement_id: agreement.id, provider: request.provider, provider_request_id: request.id, document_version: agreement.terms_version, status: request.status }).select().single(); if (requestError) throw requestError; await supabase.from('esignature_participants').insert([{ request_id: data.id, user_id: agreement.brand_id, role: 'brand', provider_participant_id: crypto.randomUUID() }, { request_id: data.id, user_id: agreement.creator_id, role: 'creator', provider_participant_id: crypto.randomUUID() }]); res.status(201).json({ success: true, data }); } catch (e) { next(e); } });
router.get('/agreements/:agreementId/requests', async (req, res, next) => { try { const { data, error } = await req.supabase.from('esignature_requests').select('*,participants:esignature_participants(*)').eq('agreement_id', req.params.agreementId); if (error) throw error; res.json({ success: true, data: data || [] }); } catch (e) { next(e); } });

router.post('/requests/:requestId/document', async (req, res, next) => {
  try {
    const { data: signatureRequest, error } = await req.supabase.from('esignature_requests').select('id,agreement_id,status').eq('id', req.params.requestId).maybeSingle();
    if (error) throw error;
    if (!signatureRequest || ['declined', 'expired', 'failed', 'cancelled'].includes(signatureRequest.status)) return res.status(404).json({ success: false, message: 'Signature request is unavailable.' });
    const { data: agreement, error: agreementError } = await req.supabase.from('collaboration_agreements').select('brand_id,creator_id').eq('id', signatureRequest.agreement_id).maybeSingle();
    if (agreementError) throw agreementError;
    if (!agreement || (![agreement.brand_id, agreement.creator_id].includes(req.user.id) && req.user.role !== 'admin')) return res.status(404).json({ success: false, message: 'Signature request not found.' });
    const { filename = 'signed-document.pdf', contentBase64 } = req.body || {};
    if (typeof contentBase64 !== 'string' || !contentBase64.startsWith('JVBER')) return res.status(400).json({ success: false, message: 'A base64 PDF document is required.' });
    const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const uploaded = await provider.uploadDocument({ requestId: signatureRequest.id, filename: safeName, contentBase64 });
    const path = provider.useHttpProvider() ? uploaded.path : `requests/${signatureRequest.id}/${crypto.randomUUID()}-${safeName}`;
    if (!provider.useHttpProvider()) {
      const { error: uploadError } = await supabase.storage.from('signed_documents').upload(path, Buffer.from(contentBase64, 'base64'), { contentType: 'application/pdf', upsert: false });
      if (uploadError) throw uploadError;
    }
    const { data, error: updateError } = await supabase.from('esignature_requests').update({ signed_document_path: path }).eq('id', signatureRequest.id).select('id,status,signed_document_path').single();
    if (updateError) throw updateError;
    res.status(201).json({ success: true, data });
  } catch (e) { next(e); }
});

router.get('/requests/:requestId/document', async (req, res, next) => {
  try {
    const { data: signatureRequest, error } = await req.supabase.from('esignature_requests').select('id,agreement_id,signed_document_path').eq('id', req.params.requestId).maybeSingle();
    if (error) throw error;
    if (!signatureRequest?.signed_document_path) return res.status(404).json({ success: false, message: 'Signed document not found.' });
    const { data: agreement, error: agreementError } = await req.supabase.from('collaboration_agreements').select('brand_id,creator_id').eq('id', signatureRequest.agreement_id).maybeSingle();
    if (agreementError) throw agreementError;
    if (!agreement || (![agreement.brand_id, agreement.creator_id].includes(req.user.id) && req.user.role !== 'admin')) return res.status(403).json({ success: false, message: 'Not authorized.' });
    if (provider.useHttpProvider()) return res.type('application/pdf').send(await provider.retrieveDocument({ requestId: signatureRequest.id, path: signatureRequest.signed_document_path }));
    const { data: signedUrl, error: signedUrlError } = await supabase.storage.from('signed_documents').createSignedUrl(signatureRequest.signed_document_path, 300);
    if (signedUrlError) throw signedUrlError;
    res.json({ success: true, data: { url: signedUrl.signedUrl, expiresIn: 300 } });
  } catch (e) { next(e); }
});
module.exports = router;
