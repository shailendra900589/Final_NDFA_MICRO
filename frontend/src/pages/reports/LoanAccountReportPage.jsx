import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchName } from '../../utils/branchAccess';
import { apiFetch } from '../../api/client';
import { SearchableSelect } from '../members/MemberWizardComponents';
import { SHARED_REPORT_CSS, getLiveClockUpper } from './MandatesReportPage';

function getTodayIsoIst() {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(new Date());
}

const NUM_KEYS = new Set([
  'Prod_Amo', 'PricipleAmt', 'InterestAmt', 'TotalAmount',
  'TotalInterest', 'TotalPrincipalPaid', 'LateFeeAmt', 'extrapaid',
  'TotalPaidAmt', 'Interestdue', 'Principledue', 'Totaldue',
]);

export default function LoanAccountReportPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const todayIso = useMemo(getTodayIsoIst, []);
  const [clock, setClock] = useState(getLiveClockUpper);

  const [tillDate, setTillDate] = useState(todayIso);
  const [branchName, setBranchName] = useState('All');
  const [agentCode, setAgentCode] = useState('All');
  const [memberId, setMemberId] = useState('All');
  const [npaStatus, setNpaStatus] = useState('All');

  const [branches, setBranches] = useState([]);
  const [agents, setAgents] = useState([]);
  const [members, setMembers] = useState([]);

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const id = setInterval(() => setClock(getLiveClockUpper()), 30000);
    return () => clearInterval(id);
  }, []);

  async function fetchFilters(bName = 'All') {
    const qs = new URLSearchParams({ branchName: bName || 'All' }).toString();
    const f = await apiFetch(`/api/reports/filters?${qs}`);
    setBranches(f.branches || []);
    setAgents(f.agents || []);
    setMembers(f.members || []);
    return f;
  }

  async function runQuery(overrides = {}) {
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams({
        tillDate: overrides.tillDate !== undefined ? overrides.tillDate : tillDate,
        branchName: overrides.branchName !== undefined ? overrides.branchName : branchName,
        agentCode: overrides.agentCode !== undefined ? overrides.agentCode : agentCode,
        memberId: overrides.memberId !== undefined ? overrides.memberId : memberId,
        product: 'All',
        npaStatus: overrides.npaStatus !== undefined ? overrides.npaStatus : npaStatus,
        limit: '50000',
      }).toString();
      const res = await apiFetch(`/api/reports/data/loan-account-report?${qs}`);
      setResult(res);
    } catch (e) {
      setErr(e.message || 'Failed to load Loan Account Report');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const f = await fetchFilters('All');
        const initB = pickInitialBranchName(user, f.branches || []);
        if (initB && initB !== 'All') {
          setBranchName(initB);
          await fetchFilters(initB);
        }
        if (active) await runQuery({ branchName: initB || 'All' });
      } catch (e) {
        if (active) setErr(e.message || 'Failed to initialize');
      }
    })();
    return () => { active = false; };
  }, [user]);

  const branchOptions = useMemo(() => [
    ...(isAdmin ? [{ value: 'All', label: 'All' }] : []),
    ...branches.map((b) => ({
      value: String(b.Branch || '').toUpperCase(),
      label: String(b.Branch || '').toUpperCase(),
    })),
  ], [branches, isAdmin]);

  const agentOptions = useMemo(() => [
    { value: 'All', label: 'All' },
    ...agents.map((a) => ({
      value: a.FO_ID,
      label: a.FO_ID_Name || a.FO_ID,
    })),
  ], [agents]);

  const memberOptions = useMemo(() => [
    { value: 'All', label: 'All' },
    ...members.map((m) => ({
      value: m.Member_Id,
      label: m.MemName || `${m.Member_Id}; ${m.Name}`,
    })),
  ], [members]);

  const exportParams = new URLSearchParams({
    tillDate: tillDate || '',
    branchName: branchName || 'All',
    agentCode: agentCode || 'All',
    memberId: memberId || 'All',
    product: 'All',
    npaStatus: npaStatus || 'All',
    limit: '50000',
  }).toString();

  const cols = (result?.columns || []).filter((column) => !/\bcent(?:er|re)\b/i.test(column.label));
  const rows = result?.rows || [];
  const summary = result?.summary || {};

  return (
    <div className="nd-reg-page nd-loan-account-report">
      <style>{SHARED_REPORT_CSS}</style>

      {/* Top Heading & Clock */}
      <div className="nd-reg-topbar" style={{ marginBottom: 8 }}>
        <h3 className="nd-reg-heading">LOAN ACCOUNT REPORT</h3>
      </div>

      <style>{`
        .loan-account-filters {
          display:grid; grid-template-columns:repeat(5,minmax(0,1fr));
          gap:12px; padding:12px 14px; margin-bottom:14px;
        }
        .loan-account-filters > div { min-width:0; }
        .loan-filter-label { font-size:11px; font-weight:700; margin-bottom:5px; color:#173957; }
        .loan-account-filters .form-control, .loan-account-filters .nd-s2-trigger {
          width:100%; min-width:0; height:38px !important; min-height:38px !important; border-radius:7px;
        }
        @media(max-width:999px){ .loan-account-filters { grid-template-columns:repeat(3,minmax(0,1fr)); } }
        @media(max-width:600px){ .loan-account-filters { grid-template-columns:repeat(2,minmax(0,1fr)); } }
      `}</style>
      <div className="nd-rpt-card loan-account-filters">
        <div>
          <div className="loan-filter-label">TILL DATE</div>
          <input
            type="date"
            className="form-control input-sm"
            value={tillDate}
            onChange={(e) => {
              const val = e.target.value;
              setTillDate(val);
              runQuery({ tillDate: val });
            }}
          />
        </div>
        <div>
          <div className="loan-filter-label">BRANCH</div>
          <SearchableSelect
            value={branchName}
            options={branchOptions}
            placeholder="All"
            onChange={async (val) => {
              const nextB = val || 'All';
              setBranchName(nextB);
              setAgentCode('All');
              setMemberId('All');
              await fetchFilters(nextB);
              runQuery({ branchName: nextB, agentCode: 'All', memberId: 'All' });
            }}
          />
        </div>
        <div>
          <div className="loan-filter-label">EMPLOYEE</div>
          <SearchableSelect
            value={agentCode}
            options={agentOptions}
            placeholder="All"
            onChange={(val) => {
              const nextA = val || 'All';
              setAgentCode(nextA);
              runQuery({ agentCode: nextA });
            }}
          />
        </div>
        <div>
          <div className="loan-filter-label">MEMBER</div>
          <SearchableSelect
            value={memberId}
            options={memberOptions}
            placeholder="All"
            onChange={(val) => {
              const nextM = val || 'All';
              setMemberId(nextM);
              runQuery({ memberId: nextM });
            }}
          />
        </div>
        <div>
          <div className="loan-filter-label">NPA STATUS</div>
          <select
            className="form-control input-sm"
            value={npaStatus}
            onChange={(e) => {
              const nextNpa = e.target.value;
              setNpaStatus(nextNpa);
              runQuery({ npaStatus: nextNpa });
            }}
          >
            <option value="All">All</option>
            <option value="Yes">Active</option>
            <option value="No">De-Active</option>
          </select>
        </div>
      </div>

      {err && <div className="alert alert-danger" style={{ marginBottom: 12 }}>{err}</div>}

      <div className="nd-rpt-card">
        <div className="nd-rpt-card-head" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <strong style={{ color: "#fff", fontSize: 12 }}>PRINT DATE &amp; TIME : {clock}</strong>
          <div className="nd-rpt-actions">
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-excel"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/loan-account-report/export-excel?${exportParams}`, '_blank')}
            >
              Excel
            </button>
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-doc"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/loan-account-report/export-doc?${exportParams}`, '_blank')}
            >
              Doc
            </button>
            <button
              type="button"
              className="nd-rpt-btn nd-rpt-btn-print"
              disabled={loading || !result}
              onClick={() => window.open(`/api/reports/data/loan-account-report/print-pdf?${exportParams}`, '_blank', 'width=1100,height=720,resizable=yes')}
            >
              Print
            </button>
          </div>
        </div>

        <div className="nd-rpt-card-body">
          <div className="nd-rpt-grid-wrap nd-loan-account-fit">
            <table className="nd-rpt-grid">
              <thead>
                <tr>
                  <th scope="col">SNO.</th>
                  {cols.map((c) => (
                    <th scope="col" key={c.key} className={NUM_KEYS.has(c.key) ? 'nd-rpt-num' : ''}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={cols.length + 1} style={{ textAlign: 'center', padding: 18 }}>
                      Calculating Loan Account Balances...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={cols.length + 1} style={{ textAlign: 'center', padding: 18 }}>
                      NO RECORD FOUND
                    </td>
                  </tr>
                ) : (
                  rows.map((r, idx) => (
                    <tr key={`${r.loan_id}-${idx}`}>
                      <td data-column="Sno.">{idx + 1}</td>
                      {cols.map((c) => (
                        <td key={c.key} data-column={c.label} className={NUM_KEYS.has(c.key) ? 'nd-rpt-num' : ''}>
                          {r[c.key] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
              {rows.length > 0 && Object.keys(summary).length > 0 && (
                <tfoot>
                  <tr>
                    <td className="nd-loan-account-total">TOTAL</td>
                    {cols.map((c) => (
                      <td key={c.key} data-column={c.label} className={NUM_KEYS.has(c.key) ? 'nd-rpt-num' : ''}>
                        {c.key === 'loan_id' ? 'TOTAL :' : (summary[c.key] !== undefined ? summary[c.key] : '')}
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
