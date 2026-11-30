const crypto = require('crypto');

const useHttpProvider = () => process.env.ESIGNATURE_PROVIDER === 'http';
const providerUrl = () => (process.env.ESIGNATURE_PROVIDER_URL || '').replace(/\/$/, '');
const providerHeaders = () => ({ 'content-type': 'application/json', authorization: `Bearer ${process.env.ESIGNATURE_PROVIDER_TOKEN || ''}` });

async function request(path, options = {}) {
  if (!providerUrl() || !process.env.ESIGNATURE_PROVIDER_TOKEN) throw new Error('E-signature provider is not configured.');
  const response = await fetch(`${providerUrl()}${path}`, { ...options, headers: { ...providerHeaders(), ...(options.headers || {}) } });
  if (!response.ok) throw new Error(`E-signature provider returned HTTP ${response.status}.`);
  return response;
}

const createRequest = async ({ agreementId, version }) => {
  if (!useHttpProvider()) return { id: `mock_es_${crypto.randomUUID()}`, provider: 'mock', status: 'sent', agreementId, version };
  const response = await request('/signature-requests', { method: 'POST', body: JSON.stringify({ agreementId, documentVersion: version }) });
  const data = await response.json();
  return { id: data.id, provider: 'http', status: data.status || 'sent', agreementId, version };
};

const uploadDocument = async ({ requestId, filename, contentBase64 }) => {
  if (!useHttpProvider()) return { path: `requests/${requestId}/${filename}` };
  const response = await request(`/signature-requests/${encodeURIComponent(requestId)}/document`, {
    method: 'POST', body: JSON.stringify({ filename, contentBase64 })
  });
  const data = await response.json();
  return { path: data.path || data.documentUrl || data.id };
};

const retrieveDocument = async ({ requestId, path }) => {
  if (!useHttpProvider()) return null;
  const response = await request(`/signature-requests/${encodeURIComponent(requestId)}/document?path=${encodeURIComponent(path)}`);
  return Buffer.from(await response.arrayBuffer());
};

const verifyCallback = (raw, signature) => { const secret = process.env.ESIGNATURE_WEBHOOK_SECRET; if (!secret || !signature) return false; const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex'); return signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)); };
module.exports = { createRequest, uploadDocument, retrieveDocument, verifyCallback, useHttpProvider };
