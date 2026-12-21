import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const INITIAL = {
  pkId: '',
  branchId: '',
  branchName: '',
  memName: '',
  fatherName: '',
  contactNo: '',
  address: '',
  formFee: '100.00',
};

export default function FormMemRegistPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [branches, setBranches] = useState([]);
  const [filterBranch, setFilterBranch] = useState('');
  const [rows, setRows] = useState([]);
  const [totalFee, setTotalFee] = useState('0.00');
  const [form, setForm] = useState(INITIAL);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  async function loadRows(branchId = filterBranch) {
    const res = await apiFetch(`/api/members/form-reg?branchId=${encodeURIComponent(branchId)}`);
    setRows(res.rows || []);
    setTotalFee(res.totalFee || '0.00');
  }

  useEffect(() => {
    apiFetch('/api/members/lookups')
      .then((lk) => {
        const list = lk.branches || [];
        setBranches(list);
        const initFilter = pickInitialBranchId(user, list);
        setFilterBranch(initFilter);
        if (list.length) {
          setForm((prev) => ({
            ...prev,
            branchId: prev.branchId || list[0].Branch_ID,
            branchName: prev.branchName || list[0].Branch,
          }));
        }
        return loadRows(initFilter);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [user]);

  async function handleFilterChange(val) {
    setFilterBranch(val);
    try {
      await loadRows(val);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.branchId || !form.memName.trim()) {
      return setStatus({ type: 'warning', message: 'Branch and Member Name are required.' });
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/form-reg', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setStatus({ type: 'success', message: res.message });
      setForm({
        ...INITIAL,
        branchId: branches[0]?.Branch_ID || '',
        branchName: branches[0]?.Branch || '',
      });
      await loadRows(filterBranch);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(pkId) {
    if (!window.confirm('Delete this form entry?')) return;
    try {
      const res = await apiFetch(`/api/members/form-reg/${pkId}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadRows(filterBranch);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Form Registration" subtitle="Entry / Form Reg." />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading">
          <h4 className="panel-title">{form.pkId ? `Update Form #${form.pkId}` : 'New Form Sale Entry'}</h4>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select
                  className="form-control input-sm"
                  value={form.branchId}
                  onChange={(e) => {
                    const b = branches.find((x) => x.Branch_ID === e.target.value);
                    setForm({ ...form, branchId: e.target.value, branchName: b?.Branch || '' });
                  }}
                >
                  {branches.map((b) => (
                    <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Applicant Name *</label>
                <input className="form-control input-sm" value={form.memName} onChange={(e) => setForm({ ...form, memName: e.target.value })} required />
              </div>
              <div className="col-md-3 form-group">
                <label>Father Name</label>
                <input className="form-control input-sm" value={form.fatherName} onChange={(e) => setForm({ ...form, fatherName: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Contact No</label>
                <input className="form-control input-sm" maxLength={15} value={form.contactNo} onChange={(e) => setForm({ ...form, contactNo: e.target.value })} />
              </div>
            </div>
            <div className="row">
              <div className="col-md-6 form-group">
                <label>Address</label>
                <input className="form-control input-sm" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Form Fee</label>
                <input className="form-control input-sm" type="number" step="0.01" value={form.formFee} onChange={(e) => setForm({ ...form, formFee: e.target.value })} />
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
              {busy ? 'Saving...' : form.pkId ? 'Update' : 'Submit Form'}
            </button>
            {form.pkId && (
              <button className="btn btn-default btn-sm" type="button" style={{ marginLeft: 8 }} onClick={() => setForm(INITIAL)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Form List ({rows.length}) — Total Fee: Rs. {totalFee}</h4>
          <select className="form-control input-sm" style={{ width: 220 }} value={filterBranch} onChange={(e) => handleFilterChange(e.target.value)}>
            {isAdmin && <option value="All">All Branches</option>}
            {branches.map((b) => (
              <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>
            ))}
          </select>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Form ID</th>
                <th>Branch</th>
                <th>Applicant Name</th>
                <th>Father Name</th>
                <th>Contact</th>
                <th>Address</th>
                <th>Form Fee</th>
                <th>Entry Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.Pk_Id}>
                  <td>{r.Pk_Id}</td>
                  <td>{r.BranchName}</td>
                  <td>{r.MemName}</td>
                  <td>{r.FatherName}</td>
                  <td>{r.ContactNo}</td>
                  <td>{r.Address}</td>
                  <td>{r.FormFee}</td>
                  <td>{r.EntryDate ? String(r.EntryDate).slice(0, 10) : ''}</td>
                  <td>
                    <button
                      className="btn btn-xs btn-info"
                      onClick={() =>
                        setForm({
                          pkId: String(r.Pk_Id),
                          branchId: r.Branch_Id || '',
                          branchName: r.BranchName || '',
                          memName: r.MemName || '',
                          fatherName: r.FatherName || '',
                          contactNo: r.ContactNo || '',
                          address: r.Address || '',
                          formFee: String(r.FormFee || '0'),
                        })
                      }
                    >
                      Edit
                    </button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.Pk_Id)}>Delete</button>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} className="text-center">No records found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
