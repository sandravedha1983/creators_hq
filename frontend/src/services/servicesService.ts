import API from './api';

export interface CreatorService {
  id: string; creator_id: string; title: string; description: string; category: string; price: number; currency: string; status: string; turnaround_days: number;
}
export interface ServiceOrder { id: string; service_id: string; buyer_id: string; creator_id: string; amount: number; currency: string; brief: string; status: string; created_at: string; }

export const getServices = async (params?: { category?: string; search?: string }) => (await API.get('/api/services', { params })).data;
export const getMyServices = async () => (await API.get('/api/services/mine')).data;
export const createService = async (payload: Partial<CreatorService>) => (await API.post('/api/services', payload)).data;
export const updateService = async (id: string, payload: Partial<CreatorService>) => (await API.patch(`/api/services/${id}`, payload)).data;
export const getServiceOrders = async () => (await API.get('/api/services/orders')).data;
export const orderService = async (id: string, brief: string) => (await API.post(`/api/services/${id}/orders`, { brief })).data;
export const updateServiceOrder = async (id: string, status: string) => (await API.patch(`/api/services/orders/${id}/status`, { status })).data;
export const createServicePayment = async (orderId: string, amount: number, currency: string) => (await API.post('/api/billing/create-intent', { amount, currency, purpose: 'creator_service', resourceType: 'service_order', resourceId: orderId }, { headers: { 'Idempotency-Key': `service-order:${orderId}` } })).data;
export const verifyServicePayment = async (paymentToken: string) => (await API.post('/api/billing/pay', { paymentToken })).data;
