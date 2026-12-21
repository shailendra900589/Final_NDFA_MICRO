import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { toDocUrl } from '../../utils/routes';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const EMPTY = {
  appNo: '',
  memberName: '',
  agent: '',
  bankName: '',
  bankHolderName: '',
  accountNo: '',
  ifscCode: '',
  micrCode: '',
  branchAddress: '',
  chequeNo: '',
  chequeUnit: '',
  productName: '',
  manufacture: '',
  make: '',
  variant: '',
  yearOfManufacture: '',
  exshowroom: '0',
  rtoCharge: '0',
  insurancePremium: '0',
  existingCheque: '',
};

export default function CustBnkVehiclePage() {
  const [members, setMembers] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [chequeFile, setChequeFile] = useState(null);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch('/api/members/bank-vehicle')
      .then((res) => setMembers(res.members || []))
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function selectMember(appNo) {
    if (!appNo) return setForm(EMPTY);
    try {
      const res = await apiFetch(`/api/members/bank-vehicle/${encodeURIComponent(appNo)}`);
      const d = res.detail || {};
      setForm({
        appNo: d.appNo || appNo,
        memberName: `${d.Member_Id || ''} - ${d.Name || ''}`,
        agent: d.Agent || '',
        bankName: d.BankName || '',
        bankHolderName: d.BankaccName || '',
        accountNo: d.BankaccNo || '',
        ifscCode: d.BankIfscCode || '',
        micrCode: d.MICR || '',
        branchAddress: d.BankBranch || '',
        chequeNo: d.ChequeNo || '',
        chequeUnit: d.ChequeUnit || '',
        productName: d.ProductName || '',
        manufacture: d.Manufacture || '',
        make: d.Make || '',
        variant: d.Variant || '',
        yearOfManufacture: d.YearOfManufacture || '',
        exshowroom: String(d.Exshowroom || '0'),
        rtoCharge: String(d.RTOCharge || '0'),
        insurancePremium: String(d.InsurancePremium || '0'),
        existingCheque: d.Chequecopy || d.PDCChequePath || '',
      });
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  const ex = Number(form.exshowroom || 0);
  const gst = +(ex * 0.05).toFixed(2);
  const netCost = +(ex + gst + Number(form.rtoCharge || 0) + Number(form.insurancePremium || 0)).toFixed(2);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.appNo) return setStatus({ type: 'warning', message: 'Please select an application first.' });
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v ?? ''));
      if (chequeFile) fd.append('chequeCopy', chequeFile);
      const res = await apiFetch('/api/members/bank-vehicle', { method: 'POST', body: fd });
      setStatus({ type: 'success', message: `${res.message} (Net Asset Cost: ${res.netAssetCost})` });
      await selectMember(form.appNo);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Customer Bank & Vehicle Details Update" subtitle="Entry / Bank & Vehicle" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading">
          <h4 className="panel-title">Select Approved Application</h4>
        </div>
        <div className="panel-body">
          <div className="row">
            <div className="col-md-5 form-group">
              <label>Member / Application *</label>
              <select className="form-control input-sm" value={form.appNo} onChange={(e) => selectMember(e.target.value)}>
                <option value="">-- Select Member --</option>
                {members.map((m) => (
                  <option key={m.appNo} value={m.appNo}>{m.LoanName} (App: {m.appNo})</option>
                ))}
              </select>
            </div>
            <div className="col-md-4 form-group">
              <label>Customer</label>
              <input className="form-control input-sm" value={form.memberName} readOnly />
            </div>
            <div className="col-md-3 form-group">
              <label>Field Officer / Agent</label>
              <input className="form-control input-sm" value={form.agent} readOnly />
            </div>
          </div>
        </div>
      </div>

      {form.appNo && (
        <form onSubmit={handleSubmit}>
          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Bank & Cheque Information</h4></div>
            <div className="panel-body">
              <div className="row">
                <div className="col-md-3 form-group"><label>Bank Name</label><input className="form-control input-sm" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Account Holder Name</label><input className="form-control input-sm" value={form.bankHolderName} onChange={(e) => setForm({ ...form, bankHolderName: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Account No</label><input className="form-control input-sm" value={form.accountNo} onChange={(e) => setForm({ ...form, accountNo: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>IFSC Code</label><input className="form-control input-sm" value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} /></div>
              </div>
              <div className="row">
                <div className="col-md-3 form-group"><label>MICR Code</label><input className="form-control input-sm" value={form.micrCode} onChange={(e) => setForm({ ...form, micrCode: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Branch Address</label><input className="form-control input-sm" value={form.branchAddress} onChange={(e) => setForm({ ...form, branchAddress: e.target.value })} /></div>
                <div className="col-md-2 form-group"><label>Cheque No</label><input className="form-control input-sm" value={form.chequeNo} onChange={(e) => setForm({ ...form, chequeNo: e.target.value })} /></div>
                <div className="col-md-2 form-group"><label>Cheque Unit</label><input className="form-control input-sm" value={form.chequeUnit} onChange={(e) => setForm({ ...form, chequeUnit: e.target.value })} /></div>
                <div className="col-md-2 form-group">
                  <label>Cheque Copy</label>
                  <input type="file" className="form-control input-sm" onChange={(e) => setChequeFile(e.target.files?.[0] || null)} />
                  {form.existingCheque && <a href={toDocUrl(form.existingCheque)} target="_blank" rel="noreferrer">View Current</a>}
                </div>
              </div>
            </div>
          </div>

          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Vehicle & Asset Valuation (5% GST Auto-Calculated)</h4></div>
            <div className="panel-body">
              <div className="row">
                <div className="col-md-3 form-group"><label>Product Name</label><input className="form-control input-sm" value={form.productName} onChange={(e) => setForm({ ...form, productName: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Manufacturer</label><input className="form-control input-sm" value={form.manufacture} onChange={(e) => setForm({ ...form, manufacture: e.target.value })} /></div>
                <div className="col-md-2 form-group"><label>Make</label><input className="form-control input-sm" value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })} /></div>
                <div className="col-md-2 form-group"><label>Variant</label><input className="form-control input-sm" value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value })} /></div>
                <div className="col-md-2 form-group"><label>Mfg Year</label><input className="form-control input-sm" value={form.yearOfManufacture} onChange={(e) => setForm({ ...form, yearOfManufacture: e.target.value })} /></div>
              </div>
              <div className="row">
                <div className="col-md-2 form-group"><label>Ex-Showroom Price</label><input type="number" step="0.01" className="form-control input-sm" value={form.exshowroom} onChange={(e) => setForm({ ...form, exshowroom: e.target.value })} /></div>
                <div className="col-md-2 form-group"><label>GST (5%)</label><input className="form-control input-sm" value={gst.toFixed(2)} readOnly /></div>
                <div className="col-md-2 form-group"><label>RTO Charge</label><input type="number" step="0.01" className="form-control input-sm" value={form.rtoCharge} onChange={(e) => setForm({ ...form, rtoCharge: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Insurance Premium</label><input type="number" step="0.01" className="form-control input-sm" value={form.insurancePremium} onChange={(e) => setForm({ ...form, insurancePremium: e.target.value })} /></div>
                <div className="col-md-3 form-group"><label>Net Asset Cost</label><input className="form-control input-sm" value={netCost.toFixed(2)} readOnly style={{ fontWeight: 'bold' }} /></div>
              </div>
            </div>
            <div className="panel-footer">
              <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
                {busy ? 'Updating...' : 'Update Bank & Vehicle Details'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
