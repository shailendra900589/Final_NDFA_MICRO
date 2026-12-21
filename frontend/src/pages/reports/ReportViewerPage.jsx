import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import { apiFetch } from '../../api/client';
import { istToday } from '../../utils/dateIst';
import { SearchableSelect } from '../members/MemberWizardComponents';
import { SHARED_REPORT_CSS, getLiveClockUpper } from './MandatesReportPage';

const REPORT_TITLES = {
  'loan-card': 'LOAN CARD SHEET',
  'member-report': 'CUSTOMER / MEMBER REPORT',
  'member-report-new': 'CUSTOMER / MEMBER REPORT',
  'disbursement-report': 'DISBURSEMENT DETAILS',
  'disbursement-det-report-new': 'DISBURSEMENT DETAILS',
  'recovery-report': 'RECOVERY COLLECTION DETAILS',
  'recovery-coll-det-report-new': 'RECOVERY COLLECTION DETAILS',
  'recovery-summary-report': 'RECOVERY SUMMARY REPORT',
  'rec-summ-det-report-new': 'RECOVERY SUMMARY REPORT',
  'settled-report': 'SETTLEMENT REPORT',
  'settled-report-news': 'SETTLEMENT REPORT',
  'settled-report-new': 'SETTLEMENT REPORT',
  'loan-account-open-report': 'ACTIVE LOAN ACCOUNTS REPORT',
  'loan-account-open-report-new': 'ACTIVE LOAN ACCOUNTS REPORT',
  'coll-dem-sheet': 'COLLECTION & DEMAND SHEET',
  'coll-dem-sheet-new': 'COLLECTION & DEMAND SHEET',
  'consumer-guide': 'CONSUMER GUIDE 70 REPORT',
  'cibil-mfi-report': 'CIBIL MFI BUREAU REPORT',
  'extra-amount-report': 'EXTRA PAID AMOUNT REPORT',
  'loan-expiry-report': 'LOAN EXPIRY REPORT',
  'loan-grantor-report': 'LOAN GUARANTOR REPORT',
  'loan-account-report': 'LOAN ACCOUNT REPORT',
  'default-loan-account': 'Pending EMI Report',
  'mandates-report': 'MANDATES REPORT',
  'mandates-on-date-report': 'CURRENT MANDATES & PREDEBIT STATUS REPORT',
  'revoke-mandates-report': 'REVOKE MANDATES REPORT',
  'loan-balance-report': 'LOAN BALANCE REPORT',
  'auditor-outstanding': 'OUTSTANDING PRINCIPAL & INTEREST REPORT',
  'customer-statement': 'CUSTOMER ACCOUNT STATEMENT',
};

const NEEDS_LOAN = new Set([
  'loan-card',
  'customer-statement',
  'mandates-report',
  'mandates-on-date-report',
  'revoke-mandates-report',
  'recovery-report',
]);

const DEFAULT_QUERY = {
  branchId: 'All',
  loanId: 'All',
  memberId: 'All',
  product: 'All',
  loanType: 'All',
  agentCode: 'All',
  collectorCode: 'All',
  paymentMode: 'All',
  newBusiness: 'All',
  bucket: '0',
  npaStatus: 'All',
  status: 'All',
  fromDate: '',
  toDate: '',
  search: '',
  limit: '50000',
};

const DEFAULT_LOAN_BUCKETS = [
  { value: 'All', label: 'All' },
  { value: '3', label: '0-3' },
  { value: '7', label: '4-7' },
  { value: '15', label: '8-15' },
  { value: '30', label: '16-30' },
  { value: '500', label: '>30' },
];

const DEFAULT_LOAN_NPA = [
  { value: 'All', label: 'All' },
  { value: 'Yes', label: 'Active' },
  { value: 'No', label: 'De-Active' },
];

const RECOVERY_SUMMARY_STATUSES = [
  { value: 'All', label: 'All' },
  { value: 'CLOSE', label: 'CLOSE' },
  { value: 'ACTIVE', label: 'ACTIVE' },
];

function MultiPicker({ options, value, onChange, noun = 'branches' }) {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const button = React.useRef(null);
  const ids = String(value).split(',');
  const names = options.filter(o => ids.includes(String(o.value))).map(o => o.label);
  function toggle(id) {
    const next = ids.filter(v => v !== 'All' && v !== id);
    if (!ids.includes(id)) next.push(id);
    onChange(id === 'All' || !next.length ? String(options[0].value) : next.join(','));
  }
  return <div className="disb-picker"
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
    onKeyDown={e => { if (e.key === 'Escape') { setOpen(false); button.current.focus(); } }}>
    <button type="button" ref={button} aria-expanded={open} title={names.join(', ')}
      onClick={() => { setTerm(''); setOpen(!open); }}>
      <span>{noun === 'buckets' ? names.join(', ') : names.length > 1 ? names.length + ' branches selected' : names[0] || 'All'}</span> &#9662;
    </button>
    {open && <div role="group" tabIndex={-1} aria-label={"Select " + noun}>
      <input autoFocus type="search" placeholder={"Search " + noun} aria-label={"Search " + noun}
        value={term} onChange={e => setTerm(e.target.value)} />
      {options.filter(o => o.value === 'All' || o.label.includes(term.trim().toUpperCase())).map(o =>
        <label key={o.value} onMouseDown={e => e.preventDefault()}><input type="checkbox" checked={ids.includes(String(o.value))}
          onChange={() => toggle(String(o.value))} />{o.label}</label>)}
    </div>}
  </div>;
}

export default function ReportViewerPage({ reportKey = 'member-report' }) {
  const { user } = useAuth();
  const isDisbursement = ['disbursement-report', 'disbursement-det-report-new'].includes(reportKey);
  const isAdmin = isAdminUser(user);
  const [clock, setClock] = useState(getLiveClockUpper);
  const [filtersMeta, setFiltersMeta] = useState({
    branches: [],
    centers: [],
    agents: [],
    products: [],
    purposes: [],
    statuses: [],
    loanTypes: [],
    paymentModes: [],
    loans: [],
    members: [],
  });
  const isRecoverySummary = reportKey === 'recovery-summary-report' || reportKey === 'rec-summ-det-report-new' || reportKey === 'rec-summ-det-report';
  const [q, setQ] = useState(DEFAULT_QUERY);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const id = setInterval(() => setClock(getLiveClockUpper()), 30000);
    return () => clearInterval(id);
  }, []);

  const metaVersion = React.useRef(0);
  async function initFilters(selectedBranchId = 'All') {
    const version = ++metaVersion.current;
    try {
      const f = await apiFetch(`/api/reports/filters?reportKey=${encodeURIComponent(reportKey)}&branchId=${encodeURIComponent(selectedBranchId)}`);
      if (version !== metaVersion.current) return null;
      setFiltersMeta((prev) => ({
        ...prev,
        ...f,
        branches: f.branches?.length ? f.branches : prev.branches,
      }));
      return f;
    } catch (e) {
      if (version === metaVersion.current) setErr(e.message);
      return null;
    }
  }

  const [appliedQuery, setAppliedQuery] = useState(null);

  const queryVersion = React.useRef(0);
  const [readyKey, setReadyKey] = useState(null);
  const queryRequest = React.useRef(null);
  const searchTimer = React.useRef(null);
  async function runQuery() {
    clearTimeout(searchTimer.current);
    queryRequest.current?.abort();
    const controller = new AbortController();
    queryRequest.current = controller;
    const version = ++queryVersion.current;
    const merged = q;
    if ((isRecoverySummary || isDisbursement) && merged.fromDate && merged.toDate && merged.fromDate > merged.toDate) {
      setLoading(false);
      setErr('From date must be on or before To date.');
      return;
    }
    setLoading(true);
    setErr('');
    try {
      const params = new URLSearchParams(merged);
      if (isLoanExpiry || isDefaultLoan) params.delete('product');
      if (isDisbursement && String(merged.branchId).includes(',')) {
        params.set('branchIds', merged.branchId);
        params.delete('branchId');
      }
      const qs = params.toString();
      const res = await apiFetch(`/api/reports/data/${reportKey}?${qs}`, { signal: controller.signal });
      if (version !== queryVersion.current) return;
      setResult(res);
      setAppliedQuery(isLoanExpiry ? Object.fromEntries(params) : merged);
    } catch (e) {
      if (version === queryVersion.current) setErr(e.message);
    } finally {
      if (version === queryVersion.current) setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    setReadyKey(null);
    setResult(null);
    setAppliedQuery(null);
    setErr('');
    (async () => {
      const f = await initFilters('All');
      if (!active || !f) return;
      const initB = pickInitialBranchId(user, f.branches || []);
      const linkedDate = new URLSearchParams(window.location.search).get('asOf');
      const today = ['default-loan-account', 'loan-expiry-report'].includes(reportKey) && /^\d{4}-\d{2}-\d{2}$/.test(linkedDate)
        ? linkedDate : istToday();
      const datesOptional = isRecoverySummary;
      const tillDateOnly = reportKey === 'loan-expiry-report' || reportKey === 'default-loan-account';
      const initial = {
        ...DEFAULT_QUERY,
        branchId: initB || 'All',
        fromDate: datesOptional || tillDateOnly ? '' : today,
        toDate: datesOptional ? '' : today,
        loanId: (reportKey === 'loan-card' || reportKey === 'customer-statement') ? (f.loans?.[0]?.LoanId || '') : 'All',
      };
      setQ(initial);
      setReadyKey(reportKey);
    })();
    return () => { active = false; metaVersion.current++; };
  }, [reportKey, user]);

  useEffect(() => {
    if (readyKey !== reportKey) return;
    setLoading(true);
    setResult(null);
    searchTimer.current = setTimeout(runQuery, 220);
    return () => {
      clearTimeout(searchTimer.current);
      queryVersion.current++;
      queryRequest.current?.abort();
    };
  }, [readyKey, reportKey, q]);

  const branchOptions = useMemo(() => [
    ...(isAdmin ? [{ value: 'All', label: 'All' }] : []),
    ...(filtersMeta.branches || []).map((b) => ({
      value: b.Branch_ID,
      label: String(b.Branch || '').toUpperCase(),
    })),
  ], [filtersMeta.branches, isAdmin]);

  const loanOptions = useMemo(() => [
    ...(reportKey !== 'loan-card' && reportKey !== 'customer-statement' ? [{ value: 'All', label: 'All' }] : []),
    ...(filtersMeta.loans || []).map((l) => ({
      value: l.LoanId,
      label: l.LoanName || l.LoanId,
    })),
  ], [filtersMeta.loans, reportKey]);

  const agentOptions = useMemo(() => [
    { value: 'All', label: 'All' },
    ...(filtersMeta.agents || []).map((a) => ({
      value: a.FO_ID,
      label: a.FO_ID_Name || `${a.FO_ID}; ${a.Name || ''}`,
    })),
  ], [filtersMeta.agents]);

  const memberOptions = useMemo(() => [
    { value: 'All', label: 'All' },
    ...(filtersMeta.members || []).map((m) => ({
      value: m.Member_Id,
      label: m.MemName || `${m.Member_Id}; ${m.Name || ''}`,
    })),
  ], [filtersMeta.members]);

  const paymentModeOptions = useMemo(() => [
    { value: 'All', label: 'All' },
    ...((filtersMeta.paymentModes && filtersMeta.paymentModes.length)
      ? filtersMeta.paymentModes
      : [
          { value: '2', label: 'Bank Accounts' },
          { value: '7', label: 'Cash Accounts' },
        ]),
  ], [filtersMeta.paymentModes]);

  const isDefaultLoan = reportKey === 'default-loan-account';
  const isRecoveryDet = reportKey === 'recovery-report' || reportKey === 'recovery-coll-det-report-new';
  const isGreenTheme = result?.meta?.headerTheme === 'green' || isRecoveryDet;
  const isSettlementReport = reportKey === 'settled-report';
  const [closedLoanOptions, setClosedLoanOptions] = useState([]);
  const [closedLoansLoading, setClosedLoansLoading] = useState(false);

  useEffect(() => {
    if (!isSettlementReport) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ branchId: q.branchId });
    setClosedLoanOptions([]);
    setClosedLoansLoading(true);
    apiFetch(`/api/reports/data/${reportKey}?${params}`, { signal: controller.signal })
      .then((report) => {
        if (controller.signal.aborted) return;
        setClosedLoanOptions([
          { value: 'All', label: 'All' },
          ...new Map(report.rows.map((row) => {
            const value = isSettlementReport ? row.loan_id : row.LoanId;
            const label = [value, isSettlementReport ? row.memid : row.Member_id, row.Name].filter(Boolean).join(' / ');
            return [value, { value, label }];
          }).filter(([value]) => value)).values(),
        ]);
      })
      .catch((error) => { if (!controller.signal.aborted) setErr(error.message); })
      .finally(() => { if (!controller.signal.aborted) setClosedLoansLoading(false); });
    return () => controller.abort();
  }, [isSettlementReport, reportKey, q.branchId]);
  const isLoanExpiry = reportKey === 'loan-expiry-report';
  const compactReport = isDefaultLoan || isLoanExpiry;
  const expiryOptions = useMemo(() => {
    if (!isLoanExpiry) return {};
    const list = (filtersMeta.assignments || []).filter(r => q.branchId === 'All' || String(r.Branch_ID) === String(q.branchId));
    function options(id, name) {
      const items = new Map();
      for (const row of list) {
        const code = String(row[id] || '').trim();
        if (code) items.set(code, { value: code, label: [code, row[name]].filter(Boolean).join(' / ') });
      }
      return [{ value: 'All', label: 'All' }, ...Array.from(items.values()).sort((a,b) => a.label.localeCompare(b.label))];
    }
    return { member: options('Member_Id','Name'), employee: options('FO_ID','Agent_Name'), collector: options('CollectorId','CollectorName') };
  }, [isLoanExpiry, filtersMeta.assignments, q.branchId]);
  const usesCurrentCriteria = isRecoveryDet || isRecoverySummary;
  const numKeys = useMemo(() => new Set(result?.meta?.numericKeys || []), [result?.meta?.numericKeys]);
  const queryString = new URLSearchParams(isDefaultLoan ? Object.entries(q).filter(([key]) => key !== "product") : (isLoanExpiry || isSettlementReport || isRecoverySummary) ? (appliedQuery || q) : q).toString();
  const cols = (result?.columns || []).filter((column) => !/\bcent(?:er|re)\b/i.test(column.label));
  const rows = result?.rows || [];
  const summary = result?.summary || {};
  const extraTables = (result?.extraTables || []).filter((table) => !/\bcent(?:er|re)\b/i.test(table.title)).map((table) => ({ ...table, columns: table.columns.filter((column) => !/\bcent(?:er|re)\b/i.test(column.label)) }));
  const headingTitle = (result?.title || REPORT_TITLES[reportKey] || 'Report').toUpperCase();

  return (
    <div className="nd-reg-page">
      <style>{`${SHARED_REPORT_CSS}
        .nd-sum-criteria-row {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
          align-items: center;
          margin-bottom: 10px;
        }
        .nd-sum-criteria-row2 {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 0.9fr) auto;
          gap: 14px;
          align-items: center;
        }
        .nd-sum-criteria-item {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }
        .nd-sum-criteria-lbl {
          min-width: 118px;
          font-size: 11px;
          font-weight: 700;
          color: #111;
          text-transform: uppercase;
          margin: 0;
          white-space: nowrap;
        }
        .nd-sum-criteria-ctrl { flex: 1 1 auto; min-width: 0; }
        .nd-sum-criteria-ctrl .form-control,
        .nd-sum-criteria-ctrl .nd-s2-trigger {
          height: 32px;
          font-size: 12px;
          font-weight: 600;
          border: 1px solid #ccc;
          border-radius: 2px;
        }
        .nd-sum-status-active {
          display: inline-block;
          background: #059669;
          color: #ffffff;
          font-size: 10px;
          font-weight: 700;
          padding: 2px 8px;
          border-radius: 4px;
          line-height: 1.3;
          letter-spacing: 0.2px;
        }
        .nd-sum-status-close {
          display: inline-block;
          color: #222222;
          font-size: 10.5px;
          font-weight: 500;
        }
        .nd-rpt-grid.nd-rpt-grid-summary {
          font-size: 9.5px;
        }
        .nd-rpt-grid.nd-rpt-grid-summary thead th {
          font-size: 9px;
          padding: 4px 4px;
          white-space: normal;
          line-height: 1.15;
        }
        .nd-rpt-grid.nd-rpt-grid-summary tbody td,
        .nd-rpt-grid.nd-rpt-grid-summary tfoot td {
          padding: 3px 4px;
          font-size: 9.5px;
        }
        .nd-rpt-grid-wrap.nd-rpt-grid-summary-wrap {
          margin-bottom: 24px;
        }
        @media (max-width: 991px) {
          .nd-sum-criteria-row, .nd-sum-criteria-row2 {
            grid-template-columns: 1fr;
            gap: 8px;
          }
        }
      `}</style>

      {/* Top Heading & Clock */}
      {!compactReport && <div className="nd-reg-topbar" style={{ marginBottom: 8 }}>
        <h3 className="nd-reg-heading">{headingTitle}</h3>
        <span style={{ fontSize: 11.5, color: '#555', fontWeight: 500 }}>{clock}</span>
      </div>}

      {err && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{err}</div>}

      {compactReport && (
        <div className="nd-loan-stage pending-summary">
          <h3>{headingTitle}</h3>
          <span><i className="fa fa-calendar" aria-hidden="true" />
            {isDefaultLoan ? 'Pending EMIs and unpaid Fixi interest as of ' : 'Outstanding expiries and loans closed through '}
            <strong>{(q.toDate || istToday()).split('-').reverse().join('/')}</strong>
          </span>
          <a href={(isDefaultLoan ? '/loan-expiry-report' : '/default-loan-account') + '?asOf=' + (q.toDate || istToday())}>
            {isDefaultLoan ? 'View Loan Expiry Report' : 'View Pending EMI Report'} <i className="fa fa-arrow-right" aria-hidden="true" />
          </a>
          <style>{`
            .nd-loan-stage {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin:0 0 12px;padding:10px 14px;background:#edf6ff;border:1px solid #bad9f0;border-radius:10px;color:#183f62;font-size:14px}
            .nd-loan-stage span i {margin-right:10px;color:#176295}
            .nd-loan-stage a {padding:7px 12px;border-radius:7px;background:#155782;color:white;font-weight:600}
            .nd-loan-stage a:hover,.nd-loan-stage a:focus {background:#103956;color:white}
            .nd-loan-stage a i {margin-left:6px}
            .pending-print-time {display:inline-block;margin-left:18px;padding-left:18px;border-left:1px solid #ffffff70;color:#edf7ff;font-size:12px;font-weight:600;white-space:nowrap}
            @media(max-width:760px){.pending-print-time{display:block;margin:4px 0 0;padding:0;border:none;font-size:11px}}
            .pending-summary h3 {margin:0;font-size:clamp(17px,1.35vw,22px);font-weight:600;color:#143a59}
            .pending-summary>span {margin-right:auto;padding-left:16px;border-left:1px solid #abc8df}
            .pending-summary a {white-space:nowrap}
            .pending-fields {display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:12px}
            @media(min-width:1000px){.pending-fields.expiry-fields{grid-template-columns:repeat(6,minmax(0,1fr))}}
            .expiry-fields>.form-group {margin:0}
            .expiry-fields>.form-group>span {font-size:11px;font-weight:700;text-transform:uppercase;color:#15263a}
            .pending-fields>.form-group {min-width:0;display:grid;grid-template-rows:18px 38px;gap:4px;grid-template-columns:100%}
            .pending-fields>.form-group>label {margin:0;white-space:nowrap}
            .pending-fields :is(input[type=date],.nd-s2-trigger,.disb-picker>button) {width:100%;height:38px!important;min-height:38px!important;padding:6px 9px!important;font-size:13px!important;border-radius:7px!important}
            .pending-fields .nd-s2-trigger span:first-child {white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
            @media(max-width:1199px){.pending-fields{grid-template-columns:repeat(4,minmax(0,1fr))}}
            @media(max-width:850px){.pending-summary>span{order:3;width:100%;padding:0;border:none}}
            @media(max-width:680px){.pending-fields{grid-template-columns:repeat(2,minmax(0,1fr))}}
            @media(max-width:360px){.pending-fields{grid-template-columns:100%}}
            @media print {.nd-loan-stage:not(.pending-summary),.pending-summary a {display:none}}
          `}</style>
        </div>
      )}
      {/* Search Criteria Black-Header Card */}
      <div className="nd-rpt-card no-print" style={{ marginBottom: 14 }}>
        {!compactReport && <div className="nd-rpt-card-head">
          <span className="nd-rpt-card-head-title" style={{ textTransform: 'none' }}>
            {usesCurrentCriteria || isDisbursement || isSettlementReport ? 'Current Criteria' : 'Search Criteria'}
          </span>
          {!usesCurrentCriteria && (
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-search"
              disabled={loading}
              onClick={() => runQuery()}
            >
              {loading ? 'Loading...' : 'Search'}
            </button>
          )}
        </div>}

        <div style={{ padding: usesCurrentCriteria ? '12px 16px' : '10px 14px' }}>
          {isSettlementReport ? (
            <div className="nd-disb-report-filters nd-settlement-report-filters">
              {[['fromDate', 'Date From'], ['toDate', 'Date To']].map(([key, label]) => (
                <label key={key}>{label}
                  <input type="date" className="form-control" value={q[key]} onChange={(event) => setQ({ ...q, [key]: event.target.value })} />
                </label>
              ))}
              <div><span>Branch</span>
                <SearchableSelect floating label="Branch" value={q.branchId} options={branchOptions} onChange={(value) => setQ({ ...q, branchId: value, loanId: 'All' })} />
              </div>
              <div><span>Pay Mode</span>
                <SearchableSelect floating label="Pay Mode" value={q.paymentMode} options={['All', 'Cash', 'Bank'].map((value) => ({ value, label: value }))} onChange={(value) => setQ({ ...q, paymentMode: value })} />
              </div>
              <div><span>Loan ID</span>
                <SearchableSelect floating label="Loan ID" value={q.loanId} options={closedLoanOptions}
                  placeholder={closedLoansLoading ? 'Loading loans…' : 'All'} disabled={closedLoansLoading || !closedLoanOptions.length}
                  onChange={(value) => setQ({ ...q, loanId: value })} />
              </div>
              <div><span>Status</span>
                <SearchableSelect floating label="Status" value={q.status} options={[{ value: 'All', label: 'All statuses' }, { value: 'PrePayment', label: 'Prepayment' }, { value: 'LoanFinalClosed', label: 'Loan Final Closed' }, { value: 'Forecloser', label: 'Foreclosure' }, { value: 'Settled', label: 'Settled' }, { value: 'Death', label: 'Death' }]} onChange={(value) => setQ({ ...q, status: value })} />
              </div>
            </div>
          ) : isLoanExpiry ? (
            <div className="pending-fields expiry-fields">
              <label className="form-group"><span>Till Date</span>
                <input type="date" className="form-control" value={q.toDate} onChange={(event) => setQ({ ...q, toDate: event.target.value })} />
              </label>
              {[
                ['memberId', 'Member', expiryOptions.member],
                ['branchId', 'Branch', branchOptions],
                ['agentCode', 'Employee', expiryOptions.employee],

                ['collectorCode', 'Collector', expiryOptions.collector],
                ['npaStatus', 'NPA Status', DEFAULT_LOAN_NPA],
              ].map(([key, label, options]) => (
                <div className="form-group" key={key}><span>{label}</span>
                  <SearchableSelect floating label={label} value={q[key]} options={options} onChange={(value) => setQ(prev => ({
                    ...prev, [key]: value,
                    ...(key === 'branchId' ? { collectorCode: 'All', agentCode: 'All', memberId: 'All' } : {}),
                  }))} />
                </div>
              ))}
            </div>
          ) : isDisbursement ? (
            <div className="nd-disb-report-filters">
              {['fromDate', 'toDate'].map((key) => (
                <label key={key}>{key === 'fromDate' ? 'From' : 'To'}
                  <input type="date" className="form-control" value={q[key]} onChange={(event) => setQ({ ...q, [key]: event.target.value })} />
                </label>
              ))}
              {[
                ['branchId', 'Branch', branchOptions],
                ['product', 'Product', [{ value: 'All', label: 'All' }, ...(filtersMeta.loanProducts || []).map((name) => ({ value: name, label: name }))]],
                ['agentCode', 'Employee', agentOptions],
                ['paymentMode', 'Payment Mode', [{ value: 'All', label: 'All' }, { value: 'Bank Accounts', label: 'Bank Accounts' }, { value: 'Cash Accounts', label: 'Cash Accounts' }]],
                ['status', 'Loan Status', [{ value: 'All', label: 'All' }, { value: 'Sanctioned', label: 'Disbursed' }, { value: 'Settled', label: 'Settled' }]],
                ['newBusiness', 'New Business Member', [{ value: 'All', label: 'All' }, { value: 'New', label: 'New Business' }]],
              ].map(([key, label, options]) => (
                <div key={key}><span>{label}</span>
                  {key === 'branchId' ? <MultiPicker options={options} value={q.branchId}
                    onChange={branchId => setQ(prev => ({ ...prev, branchId }))} /> : <SearchableSelect label={label} value={q[key]} options={options} onChange={(value) => setQ({ ...q, [key]: value })} />}
                </div>
              ))}
            </div>
          ) : isRecoverySummary ? (
            <div>
              <div className="nd-sum-criteria-row">
                <div className="nd-sum-criteria-item">
                  <label className="nd-sum-criteria-lbl">SELECT DATE RANGE</label>
                  <div className="nd-sum-criteria-ctrl">
                    <input
                      type="date"
                      className="form-control input-sm"
                      value={q.fromDate}
                      onChange={(e) => setQ((prev) => ({ ...prev, fromDate: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="nd-sum-criteria-item">
                  <label className="nd-sum-criteria-lbl" style={{ minWidth: 65 }}>TO</label>
                  <div className="nd-sum-criteria-ctrl">
                    <input
                      type="date"
                      className="form-control input-sm"
                      value={q.toDate}
                      onChange={(e) => setQ((prev) => ({ ...prev, toDate: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="nd-sum-criteria-item">
                  <label className="nd-sum-criteria-lbl" style={{ minWidth: 75 }}>BRANCH</label>
                  <div className="nd-sum-criteria-ctrl">
                    <SearchableSelect
                      value={q.branchId}
                      options={branchOptions}
                      placeholder="All"
                      onChange={async (val) => {
                        const nextB = val || 'All';
                        const nextQ = { ...q, branchId: nextB, loanId: 'All', collectorCode: 'All' };
                        setQ(nextQ);
                        await initFilters(nextB);
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="nd-sum-criteria-row2">
                <div className="nd-sum-criteria-item">
                  <label className="nd-sum-criteria-lbl" style={{ minWidth: 65 }}>LOAN ID</label>
                  <div className="nd-sum-criteria-ctrl">
                    <SearchableSelect
                      value={q.loanId}
                      options={loanOptions}
                      placeholder="All"
                      onChange={(val) => {
                        const nextQ = { ...q, loanId: val || 'All' };
                        setQ(nextQ);
                      }}
                    />
                  </div>
                </div>

                <div className="nd-sum-criteria-item">
                  <label className="nd-sum-criteria-lbl" style={{ minWidth: 78 }}>COLLECTOR</label>
                  <div className="nd-sum-criteria-ctrl">
                    <SearchableSelect
                      value={q.collectorCode}
                      options={agentOptions}
                      placeholder="All"
                      onChange={(val) => {
                        const nextQ = { ...q, collectorCode: val || 'All' };
                        setQ(nextQ);
                      }}
                    />
                  </div>
                </div>

                <div className="nd-sum-criteria-item">
                  <label className="nd-sum-criteria-lbl" style={{ minWidth: 92 }}>LOAN STATUS</label>
                  <div className="nd-sum-criteria-ctrl">
                    <SearchableSelect
                      value={q.status}
                      options={RECOVERY_SUMMARY_STATUSES}
                      placeholder="All"
                      onChange={(val) => {
                        const nextQ = { ...q, status: val || 'All' };
                        setQ(nextQ);
                      }}
                    />
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    className="nd-rpt-btn nd-rpt-btn-search"
                    disabled={loading}
                    onClick={() => runQuery()}
                  >
                    {loading ? 'Loading...' : 'Search'}
                  </button>
                </div>
              </div>
            </div>
          ) : isRecoveryDet ? (
            <div className="nd-criteria-inline">
              <div className="nd-criteria-field">
                <label className="nd-criteria-field-lbl">SELECT DATE RANGE</label>
                <div className="nd-criteria-field-ctrl">
                  <input
                    type="date"
                    className="form-control input-sm"
                    value={q.fromDate}
                    onChange={(e) => setQ((prev) => ({ ...prev, fromDate: e.target.value }))}
                  />
                </div>
              </div>

              <div className="nd-criteria-field">
                <label className="nd-criteria-field-lbl" style={{ minWidth: 95 }}>TO</label>
                <div className="nd-criteria-field-ctrl">
                  <input
                    type="date"
                    className="form-control input-sm"
                    value={q.toDate}
                    onChange={(e) => setQ((prev) => ({ ...prev, toDate: e.target.value }))}
                  />
                </div>
              </div>

              <div className="nd-criteria-field">
                <label className="nd-criteria-field-lbl" style={{ minWidth: 85 }}>BRANCH</label>
                <div className="nd-criteria-field-ctrl">
                  <SearchableSelect
                    value={q.branchId}
                    options={branchOptions}
                    placeholder="All"
                    onChange={async (val) => {
                      const nextB = val || 'All';
                      const nextQ = { ...q, branchId: nextB, loanId: 'All', memberId: 'All' };
                      setQ(nextQ);
                      await initFilters(nextB);
                    }}
                  />
                </div>
              </div>

              <div className="nd-criteria-field">
                <label className="nd-criteria-field-lbl">CUSTOMER NAME</label>
                <div className="nd-criteria-field-ctrl">
                  <SearchableSelect
                    value={q.loanId}
                    options={loanOptions}
                    placeholder="All"
                    onChange={(val) => setQ((prev) => ({ ...prev, loanId: val || 'All' }))}
                  />
                </div>
              </div>

              <div className="nd-criteria-field">
                <label className="nd-criteria-field-lbl" style={{ minWidth: 95 }}>PAYMENT MODE</label>
                <div className="nd-criteria-field-ctrl">
                  <SearchableSelect
                    value={q.paymentMode}
                    options={paymentModeOptions}
                    placeholder="All"
                    onChange={(val) => setQ((prev) => ({ ...prev, paymentMode: val || 'All' }))}
                  />
                </div>
              </div>

              <div className="nd-criteria-field">
                <button
                  type="button"
                  className="nd-rpt-btn nd-rpt-btn-search"
                  disabled={loading}
                  onClick={() => runQuery()}
                >
                  {loading ? 'Loading...' : 'Search'}
                </button>
              </div>
            </div>
          ) : isDefaultLoan ? (
            <div className="pending-fields">
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Till Date</label>
                <input
                  type="date"
                  className="form-control input-sm"
                  value={q.toDate}
                  onChange={(e) => {
                    const nextQ = { ...q, toDate: e.target.value };
                    setQ(nextQ);
                  }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Branch</label>
                <SearchableSelect
                  value={q.branchId}
                  options={branchOptions}
                  placeholder="All"
                  onChange={async (val) => {
                    const nextB = val || 'All';
                    const nextQ = { ...q, branchId: nextB, loanId: 'All', memberId: 'All' };
                    setQ(nextQ);
                    await initFilters(nextB);
                  }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Employee</label>
                <SearchableSelect
                  value={q.agentCode}
                  options={agentOptions}
                  placeholder="All"
                  onChange={(val) => {
                    const nextQ = { ...q, agentCode: val || 'All' };
                    setQ(nextQ);
                  }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Customer ID</label>
                <SearchableSelect
                  value={q.memberId}
                  options={memberOptions}
                  placeholder="All"
                  onChange={(val) => {
                    const nextQ = { ...q, memberId: val || 'All' };
                    setQ(nextQ);
                  }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Collector</label>
                <SearchableSelect
                  value={q.collectorCode}
                  options={agentOptions}
                  placeholder="All"
                  onChange={(val) => {
                    const nextQ = { ...q, collectorCode: val || 'All' };
                    setQ(nextQ);
                  }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Select Bucketwise</label>
                <MultiPicker noun="buckets"
                  value={q.bucket === "0" ? "All" : q.bucket}
                  options={DEFAULT_LOAN_BUCKETS}
                  onChange={(val) => {
                    const nextQ = { ...q, bucket: val || '0' };
                    setQ(nextQ);
                  }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>NPA Status</label>
                <SearchableSelect
                  value={q.npaStatus}
                  options={DEFAULT_LOAN_NPA}
                  placeholder="All"
                  onChange={(val) => {
                    const nextQ = { ...q, npaStatus: val || 'All' };
                    setQ(nextQ);
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="row">
              <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Branch</label>
                <SearchableSelect
                  value={q.branchId}
                  options={branchOptions}
                  placeholder="All"
                  onChange={async (val) => {
                    const nextB = val || 'All';
                    setQ((prev) => ({ ...prev, branchId: nextB, loanId: 'All' }));
                    await initFilters(nextB);
                  }}
                />
              </div>


              {NEEDS_LOAN.has(reportKey) && (
                <div className="col-md-3 form-group" style={{ marginBottom: 8 }}>
                  <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Loan Account</label>
                  <SearchableSelect
                    value={q.loanId}
                    options={loanOptions}
                    placeholder="All"
                    onChange={(val) => setQ({ ...q, loanId: val || 'All' })}
                  />
                </div>
              )}

              <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>From Date</label>
                <input type="date" className="form-control input-sm" value={q.fromDate} onChange={(e) => setQ({ ...q, fromDate: e.target.value })} />
              </div>

              <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>To Date</label>
                <input type="date" className="form-control input-sm" value={q.toDate} onChange={(e) => setQ({ ...q, toDate: e.target.value })} />
              </div>

              <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Product</label>
                <SearchableSelect
                  label="Product"
                  value={q.product}
                  options={[{ value: 'All', label: 'All' }, ...(filtersMeta.products || []).map((item) => ({ value: item.Prod_Name, label: item.Prod_Name }))]}
                  onChange={(value) => setQ({ ...q, product: value })}
                />
              </div>

              <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>FO / Agent</label>
                <SearchableSelect
                  label="FO / Agent"
                  value={q.agentCode}
                  options={[{ value: 'All', label: 'All' }, ...(filtersMeta.agents || []).map((item) => ({ value: item.FO_ID, label: item.FO_ID_Name }))]}
                  onChange={(value) => setQ({ ...q, agentCode: value })}
                />
              </div>

              <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Loan Type</label>
                <SearchableSelect
                  label="Loan Type"
                  value={q.loanType}
                  options={[{ value: 'All', label: 'All' }, ...(filtersMeta.loanTypes || []).map((item) => ({ value: item.Code, label: item.LoanType }))]}
                  onChange={(value) => setQ({ ...q, loanType: value })}
                />
              </div>

              <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Search Name / ID</label>
                <input className="form-control input-sm" placeholder="Filter..." value={q.search} onChange={(e) => setQ({ ...q, search: e.target.value })} />
              </div>

              <div className="col-md-2 form-group" style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>Max Rows</label>
                <SearchableSelect
                  label="Max Rows"
                  value={q.limit}
                  options={[{ value: '50000', label: 'All (Up to 50,000)' }, { value: '5000', label: '5,000' }, { value: '2000', label: '2,000' }, { value: '500', label: '500' }]}
                  onChange={(value) => setQ({ ...q, limit: value })}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Report Data Card */}
      <div className="nd-rpt-card">
        <div className="nd-rpt-card-head">
          <span className="nd-rpt-card-head-title">
            {isRecoveryDet
              ? (result?.meta?.sheetTitle || 'RECOVERY COLLECTION DETAILS SHEET')
              : (isRecoverySummary
                  ? (result?.meta?.sheetTitle || 'RECOVERY SUMMARY SHEET')
                  : `${result?.meta?.sheetTitle || `${headingTitle} SHEET`} (${rows.length} ROWS)`)}
            {compactReport && <span className="pending-print-time">PRINT DATE &amp; TIME : {clock}</span>}
          </span>
          <div className="nd-rpt-actions">
            {result?.supportsCdsExport && (
              <button
                type="button"
                className="nd-rpt-btn nd-rpt-btn-cds"
                disabled={loading || !result}
                onClick={() => window.open(`/api/reports/data/${reportKey}/export-cds?${queryString}`, '_blank')}
              >
                Download .CDS
              </button>
            )}
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-excel"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/${reportKey}/export-excel?${queryString}`, '_blank')}
            >
              Excel
            </button>
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-doc"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/${reportKey}/export-doc?${queryString}`, '_blank')}
            >
              Doc
            </button>
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-print"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/${reportKey}/print-pdf?${queryString}`, '_blank', 'width=1024,height=720,resizable=yes')}
            >
              Print
            </button>
          </div>
        </div>

        <div className="nd-rpt-card-body">

          {!compactReport && <div className="nd-rpt-meta-bar">
            <span>PRINT DATE &amp; TIME : {clock}</span>
            <span>{result?.meta?.sheetSubTitle || headingTitle}</span>
          </div>}

          {result?.meta?.detailsTitle && (
            <div style={{ fontSize: 13, fontWeight: 500, color: '#5b6670', textTransform: 'uppercase', margin: '4px 0 6px 0' }}>
              {result.meta.detailsTitle}
            </div>
          )}

          {result?.meta?.note && <div className="alert alert-info">{result.meta.note}</div>}

          {result?.meta?.LoanId && (
            <div className="alert alert-info" style={{ fontSize: 12, padding: '8px 12px' }}>
              <strong>Loan ID:</strong> {result.meta.LoanId} &nbsp;|&nbsp;
              <strong>Member:</strong> {result.meta.Name} ({result.meta.Member_id}) &nbsp;|&nbsp;
              <strong>Branch:</strong> {result.meta.Branch} &nbsp;|&nbsp;
              <strong>Amount:</strong> ₹{result.meta.Prod_Amo || '-'} &nbsp;|&nbsp;
              <strong>Status:</strong> {result.meta.Loan_Status}
            </div>
          )}

          {extraTables.map((tbl) => (
            <div key={tbl.title} style={{ marginBottom: 16 }}>
              <h5 style={{ fontWeight: 700, fontSize: 12.5, textTransform: 'uppercase', marginBottom: 6 }}>
                {tbl.title} ({tbl.rows.length})
              </h5>
              <div className="nd-rpt-grid-wrap">
                <table className="nd-rpt-grid">
                  <thead>
                    <tr>
                      <th style={{ width: 52 }}>SNO.</th>
                      {tbl.columns.map((c) => <th key={c.key}>{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {tbl.rows.map((r, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        {tbl.columns.map((c) => <td key={c.key}>{r[c.key] ?? ''}</td>)}
                      </tr>
                    ))}
                  </tbody>
                  {tbl.summary && Object.keys(tbl.summary).length > 0 && tbl.rows.length > 0 && (
                    <tfoot>
                      <tr>
                        <td>TOTAL</td>
                        {tbl.columns.map((c) => (
                          <td key={c.key}>{tbl.summary[c.key] !== undefined ? tbl.summary[c.key] : ''}</td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          ))}

          {isDisbursement && <h4>Customer Details</h4>}
          <div className={`nd-rpt-grid-wrap${isRecoverySummary ? ' nd-rpt-grid-summary-wrap' : ''}${isLoanExpiry ? ' nd-expiry-grid' : ''}`}>
             {isDefaultLoan && <style>{`
              @media screen and (min-width: 1024px) {
                .nd-workspace .nd-rpt-grid.nd-pending-emi tr > :is(th, td) {
                  padding-inline: 4px !important;
                  white-space: normal !important;
                  overflow-wrap: anywhere;
                }
                .nd-workspace .nd-rpt-grid.nd-pending-emi tr > .nd-rpt-num { white-space: nowrap !important; }
              }
            `}</style>}
            <table className={`nd-rpt-grid${isDefaultLoan ? ' nd-pending-emi' : ''}${isGreenTheme ? ' nd-rpt-grid-green' : ''}${isRecoverySummary ? ' nd-rpt-grid-summary' : ''}`}>
              <thead>
                <tr>
                  <th style={{ width: isRecoverySummary ? 34 : 52, textAlign: isGreenTheme ? 'center' : undefined }}>{isGreenTheme ? 'SNo.' : 'SNO.'}</th>
                  {cols.map((c) => (
                    <th key={c.key} className={!isGreenTheme && !isRecoverySummary && numKeys.has(c.key) ? 'nd-rpt-num' : ''}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={cols.length + 1} style={{ textAlign: 'center', padding: 18 }}>
                      Loading Report data...
                    </td>
                  </tr>
                ) : !rows.length ? (
                  <tr>
                    <td colSpan={cols.length + 1} style={{ textAlign: 'center', padding: 18 }}>
                      NO RECORD FOUND
                      {isRecoveryDet && result?.meta?.latestAvailableIso && (
                        <>
                          {' '}
                          <button
                            type="button"
                            className="btn btn-link btn-xs"
                            style={{ fontWeight: 700, padding: '0 4px' }}
                            onClick={() => {
                              const dt = result.meta.latestAvailableIso;
                              const nextQ = { ...q, fromDate: dt, toDate: dt };
                              setQ(nextQ);
                            }}
                          >
                            (View Latest Collection Date: {result.meta.latestAvailableLabel || result.meta.latestAvailableIso})
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ) : (
                  rows.map((r, i) => (
                    <tr key={i}>
                      <td className={!isRecoverySummary && numKeys.size ? 'nd-rpt-num' : ''}>{i + 1}</td>
                      {cols.map((c) => (
                        <td
                          key={c.key}
                          className={!isRecoverySummary && numKeys.has(c.key) ? 'nd-rpt-num' : ''}
                          style={isRecoverySummary ? { whiteSpace: c.key === 'MemName' || c.key === 'branchName' ? 'normal' : 'nowrap' } : undefined}
                        >
                          {isRecoverySummary && c.key === 'Status' ? (
                            <span className={String(r[c.key] || '').toUpperCase() === 'ACTIVE' ? 'nd-sum-status-active' : 'nd-sum-status-close'}>
                              {r[c.key] ?? ''}
                            </span>
                          ) : (
                            r[c.key] ?? ''
                          )}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
              {Object.keys(summary).length > 0 && rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td>
                      {Object.values(summary).some((v) => String(v || '').toUpperCase().startsWith('TOTAL')) ? '' : 'TOTAL'}
                    </td>
                    {cols.map((c) => (
                      <td key={c.key} className={!isRecoverySummary && numKeys.has(c.key) ? 'nd-rpt-num' : ''}>
                        {summary[c.key] !== undefined ? summary[c.key] : ''}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
