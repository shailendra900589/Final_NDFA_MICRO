import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const INITIAL = {
  foId: '',
  branch: '',
  position: '',
  name: '',
  fatherName: '',
  mobileNo: '',
  refMobileNo: '',
  email: '',
  dob: '',
  joinDate: '',
  nationality: 'Indian',
  address: '',
  introId: '09999999',
  panno: '',
  aadharno: '',
  bankaccNo: '',
  bankaccName: '',
  bankName: '',
  bankBranch: '',
  bankIfscCode: '',
};

export default function AgentMasterPage() {
  const [lookups, setLookups] = useState(null);
  const [rows, setRows] = useState([]);
  const [searchFo, setSearchFo] = useState('');
  const [searchDate, setSearchDate] = useState('');
  const [form, setForm] = useState(INITIAL);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  const version = React.useRef(0);
  const timer = React.useRef(null);
  async function loadAll(foId = searchFo, joinDate = searchDate) {
    clearTimeout(timer.current);
    const current = ++version.current;
    const [lk, ag] = await Promise.all([
      apiFetch('/api/members/lookups'),
      apiFetch(`/api/members/agents?foId=${encodeURIComponent(foId)}&joinDate=${encodeURIComponent(joinDate)}`),
    ]);
    if (current !== version.current) return;
    setLookups(lk);
    setRows(ag.rows || []);
    setForm((prev) => ({
      ...prev,
      branch: prev.branch || lk.branches?.[0]?.Branch || '',
      position: prev.position || lk.designations?.[0]?.Position || '',
    }));
  }

  useEffect(() => {
    timer.current = setTimeout(() => loadAll().catch(err => setStatus({ type: 'danger', message: err.message })), 250);
    return () => { clearTimeout(timer.current); version.current++; };
  }, [searchFo, searchDate]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.position) {
      return setStatus({ type: 'warning', message: 'Employee Name and Designation are required.' });
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/agents', { method: 'POST', body: JSON.stringify(form) });
      setStatus({ type: 'success', message: `${res.message} (ID: ${res.foId})` });
      setForm({
        ...INITIAL,
        branch: lookups?.branches?.[0]?.Branch || '',
        position: lookups?.designations?.[0]?.Position || '',
      });
      await loadAll('', '');
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(foId) {
    if (!window.confirm(`Delete employee/FO ${foId}?`)) return;
    try {
      const res = await apiFetch(`/api/members/agents/${encodeURIComponent(foId)}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Employee / Field Officer Registration" subtitle="Entry / Employee Registration" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading">
          <h4 className="panel-title">{form.foId ? `Edit Employee (${form.foId})` : 'New Employee / Agent'}</h4>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select className="form-control input-sm" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })}>
                  {(lookups?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Designation *</label>
                <select className="form-control input-sm" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })}>
                  {(lookups?.designations || []).map((d) => <option key={d.DesRank} value={d.Position}>{d.Position}</option>)}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Employee Name *</label>
                <input className="form-control input-sm" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div className="col-md-3 form-group">
                <label>Father Name</label>
                <input className="form-control input-sm" value={form.fatherName} onChange={(e) => setForm({ ...form, fatherName: e.target.value })} />
              </div>
            </div>

            <div className="row">
              <div className="col-md-2 form-group">
                <label>Mobile No</label>
                <input className="form-control input-sm" value={form.mobileNo} onChange={(e) => setForm({ ...form, mobileNo: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Join Date</label>
                <input className="form-control input-sm" type="date" value={form.joinDate} onChange={(e) => setForm({ ...form, joinDate: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>DOB</label>
                <input className="form-control input-sm" type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Aadhaar No</label>
                <input className="form-control input-sm" value={form.aadharno} onChange={(e) => setForm({ ...form, aadharno: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>PAN No</label>
                <input className="form-control input-sm" value={form.panno} onChange={(e) => setForm({ ...form, panno: e.target.value })} />
              </div>
            </div>

            <div className="row">
              <div className="col-md-4 form-group">
                <label>Address</label>
                <input className="form-control input-sm" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Bank Acc No</label>
                <input className="form-control input-sm" value={form.bankaccNo} onChange={(e) => setForm({ ...form, bankaccNo: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Bank Name</label>
                <input className="form-control input-sm" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>IFSC Code</label>
                <input className="form-control input-sm" value={form.bankIfscCode} onChange={(e) => setForm({ ...form, bankIfscCode: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Intro ID</label>
                <input className="form-control input-sm" value={form.introId} onChange={(e) => setForm({ ...form, introId: e.target.value })} />
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
              {busy ? 'Saving...' : form.foId ? 'Update Employee' : 'Save Employee'}
            </button>
            {form.foId && (
              <button className="btn btn-default btn-sm" type="button" style={{ marginLeft: 8 }} onClick={() => setForm(INITIAL)}>Cancel</button>
            )}
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Employees / Field Officers ({rows.length})</h4>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="form-control input-sm" placeholder="FO ID..." value={searchFo} onChange={(e) => setSearchFo(e.target.value)} />
            <input className="form-control input-sm" type="date" value={searchDate} onChange={(e) => setSearchDate(e.target.value)} />
            <button className="btn btn-default btn-sm" type="button" onClick={() => loadAll(searchFo, searchDate)}>Filter</button>
          </div>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>FO ID</th>
                <th>Name</th>
                <th>Designation</th>
                <th>Branch</th>
                <th>Mobile</th>
                <th>Join Date</th>
                <th>Password</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.FO_ID}>
                  <td>{r.FO_ID}</td>
                  <td>{r.Name}</td>
                  <td>{r.position}</td>
                  <td>{r.Branch}</td>
                  <td>{r.MobileNo}</td>
                  <td>{r.joinDateFmt}</td>
                  <td>{r.Psw}</td>
                  <td>
                    <button
                      className="btn btn-xs btn-info"
                      onClick={() => setForm({
                        foId: r.FO_ID,
                        branch: r.Branch || '',
                        position: r.position || '',
                        name: r.Name || '',
                        fatherName: r.FatherName || '',
                        mobileNo: String(r.MobileNo || ''),
                        refMobileNo: r.RefMobileNo || '',
                        email: r.Email || '',
                        dob: r.DOB ? String(r.DOB).slice(0, 10) : '',
                        joinDate: r.joinDate ? String(r.joinDate).slice(0, 10) : '',
                        nationality: r.Nationality || 'Indian',
                        address: r.address || '',
                        introId: r.IntroId || '09999999',
                        panno: r.panno || '',
                        aadharno: r.aadharno || '',
                        bankaccNo: r.BankaccNo || '',
                        bankaccName: r.BankaccName || '',
                        bankName: r.BankName || '',
                        bankBranch: r.BankBranch || '',
                        bankIfscCode: r.BankIfscCode || '',
                      })}
                    >
                      Edit
                    </button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.FO_ID)}>Delete</button>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={8} className="text-center">No records found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
