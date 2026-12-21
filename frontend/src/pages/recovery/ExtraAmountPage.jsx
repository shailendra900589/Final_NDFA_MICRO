import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export default function ExtraAmountPage() {
  const [init, setInit] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [loans, setLoans] = useState([]);
  const [loanId, setLoanId] = useState('');
  const [paymentType, setPaymentType] = useState('Late Fees');
  const [loanInfo, setLoanInfo] = useState(null);
  const [requiredAmt, setRequiredAmt] = useState('0.00');
  const [summaryText, setSummaryText] = useState('');
  const [extraAmount, setExtraAmount] = useState('');
  const [date, setDate] = useState(today);
  const [backDateEntry, setBackDateEntry] = useState(false);
  const [paymentModeGroup, setPaymentModeGroup] = useState('');
  const [heads, setHeads] = useState([]);
  const [accountHeadCode, setAccountHeadCode] = useState('');
  const [remark, setRemark] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  const isBranchAllowedForBackDate = Boolean(
    init?.backDateBranchIds?.includes(String(branchId))
  );
  const canBackDate = Boolean((Number(init?.backDays || 0) > 0 && isBranchAllowedForBackDate));
  const minBackDate = (() => {
    const days = Number(init?.backDays || 0);
    const base = today();
    if (days <= 0 || !isBranchAllowedForBackDate) return base;
    const [y, m, d] = base.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
  })();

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
    apiFetch(`/api/recovery/filters?branchId=${encodeURIComponent(branchId)}`)
      .then((res) => setLoans(res.loans || []))
      .catch(() => {});
  }, [branchId]);

  useEffect(() => {
    if (!paymentModeGroup || !branchId) return;
    apiFetch(`/api/members/account-heads?groupCode=${encodeURIComponent(paymentModeGroup)}&branchId=${encodeURIComponent(branchId)}`)
      .then((res) => {
        const rows = res.rows || [];
        setHeads(rows);
        setAccountHeadCode(rows.length === 1 ? String(rows[0].account_code) : '');
      })
      .catch(() => {});
  }, [paymentModeGroup, branchId]);

  useEffect(() => {
    if (!loanId) {
      setLoanInfo(null);
      setRequiredAmt('0.00');
      setSummaryText('');
      return;
    }
    apiFetch(`/api/recovery/extra-amount/info?loanId=${encodeURIComponent(loanId)}&paymentType=${encodeURIComponent(paymentType)}&date=${encodeURIComponent(date)}`)
      .then((res) => {
        setLoanInfo(res.loan || null);
        setRequiredAmt(res.requiredAmt || '0.00');
        setSummaryText(res.summaryText || '');
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [loanId, paymentType, date, version]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!loanId || !extraAmount) return setStatus({ type: 'warning', message: 'Loan ID and Amount are required.' });
    if (!accountHeadCode) return setStatus({ type: 'warning', message: 'Please select an account head.' });
    setBusy(true);
    try {
      const res = await apiFetch('/api/recovery/extra-amount/submit', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          loanId,
          extraAmount,
          date,
          backDateEntry,
          individualCollection: true,
          expectedRemaining: requiredAmt,
          paymentModeGroup,
          accountHeadCode,
          remark,
          paymentType,
        }),
      });
      setStatus({ type: 'success', message: res.message });
      setExtraAmount('');
      setRemark('');
      setVersion((v) => v + 1);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Pay Extra Amount / Late Fees / Overdue Interest" subtitle="Entry / Pay Extra Amount" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Extra Fee Payment</h4></div>
        <form onSubmit={handleSubmit}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select className="form-control input-sm" value={branchId} onChange={(e) => { setBranchId(e.target.value); setLoanId(''); }}>
                  {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Loan Account *</label>
                <select className="form-control input-sm" value={loanId} onChange={(e) => setLoanId(e.target.value)}>
                  <option value="">-- Select Loan --</option>
                  {loans.map((l) => <option key={l.LoanId} value={l.LoanId}>{l.LoanName}</option>)}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Payment Type *</label>
                <select className="form-control input-sm" value={paymentType} onChange={(e) => setPaymentType(e.target.value)}>
                  <option value="Late Fees">Late Fees</option>
                  <option value="OverDue Interest">OverDue Interest</option>
                  <option value="Extra Paid">Extra Paid</option>
                </select>
              </div>
              <div className="col-md-2 form-group">
                <label>Member</label>
                <input className="form-control input-sm" value={loanInfo ? `${loanInfo.Member_id} - ${loanInfo.Name}` : ''} readOnly />
              </div>
            </div>

            {summaryText && <div className="alert alert-info" style={{ padding: 8 }}>{summaryText}</div>}

            <div className="row">
              <div className="col-md-2 form-group"><label>Remaining / Due</label><input className="form-control input-sm" value={requiredAmt} readOnly /></div>
              <div className="col-md-2 form-group"><label>Paid Amount *</label><input type="number" step="0.01" className="form-control input-sm" value={extraAmount} onChange={(e) => setExtraAmount(e.target.value)} required /></div>
              <div className="col-md-2 form-group">
                <label>Payment Date</label>
                <label className="pull-right" style={{ fontWeight: 400, fontSize: 11 }}>
                  <input type="checkbox" disabled={!canBackDate} checked={backDateEntry && canBackDate} onChange={(e) => {
                    setBackDateEntry(e.target.checked);
                    if (!e.target.checked && date !== today()) setDate(today());
                  }} /> Back-date
                </label>
                <input type="date" className="form-control input-sm" value={date} min={minBackDate} max={today()} disabled={!backDateEntry || !canBackDate} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="col-md-3 form-group">
                <label>Payment Mode</label>
                <select className="form-control input-sm" value={paymentModeGroup} onChange={(e) => { setPaymentModeGroup(e.target.value); setHeads([]); setAccountHeadCode(''); }}>
                  {(init?.payModes || []).map((m) => <option key={m.group_code} value={m.group_code}>{m.group_name}</option>)}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Account Head</label>
                <select className="form-control input-sm" value={accountHeadCode} onChange={(e) => setAccountHeadCode(e.target.value)}>
                  <option value="">-- Select Account Head --</option>
                  {heads.map((h) => <option key={h.account_code} value={h.account_code}>{h.account_name}</option>)}
                </select>
              </div>
            </div>

            <div className="row">
              <div className="col-md-6 form-group"><label>Remark</label><input className="form-control input-sm" value={remark} onChange={(e) => setRemark(e.target.value)} /></div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Submitting...' : 'Submit Payment'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
