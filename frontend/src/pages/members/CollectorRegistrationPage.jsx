import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const INITIAL = {
  collectorId: '',
  name: '',
  mobileNo: '',
  regDate: '',
  email: '',
  dob: '',
  fatherName: '',
  address: '',
  city: '',
  state: '',
  pinCode: '',
  branchId: '',
  branchName: '',
  designation: 'Collector',
};

export default function CollectorRegistrationPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [lookups, setLookups] = useState(null);
  const [rows, setRows] = useState([]);
  const [nextId, setNextId] = useState('');
  const [filterBranch, setFilterBranch] = useState('');
  const [form, setForm] = useState(INITIAL);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  async function loadAll(branchId = filterBranch) {
    const [lk, col] = await Promise.all([
      apiFetch('/api/members/lookups'),
      apiFetch(`/api/members/collectors?branchId=${encodeURIComponent(branchId)}`),
    ]);
    setLookups(lk);
    setRows(col.rows || []);
    setNextId(col.nextCollectorId || '');
    const initB = branchId || pickInitialBranchId(user, lk.branches || []);
    if (!branchId && initB) setFilterBranch(initB);
    setForm((prev) => ({
      ...prev,
      collectorId: prev.collectorId || col.nextCollectorId || '',
      branchId: prev.branchId || lk.branches?.[0]?.Branch_ID || '',
      branchName: prev.branchName || lk.branches?.[0]?.Branch || '',
    }));
  }

  useEffect(() => {
    const initB = isAdmin ? 'All' : '';
    loadAll(initB).catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [user]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.mobileNo.trim()) {
      return setStatus({ type: 'warning', message: 'Collector Name and Mobile No are required.' });
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/collectors', { method: 'POST', body: JSON.stringify(form) });
      setStatus({ type: 'success', message: res.message });
      setForm({
        ...INITIAL,
        branchId: lookups?.branches?.[0]?.Branch_ID || '',
        branchName: lookups?.branches?.[0]?.Branch || '',
      });
      await loadAll(filterBranch);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(colId) {
    if (!window.confirm(`Delete collector ${colId}?`)) return;
    try {
      const res = await apiFetch(`/api/members/collectors/${encodeURIComponent(colId)}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadAll(filterBranch);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Collector Registration" subtitle="Entry / Collector Reg." />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading">
          <h4 className="panel-title">Collector Form (Auto ID: {form.collectorId || nextId})</h4>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-2 form-group">
                <label>Collector ID</label>
                <input className="form-control input-sm" value={form.collectorId} readOnly />
              </div>
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select
                  className="form-control input-sm"
                  value={form.branchId}
                  onChange={(e) => {
                    const b = lookups?.branches?.find((x) => x.Branch_ID === e.target.value);
                    setForm({ ...form, branchId: e.target.value, branchName: b?.Branch || '' });
                  }}
                >
                  {(lookups?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Collector Name *</label>
                <input className="form-control input-sm" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div className="col-md-2 form-group">
                <label>Mobile No *</label>
                <input className="form-control input-sm" value={form.mobileNo} onChange={(e) => setForm({ ...form, mobileNo: e.target.value })} required />
              </div>
              <div className="col-md-2 form-group">
                <label>Reg. Date</label>
                <input className="form-control input-sm" type="date" value={form.regDate} onChange={(e) => setForm({ ...form, regDate: e.target.value })} />
              </div>
            </div>
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Father Name</label>
                <input className="form-control input-sm" value={form.fatherName} onChange={(e) => setForm({ ...form, fatherName: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Email</label>
                <input className="form-control input-sm" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>DOB</label>
                <input className="form-control input-sm" type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>State</label>
                <input className="form-control input-sm" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Pin Code</label>
                <input className="form-control input-sm" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} />
              </div>
            </div>
            <div className="row">
              <div className="col-md-6 form-group">
                <label>Address</label>
                <input className="form-control input-sm" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>City</label>
                <input className="form-control input-sm" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Designation</label>
                <input className="form-control input-sm" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
              {busy ? 'Saving...' : 'Save Collector'}
            </button>
            <button
              className="btn btn-default btn-sm"
              type="button"
              style={{ marginLeft: 8 }}
              onClick={() => setForm({ ...INITIAL, collectorId: nextId, branchId: lookups?.branches?.[0]?.Branch_ID || '', branchName: lookups?.branches?.[0]?.Branch || '' })}
            >
              Reset / New
            </button>
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Collectors ({rows.length})</h4>
          <select className="form-control input-sm" style={{ width: 220 }} value={filterBranch} onChange={(e) => { setFilterBranch(e.target.value); loadAll(e.target.value); }}>
            {isAdmin && <option value="All">All Branches</option>}
            {(lookups?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
          </select>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Collector ID</th>
                <th>Name</th>
                <th>Mobile</th>
                <th>Branch</th>
                <th>Password</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.CollectorId}>
                  <td>{r.CollectorId}</td>
                  <td>{r.Name}</td>
                  <td>{r.MobileNo}</td>
                  <td>{r.Branch}</td>
                  <td>{r.pass || ''}</td>
                  <td><span className={`label label-${r.CollectorStatus === 'Approved' ? 'success' : r.CollectorStatus === 'Rejected' ? 'danger' : 'warning'}`}>{r.CollectorStatus}</span></td>
                  <td>
                    <button
                      className="btn btn-xs btn-info"
                      onClick={() => setForm({
                        collectorId: r.CollectorId,
                        name: r.Name || '',
                        mobileNo: r.MobileNo || '',
                        regDate: r.RegistrationDate ? String(r.RegistrationDate).slice(0, 10) : '',
                        email: r.Email_Id || '',
                        dob: r.DOB ? String(r.DOB).slice(0, 10) : '',
                        fatherName: r.FatherName || '',
                        address: r.Address || '',
                        city: r.City || '',
                        state: r.State || '',
                        pinCode: r.PinCode || '',
                        branchId: r.BranchID || '',
                        branchName: r.Branch || '',
                        designation: r.Designation || 'Collector',
                      })}
                    >
                      Edit
                    </button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.CollectorId)}>Delete</button>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={7} className="text-center">No collectors found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
