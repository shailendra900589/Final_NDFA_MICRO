import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function NewLedgerApprovalPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [init, setInit] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState([]);
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadRows(b = branchId) {
    const res = await apiFetch(`/api/accounting/ledger-approvals?branchId=${encodeURIComponent(b)}`);
    setRows(res.rows || []);
    setSelected([]);
  }

  useEffect(() => {
    apiFetch('/api/accounting/init')
      .then((ini) => {
        setInit(ini);
        const initB = pickInitialBranchId(user, ini.branches || []);
        setBranchId(initB);
        const def = ini.hoBanks?.[0]?.account_code;
        if (def) setBankCode(String(def));
        return loadRows(initB);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [user]);

  function isChecked(r) {
    return selected.some((x) => x.entryid === r.entryid);
  }

  function toggle(r) {
    setSelected((prev) =>
      isChecked(r) ? prev.filter((x) => x.entryid !== r.entryid) : [...prev, { entryid: r.entryid, voucherno: r.voucherno, loanId: r.LoanId }]
    );
  }

  async function handleApprove() {
    if (!selected.length) return setStatus({ type: 'warning', message: 'Select atleast one record from list then try again' });
    try {
      const res = await apiFetch('/api/accounting/ledger-approvals', {
        method: 'POST',
        body: JSON.stringify({ items: selected, bankCode }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadRows(branchId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="New Ledger Approval (Branch Bank Receipts)" subtitle="Approval / Ledger Approval" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h4 className="panel-title">Pending Branch Bank Receipt Vouchers ({rows.length})</h4>
          <div style={{ display: 'flex', gap: 6 }}>
            <select className="form-control input-sm" value={branchId} onChange={(e) => { setBranchId(e.target.value); loadRows(e.target.value); }}>
              {isAdmin && <option value="All">All Branches</option>}
              {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
            </select>
            <select className="form-control input-sm" value={bankCode} onChange={(e) => setBankCode(e.target.value)}>
              <option value="">-- Select HO Bank --</option>
              {(init?.hoBanks || []).map((b) => <option key={b.account_code} value={b.account_code}>{b.account_name}</option>)}
            </select>
            <button className="btn btn-success btn-sm" disabled={!selected.length} onClick={handleApprove}>Approve Selected ({selected.length})</button>
          </div>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th style={{ width: 35 }}>
                  <input type="checkbox" checked={rows.length > 0 && selected.length === rows.length} onChange={(e) => setSelected(e.target.checked ? rows.map((r) => ({ entryid: r.entryid, voucherno: r.voucherno, loanId: r.LoanId })) : [])} />
                </th>
                <th>Voucher #</th>
                <th>Date</th>
                <th>Branch</th>
                <th>Loan ID</th>
                <th>Member</th>
                <th>Account</th>
                <th>Amount</th>
                <th>Narration</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.entryid}>
                  <td><input type="checkbox" checked={isChecked(r)} onChange={() => toggle(r)} /></td>
                  <td>{r.voucherno}</td>
                  <td>{r.dateFmt}</td>
                  <td>{r.BranchID}</td>
                  <td>{r.LoanId}</td>
                  <td>{r.MemberName} ({r.Member_id})</td>
                  <td>{r.account_name}</td>
                  <td>{r.amount}</td>
                  <td>{r.narration}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} className="text-center">No pending ledger approvals found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
