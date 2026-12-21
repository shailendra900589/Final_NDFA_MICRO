import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../api/client';
import { SearchableSelect } from './members/MemberWizardComponents';
import { isAdminUser } from '../utils/branchAccess';

function toIsoInputDate(ddmmyyyy) {
  const m = String(ddmmyyyy || '').match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

function fromIsoInputDate(yyyymmdd) {
  const m = String(yyyymmdd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

function StatCard({ title, value, icon = '₹', colClass = 'col-md-3 col-sm-6' }) {
  return (
    <div className={colClass}>
      <div className="stat-card">
        <div className="stat-card-top">
          <div className="stat-icon-circle">{icon === 'users' ? <i className="fa fa-users"></i> : icon}</div>
          <div className="stat-title-top">{title.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace('Esaf', 'ESAF')}</div>
        </div>
        <div className="stat-value">
          <span>{value}</span>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const activeRequest = useRef(null);

  const loadDashboard = useCallback(async (branchId, dateStr) => {
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (branchId) params.set('branchId', branchId);
      if (dateStr) {
        params.set('date', dateStr);
        params.set('fromDate', dateStr);
        params.set('toDate', dateStr);
      }
      const res = await apiFetch(`/api/dashboard/summary?${params.toString()}`, { signal: request.signal });
      if (request.signal.aborted) return;
      setData(res);
      if (!dateStr && res.selectedDate) {
        setSelectedDate(res.selectedDate);
      }
      if (!branchId && res.selectedBranch) {
        setSelectedBranch(res.selectedBranch);
      } else if (!branchId && res.branches && res.branches.length > 0) {
        setSelectedBranch(isAdminUser(user) ? 'All' : res.branches[0].branchId);
      }
    } catch (err) {
      if (!request.signal.aborted) setErrorMsg(err.message);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard('', '');
    return () => activeRequest.current?.abort();
  }, [loadDashboard]);

  function handleBranchChange(val) {
    setSelectedBranch(val);
    loadDashboard(val, selectedDate);
  }

  function handleDateBlurOrSubmit(e) {
    e.preventDefault();
    loadDashboard(selectedBranch, selectedDate);
  }

  const cards = data?.cards || {};
  const branches = data?.branches || [];
  const cashRows = data?.cashSummary?.rows || [];
  const bankRows = data?.bankSummary?.rows || [];
  const recoveryRows = data?.recoverySummary?.rows || [];
  const pendingRows = data?.pendingDisbursement?.rows || [];

  return (
    <>
      <style>{`
        .dashboard-header {
          background: #fff;
          padding: 12px 15px;
          border-bottom: 1px solid #ddd;
          margin-bottom: 15px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .dashboard-header h3 {
          margin: 0;
          font-weight: 700;
          font-size: 20px;
          color: #2c3e50;
        }
        .filter-box {
          background: #fff;
          border: 1px solid #dcdcdc;
          padding: 10px 15px;
          margin-bottom: 15px;
          border-radius: 3px;
        }
        .filter-box label {
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          color: #555;
          margin-bottom: 5px;
          display: block;
        }
        .dark-panel-heading {
          background-color: #22262e !important;
          color: #ffffff !important;
          padding: 10px 15px !important;
          border-radius: 0 !important;
        }
        .dark-panel-heading .panel-title {
          color: #ffffff !important;
          font-size: 13px;
          font-weight: 700;
          text-transform: uppercase;
        }
        .stat-card {
          border: 1px solid #b84a4a;
          background: #fff;
          padding: 10px 12px;
          margin-bottom: 12px;
          border-radius: 3px;
          box-shadow: 0 1px 2px rgba(0,0,0,0.05);
          min-height: 92px;
        }
        .stat-card-top {
          display: flex;
          align-items: center;
          margin-bottom: 6px;
        }
        .stat-icon-circle {
          width: 30px;
          height: 30px;
          border-radius: 50%;
          background: #eef1f5;
          color: #34495e;
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: bold;
          margin-right: 10px;
          font-size: 14px;
        }
        .stat-title-top {
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          color: #333;
          line-height: 1.2;
        }
        .stat-value {
          font-size: 17px;
          font-weight: 700;
          color: #222;
          padding-left: 40px;
          margin-bottom: 4px;
        }
        .stat-title-bottom {
          font-size: 9px;
          text-transform: uppercase;
          color: #888;
          padding-left: 40px;
        }
        .row-divider {
          border-top: 1px solid #d0d0d0;
          margin: 5px 0 15px 0;
        }
        .summary-table th {
          background-color: #f4f5f7;
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          color: #333;
        }
        .summary-table td {
          font-size: 11px;
          padding: 5px 8px !important;
        }
        @media screen and (min-width: 1024px) {
          .nd-dashboard-aligned {
            display: flex;
            align-items: stretch;
          }
          .nd-dashboard-aligned::before,
          .nd-dashboard-aligned::after {
            display: none;
          }
          .nd-dashboard-aligned > div,
          .nd-dashboard-aligned > div > .panel:last-child {
            display: flex;
            flex-direction: column;
            min-width: 0;
          }
          .nd-dashboard-aligned > div > .panel:last-child {
            flex: 1 1 auto;
            margin-bottom: 0;
          }
          .nd-dashboard-aligned > div > .panel:last-child > .panel-body {
            flex: 1 1 auto;
          }
          .nd-dashboard-portfolio {
            display: flex;
            flex-direction: column;
          }
          .nd-dashboard-portfolio > .nd-stat-grid {
            flex: 1 0 auto;
          }
          .nd-dashboard-branch-panels {
            margin-top: 18px;
          }
        }
      
.nd-home .home-banner {
 display:flex;align-items:center;gap:14px;position:relative;overflow:hidden;
 margin:0 0 12px;padding:5px 18px;color:white;font:bold clamp(26px,2.8vw,46px)/1.1 Arial;
 background:linear-gradient(112deg,#0aaaea,#093568 15%,#0677cd 52%,#cbeaff 83%,#0576c4);
 text-shadow:0 2px 4px #003661;box-shadow:0 3px 9px #16538130;
}
.nd-home .home-banner svg {width:1.35em}
.nd-home .home-banner:after {content:'';position:absolute;inset:-300% -5% 11% 41%;mask-image:linear-gradient(90deg,transparent,#000 55%);border-radius:50%;transform:rotate(-4deg);background:linear-gradient(125deg,transparent 38%,white);box-shadow:0 5px #86d5ff,0 14px #146db4,0 25px #073e75}
.nd-workspace .nd-home .panel-heading.dark-panel-heading {background:linear-gradient(110deg,#10365d,#1976ae) !important;min-height:0!important;padding:6px 10px!important}
.nd-workspace .nd-home .nd-dashboard-branch-panels .panel-heading {background:linear-gradient(110deg,#10365d,#148394)!important}
.nd-workspace .nd-home .panel-heading .panel-title {color:white!important;font-size:12px!important;line-height:1.3;margin:0}
.nd-home .nd-dashboard-aligned .panel-body {padding:7px!important}
.nd-home .nd-dashboard-aligned .panel {margin-bottom:10px;border-radius:7px!important}
.nd-home .summary-table.table {margin:0!important}
.nd-workspace .nd-home .panel table.summary-table.table tr > :is(td,th) {padding:3px 6px!important;font:clamp(10px,.7vw,12px)/1.2 Arial!important;color:#182834!important}
.nd-workspace .nd-home .panel table.summary-table.table tr > th,
.nd-workspace .nd-home .panel table.summary-table.table tfoot td {background:#e6eef5!important;color:#152f46!important;font-weight:bold!important}
.nd-home .nd-dashboard-portfolio {gap:10px}
.nd-home .row-divider {display:none}
.nd-workspace .nd-home .nd-stat-grid .stat-card {display:flex;flex-direction:column;justify-content:center;position:relative;padding:8px 5px 8px 45px!important;min-height:62px!important;border-radius:6px!important;background:color-mix(in srgb,var(--card-accent) 8%,white)!important;border:1px solid var(--card-accent)!important;border-left-width:4px!important}
.nd-home .nd-stat-grid .stat-card .stat-icon-circle {position:absolute;left:7px;top:50%;transform:translateY(-50%);width:30px;height:30px}
.nd-home .nd-stat-grid .stat-card .stat-title-top {font:clamp(11px,.77vw,14px)/1.2 Arial!important;color:#132537!important;text-transform:none!important;overflow-wrap:anywhere}
.nd-home .nd-stat-grid .stat-card .stat-value {padding:0!important;margin:3px 0 0!important;line-height:1.1;overflow-wrap:anywhere}
.nd-home .nd-recovery-totals {margin:0 0 6px!important}
.nd-home .nd-recovery-totals > div {padding:5px 8px!important}
@media(min-width:1024px){
.nd-home .nd-dashboard-aligned {display:grid;gap:14px;margin:0;grid-template-columns:minmax(0,3.1fr) minmax(0,1fr)}
.nd-home .nd-dashboard-branch-panels {grid-template-columns:repeat(2,minmax(0,1fr));margin-top:10px}
.nd-home .nd-dashboard-aligned > div {width:100%;padding:0}
.nd-home .nd-dashboard-aligned > div > .panel:last-child {margin-bottom:0}
.nd-home .nd-stat-grid {grid-template-columns:none;grid-auto-columns:minmax(0,1fr);gap:9px}
.nd-home .nd-stat-grid > div {grid-row:1}
.nd-home .nd-dashboard-balances .filter-box {padding:7px!important;margin-bottom:10px!important}
.nd-home .nd-dashboard-balances .nd-dashboard-portfolio {padding:10px!important}
.nd-home .nd-dashboard-branch-panels > div:last-child .panel-body {display:flex}
.nd-home .nd-dashboard-branch-panels > div:last-child table {align-self:stretch}
}
.nd-home .nd-stat-grid:nth-child(1) > div:nth-child(1) { --card-accent:#115896!important }
.nd-home .nd-stat-grid:nth-child(1) > div:nth-child(2) { --card-accent:#663487!important }
.nd-home .nd-stat-grid:nth-child(1) > div:nth-child(3) { --card-accent:#2477af!important }
.nd-home .nd-stat-grid:nth-child(1) > div:nth-child(4) { --card-accent:#80429c!important }
.nd-home .nd-stat-grid:nth-child(1) > div:nth-child(5) { --card-accent:#11898c!important }
.nd-home .nd-stat-grid:nth-child(3) > div:nth-child(1) { --card-accent:#da5126!important }
.nd-home .nd-stat-grid:nth-child(3) > div:nth-child(2) { --card-accent:#175485!important }
.nd-home .nd-stat-grid:nth-child(3) > div:nth-child(3) { --card-accent:#207640!important }
.nd-home .nd-stat-grid:nth-child(5) > div:nth-child(1) { --card-accent:#d86b10!important }
.nd-home .nd-stat-grid:nth-child(5) > div:nth-child(2) { --card-accent:#b67714!important }
.nd-home .nd-stat-grid:nth-child(5) > div:nth-child(3) { --card-accent:#d63c49!important }
.nd-home .nd-stat-grid:nth-child(7) > div:nth-child(1) { --card-accent:#218866!important }
.nd-home .nd-stat-grid:nth-child(7) > div:nth-child(2) { --card-accent:#2271a9!important }
.nd-home .nd-stat-grid:nth-child(7) > div:nth-child(3) { --card-accent:#e17b15!important }
.nd-home .nd-stat-grid:nth-child(7) > div:nth-child(4) { --card-accent:#303d84!important }

#home-summary .nd-dashboard-branch-panels .panel.panel-white > .panel-heading.dark-panel-heading {background:linear-gradient(110deg,#10365d,#148394)!important}
#home-summary .nd-dashboard-branch-panels .panel-heading h4.panel-title {color:white!important}
#home-summary .nd-dashboard-branch-panels .panel.panel-white {border:1px solid #c8dbeb!important}
#home-summary .nd-dashboard-branch-panels table.summary-table thead tr th {background:#e6eef5!important;color:#152f46!important}
#home-summary .nd-dashboard-portfolio:before,#home-summary .nd-dashboard-portfolio:after {display:none}
#home-summary .stat-card-top {margin:0!important;padding:0!important}
@media(min-width:1024px) and (max-height:960px){
 #home-summary .home-banner {font-size:27px;padding-block:3px;margin-bottom:8px}
 #home-summary .panel-heading.dark-panel-heading {padding-block:3px!important}
 #home-summary .panel table.summary-table.table tr > :is(td,th) {padding:1px 5px!important;font:10px/1.15 Arial!important}
 #home-summary .panel table.summary-table.table tr > th {font-weight:bold!important}
 #home-summary .nd-stat-grid .stat-card {min-height:48px!important;padding-block:4px!important}
 #home-summary .nd-dashboard-portfolio {gap:7px;padding:7px!important}
 #home-summary .nd-recovery-totals dd {font-size:15px!important;margin:1px 0!important}
 #home-summary .nd-recovery-totals > div {min-height:0!important;padding:3px 6px!important}
 #home-summary .nd-recovery-totals dt {margin:0!important;font-size:10px!important}
 #home-summary .filter-box {padding:4px 7px!important;margin-bottom:7px!important}
}
`}</style>

      <div id="home-summary" className="container-fluid nd-home">
        <h1 className="home-banner">
          <svg viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="20" fill="none" stroke="currentColor"/>
            <path d="M11 25l8-8 5 4 9-10m-7 0h7v7M13 33v-6m6 6V23m6 10v-7m6 7V21" fill="none" stroke="currentColor" strokeWidth="2.6"/>
          </svg>
          Dashboard
        </h1>

        {errorMsg && (
          <div className="alert alert-danger" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="row nd-dashboard-aligned nd-dashboard-balances">
          <div className="col-md-12 col-lg-9 col-sm-12">
            <div className="row">
              <div className="col-md-6 col-sm-6">
                <div className="filter-box">
                  <label>SELECT BRANCH</label>
                  <SearchableSelect
                    label="Select branch"
                    value={selectedBranch}
                    options={branches.map((branch) => ({ value: branch.branchId, label: branch.branch }))}
                    placeholder="All"
                    onChange={handleBranchChange}
                  />
                </div>
              </div>
              <div className="col-md-6 col-sm-6">
                <form className="filter-box" onSubmit={handleDateBlurOrSubmit}>
                  <label htmlFor="dashboard-date">Date</label>
                  <div className="nd-dashboard-date-row">
                    <input
                      id="dashboard-date"
                      type="date"
                      className="form-control"
                      value={toIsoInputDate(selectedDate)}
                      onChange={(e) => setSelectedDate(fromIsoInputDate(e.target.value))}
                      required
                    />
                    <button type="submit" className="btn btn-primary" disabled={loading}>
                      Load
                    </button>
                  </div>
                </form>
              </div>
            </div>

            <div className="panel panel-white">
              <div className="panel-heading dark-panel-heading">
                <h4 className="panel-title">PORTFOLIO &amp; BANK BALANCE SUMMARY</h4>
              </div>
              <div className="panel-body nd-dashboard-portfolio" style={{ padding: '15px' }}>
                <div className="nd-stat-grid">
                  <StatCard title="TOTAL DISBURSEMENT AMT" value={cards.totalDisLoanAmt ?? '0'} colClass="col-md-3 col-sm-6" />
                  <StatCard title="TOTAL LOAN AMT" value={cards.totalDisbursAmt ?? '0'} colClass="col-md-2 col-sm-6" />
                  <StatCard title="TOTAL PRINCIPAL AMT" value={cards.totalPrincipleAmt ?? '0'} colClass="col-md-2 col-sm-6" />
                  <StatCard title="TOTAL INTEREST" value={cards.totalInterest ?? '0'} colClass="col-md-2 col-sm-6" />
                  <StatCard title="TOTAL LOAN" value={cards.totalLoan ?? '0'} colClass="col-md-3 col-sm-6" />
                </div>

                <div className="row-divider"></div>

                <div className="nd-stat-grid">
                  <StatCard title="TOTAL INTEREST PAID" value={cards.totalInterestPaid ?? '0'} colClass="col-md-4 col-sm-4" />
                  <StatCard title="TOTAL PRINCIPAL PAID" value={cards.totalPrincipalPaid ?? '0'} colClass="col-md-4 col-sm-4" />
                  <StatCard title="TOTAL PAID" value={cards.totalPaid ?? '0'} colClass="col-md-4 col-sm-4" />
                </div>

                <div className="row-divider"></div>

                <div className="nd-stat-grid">
                  <StatCard title="TOTAL INTEREST DUE" value={cards.totalInterestDue ?? '0'} colClass="col-md-4 col-sm-4" />
                  <StatCard title="TOTAL PRINCIPAL DUE" value={cards.totalPrincipalDue ?? '0'} colClass="col-md-4 col-sm-4" />
                  <StatCard title="TOTAL DUE" value={cards.totalDue ?? '0'} colClass="col-md-4 col-sm-4" />
                </div>

                <div className="row-divider"></div>

                <div className="nd-stat-grid">
                  <StatCard title="TOTAL MEMBER LOAN" value={cards.totalMember ?? '0'} icon="users" colClass="col-md-3 col-sm-6" />
                  {cards.showAdminBanks ? (
                    <>
                      <StatCard title={(cards.yesBankName || 'Yes Bank').toUpperCase() + ' BALANCE'} value={cards.yesBankBalance ?? '0'} colClass="col-md-3 col-sm-6" />
                      <StatCard title={(cards.unionBankName || 'Union Bank').toUpperCase() + ' BALANCE'} value={cards.unionBankBalance ?? '0'} colClass="col-md-3 col-sm-6" />
                      <StatCard title={(cards.esafBankName || 'ESAF Bank').toUpperCase() + ' BALANCE'} value={cards.esafBankBalance ?? '0'} colClass="col-md-3 col-sm-6" />
                    </>
                  ) : (
                    <StatCard title="BANK BALANCE" value={cards.branchBankBalance ?? '0'} colClass="col-md-3 col-sm-6" />
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="col-md-12 col-lg-3 col-sm-12">
            <div className="panel panel-white">
              <div className="panel-heading dark-panel-heading">
                <h4 className="panel-title">CASH BALANCE SUMMARY</h4>
              </div>
              <div className="panel-body" style={{ padding: '8px' }}>
                <table className="table table-bordered table-condensed summary-table">
                  <thead>
                    <tr>
                      <th>BRANCH</th>
                      <th style={{ textAlign: 'right' }}>CASH IN HAND</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashRows.map((r) => (
                      <tr key={r.branchName}>
                        <td>{r.branchName}</td>
                        <td style={{ textAlign: 'right' }}>{r.Balance}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ backgroundColor: '#e6e8e8', fontWeight: 'bold' }}>
                      <td>TOTAL</td>
                      <td style={{ textAlign: 'right' }}>{data?.cashSummary?.total || '0.00'}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div className="panel panel-white">
              <div className="panel-heading dark-panel-heading">
                <h4 className="panel-title">BANK BALANCE SUMMARY</h4>
              </div>
              <div className="panel-body" style={{ padding: '8px' }}>
                <table className="table table-bordered table-condensed summary-table">
                  <thead>
                    <tr>
                      <th>BRANCH</th>
                      <th style={{ textAlign: 'right' }}>BANK BALANCE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bankRows.map((r) => (
                      <tr key={r.branchName}>
                        <td>{r.branchName}</td>
                        <td style={{ textAlign: 'right' }}>{r.Balance}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ backgroundColor: '#e6e8e8', fontWeight: 'bold' }}>
                      <td>TOTAL</td>
                      <td style={{ textAlign: 'right' }}>{data?.bankSummary?.total || '0.00'}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div className="row nd-dashboard-aligned nd-dashboard-branch-panels">
          <div className="col-md-12 col-lg-6 col-sm-12">
            <div className="panel panel-white">
              <div className="panel-heading dark-panel-heading">
                <h4 className="panel-title">BRANCH WISE RECOVERY SUMMARY</h4>
              </div>
              <div className="panel-body nd-recovery-summary">
                {recoveryRows.length > 0 && (
                  <dl className="nd-recovery-totals">
                    <div><dt>Today Recovery Ratio</dt><dd>{data?.recoverySummary?.totals?.Total || '0.00'}</dd></div>
                    <div><dt>Today Recovery</dt><dd>{data?.recoverySummary?.totals?.paid || '0.00'}</dd></div>
                    <div><dt>Today Recovery Due</dt><dd>{data?.recoverySummary?.totals?.DueAmt || '0.00'}</dd></div>
                  </dl>
                )}
                <div className="table-responsive">
                <table className="table table-bordered table-condensed summary-table">
                  <thead>
                    <tr>
                      <th>BRANCH</th>
                      <th>TODAY RECOVERY RATIO</th>
                      <th>TODAY RECOVERY</th>
                      <th>TODAY RECOVERY DUE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recoveryRows.length === 0 ? (
                      <tr>
                        <td colSpan={4}>No records Found</td>
                      </tr>
                    ) : (
                      recoveryRows.map((r) => (
                        <tr key={r.Branch}>
                          <td>{r.Branch}</td>
                          <td>{r.Total}</td>
                          <td>{r.paid}</td>
                          <td>{r.DueAmt}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          </div>

          <div className="col-md-12 col-lg-6 col-sm-12">
            <div className="panel panel-white">
              <div className="panel-heading dark-panel-heading">
                <h4 className="panel-title">PENDING DISBURSEMENT BRANCH WISE</h4>
              </div>
              <div className="panel-body" style={{ padding: '10px' }}>
                <table className="table table-bordered table-condensed summary-table">
                  <thead>
                    <tr>
                      <th>BRANCH</th>
                      <th>PENDING APPLICATION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingRows.length === 0 ? (
                      <tr>
                        <td colSpan={2}>No records Found</td>
                      </tr>
                    ) : (
                      pendingRows.map((r) => (
                        <tr key={r.Branch}>
                          <td>{r.Branch}</td>
                          <td>{r.PendingTotalCount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {pendingRows.length > 0 && (
                    <tfoot>
                      <tr style={{ backgroundColor: '#e6e8e8', fontWeight: 'bold' }}>
                        <td>TOTAL</td>
                        <td>{data?.pendingDisbursement?.totals?.PendingTotalCount ?? 0}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          </div>
        </div>
        {data?.completedEmis && !loading && !errorMsg && (
          <section className="panel panel-white" style={{ margin: '10px 0 24px' }}>
            <div className="panel-heading">
              <h4 className="panel-title">SETU MANDATE · EMI SCHEDULES COMPLETED · ALL TIME ({data.completedEmis.length})</h4>
            </div>
            <div className="panel-body" style={{ padding: 10, overflowX: 'auto' }}>
              <table className="table table-bordered table-condensed summary-table" style={{ minWidth: 710 }}>
                <thead><tr>
                  <th>BRANCH</th><th>MEMBER ID</th><th>MEMBER NAME</th><th>LOAN ID</th>
                  <th>EMIs PAID</th><th className="text-right">LOAN AMOUNT</th>
                  <th className="text-right">TOTAL EMI PAID</th>
                </tr></thead>
                <tbody>
                  {data.completedEmis.length === 0 && (
                    <tr><td colSpan={7} className="text-center">No schedules fully paid through Setu mandates.</td></tr>
                  )}
                  {data.completedEmis.map(row => (
                    <tr key={row.loanId}>
                      <td>{row.branch}</td><td>{row.memberId}</td><td>{row.memberName}</td><td>{row.loanId}</td>
                      <td><strong style={{ color: '#087448' }}>✓ {row.instalments}/{row.instalments}</strong></td>
                      <td className="text-right">{emiCurrency.format(row.loanAmount)}</td>
                      <td className="text-right"><strong>{emiCurrency.format(row.totalPaid)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </>
  );
}

const emiCurrency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
