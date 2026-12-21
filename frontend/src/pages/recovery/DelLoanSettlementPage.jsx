import useAutoRead from '../../api/useAutoRead';
import React, { useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function DelLoanSettlementPage() {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  const loadRows = useAutoRead(
    `/api/recovery/utils/settled-loans?search=${encodeURIComponent(search)}`,
    (res) => {
      setRows(res.rows || []);
    },
    setStatus,
    () => { setRows([]); },
  );


  async function handleDelete(loanId) {
    if (!window.confirm(`Delete settlement for Loan ${loanId} and reopen as Sanctioned?`)) return;
    try {
      const res = await apiFetch('/api/recovery/utils/delete-settlement', {
        method: 'POST',
        body: JSON.stringify({ loanId }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadRows();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Delete Loan Settlement" subtitle="Utilities / Delete Settlement" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Settled Loans ({rows.length})</h4>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="form-control input-sm" placeholder="Search Loan / App / Name..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <button className="btn btn-default btn-sm" onClick={() => loadRows()}>Search</button>
          </div>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Loan ID</th>
                <th>Member ID</th>
                <th>App No</th>
                <th>Name</th>
                <th>Branch</th>
                <th>Settlement Date</th>
                <th>Plan Amt</th>
                <th>Settled Amt</th>
                <th>Type</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.loan_id}>
                  <td>{r.loan_id}</td>
                  <td>{r.memid}</td>
                  <td>{r.appNo}</td>
                  <td>{r.Name}</td>
                  <td>{r.branch}</td>
                  <td>{r.dateFmt}</td>
                  <td>{r.ProdAmo}</td>
                  <td>{r.SettAmount}</td>
                  <td>{r.remarkFin}</td>
                  <td>
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.loan_id)}>Delete Settlement</button>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={10} className="text-center">No settled loans found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
