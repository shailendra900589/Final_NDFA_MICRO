import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function DeleteDisbursementPage() {
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState([]);
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    apiFetch('/api/recovery/init')
      .then((res) => {
        setBranches(res.branches || []);
        setBranchId(res.branches?.[0]?.Branch_ID || '');
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function loadRows(bId = branchId) {
    if (!bId) return;
    const d = await apiFetch(`/api/recovery/utils/deletable-disbursements?branchId=${encodeURIComponent(bId)}`);
    setRows(d.rows || []);
    setSelected([]);
  }

  useEffect(() => {
    loadRows(branchId).catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [branchId]);

  function isChecked(r) {
    return selected.some((x) => x.loanId === r.LoanId);
  }

  function toggle(r) {
    setSelected((prev) =>
      isChecked(r)
        ? prev.filter((x) => x.loanId !== r.LoanId)
        : [...prev, { loanId: r.LoanId, memberId: r.Member_id, appNo: r.appNo }]
    );
  }

  async function handleDelete() {
    if (!selected.length) return;
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch('/api/recovery/utils/delete-disbursements', {
        method: 'POST',
        body: JSON.stringify({ items: selected }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadRows(branchId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Delete Disbursement" subtitle="Utilities / Delete Disbursement" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h4 className="panel-title">Disbursed Loans Without Payments ({rows.length})</h4>
          <div style={{ display: 'flex', gap: 6 }}>
            <select className="form-control input-sm" value={branchId} onChange={(e) => { setBranchId(e.target.value); }}>
              {branches.map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
            </select>
          </div>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th style={{ width: 35 }}>
                  <input
                    type="checkbox"
                    checked={rows.length > 0 && selected.length === rows.length}
                    onChange={(e) => setSelected(e.target.checked ? rows.map((r) => ({ loanId: r.LoanId, memberId: r.Member_id, appNo: r.appNo })) : [])}
                  />
                </th>
                <th>Loan ID</th>
                <th>Member ID</th>
                <th>App No</th>
                <th>Customer</th>
                <th>Branch</th>
                <th>Plan</th>
                <th>Disb Date</th>
                <th>Voucher</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.LoanId}>
                  <td><input type="checkbox" checked={isChecked(r)} onChange={() => toggle(r)} /></td>
                  <td>{r.LoanId}</td>
                  <td>{r.Member_id}</td>
                  <td>{r.appNo}</td>
                  <td>{r.Name}</td>
                  <td>{r.Branch}</td>
                  <td>{r.Prod_Name}</td>
                  <td>{r.DisbDateFmt}</td>
                  <td>{r.VoucherNos}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} className="text-center">No deletable disbursements found in this filter.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="panel-footer">
          <button className="btn btn-danger btn-sm" disabled={!selected.length} onClick={handleDelete}>
            DELETE SELECTED ({selected.length})
          </button>
        </div>
      </div>
    </div>
  );
}
