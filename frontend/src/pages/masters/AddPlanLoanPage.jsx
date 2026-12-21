import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

const EMPTY_FORM = {
  productId: '',
  loanPlanType: '',
  prodName: '',
  minLoanAmount: '0',
  maxLoanAmount: '0',
  annualIntRate: '0',
  bouncingChargeType: '',
  bouncingCharge: '0',
  gstType: '',
  gstCharge: '0',
  lateFeesType: '',
  graceDay: '0',
  lateFee: '0',
  monitoniumMonth: '0',
  monitoniumWeek: '0',
  monitoniumDay: '0',
  minAge: '30',
  loanProcessingPer: '0',
  loanSecurityPer: '0',
  llpDaysPer: '0',
  llpWeekPer: '0',
  llpMonthPer: '0',
  processFeeType: '',
  loanProcessingFee: '0',
  insuranceAmt: '0',
  documentChargeType: '',
  documentationCharge: '0',
  legalCharge: '0',
  collectionChargeType: '',
  collectionCharge: '0',
  intrestMethod: 'Flat',
  cbcAmount: '0',
  foreCloser: '0',
};

export default function AddPlanLoanPage() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [loanTypes, setLoanTypes] = useState([]);
  const [rows, setRows] = useState([]);
  const [rights, setRights] = useState({});
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  const [showEmiModal, setShowEmiModal] = useState(false);
  const [emiInput, setEmiInput] = useState({ loanAmount: '', interestRate: '', tenure: '', duration: 'Annually', insMode: 'Monthly' });
  const [emiOutput, setEmiOutput] = useState({ interestAmount: '', totalRepayment: '', noOfInstallments: '', emiAmount: '' });

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/plan-charges');
    setLoanTypes(res.loanTypes || []);
    setRows(res.rows || []);
    setRights(res.rights || {});
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  async function handleSave(e) {
    e.preventDefault();
    if (!form.loanPlanType || !form.prodName.trim()) {
      setStatus({ type: 'warning', text: 'Please select Loan Type and enter Plan Name.' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/masters/plan-charges', { method: 'POST', body: JSON.stringify(form) });
      setStatus({ type: 'success', text: res.message });
      setForm(EMPTY_FORM);
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(row) {
    if (!window.confirm('Are you sure you want to Update!')) return;
    const nextStatus = row.Statusofproduct === 'On' ? 'Off' : 'On';
    try {
      const res = await apiFetch(`/api/masters/plan-charges/${encodeURIComponent(row.ProductID)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus }),
      });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  async function handleCalcEmi(e) {
    e?.preventDefault();
    try {
      const res = await apiFetch('/api/masters/plan-charges/calculate-emi', {
        method: 'POST',
        body: JSON.stringify(emiInput),
      });
      setEmiOutput(res);
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Add Plan Charge" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />

      <RapidoPanel title="Plan Charges & Configuration" bodyClass="panel-body padding-15" onRefresh={loadData}>
        <div style={{ marginBottom: '10px', textAlign: 'right' }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowEmiModal(true)}>
            EMI CALCULATOR
          </button>
        </div>
        <form onSubmit={handleSave}>
          <div className="row">
            <div className="col-md-3 form-group">
              <label>Loan Type *</label>
              <select className="form-control" value={form.loanPlanType} onChange={(e) => setForm((p) => ({ ...p, loanPlanType: e.target.value }))}>
                <option value="">-- Select --</option>
                {loanTypes.map((lt) => <option key={lt.Lid} value={lt.Lid}>{lt.LoanType}</option>)}
              </select>
            </div>
            <div className="col-md-3 form-group"><label>Plan Name *</label><input className="form-control" value={form.prodName} onChange={(e) => setForm((p) => ({ ...p, prodName: e.target.value }))} /></div>
            <div className="col-md-2 form-group"><label>Min Loan Amt</label><input type="number" className="form-control" value={form.minLoanAmount} onChange={(e) => setForm((p) => ({ ...p, minLoanAmount: e.target.value }))} /></div>
            <div className="col-md-2 form-group"><label>Max Loan Amt</label><input type="number" className="form-control" value={form.maxLoanAmount} onChange={(e) => setForm((p) => ({ ...p, maxLoanAmount: e.target.value }))} /></div>
            <div className="col-md-2 form-group"><label>Interest Rate</label><input type="number" step="0.01" className="form-control" value={form.annualIntRate} onChange={(e) => setForm((p) => ({ ...p, annualIntRate: e.target.value }))} /></div>
          </div>
          <div className="row">
            <div className="col-md-2 form-group">
              <label>Processing Type</label>
              <select className="form-control" value={form.processFeeType} onChange={(e) => setForm((p) => ({ ...p, processFeeType: e.target.value }))}>
                <option value="">Select</option><option value="Percent">Percent</option><option value="Flat">Flat</option>
              </select>
            </div>
            <div className="col-md-2 form-group"><label>Processing Fee</label><input type="number" step="0.01" className="form-control" value={form.loanProcessingFee} onChange={(e) => setForm((p) => ({ ...p, loanProcessingFee: e.target.value }))} /></div>
            <div className="col-md-2 form-group">
              <label>Doc Charge Type</label>
              <select className="form-control" value={form.documentChargeType} onChange={(e) => setForm((p) => ({ ...p, documentChargeType: e.target.value }))}>
                <option value="">Select</option><option value="Percent">Percent</option><option value="Flat">Flat</option>
              </select>
            </div>
            <div className="col-md-2 form-group"><label>Doc Charge</label><input type="number" step="0.01" className="form-control" value={form.documentationCharge} onChange={(e) => setForm((p) => ({ ...p, documentationCharge: e.target.value }))} /></div>
            <div className="col-md-2 form-group"><label>Legal Charge</label><input type="number" step="0.01" className="form-control" value={form.legalCharge} onChange={(e) => setForm((p) => ({ ...p, legalCharge: e.target.value }))} /></div>
            <div className="col-md-2 form-group">
              <label>Interest Method</label>
              <select className="form-control" value={form.intrestMethod} onChange={(e) => setForm((p) => ({ ...p, intrestMethod: e.target.value }))}>
                <option value="Flat">Flat</option><option value="Reducing">Reducing</option><option value="Interest">Interest</option>
              </select>
            </div>
          </div>
          <div className="row">
            <div className="col-md-2 form-group">
              <label>Late Fee Type</label>
              <select className="form-control" value={form.lateFeesType} onChange={(e) => setForm((p) => ({ ...p, lateFeesType: e.target.value }))}>
                <option value="">Select</option><option value="Percent">Percent</option><option value="Flat">Flat</option>
              </select>
            </div>
            <div className="col-md-2 form-group"><label>Late Fee</label><input type="number" step="0.01" className="form-control" value={form.lateFee} onChange={(e) => setForm((p) => ({ ...p, lateFee: e.target.value }))} /></div>
            <div className="col-md-2 form-group"><label>Grace Days</label><input type="number" className="form-control" value={form.graceDay} onChange={(e) => setForm((p) => ({ ...p, graceDay: e.target.value }))} /></div>
            <div className="col-md-2 form-group"><label>Insurance</label><input type="number" step="0.01" className="form-control" value={form.insuranceAmt} onChange={(e) => setForm((p) => ({ ...p, insuranceAmt: e.target.value }))} /></div>
            <div className="col-md-2 form-group"><label>Foreclosure</label><input type="number" step="0.01" className="form-control" value={form.foreCloser} onChange={(e) => setForm((p) => ({ ...p, foreCloser: e.target.value }))} /></div>
            <div className="col-md-2 form-group"><label>GST Charge</label><input type="number" className="form-control" value={form.gstCharge} onChange={(e) => setForm((p) => ({ ...p, gstCharge: e.target.value }))} /></div>
          </div>
          <hr />
          <button type="submit" disabled={saving || rights.addRecord === false} className="btn btn-info pull-right">
            {saving ? 'Saving...' : form.productId ? 'Update' : 'Save'}
          </button>
          <div className="clearfix"></div>
        </form>
      </RapidoPanel>

      <RapidoPanel title="Plan Charges List" bodyClass="panel-body padding-15" onRefresh={loadData}>
        <div className="table-responsive">
          <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
            <thead>
              <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                <th>SR No.</th>
                <th>Loan Type</th>
                <th>Plan Name</th>
                <th>Interest Rate</th>
                <th>Min Loan</th>
                <th>Max Loan</th>
                <th>Processing Fee</th>
                <th>Late Fee</th>
                <th>Interest Method</th>
                <th>Insurance</th>
                <th>Status</th>
                <th>On/Off</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={12}>No records Found</td></tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={r.ProductID}>
                    <td>{i + 1}</td>
                    <td>{r.LoanType}</td>
                    <td>{r.Prod_Name}</td>
                    <td>{r.Intrest_Rate}</td>
                    <td>{r.MinLoanAmount}</td>
                    <td>{r.MaxLoanAmount}</td>
                    <td>{r.LoanProcessingFee}</td>
                    <td>{r.LateFee}</td>
                    <td>{r.IntrestMethod}</td>
                    <td>{r.InsuranceAmt}</td>
                    <td>{r.Statusofproduct}</td>
                    <td>
                      <button type="button" className="btn btn-xs btn-warning" onClick={() => handleToggle(r)}>
                        {r.Statusofproduct === 'On' ? 'Turn Off' : 'Turn On'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </RapidoPanel>

      {showEmiModal && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', width: '90%', maxWidth: '520px', borderRadius: '4px', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
              <h4 style={{ margin: 0 }}>EMI Calculator</h4>
              <button type="button" className="btn btn-xs btn-danger" onClick={() => setShowEmiModal(false)}>Close</button>
            </div>
            <form onSubmit={handleCalcEmi}>
              <div className="form-group"><label>Loan Amount</label><input type="number" className="form-control" value={emiInput.loanAmount} onChange={(e) => setEmiInput((p) => ({ ...p, loanAmount: e.target.value }))} /></div>
              <div className="form-group"><label>Interest Rate (%)</label><input type="number" step="0.01" className="form-control" value={emiInput.interestRate} onChange={(e) => setEmiInput((p) => ({ ...p, interestRate: e.target.value }))} /></div>
              <div className="form-group"><label>Tenure</label><input type="number" className="form-control" value={emiInput.tenure} onChange={(e) => setEmiInput((p) => ({ ...p, tenure: e.target.value }))} /></div>
              <div className="form-group">
                <label>Duration</label>
                <select className="form-control" value={emiInput.duration} onChange={(e) => setEmiInput((p) => ({ ...p, duration: e.target.value }))}>
                  <option value="Annually">Annually</option><option value="Monthly">Monthly</option>
                </select>
              </div>
              <div className="form-group">
                <label>Installment Mode</label>
                <select className="form-control" value={emiInput.insMode} onChange={(e) => setEmiInput((p) => ({ ...p, insMode: e.target.value }))}>
                  <option value="Weekly">Weekly</option><option value="Semi-Monthly">Bi-Monthly</option><option value="Monthly">Monthly</option><option value="Daily">Daily</option><option value="Biweekly">Biweekly</option>
                </select>
              </div>
              <button type="submit" className="btn btn-info btn-sm">Calculate EMI</button>
            </form>
            {emiOutput.totalRepayment && (
              <div style={{ marginTop: '12px', background: '#f5f5f5', padding: '10px', borderRadius: '3px' }}>
                <div><strong>Interest Amount:</strong> {emiOutput.interestAmount}</div>
                <div><strong>Total Repayment:</strong> {emiOutput.totalRepayment}</div>
                <div><strong>No. of Installments:</strong> {emiOutput.noOfInstallments}</div>
                <div><strong>EMI Amount:</strong> {emiOutput.emiAmount}</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
