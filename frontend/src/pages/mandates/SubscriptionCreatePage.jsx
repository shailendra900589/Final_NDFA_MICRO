import { displayMessage, outcome } from '../../api/displayMessage';
import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../api/client';
import StatusAlert from '../../components/StatusAlert';
import { LEGACY_REG_CSS, SearchableSelect } from '../members/MemberWizardComponents';

function isValidDdMmYyyy(val) {
  const m = /^(\d{2})(\d{2})(\d{4})$/.exec(String(val || '').trim());
  if (!m) return '';
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function toCalendarDate(value) {
  const text = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const numeric = isValidDdMmYyyy(text);
  if (numeric) return numeric;
  const match = /^(\d{2})-([a-z]{3})-(\d{4})$/i.exec(text);
  if (!match) return '';
  const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(match[2].toLowerCase()) + 1;
  return month ? isValidDdMmYyyy(match[1] + String(month).padStart(2, '0') + match[3]) : '';
}

const SUBSCRIPTION_SELECT_CSS = `
  ${LEGACY_REG_CSS}
  .nd-sub-filter .nd-s2-trigger {
    height: 30px;
    padding: 4px 26px 4px 10px;
    font-size: 12px;
    border-radius: 3px;
  }
  .nd-sub-filter .nd-s2-search {
    color: #222;
    background: #fff;
  }
`;

export default function SubscriptionCreatePage({ branchOnly = false, embeddedBranchId, embeddedLoanId, paymentTypeField } = {}) {
  const mandateUrl = url => branchOnly ? url + (url.includes('?') ? '&' : '?') + 'branchEmi=1' : url;
  const embedded = Boolean(paymentTypeField);
  const [searchParams] = useSearchParams();
  const initialQueryLoanId = embeddedLoanId || searchParams.get('loanId') || '';
  const initialQueryBranchId = embeddedBranchId || searchParams.get('branchId') || '';

  const [init, setInit] = useState({
    branches: [],
    loans: [],
    bankHeads: [],
    defaultBankAccountCode: '140',
    installmentModes: [],
    setuMode: 'test',
    isLiveProduction: false,
    todayIso: '',
    todayDdMmYyyy: '',
  });
  const [branchId, setBranchId] = useState(initialQueryBranchId);
  const [loanId, setLoanId] = useState(initialQueryLoanId);
  const [loanFilter, setLoanFilter] = useState('all');
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({
    maxEmiAmount: '',
    startDate: '',
    endDate: '',
    installmentMode: 'as presented',
    bankAccountCode: '',
    paidDate: '',
    sequenceNumber: 2,
    emiAmount: '',
    remark: 'Collect EMI',
  });
  const [quote, setQuote] = useState(null);
  const [loading, setLoading] = useState(false);
  const [resultType, setResultType] = useState('success');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function loadLoan(bId, lId, fallbackTodayDd = '') {
    if (embedded) setQuote(null);
    if (!lId) {
      setDetail(null);
      return;
    }
    setLoading(true);
    setErr('');
    try {
      const res = await apiFetch(
        mandateUrl(`/api/mandates/subscription/loan?branchId=${encodeURIComponent(bId || '')}&loanId=${encodeURIComponent(lId)}`)
      );
      setDetail(res);
      if (embedded) {
        const params = new URLSearchParams({ branchId: bId, loanId: lId, payDate: res.todayIso || init.todayIso, firstOnly: 'true' });
        try {
          const result = await apiFetch('/api/recovery/bind?' + params);
          setQuote(result.rows?.[0] || null);
        } catch {
          setQuote(null);
        }
      }
      const subRow = res.subscription;
      const subSt = String(subRow?.Status || '').toLowerCase();
      const hasActive = Boolean(subRow && !['completed', 'revoked', 'failed', 'expired'].includes(subSt));
      const todayDd = res.todayDdMmYyyy || fallbackTodayDd || res.loanInfo?.StartDate || '';
      setForm((f) => ({
        ...f,
        maxEmiAmount: hasActive
          ? String(Number(subRow?.amount || 0) / 100 || res.loanInfo?.DenomAmount || '')
          : String(res.loanInfo?.DenomAmount || ''),
        startDate: hasActive ? (subRow?.startDate || todayDd) : todayDd,
        endDate: hasActive ? (subRow?.endDate || res.loanInfo?.EndDate || '') : (res.loanInfo?.EndDate || ''),
        installmentMode: hasActive
          ? (String(subRow?.frequency || '').toLowerCase() === 'as presented' ? 'as presented' : '')
          : f.installmentMode,
        bankAccountCode: subRow?.BankId ? String(subRow.BankId) : f.bankAccountCode,
        emiAmount: res.loanInfo?.DenomAmount || '',
        sequenceNumber: res.nextSequenceNumber || 2,
        paidDate: res.tomorrowDisplay || f.paidDate,
      }));
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadInit(selectedBranch = '', options = {}) {
    const { autoSelectLoan = true, preferredLoanId = '' } = options;
    try {
      const qs = selectedBranch ? `?branchId=${encodeURIComponent(selectedBranch)}` : '';
      const res = await apiFetch(mandateUrl(`/api/mandates/subscription/init${qs}`));
      setInit(res);
      const resolvedBranch = res.selectedBranchId || selectedBranch || '';
      if (resolvedBranch) setBranchId(resolvedBranch);
      const nextBankCode = String(res.defaultBankAccountCode || res.bankHeads?.[0]?.account_code || '140');
      setForm((f) => ({
        ...f,
        startDate: res.todayDdMmYyyy || f.startDate,
        paidDate: f.paidDate || res.tomorrowDisplay,
        bankAccountCode: nextBankCode,
      }));

      if (preferredLoanId && (res.loans || []).some((l) => String(l.LoanId) === String(preferredLoanId))) {
        setLoanId(preferredLoanId);
        await loadLoan(resolvedBranch, preferredLoanId, res.todayDdMmYyyy);
      } else if (autoSelectLoan && (res.loans || []).length > 0) {
        const firstEligible = res.loans.find((l) => !Number(l.HasActiveMandate)) || res.loans[0];
        if (firstEligible?.LoanId) {
          setLoanId(firstEligible.LoanId);
          await loadLoan(resolvedBranch, firstEligible.LoanId, res.todayDdMmYyyy);
        }
      }
    } catch (e) {
      setErr(e.message);
    }
  }

  useEffect(() => {
    loadInit(initialQueryBranchId, { autoSelectLoan: !embedded, preferredLoanId: initialQueryLoanId });
  }, []);

  async function runAction(url, body) {
    setLoading(true);
    setMsg('');
    setErr('');
    try {
      const res = await apiFetch(mandateUrl(url), { method: 'POST', body: JSON.stringify(body) });
      const item = res.results?.[0];
      const state = item ? outcome(item) : url.includes('/predebit/') ? outcome({ ...res, ok: true }) : 'success';
      const reference = displayMessage(String(item?.txnId || item?.id || ''));
      const note = displayMessage(item?.reasonDesc || item?.message) || (!item && res.message);
      const detail = [loanId, reference, note].filter(Boolean).join(' · ');
      if (state === 'failed' || state === 'skipped') {
        setErr(detail || 'Operation could not be completed.');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setResultType(state === 'pending' ? 'info' : 'success');
        setMsg(state === 'pending' ? 'Pending · Awaiting confirmation · ' + detail : detail || 'Operation completed.');
      }
      await loadLoan(branchId, loanId, init.todayDdMmYyyy);
      await loadInit(branchId, { autoSelectLoan: false });
    } catch (e) {
      setErr(e.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setLoading(false);
    }
  }

  function handleCreateSubscription() {
    setMsg('');
    setErr('');
    if (!loanId) {
      setErr('Please select a Loan Account.');
      return;
    }
    const maxAmt = Number(form.maxEmiAmount);
    if (!Number.isFinite(maxAmt) || maxAmt <= 0) {
      setErr('Max EMI Amount must be greater than 0.');
      return;
    }
    const startIso = isValidDdMmYyyy(form.startDate);
    if (!startIso) {
      setErr('Invalid Start Date. Use ddMMyyyy format (e.g. 12122026).');
      return;
    }
    if (init.todayIso && startIso < init.todayIso) {
      setErr(`Start Date (${form.startDate}) cannot be in the past. Use today's date (${init.todayDdMmYyyy || ''}) or later.`);
      return;
    }
    const endIso = isValidDdMmYyyy(form.endDate);
    if (!endIso) {
      setErr('Valid End Date (ddMMyyyy) is required (e.g. 04042027).');
      return;
    }
    if (endIso < startIso) {
      setErr(`End Date (${form.endDate}) cannot be earlier than Start Date (${form.startDate}).`);
      return;
    }
    runAction('/api/mandates/subscription/create', {
      branchId,
      loanId,
      maxEmiAmount: form.maxEmiAmount,
      startDate: form.startDate,
      endDate: form.endDate,
      installmentMode: form.installmentMode,
      bankAccountCode: form.bankAccountCode,
    });
  }

  const sub = detail?.subscription;
  const loanInfo = detail?.loanInfo;
  const pendingExec = detail?.pendingExecutionNotification;
  const latestNotif = detail?.latestNotification;
  const subStatus = String(sub?.Status || '').toLowerCase();
  const canCreateMandate = detail ? (detail.canCreateMandate !== undefined ? Boolean(detail.canCreateMandate) : !sub || ['completed', 'revoked', 'failed', 'expired'].includes(subStatus)) : true;
  const canDeleteMandate = detail ? (detail.canDeleteMandate !== undefined ? Boolean(detail.canDeleteMandate) : Boolean(sub && subStatus !== 'live')) : false;
  const isTerminalStatus = ['revoked', 'completed', 'expired', 'failed'].includes(subStatus);
  const isTestMode = !init.isLiveProduction;

  const allLoans = init.loans || [];
  const pendingLoansCount = useMemo(
    () => allLoans.filter((l) => !Number(l.HasActiveMandate)).length,
    [allLoans]
  );
  const loanOptions = useMemo(() => {
    const filtered = loanFilter === 'pending_only'
      ? allLoans.filter((l) => !Number(l.HasActiveMandate))
      : allLoans;
    return filtered.map((l) => ({
      value: l.LoanId,
      label: `${l.LoanName}${l.LatestMandateStatus ? ` [${String(l.LatestMandateStatus).toUpperCase()}]` : ''}`,
    }));
  }, [allLoans, loanFilter]);

  if (embedded) {
    const locked = loading || !detail;
    const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
    const field = (label, value, key, type = 'text') => (
      <label>{label}<input className="form-control" type={type} value={value ?? ''}
        readOnly={!key} onChange={key ? update(key) : undefined} /></label>
    );
    const dateField = (label, key, { compact = false, min } = {}) => (
      <label>{label}<input className="form-control" type="date" min={min}
        value={toCalendarDate(form[key])} onChange={(event) => {
          const iso = event.target.value;
          const [year, month, day] = iso.split('-');
          setForm((current) => ({ ...current, [key]: compact && iso ? day + month + year : iso }));
        }} /></label>
    );
    const amountField = (label, value, key) => (
      <label>{label}<span className="input-group emi-mandate-amount">
        <span className="input-group-addon" aria-hidden="true">₹</span>
        <input className="form-control" type="number" min="0" step="0.01" value={value ?? ''}
          readOnly={!key} onChange={key ? update(key) : undefined} />
      </span></label>
    );
    const action = (label, color, disabled, handler) => (
      <button type="button" className={`btn btn-${color}`} disabled={locked || disabled} onClick={handler}>{label}</button>
    );
    // Preview the scheduled notice before its debit window opens.
    const selectedNotice = pendingExec || detail?.upcomingExecutionNotification || latestNotif;
    const amountPaise = Number(selectedNotice?.amount);
    const executionAmount = Number.isSafeInteger(amountPaise) && amountPaise > 0
      ? (amountPaise / 100).toFixed(2)
      : '';
    return (
      <section className="panel panel-default emi-mandate" aria-label="Mandate Management">
        <style>{`${SUBSCRIPTION_SELECT_CSS}
          .emi-mandate .panel-body { padding: clamp(14px, 1.7vw, 24px); }
          .emi-mandate { background: #fff; border-radius: 12px; }
          .emi-mandate-grid label { font-size: 12px; color: #182f46; }
          .emi-mandate-grid input[readonly] { background: #f0f3f6; }
          .emi-mandate-grid .btn { min-height: 36px; border-radius: 7px; font-weight: 600; }
          .emi-mandate-grid .btn-success { background: #118447; color: #fff; }
          .emi-mandate-grid .btn-info { background: #087e93; color: #fff; }
          .emi-mandate-grid .btn-send-execution { background: #5141cb; color: #fff; }
          .emi-mandate-grid .btn-revoke-mandate { background: #c51e35; color: #fff; }
          .emi-mandate-grid .emi-mandate-amount { margin-top: 4px; width: 100%; }
          .emi-mandate-grid .emi-mandate-amount .form-control { margin-top: 0; }

          .emi-mandate-grid { display:grid; gap:12px 18px; grid-template-columns:repeat(var(--cols, 4), minmax(0, 1fr)); align-items:end; margin-bottom:14px; }
          .emi-mandate-grid > * { min-width:0; margin:0; }
          .emi-mandate-grid .form-control { margin-top:4px; }
          .emi-mandate-grid button { white-space:normal; }
          @media (max-width: 991px) { .emi-mandate-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
          @media (max-width: 520px) { .emi-mandate-grid { grid-template-columns:minmax(0,1fr); } }
        `}</style>
        <div className="panel-body">
          <StatusAlert type={resultType} message={msg} onDismiss={() => setMsg('')} />
          <StatusAlert type="danger" message={err} onDismiss={() => setErr('')} />
          <div className="emi-mandate-grid" style={{ '--cols': 3 }}>
            <label>Branch<select className="form-control" value={branchId} disabled={loading || branchOnly}
              onChange={(event) => {
                const next = event.target.value;
                setBranchId(next); setLoanId(''); setDetail(null); setQuote(null); setMsg('');
                setLoading(true);
                loadInit(next, { autoSelectLoan: false }).finally(() => setLoading(false));
              }}>
              <option value="" disabled>Select branch</option>
              {init.branches.map((branch) => <option key={branch.Branch_ID} value={branch.Branch_ID}>{branch.Branch}</option>)}
            </select></label>
            <div><label>Loan ID</label><SearchableSelect value={loanId} options={loanOptions} disabled={loading}
              placeholder="—" onChange={(value) => { setLoanId(value); setDetail(null); setMsg(''); loadLoan(branchId, value); }} /></div>
            {paymentTypeField}
            {field('Principal Amount', quote?.principel)}
            {field('Interest Amount', quote?.interest)}
            {field('Total Amount', quote?.total)}
          </div>
          <fieldset disabled={locked}>
          <div className="emi-mandate-grid">
            {amountField('Enter Max EMI Amount', form.maxEmiAmount, 'maxEmiAmount')}
            {dateField('Start Date', 'startDate', { compact: true, min: init.todayIso })}
            {dateField('End Date', 'endDate', { compact: true, min: toCalendarDate(form.startDate) || init.todayIso })}
            <label>Frequency Mode<select className="form-control" value={form.installmentMode} onChange={update('installmentMode')}>
              <option value="as presented">As presented</option><option value="">Auto (Loan Plan)</option>
            </select></label>
            {action('Create AutoPay Mandate', 'success', !canCreateMandate, handleCreateSubscription)}
            {action('Update Mandate Status', 'primary', !sub, () => runAction('/api/mandates/subscription/sync', { loanId, subscriptionId: sub.subscription_id }))}
            {field('Mandate Status', sub?.Status)}
            {field('Mandate ID', sub?.subscription_id)}
          </div>
          {sub?.shortLink && !isTerminalStatus && <p><a href={sub.shortLink} target="_blank" rel="noreferrer">Open customer authorization link</a></p>}
          <div className="emi-mandate-grid" style={{ '--cols': 5 }}>
            {amountField('Enter EMI Amount', form.emiAmount, 'emiAmount')}
            {field('Enter Sequence No.', form.sequenceNumber, 'sequenceNumber', 'number')}
            {dateField('Execute Payment Date', 'paidDate', { min: init.todayIso })}
            {action('Pre Debit Notification', 'primary', !sub || !(Number(form.emiAmount) > 0) || !form.paidDate || !Number.isInteger(Number(form.sequenceNumber)) || Number(form.sequenceNumber) < 2,
              () => runAction('/api/mandates/predebit/send-notification', { items: [{ loanId, amount: form.emiAmount, sequenceNumber: form.sequenceNumber, paidDate: form.paidDate }] }))}
            {action('Get Notification Status', 'info', !latestNotif?.EntryId, () => runAction('/api/mandates/predebit/refresh-notification-status', { items: [{ loanId, entryId: latestNotif.EntryId }] }))}
          </div>
          <div className="emi-mandate-grid">
            {field('UMN', sub?.UMN || sub?.umn)}
            {amountField('Execution Amount', executionAmount)}
            {field('Execution Sequence No.', selectedNotice?.sequenceNumber)}
            {field('Reference ID', selectedNotice?.id)}
            {field('Merchant Transaction ID', selectedNotice?.merchantTransactionId || selectedNotice?.txnId)}
            {field('Remark', form.remark, 'remark')}
            <label>Collection Bank Account<select className="form-control" value={form.bankAccountCode} onChange={update('bankAccountCode')}>
              <option value="">Default Bank</option>
              {init.bankHeads.map((head) => <option key={head.account_code} value={head.account_code}>{head.account_name}</option>)}
            </select></label>
          </div>
          {detail?.upcomingExecutionNotification && !pendingExec && <p>Next execution is scheduled for {detail.upcomingExecutionNotification.executionDateDisplay || detail.upcomingExecutionNotification.executionDate}.</p>}
          <div className="emi-mandate-grid">
            {action('Send Execution', 'send-execution', !pendingExec?.EntryId, () => {
              if (window.confirm(`Send the scheduled debit for loan ${loanId}?`)) runAction('/api/mandates/predebit/execute', { bankAccountCode: form.bankAccountCode, items: [{ loanId, entryId: pendingExec.EntryId, remark: form.remark }] });
            })}
            {action('Get Execution Status', 'info', !selectedNotice?.EntryId, () => runAction('/api/mandates/predebit/sync-execution-status', { bankAccountCode: form.bankAccountCode, items: [{ loanId, entryId: selectedNotice.EntryId, sequenceNumber: selectedNotice.sequenceNumber }] }))}
            {action('Delete', 'danger', !canDeleteMandate, () => {
              if (window.confirm(`Delete the mandate for loan ${loanId}?`)) runAction('/api/mandates/subscription/delete', { loanId, subscriptionId: sub.subscription_id });
            })}
            {action('Revoke', 'revoke-mandate', !sub || isTerminalStatus, () => {
              if (window.confirm(`Revoke the mandate for loan ${loanId}?`)) runAction('/api/mandates/subscription/revoke', { loanId });
            })}
          </div>
          </fieldset>
          {loading && <p role="status">Loading mandate…</p>}
          {init.todayIso && <small>{init.isLiveProduction ? 'Live production' : 'Setu mode: ' + init.setuMode}</small>}
        </div>
      </section>
    );
  }

  return (
    <div className="container-fluid" style={{ paddingBottom: 24 }}>
      <style>{SUBSCRIPTION_SELECT_CSS}</style>
      <div className="toolbar row" style={{ marginBottom: 10 }}>
        <div className="col-sm-12">
          <div className="page-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '8px 0 12px', borderBottom: '2px solid #DE3E07', paddingBottom: 6 }}>
            <h3 style={{ margin: 0, color: '#1e3a8a', fontWeight: 700, fontSize: 18 }}>
              CREATE SUBSCRIPTION / UPI AUTOPAY MANDATE
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                className={`label ${isTestMode ? 'label-warning' : 'label-danger'}`}
                style={{ fontSize: 11, padding: '5px 9px' }}
              >
                {init.setuMode === 'test'
                  ? 'TEST MODE (Safe Simulator - No Live Calls)'
                  : init.setuMode === 'sandbox'
                  ? 'UAT SANDBOX MODE'
                  : 'LIVE PRODUCTION'}
              </span>
              <span style={{ fontSize: 12, color: '#333', fontWeight: 600 }}>{init.todayIso}</span>
            </div>
          </div>
        </div>
      </div>

      <StatusAlert type={resultType} message={msg} onDismiss={() => setMsg('')} />
      <StatusAlert type="danger" message={err} onDismiss={() => setErr('')} />

      <div style={{ background: '#0d0d0d', color: '#fff', padding: '12px 15px', borderRadius: 2, marginBottom: 14 }}>
        <div className="row">
          <div className="col-md-3 form-group" style={{ marginBottom: 6 }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>BRANCH</label>
            <select
              className="form-control input-sm"
              value={branchId}
              onChange={(e) => {
                const val = e.target.value;
                setBranchId(val);
                setLoanId('');
                setDetail(null);
                setMsg('');
                setErr('');
                loadInit(val, { autoSelectLoan: true });
              }}
            >
              <option value="">-- Select Branch --</option>
              {(init.branches || []).map((b) => (
                <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>
              ))}
            </select>
          </div>
          <div className="col-md-5 form-group nd-sub-filter" style={{ marginBottom: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: '#fff', margin: 0 }}>LOAN ACCOUNT</label>
              <span style={{ fontSize: 11 }}>
                <button
                  type="button"
                  onClick={() => setLoanFilter('all')}
                  style={{
                    background: loanFilter === 'all' ? '#DE3E07' : 'transparent',
                    color: '#fff',
                    border: '1px solid #555',
                    borderRadius: 2,
                    padding: '1px 6px',
                    marginRight: 4,
                    cursor: 'pointer',
                    fontSize: 10,
                  }}
                >
                  All ({allLoans.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLoanFilter('pending_only')}
                  style={{
                    background: loanFilter === 'pending_only' ? '#DE3E07' : 'transparent',
                    color: '#fff',
                    border: '1px solid #555',
                    borderRadius: 2,
                    padding: '1px 6px',
                    cursor: 'pointer',
                    fontSize: 10,
                  }}
                >
                  Without Mandate ({pendingLoansCount})
                </button>
              </span>
            </div>
            <SearchableSelect
              value={loanId}
              options={loanOptions}
              placeholder="-- Search Loan ID / Member / Name --"
              onChange={(val) => {
                setLoanId(val);
                setMsg('');
                setErr('');
                loadLoan(branchId, val, init.todayDdMmYyyy);
              }}
            />
          </div>
          <div className="col-md-4 form-group" style={{ marginBottom: 6 }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>COLLECTION BANK ACCOUNT HEAD</label>
            <select
              className="form-control input-sm"
              value={form.bankAccountCode}
              onChange={(e) => setForm({ ...form, bankAccountCode: e.target.value })}
            >
              <option value="">-- Default Bank --</option>
              {(init.bankHeads || []).map((h) => (
                <option key={h.account_code} value={h.account_code}>{h.account_name}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {loanInfo && (
        <div className="alert alert-info" style={{ padding: '8px 12px', marginBottom: 14, fontSize: 12 }}>
          <strong>Member:</strong> {loanInfo.Name} ({loanInfo.Member_id}) &nbsp;|&nbsp;
          <strong>Mobile:</strong> {loanInfo.mobile || '-'} &nbsp;|&nbsp;
          <strong>EMI:</strong> ₹{loanInfo.DenomAmount} &nbsp;|&nbsp;
          <strong>Plan:</strong> {loanInfo.Mode} &nbsp;|&nbsp;
          <strong>Next Due:</strong> {loanInfo.NextDueDisplay || '-'} &nbsp;|&nbsp;
          <strong>Unpaid EMIs:</strong> {loanInfo.UnpaidCount}
        </div>
      )}

      {loanId && (
        <div className="row">
          <div className="col-md-6">
            <div className="panel panel-white" style={{ borderColor: '#d9d9d9' }}>
              <div style={{ background: '#0d0d0d', color: '#fff', padding: '8px 12px', fontWeight: 700, fontSize: 12 }}>
                1. AUTOPAY MANDATE REGISTRATION & STATUS
              </div>
              <div className="panel-body">
                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label>Mandate ID</label>
                    <input className="form-control input-sm" readOnly value={sub?.subscription_id || ''} placeholder="No active mandate" />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label>Mandate Status</label>
                    <input className="form-control input-sm" readOnly value={sub?.Status || ''} />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label>Frequency</label>
                    <input className="form-control input-sm" readOnly value={sub?.frequency || form.installmentMode || loanInfo?.Mode || ''} />
                  </div>
                </div>
                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label>Customer UMN</label>
                    <input className="form-control input-sm" readOnly value={sub?.umn || ''} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label>Merchant Ref ID</label>
                    <input className="form-control input-sm" readOnly value={sub?.UnreferenceId || ''} />
                  </div>
                </div>

                {sub?.shortLink && (
                  <div className="form-group">
                    <a href={sub.shortLink} target="_blank" rel="noreferrer" className="btn btn-info btn-xs">
                      Pay Now / Open Customer Authorization Link
                    </a>
                  </div>
                )}

                <div className="row">
                  <div className="col-sm-3 form-group">
                    <label>Max EMI (₹)</label>
                    <input
                      type="number"
                      className="form-control input-sm"
                      disabled={loading || !canCreateMandate || !form.installmentMode}
                      value={form.maxEmiAmount}
                      onChange={(e) => setForm({ ...form, maxEmiAmount: e.target.value })}
                    />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label>Start (ddMMyyyy)</label>
                    <input
                      className="form-control input-sm"
                      readOnly
                      title="Today IST in ddMMyyyy (matching legacy ASP.NET Subscription Create)"
                      value={form.startDate}
                    />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label>End (ddMMyyyy)</label>
                    <input
                      className="form-control input-sm"
                      disabled={loading || !canCreateMandate}
                      placeholder="ddMMyyyy"
                      value={form.endDate}
                      onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label>Installment Mode</label>
                    <select
                      className="form-control input-sm"
                      disabled={loading || !canCreateMandate}
                      value={form.installmentMode}
                      onChange={(e) => {
                        const mode = e.target.value;
                        setForm((f) => ({
                          ...f,
                          installmentMode: mode,
                          maxEmiAmount: !mode ? String(loanInfo?.DenomAmount || f.maxEmiAmount || '') : f.maxEmiAmount,
                        }));
                      }}
                    >
                      <option value="as presented">as presented</option>
                      <option value="">Auto (Loan Plan)</option>
                    </select>
                  </div>
                </div>

                <div className="btn-toolbar" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={loading || !loanId || !canCreateMandate}
                    onClick={handleCreateSubscription}
                  >
                    Create Auto Pay Subscription
                  </button>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    disabled={loading || !sub}
                    onClick={() => runAction('/api/mandates/subscription/sync', { loanId, subscriptionId: sub?.subscription_id })}
                  >
                    Update Payment Mandate
                  </button>
                  <button
                    type="button"
                    className="btn btn-warning btn-sm"
                    disabled={loading || !sub || isTerminalStatus}
                    onClick={() => runAction('/api/mandates/subscription/revoke', { loanId })}
                  >
                    Revoke
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={loading || !canDeleteMandate}
                    onClick={() => runAction('/api/mandates/subscription/delete', { loanId, subscriptionId: sub?.subscription_id })}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="col-md-6">
            <div className="panel panel-white" style={{ borderColor: '#d9d9d9' }}>
              <div style={{ background: '#0d0d0d', color: '#fff', padding: '8px 12px', fontWeight: 700, fontSize: 12 }}>
                2. PRE-DEBIT NOTIFICATION & EMI EXECUTION
              </div>
              <div className="panel-body">
                <div className="row">
                  <div className="col-sm-4 form-group">
                    <label>EMI Amount (₹)</label>
                    <input
                      type="number"
                      className="form-control input-sm"
                      value={form.emiAmount}
                      onChange={(e) => setForm({ ...form, emiAmount: e.target.value })}
                    />
                  </div>
                  <div className="col-sm-4 form-group">
                    <label>Sequence No</label>
                    <input
                      type="number"
                      min="2"
                      className="form-control input-sm"
                      value={form.sequenceNumber}
                      onChange={(e) => setForm({ ...form, sequenceNumber: e.target.value })}
                    />
                  </div>
                  <div className="col-sm-4 form-group">
                    <label>Execute Payment Date</label>
                    <input
                      className="form-control input-sm"
                      value={form.paidDate}
                      onChange={(e) => setForm({ ...form, paidDate: e.target.value })}
                    />
                  </div>
                </div>
                <div className="btn-toolbar">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={loading || !sub}
                    onClick={() => runAction('/api/mandates/predebit/send-notification', {
                      items: [{ loanId, amount: form.emiAmount, sequenceNumber: form.sequenceNumber, paidDate: form.paidDate }],
                    })}
                  >
                    Pre Debit Notification
                  </button>
                  <button
                    type="button"
                    className="btn btn-info btn-sm"
                    disabled={loading || !sub}
                    onClick={() => runAction('/api/mandates/predebit/refresh-notification-status', {
                      items: [{ loanId, entryId: latestNotif?.EntryId }],
                    })}
                  >
                    Get Notification Status
                  </button>
                </div>

                <hr style={{ margin: '12px 0' }} />
                <div style={{ fontWeight: 700, marginBottom: 8, fontSize: 12 }}>Ready for EMI Collection / Execution</div>
                {!pendingExec && detail?.upcomingExecutionNotification && (
                  <div className="alert alert-info" style={{ padding: '6px 10px', fontSize: 11, marginBottom: 8 }}>
                    Next notification (Seq #{detail.upcomingExecutionNotification.sequenceNumber}) is scheduled for{' '}
                    <strong>
                      {detail.upcomingExecutionNotification.executionDateDisplay || detail.upcomingExecutionNotification.executionDate}
                    </strong>{' '}
                    — execution opens on that scheduled date.
                  </div>
                )}
                <div className="row">
                  <div className="col-sm-5 form-group">
                    <label>Pending Ref ID</label>
                    <input className="form-control input-sm" readOnly value={pendingExec?.id || ''} />
                  </div>
                  <div className="col-sm-2 form-group">
                    <label>Seq No</label>
                    <input className="form-control input-sm" readOnly value={pendingExec?.sequenceNumber || ''} />
                  </div>
                  <div className="col-sm-2 form-group">
                    <label>Amount (₹)</label>
                    <input
                      className="form-control input-sm"
                      readOnly
                      value={pendingExec?.amount ? (Number(pendingExec.amount) / 100).toFixed(2) : ''}
                    />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label>Remark</label>
                    <input
                      className="form-control input-sm"
                      value={form.remark}
                      onChange={(e) => setForm({ ...form, remark: e.target.value })}
                    />
                  </div>
                </div>
                <div className="btn-toolbar">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={loading || !pendingExec}
                    onClick={() => runAction('/api/mandates/predebit/execute', {
                      bankAccountCode: form.bankAccountCode,
                      items: [{ loanId, entryId: pendingExec?.EntryId, remark: form.remark }],
                    })}
                  >
                    Collect EMI
                  </button>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    disabled={loading || !sub}
                    onClick={() => runAction('/api/mandates/predebit/sync-execution-status', {
                      bankAccountCode: form.bankAccountCode,
                      items: [{ loanId, entryId: pendingExec?.EntryId || latestNotif?.EntryId, sequenceNumber: pendingExec?.sequenceNumber || latestNotif?.sequenceNumber }],
                    })}
                  >
                    Status Update Of Collected EMI
                  </button>
                </div>

                {isTestMode && sub && (
                  <div style={{ marginTop: 12, padding: '8px 10px', background: '#fff8e1', border: '1px dashed #d97706', borderRadius: 2 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#92400e', marginBottom: 6 }}>
                      TEST MODE WEBHOOK SIMULATOR (No Live Bank Requests Sent)
                    </div>
                    <div className="btn-toolbar">
                      <button
                        type="button"
                        className="btn btn-default btn-xs"
                        disabled={loading || !pendingExec}
                        onClick={() => runAction('/api/mandates/predebit/sync-execution-status', {
                          bankAccountCode: form.bankAccountCode,
                          simulateOutcome: 'failed',
                          items: [{ loanId, entryId: pendingExec?.EntryId || latestNotif?.EntryId, sequenceNumber: pendingExec?.sequenceNumber || latestNotif?.sequenceNumber }],
                        })}
                      >
                        Simulate Debit Failed (Retry Queue)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {detail && (
        <div className="row">
          <div className="col-md-6">
            <div className="panel panel-white">
              <div style={{ background: '#0d0d0d', color: '#fff', padding: '7px 12px', fontWeight: 700, fontSize: 12 }}>
                RECENT PRE-DEBIT NOTIFICATIONS
              </div>
              <div className="panel-body table-responsive" style={{ padding: 0 }}>
                <table className="table table-bordered table-condensed" style={{ marginBottom: 0, fontSize: 11 }}>
                  <thead>
                    <tr style={{ background: '#DE3E07', color: '#FFFFCC' }}>
                      <th>Seq</th><th>Amount (₹)</th><th>Exec Date</th><th>Notif Status</th><th>Exec Status</th><th>Remark</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.notifications || []).map((n, idx) => (
                      <tr key={n.EntryId} style={{ background: idx % 2 === 0 ? '#fdf6e3' : '#fff' }}>
                        <td>{n.sequenceNumber}</td>
                        <td>{(Number(n.amount || 0) / 100).toFixed(2)}</td>
                        <td>{n.executionDate}</td>
                        <td><strong>{n.status}</strong></td>
                        <td>{n.ExecutionStatus || 'pending'}</td>
                        <td>{displayMessage(n.Remark)}</td>
                      </tr>
                    ))}
                    {!detail.notifications?.length && <tr><td colSpan={6} className="text-center">No notifications found</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div className="col-md-6">
            <div className="panel panel-white">
              <div style={{ background: '#0d0d0d', color: '#fff', padding: '7px 12px', fontWeight: 700, fontSize: 12 }}>
                RECENT EXECUTIONS & DEDUCTIONS
              </div>
              <div className="panel-body table-responsive" style={{ padding: 0 }}>
                <table className="table table-bordered table-condensed" style={{ marginBottom: 0, fontSize: 11 }}>
                  <thead>
                    <tr style={{ background: '#DE3E07', color: '#FFFFCC' }}>
                      <th>Seq</th><th>Amount (₹)</th><th>Status</th><th>RRN / Txn</th><th>Reason / NPCI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.executions || []).map((ex, idx) => (
                      <tr key={ex.EntryId} style={{ background: idx % 2 === 0 ? '#fdf6e3' : '#fff' }}>
                        <td>{ex.sequenceNumber}</td>
                        <td>{(Number(ex.amount || 0) / 100).toFixed(2)}</td>
                        <td><strong>{ex.status}</strong></td>
                        <td>{ex.Rrn || ex.txnId}</td>
                        <td>{displayMessage(ex.NpciErrDesc || ex.Description || ex.SetuDescription || ex.Remark)}</td>
                      </tr>
                    ))}
                    {!detail.executions?.length && <tr><td colSpan={5} className="text-center">No executions found</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
