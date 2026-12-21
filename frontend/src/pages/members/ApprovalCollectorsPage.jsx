import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function ApprovalCollectorsPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState([]);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  async function loadPending(bId = branchId) {
    const res = await apiFetch(`/api/members/collectors/pending?branchId=${encodeURIComponent(bId)}`);
    setRows(res.rows || []);
    setSelected([]);
  }

  useEffect(() => {
    apiFetch('/api/members/lookups')
      .then((lk) => {
        const list = lk.branches || [];
        setBranches(list);
        const initB = pickInitialBranchId(user, list);
        setBranchId(initB);
        return loadPending(initB);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [user]);

  function toggleAll(checked) {
    setSelected(checked ? rows.map((r) => r.CollectorId) : []);
  }

  function toggleOne(id) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function decide(decision) {
    if (!selected.length) {
      return setStatus({ type: 'warning', message: 'Select at least one collector.' });
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/collectors/approve', {
        method: 'POST',
        body: JSON.stringify({ collectorIds: selected, decision }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadPending(branchId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Approve Collectors" subtitle="Entry / Collector Approval" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Pending Collector Registrations ({rows.length})</h4>
          <select className="form-control input-sm" style={{ width: 220 }} value={branchId} onChange={(e) => { setBranchId(e.target.value); loadPending(e.target.value); }}>
            {isAdmin && <option value="All">All Branches</option>}
            {branches.map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
          </select>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th style={{ width: 35 }}>
                  <input type="checkbox" checked={rows.length > 0 && selected.length === rows.length} onChange={(e) => toggleAll(e.target.checked)} />
                </th>
                <th>Collector ID</th>
                <th>Name</th>
                <th>Mobile</th>
                <th>Father Name</th>
                <th>Branch</th>
                <th>Address</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.CollectorId}>
                  <td><input type="checkbox" checked={selected.includes(r.CollectorId)} onChange={() => toggleOne(r.CollectorId)} /></td>
                  <td>{r.CollectorId}</td>
                  <td>{r.Name}</td>
                  <td>{r.MobileNo}</td>
                  <td>{r.FatherName}</td>
                  <td>{r.Branch}</td>
                  <td>{r.Address}</td>
                  <td>{r.CollectorStatus}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={8} className="text-center">No pending collectors found.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="panel-footer">
          <button className="btn btn-success btn-sm" disabled={busy || !selected.length} onClick={() => decide('approve')}>
            Approve Selected ({selected.length})
          </button>{' '}
          <button className="btn btn-danger btn-sm" disabled={busy || !selected.length} onClick={() => decide('reject')}>
            Reject Selected
          </button>
        </div>
      </div>
    </div>
  );
}
