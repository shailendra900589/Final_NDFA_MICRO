import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';
import { istToday } from '../../utils/dateIst';

export default function RecoveryIndivFixedPage() {
  const [init, setInit] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [loans, setLoans] = useState([]);
  const [loanId, setLoanId] = useState('');
  const [loanInfo, setLoanInfo] = useState(null);
  const [planMode, setPlanMode] = useState('Monthly');
  const [paymentType, setPaymentType] = useState('PrincipalInterest');
  const [payDate, setPayDate] = useState(istToday);
  const [principalAmount, setPrincipalAmount] = useState('0');
  const [calc, setCalc] = useState({ interest: '0.00', total: '0.00' });
  const [paymentModeGroup, setPaymentModeGroup] = useState('');
  const [heads, setHeads] = useState([]);
  const [accountHeadCode, setAccountHeadCode] = useState('');
  const [utrNo, setUtrNo] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch('/api/recovery/init')
      .then((res) => {
        setInit(res);
        setBranchId(res.branches?.[0]?.Branch_ID || '');
        setPaymentModeGroup(String(res.payModes?.[0]?.group_code || ''));
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  useEffect(() => {
    if (!branchId) return;
    apiFetch(`/api/recovery/fixed/loans?branchId=${encodeURIComponent(branchId)}`)
      .then((res) => setLoans(res.rows || []))
      .catch(() => {});
  }, [branchId]);

  useEffect(() => {
    if (!paymentModeGroup || !branchId) return;
    apiFetch(`/api/members/account-heads?groupCode=${paymentModeGroup}&branchId=${branchId}`)
      .then((res) => {
        setHeads(res.rows || []);
        setAccountHeadCode(String(res.rows?.[0]?.account_code || ''));
      })
      .catch(() => {});
  }, [paymentModeGroup, branchId]);

  const fixi = loanInfo?.Prod_Name === 'Fixi Loan';
  const quoteKey = JSON.stringify([loanId, payDate, paymentType, principalAmount, loanInfo?.version]);
  async function selectLoan(id) {
    setLoanInfo(null);
    setCalc({interest:'0.00',total:'0.00'});
    setPrincipalAmount('0');
    setLoanId(id);
    if (!id) return setLoanInfo(null);
    const res = await apiFetch(`/api/recovery/fixed/info?loanId=${encodeURIComponent(id)}`);
    setLoanInfo(res.info);
    if (res.info?.PlanMode) setPlanMode(res.info.PlanMode);
  }

  async function handleCalculate() {
    if (!loanInfo) return;
    try {
    const res = await apiFetch('/api/recovery/fixed/calculate', {
      method: 'POST',
      body: JSON.stringify({
        loanId: fixi ? loanId : undefined,
        loanAmount: loanInfo.loanAmount,
        roi: loanInfo.ROI,
        planMode,
        regDateIso: loanInfo.regDateIso,
        payDateIso: payDate,
        paymentType,
        principalAmount,
      }),
    });
    setCalc({ interest: res.interest, total: res.total, key: quoteKey, remaining: res.remaining });
    } catch (err) { setStatus({type:'danger',message:err.message}); }
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!loanId) return setStatus({ type: 'warning', message: 'Select a Loan ID first.' });
    setBusy(true);
    try {
      const res = await apiFetch('/api/recovery/fixed/submit', {
        method: 'POST',
        body: JSON.stringify({
          loanId, version:loanInfo?.version, confirmedTotal:calc.total,
          planMode,
          paymentType,
          payDate,
          principalAmount,
          paymentModeGroup,
          accountHeadCode,
          utrNo,
        }),
      });
      setStatus({ type: 'success', message: `${res.message} (Receipt #${res.receiptNo}, Voucher #${res.voucherNo})` });
      await selectLoan(loanId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Fixi Loan / NON-MI Collection" subtitle="Entry / Fixed Loan Collection" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Fixi Loan / NON-MI Recovery</h4></div>
        <form onSubmit={handleSave}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select className="form-control input-sm" value={branchId} onChange={(e) => { setBranchId(e.target.value); setLoanId(''); setLoanInfo(null); }}>
                  {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Loan Account (NON-MI) *</label>
                <select className="form-control input-sm" value={loanId} onChange={(e) => selectLoan(e.target.value)}>
                  <option value="">-- Select Loan --</option>
                  {loans.map((l) => <option key={l.LoanId} value={l.LoanId}>{l.LoanName}</option>)}
                </select>
              </div>
              <div className="col-md-2 form-group">
                <label>Interest Mode</label>
                <select className="form-control input-sm" disabled={fixi} value={planMode} onChange={(e) => setPlanMode(e.target.value)}>
                  <option value="Monthly">Monthly</option>
                  {fixi && <option value="Weekly">Weekly</option>}
                  <option value="Daily">Daily</option>
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Payment Type</label>
                <select className="form-control input-sm" value={paymentType} onChange={(e) => setPaymentType(e.target.value)}>
                  <option value="PrincipalInterest">Principal + Interest</option>
                  <option value="interest">Interest Only</option>
                  <option value="Principal">Principal Only</option>
                </select>
              </div>
            </div>

            <div className="row">
              <div className="col-md-2 form-group"><label>Outstanding Principal</label><input className="form-control input-sm" value={loanInfo?.loanAmount || ''} readOnly /></div>
              <div className="col-md-2 form-group"><label>Disburse Date</label><input className="form-control input-sm" value={loanInfo?.regDateIso || ''} readOnly /></div>
              <div className="col-md-2 form-group"><label>Payment Date *</label><input type="date" className="form-control input-sm" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></div>
              {paymentType !== 'interest' && (
                <div className="col-md-2 form-group"><label>Principal Paid</label><input type="number" className="form-control input-sm" step="0.01" min="0" value={principalAmount} onChange={(e) => setPrincipalAmount(e.target.value)} /></div>
              )}
              <div className="col-md-2 form-group"><label>Calculated Interest</label><input className="form-control input-sm" value={fixi && calc.key !== quoteKey ? '' : calc.interest} readOnly /></div>
              <div className="col-md-2 form-group"><label>Total Payable</label><input className="form-control input-sm" value={fixi && calc.key !== quoteKey ? '' : calc.total} readOnly style={{ fontWeight: 'bold' }} /></div>
            </div>

            <div className="row">
              <div className="col-md-3 form-group">
                <label>Payment Mode</label>
                <select className="form-control input-sm" value={paymentModeGroup} onChange={(e) => setPaymentModeGroup(e.target.value)}>
                  {(init?.payModes || []).map((m) => <option key={m.group_code} value={m.group_code}>{m.group_name}</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Account Head</label>
                <select className="form-control input-sm" value={accountHeadCode} onChange={(e) => setAccountHeadCode(e.target.value)}>
                  {heads.map((h) => <option key={h.account_code} value={h.account_code}>{h.account_name}</option>)}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>UTR / Reference</label>
                <input className="form-control input-sm" value={utrNo} onChange={(e) => setUtrNo(e.target.value)} />
              </div>
            </div>
          </div>
          <div className="panel-footer">
            {fixi && <div className="alert alert-info">
              {loanInfo.InterestDuration === 'Annually' ? 'Annual' : 'Monthly'} rate {loanInfo.ROI}% · Interest due today ₹{loanInfo.interestDue}
              {calc.key === quoteKey && <> · Principal after payment ₹{calc.remaining}</>}
            </div>}
            <button type="button" className="btn btn-info btn-sm" onClick={handleCalculate}>Calculate</button>{' '}
            <button type="submit" className="btn btn-success btn-sm" disabled={busy || !loanInfo || (fixi && (calc.key !== quoteKey || Number(calc.total)<=0))}>{busy ? 'Saving...' : 'Pay Now'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
