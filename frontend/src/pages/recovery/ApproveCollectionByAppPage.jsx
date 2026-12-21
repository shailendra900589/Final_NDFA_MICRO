import useAutoRead from '../../api/useAutoRead';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchName } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function ApproveCollectionByAppPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [branches, setBranches] = useState([]);
  const [branch, setBranch] = useState('');
  const [collectorId, setCollectorId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [rows, setRows] = useState([]);
  const [amounts, setAmounts] = useState({});
  const [status, setStatus] = useState({ type: '', message: '' });

  const loadRows = useAutoRead(
    branch ? `/api/recovery/app-collections?branch=${encodeURIComponent(branch)}&collectorId=${encodeURIComponent(collectorId)}&fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}` : null,
    (res) => {
      setRows(res.rows || []);
      const map = {};
      (res.rows || []).forEach((r) => {
        map[r.id] = String(r.PaidAmount || '0');
      });
      setAmounts(map);
    },
    setStatus,
    () => { setRows([]); },
  );

  useEffect(() => {
    apiFetch('/api/recovery/init')
      .then((init) => {
        const list = init.branches || [];
        setBranches(list);
        const initB = pickInitialBranchName(user, list) || 'All';
        setBranch(initB);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [user]);

  async function decide(r, action) {
    try {
      const res = await apiFetch('/api/recovery/app-collections/decide', {
        method: 'POST',
        body: JSON.stringify({
          id: r.id,
          loanId: r.LoanID,
          collectorId: r.CollectorId,
          collectedAmt: amounts[r.id],
          action,
        }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadRows();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  const totalPaid = rows.reduce((a, r) => a + Number(r.PaidAmount || 0), 0).toFixed(2);

  return (
    <div>
      <PageHeader title="Approve Collection By Mobile App" subtitle="Entry / App Collection Approval" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h4 className="panel-title">Pending Mobile App Collections ({rows.length}) — Total: Rs. {totalPaid}</h4>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <select className="form-control input-sm" style={{ width: 170 }} value={branch} onChange={(e) => setBranch(e.target.value)}>
              {isAdmin && <option value="All">All Branches</option>}
              {branches.map((b) => <option key={b.Branch_ID} value={b.Branch}>{b.Branch}</option>)}
            </select>
            <input className="form-control input-sm" style={{ width: 120 }} placeholder="Collector ID" value={collectorId} onChange={(e) => setCollectorId(e.target.value)} />
            <input className="form-control input-sm" type="date" style={{ width: 140 }} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            <input className="form-control input-sm" type="date" style={{ width: 140 }} value={toDate} onChange={(e) => setToDate(e.target.value)} />
            <button className="btn btn-default btn-sm" onClick={() => loadRows()}>Search</button>
          </div>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>ID</th>
                <th>Collector ID</th>
                <th>Member</th>
                <th>Loan ID</th>
                <th>Branch</th>
                <th>Date</th>
                <th>Payable</th>
                <th>Paid So Far</th>
                <th>Collected Amt</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{r.CollectorId}</td>
                  <td>{r.Name} ({r.MemberId})</td>
                  <td>{r.LoanID}</td>
                  <td>{r.Branch}</td>
                  <td>{r.PaymentDateFmt}</td>
                  <td>{r.PayableAmount}</td>
                  <td>{r.TotalPaidSoFar}</td>
                  <td style={{ width: 120 }}>
                    <input className="form-control input-sm" type="number" step="0.01" value={amounts[r.id] || ''} onChange={(e) => setAmounts({ ...amounts, [r.id]: e.target.value })} />
                  </td>
                  <td style={{ width: 150 }}>
                    <button className="btn btn-xs btn-success" onClick={() => decide(r, 'approve')}>Approve</button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => decide(r, 'reject')}>Reject</button>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={10} className="text-center">No pending app collections found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
