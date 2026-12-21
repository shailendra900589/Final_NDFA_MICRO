import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { SearchableSelect } from '../members/MemberWizardComponents';
import StatusAlert from '../../components/StatusAlert';
import { addCalendarDaysToIso, istToday } from '../../utils/dateIst';

export default function SettlementPage({ isBranch = false }) {
  const { serverTimeDash } = useAuth();
  const [init, setInit] = useState(null);
  const [pendingReqs, setPendingReqs] = useState([]);
  const [requestId, setRequestId] = useState(0);
  const [branchId, setBranchId] = useState('');
  const [members, setMembers] = useState([]);
  const [memberId, setMemberId] = useState('');
  const [loans, setLoans] = useState([]);
  const [loanId, setLoanId] = useState('');
  const [payDate, setPayDate] = useState(istToday);
  const [backDate, setBackDate] = useState(false);
  const [editAmounts, setEditAmounts] = useState(false);
  const [detail, setDetail] = useState(null);

  const [paidPrincipal, setPaidPrincipal] = useState('0');
  const [paidInterest, setPaidInterest] = useState('0');
  const [bounceChargePaid, setBounceChargePaid] = useState('0');
  const [overdueInterestPaid, setOverdueInterestPaid] = useState('0');
  const [statusRemark, setStatusRemark] = useState('Forecloser');
  const [paymentRemark, setPaymentRemark] = useState('');
  const [paymentModeGroup, setPaymentModeGroup] = useState('');
  const [heads, setHeads] = useState([]);
  const [accountHeadCode, setAccountHeadCode] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [quoteVersion, setQuoteVersion] = useState(0);
  const canBackDate = Boolean((init?.backDays > 0 && init.backDateBranchIds?.includes(String(branchId))));
  const minPayDate = addCalendarDaysToIso(istToday(), canBackDate ? -Number(init.backDays) : 0);

  async function refreshTop() {
    const [ini, pr] = await Promise.all([
      apiFetch('/api/recovery/init'),
      isBranch ? Promise.resolve({ rows: [] }) : apiFetch('/api/recovery/settlement/pending-requests'),
    ]);
    setInit(ini);
    setPendingReqs(pr.rows || []);
    setBranchId((prev) => prev || ini.branches?.[0]?.Branch_ID || '');
    setPaymentModeGroup((prev) => prev || String(ini.payModes?.[0]?.group_code || ''));
  }

  useEffect(() => {
    refreshTop().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [isBranch]);

  useEffect(() => {
    if (!branchId) return;
    const controller = new AbortController();
    apiFetch(`/api/recovery/settlement/members?branchId=${encodeURIComponent(branchId)}`, { signal: controller.signal })
      .then((res) => { if (!controller.signal.aborted) setMembers(res.rows || []); })
      .catch(() => {});
    return () => controller.abort();
  }, [branchId]);

  useEffect(() => {
    setLoans([]);
    if (!branchId || !memberId) return;
    const controller = new AbortController();
    apiFetch(`/api/recovery/settlement/loans?branchId=${encodeURIComponent(branchId)}&memId=${encodeURIComponent(memberId)}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const rows = [...(res.rows || [])].sort((a, b) => b.loan_id.localeCompare(a.loan_id, undefined, { numeric: true }));
        setLoans(rows);
        setLoanId((current) => current || rows[0]?.loan_id || '');
      })
      .catch((err) => {
        if (!controller.signal.aborted) setStatus({ type: 'danger', message: err.message });
      });
    return () => controller.abort();
  }, [branchId, memberId]);

  useEffect(() => {
    if (!paymentModeGroup || !branchId) return;
    const controller = new AbortController();
    apiFetch(`/api/members/account-heads?groupCode=${encodeURIComponent(paymentModeGroup)}&branchId=${encodeURIComponent(branchId)}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setHeads(res.rows || []);
        setAccountHeadCode((prev) => res.rows?.some((head) => String(head.account_code) === String(prev)) ? prev : String(res.rows?.[0]?.account_code || ''));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [paymentModeGroup, branchId]);

  useEffect(() => {
    setDetail(null);
    setEditAmounts(false);
    if (!branchId || !memberId || !loanId || !payDate) return;
    const controller = new AbortController();
    const reqObj = pendingReqs.find((row) => String(row.RequestId) === String(requestId) &&
      row.LoanId === loanId && row.PayDate === payDate);
    const query = new URLSearchParams({ branchId, memId: memberId, loanId, payDate });
    apiFetch(`/api/recovery/settlement/detail?${query}`, { signal: controller.signal }).then((res) => {
      if (controller.signal.aborted) return;
      const d = res.detail;
      setDetail(d);
      if (reqObj) {
        setPaidPrincipal(String(reqObj.PaidPrincipal || '0'));
        setPaidInterest(String(reqObj.PaidInterest || '0'));
        setBounceChargePaid(String(reqObj.BounceChargePaid || '0'));
        setOverdueInterestPaid(String(reqObj.OverDueInterestPaid || '0'));
        setStatusRemark(reqObj.StatusRemark || 'Forecloser');
        setPaymentRemark(reqObj.PaymentRemark || '');
        if (reqObj.PaymentMode) setPaymentModeGroup(reqObj.PaymentMode);
        if (reqObj.AccountHead) setAccountHeadCode(reqObj.AccountHead);
      } else {
        setPaidPrincipal(String(d.prinDueWoI || '0'));
        setPaidInterest(String(d.interestDueThroughDate ?? d.interestOnPayDate ?? '0'));
        setBounceChargePaid(String(d.lateFee?.remainingFee || '0'));
        setOverdueInterestPaid(String(d.overdue?.remaining || '0'));
      }
    }).catch((err) => {
      if (!controller.signal.aborted) setStatus({ type: 'danger', message: err.message });
    });
    return () => controller.abort();
  }, [branchId, memberId, loanId, payDate, requestId, pendingReqs, quoteVersion]);

  function reviewRequest(r) {
    setRequestId(r.RequestId);
    setBranchId(r.BranchId);
    setMemberId(r.MemberId);
    setLoanId(r.LoanId);
    setPayDate(r.PayDate || payDate);
    setBackDate(Boolean(r.PayDate && r.PayDate < istToday()));
  }

  const grandTotal = (
    Number(paidPrincipal || 0) +
    Number(paidInterest || 0) +
    Number(bounceChargePaid || 0) +
    Number(overdueInterestPaid || 0)
  ).toFixed(2);

  const lateFeeOverLimit = Boolean(detail && Number(bounceChargePaid) > Number(detail.lateFee?.remainingFee || 0));
  const overdueOverLimit = Boolean(detail && Number(overdueInterestPaid) > Number(detail.overdue?.remaining || 0));

  async function handleSubmit(e) {
    e.preventDefault();
    if (busy || !loanId || !detail || !payDate || payDate > istToday() || lateFeeOverLimit || overdueOverLimit) return;
    setBusy(true);
    try {
      const endpoint = isBranch ? '/api/recovery/settlement/request' : '/api/recovery/settlement/submit';
      const payload = {
        requestId,
        loanId,
        memberId,
        branchId,
        centerId: '0',
        appNo: detail.appNo,
        memName: detail.memName,
        planAmount: detail.planAmount,
        duePrincipal: detail.dueInsAmount,
        dueInterest: detail.interestDueThroughDate ?? detail.interestOnPayDate,
        paidPrincipal,
        paidInterest,
        bounceChargePaid,
        overdueInterestPaid,
        totalBounceCharge: detail.lateFee?.totalFee,
        bounceChargeAlreadyPaid: detail.lateFee?.alreadyPaid,
        bounceChargeDue: detail.lateFee?.remainingFee,
        totalOverDueInterest: detail.overdue?.totalOverdue,
        overDueInterestAlreadyPaid: detail.overdue?.alreadyPaid,
        overDueInterestDue: detail.overdue?.remaining,
        totalTax: detail.foreCharge,
        payDate,
        backDateEntry: backDate,
        paymentModeGroup,
        accountHeadCode,
        statusRemark,
        paymentRemark,
      };
      const res = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      setStatus({ type: 'success', message: res.message });
      setDetail(null);
      setLoanId('');
      setRequestId(0);
      await refreshTop();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
      if (/remaining|charge balance changed/i.test(err.message)) {
        setQuoteVersion((version) => version + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="nd-settlement-page">
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      {!isBranch && pendingReqs.length > 0 && (
        <div className="panel panel-default">
          <div className="panel-heading nd-settlement-heading">
            <h4 className="panel-title">Pending Branch Settlement Requests ({pendingReqs.length})</h4>
            <span>{serverTimeDash}</span>
          </div>
          <div className="panel-body table-responsive nd-settlement-requests">
            <table className="table table-bordered table-striped table-condensed">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Req ID</th>
                  <th>Loan ID</th>
                  <th>Member</th>
                  <th>Settle Amt</th>
                  <th>Pay Date</th>
                  <th>Requested By</th>
                </tr>
              </thead>
              <tbody>
                {pendingReqs.map((r) => (
                  <tr key={r.RequestId}>
                    <td><button className="btn btn-xs btn-primary" onClick={() => reviewRequest(r)}>Review / Load Data</button></td>
                    <td>{r.RequestId}</td>
                    <td>{r.LoanId}</td>
                    <td>{r.MemName} ({r.MemberId})</td>
                    <td>{r.SettAmount}</td>
                    <td>{r.PayDate}</td>
                    <td>{r.RequestedBy} on {r.RequestedDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="panel panel-default">
        <div className="panel-heading nd-settlement-heading">
          <h4 className="panel-title">Select Loan for Settlement</h4>
          {(isBranch || !pendingReqs.length) && <span>{serverTimeDash}</span>}
        </div>
        <div className="panel-body">
          <div className="row">
            <div className="col-md-3 form-group">
              <label>Branch *</label>
              <SearchableSelect floating label="Branch" placeholder="Select branch" value={branchId}
                options={(init?.branches || []).map((b) => ({ value: String(b.Branch_ID), label: b.Branch }))} onChange={(value) => { setRequestId(0); setBranchId(value); setMembers([]); setMemberId(''); setLoanId(''); setDetail(null); }} />
            </div>
            <div className="col-md-3 form-group">
              <label>Member *</label>
              <SearchableSelect floating label="Member" placeholder="Select member" value={memberId}
                options={members.map((m) => ({ value: m.MemID, label: m.MemLabel }))} onChange={(value) => { setRequestId(0); setMemberId(value); setLoans([]); setLoanId(''); setDetail(null); }} />
            </div>
            <div className="col-md-3 form-group">
              <label>Loan Account *</label>
              <SearchableSelect floating label="Loan Account" placeholder="Select loan account" value={loanId}
                options={loans.map((l) => ({ value: l.loan_id, label: l.loan_id }))} onChange={(value) => { setRequestId(0); setDetail(null); setLoanId(value); }} />
            </div>
            <div className="col-md-3 form-group">
              <label>Settlement Date *</label>
              <label style={{ display: 'block' }}>
                <input type="checkbox" checked={backDate && canBackDate} disabled={!canBackDate} onChange={(e) => {
                  setBackDate(e.target.checked);
                  if (!e.target.checked) setPayDate(istToday());
                }} /> Back-date entry
              </label>
              <input type="date" aria-label="Settlement date" className="form-control input-sm"
                value={payDate} min={minPayDate} max={istToday()} readOnly={!backDate || !canBackDate} required
                onChange={(e) => setPayDate(e.target.value)} />
            </div>
          </div>
        </div>
      </div>

      {detail && (
        <form onSubmit={handleSubmit}>
          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Settlement Summary & Amounts ({detail.memName} / {loanId})</h4></div>
            <div className="panel-body">
              {detail.hasLiveMandate && (
                <div className="alert alert-danger nd-settlement-warning" role="alert"><strong>Warning: Active NACH/Mandate exists for this loan — settlement is blocked until cancelled.</strong></div>
              )}
              <div className="row">
                <div className="col-md-2 form-group"><label>Plan</label><input className="form-control input-sm" value={detail.planName} readOnly /></div>
                <div className="col-md-2 form-group"><label>Loan Amount</label><input className="form-control input-sm" value={detail.planAmount} readOnly /></div>
                <div className="col-md-2 form-group"><label>Loan Amount with Interest</label><input className="form-control input-sm" value={detail.totalPayable} readOnly /></div>
                <div className="col-md-2 form-group"><label>Total Paid EMI ({detail.insPaidCount})</label><input className="form-control input-sm" value={detail.totalPaidAmt} readOnly /></div>
                <div className="col-md-2 form-group"><label>Today Due Interest</label><input className="form-control input-sm" value={detail.interestOnPayDate} readOnly /></div>
                <div className="col-md-2 form-group"><label>Total Due Balance</label><input className="form-control input-sm" value={detail.dueAmt} readOnly /></div>
              </div>

              <label style={{ display: 'block', marginBottom: 12 }}>
                <input type="checkbox" checked={editAmounts} onChange={(e) => setEditAmounts(e.target.checked)} /> Edit settlement amounts
              </label>
              <div className="row">
                <div className="col-md-2 form-group"><label>Principal Paid *</label><input type="number" min="0" step="0.01" readOnly={!editAmounts} className="form-control input-sm" value={paidPrincipal} onChange={(e) => setPaidPrincipal(e.target.value)} /></div>
                <div className="col-md-2 form-group"><label>Total Interest Paid *</label><input type="number" min="0" step="0.01" readOnly={!editAmounts} className="form-control input-sm" value={paidInterest} onChange={(e) => setPaidInterest(e.target.value)} /></div>
                <div className="col-md-2 form-group"><label htmlFor="settlement-late-fee">Late Fee to Collect</label><input type="number" min="0" id="settlement-late-fee" aria-describedby="settlement-late-fee-balances" max={detail.lateFee?.remainingFee} step="0.01" readOnly={!editAmounts} className="form-control input-sm" value={bounceChargePaid} onChange={(e) => setBounceChargePaid(e.target.value)} />
                  <small id="settlement-late-fee-balances" className="text-muted" style={{ display: 'block', marginTop: 4 }}>
                    Total ₹{detail.lateFee?.totalFee || '0.00'} · Posted ₹{detail.lateFee?.alreadyPaid || '0.00'} ·
                    <strong> Due ₹{detail.lateFee?.remainingFee || '0.00'}</strong>
                  </small>
                </div>
                <div className="col-md-2 form-group"><label>Overdue Int (Due: {detail.overdue?.remaining})</label><input type="number" min="0" max={detail.overdue?.remaining} step="0.01" readOnly={!editAmounts} className="form-control input-sm" value={overdueInterestPaid} onChange={(e) => setOverdueInterestPaid(e.target.value)} /></div>
                <div className="col-md-2 form-group"><label>Total Settlement</label><input className="form-control input-sm" value={grandTotal} readOnly style={{ fontWeight: 'bold' }} /></div>
                <div className="col-md-2 form-group">
                  <label>Closure Reason</label>
                  <SearchableSelect floating label="Closure Reason" placeholder="Select closure reason" value={statusRemark}
                    options={[{ value: 'Forecloser', label: 'Forecloser' }, { value: 'PrePayment', label: 'PrePayment' }, { value: 'Death', label: 'Death' }, { value: 'Setteled', label: 'Settled' }]} onChange={setStatusRemark} />
                </div>
              </div>

              <div className="row">
                <div className="col-md-3 form-group">
                  <label>Payment Mode</label>
                  <SearchableSelect floating label="Payment Mode" placeholder="Select payment mode" value={paymentModeGroup}
                    options={(init?.payModes || []).map((m) => ({ value: String(m.group_code), label: m.group_name }))} onChange={(value) => { setHeads([]); setAccountHeadCode(''); setPaymentModeGroup(value); }} />
                </div>
                <div className="col-md-4 form-group">
                  <label>Account Head</label>
                  <SearchableSelect floating label="Account Head" placeholder="Select account head" value={accountHeadCode}
                    options={heads.map((h) => ({ value: String(h.account_code), label: h.account_name }))} onChange={setAccountHeadCode} />
                </div>
                <div className="col-md-5 form-group">
                  <label>Settlement Remark</label>
                  <input className="form-control input-sm" value={paymentRemark} onChange={(e) => setPaymentRemark(e.target.value)} />
                </div>
              </div>
            </div>
            <div className="panel-footer">
              {(lateFeeOverLimit || overdueOverLimit) && (
                <div className="alert alert-warning" role="alert" style={{ marginBottom: 8, padding: '8px 12px' }}>
                  <p>The entered charges exceed the remaining balance. Apply the current balance or edit the amounts before submitting.</p>
                  {lateFeeOverLimit && (
                    <button type="button" className="btn btn-default btn-sm" disabled={busy}
                      onClick={() => setBounceChargePaid(String(detail.lateFee?.remainingFee || '0.00'))}>
                      Use remaining late fee (₹{detail.lateFee?.remainingFee || '0.00'})
                    </button>
                  )}
                  {overdueOverLimit && (
                    <button type="button" className="btn btn-default btn-sm" disabled={busy}
                      onClick={() => setOverdueInterestPaid(String(detail.overdue?.remaining || '0.00'))}>
                      Use remaining overdue interest (₹{detail.overdue?.remaining || '0.00'})
                    </button>
                  )}
                </div>
              )}
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || detail.hasLiveMandate || lateFeeOverLimit || overdueOverLimit}>
                {busy ? 'Processing...' : isBranch ? 'Submit Settlement Request' : 'Settle & Final Close Loan'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
