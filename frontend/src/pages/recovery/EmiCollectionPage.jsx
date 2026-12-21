import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';
import { addCalendarDaysToIso, istToday } from '../../utils/dateIst';
import SubscriptionCreatePage from '../mandates/SubscriptionCreatePage';
import CollectionSelect from './CollectionSelect';
import './EmiCollectionPage.css';

const PAYMENT_TYPES = ['Emi Collect', 'Late Fees', 'OverDue Interest'];

const FIXI_TYPES = ['Principal Paid','Interest Paid'];
const MANDATE_TYPE = 'Mandate Management';

const cents = (value) => Math.round(Number(value || 0) * 100);
const money = (value) => (value / 100).toFixed(2);

export default function EmiCollectionPage({ isBranch = false }) {
  const [init, setInit] = useState(null);
  const [branchId, setBranch] = useState('');
  const [loanId, setLoan] = useState('');
  const [paymentType, setPaymentType] = useState(PAYMENT_TYPES[0]);
  const [charge, setCharge] = useState(null);
  const isMandate = paymentType === MANDATE_TYPE;
  const [loans, setLoans] = useState([]);
  const isSplit = FIXI_TYPES.includes(paymentType);
  const principalOnly = paymentType === FIXI_TYPES[0];
  const amountColumn = principalOnly ? 'col-sm-4 form-group' : 'col-sm-3 form-group';
  const interestOnly = paymentType === FIXI_TYPES[1];
  const visibleLoans = isSplit ? loans.filter(l => Number(l.isFixi)) : loans;
  const [pickLoan, setPickLoan] = useState(false);
  useEffect(() => {
    if (!pickLoan) return;
    setPickLoan(false);
    const trigger = document.getElementById('emi-loan');
    if (trigger && trigger.getAttribute('aria-expanded') !== 'true') {
      trigger.focus();
      trigger.click();
    }
  }, [pickLoan]);
  const regularTypes = (init?.isAdmin || (isBranch && init?.branches?.length === 1))
    ? [...PAYMENT_TYPES, MANDATE_TYPE] : PAYMENT_TYPES;
  const paymentTypes = [...regularTypes, ...FIXI_TYPES];
  const isEmi = paymentType === PAYMENT_TYPES[0];
  const [installment, setInstallment] = useState(null);
  const [paymentDate, setPaymentDate] = useState(istToday);
  const [editDate, setEditDate] = useState(false);
  const [mode, setMode] = useState('');
  const [heads, setHeads] = useState([]);
  const [head, setHead] = useState('');
  const [paid, setPaid] = useState('');
  const [remarks, setRemarks] = useState('');
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const [alert, setAlert] = useState(null);

  const isBranchAllowedForBackDate = Boolean(
    init?.backDateBranchIds?.includes(String(branchId))
  );
  const canBackDate = Boolean((Number(init?.backDays || 0) > 0 && isBranchAllowedForBackDate));
  const minBackDate = (() => {
    const days = Number(init?.backDays || 0);
    const base = istToday();
    return days <= 0 || !isBranchAllowedForBackDate ? base : addCalendarDaysToIso(base, -days);
  })();

  useEffect(() => {
    apiFetch(isBranch ? '/api/recovery/branch-init' : '/api/recovery/init').then((res) => {
      setInit(res);
      const list = res.branches || [];
      setBranch(list[0]?.Branch_ID || '');
      if (!list.length) {
        setAlert({ type: 'warning', message: 'No branch assigned to your user account.' });
      }
      const modes = res.payModes || [];
      setMode(String((modes.find((item) => /cash/i.test(item.group_name)) || modes[0])?.group_code || ''));
    }).catch((error) => setAlert({ type: 'danger', message: error.message }));
  }, []);

  useEffect(() => {
    if (!branchId) return;
    const controller = new AbortController();
    apiFetch('/api/recovery/filters?' + new URLSearchParams({ branchId }), { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const available = (result.loans || []).filter((loan) => loan.LoanId);
        setLoans(available);
        if (!isSplit) setLoan(available.find(l => !Number(l.isFixi))?.LoanId || '');
      })
      .catch((error) => { if (!controller.signal.aborted) setAlert({ type: 'danger', message: error.message }); });
    return () => controller.abort();
  }, [branchId, isSplit]);

  useEffect(() => {
    if (isMandate || !branchId || !loanId || !paymentDate) return;
    const controller = new AbortController();
    setLoadingQuote(true);
    const endpoint = isEmi ? '/api/recovery/bind?' : '/api/recovery/extra-amount/info?';
    const params = isEmi
      ? { branchId, loanId, payDate: paymentDate, firstOnly: 'true' }
      : { branchId, loanId, paymentType, date: paymentDate };
    apiFetch(endpoint + new URLSearchParams(params), { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (isEmi) {
          setInstallment(result.rows?.[0] || null);
        } else {
          setCharge(result.loan ? result : null);
        }
      })
      .catch((error) => { if (!controller.signal.aborted) setAlert({ type: 'danger', message: error.message }); })
      .finally(() => { if (!controller.signal.aborted) setLoadingQuote(false); });
    return () => controller.abort();
  }, [branchId, loanId, paymentDate, version, isEmi, isMandate, paymentType]);

  useEffect(() => {
    if (!branchId || !mode) return;
    const controller = new AbortController();
    apiFetch('/api/members/account-heads?' + new URLSearchParams({ branchId, groupCode: mode }), { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const rows = result.rows || [];
        setHeads(rows);
        setHead(rows.length === 1 ? String(rows[0].account_code) : '');
      })
      .catch((error) => { if (!controller.signal.aborted) setAlert({ type: 'danger', message: error.message }); });
    return () => controller.abort();
  }, [branchId, mode]);

  const hasQuote = isEmi ? Boolean(installment) : Boolean(charge);
  const currentEmiDue = isEmi ? cents(installment?.default_due_amount ?? 0) : cents(charge?.requiredAmt);
  const totalOutstandingDisplay = isEmi ? (installment?.OutStanding ?? '') : (charge?.totalOutstanding ?? '');
  const maxPayable = isEmi
    ? cents(installment?.OutStanding || installment?.payable_amount) + cents(installment?.Bouncingcharge)
    : cents(charge?.requiredAmt);
  const paidCents = cents(paid);
  const branchLocked = isBranch || Boolean(init && !init.isAdmin && (init.branches || []).length <= 1);
  const eligible = hasQuote && !loadingQuote && paidCents > 0 && paidCents <= maxPayable && head && mode && paymentDate;

  function resetQuote() {
    setInstallment(null);
    setCharge(null);
    setPaid('');
    setLoadingQuote(false);
    setAlert(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (!eligible || saving) return;
    setSaving(true);
    setAlert(null);
    try {
      const modeName = init.payModes.find((item) => String(item.group_code) === mode)?.group_name;
      const payment = isEmi ? {
          branchId, payDate: paymentDate, backDateEntry: editDate, individualCollection: true, isBranchRecovery: Boolean(isBranch),
          rows: [{
            loanId, sNo: installment.sNo, expectedPayable: installment.payable_amount,
            paidAmt: money(paidCents), lateFee: '0.00', actualLateFee: installment.LateFee || '0.00',
            paymentModeGroup: mode, paymentModeName: modeName, accountHeadCode: head,
            payRemarks: remarks, remark: 'Present',
          }],
        } : {
          branchId, loanId, extraAmount: money(paidCents), version: isSplit ? charge.version : undefined, date: paymentDate, backDateEntry: editDate,
          individualCollection: true, isBranchRecovery: Boolean(isBranch), expectedRemaining: money(currentEmiDue), paymentType,
          paymentModeGroup: mode, accountHeadCode: head, remark: remarks,
        };
      const result = await apiFetch(isEmi ? '/api/recovery/submit' : '/api/recovery/extra-amount/submit', {
        method: 'POST', body: JSON.stringify(payment),
      });
      resetQuote();
      setRemarks('');
      setAlert({ type: 'success', message: result.message });
      if (isSplit && totalOutstandingDisplay && paidCents === cents(totalOutstandingDisplay)) {
        setLoans(prev=>prev.filter(l=>l.LoanId!==loanId));
        setLoan('');
        setPaymentType(PAYMENT_TYPES[0]);
      }
      setVersion((current) => current + 1);
    } catch (error) {
      setAlert({ type: 'danger', message: error.message });
    } finally {
      setSaving(false);
    }
  }

  const paymentTypeField = (
    <div className="form-group">
      <label htmlFor="emi-type">Payment Type</label>
      <CollectionSelect id="emi-type" value={paymentType}
        options={paymentTypes.map(type => ({value:type, label:type}))}
        onChange={value => {
          if (value === paymentType) return;
          resetQuote();
          if (FIXI_TYPES.includes(value) || isSplit) {
            setLoan('');
            setRemarks('');
            setPickLoan(FIXI_TYPES.includes(value));
          }
          setPaymentType(value);
        }} />
    </div>
  );

  return (
    <main className={isBranch ? 'branch-emi' : undefined}>
      <PageHeader title="EMI COLLECTION" />
      {alert && <StatusAlert type={alert.type} message={alert.message} onClose={() => setAlert(null)} />}
      {!init && !alert ? <p role="status">Loading EMI Collection…</p> : isMandate ? (
        <SubscriptionCreatePage branchOnly={isBranch} embeddedBranchId={branchId} embeddedLoanId={loanId} paymentTypeField={paymentTypeField} />
      ) : <form className="panel panel-default emi-collection-form" onSubmit={submit}>
        <div className="panel-body">
          <fieldset disabled={saving}>
            <div className="row">
              <div className="col-sm-4 form-group">
                <label htmlFor="emi-branch">Branch</label>
                <CollectionSelect id="emi-branch" value={String(branchId)} disabled={branchLocked}
                  options={(init?.branches || []).map((branch) => ({ value: String(branch.Branch_ID), label: branch.Branch }))}
                  onChange={(value) => { if (value === String(branchId)) return; resetQuote(); setLoan(''); setLoans([]); setHeads([]); setHead(''); setBranch(value); }} />
              </div>
              <div className="col-sm-4 form-group">
                <label htmlFor="emi-loan">Loan ID</label>
                <CollectionSelect id="emi-loan" value={loanId}
                  placeholder={isSplit ? (visibleLoans.length ? 'Select Fixi Loan' : 'No active Fixi Loan in this branch') : 'Select Loan'}
                  options={visibleLoans.map((loan) => ({ value: loan.LoanId, label: Number(loan.isFixi) ? loan.LoanName + ' · Fixi Loan' : loan.LoanName }))}
                  onChange={(value) => { if (value === loanId) return; resetQuote();
                    if (!isSplit && Number(loans.find(l=>l.LoanId===value)?.isFixi)) setPaymentType(FIXI_TYPES[0]);

                    setLoan(value); }} />
              </div>
              <div className="col-sm-4 form-group">
                {paymentTypeField}
              </div>
            </div>
            {isEmi && (
              <div className="row">
                {[
                  ['principal', 'Principal Amount', installment?.principel],
                  ['interest', 'Interest Amount', installment?.interest],
                  ['total', 'Total Amount', installment?.total],
                ].map(([id, label, value]) => (
                  <div className="col-sm-4 form-group" key={id}>
                    <label htmlFor={`emi-${id}`}>{label}</label>
                    <input id={`emi-${id}`} className="form-control input-sm" value={value ?? ''} readOnly />
                  </div>
                ))}
              </div>
            )}
            <div className="row">
              <div className={amountColumn}>
                <label htmlFor="emi-paid">{isSplit ? paymentType : 'Only Paid Amount'}</label>
                <input id="emi-paid" className="form-control input-sm" type="number" min="0.01" step="0.01" max={money(maxPayable)}
                  value={paid} onChange={(event) => setPaid(event.target.value)} disabled={!hasQuote || loadingQuote || (!interestOnly && maxPayable <= 0)} required />
              </div>
              <div className={amountColumn}>
                <label htmlFor="emi-total-due">{isSplit ? (interestOnly ? 'Interest Amount' : 'Outstanding Principal') : isEmi ? 'Current EMI Due' : 'Total Due Amount'}</label>
                <input id="emi-total-due" className="form-control input-sm" value={hasQuote ? (interestOnly ? charge.interestAmount : money(currentEmiDue)) : ''} readOnly />
              </div>
              {!principalOnly && (
                <div className="col-sm-3 form-group">
                  <label htmlFor="emi-outstanding">{interestOnly ? 'Current Interest Due' : 'Total Outstanding'}</label>
                  <input id="emi-outstanding" className="form-control input-sm" value={hasQuote ? (interestOnly ? money(currentEmiDue) : totalOutstandingDisplay) : ''} readOnly />
                </div>
              )}
              <div className={amountColumn}>
                <label htmlFor="emi-date">Date</label>
                <label className="pull-right" style={{ fontWeight: 400 }}>
                  <input type="checkbox" disabled={!canBackDate} checked={editDate && canBackDate} onChange={(event) => {
                    setEditDate(event.target.checked);
                    if (!event.target.checked && paymentDate !== istToday()) { resetQuote(); setPaymentDate(istToday()); }
                  }} /> Back-date entry
                </label>
                <input id="emi-date" className="form-control input-sm" type="date" value={paymentDate} min={minBackDate} max={istToday()}
                  disabled={!editDate || !canBackDate} onChange={(event) => { resetQuote(); setPaymentDate(event.target.value); }} required />
              </div>
            </div>
            <div className="row">
              <div className="col-sm-4 form-group">
                <label htmlFor="emi-mode">Payment Mode</label>
                <CollectionSelect id="emi-mode" value={mode}
                  options={(init?.payModes || []).map((item) => ({ value: String(item.group_code), label: item.group_name }))}
                  onChange={(value) => { setMode(value); setHeads([]); setHead(''); }} />
              </div>
              <div className="col-sm-4 form-group">
                <label htmlFor="emi-head">Account Head</label>
                <CollectionSelect id="emi-head" value={head}
                  options={heads.map((item) => ({ value: String(item.account_code), label: item.account_name }))}
                  onChange={setHead} />
                {branchId && mode && !heads.length && (
                  <small className="text-danger">No account head configured for this branch/mode.</small>
                )}
              </div>
              <div className="col-sm-4 form-group">
                <label htmlFor="emi-remarks">Remarks</label>
                <input id="emi-remarks" className="form-control input-sm" value={remarks} onChange={(event) => setRemarks(event.target.value)} />
              </div>
            </div>
            <div className="clearfix collection-actions">
              <p className="pull-left text-muted" aria-live="polite" style={{ marginBottom: 0 }}>
                {loadingQuote ? 'Loading amount…' : charge ? charge.summaryText : installment
                  ? `Pending till ${installment.default_as_of_fmt || 'today'}: ${installment.default_pending_count || 0} EMI${Number(installment.default_pending_count || 0) === 1 ? '' : 's'} (Rs. ${installment.default_due_amount || '0.00'}) · Next #${installment.sNo} due ${installment.InsDateFmt} (Rs. ${installment.payable_amount})${installment.DisburseDateFmt ? ` · Disb: ${installment.DisburseDateFmt}` : ''} · Max payable (w/ Outstanding): Rs. ${money(maxPayable)}`
                  : loanId && !alert ? 'No payable installment found.' : ''}
              </p>
              <button type="submit" className="btn btn-primary btn-sm pull-right" disabled={!eligible || saving}>
                {saving ? 'Submitting…' : 'Submit'}
              </button>
            </div>
          </fieldset>
        </div>
      </form>}
    </main>
  );
}
