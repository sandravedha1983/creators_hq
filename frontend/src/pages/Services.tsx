import { useEffect, useState } from 'react';
import { BriefcaseBusiness, CheckCircle, Plus, RefreshCw, ShoppingCart } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/context/AuthContext';
import { CreatorService, ServiceOrder, createService, createServicePayment, getMyServices, getServiceOrders, getServices, orderService, updateService, updateServiceOrder, verifyServicePayment } from '@/services/servicesService';

export default function Services() {
  const { user } = useAuth();
  const isCreator = user?.role === 'creator';
  const [services, setServices] = useState<CreatorService[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', category: 'content', price: '', turnaround_days: '7' });

  const load = async () => {
    setLoading(true);
    try {
      const serviceResult = isCreator ? await getMyServices() : await getServices();
      setServices(serviceResult.data || []);
      const orderResult = await getServiceOrders();
      setOrders(orderResult.data || []);
    } catch (error: any) { toast.error(error?.response?.data?.message || 'Unable to load services.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [isCreator]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    try { await createService({ ...form, price: Number(form.price), turnaround_days: Number(form.turnaround_days), status: 'draft' }); setShowForm(false); setForm({ title: '', description: '', category: 'content', price: '', turnaround_days: '7' }); toast.success('Service saved as draft.'); await load(); }
    catch (error: any) { toast.error(error?.response?.data?.message || 'Unable to save service.'); }
  };
  const publish = async (service: CreatorService) => { try { await updateService(service.id, { status: 'published' }); toast.success('Service submitted for review.'); await load(); } catch { toast.error('Unable to submit service.'); } };
  const order = async (service: CreatorService) => { const brief = window.prompt('Describe what you need from the creator'); if (brief === null) return; try { const result = await orderService(service.id, brief); const intent = await createServicePayment(result.data.id, service.price, service.currency); await verifyServicePayment(intent.paymentIntentId); toast.success('Service payment verified.'); await load(); } catch (error: any) { toast.error(error?.response?.data?.message || 'Unable to place or verify order.'); } };
  const updateOrder = async (orderItem: ServiceOrder, status: string) => { try { await updateServiceOrder(orderItem.id, status); toast.success(`Order marked ${status}.`); await load(); } catch (error: any) { toast.error(error?.response?.data?.message || 'Unable to update order.'); } };

  return <div className="space-y-10 animate-fade-in pb-20 max-w-7xl mx-auto">
    <div className="flex items-center justify-between gap-5"><div><h1 className="text-5xl font-bold text-heaven-text uppercase tracking-tight">Creator Services</h1><p className="mt-3 text-heaven-muted text-sm">Offer structured creative services with a real order lifecycle.</p></div>{isCreator && <Button onClick={() => setShowForm(!showForm)} variant="primary" className="gap-2"><Plus size={16} /> Add service</Button>}</div>
    {showForm && <Card className="p-8 border-primary/20 bg-primary/5 rounded-3xl"><form onSubmit={save} className="grid md:grid-cols-2 gap-5"><Input required placeholder="Service title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /><Input required type="number" min="1" placeholder="Price" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} /><Input required placeholder="Category" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} /><Input required type="number" min="1" placeholder="Turnaround days" value={form.turnaround_days} onChange={e => setForm({ ...form, turnaround_days: e.target.value })} /><textarea required minLength={10} placeholder="Describe the scope and what the buyer receives" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="md:col-span-2 min-h-28 p-4 rounded-2xl bg-black/30 border border-white/10 text-white" /><Button type="submit" variant="primary">Save draft</Button></form></Card>}
    {loading ? <div className="flex justify-center py-24"><RefreshCw className="animate-spin text-primary" /></div> : <><div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">{services.length === 0 ? <Card className="p-12 text-center md:col-span-2 lg:col-span-3"><BriefcaseBusiness className="mx-auto mb-4 text-heaven-muted/30" /><p className="text-heaven-muted">{isCreator ? 'Create your first service.' : 'No published services are available yet.'}</p></Card> : services.map(service => <Card key={service.id} className="p-7 border-white/10 bg-white/[0.03] rounded-3xl"><div className="flex justify-between gap-4"><h2 className="font-bold text-heaven-text">{service.title}</h2><span className="text-primary font-bold">{service.currency} {service.price}</span></div><p className="mt-3 text-sm text-heaven-muted line-clamp-3">{service.description}</p><p className="mt-4 text-xs text-heaven-muted">{service.category} · {service.turnaround_days} day turnaround · {service.status}</p>{isCreator && service.status === 'draft' && <Button onClick={() => void publish(service)} className="mt-5" variant="primary">Publish</Button>}{!isCreator && <Button onClick={() => void order(service)} className="mt-5 gap-2" variant="primary"><ShoppingCart size={15} /> Order service</Button>}</Card>)}</div><Card className="p-8 border-white/10 bg-white/[0.03] rounded-3xl"><h2 className="text-xl font-bold text-heaven-text mb-5">Orders</h2>{orders.length === 0 ? <p className="text-sm text-heaven-muted">No service orders yet.</p> : <div className="space-y-3">{orders.map(item => <div key={item.id} className="p-4 rounded-2xl border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4"><div><p className="font-bold text-heaven-text">{item.currency} {item.amount}</p><p className="text-xs text-heaven-muted mt-1">{item.status} · {item.brief || 'No brief provided'}</p></div>{isCreator && ['requested', 'accepted', 'in_progress'].includes(item.status) && <Button onClick={() => void updateOrder(item, item.status === 'requested' ? 'accepted' : item.status === 'accepted' ? 'in_progress' : 'delivered')} variant="secondary" className="gap-2"><CheckCircle size={15} /> Advance order</Button>}{!isCreator && item.status === 'delivered' && <Button onClick={() => void updateOrder(item, 'completed')} variant="primary">Complete</Button>}</div>)}</div>}</Card></>}
  </div>;
}
