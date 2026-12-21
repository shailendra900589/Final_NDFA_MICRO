import useAutoRead from '../../api/useAutoRead';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function BalanceSheetPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const today = new Date().toISOString().slice(0, 10);
  const [init, setInit] = useState(null);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [data, setData] = useState({ liabilities: [], assets: [], totalLiabilities: '0.00', totalAssets: '0.00' });
  const [status, setStatus] = useState({ type: '', message: '' });

  const runSearch = useAutoRead(
    init ? `/api/accounting/balance-sheet?fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}&branchId=${encodeURIComponent(branchId)}` : null,
    setData,
    setStatus,
    () => { setData({ liabilities: [], assets: [], totalLiabilities: '0.00', totalAssets: '0.00' }); },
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

  return (
    <div>
      <PageHeader title="Balance Sheet" subtitle="Accounts / Balance Sheet" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-body">
          <div className="row">
            <div className="col-md-2 form-group"><label>From Date</label><input type="date" className="form-control input-sm" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></div>
            <div className="col-md-2 form-group"><label>To Date</label><input type="date" className="form-control input-sm" value={toDate} onChange={(e) => setToDate(e.target.value)} /></div>
            <div className="col-md-4 form-group">
              <label>Branch</label>
              <select className="form-control input-sm" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {isAdmin && <option value="All">All Branches</option>}
                {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
              </select>
            </div>
            <div className="col-md-3 form-group" style={{ paddingTop: 20 }}>
              <button className="btn btn-primary btn-sm" onClick={() => runSearch()}>Search</button>{' '}
              <button className="btn btn-default btn-sm" onClick={() => window.print()}>Print</button>
            </div>
          </div>
        </div>
      </div>

      <div className="row">
        <div className="col-md-6">
          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Liabilities — Total: Rs. {data.totalLiabilities}</h4></div>
            <div className="panel-body table-responsive">
              <table className="table table-bordered table-condensed">
                <thead><tr><th>Particulars</th><th className="text-right">Amount</th></tr></thead>
                <tbody>
                  {(data.liabilities || []).map((r, i) => (
                    <tr key={i}><td>{r.particular}</td><td className="text-right">{r.amount}</td></tr>
                  ))}
                  {!data.liabilities?.length && <tr><td colSpan={2} className="text-center">No liabilities.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div className="col-md-6">
          <div className="panel panel-default">
            <div className="panel-heading"><h4 className="panel-title">Assets — Total: Rs. {data.totalAssets}</h4></div>
            <div className="panel-body table-responsive">
              <table className="table table-bordered table-condensed">
                <thead><tr><th>Particulars</th><th className="text-right">Amount</th></tr></thead>
                <tbody>
                  {(data.assets || []).map((r, i) => (
                    <tr key={i}><td>{r.particular}</td><td className="text-right">{r.amount}</td></tr>
                  ))}
                  {!data.assets?.length && <tr><td colSpan={2} className="text-center">No assets.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
