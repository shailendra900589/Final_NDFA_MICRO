import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function BackDateEntriesPage() {
  const [users, setUsers] = useState([]);
  const [userDraftDays, setUserDraftDays] = useState({});
  const [userSearch, setUserSearch] = useState('');
  const [branches, setBranches] = useState([]);
  const [checkedBranches, setCheckedBranches] = useState({});
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState({});
  const [fixDate, setFixDate] = useState('');
  const [checkDays, setCheckDays] = useState('');
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [busyKey, setBusyKey] = useState('');

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/back-date');
    const uList = res.users || [];
    const bList = res.branches || [];
    setUsers(uList);
    const nextDraft = {};
    for (const u of uList) {
      nextDraft[String(u.user_code)] = String(u.BackDays ?? 0);
    }
    setUserDraftDays(nextDraft);

    setBranches(bList);
    const nextBranches = {};
    for (const b of bList) {
      if (Number(b.IsEnable || 0) === 1) {
        nextBranches[String(b.Branch_code)] = true;
      }
    }
    setCheckedBranches(nextBranches);

    setRows(res.rows || []);
    setSelected({});
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        String(u.username || '').toLowerCase().includes(q)
        || String(u.user_code || '').toLowerCase().includes(q)
        || String(u.AssignedBranches || '').toLowerCase().includes(q)
        || String(u.group_name || '').toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  async function handleSaveUserDays(u) {
    const code = String(u.user_code);
    const rawVal = userDraftDays[code] ?? '0';
    setBusyKey(`u_save_${code}`);
    try {
      const res = await apiFetch('/api/masters/back-date/user/save', {
        method: 'POST',
        body: JSON.stringify({ userCode: code, backDays: Number(rawVal) }),
      });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setBusyKey('');
    }
  }

  async function handleRemoveUserDays(u) {
    const code = String(u.user_code);
    if (Number(u.BackDays || 0) <= 0) {
      setStatus({ type: 'info', text: `Back Date already Disabled for "${u.username}".` });
      return;
    }
    if (!window.confirm(`Remove back date permission for "${u.username}"?`)) return;
    setBusyKey(`u_rem_${code}`);
    try {
      const res = await apiFetch('/api/masters/back-date/user/remove', {
        method: 'POST',
        body: JSON.stringify({ userCode: code }),
      });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setBusyKey('');
    }
  }

  async function handleSaveBranches() {
    const branchCodes = branches
      .filter((b) => checkedBranches[String(b.Branch_code)])
      .map((b) => String(b.Branch_code));
    setBusyKey('save_branches');
    try {
      const res = await apiFetch('/api/masters/back-date/branches', {
        method: 'POST',
        body: JSON.stringify({ branchCodes }),
      });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setBusyKey('');
    }
  }

  function rowKey(r) {
    return `${r.Branch_code}::${r.UserId}`;
  }

  function toggleAll(checked) {
    if (!checked) {
      setSelected({});
      return;
    }
    const next = {};
    for (const r of rows) {
      if (Number(r.BackDate || 0) !== 1) next[rowKey(r)] = true;
    }
    setSelected(next);
  }

  async function handleEnable(e) {
    e.preventDefault();
    const items = rows
      .filter((r) => selected[rowKey(r)])
      .map((r) => ({ userId: r.UserId, branchCode: r.Branch_code }));
    if (!items.length) {
      setStatus({ type: 'warning', text: 'Please select at least one branch/user row.' });
      return;
    }
    try {
      const res = await apiFetch('/api/masters/back-date/enable', {
        method: 'POST',
        body: JSON.stringify({ items, fixDate: fixDate || null, checkDays }),
      });
      setStatus({ type: 'success', text: res.message });
      setFixDate('');
      setCheckDays('');
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  async function handleDisable(r) {
    if (!window.confirm('Disable Back Date for this user/branch?')) return;
    try {
      const res = await apiFetch('/api/masters/back-date/disable', {
        method: 'POST',
        body: JSON.stringify({ userId: r.UserId, branchCode: r.Branch_code }),
      });
      setStatus({ type: 'info', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Back Date Entries" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />

      {/* Section 1: User Back Date Permissions (matches User Back Date Permissions mockup + user_administration.BackDays) */}
      <RapidoPanel title="User Back Date Permissions" bodyClass="panel-body padding-15" onRefresh={loadData}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: '#4b5563' }}>
            Configure <strong>Back Days Eligible</strong> per user (controls Recovery, EMI Collection, Extra Amount, and Disbursement back-date access).
          </div>
          <input
            type="text"
            className="form-control input-sm"
            style={{ width: 230 }}
            placeholder="Search User Id / Branch..."
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
          />
        </div>

        <div className="table-responsive">
          <table className="table table-bordered table-condensed" style={{ textTransform: 'none', marginBottom: 0 }}>
            <thead>
              <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                <th style={{ width: 70, textAlign: 'center' }}>S.No</th>
                <th>User Id</th>
                <th style={{ width: 260 }}>Back Days Eligible</th>
                <th style={{ width: 190, textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((u, idx) => {
                const code = String(u.user_code);
                const isAdminRole = String(u.Role_Id) === '1' || String(u.group_name) === 'Administrator';
                const currentDays = Number(u.BackDays || 0);
                return (
                  <tr key={code}>
                    <td style={{ textAlign: 'center', verticalAlign: 'middle' }}>{idx + 1}</td>
                    <td style={{ verticalAlign: 'middle' }}>
                      <div style={{ fontWeight: 700, color: '#1e3a8a' }}>
                        {u.username}
                        <span
                          className={`label ${isAdminRole ? 'label-info' : 'label-default'}`}
                          style={{ marginLeft: 8, fontSize: 10 }}
                        >
                          {u.group_name || 'User'}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>
                        Code: {code}
                        {u.AssignedBranches ? ` · Branch: ${u.AssignedBranches}` : ''}
                        
                      </div>
                    </td>
                    <td style={{ verticalAlign: 'middle' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="number"
                          min="0"
                          max="3650"
                          className="form-control input-sm"
                          style={{ width: 100 }}
                          value={userDraftDays[code] ?? '0'}
                          onChange={(e) => setUserDraftDays((p) => ({ ...p, [code]: e.target.value }))}
                        />
                        <span
                          className={`label ${currentDays > 0 ? 'label-success' : 'label-warning'}`}
                          style={{ fontSize: 11 }}
                        >
                          {currentDays > 0 ? `${currentDays} Day${currentDays === 1 ? '' : 's'}` : 'Today only'}
                        </span>
                      </div>
                      {u.BackAccessDate && (
                        <div style={{ fontSize: 10.5, color: '#6b7280', marginTop: 3 }}>
                          From: {u.BackAccessDate}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'center', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        className="btn btn-xs btn-primary"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleSaveUserDays(u)}
                        style={{ marginRight: 6, minWidth: 64 }}
                      >
                        {busyKey === `u_save_${code}` ? 'Saving...' : 'Save'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        disabled={Boolean(busyKey) || currentDays <= 0}
                        onClick={() => handleRemoveUserDays(u)}
                        style={{ minWidth: 64 }}
                      >
                        {busyKey === `u_rem_${code}` ? '...' : 'Remove'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!filteredUsers.length && (
                <tr>
                  <td colSpan={4} className="text-center" style={{ padding: 14, color: '#666' }}>
                    No matching users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </RapidoPanel>

      {/* Section 2: Branch Back Date Access (backdatebranches table matching .NET BackDateEntries.aspx) */}
      <RapidoPanel title="Branch Back Date Access (Enable / Close Branches)" bodyClass="panel-body padding-15" onRefresh={loadData}>
        <div className="alert alert-warning" style={{ marginBottom: 12, padding: '8px 12px', fontSize: 12 }}>
          <span className="label label-warning" style={{ marginRight: 8 }}>NOTE!</span>
          Checked branches allow Back Date Entry for authorized users. Uncheck a branch and click <strong>Save Branches</strong> to close Back Date Entries for that branch.
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          {branches.map((b) => {
            const bCode = String(b.Branch_code);
            return (
              <div key={bCode} className="col-sm-4 col-xs-6" style={{ marginBottom: 8 }}>
                <label style={{ fontWeight: 600, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(checkedBranches[bCode])}
                    onChange={(e) => setCheckedBranches((p) => ({ ...p, [bCode]: e.target.checked }))}
                  />
                  <span>{bCode}; {b.Branch}</span>
                </label>
              </div>
            );
          })}
        </div>
        <div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={Boolean(busyKey)}
            onClick={handleSaveBranches}
          >
            {busyKey === 'save_branches' ? 'Saving...' : 'Save Branches'}
          </button>
        </div>
      </RapidoPanel>

      {/* Section 3: Collapsible Branch-User Legacy Matrix */}
      <details style={{ marginBottom: 20, background: '#fff', border: '1px solid #d5d8dc', borderRadius: 2, padding: '10px 14px' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13, color: '#2b4a7c' }}>
          Branch-Wise User Overrides (Fix Date &amp; Legacy Branch Matrix — {rows.length} rows)
        </summary>
        <div style={{ marginTop: 12 }}>
          <form onSubmit={handleEnable} className="row" style={{ marginBottom: '12px' }}>
            <div className="col-md-3 form-group">
              <label>Fix Date</label>
              <input type="date" className="form-control" value={fixDate} onChange={(e) => setFixDate(e.target.value)} />
            </div>
            <div className="col-md-3 form-group">
              <label>Eligible Back Days</label>
              <input type="number" min="0" className="form-control" value={checkDays} onChange={(e) => setCheckDays(e.target.value)} />
            </div>
            <div className="col-md-3" style={{ paddingTop: '24px' }}>
              <button type="submit" className="btn btn-info">Save / Enable Selected</button>
            </div>
          </form>

          <div className="table-responsive">
            <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
              <thead>
                <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                  <th><input type="checkbox" onChange={(e) => toggleAll(e.target.checked)} /></th>
                  <th>SNo.</th>
                  <th>Branch Code</th>
                  <th>Branch Name</th>
                  <th>User Name</th>
                  <th>Back Date Enabled</th>
                  <th>Fix Date</th>
                  <th>Eligible Back Days</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={rowKey(r)}>
                    <td>
                      <input
                        type="checkbox"
                        checked={Boolean(selected[rowKey(r)])}
                        onChange={(e) => setSelected((p) => ({ ...p, [rowKey(r)]: e.target.checked }))}
                      />
                    </td>
                    <td>{i + 1}</td>
                    <td>{r.Branch_code}</td>
                    <td>{r.Branch}</td>
                    <td>{r.username || r.UserId}</td>
                    <td>{Number(r.BackDate || 0) === 1 ? 'Yes' : 'No'}</td>
                    <td>{r.FixDate || ''}</td>
                    <td>{r.CheckDays ?? 0}</td>
                    <td>
                      <button type="button" className="btn btn-xs btn-danger" onClick={() => handleDisable(r)}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </div>
  );
}
