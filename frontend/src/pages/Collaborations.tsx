import { useEffect, useState } from 'react';
import { CheckCircle, Clock, FileCheck, RefreshCw, Send, XCircle } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/utils/cn';
import { Agreement, DeliverableSubmission, getAgreements, getAttachmentUrl, getAgreementPdf, getDeliverables, reviewDeliverable, uploadDeliverable, updateAgreementStatus } from '@/services/collaborationService';

export default function Collaborations() {
  const { user } = useAuth();
  const isCreator = user?.role === 'creator';
  const [agreements, setAgreements] = useState<Agreement[]>([]);
  const [selected, setSelected] = useState<Agreement | null>(null);
  const [deliverables, setDeliverables] = useState<DeliverableSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submission, setSubmission] = useState<{ title: string; description: string; files: File[] }>({ title: '', description: '', files: [] });

  const load = async () => {
    setLoading(true);
    try {
      const result = await getAgreements();
      setAgreements(result.data || []);
    } catch (error: any) { toast.error(error?.response?.data?.message || 'Unable to load collaborations.'); }
    finally { setLoading(false); }
  };

  const loadDeliverables = async (agreement: Agreement) => {
    setSelected(agreement);
    try { const result = await getDeliverables(agreement.id); setDeliverables(result.data || []); }
    catch { toast.error('Unable to load deliverables.'); }
  };

  useEffect(() => { void load(); }, []);

  const accept = async () => {
    if (!selected) return;
    const status = isCreator ? 'creator_accepted' : 'brand_accepted';
    setSaving(true);
    try { const result = await updateAgreementStatus(selected.id, status); toast.success('Agreement acceptance recorded.'); await load(); setSelected(result.data || { ...selected, status }); }
    catch (error: any) { toast.error(error?.response?.data?.message || 'Unable to update agreement.'); }
    finally { setSaving(false); }
  };

  const sendDeliverable = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    try { await uploadDeliverable(selected.id, submission); setSubmission({ title: '', description: '', files: [] }); toast.success('Deliverable uploaded for review.'); await loadDeliverables(selected); }
    catch (error: any) { toast.error(error?.response?.data?.message || 'Unable to submit deliverable.'); }
    finally { setSaving(false); }
  };

  const review = async (item: DeliverableSubmission, decision: 'approved' | 'changes_requested' | 'rejected') => {
    const feedback = window.prompt('Feedback for the creator', decision === 'approved' ? '' : 'Please describe the requested change.');
    if (feedback === null || (decision !== 'approved' && !feedback.trim())) return;
    try { await reviewDeliverable(item.id, decision, feedback); toast.success(`Deliverable ${decision.replace('_', ' ')}.`); if (selected) await loadDeliverables(selected); }
    catch (error: any) { toast.error(error?.response?.data?.message || 'Unable to review deliverable.'); }
  };

  const downloadAgreement = async () => { if (!selected) return; try { const result = await getAgreementPdf(selected.id); window.open(result.data.signedUrl, '_blank', 'noopener,noreferrer'); } catch { toast.error('Unable to create a secure agreement download.'); } };
  const downloadAttachment = async (item: DeliverableSubmission, index: number) => { try { const result = await getAttachmentUrl(item.id, index); window.open(result.data.signedUrl, '_blank', 'noopener,noreferrer'); } catch { toast.error('Unable to create a secure attachment download.'); } };

  return <div className="space-y-10 animate-fade-in pb-20 max-w-7xl mx-auto">
    <div><h1 className="text-5xl font-bold text-heaven-text uppercase tracking-tight">Collaborations</h1><p className="mt-3 text-heaven-muted text-sm">Agreements, deliverables and approvals in one secure workspace.</p></div>
    {loading ? <div className="flex justify-center py-24"><RefreshCw className="animate-spin text-primary" /></div> : agreements.length === 0 ? <Card className="p-20 text-center"><FileCheck className="mx-auto mb-5 text-heaven-muted/30" /><p className="text-heaven-muted">No agreements yet. Selected campaign applications will appear here.</p></Card> : <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
      <div className="lg:col-span-5 space-y-4">{agreements.map(agreement => <button key={agreement.id} onClick={() => void loadDeliverables(agreement)} className={cn('w-full text-left p-6 rounded-3xl border transition-all', selected?.id === agreement.id ? 'border-primary/40 bg-primary/10' : 'border-white/10 bg-white/[0.03] hover:border-primary/20')}><div className="flex justify-between gap-4"><span className="font-bold text-heaven-text">{agreement.title}</span><span className="text-[10px] uppercase tracking-widest text-primary">{agreement.status.replace('_', ' ')}</span></div><p className="mt-3 text-xs text-heaven-muted">Budget: {agreement.terms?.budget || 'Defined in agreement'}</p></button>)}</div>
      {selected && <Card className="lg:col-span-7 p-8 border-white/10 bg-white/[0.03] rounded-3xl"><div className="flex justify-between items-start gap-5"><div><h2 className="text-2xl font-bold text-heaven-text">{selected.title}</h2><p className="mt-2 text-sm text-heaven-muted">Status: {selected.status.replace('_', ' ')}</p></div><div className="flex gap-2">{['proposed', 'creator_accepted', 'brand_accepted'].includes(selected.status) && <Button onClick={() => void accept()} disabled={saving} variant="primary" className="gap-2"><CheckCircle size={16} /> Accept</Button>}<Button onClick={() => void downloadAgreement()} variant="secondary" className="gap-2"><FileCheck size={16} /> PDF</Button></div></div>
        {isCreator && ['creator_accepted', 'brand_accepted', 'active'].includes(selected.status) && <form onSubmit={sendDeliverable} className="mt-8 space-y-4 border-t border-white/10 pt-8"><h3 className="font-bold text-heaven-text">Upload deliverable</h3><Input required value={submission.title} onChange={e => setSubmission({ ...submission, title: e.target.value })} placeholder="Deliverable title" /><input required type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime" onChange={e => setSubmission({ ...submission, files: Array.from(e.target.files || []) })} className="w-full text-sm text-heaven-muted" /><p className="text-xs text-heaven-muted">Up to 5 private files, 50 MB each. Download links expire after 5 minutes.</p><textarea required value={submission.description} onChange={e => setSubmission({ ...submission, description: e.target.value })} placeholder="Describe what was delivered" className="w-full min-h-24 p-4 rounded-2xl bg-black/30 border border-white/10 text-white" /><Button type="submit" disabled={saving} variant="primary" className="gap-2"><Send size={16} /> Upload version</Button></form>}
        <div className="mt-8 border-t border-white/10 pt-8"><h3 className="font-bold text-heaven-text mb-4">Deliverable history</h3>{deliverables.length === 0 ? <p className="text-sm text-heaven-muted">No submissions yet.</p> : <div className="space-y-3">{deliverables.map(item => <div key={item.id} className="p-4 rounded-2xl bg-black/20 border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4"><div><p className="font-bold text-heaven-text">v{item.version} · {item.title}</p><p className="text-xs text-heaven-muted mt-1">{item.status.replace('_', ' ')}</p>{item.attachments?.map((_attachment, index) => <button key={index} onClick={() => void downloadAttachment(item, index)} className="block mt-2 text-xs text-primary hover:underline">Download attachment {index + 1}</button>)}</div>{!isCreator && ['submitted', 'in_review'].includes(item.status) && <div className="flex gap-2"><Button onClick={() => void review(item, 'approved')} variant="primary" className="text-xs"><CheckCircle size={14} /></Button><Button onClick={() => void review(item, 'changes_requested')} variant="secondary" className="text-xs"><Clock size={14} /></Button><Button onClick={() => void review(item, 'rejected')} variant="secondary" className="text-xs"><XCircle size={14} /></Button></div>}</div>)}</div>}</div>
      </Card>}
    </div>}
  </div>;
}
