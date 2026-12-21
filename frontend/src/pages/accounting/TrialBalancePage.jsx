import useAutoRead from '../../api/useAutoRead';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function TrialBalancePage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const nav = useNavigate();
  const today = new Date().toISOString().slice(0, 10);
  const [init, setInit] = useState(null);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [groupCode, setGroupCode] = useState('All');
  const [data, setData] = useState({ rows: [], totals: {} });
  const [status, setStatus] = useState({ type: '', message: '' });

  const runSearch = useAutoRead(
    init ? `/api/accounting/trial-balance?fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}&branchId=${encodeURIComponent(branchId)}&groupCode=${encodeURIComponent(groupCode)}` : null,
    setData,
    setStatus,
    () => { setData({ rows: [], totals: {} }); },
  );

  useEffect(() => {
    apiFetch('/api/accounting/init')
      .then((ini) => {
        setInit(ini);
        const initB = pickInitialBranchId(user, ini.branches || []);
        setBranchId(initB);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [user]);

  const t = data.totals || {};

  return (
    <div>
      <PageHeader title="Trial Balance" subtitle="Accounts / Trial Balance" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-body">
          <div className="row">
            <div className="col-md-2 form-group"><label>From Date</label><input type="date" className="form-control input-sm" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></div>
            <div className="col-md-2 form-group"><label>To Date</label><input type="date" className="form-control input-sm" value={toDate} onChange={(e) => setToDate(e.target.value)} /></div>
            <div className="col-md-3 form-group">
              <label>Branch</label>
              <select className="form-control input-sm" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {isAdmin && <option value="All">All Branches</option>}
                {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
              </select>
            </div>
            <div className="col-md-3 form-group">
              <label>Account Group</label>
              <select className="form-control input-sm" value={groupCode} onChange={(e) => setGroupCode(e.target.value)}>
                <option value="All">All Groups</option>
                {(init?.groups || []).map((g) => <option key={g.group_code} value={g.group_code}>{g.group_name}</option>)}
              </select>
            </div>
            <div className="col-md-2 form-group" style={{ paddingTop: 20 }}>
              <button className="btn btn-primary btn-sm" onClick={() => runSearch()}>Search</button>{' '}
              <button className="btn btn-default btn-sm" onClick={() => window.print()}>Print</button>
            </div>
          </div>
        </div>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Trial Balance ({(data.rows || []).length} Ledgers)</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Code</th>
                <th>Account Name</th>
                <th>Group</th>
                <th>Branch</th>
                <th>Op. Dr</th>
                <th>Op. Cr</th>
                <th>Period Dr</th>
                <th>Period Cr</th>
                <th>Closing Dr</th>
                <th>Closing Cr</th>
              </tr>
            </thead>
            <tbody>
              {(data.rows || []).map((r, i) => (
                <tr key={i}>
                  <td>{r.account_code}</td>
                  <td>
                    <a href="#ledger" onClick={(e) => { e.preventDefault(); nav(`/ledger-new-report?branchId=${r.branchId}&accountCode=${r.account_code}&fromDate=${fromDate}&toDate=${toDate}`); }}>
                      {r.account_name}
                    </a>
                  </td>
                  <td>{r.group_name}</td>
                  <td>{r.branchId}</td>
                  <td>{r.openingDr}</td>
                  <td>{r.openingCr}</td>
                  <td>{r.periodDr}</td>
                  <td>{r.periodCr}</td>
                  <td>{r.closingDr}</td>
                  <td>{r.closingCr}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ fontWeight: 'bold', background: '#f5f5f5' }}>
                <td colSpan={4}>Total</td>
                <td>{t.openingDr}</td>
                <td>{t.openingCr}</td>
                <td>{t.periodDr}</td>
                <td>{t.periodCr}</td>
                <td>{t.closingDr}</td>
                <td>{t.closingCr}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
