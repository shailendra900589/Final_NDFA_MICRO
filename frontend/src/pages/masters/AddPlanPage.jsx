import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function AddPlanPage() {
  const [planName, setPlanName] = useState('');
  const [planAmount, setPlanAmount] = useState('');
  const [roi, setRoi] = useState('');
  const [tenure, setTenure] = useState('');
  const [insMode, setInsMode] = useState('Monthly');
  const [perYearPayments, setPerYearPayments] = useState('');
  const [schedule, setSchedule] = useState([]);
  const [rows, setRows] = useState([]);
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);

  const loadPlans = useCallback(async () => {
    const res = await apiFetch('/api/masters/plan-charges');
    setRows(res.rows || []);
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadPlans().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadPlans]);

  function handleModeChange(mode) {
    setInsMode(mode);
    const t = Number(tenure || 0);
    if (!t) {
      setStatus({ type: 'warning', text: 'Please fill No of Years then Select installment. Mode..!' });
      return;
    }
    const mult = mode === 'Monthly' ? 12 : mode === 'Weekly' ? 52 : mode === 'Daily' ? 365 : 1;
    setPerYearPayments(String(t * mult));
  }

  async function handleCalculate() {
    setStatus(null);
    const res = await apiFetch('/api/masters/emi-plans/calculate', {
      method: 'POST',
      body: JSON.stringify({ planAmount, roi, perYearPayments }),
    });
    setSchedule(res.rows || []);
  }

  async function handleSave() {
    try {
      const res = await apiFetch('/api/masters/emi-plans', {
        method: 'POST',
        body: JSON.stringify({ planName, planAmount, roi, perYearPayments, insMode, schedule }),
      });
      setStatus({ type: 'success', text: res.message });
      setSchedule([]);
      await loadPlans();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Loan EMI Plan Master" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />

      <RapidoPanel title="Create EMI Amortization Plan" bodyClass="panel-body padding-15" onRefresh={loadPlans}>
        <div className="row">
          <div className="col-md-3 form-group"><label>Plan Name *</label><input className="form-control" value={planName} onChange={(e) => setPlanName(e.target.value)} /></div>
          <div className="col-md-2 form-group"><label>Plan Amount *</label><input type="number" className="form-control" value={planAmount} onChange={(e) => setPlanAmount(e.target.value)} /></div>
          <div className="col-md-2 form-group"><label>ROI (%) *</label><input type="number" step="0.01" className="form-control" value={roi} onChange={(e) => setRoi(e.target.value)} /></div>
          <div className="col-md-1 form-group"><label>Years *</label><input type="number" className="form-control" value={tenure} onChange={(e) => setTenure(e.target.value)} /></div>
          <div className="col-md-2 form-group">
            <label>Mode *</label>
            <select className="form-control" value={insMode} onChange={(e) => handleModeChange(e.target.value)}>
              <option value="">Select</option><option value="Monthly">Monthly</option><option value="Weekly">Weekly</option><option value="Daily">Daily</option>
            </select>
          </div>
          <div className="col-md-2 form-group"><label>Installments</label><input className="form-control" value={perYearPayments} onChange={(e) => setPerYearPayments(e.target.value)} /></div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={handleCalculate}>Calculate</button>{' '}
        {schedule.length > 0 && (
          <button type="button" className="btn btn-success btn-sm" onClick={handleSave}>Save Plan &amp; Chart</button>
        )}
        {schedule.length > 0 && (
          <div className="table-responsive" style={{ marginTop: '12px', maxHeight: '320px', overflowY: 'auto' }}>
            <table className="table table-bordered table-condensed">
              <thead><tr><th>Inst No</th><th>Principal</th><th>Interest</th><th>Total</th><th>End Balance</th></tr></thead>
              <tbody>
                {schedule.map((s) => (
                  <tr key={s.sNo}><td>{s.sNo}</td><td>{s.principal}</td><td>{s.interest}</td><td>{s.total}</td><td>{s.endBal}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </RapidoPanel>

      <RapidoPanel title="Existing Loan Plans" bodyClass="panel-body padding-15" onRefresh={loadPlans}>
        <div className="table-responsive">
          <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
            <thead>
              <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                <th>Product ID</th><th>Plan Name</th><th>Min Loan</th><th>Max Loan</th><th>ROI (%)</th><th>Method</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.ProductID}>
                  <td>{r.ProductID}</td><td>{r.Prod_Name}</td><td>{r.MinLoanAmount}</td><td>{r.MaxLoanAmount}</td><td>{r.Intrest_Rate}</td><td>{r.IntrestMethod}</td><td>{r.Statusofproduct}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </RapidoPanel>
    </div>
  );
}
