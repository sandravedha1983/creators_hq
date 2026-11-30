import { useEffect, useState } from 'react'
import Topbar from '../components/Topbar'
import { getAdminOperations, reviewAffiliateOpportunity, reviewDigitalProduct, reviewService, decideRefund, decidePayout, decideDispute } from '../api'

const Action = ({ label, onClick, tone = 'btn-primary' }) => <button className={`btn btn-sm ${tone}`} onClick={onClick}>{label}</button>
const ReviewTable = ({ title, rows, columns, actions }) => <div className="card"><div className="card-header"><h3>{title}</h3><span className="badge badge-muted">{rows.length}</span></div><div className="table-wrap"><table><thead><tr>{columns.map(column => <th key={column}>{column}</th>)}<th>Actions</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}>{columns.map(column => <td key={column}>{String(row[column.toLowerCase().replaceAll(' ', '_')] ?? row[column] ?? '—')}</td>)}<td className="actions-cell">{actions(row)}</td></tr>)}</tbody></table></div></div>

export default function OperationsPage() {
  const [data, setData] = useState({ affiliates: [], products: [], services: [], refunds: [], payouts: [], disputes: [] })
  const reload = () => getAdminOperations().then(response => setData(response.data.data || data)).catch(() => {})
  useEffect(() => { reload() }, [])
  const act = (request) => request.then(reload).catch(() => {})
  return <><Topbar title="Financial Operations" subtitle="Moderation, refunds, payouts and disputes" /><div className="page-content">
    <ReviewTable title="Affiliate opportunities" rows={data.affiliates} columns={['Title', 'Status', 'Commission_value']} actions={row => row.status === 'pending_review' && <><Action label="Approve" onClick={() => act(reviewAffiliateOpportunity(row.id, 'approved'))} /><Action label="Reject" tone="btn-danger" onClick={() => act(reviewAffiliateOpportunity(row.id, 'rejected'))} /></>} />
    <ReviewTable title="Digital products" rows={data.products} columns={['Title', 'Status', 'Price']} actions={row => row.status === 'pending_review' && <><Action label="Approve" onClick={() => act(reviewDigitalProduct(row.id, 'approved'))} /><Action label="Reject" tone="btn-danger" onClick={() => act(reviewDigitalProduct(row.id, 'rejected'))} /></>} />
    <ReviewTable title="Creator services" rows={data.services} columns={['Title', 'Status', 'Price']} actions={row => row.status === 'pending_review' && <><Action label="Approve" onClick={() => act(reviewService(row.id, 'published'))} /><Action label="Reject" tone="btn-danger" onClick={() => act(reviewService(row.id, 'rejected'))} /></>} />
    <ReviewTable title="Refund requests" rows={data.refunds} columns={['Amount', 'Status', 'Reason']} actions={row => row.status === 'requested' && <><Action label="Approve" onClick={() => act(decideRefund(row.id, 'approve'))} /><Action label="Reject" tone="btn-danger" onClick={() => act(decideRefund(row.id, 'reject'))} /></>} />
    <ReviewTable title="Payout requests" rows={data.payouts} columns={['Amount', 'Status', 'Currency']} actions={row => row.status === 'pending' && <><Action label="Approve" onClick={() => act(decidePayout(row.id, 'approve'))} /><Action label="Reject" tone="btn-danger" onClick={() => act(decidePayout(row.id, 'reject'))} /></>} />
    <ReviewTable title="Disputes" rows={data.disputes} columns={['Resource_type', 'Status', 'Reason']} actions={row => !['closed', 'rejected'].includes(row.status) && <><Action label="Review" onClick={() => act(decideDispute(row.id, 'under_review', 'Admin review started'))} /><Action label="Close" tone="btn-danger" onClick={() => act(decideDispute(row.id, 'closed', 'Closed by admin'))} /></>} />
  </div></>
}
