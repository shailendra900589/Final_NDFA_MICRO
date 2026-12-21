import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function RecoveryChequePage() {
  const [rows, setRows] = useState([]);
  const [decisions, setDecisions] = useState({});
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadRows() {
    const res = await apiFetch('/api/recovery/cheques');
    setRows(res.rows || []);
    const map = {};
    (res.rows || []).forEach((r) => {
      map[`${r.loan_id}_${r.sNo}`] = 'Clear';
    });
    setDecisions(map);
  }

  useEffect(() => {
    loadRows().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function handleUpdate(r) {
    const k = `${r.loan_id}_${r.sNo}`;
    try {
      const res = await apiFetch('/api/recovery/cheques/update', {
        method: 'POST',
        body: JSON.stringify({ loanId: r.loan_id, sNo: r.sNo, decision: decisions[k] || 'Clear', payDate: r.payDateIso }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadRows();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Recovery Cheque Status (Clear / Bounce)" subtitle="Entry / Cheque Recovery Status" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Pending Cheque Recoveries ({rows.length})</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Loan ID</th>
                <th>EMI #</th>
                <th>Member</th>
                <th>Branch</th>
                <th>Paid Amt</th>
                <th>Late Fee</th>
                <th>Cheque / UTR</th>
                <th>Due Date</th>
                <th>Decision</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const k = `${r.loan_id}_${r.sNo}`;
                return (
                  <tr key={k}>
                    <td>{r.loan_id}</td>
                    <td>{r.sNo}</td>
                    <td>{r.MemName} ({r.MemID})</td>
                    <td>{r.branchName}</td>
                    <td>{r.PaidAmt}</td>
                    <td>{r.LateFeeAmt}</td>
                    <td>{r.UTRNo}</td>
                    <td>{r.InsDateFmt}</td>
                    <td>
                      <select className="form-control input-sm" value={decisions[k] || 'Clear'} onChange={(e) => setDecisions({ ...decisions, [k]: e.target.value })}>
                        <option value="Clear">Clear</option>
                        <option value="Bounce">Bounce</option>
                      </select>
                    </td>
                    <td>
                      <button className="btn btn-xs btn-primary" onClick={() => handleUpdate(r)}>Update</button>
                    </td>
                  </tr>
                );
              })}
              {!rows.length && <tr><td colSpan={10} className="text-center">No pending cheque recoveries found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
