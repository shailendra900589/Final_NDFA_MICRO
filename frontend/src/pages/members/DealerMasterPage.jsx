import useAutoRead from '../../api/useAutoRead';
import React, { useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const INITIAL = {
  pkId: '',
  memName: '',
  address: '',
  contactNo: '',
  firmPanNo: '',
  authPerson: '',
  authPersonAddress: '',
  authMobileNo: '',
  authAltMobileNo: '',
  dealerGSTNumber: '',
  gstYear: '',
  payMode: 'NEFT',
  bankAccNo: '',
  accHoldName: '',
  bankName: '',
  bankBranch: '',
  ifscCode: '',
  cancelChequeNo: '',
  ownerAadharNo: '',
  ownerPanNo: '',
  otherDocNo: '',
  formFee: '0',
};

export default function DealerMasterPage() {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(INITIAL);
  const [files, setFiles] = useState({});
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  const loadDealers = useAutoRead(
    `/api/members/dealers?search=${encodeURIComponent(search)}`,
    (res) => {
      setRows(res.rows || []);
    },
    setStatus,
    () => { setRows([]); },
  );


  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.memName.trim()) {
      return setStatus({ type: 'warning', message: 'Dealer / Firm Name is required.' });
    }
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v ?? ''));
      ['chequeImg', 'ownerAadharImg', 'ownerPanImg', 'otherDocImg'].forEach((k) => {
        if (files[k]) fd.append(k, files[k]);
      });
      const res = await apiFetch('/api/members/dealers', { method: 'POST', body: fd });
      setStatus({ type: 'success', message: res.message });
      setForm(INITIAL);
      setFiles({});
      await loadDealers();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(pkId) {
    if (!window.confirm('Delete this dealer?')) return;
    try {
      const res = await apiFetch(`/api/members/dealers/${pkId}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadDealers();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Dealer Master" subtitle="Entry / Dealer Master" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading">
          <h4 className="panel-title">{form.pkId ? `Edit Dealer #${form.pkId}` : 'Register New Dealer'}</h4>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-4 form-group">
                <label>Dealer / Firm Name *</label>
                <input className="form-control input-sm" value={form.memName} onChange={(e) => setForm({ ...form, memName: e.target.value })} required />
              </div>
              <div className="col-md-4 form-group">
                <label>Address</label>
                <input className="form-control input-sm" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Contact No</label>
                <input className="form-control input-sm" value={form.contactNo} onChange={(e) => setForm({ ...form, contactNo: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Firm PAN No</label>
                <input className="form-control input-sm" value={form.firmPanNo} onChange={(e) => setForm({ ...form, firmPanNo: e.target.value })} />
              </div>
            </div>

            <div className="row">
              <div className="col-md-3 form-group">
                <label>Authorized Person</label>
                <input className="form-control input-sm" value={form.authPerson} onChange={(e) => setForm({ ...form, authPerson: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Auth Person Address</label>
                <input className="form-control input-sm" value={form.authPersonAddress} onChange={(e) => setForm({ ...form, authPersonAddress: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Auth Mobile No</label>
                <input className="form-control input-sm" value={form.authMobileNo} onChange={(e) => setForm({ ...form, authMobileNo: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Dealer GST No</label>
                <input className="form-control input-sm" value={form.dealerGSTNumber} onChange={(e) => setForm({ ...form, dealerGSTNumber: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Pay Mode</label>
                <select className="form-control input-sm" value={form.payMode} onChange={(e) => setForm({ ...form, payMode: e.target.value })}>
                  <option value="NEFT">NEFT</option>
                  <option value="RTGS">RTGS</option>
                  <option value="IMPS">IMPS</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
            </div>

            <div className="row">
              <div className="col-md-3 form-group">
                <label>Bank Account No</label>
                <input className="form-control input-sm" value={form.bankAccNo} onChange={(e) => setForm({ ...form, bankAccNo: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Account Holder Name</label>
                <input className="form-control input-sm" value={form.accHoldName} onChange={(e) => setForm({ ...form, accHoldName: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Bank Name</label>
                <input className="form-control input-sm" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Bank Branch</label>
                <input className="form-control input-sm" value={form.bankBranch} onChange={(e) => setForm({ ...form, bankBranch: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>IFSC Code</label>
                <input className="form-control input-sm" value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} />
              </div>
            </div>

            <div className="row">
              <div className="col-md-3 form-group">
                <label>Cancelled Cheque Image</label>
                <input type="file" className="form-control input-sm" onChange={(e) => setFiles({ ...files, chequeImg: e.target.files?.[0] })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Owner Aadhaar Upload</label>
                <input type="file" className="form-control input-sm" onChange={(e) => setFiles({ ...files, ownerAadharImg: e.target.files?.[0] })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Owner PAN Upload</label>
                <input type="file" className="form-control input-sm" onChange={(e) => setFiles({ ...files, ownerPanImg: e.target.files?.[0] })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Other Document Upload</label>
                <input type="file" className="form-control input-sm" onChange={(e) => setFiles({ ...files, otherDocImg: e.target.files?.[0] })} />
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
              {busy ? 'Saving...' : form.pkId ? 'Update Dealer' : 'Save Dealer'}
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
          <h4 className="panel-title">Dealer List ({rows.length})</h4>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="form-control input-sm" placeholder="Search Dealer..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <button className="btn btn-default btn-sm" type="button" onClick={() => loadDealers()}>Search</button>
          </div>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Code</th>
                <th>Dealer Name</th>
                <th>Contact</th>
                <th>Auth Person</th>
                <th>Bank / IFSC</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.Pk_Id}>
                  <td>{r.DealerCode}</td>
                  <td>{r.MemName}</td>
                  <td>{r.ContactNo}</td>
                  <td>{r.AuthPerson}</td>
                  <td>{r.BankName} {r.IfscCode ? `(${r.IfscCode})` : ''}</td>
                  <td>{r.ApproveStatus}</td>
                  <td>
                    <button
                      className="btn btn-xs btn-info"
                      onClick={() => setForm({
                        pkId: String(r.Pk_Id),
                        memName: r.MemName || '',
                        address: r.Address || '',
                        contactNo: r.ContactNo || '',
                        firmPanNo: r.FirmPanNo || '',
                        authPerson: r.AuthPerson || '',
                        authPersonAddress: r.AuthPersonAddress || '',
                        authMobileNo: r.AuthMobileNo || '',
                        authAltMobileNo: r.AuthAltMobileNo || '',
                        dealerGSTNumber: r.DealerGSTNumber || '',
                        gstYear: r.GSTYear || '',
                        payMode: r.PayMode || 'NEFT',
                        bankAccNo: r.BankAccNo || '',
                        accHoldName: r.AccHoldName || '',
                        bankName: r.BankName || '',
                        bankBranch: r.BankBranch || '',
                        ifscCode: r.IfscCode || '',
                        cancelChequeNo: r.CancelChequeNo || '',
                        ownerAadharNo: r.OwnerAadharNo || '',
                        ownerPanNo: r.OwnerPanNo || '',
                        otherDocNo: r.OtherDocNo || '',
                        formFee: String(r.FormFee || '0'),
                      })}
                    >
                      Edit
                    </button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.Pk_Id)}>Delete</button>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={7} className="text-center">No dealers found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
