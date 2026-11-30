import API from './api';

export interface Agreement {
  id: string;
  campaign_id: string;
  brand_id: string;
  creator_id: string;
  title: string;
  terms: { budget?: string; deliverables?: string[]; deadline?: string };
  status: 'proposed' | 'creator_accepted' | 'brand_accepted' | 'active' | 'completed' | 'cancelled';
  created_at: string;
}

export interface DeliverableSubmission {
  id: string;
  agreement_id: string;
  creator_id: string;
  version: number;
  title: string;
  description: string;
  file_path?: string;
  external_url?: string;
  status: 'submitted' | 'in_review' | 'changes_requested' | 'approved' | 'rejected';
  created_at: string;
  attachments?: { name: string; mimeType: string; size: number }[];
}

export const getAgreements = async () => (await API.get('/api/agreements')).data;
export const updateAgreementStatus = async (id: string, status: string) => (await API.patch(`/api/agreements/${id}/status`, { status })).data;
export const getDeliverables = async (id: string) => (await API.get(`/api/agreements/${id}/deliverables`)).data;
export const submitDeliverable = async (id: string, payload: { title: string; description: string; external_url: string }) => (await API.post(`/api/agreements/${id}/deliverables`, payload)).data;
export const uploadDeliverable = async (id: string, payload: { title: string; description: string; files: File[] }) => {
  const form = new FormData();
  form.append('title', payload.title);
  form.append('description', payload.description);
  payload.files.forEach(file => form.append('files', file));
  return (await API.post(`/api/agreements/${id}/deliverables/upload`, form, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
};
export const reviewDeliverable = async (id: string, decision: string, feedback: string) => (await API.patch(`/api/agreements/deliverables/${id}/review`, { decision, feedback })).data;
export const getAgreementPdf = async (id: string) => (await API.get(`/api/agreements/${id}/pdf`)).data;
export const getAttachmentUrl = async (id: string, index: number) => (await API.get(`/api/agreements/deliverables/${id}/attachments/${index}`)).data;
