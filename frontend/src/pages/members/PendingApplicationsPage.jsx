import useAutoRead from '../../api/useAutoRead';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';
import { istToday } from '../../utils/dateIst';

export default function PendingApplicationsPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [appNoFilter, setAppNoFilter] = useState('');
  const [rows, setRows] = useState([]);
  const [reasons, setReasons] = useState([]);
  const [selected, setSelected] = useState([]);
  const [reason, setReason] = useState('');
  const [decisionDate, setDecisionDate] = useState(istToday);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  const loadPending = useAutoRead(
    branchId ? `/api/members/approvals/pending?branchId=${encodeURIComponent(branchId)}&appNo=${encodeURIComponent(appNoFilter)}` : null,
    (res) => {
      setRows(res.rows || []);
      setReasons(res.reasons || []);
      setSelected([]);
    },
    setStatus,
    () => { setRows([]); setSelected([]); },
  );

  useEffect(() => {
    apiFetch('/api/members/lookups')
      .then((lk) => {
        const list = lk.branches || [];
        setBranches(list);
        const initB = pickInitialBranchId(user, list);
        setBranchId(initB);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [user]);

  function isSelected(r) {
    return selected.some((x) => x.memberId === r.Member_Id && x.appNo === r.appNo);
  }

  function toggleRow(r) {
    setSelected((prev) =>
      isSelected(r)
        ? prev.filter((x) => !(x.memberId === r.Member_Id && x.appNo === r.appNo))
        : [...prev, { memberId: r.Member_Id, appNo: r.appNo }]
    );
  }

  async function decide(decision) {
    if (!selected.length) return setStatus({ type: 'warning', message: 'Select atleast one record from list then try again' });
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/approvals/pending', {
        method: 'POST',
        body: JSON.stringify({ items: selected, decision, reason, date: decisionDate }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadPending();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Pending Applications Approval" subtitle="Approval / Pending Applications" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Pending Loan Applications ({rows.length})</h4>
          <div style={{ display: 'flex', gap: 6 }}>
            <select className="form-control input-sm" value={branchId} onChange={(e) => { setBranchId(e.target.value); }}>
              {isAdmin && <option value="All">All Branches</option>}
              {branches.map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
            </select>
            <input className="form-control input-sm" placeholder="App No..." value={appNoFilter} onChange={(e) => setAppNoFilter(e.target.value)} />
            <button className="btn btn-default btn-sm" onClick={() => loadPending()}>Search</button>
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
                    onChange={(e) => setSelected(e.target.checked ? rows.map((r) => ({ memberId: r.Member_Id, appNo: r.appNo })) : [])}
                  />
                </th>
                <th>Member ID</th>
                <th>App No</th>
                <th>Name</th>
                <th>Mobile</th>
                <th>Branch</th>
                <th>Plan</th>
                <th>Loan Amt</th>
                <th>KYC Docs (Img/Adh/Pan)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.Member_Id}_${r.appNo}`}>
                  <td><input type="checkbox" checked={isSelected(r)} onChange={() => toggleRow(r)} /></td>
                  <td>{r.Member_Id}</td>
                  <td>{r.appNo}</td>
                  <td>{r.Name}</td>
                  <td>{r.mobile}</td>
                  <td>{r.Branch}</td>
                  <td>{r.Prod_Name}</td>
                  <td>{r.Prod_Amo}</td>
                  <td>{r.ImageStatus}/{r.AadhaarStatus}/{r.PanStatus}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} className="text-center">No pending applications found.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="panel-footer" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="date" className="form-control input-sm" style={{ width: 150 }} value={decisionDate} onChange={(e) => setDecisionDate(e.target.value)} />
          <select className="form-control input-sm" style={{ width: 220 }} value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">-- Disapproval Reason (if any) --</option>
            {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <button className="btn btn-success btn-sm" disabled={busy || !selected.length} onClick={() => decide('approve')}>Approve ({selected.length})</button>
          <button className="btn btn-danger btn-sm" disabled={busy || !selected.length} onClick={() => decide('disapprove')}>Disapprove</button>
        </div>
      </div>
    </div>
  );
}
