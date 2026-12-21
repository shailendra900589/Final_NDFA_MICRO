import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function AccountingListPage({ mode = 'groups' }) {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const isGroups = mode === 'groups';
  const [init, setInit] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [groupCode, setGroupCode] = useState('All');
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState({ type: '', message: '' });

  async function load(b = branchId, g = groupCode) {
    if (isGroups) {
      const res = await apiFetch('/api/accounting/groups');
      setRows(res.rows || []);
    } else {
      const res = await apiFetch(`/api/accounting/heads?branchId=${encodeURIComponent(b)}&groupCode=${encodeURIComponent(g)}`);
      setRows(res.rows || []);
    }
  }

  useEffect(() => {
    apiFetch('/api/accounting/init')
      .then((ini) => {
        setInit(ini);
        const initB = pickInitialBranchId(user, ini.branches || []);
        setBranchId(initB);
        return load(initB, 'All');
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [mode, user]);

  return (
    <div>
      <PageHeader
        title={isGroups ? 'List of Account Groups' : 'List of Account Heads'}
        subtitle={isGroups ? 'Accounts / Group Report' : 'Accounts / Account Head Report'}
      />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <h4 className="panel-title">{isGroups ? `Account Groups (${rows.length})` : `Account Heads (${rows.length})`}</h4>
          <div style={{ display: 'flex', gap: 6 }}>
            {!isGroups && (
              <>
                <select className="form-control input-sm" value={branchId} onChange={(e) => { setBranchId(e.target.value); load(e.target.value, groupCode); }}>
                  {isAdmin && <option value="All">All Branches</option>}
                  {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
                <select className="form-control input-sm" value={groupCode} onChange={(e) => { setGroupCode(e.target.value); load(branchId, e.target.value); }}>
                  <option value="All">All Groups</option>
                  {(init?.groups || []).map((g) => <option key={g.group_code} value={g.group_code}>{g.group_name}</option>)}
                </select>
              </>
            )}
            <button type="button" className="btn btn-default btn-sm" onClick={() => window.print()}>Print</button>
          </div>
        </div>
        <div className="panel-body table-responsive">
          {isGroups ? (
            <table className="table table-bordered table-striped table-condensed">
              <thead><tr><th>Code</th><th>Group Name</th><th>Close To</th><th>Personal A/c</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.group_code}><td>{r.group_code}</td><td>{r.group_name}</td><td>{r.close_to}</td><td>{r.personal_acount ? 'Yes' : 'No'}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="table table-bordered table-striped table-condensed">
              <thead><tr><th>Code</th><th>Account Name</th><th>Group</th><th>Branch</th><th>Opening Balance</th><th>Type</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.entryid}><td>{r.account_code}</td><td>{r.account_name}</td><td>{r.group_name}</td><td>{r.BranchName || r.Branch}</td><td>{r.opening_amt}</td><td>{r.opening_type}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
