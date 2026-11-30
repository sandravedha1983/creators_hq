// Lightweight API client bound to the backend
import axios from 'axios'
import { supabase, isSupabaseConfigured } from './lib/supabase'

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'
const api = axios.create({ baseURL: BASE_URL })

api.interceptors.request.use(async (config) => {
  if (isSupabaseConfigured()) {
    const { data: { session }, error } = await supabase.auth.getSession()
    if (error) throw error
    if (session?.access_token) config.headers.Authorization = `Bearer ${session.access_token}`
  }
  return config
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      void supabase.auth.signOut()
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

export const getUsers = () => api.get('/api/admin/users')
export const blockUser = (id) => api.patch(`/api/admin/user/${id}/block`)
export const deleteUser = (id) => api.delete(`/api/admin/user/${id}`)
export const getVerificationSummary = () => api.get('/api/verify/admin/summary')
export const getVerificationRequests = (params) => api.get('/api/verify/admin/requests', { params })
export const getVerificationRequest = (id) => api.get(`/api/verify/admin/requests/${id}`)
export const deleteVerificationDocument = (id, documentId) => api.delete(`/api/verify/admin/requests/${id}/documents/${documentId}`)
export const decideVerificationRequest = (id, data) => api.patch(`/api/verify/admin/requests/${id}/decision`, data)
export const getCampaigns = () => api.get('/api/admin/campaigns')
export const reviewCampaign = (id, decision, feedback = '') => api.patch(`/api/admin/campaign/${id}/review`, { decision, feedback })
export const getLeads = () => api.get('/api/admin/leads')
export const getFeedback = () => api.get('/api/feedback')
export const updateFeedback = (id, status) => api.patch(`/api/feedback/${id}`, { status })
export const getBillingHistory = () => api.get('/api/billing/history')
export const getAnalytics = () => api.get('/api/analytics')
export const getHealth = () => api.get('/health')
export const getAdminOperations = () => Promise.all([
  api.get('/api/admin/affiliate-opportunities'), api.get('/api/admin/digital-products'), api.get('/api/services/moderation/all'),
  api.get('/api/financial/admin/refunds'), api.get('/api/financial/admin/payouts'), api.get('/api/financial/admin/disputes')
]).then(([affiliates, products, services, refunds, payouts, disputes]) => ({ data: { data: { affiliates: affiliates.data.data || [], products: products.data.data || [], services: services.data.data || [], refunds: refunds.data.data || [], payouts: payouts.data.data || [], disputes: disputes.data.data || [] } } }))
export const reviewAffiliateOpportunity = (id, status) => api.patch(`/api/admin/affiliate-opportunity/${id}/review`, { status })
export const reviewDigitalProduct = (id, status) => api.patch(`/api/admin/digital-product/${id}/review`, { status })
export const reviewService = (id, status) => api.patch(`/api/services/moderation/${id}`, { status })
export const decideRefund = (id, decision) => api.patch(`/api/financial/admin/refunds/${id}`, { decision })
export const decidePayout = (id, decision) => api.patch(`/api/financial/admin/payouts/${id}`, { decision })
export const decideDispute = (id, status, resolution) => api.patch(`/api/financial/admin/disputes/${id}`, { status, resolution })

export default api
