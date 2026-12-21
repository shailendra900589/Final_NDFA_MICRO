import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const INITIAL = {
  srNo: '',
  empCode: '',
  branch: '',
  designation: '',
  name: '',
  fatherName: '',
  mobileNo: '',
  dob: '',
  joiningDate: '',
  emailId: '',
  address: '',
  city: '',
  pinCode: '',
  aadharNo: '',
  panNo: '',
  basicSalary: '0',
  fixedAllowance: '0',
  fixedDeduction: '0',
  incomeTax: '0',
  casualLeaves: '12',
  sickLeaves: '6',
  privilegeLeave: '0',
  maternityLeave: '0',
  paternityLeave: '0',
  mandatoryLeave: '0',
  extraOrdinaryLeave: '0',
};

export default function HrmEmployeeRegPage() {
  const [init, setInit] = useState(null);
  const [form, setForm] = useState(INITIAL);
  const [photo, setPhoto] = useState(null);
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadAll() {
    const [ini, nxt] = await Promise.all([apiFetch('/api/hrm/init'), apiFetch('/api/hrm/employees/next-code')]);
    setInit(ini);
    setForm((prev) => ({
      ...prev,
      empCode: prev.srNo ? prev.empCode : nxt.nextCode,
      branch: prev.branch || ini.branches?.[0]?.Branch || '',
      designation: prev.designation || ini.designations?.[0]?.Designation || '',
    }));
  }

  useEffect(() => {
    loadAll().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v ?? ''));
      if (photo) fd.append('photo', photo);
      const res = await apiFetch('/api/hrm/employees', { method: 'POST', body: fd });
      setStatus({ type: 'success', message: res.message });
      setForm(INITIAL);
      setPhoto(null);
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function handleDelete(srNo) {
    if (!window.confirm('Delete this employee?')) return;
    try {
      const res = await apiFetch(`/api/hrm/employees/${srNo}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="HRM Employee Registration" subtitle="HRM / Employee Registration" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">{form.srNo ? `Edit Employee (${form.empCode})` : `Register Employee (${form.empCode})`}</h4></div>
        <form onSubmit={handleSave}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-2 form-group"><label>Emp Code</label><input className="form-control input-sm" value={form.empCode} readOnly /></div>
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select className="form-control input-sm" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })}>
                  {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Designation *</label>
                <select className="form-control input-sm" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })}>
                  {(init?.designations || []).map((d) => <option key={d.Id} value={d.Designation}>{d.Designation}</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group"><label>Full Name *</label><input className="form-control input-sm" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
            </div>

            <div className="row">
              <div className="col-md-3 form-group"><label>Father Name</label><input className="form-control input-sm" value={form.fatherName} onChange={(e) => setForm({ ...form, fatherName: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Mobile No *</label><input className="form-control input-sm" value={form.mobileNo} onChange={(e) => setForm({ ...form, mobileNo: e.target.value })} required /></div>
              <div className="col-md-2 form-group"><label>DOB</label><input type="date" className="form-control input-sm" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Joining Date</label><input type="date" className="form-control input-sm" value={form.joiningDate} onChange={(e) => setForm({ ...form, joiningDate: e.target.value })} /></div>
              <div className="col-md-3 form-group"><label>Email ID</label><input type="email" className="form-control input-sm" value={form.emailId} onChange={(e) => setForm({ ...form, emailId: e.target.value })} /></div>
            </div>

            <div className="row">
              <div className="col-md-3 form-group"><label>Address</label><input className="form-control input-sm" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>City</label><input className="form-control input-sm" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
              <div className="col-md-1 form-group"><label>Pincode</label><input className="form-control input-sm" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Aadhaar No</label><input className="form-control input-sm" value={form.aadharNo} onChange={(e) => setForm({ ...form, aadharNo: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>PAN No</label><input className="form-control input-sm" value={form.panNo} onChange={(e) => setForm({ ...form, panNo: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Basic Salary</label><input type="number" step="0.01" className="form-control input-sm" value={form.basicSalary} onChange={(e) => setForm({ ...form, basicSalary: e.target.value })} /></div>
            </div>

            <div className="row">
              <div className="col-md-2 form-group"><label>Fixed Allowance</label><input type="number" className="form-control input-sm" value={form.fixedAllowance} onChange={(e) => setForm({ ...form, fixedAllowance: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Fixed Deduction</label><input type="number" className="form-control input-sm" value={form.fixedDeduction} onChange={(e) => setForm({ ...form, fixedDeduction: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Income Tax</label><input type="number" className="form-control input-sm" value={form.incomeTax} onChange={(e) => setForm({ ...form, incomeTax: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Casual Leaves</label><input type="number" className="form-control input-sm" value={form.casualLeaves} onChange={(e) => setForm({ ...form, casualLeaves: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Sick Leaves</label><input type="number" className="form-control input-sm" value={form.sickLeaves} onChange={(e) => setForm({ ...form, sickLeaves: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Privilege Leaves</label><input type="number" className="form-control input-sm" value={form.privilegeLeave} onChange={(e) => setForm({ ...form, privilegeLeave: e.target.value })} /></div>
            </div>

            <div className="row">
              <div className="col-md-2 form-group"><label>Maternity Leave</label><input type="number" className="form-control input-sm" value={form.maternityLeave} onChange={(e) => setForm({ ...form, maternityLeave: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Paternity Leave</label><input type="number" className="form-control input-sm" value={form.paternityLeave} onChange={(e) => setForm({ ...form, paternityLeave: e.target.value })} /></div>
              <div className="col-md-2 form-group"><label>Mandatory Leave</label><input type="number" className="form-control input-sm" value={form.mandatoryLeave} onChange={(e) => setForm({ ...form, mandatoryLeave: e.target.value })} /></div>
              <div className="col-md-3 form-group"><label>Extraordinary Leave</label><input type="number" className="form-control input-sm" value={form.extraOrdinaryLeave} onChange={(e) => setForm({ ...form, extraOrdinaryLeave: e.target.value })} /></div>
              <div className="col-md-3 form-group"><label>Photo</label><input type="file" className="form-control input-sm" onChange={(e) => setPhoto(e.target.files?.[0] || null)} /></div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">{form.srNo ? 'Update Employee' : 'Save Employee'}</button>
            {form.srNo && <button type="button" className="btn btn-default btn-sm" style={{ marginLeft: 8 }} onClick={() => setForm(INITIAL)}>Cancel</button>}
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Registered Employees ({(init?.employees || []).length})</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead><tr><th>Photo</th><th>Emp Code</th><th>Name</th><th>Designation</th><th>Branch</th><th>Mobile</th><th>Basic Salary</th><th>Actions</th></tr></thead>
            <tbody>
              {(init?.employees || []).map((e) => (
                <tr key={e.SrNo}>
                  <td><img src={e.Photo && e.Photo !== 'No file Choosen...' ? `/EmployeePhoto/${e.Photo}` : '/EmployeePhoto/DefImage.png'} alt="" style={{ height: 32, width: 32, objectFit: 'cover' }} /></td>
                  <td>{e.EmpCode}</td>
                  <td>{e.Name}</td>
                  <td>{e.Designation}</td>
                  <td>{e.Branch}</td>
                  <td>{e.MobileNo}</td>
                  <td>{e.BasicSalary}</td>
                  <td>
                    <button className="btn btn-xs btn-info" onClick={() => setForm({
                      srNo: e.SrNo, empCode: e.EmpCode, branch: e.Branch || '', designation: e.Designation || '', name: e.Name || '',
                      fatherName: e.FatherName || '', mobileNo: e.MobileNo || '', dob: e.DobIso || '', joiningDate: e.JoinIso || '',
                      emailId: e.EmailId || '', address: e.Address || '', city: e.City || '', pinCode: e.PinCode || '',
                      aadharNo: e.AadharNo || '', panNo: e.PanNo || '', basicSalary: String(e.BasicSalary || '0'),
                      fixedAllowance: String(e.fixed_allowance || '0'), fixedDeduction: String(e.fixed_deduction || '0'), incomeTax: String(e.income_tax || '0'),
                      casualLeaves: String(e.CasualLeaves || '0'), sickLeaves: String(e.SickLeaves || '0'), privilegeLeave: String(e.privilege_leave || '0'),
                      maternityLeave: String(e.maternity_leave || '0'), paternityLeave: String(e.paternity_leave || '0'), mandatoryLeave: String(e.mandatory_leave || '0'),
                      extraOrdinaryLeave: String(e.extra_ordinary_leave || '0'),
                    })}>Edit</button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(e.SrNo)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
