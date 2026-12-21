import { displayMessage } from '../../api/displayMessage';
import './LoanProfile.css';
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchName } from '../../utils/branchAccess';
import { apiFetch } from '../../api/client';
import { LEGACY_REG_CSS, SearchableSelect } from '../members/MemberWizardComponents';

const LOAN_CARD_CSS = `
  ${LEGACY_REG_CSS}
  .nd-lc-filter-bar {
    background: #0d0d0d;
    padding: 12px 16px;
    border-radius: 2px;
    margin-bottom: 14px;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
    align-items: center;
  }
  @media (max-width: 1100px) {
    .nd-lc-filter-bar { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 640px) {
    .nd-lc-filter-bar { grid-template-columns: 1fr; }
  }
  .nd-lc-filter-item {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .nd-lc-filter-lbl {
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    white-space: nowrap;
    margin: 0;
    flex-shrink: 0;
  }
  .nd-lc-filter-ctrl {
    flex: 1 1 auto;
    min-width: 0;
  }
  .nd-lc-filter-ctrl .form-control,
  .nd-lc-filter-ctrl .nd-s2-trigger {
    height: 32px;
    padding: 5px 26px 5px 10px;
    font-size: 12px;
    font-weight: 600;
    border: 1px solid #ccc;
    border-radius: 2px;
    background: #fff;
    color: #222;
  }
  .nd-lc-actions {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
  }
  .nd-lc-btn {
    border: none;
    border-radius: 2px;
    padding: 4px 10px;
    font-size: 11.5px;
    font-weight: 600;
    color: #ffffff;
    cursor: pointer;
    line-height: 1.4;
  }
  .nd-lc-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .nd-lc-btn-excel { background: #5cb85c; }
  .nd-lc-btn-doc { background: #5bc0de; }
  .nd-lc-btn-print { background: #f0ad4e; }
  .nd-lc-btn-docs { background: #337ab7; }
  .nd-lc-grid-wrap {
    overflow-x: auto;
    border: 1px solid #d8d8d8;
    margin-bottom: 14px;
  }
  .nd-lc-grid {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.5px;
  }
  .nd-lc-grid thead th {
    position: sticky;
    top: 0;
    z-index: 5;
    background: #DE3E07;
    color: #ffffff;
    font-weight: 700;
    padding: 6px 7px;
    border: 1px solid #c43605;
    white-space: nowrap;
    text-align: left;
  }
  .nd-lc-grid tbody td {
    padding: 5px 7px;
    border: 1px solid #ddd;
    white-space: nowrap;
    color: #222;
  }
  .nd-lc-grid tbody tr:nth-child(odd) { background: #FFFBD6; }
  .nd-lc-grid tbody tr:nth-child(even) { background: #FFFFFF; }
  .nd-lc-grid tfoot td {
    position: sticky;
    bottom: 0;
    background: #DE3E07;
    color: #ffffff;
    font-weight: 700;
    padding: 6px 7px;
    border: 1px solid #c43605;
    white-space: nowrap;
  }
  .nd-lc-num { text-align: right; }
  @media screen {
    .nd-workspace .nd-lc-grid-wrap.nd-lc-scroll {
      box-sizing: border-box;
      max-height: var(--lc-limit, none);
      overflow: auto;
      scrollbar-color: #42779b #edf4fa;
    }
    .nd-lc-scroll:focus-visible { outline: 2px solid #2875ad; outline-offset: 2px; }
    .nd-lc-scroll .nd-lc-grid thead th { top: 0; box-shadow: 0 1px 0 #aac2d4; }
    .nd-lc-scroll .nd-lc-grid tfoot td { z-index: 3; box-shadow: 0 -1px 0 #c43605; }
  }
  @media print {
    .nd-lc-scroll .nd-lc-grid :is(thead th, tfoot td) { position: static; }
    .nd-lc-filter-bar, .nd-lc-actions, .navbar, .topbar, #sidebar, .footer { display: none !important; }
    .nd-lc-grid-wrap { max-height: none; overflow: visible; }
  }
`;

const VISIBLE_ROWS = 12;

function LoanTableScroll({ label, count, children, style }) {
  const ref = React.useRef(null);
  React.useLayoutEffect(() => {
    if (count <= VISIBLE_ROWS) return;
    const box = ref.current;
    const table = box.querySelector('table');
    const body = table.tBodies[0];
    const measure = () => {
      // Include the sticky header, totals, borders and any horizontal scrollbar.
      const hiddenHeight = body.getBoundingClientRect().bottom -
        body.rows[VISIBLE_ROWS].getBoundingClientRect().top;
      const chrome = box.offsetHeight - box.clientHeight;
      const height = Math.ceil(table.getBoundingClientRect().height - hiddenHeight + chrome);
      box.style.setProperty('--lc-limit', height + 'px');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(box);
    observer.observe(body.rows[VISIBLE_ROWS - 1]);
    return () => {
      observer.disconnect();
      box.style.removeProperty('--lc-limit');
    };
  }, [count]);

  return (
    <div ref={ref} className="nd-lc-grid-wrap nd-lc-scroll" role="region"
      aria-label={label} tabIndex={0} style={style}>
      {children}
    </div>
  );
}

function ProfileSection({ title, tone, children }) {
  return <section className={'lc-profile-section lc-' + tone}>
    <h2>{title}</h2>
    <table aria-label={title}><tbody>{children}</tbody></table>
  </section>;
}

export default function LoanCardPage() {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [searchParams] = useSearchParams();
  const initialLoanParam = searchParams.get('loanId') || searchParams.get('LoanId') || '';
  const initialMemParam = searchParams.get('memberId') || searchParams.get('memId') || '';

  const [branchName, setBranchName] = useState('All');
  const [loanStatus, setLoanStatus] = useState('All');
  const [memberId, setMemberId] = useState(initialMemParam);
  const [loanId, setLoanId] = useState(initialLoanParam);

  const [branches, setBranches] = useState([]);
  const [members, setMembers] = useState([]);
  const [loans, setLoans] = useState([]);

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [showDocsModal, setShowDocsModal] = useState(false);

  async function fetchFilters({ bName, lStatus, mId }) {
    const qs = new URLSearchParams({
      branchName: bName || 'All',
      loanStatus: lStatus || 'All',
      memberId: mId || '',
    }).toString();
    return apiFetch(`/api/reports/filters?${qs}`);
  }

  async function loadCardData(targetLoanId, targetMemId) {
    if (!targetLoanId) {
      setReport(null);
      return;
    }
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams({
        loanId: targetLoanId,
        memberId: targetMemId || '',
      }).toString();
      const res = await apiFetch(`/api/reports/data/loan-card?${qs}`);
      setReport(res);
    } catch (e) {
      setErr(e.message || 'Failed to load loan card');
    } finally {
      setLoading(false);
    }
  }

  // Initial load: branch=All, loanStatus=All, select first member (M00001) & first loan unless URL query overrides
  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      setErr('');
      try {
        const f0 = await fetchFilters({ bName: 'All', lStatus: 'All', mId: initialMemParam });
        if (!mounted) return;
        const bList = f0.branches || [];
        const initB = pickInitialBranchName(user, bList) || 'All';
        setBranchName(initB);
        const f1 = initB !== 'All' ? await fetchFilters({ bName: initB, lStatus: 'All', mId: initialMemParam }) : f0;
        if (!mounted) return;
        const mList = f1.members || [];
        setBranches(bList);
        setMembers(mList);

        let chosenMem = initialMemParam || mList[0]?.Member_Id || '';
        setMemberId(chosenMem);

        if (chosenMem) {
          const f2 = await fetchFilters({ bName: initB, lStatus: 'All', mId: chosenMem });
          if (!mounted) return;
          const lList = f2.loans || [];
          setLoans(lList);
          const chosenLoan = initialLoanParam || lList[0]?.LoanId || '';
          setLoanId(chosenLoan);
          if (chosenLoan) {
            await loadCardData(chosenLoan, chosenMem);
          } else {
            setLoading(false);
          }
        } else {
          setLoans([]);
          setLoading(false);
        }
      } catch (e) {
        if (mounted) {
          setErr(e.message || 'Failed to load filters');
          setLoading(false);
        }
      }
    })();
    return () => { mounted = false; };
  }, []);

  async function handleBranchOrStatusChange(nextBranch, nextStatus) {
    setBranchName(nextBranch);
    setLoanStatus(nextStatus);
    setErr('');
    try {
      const f1 = await fetchFilters({ bName: nextBranch, lStatus: nextStatus, mId: '' });
      const mList = f1.members || [];
      setMembers(mList);
      const nextMem = mList[0]?.Member_Id || '';
      setMemberId(nextMem);
      if (nextMem) {
        const f2 = await fetchFilters({ bName: nextBranch, lStatus: nextStatus, mId: nextMem });
        const lList = f2.loans || [];
        setLoans(lList);
        const nextLoan = lList[0]?.LoanId || '';
        setLoanId(nextLoan);
        await loadCardData(nextLoan, nextMem);
      } else {
        setLoans([]);
        setLoanId('');
        setReport(null);
      }
    } catch (e) {
      setErr(e.message || 'Failed to update filters');
    }
  }

  async function handleMemberChange(nextMem) {
    setMemberId(nextMem);
    setErr('');
    if (!nextMem) {
      setLoans([]);
      setLoanId('');
      setReport(null);
      return;
    }
    try {
      const f2 = await fetchFilters({ bName: branchName, lStatus: loanStatus, mId: nextMem });
      const lList = f2.loans || [];
      setLoans(lList);
      const nextLoan = lList[0]?.LoanId || '';
      setLoanId(nextLoan);
      await loadCardData(nextLoan, nextMem);
    } catch (e) {
      setErr(e.message || 'Failed to load member loans');
    }
  }

  async function handleLoanChange(nextLoan) {
    setLoanId(nextLoan);
    await loadCardData(nextLoan, memberId);
  }

  const branchOptions = useMemo(() => [
    ...(isAdmin ? [{ value: 'All', label: 'ALL' }] : []),
    ...branches.map((b) => ({
      value: String(b.Branch || '').toUpperCase(),
      label: String(b.Branch || '').toUpperCase(),
    })),
  ], [branches, isAdmin]);

  const memberOptions = useMemo(
    () => members.map((m) => ({
      value: m.Member_Id,
      label: m.MemName || `${m.Member_Id}; ${m.Name || ''}`,
    })),
    [members]
  );

  const loanOptions = useMemo(
    () => loans.map((l) => ({ value: l.LoanId, label: l.LoanId })),
    [loans]
  );

  const exportQuery = new URLSearchParams({
    loanId: loanId || '',
    memberId: memberId || '',
  }).toString();

  const card = report?.meta?.card || null;
  const rows = report?.rows || [];
  const fr = report?.summary?.footerRounded || {};
  const grid2 = report?.grid2Rows || [];
  const docs = report?.documents || [];

  return (
    <div className="nd-reg-page lc-page">
      <style>{LOAN_CARD_CSS}</style>

      <div className="lc-profile-top">
        <div>
          <div className="lc-title-line">
            <h1>Loan Card</h1>
            {!loading && !err && card?.isSettled && (
              <span className="lc-settled" role="status">
                <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="10" cy="10" r="9" fill="currentColor" />
                  <path d="m5.8 10 2.8 2.8 5.6-5.6" stroke="white" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Settled
              </span>
            )}
          </div>
          <small>Customer Loan Card / Profile</small>
        </div>
        <button type="button" className="lc-filter-toggle" aria-expanded={filtersOpen || !card}
          aria-controls="lc-controls" onClick={() => setFiltersOpen(v => !v)}>
          <i className="fa fa-filter" aria-hidden="true" /> {filtersOpen ? 'Hide Filters' : 'Select Loan'}
        </button>
          <div className="nd-lc-actions">
            <button
              type="button"
              className="nd-lc-btn nd-lc-btn-excel"
              disabled={!card || loading}
              onClick={() => window.open(`/api/reports/data/loan-card/export-excel?${exportQuery}`, '_blank')}
            >
              Excel
            </button>
            <button
              type="button"
              className="nd-lc-btn nd-lc-btn-doc"
              disabled={!card || loading}
              onClick={() => window.open(`/api/reports/data/loan-card/export-doc?${exportQuery}`, '_blank')}
            >
              Doc
            </button>
            <button
              type="button"
              className="nd-lc-btn nd-lc-btn-print"
              disabled={!card || loading}
              onClick={() => window.open(`/api/reports/data/loan-card/print-pdf?${exportQuery}`, '_blank', 'width=960,height=720,resizable=yes')}
            >
              Print
            </button>
            <button
              type="button"
              className="nd-lc-btn nd-lc-btn-docs"
              disabled={!card || loading}
              onClick={() => setShowDocsModal(true)}
            >
              Show Document
            </button>
          </div>

      </div>
      <div id="lc-controls" hidden={!!card && !filtersOpen}>
      <div className="nd-lc-filter-bar">
        <div className="nd-lc-filter-item">
          <label className="nd-lc-filter-lbl">BRANCH</label>
          <div className="nd-lc-filter-ctrl">
            <SearchableSelect
              value={branchName}
              options={branchOptions}
              placeholder="ALL"
              uppercaseDisplay
              onChange={(val) => handleBranchOrStatusChange(val || 'All', loanStatus)}
            />
          </div>
        </div>

        <div className="nd-lc-filter-item">
          <label className="nd-lc-filter-lbl">LOAN STATUS</label>
          <div className="nd-lc-filter-ctrl">
            <select
              className="form-control"
              value={loanStatus}
              onChange={(e) => handleBranchOrStatusChange(branchName, e.target.value)}
            >
              <option value="All">ALL</option>
              <option value="Active">Active</option>
              <option value="Close">Close</option>
            </select>
          </div>
        </div>

        <div className="nd-lc-filter-item">
          <label className="nd-lc-filter-lbl">CUSTOMER ID</label>
          <div className="nd-lc-filter-ctrl">
            <SearchableSelect
              value={memberId}
              options={memberOptions}
              placeholder="SELECT CUSTOMER"
              uppercaseDisplay
              onChange={(val) => handleMemberChange(val)}
            />
          </div>
        </div>

        <div className="nd-lc-filter-item">
          <label className="nd-lc-filter-lbl">LOAN ID</label>
          <div className="nd-lc-filter-ctrl">
            <SearchableSelect
              value={loanId}
              options={loanOptions}
              placeholder="SELECT LOAN"
              uppercaseDisplay
              onChange={(val) => handleLoanChange(val)}
            />
          </div>
        </div>
      </div>

      </div>
      {err && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{err}</div>}

      {/* Main Loan Card Panel */}
      <div className="lc-profile-shell">
        <div className="lc-profile-body">
          {loading ? (
            <div style={{ padding: '32px', textAlign: 'center', fontWeight: 600, color: '#555' }}>
              Loading Loan Card details...
            </div>
          ) : !card ? (
            <div className="alert alert-info" style={{ marginBottom: 0 }}>
              {report?.meta?.note || 'Please select a Customer ID and Loan ID to view the Loan Card.'}
            </div>
          ) : (
            <>

              <ProfileSection title="CUSTOMER &amp; LOAN PROFILE" tone="customer">
                  <tr>
                    <td className="nd-lc-lbl">BRANCH</td><td className="nd-lc-val">{card.branch ?? ''}</td>
                    <td className="nd-lc-lbl">APPLICATION NO</td><td className="nd-lc-val">{card.appNo ?? ''}</td>
                    <td className="nd-lc-lbl">CUSTOMER CODE</td><td className="nd-lc-val">{card.customerCode ?? ''}</td>
                  </tr>
                  <tr>
                    <td className="nd-lc-lbl">CUSTOMER NAME</td><td className="nd-lc-val">{card.name ?? ''}</td>
                    <td className="nd-lc-lbl">CONTACT NUMBER</td><td className="nd-lc-val">{card.mobileNo ?? ''}</td>
                    <td className="nd-lc-lbl">ALTERNATE NUMBER</td><td className="nd-lc-val">{card.altMobileNo ?? ''}</td>
                  </tr>
                  <tr>
                    <td className="nd-lc-lbl">AADHAAR</td><td className="nd-lc-val">{card.aadharCard ?? ''}</td>
                    <td className="nd-lc-lbl">PAN</td><td className="nd-lc-val">{card.panCard ?? ''}</td>
                    <td className="nd-lc-lbl">GENDER</td><td className="nd-lc-val">{card.gender ?? ''}</td>
                  </tr>
                  <tr>
                    <td className="nd-lc-lbl">DOB</td><td className="nd-lc-val">{card.dob ?? ''}</td>
                    <td className="nd-lc-lbl">FATHER NAME</td><td className="nd-lc-val">{card.fatherName ?? ''}</td>
                    <td className="nd-lc-lbl">ADDRESS</td><td className="nd-lc-val">{card.address ?? ''}</td>
                  </tr>
                  <tr>
                    <td className="nd-lc-lbl">POST OFFICE</td><td className="nd-lc-val">{card.postOffice ?? ''}</td>
                    <td className="nd-lc-lbl">DISTRICT</td><td className="nd-lc-val">{card.district ?? ''}</td>
                    <td className="nd-lc-lbl">STATE & PINCODE</td><td className="nd-lc-val">{card.stateAndPin ?? ''}</td>
                  </tr>
              </ProfileSection>
              <ProfileSection title="GUARANTOR INFO" tone="guarantor">
                  <tr>
                    <td className="nd-lc-lbl">GUARANTOR NAME</td><td className="nd-lc-val">{card.guarantorName ?? ''}</td>
                    <td className="nd-lc-lbl">GUARANTOR FATHER NAME</td><td className="nd-lc-val">{card.guarantorFather ?? ''}</td>
                    <td className="nd-lc-lbl">GUARANTOR RELATION</td><td className="nd-lc-val">{card.guarantorRelation ?? ''}</td>
                  </tr>
                  <tr>
                    <td className="nd-lc-lbl">GUARANTOR NO.</td><td className="nd-lc-val">{card.guarantorMobile ?? ''}</td>
                    <td className="nd-lc-lbl">GUARANTOR AADHAAR</td><td className="nd-lc-val">{card.guarantorAadhar ?? ''}</td>
                    <td className="nd-lc-lbl">GUARANTOR ADDRESS</td><td className="nd-lc-val">{card.guarantorAddress ?? ''}</td>
                  </tr>
              </ProfileSection>
              <ProfileSection title="EMPLOYEE INFO" tone="employee">
                  <tr>
                    <td className="nd-lc-lbl">EMPLOYEE NAME &amp; CODE</td><td className="nd-lc-val">{card.employeeNameCode}</td>
                    <td className="nd-lc-lbl">COLLECTOR NAME &amp; CODE</td><td className="nd-lc-val">{card.collectorNameCode}</td>
                    <td className="nd-lc-lbl"></td><td className="nd-lc-val"></td>
                  </tr>

              </ProfileSection>
              <ProfileSection title="LOAN INFO" tone="loan">
                  {report.meta.loanInfoRows?.map((row) => (
                    <tr key={row[0]} className="nd-lc-loan-row">
                      {row.map((cell, index) => (
                        <td key={index} className={index % 2 === 0 ? "nd-lc-lbl" : "nd-lc-val"}>{cell}</td>
                      ))}
                    </tr>
                  ))}
              </ProfileSection>

              {/* GridView1: Installments Schedule Table */}
              <LoanTableScroll key={card.loanId} label="Installment schedule" count={rows.length}>
                <table className="nd-lc-grid">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Date</th>
                      <th>Next Date</th>
                      <th className="nd-lc-num">Principle</th>
                      <th className="nd-lc-num" title="Includes collection charge billed separately in this instalment">Total Interest</th>
                      <th className="nd-lc-num">Total</th>
                      <th className="nd-lc-num">Paid Amount</th>
                      <th className="nd-lc-num">Arrear</th>
                      <th>Payment Date</th>
                      <th className="nd-lc-num">Final Total</th>
                      <th className="nd-lc-num">LateFees</th>
                      <th>Status</th>
                      <th>Remark</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr><td colSpan={13} style={{ textAlign: 'center', padding: 14 }}>No installment schedule rows found.</td></tr>
                    ) : rows.map((r, idx) => (
                      <tr key={`${r.sNo}-${idx}`}>
                        <td>{idx + 1}</td>
                        <td>{r.recieptDate}</td>
                        <td>{r.NextDate}</td>
                        <td className="nd-lc-num">{r.Princepal}</td>
                        <td className="nd-lc-num" title={Number(r.AddedCollectionCharge) > 0 ? "Interest ₹" + r.RecordedInterest + " + Collection charge ₹" + r.AddedCollectionCharge : undefined}>{r.Interest}</td>
                        <td className="nd-lc-num">{r.Total}</td>
                        <td className="nd-lc-num">{r.paid}</td>
                        <td className="nd-lc-num">{r.arrear}</td>
                        <td>{r.payment_date}</td>
                        <td className="nd-lc-num">{r.FinalTotal}</td>
                        <td className="nd-lc-num">{r.LateFee}</td>
                        <td>{r.Status}</td>
                        <td>{displayMessage(r.Remark)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {rows.length > 0 && (
                    <tfoot>
                      <tr>
                        <td colSpan={2}></td>
                        <td>TOTAL:-</td>
                        <td className="nd-lc-num">{fr.Princepal || '0'}</td>
                        <td className="nd-lc-num">{fr.Interest || '0'}</td>
                        <td className="nd-lc-num">{fr.Total || '0'}</td>
                        <td className="nd-lc-num">{fr.paid || '0'}</td>
                        <td></td>
                        <td></td>
                        <td className="nd-lc-num">{fr.FinalTotal || '0'}</td>
                        <td className="nd-lc-num">{fr.LateFee || '0'}</td>
                        <td colSpan={2}></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </LoanTableScroll>

              {/* GridView2: Collection Payment Summary Table */}
              {grid2.length > 0 && (
                <LoanTableScroll key={"payments-" + card.loanId} label="Collection payment summary" count={grid2.length} style={{ marginBottom: 0 }}>
                  <table className="nd-lc-grid">
                    <thead>
                      <tr>
                        <th style={{ width: 50 }}>#</th>
                        <th>Branch Name</th>
                        <th>Payment Date</th>
                        <th className="nd-lc-num">Paid Amount</th>
                        <th>Payment Mode</th>
                        <th>UTR No</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grid2.map((g, idx) => (
                        <tr key={`${g.Id || idx}`}>
                          <td>{idx + 1}</td>
                          <td>{g.branch}</td>
                          <td>{g.payment_date}</td>
                          <td className="nd-lc-num">{g.payment_amt}</td>
                          <td>{g.PaymentMode || ''}</td>
                          <td>{g.UTRNo || ''}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={3}>TOTAL PAID:-</td>
                        <td className="nd-lc-num">{report?.grid2Total || '0.00'}</td>
                        <td colSpan={2}></td>
                      </tr>
                    </tfoot>
                  </table>
                </LoanTableScroll>
              )}
            </>
          )}
        </div>
      </div>

      {/* Show Document Modal */}
      {showDocsModal && card && (
        <div
          className="modal show"
          style={{ display: 'block', background: 'rgba(0,0,0,0.6)', zIndex: 2000 }}
          onClick={() => setShowDocsModal(false)}
        >
          <div className="modal-dialog modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-content">
              <div className="modal-header" style={{ background: '#0d0d0d', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h5 className="modal-title" style={{ margin: 0, fontWeight: 700 }}>
                  KYC DOCUMENTS - {card.customerCode} ({card.name}) | APP NO: {card.appNo}
                </h5>
                <button
                  type="button"
                  className="close"
                  style={{ color: '#fff', opacity: 0.9 }}
                  onClick={() => setShowDocsModal(false)}
                >
                  &times;
                </button>
              </div>
              <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                {docs.length === 0 ? (
                  <div className="alert alert-info">
                    No uploaded document images found in <code>tbldocuments</code> for Member <strong>{card.customerCode}</strong> (App No <strong>{card.appNo}</strong>).
                  </div>
                ) : (
                  <div className="row">
                    {docs.map((d) => (
                      <div key={d.label} className="col-sm-4" style={{ marginBottom: 16 }}>
                        <div style={{ border: '1px solid #ddd', borderRadius: 3, padding: 8, background: '#fafafa' }}>
                          <div style={{ fontWeight: 700, fontSize: 11.5, marginBottom: 4, display: 'flex', justifyContent: 'space-between' }}>
                            <span>{d.label}</span>
                            <span className={`label label-${d.status === 'Approved' ? 'success' : d.status === 'Rejected' ? 'danger' : 'info'}`}>
                              {d.status}
                            </span>
                          </div>
                          {d.url.toLowerCase().endsWith('.pdf') ? (
                            <a href={d.url} target="_blank" rel="noreferrer" className="btn btn-xs btn-primary">
                              Open PDF Document
                            </a>
                          ) : (
                            <a href={d.url} target="_blank" rel="noreferrer">
                              <img
                                src={d.url}
                                alt={d.label}
                                style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 2, border: '1px solid #ccc' }}
                                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              />
                            </a>
                          )}
                          {d.remark && <div style={{ fontSize: 10.5, color: '#666', marginTop: 4 }}>{d.remark}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <Link
                  to={`/document-upload-approval?MID=${encodeURIComponent(card.customerCode)}&LoanId=${encodeURIComponent(card.appNo)}`}
                  className="btn btn-primary btn-sm"
                >
                  Open Document Approval Page
                </Link>
                <button type="button" className="btn btn-default btn-sm" onClick={() => setShowDocsModal(false)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
