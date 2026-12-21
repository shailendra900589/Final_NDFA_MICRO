import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function AccountingDashboardPage() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    apiFetch('/api/accounting/dashboard')
      .then((res) => setData(res))
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  const cards = data ? [
    { label: 'Cash Receipts Today', val: `Rs. ${data.cashReceiptToday?.tot || 0}`, sub: `${data.cashReceiptToday?.cnt || 0} vouchers`, to: '/cash-reciept-check-list' },
    { label: 'Cash Payments Today', val: `Rs. ${data.cashPaymentToday?.tot || 0}`, sub: `${data.cashPaymentToday?.cnt || 0} vouchers`, to: '/cash-payment-check-list' },
    { label: 'Pending Ledger Approvals', val: data.pendingBranchLedgers || 0, sub: 'Branch Bank Receipts', to: '/new-ledger-approval' },
    { label: 'Pending Branch Transfers', val: data.pendingBranchContra || 0, sub: 'Branch Contra Requests', to: '/branch-contra-voucher' },
  ] : [];

  return (
    <div>
      <PageHeader title="Accounting Summary Dashboard" subtitle="Accounts / Dashboard" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="row">
        {cards.map((c) => (
          <div className="col-md-4" key={c.label} style={{ marginBottom: 15 }}>
            <div className="panel panel-default">
              <div className="panel-heading"><h4 className="panel-title">{c.label}</h4></div>
              <div className="panel-body">
                <h3 style={{ margin: '4px 0 6px' }}>{c.val}</h3>
                <div className="text-muted">{c.sub}</div>
                <div style={{ marginTop: 10 }}>
                  <Link className="btn btn-xs btn-primary" to={c.to}>Open</Link>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
