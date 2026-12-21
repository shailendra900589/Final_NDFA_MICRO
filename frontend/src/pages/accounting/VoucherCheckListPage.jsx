import ReceiptReport from './ReceiptReport';
import useAutoRead from '../../api/useAutoRead';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const LABELS = {
  'cash-receipt': 'Receipt Voucher Report',
  'cash-payment': 'Payment Voucher Report',
  'bank-receipt': 'Bank Receipt Voucher Report',
  'bank-payment': 'Bank Payment Voucher Report',
  journal: 'Journal Voucher Report',
  contra: 'Contra Voucher Report',
  'branch-to-branch': 'Branch To Branch Fund Transfer Report',
};

export default function VoucherCheckListPage({ type = 'cash-receipt' }) {
  if (type.endsWith('-receipt') || type==='cash-payment') return <ReceiptReport key={type} type={type} />;
  return <OtherChecklist type={type} />;
}

function OtherChecklist({type}) {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const today = new Date().toISOString().slice(0, 10);
  const [init, setInit] = useState(null);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [accountCode, setAccountCode] = useState('All');
  const [cashierCode, setCashierCode] = useState('All');
  const [parties, setParties] = useState([]);
  const [data, setData] = useState({ rows: [], totalAmount: '0.00', totalDr: '0.00', totalCr: '0.00' });
  const [status, setStatus] = useState({ type: '', message: '' });

  const runSearch = useAutoRead(
    init ? `/api/accounting/checklist?type=${encodeURIComponent(type)}&fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}&branchId=${encodeURIComponent(branchId)}&accountCode=${encodeURIComponent(accountCode)}&cashierCode=${encodeURIComponent(cashierCode)}` : null,
    setData,
    setStatus,
    () => { setData({ rows: [], totalAmount: '0.00', totalDr: '0.00', totalCr: '0.00' }); },
  );

  useEffect(() => {
    apiFetch('/api/accounting/init')
      .then((ini) => {
        setInit(ini);
        const initB = pickInitialBranchId(user, ini.branches || []);
        setBranchId(initB);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [type, user]);

  useEffect(() => {
    const b = branchId === 'All' ? (init?.branches?.[0]?.Branch_ID || '001') : branchId;
    if (!init || !branchId) return;
    const controller = new AbortController();
    apiFetch(`/api/accounting/branch-accounts?branchId=${encodeURIComponent(b)}&all=1`, { signal: controller.signal })
      .then((res) => setParties(res.parties || []))
      .catch(() => {});
    return () => controller.abort();
  }, [branchId, init]);

  function downloadCsv() {
    const rows = data.rows || [];
    if (!rows.length) return;
    const cols = Object.keys(rows[0]);
    const csv = [cols.join(','), ...rows.map((r) => cols.map((k) => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${type}-report-${fromDate}-to-${toDate}.csv`;
    a.click();
  }

  const isDouble = type === 'journal' || type === 'contra' || type === 'branch-to-branch';
  const rows = data.rows || [];

  return (
    <div>
      <PageHeader title={LABELS[type] || 'Voucher Report'} subtitle={`Accounts / ${LABELS[type]}`} />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Filters</h4></div>
        <div className="panel-body">
          <div className="row">
            <div className="col-md-2 form-group"><label>From Date</label><input type="date" className="form-control input-sm" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></div>
            <div className="col-md-2 form-group"><label>To Date</label><input type="date" className="form-control input-sm" value={toDate} onChange={(e) => setToDate(e.target.value)} /></div>
            <div className="col-md-3 form-group">
              <label>Branch</label>
              <select className="form-control input-sm" value={branchId} onChange={(e) => { setAccountCode('All'); setBranchId(e.target.value); }}>
                {isAdmin && <option value="All">All Branches</option>}
                {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
              </select>
            </div>
            <div className="col-md-3 form-group">
              <label>Account Head</label>
              <select className="form-control input-sm" value={accountCode} onChange={(e) => setAccountCode(e.target.value)}>
                <option value="All">All Accounts</option>
                {parties.map((p) => <option key={p.account_code} value={p.account_code}>{p.account_name}</option>)}
              </select>
            </div>
            <div className="col-md-2 form-group" style={{ paddingTop: 20 }}>
              <button className="btn btn-primary btn-sm" onClick={() => runSearch()}>Search</button>{' '}
              <button className="btn btn-success btn-sm" onClick={downloadCsv}>Excel</button>{' '}
              <button className="btn btn-default btn-sm" onClick={() => window.print()}>Print</button>
            </div>
          </div>
        </div>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading">
          <h4 className="panel-title">
            Results ({rows.length}) — {isDouble ? `Dr: Rs. ${data.totalDr} | Cr: Rs. ${data.totalCr}` : `Total: Rs. ${data.totalAmount}`}
          </h4>
        </div>
        <div className="panel-body table-responsive">
          {type === 'journal' ? (
            <table className="table table-bordered table-striped table-condensed">
              <thead><tr><th>Voucher #</th><th>Date</th><th>Account</th><th>Against</th><th>Narration</th><th>Debit</th><th>Credit</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}><td>{r.voucherno}</td><td>{r.dateFmt}</td><td>{r.acount} ({r.account_Code})</td><td>{r.FromAccount}</td><td>{r.narration}</td><td>{r.debit_amount}</td><td>{r.credit_amount}</td></tr>
                ))}
              </tbody>
            </table>
          ) : type === 'contra' || type === 'branch-to-branch' ? (
            <table className="table table-bordered table-striped table-condensed">
              <thead><tr><th>Voucher #</th><th>Date</th><th>From Branch</th><th>Credit Account</th><th>To Branch</th><th>Debit Account</th><th>Narration</th><th>Amount</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}><td>{r.voucherno}</td><td>{r.VoucherDate}</td><td>{r.CreditBranch}</td><td>{r.creditAccount}</td><td>{r.DebitBranch}</td><td>{r.debitAccount}</td><td>{r.narration}</td><td>{r.credit_amount}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="table table-bordered table-striped table-condensed">
              <thead><tr><th>Voucher #</th><th>Date</th><th>Branch</th>{type.startsWith('bank') && <th>Bank / Chq</th>}<th>Account</th><th>Narration</th><th>Amount</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.entryid}>
                    <td>{r.voucherno}</td>
                    <td>{r.dateFmt}</td>
                    <td>{r.BranchName || r.BranchID}</td>
                    {type.startsWith('bank') && <td>{r.bank_name} {r.chequeno ? `(${r.chequeno})` : ''}</td>}
                    <td>{r.account_name}</td>
                    <td>{r.narration}</td>
                    <td>{r.amount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!rows.length && <div className="text-center text-muted" style={{ padding: 15 }}>No vouchers found for selected criteria.</div>}
        </div>
      </div>
    </div>
  );
}
