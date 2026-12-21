import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const META = {
  journal: { title: 'Journal Voucher', sub: 'Accounts / Journal Voucher' },
  contra: { title: 'Contra Voucher', sub: 'Accounts / Contra Voucher' },
  'branch-contra': { title: 'Branch To Branch Fund Transfer', sub: 'Accounts / Branch Contra Voucher' },
  'branch-login': { title: 'Branch To Head Office Fund Transfer', sub: 'Accounts / Branch Login Voucher' },
};

export default function DoubleVoucherPage({ type = 'journal' }) {
  const isBranchTransfer = type === 'branch-contra' || type === 'branch-login';
  const [init, setInit] = useState(null);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [drBranchId, setDrBranchId] = useState('');
  const [crBranchId, setCrBranchId] = useState('');
  const [drAccounts, setDrAccounts] = useState([]);
  const [crAccounts, setCrAccounts] = useState([]);
  const [drAccountCode, setDrAccountCode] = useState('');
  const [drAccountName, setDrAccountName] = useState('');
  const [crAccountCode, setCrAccountCode] = useState('');
  const [crAccountName, setCrAccountName] = useState('');
  const [amount, setAmount] = useState('');
  const [narration, setNarration] = useState('');
  const [rows, setRows] = useState([]);
  const [pendingContra, setPendingContra] = useState([]);
  const [status, setStatus] = useState({ type: '', message: '' });

  async function refreshGrids(bId = crBranchId, d = date) {
    if (!bId) return;
    const [vRes, pRes] = await Promise.all([
      apiFetch(`/api/accounting/vouchers?type=${type === 'branch-login' ? 'branch-login' : type === 'journal' ? 'journal' : 'contra'}&branchId=${encodeURIComponent(bId)}&date=${encodeURIComponent(d)}`),
      type === 'branch-contra' ? apiFetch('/api/accounting/branch-contra/pending') : Promise.resolve({ rows: [] }),
    ]);
    setRows(vRes.rows || []);
    setPendingContra(pRes.rows || []);
  }

  useEffect(() => {
    setStatus({ type: '', message: '' });
    apiFetch('/api/accounting/init')
      .then((res) => {
        setInit(res);
        const first = res.branches?.[0]?.Branch_ID || '';
        const ho = res.branches?.find((x) => x.Branch_ID === '001')?.Branch_ID || first;
        setCrBranchId(first);
        setDrBranchId(type === 'branch-login' ? ho : first);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [type]);

  useEffect(() => {
    if (!drBranchId) return;
    apiFetch(`/api/accounting/branch-accounts?branchId=${encodeURIComponent(drBranchId)}&all=1`)
      .then((res) => {
        const list = type === 'journal' ? res.parties : res.banks;
        setDrAccounts(list || []);
        if (list?.length) {
          setDrAccountCode(String(list[0].account_code));
          setDrAccountName(list[0].account_name);
        }
      })
      .catch(() => {});
  }, [drBranchId, type]);

  useEffect(() => {
    if (!crBranchId) return;
    apiFetch(`/api/accounting/branch-accounts?branchId=${encodeURIComponent(crBranchId)}&all=1`)
      .then((res) => {
        const list = type === 'journal' ? res.parties : res.banks;
        setCrAccounts(list || []);
        if (list?.length) {
          setCrAccountCode(String(list[0].account_code));
          setCrAccountName(list[0].account_name);
        }
      })
      .catch(() => {});
    refreshGrids(crBranchId, date).catch(() => {});
  }, [crBranchId, type, date]);

  async function handleSave(e) {
    e.preventDefault();
    try {
      const payload = type === 'journal'
        ? { branchId: crBranchId, date, drAccountCode, drAccountName, crAccountCode, crAccountName, debitAmount: amount, creditAmount: amount, drNarration: narration, crNarration: narration }
        : { branchId: crBranchId, crBranchId, drBranchId, date, drAccountCode, drAccountName, crAccountCode, crAccountName, amount, narration };
      const res = await apiFetch(`/api/accounting/vouchers/${type}`, { method: 'POST', body: JSON.stringify(payload) });
      setStatus({ type: 'success', message: res.message });
      setAmount('');
      setNarration('');
      await refreshGrids(crBranchId, date);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function decideBranch(contraId, action) {
    try {
      const res = await apiFetch('/api/accounting/branch-contra/decide', { method: 'POST', body: JSON.stringify({ contraId, action }) });
      setStatus({ type: 'success', message: res.message });
      await refreshGrids(crBranchId, date);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  const m = META[type] || META.journal;

  return (
    <div>
      <PageHeader title={m.title} subtitle={m.sub} />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">New {m.title}</h4></div>
        <form onSubmit={handleSave}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-2 form-group">
                <label>Date *</label>
                <input type="date" className="form-control input-sm" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="col-md-3 form-group">
                <label>{isBranchTransfer ? 'From Branch (Credit) *' : 'Branch *'}</label>
                <select className="form-control input-sm" value={crBranchId} onChange={(e) => { setCrBranchId(e.target.value); if (!isBranchTransfer) setDrBranchId(e.target.value); }}>
                  {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              {isBranchTransfer && (
                <div className="col-md-3 form-group">
                  <label>To Branch (Debit) *</label>
                  <select className="form-control input-sm" value={drBranchId} onChange={(e) => setDrBranchId(e.target.value)}>
                    {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                  </select>
                </div>
              )}
              <div className="col-md-2 form-group">
                <label>Amount *</label>
                <input type="number" step="0.01" className="form-control input-sm" value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </div>
            </div>

            <div className="row">
              <div className="col-md-4 form-group">
                <label>Debit Account (Receiving / Expense) *</label>
                <select
                  className="form-control input-sm"
                  value={drAccountCode}
                  onChange={(e) => {
                    const a = drAccounts.find((x) => String(x.account_code) === e.target.value);
                    setDrAccountCode(e.target.value);
                    setDrAccountName(a?.account_name || '');
                  }}
                >
                  {drAccounts.map((a) => <option key={a.account_code} value={a.account_code}>{a.account_name} ({a.account_code})</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Credit Account (Giving / Income) *</label>
                <select
                  className="form-control input-sm"
                  value={crAccountCode}
                  onChange={(e) => {
                    const a = crAccounts.find((x) => String(x.account_code) === e.target.value);
                    setCrAccountCode(e.target.value);
                    setCrAccountName(a?.account_name || '');
                  }}
                >
                  {crAccounts.map((a) => <option key={a.account_code} value={a.account_code}>{a.account_name} ({a.account_code})</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Narration *</label>
                <input className="form-control input-sm" value={narration} onChange={(e) => setNarration(e.target.value)} required />
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">Save {m.title}</button>
          </div>
        </form>
      </div>

      {type === 'branch-contra' && pendingContra.length > 0 && (
        <div className="panel panel-default">
          <div className="panel-heading"><h4 className="panel-title">Pending Branch Transfer Approvals ({pendingContra.length})</h4></div>
          <div className="panel-body table-responsive">
            <table className="table table-bordered table-striped table-condensed">
              <thead>
                <tr><th>Contra ID</th><th>Date</th><th>Voucher</th><th>From (Cr)</th><th>To (Dr)</th><th>Amount</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {pendingContra.map((r) => (
                  <tr key={r.Contraid}>
                    <td>{r.Contraid}</td>
                    <td>{r.dateFmt}</td>
                    <td>{r.voucherno}</td>
                    <td>{r.crAccount} ({r.crBranchId})</td>
                    <td>{r.drAccount} ({r.drBranchId})</td>
                    <td>{r.credit_amount}</td>
                    <td>{r.status}</td>
                    <td>
                      <button className="btn btn-xs btn-success" onClick={() => decideBranch(r.Contraid, 'approve')}>Approve</button>{' '}
                      <button className="btn btn-xs btn-danger" onClick={() => decideBranch(r.Contraid, 'reject')}>Reject</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Entries on {date} ({rows.length})</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr><th>Voucher #</th><th>Date</th><th>Account / From</th><th>Narration</th><th>Dr Amount</th><th>Cr Amount</th></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.voucherno}</td>
                  <td>{r.dateFmt || (r.date1 ? String(r.date1).slice(0, 10) : '')}</td>
                  <td>{r.acount || `${r.crAccount || ''} -> ${r.drAccount || ''}`}</td>
                  <td>{r.narration}</td>
                  <td>{r.debit_amount || 0}</td>
                  <td>{r.credit_amount || 0}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={6} className="text-center">No entries found for {date}.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
