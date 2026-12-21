import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchName } from '../../utils/branchAccess';
import { apiFetch } from '../../api/client';
import { LEGACY_REG_CSS, SearchableSelect } from '../members/MemberWizardComponents';
import StatusAlert from '../../components/StatusAlert';

const MONTHS_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function getLiveClockUpper() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const m = {};
  for (const p of fmt.formatToParts(now)) {
    if (p.type !== 'literal') m[p.type] = p.value;
  }
  const h24 = Number(m.hour === '24' ? '0' : m.hour);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const mIdx = Number(m.month) - 1;
  return `${m.day} ${MONTHS_UPPER[mIdx]} ${m.year} ${h12}:${m.minute}${ampm}`;
}

function getTodayIsoIst() {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(new Date());
}

function shiftIsoDays(isoStr, deltaDays) {
  const [y, m, d] = String(isoStr || '').split('-').map(Number);
  if (!y || !m || !d) return isoStr || '';
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export const SHARED_REPORT_CSS = `
  ${LEGACY_REG_CSS}
  .nd-rpt-filter-bar {
    background: #0d0d0d;
    padding: 12px 16px;
    border-radius: 2px;
    margin-bottom: 14px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
  }
  .nd-rpt-filter-group {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 200px;
    min-width: 170px;
  }
  .nd-rpt-filter-group.compact { flex: 0 1 240px; min-width: 220px; }
  .nd-rpt-filter-lbl {
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    white-space: nowrap;
    margin: 0;
  }
  .nd-rpt-filter-ctrl {
    flex: 1 1 auto;
    min-width: 0;
  }
  .nd-rpt-filter-ctrl .form-control,
  .nd-rpt-filter-ctrl .nd-s2-trigger,
  .nd-criteria-field-ctrl .form-control,
  .nd-criteria-field-ctrl .nd-s2-trigger {
    height: 32px;
    padding: 4px 24px 4px 10px;
    font-size: 12px;
    font-weight: 600;
    border: 1px solid #ccc;
    border-radius: 2px;
    background: #fff;
    color: #222;
  }
  .nd-rpt-card {
    background: #ffffff;
    border: 1px solid #d5d8dc;
    border-radius: 2px;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  }
  .nd-rpt-card-head {
    background: #0d0d0d;
    color: #ffffff;
    padding: 8px 14px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .nd-rpt-card-head-title {
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: 0.3px;
    text-transform: uppercase;
  }
  .nd-rpt-actions {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
  }
  .nd-rpt-btn {
    border: none;
    border-radius: 2px;
    padding: 4px 10px;
    font-size: 11.5px;
    font-weight: 600;
    color: #ffffff;
    cursor: pointer;
    line-height: 1.4;
    text-decoration: none;
    display: inline-block;
  }
  .nd-rpt-btn:hover { opacity: 0.92; color: #fff; }
  .nd-rpt-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .nd-rpt-btn-search { background: #337ab7; padding: 6px 14px; }
  .nd-rpt-btn-back { background: #337ab7; }
  .nd-rpt-btn-excel { background: #5cb85c; }
  .nd-rpt-btn-doc { background: #5bc0de; }
  .nd-rpt-btn-print { background: #f0ad4e; }
  .nd-rpt-btn-cds { background: #c9302c; }
  .nd-rpt-btn-view {
    background: #337ab7;
    color: #ffffff;
    border: none;
    border-radius: 2px;
    padding: 3px 10px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }
  .nd-rpt-card-body {
    padding: 12px 14px 16px 14px;
  }
  .nd-rpt-meta-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 11px;
    font-weight: 700;
    color: #222;
    margin-bottom: 6px;
  }
  .nd-rpt-grid-wrap {
    overflow-x: auto;
    border: 1px solid #d8d8d8;
  }
  .nd-rpt-grid {
    width: 100%;
    border-collapse: collapse;
    font-size: 10.5px;
  }
  .nd-rpt-grid thead th {
    position: sticky;
    top: 0;
    z-index: 5;
    background: #DE3E07;
    color: #ffffff;
    font-weight: 700;
    padding: 5px 6px;
    border: 1px solid #c43605;
    white-space: nowrap;
    text-align: left;
    text-transform: uppercase;
  }
  .nd-rpt-grid tbody td {
    padding: 4px 6px;
    border: 1px solid #ddd;
    color: #222;
    vertical-align: middle;
  }
  .nd-rpt-summary-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-bottom: 8px;
    font-size: 11px;
    font-weight: 700;
  }
  .nd-rpt-pill {
    padding: 3px 8px;
    border-radius: 3px;
    border: 1px solid #ddd;
    background: #f8f9fa;
    color: #222;
  }
  .nd-rpt-pill.ok { background: #e8f5e9; border-color: #a5d6a7; color: #1b5e20; }
  .nd-rpt-pill.fail { background: #ffebee; border-color: #ef9a9a; color: #b71c1c; }
  .nd-rpt-pill.pend { background: #fff8e1; border-color: #ffe082; color: #8d6e00; }
  .nd-rpt-grid tbody tr:nth-child(odd) { background: #FFFBD6; }
  .nd-rpt-grid tbody tr:nth-child(even) { background: #FFFFFF; }
  .nd-rpt-grid tfoot td {
    position: sticky;
    bottom: 0;
    background: #DE3E07;
    color: #ffffff;
    font-weight: 700;
    padding: 6px 8px;
    border: 1px solid #c43605;
    white-space: nowrap;
  }
  .nd-rpt-num { text-align: right; white-space: nowrap; }
  .nd-rpt-grid.nd-rpt-grid-green thead th {
    background: #62ad44;
    color: #111111;
    border: 1px solid #4c8a34;
    text-align: center;
    text-transform: none;
    font-size: 11.5px;
    padding: 5px 8px;
  }
  .nd-rpt-grid.nd-rpt-grid-green tbody td {
    border: 1px solid #c9d1cb;
    color: #111111;
    font-size: 11.5px;
    padding: 3.5px 8px;
  }
  .nd-rpt-grid.nd-rpt-grid-green tbody tr:nth-child(odd) { background: #ffffff; }
  .nd-rpt-grid.nd-rpt-grid-green tbody tr:nth-child(even) { background: #f6faf5; }
  .nd-rpt-grid.nd-rpt-grid-green tbody tr:hover { background: #edf7ea; }
  .nd-rpt-grid.nd-rpt-grid-green tfoot td {
    background: #62ad44;
    color: #111111;
    border: 1px solid #4c8a34;
    font-size: 11.5px;
    padding: 5px 8px;
  }
  .nd-criteria-inline {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px 16px;
    align-items: center;
  }
  .nd-criteria-field {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .nd-criteria-field-lbl {
    font-size: 10.5px;
    font-weight: 700;
    color: #333;
    text-transform: uppercase;
    white-space: nowrap;
    min-width: 115px;
    margin: 0;
  }
  .nd-criteria-field-ctrl {
    flex: 1 1 auto;
    min-width: 0;
  }
  @media (max-width: 900px) {
    .nd-criteria-inline { grid-template-columns: 1fr; }
  }
  .nd-criteria-table {
    width: 100%;
    border-collapse: collapse;
  }
  .nd-criteria-table td {
    border: 1px solid #e0e0e0;
    padding: 7px 10px;
    vertical-align: middle;
  }
  .nd-criteria-lbl {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    color: #333;
    text-align: right;
    width: 11%;
    white-space: nowrap;
  }
  .nd-criteria-ctrl {
    width: 22.3%;
  }
`;

export default function MandatesReportPage({ reportMode = 'mandates' }) {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [todayIso, setTodayIso] = useState(getTodayIsoIst);
  const qLoanId = searchParams.get('LoanId') || searchParams.get('loanId') || '';
  const qMandateId = searchParams.get('MandateId') || searchParams.get('mandateId') || '';

  const isDetails = reportMode === 'mandates-details' || reportMode === 'revoke-mandates-details';
  const isRevoke = reportMode === 'revoke-mandates' || reportMode === 'revoke-mandates-details';
  const isOnDate = reportMode === 'mandates-on-date';

  const apiKey =
    reportMode === 'mandates-details'
      ? 'mandates-details-report'
      : reportMode === 'revoke-mandates-details'
        ? 'revoke-mandates-details-report'
        : reportMode === 'revoke-mandates'
          ? 'revoke-mandates-report'
          : reportMode === 'mandates-on-date'
            ? 'mandates-on-date-report'
            : 'mandates-report';

  const [clock, setClock] = useState(getLiveClockUpper);
  const [tillDate, setTillDate] = useState(todayIso);
  const [fromDate, setFromDate] = useState(todayIso);
  const [branchName, setBranchName] = useState('All');
  const [loanId, setLoanId] = useState(qLoanId || 'All');
  const [mandateStatus, setMandateStatus] = useState('All');
  const [notificationStatus, setNotificationStatus] = useState('All');
  const [executionStatus, setExecutionStatus] = useState('All');
  const [branches, setBranches] = useState([]);
  const [customers, setCustomers] = useState([]);

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [syncNotice, setSyncNotice] = useState('');
  const [showFetchIdsPanel, setShowFetchIdsPanel] = useState(false);
  const [fetchMandateOrLoan, setFetchMandateOrLoan] = useState('');
  const [fetchNotifId, setFetchNotifId] = useState('');
  const [fetchBulkText, setFetchBulkText] = useState('');
  const [fetchBusy, setFetchBusy] = useState(false);
  const [fetchResult, setFetchResult] = useState(null);

  useEffect(() => {
    const syncClockAndDate = () => {
      setClock(getLiveClockUpper());
      const curToday = getTodayIsoIst();
      setTodayIso((prev) => {
        if (prev !== curToday) {
          setTillDate((t) => (t === prev ? curToday : t));
          setFromDate((f) => (isOnDate && f === prev ? curToday : f));
          if (!isDetails) {
            fetchReport({
              fromDate: isOnDate && fromDate === prev ? curToday : fromDate,
              tillDate: tillDate === prev ? curToday : tillDate,
            });
          }
          return curToday;
        }
        return prev;
      });
    };
    const id = setInterval(syncClockAndDate, 30000);
    window.addEventListener('focus', syncClockAndDate);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', syncClockAndDate);
    };
  }, [isOnDate, isDetails, fromDate, tillDate]);

  async function loadFilters(selBranch = 'All') {
    const qs = new URLSearchParams({ branchName: selBranch || 'All' }).toString();
    const f = await apiFetch(`/api/reports/filters?${qs}`);
    setBranches(f.branches || []);
    setCustomers(isRevoke ? (f.revokeMandateCustomers || f.mandateCustomers || []) : (f.mandateCustomers || []));
    return f;
  }

  async function fetchReport(overrides = {}) {
    setLoading(true);
    setErr('');
    if (!overrides.preserveNotice) setSyncNotice('');
    try {
      const fDt = overrides.fromDate !== undefined ? overrides.fromDate : fromDate;
      const tDt = overrides.tillDate !== undefined ? overrides.tillDate : tillDate;
      const bName = overrides.branchName !== undefined ? overrides.branchName : branchName;
      const lId = overrides.loanId !== undefined ? overrides.loanId : loanId;
      const mStat = overrides.mandateStatus !== undefined ? overrides.mandateStatus : mandateStatus;
      const nStat = overrides.notificationStatus !== undefined ? overrides.notificationStatus : notificationStatus;
      const eStat = overrides.executionStatus !== undefined ? overrides.executionStatus : executionStatus;
      const params = new URLSearchParams({
        fromDate: fDt || '',
        tillDate: tDt || '',
        toDate: tDt || '',
        branchName: bName || 'All',
        loanId: lId || 'All',
        mandateStatus: mStat || 'All',
        status: mStat || 'All',
        ...(isOnDate ? { notificationStatus: nStat || 'All', executionStatus: eStat || 'All' } : {}),
      });
      if (isOnDate && overrides.syncPending !== undefined) {
        params.set('syncPending', overrides.syncPending);
      }
      if (isDetails && qMandateId) params.set('mandateId', qMandateId);
      const res = await apiFetch(`/api/reports/data/${apiKey}?${params.toString()}`);
      setResult(res);
      if (overrides.showSyncBanner && res?.meta?.syncInfo) {
        const si = res.meta.syncInfo;
        setSyncNotice(
          `Synced live Setu status â€” checked ${si.syncedNotifCount || 0} pending notification(s) (${si.syncedNotifUpdated || 0} updated) and ${si.syncedExecCount || 0} pending/initiated execution(s) (${si.syncedExecUpdated || 0} updated).`
        );
      }
    } catch (e) {
      setErr(e.message || 'Failed to load mandate report');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const curToday = getTodayIsoIst();
    setTodayIso(curToday);
    const nextFromDate = reportMode === 'mandates-on-date' ? curToday : '2025-10-01';
    const nextTillDate = curToday;
    const nextBranch = 'All';
    const nextLoanId = isDetails ? qLoanId : (qLoanId || 'All');

    setFromDate(nextFromDate);
    setTillDate(nextTillDate);
    setBranchName(nextBranch);
    setLoanId(nextLoanId);
    setMandateStatus('All');
    setNotificationStatus('All');
    setExecutionStatus('All');

    let active = true;
    (async () => {
      try {
        let effBranch = nextBranch;
        if (!isDetails) {
          const f = await loadFilters(nextBranch);
          const initB = pickInitialBranchName(user, f?.branches || []);
          if (initB && initB !== 'All') {
            effBranch = initB;
            setBranchName(initB);
            await loadFilters(initB);
          }
        }
        if (active) {
          await fetchReport({
            fromDate: nextFromDate,
            tillDate: nextTillDate,
            branchName: effBranch,
            loanId: nextLoanId,
            mandateStatus: 'All',
            notificationStatus: 'All',
            executionStatus: 'All',
          });
        }
      } catch (e) {
        if (active) setErr(e.message || 'Initialization failed');
      }
    })();
    return () => { active = false; };
  }, [reportMode, qLoanId, qMandateId, user]);

  const branchOptions = useMemo(() => [
    ...(isAdmin ? [{ value: 'All', label: 'All' }] : []),
    ...branches.map((b) => ({
      value: String(b.Branch || '').toUpperCase(),
      label: String(b.Branch || '').toUpperCase(),
    })),
  ], [branches, isAdmin]);

  const customerOptions = useMemo(() => [
    { value: 'All', label: 'All' },
    ...customers.map((c) => ({
      value: c.LoanId,
      label: c.LoanName || `${c.LoanId} / ${c.Member_id} / ${c.Name}`,
    })),
  ], [customers]);

  const exportParams = new URLSearchParams({
    fromDate: fromDate || '',
    tillDate: tillDate || '',
    toDate: tillDate || '',
    branchName: branchName || 'All',
    loanId: (isDetails ? qLoanId : loanId) || 'All',
    mandateStatus: mandateStatus || 'All',
    status: mandateStatus || 'All',
    ...(isOnDate ? { notificationStatus: notificationStatus || 'All', executionStatus: executionStatus || 'All', syncPending: 'false' } : {}),
    ...(isDetails && qMandateId ? { mandateId: qMandateId } : {}),
  }).toString();

  const cols = (result?.columns || []).filter((column) => !/\bcent(?:er|re)\b/i.test(column.label));
  const rows = result?.rows || [];
  const meta = result?.meta || {};
  const pageTitle = isRevoke && !isDetails ? 'REVOKE MANDATES REPORT' : isOnDate ? 'MANDATES ON DATE REPORT' : 'MANDATES REPORT';
  const showViewCol = !isDetails && !isOnDate;

  return (
    <div className="nd-reg-page">
      <style>{SHARED_REPORT_CSS}</style>

      {/* Top Heading & Clock */}
      <div className="nd-reg-topbar" style={{ marginBottom: 8 }}>
        <h3 className="nd-reg-heading">{pageTitle}</h3>
        <span style={{ fontSize: 11.5, color: '#555', fontWeight: 500 }}>{clock}</span>
      </div>

      {/* Black Search Bar (Mandates List / On-Date Modes) */}
      {!isDetails && (
        <div className="nd-rpt-filter-bar">
          {isOnDate ? (
            <>
              <div className="nd-rpt-filter-group compact">
                <label className="nd-rpt-filter-lbl">FROM DATE</label>
                <div className="nd-rpt-filter-ctrl">
                  <input type="date" className="form-control" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                </div>
              </div>
              <div className="nd-rpt-filter-group compact">
                <label className="nd-rpt-filter-lbl">TO DATE</label>
                <div className="nd-rpt-filter-ctrl">
                  <input type="date" className="form-control" value={tillDate} onChange={(e) => setTillDate(e.target.value)} />
                </div>
              </div>
            </>
          ) : (
            <div className="nd-rpt-filter-group compact">
              <label className="nd-rpt-filter-lbl">TILL DATE</label>
              <div className="nd-rpt-filter-ctrl">
                <input type="date" className="form-control" value={tillDate} onChange={(e) => setTillDate(e.target.value)} />
              </div>
            </div>
          )}

          <div className="nd-rpt-filter-group compact">
            <label className="nd-rpt-filter-lbl">BRANCH</label>
            <div className="nd-rpt-filter-ctrl">
              <SearchableSelect
                value={branchName}
                options={branchOptions}
                placeholder="All"
                onChange={async (val) => {
                  const nextB = val || 'All';
                  setBranchName(nextB);
                  setLoanId('All');
                  await loadFilters(nextB);
                }}
              />
            </div>
          </div>

          <div className="nd-rpt-filter-group" style={{ flex: '1.6 1 260px' }}>
            <label className="nd-rpt-filter-lbl">MANDATES CUSTOMER NAME</label>
            <div className="nd-rpt-filter-ctrl">
              <SearchableSelect
                value={loanId}
                options={customerOptions}
                placeholder="All"
                onChange={(val) => setLoanId(val || 'All')}
              />
            </div>
          </div>

          {isOnDate ? (
            <>
              <div className="nd-rpt-filter-group compact">
                <label className="nd-rpt-filter-lbl">NOTIFICATION STATUS</label>
                <div className="nd-rpt-filter-ctrl">
                  <select className="form-control" value={notificationStatus} onChange={(e) => setNotificationStatus(e.target.value)}>
                    <option value="All">All</option>
                    <option value="success">Success</option>
                    <option value="pending">Pending</option>
                    <option value="failed">Failed</option>
                    <option value="initiated">Initiated</option>
                  </select>
                </div>
              </div>
              <div className="nd-rpt-filter-group compact">
                <label className="nd-rpt-filter-lbl">EXECUTION STATUS</label>
                <div className="nd-rpt-filter-ctrl">
                  <select className="form-control" value={executionStatus} onChange={(e) => setExecutionStatus(e.target.value)}>
                    <option value="All">All</option>
                    <option value="success">Success</option>
                    <option value="pending">Pending</option>
                    <option value="failed">Failed</option>
                    <option value="initiated">Initiated</option>
                  </select>
                </div>
              </div>
            </>
          ) : (
            <div className="nd-rpt-filter-group compact">
              <label className="nd-rpt-filter-lbl">MANDATE STATUS</label>
              <div className="nd-rpt-filter-ctrl">
                <select
                  className="form-control"
                  value={mandateStatus}
                  onChange={(e) => setMandateStatus(e.target.value)}
                >
                  <option value="All">All</option>
                  {isRevoke ? (
                    <>
                      <option value="Completed">Completed</option>
                      <option value="Revoke">Revoke</option>
                    </>
                  ) : (
                    <>
                      <option value="live">Live</option>
                      <option value="pending">Pending</option>
                      <option value="revoked">Revoked</option>
                      <option value="initiated">Initiated</option>
                      <option value="completed">Completed</option>
                    </>
                  )}
                </select>
              </div>
            </div>
          )}

          <button
            type="button"
            className="nd-rpt-btn nd-rpt-btn-search"
            disabled={loading}
            onClick={() => fetchReport()}
          >
            {loading ? 'Searching...' : 'Search'}
          </button>
          {isOnDate && (
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
              {[
                { label: 'Today', f: todayIso, t: todayIso },
                { label: 'Yesterday', f: shiftIsoDays(todayIso, -1), t: shiftIsoDays(todayIso, -1) },
                { label: 'Last 7 Days', f: shiftIsoDays(todayIso, -7), t: todayIso },
                { label: 'Last 30 Days', f: shiftIsoDays(todayIso, -30), t: todayIso },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setFromDate(p.f);
                    setTillDate(p.t);
                    fetchReport({ fromDate: p.f, tillDate: p.t });
                  }}
                  style={{
                    background: fromDate === p.f && tillDate === p.t ? '#1d4ed8' : '#1e293b',
                    color: '#f8fafc',
                    border: '1px solid #475569',
                    borderRadius: 3,
                    padding: '4px 8px',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {err && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{err}</div>}

      {/* Result Card */}
      <div className="nd-rpt-card">
        <div className="nd-rpt-card-head">
          <span className="nd-rpt-card-head-title">
            {isDetails ? (meta.sheetHeading || 'MANDATES COLLECTION REPORT SHEET') : ''}
          </span>
          <div className="nd-rpt-actions">
            {isOnDate && (
              <>
                <button
                  type="button"
                  className="nd-rpt-btn nd-rpt-btn-search"
                  disabled={loading}
                  onClick={() => fetchReport({ syncPending: 'true', showSyncBanner: true })}
                  title="Auto fetch live Setu notification & execution statuses and reload report"
                >
                  {loading ? 'Syncing...' : 'Refresh Status'}
                </button>
                <button
                  type="button"
                  className="nd-rpt-btn"
                  style={{ background: '#0f766e', color: '#fff' }}
                  disabled={loading || fetchBusy}
                  onClick={() => {
                    setShowFetchIdsPanel((v) => !v);
                    setFetchResult(null);
                  }}
                  title="Fetch Setu notifications directly via GET /mandates/{mandateId}/notify/{notificationId}"
                >
                  {showFetchIdsPanel ? 'Close Fetch Panel' : 'Fetch from Setu (IDs)'}
                </button>
              </>
            )}
            {isDetails && (
              <button
                type="button"
                className="nd-rpt-btn nd-rpt-btn-back"
                onClick={() => navigate(isRevoke ? '/revoke-mandates-report' : '/mandates-report')}
              >
                Back
              </button>
            )}
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-excel"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/${apiKey}/export-excel?${exportParams}`, '_blank')}
            >
              Excel
            </button>
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-doc"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/${apiKey}/export-doc?${exportParams}`, '_blank')}
            >
              Doc
            </button>
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-print"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/${apiKey}/print-pdf?${exportParams}`, '_blank', 'width=1024,height=720,resizable=yes')}
            >
              Print
            </button>
          </div>
        </div>

        <div className="nd-rpt-card-body">

          {/* Print Timestamp & Sheet Title */}
          <div className="nd-rpt-meta-bar">
            <span>PRINT DATE &amp; TIME : {meta.printDateTime || clock}</span>
            <span>{meta.sheetSubTitle || 'MANDATES REPORT SHEET'}</span>
          </div>

          {isOnDate && result?.summary && (
            <div className="nd-rpt-summary-strip">
              <span className="nd-rpt-pill">TOTAL ROWS: {result.summary.totalCount ?? rows.length}</span>
              <span className="nd-rpt-pill ok">NOTIF SUCCESS: {result.summary.notifSuccessCount ?? 0}</span>
              <span className="nd-rpt-pill fail">NOTIF FAILED: {result.summary.notifFailedCount ?? 0}</span>
              <span className="nd-rpt-pill pend">NOTIF PENDING: {result.summary.notifPendingCount ?? 0}</span>
              <span className="nd-rpt-pill ok">EXEC SUCCESS: {result.summary.successCount ?? 0} (â‚¹{result.summary.successAmt ?? '0.00'})</span>
              <span className="nd-rpt-pill fail">EXEC FAILED: {result.summary.failedCount ?? 0}</span>
              <span className="nd-rpt-pill pend">EXEC PENDING: {result.summary.pendingCount ?? 0}</span>
            </div>
          )}

          <StatusAlert type="success" message={syncNotice} onClose={() => setSyncNotice('')} />

          {isOnDate && showFetchIdsPanel && (
            <div
              style={{
                border: '1px solid #0f766e',
                background: '#f0fdfa',
                borderRadius: 4,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 12.5, color: '#115e59', marginBottom: 4 }}>
                FETCH SETU NOTIFICATIONS BY ID (GET /mandates/&#123;mandateId&#125;/notify/&#123;notificationId&#125;)
              </div>
              <div style={{ fontSize: 11.5, color: '#134e4a', marginBottom: 8 }}>
                Enter a Mandate ID (or Loan ID) + Notification ID, OR paste Setu CSV rows / .NET <code>SubPreNotification</code> / <code>WebhookLogs/mandate.txt</code> lines (each line containing <code>mandateId</code> + <code>notificationId</code>) to fetch live details directly from Setu and update this dashboard.
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                <input
                  type="text"
                  className="form-control input-sm"
                  style={{ width: 250, fontFamily: 'monospace', fontSize: 11.5 }}
                  placeholder="Mandate ID (01...) or Loan ID (PRD...)"
                  value={fetchMandateOrLoan}
                  onChange={(e) => setFetchMandateOrLoan(e.target.value)}
                />
                <input
                  type="text"
                  className="form-control input-sm"
                  style={{ width: 270, fontFamily: 'monospace', fontSize: 11.5 }}
                  placeholder="Notification ID (01... from Setu)"
                  value={fetchNotifId}
                  onChange={(e) => setFetchNotifId(e.target.value)}
                />
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: '#0f766e',
                    cursor: 'pointer',
                    marginBottom: 0,
                  }}
                >
                  Upload CSV/TXT
                  <input
                    type="file"
                    accept=".csv,.txt,.log,.json"
                    style={{ fontSize: 11 }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => setFetchBulkText(String(reader.result || ''));
                      reader.readAsText(file);
                    }}
                  />
                </label>
              </div>
              <textarea
                rows={3}
                className="form-control input-sm"
                style={{ fontFamily: 'monospace', fontSize: 11, marginBottom: 8 }}
                placeholder="Optional bulk paste: MandateId,NotificationId OR LoanId,NotificationId OR Setu Webhook JSON lines..."
                value={fetchBulkText}
                onChange={(e) => setFetchBulkText(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  type="button"
                  className="nd-rpt-btn"
                  style={{ background: '#0f766e', color: '#fff' }}
                  disabled={fetchBusy}
                  onClick={async () => {
                    const mVal = fetchMandateOrLoan.trim();
                    const nVal = fetchNotifId.trim();
                    const bulk = fetchBulkText.trim();
                    if (!nVal && !bulk) {
                      setErr('Enter Mandate/Loan ID + Notification ID or paste bulk lines first.');
                      return;
                    }
                    const items = [];
                    if (nVal) {
                      const isPrd = /^PRD\d+$/i.test(mVal);
                      items.push({
                        ...(isPrd ? { loanId: mVal.toUpperCase() } : { mandateId: mVal }),
                        notificationId: nVal,
                      });
                    }
                    setFetchBusy(true);
                    setErr('');
                    setFetchResult(null);
                    try {
                      const res = await apiFetch('/api/mandates/predebit/sync-notification-ids', {
                        method: 'POST',
                        body: JSON.stringify({ items, rawText: bulk }),
                      });
                      setFetchResult(res);
                      setSyncNotice(res.message || 'Fetched notifications from Setu.');
                      if ((res.summary?.failed || 0) === 0) {
                        setFetchMandateOrLoan('');
                        setFetchNotifId('');
                        setFetchBulkText('');
                      }
                      await fetchReport({ syncPending: 'false', preserveNotice: true });
                    } catch (ex) {
                      setErr(ex.message || 'Failed to fetch notifications from Setu');
                    } finally {
                      setFetchBusy(false);
                    }
                  }}
                >
                  {fetchBusy ? 'Fetching from Setu...' : 'Fetch & Sync to Report'}
                </button>
                <button
                  type="button"
                  className="nd-rpt-btn nd-rpt-btn-back"
                  disabled={fetchBusy}
                  onClick={() => {
                    setFetchMandateOrLoan('');
                    setFetchNotifId('');
                    setFetchBulkText('');
                    setFetchResult(null);
                  }}
                >
                  Clear
                </button>
              </div>
              {fetchResult?.results?.some((r) => !r.ok) && (
                <div style={{ marginTop: 8, maxHeight: 140, overflowY: 'auto', fontSize: 11, color: '#991b1b' }}>
                  {fetchResult.results
                    .filter((r) => !r.ok)
                    .slice(0, 20)
                    .map((r, i) => (
                      <div key={i}>
                        {r.loanId || r.mandateId || '-'} / {r.notificationId || '-'}: {r.message}
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {isOnDate && !loading && rows.length === 0 && (
            <div className="alert alert-info" style={{ marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span>
                No notifications found for <strong>{fromDate === tillDate ? fromDate : `${fromDate} to ${tillDate}`}</strong>.
                {meta.latestAvailableIso ? ` Latest notifications in database are on ${meta.latestAvailableIso}.` : ''}
              </span>
              <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {meta.latestAvailableIso && (
                  <button
                    type="button"
                    className="nd-rpt-btn nd-rpt-btn-search"
                    onClick={() => {
                      setFromDate(meta.latestAvailableIso);
                      setTillDate(meta.latestAvailableIso);
                      fetchReport({ fromDate: meta.latestAvailableIso, tillDate: meta.latestAvailableIso });
                    }}
                  >
                    Load Previous Notifications ({meta.latestAvailableIso})
                  </button>
                )}
                <button
                  type="button"
                  className="nd-rpt-btn"
                  style={{ background: '#334155', color: '#fff' }}
                  onClick={() => {
                    const f = shiftIsoDays(todayIso, -7);
                    setFromDate(f);
                    setTillDate(todayIso);
                    fetchReport({ fromDate: f, tillDate: todayIso });
                  }}
                >
                  Load Last 7 Days
                </button>
              </span>
            </div>
          )}

          {meta.note && !rows.length && (
            <div className="alert alert-info" style={{ marginBottom: 10 }}>{meta.note}</div>
          )}

          <div className="nd-rpt-grid-wrap">
            <table className="nd-rpt-grid">
              <thead>
                <tr>
                  <th style={{ width: 52 }}>SNO.</th>
                  {cols.map((c) => (
                    <th key={c.key} className={c.key === 'payment_amt' ? 'nd-rpt-num' : ''}>
                      {c.label}
                    </th>
                  ))}
                  {showViewCol && <th style={{ width: 68, textAlign: 'center' }}>VIEW</th>}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={cols.length + (showViewCol ? 2 : 1)} style={{ textAlign: 'center', padding: 18 }}>
                      Loading Mandate data...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={cols.length + (showViewCol ? 2 : 1)} style={{ textAlign: 'center', padding: 18 }}>
                      NO RECORD FOUND
                    </td>
                  </tr>
                ) : (
                  rows.map((r, idx) => (
                    <tr key={`${r.MandatesId || ''}-${r.sequenceNumber || r.loan_id || idx}-${idx}`}>
                      <td>{idx + 1}</td>
                      {cols.map((c) => {
                        if (c.key === 'shortLink' && r.rawShortLink) {
                          return (
                            <td key={c.key}>
                              <a href={r.rawShortLink} target="_blank" rel="noreferrer" style={{ color: '#222', textDecoration: 'underline' }}>
                                {r[c.key]}
                              </a>
                            </td>
                          );
                        }
                        if (c.key === 'ExecutionStatus' || c.key === 'NotificationStatus') {
                          const v = String(r[c.key] ?? '').toUpperCase();
                          const stColor = v === 'SUCCESS' || v === 'SENT' ? '#1b5e20' : v === 'FAILED' ? '#b71c1c' : v === 'PENDING' || v === 'INITIATED' ? '#8d6e00' : '#222';
                          return (
                            <td key={c.key} style={{ color: stColor, fontWeight: 700, whiteSpace: 'nowrap' }}>
                              {v}
                            </td>
                          );
                        }
                        return (
                          <td
                            key={c.key}
                            className={c.key === 'payment_amt' ? 'nd-rpt-num' : ''}
                            style={c.key === 'Description' ? { minWidth: 180, whiteSpace: 'normal', wordBreak: 'break-word' } : undefined}
                          >
                            {r[c.key] ?? ''}
                          </td>
                        );
                      })}
                      {showViewCol && (
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="nd-rpt-btn-view"
                            onClick={() => {
                              const destPath = r.detailsKey === 'revoke-mandates-details-report'
                                ? '/revoke-mandates-details-report'
                                : '/mandates-details-report';
                              window.location.assign(`${destPath}?LoanId=${encodeURIComponent(r.loan_id)}&MandateId=${encodeURIComponent(r.MandatesId)}`);
                            }}
                          >
                            View
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              {isOnDate && rows.length > 0 && result?.summary?.payment_amt !== undefined && (
                <tfoot>
                  <tr>
                    <td>TOTAL</td>
                    {cols.map((c, idx) => (
                      <td key={c.key} className={c.key === 'payment_amt' ? 'nd-rpt-num' : ''}>
                        {idx === 0 ? `${rows.length} ROWS` : c.key === 'payment_amt' ? result.summary.payment_amt : ''}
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
