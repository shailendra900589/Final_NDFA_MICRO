import useAutoRead from '../../api/useAutoRead';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function ReceiptsPaymentsReportPage({ defaultMode = 'all' }) {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const today = new Date().toISOString().slice(0, 10);
  const [init, setInit] = useState(null);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [mode, setMode] = useState(defaultMode);
  const [accountCode, setAccountCode] = useState('All');
  const [parties, setParties] = useState([]);
  const [data, setData] = useState({ receipts: [], payments: [], totalReceipt: '0.00', totalPayment: '0.00', closingBalance: '0.00' });
  const [status, setStatus] = useState({ type: '', message: '' });

  const runSearch = useAutoRead(
    init ? `/api/accounting/rp-report?fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}&branchId=${encodeURIComponent(branchId)}&accountCode=${encodeURIComponent(accountCode)}&mode=${encodeURIComponent(mode)}` : null,
    setData,
    setStatus,
    () => { setData({ receipts: [], payments: [], totalReceipt: '0.00', totalPayment: '0.00', closingBalance: '0.00' }); },
  );

  useEffect(() => {
    setMode(defaultMode);
    apiFetch('/api/accounting/init')
      .then((ini) => {
        setInit(ini);
        const initB = pickInitialBranchId(user, ini.branches || []);
        setBranchId(initB);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [defaultMode, user]);

  useEffect(() => {
    const b = branchId === 'All' ? (init?.branches?.[0]?.Branch_ID || '001') : branchId;
    if (!init || !branchId) return;
    const controller = new AbortController();
    apiFetch(`/api/accounting/branch-accounts?branchId=${encodeURIComponent(b)}&all=1`, { signal: controller.signal })
      .then((res) => setParties(mode === 'all' ? res.parties : res.banks))
      .catch(() => {});
    return () => controller.abort();
  }, [branchId, mode, init]);

  return (
    <div>
      <PageHeader
        title={defaultMode === 'all' ? 'Receipts & Payments (R/P) Report' : 'Cash / Bank Balance Report'}
        subtitle={defaultMode === 'all' ? 'Accounts / R/P Report' : 'Accounts / Cash-Bank Balance'}
      />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-body">
          <div className="row">
            <div className="col-md-2 form-group"><label>From Date</label><input type="date" className="form-control input-sm" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></div>
            <div className="col-md-2 form-group"><label>To Date</label><input type="date" className="form-control input-sm" value={toDate} onChange={(e) => setToDate(e.target.value)} /></div>
            <div className="col-md-2 form-group">
              <label>Branch</label>
              <select className="form-control input-sm" value={branchId} onChange={(e) => { setAccountCode('All'); setBranchId(e.target.value); }}>
                {isAdmin && <option value="All">All Branches</option>}
                {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
              </select>
            </div>
            <div className="col-md-2 form-group">
              <label>Book Mode</label>
              <select className="form-control input-sm" value={mode} onChange={(e) => { setMode(e.target.value); setAccountCode('All'); }}>
                <option value="all">All (Cash + Bank)</option>
                <option value="cash">Cash Book Only</option>
                <option value="bank">Bank Book Only</option>
              </select>
            </div>
            <div className="col-md-2 form-group">
              <label>Ledger / Account</label>
              <select className="form-control input-sm" value={accountCode} onChange={(e) => setAccountCode(e.target.value)}>
                <option value="All">All</option>
                {(parties || []).map((p) => <option key={p.account_code} value={p.account_code}>{p.account_name}</option>)}
              </select>
            </div>
            <div className="col-md-2 form-group" style={{ paddingTop: 20 }}>
              <button className="btn btn-primary btn-sm" onClick={() => runSearch()}>Search</button>{' '}
              <button className="btn btn-default btn-sm" onClick={() => window.print()}>Print</button>
            </div>
          </div>
        </div>
      </div>

      <div className="row">
        <div className="col-md-6">
          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Receipts (Dr) — Total: Rs. {data.totalReceipt}</h4></div>
            <div className="panel-body table-responsive">
              <table className="table table-bordered table-condensed">
                <thead><tr><th>Date</th><th>Voucher</th><th>Particular / Source</th><th>Amount</th></tr></thead>
                <tbody>
                  {(data.receipts || []).map((r, i) => (
                    <tr key={i}><td>{r.date1}</td><td>{r.voucherno}</td><td>{r.ByAccount_Name}<br /><small className="text-muted">{r.narration} ({r.FromTable})</small></td><td>{r.AmountDr}</td></tr>
                  ))}
                  {!data.receipts?.length && <tr><td colSpan={4} className="text-center">No receipts.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div className="col-md-6">
          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Payments (Cr) — Total: Rs. {data.totalPayment} | Net: Rs. {data.closingBalance}</h4></div>
            <div className="panel-body table-responsive">
              <table className="table table-bordered table-condensed">
                <thead><tr><th>Date</th><th>Voucher</th><th>Particular / Source</th><th>Amount</th></tr></thead>
                <tbody>
                  {(data.payments || []).map((p, i) => (
                    <tr key={i}><td>{p.date1}</td><td>{p.voucherno}</td><td>{p.ByAccount_Name}<br /><small className="text-muted">{p.narration} ({p.FromTable})</small></td><td>{p.AmountCr}</td></tr>
                  ))}
                  {!data.payments?.length && <tr><td colSpan={4} className="text-center">No payments.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
