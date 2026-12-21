import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function AddBranchPage() {
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [address, setAddress] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [isEdit, setIsEdit] = useState(false);
  const [oldBranchName, setOldBranchName] = useState('');
  const [existingBranchId, setExistingBranchId] = useState('');
  const [users, setUsers] = useState([]);
  const [rows, setRows] = useState([]);
  const [rights, setRights] = useState({});
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/branches');
    setUsers(res.users || []);
    setRows(res.rows || []);
    setRights(res.rights || {});
    if (res.serverTime) setServerTime(res.serverTime);
    if (!isEdit) setBranchCode(res.nextBranchCode || '');
  }, [isEdit]);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  function toggleUser(uCode) {
    const k = String(uCode);
    setSelectedUserIds((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!branchName.trim() || !address.trim()) {
      setStatus({ type: 'warning', text: '* Please Fill Branch Name and Address' });
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const res = await apiFetch('/api/masters/branches', {
        method: 'POST',
        body: JSON.stringify({
          branchCode,
          branchName,
          address,
          selectedUserIds,
          isEdit,
          oldBranchName,
          existingBranchId,
        }),
      });
      setStatus({ type: 'success', text: res.message });
      setBranchName('');
      setAddress('');
      setSelectedUserIds([]);
      setIsEdit(false);
      setOldBranchName('');
      setExistingBranchId('');
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleEdit(bCode) {
    try {
      const res = await apiFetch(`/api/masters/branches/${encodeURIComponent(bCode)}`);
      const d = res.detail;
      setBranchCode(d.branchCode);
      setBranchName(d.branchName);
      setAddress(d.address);
      setSelectedUserIds(d.selectedUserIds || []);
      setOldBranchName(d.branchName);
      setExistingBranchId(d.branchId);
      setIsEdit(true);
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  async function handleDelete(bCode) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch(`/api/masters/branches/${encodeURIComponent(bCode)}`, { method: 'DELETE' });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Branch Master" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />
      <div className="row">
        <div className="col-md-12 col-lg-6 col-sm-12">
          <RapidoPanel title="Branch Details" bodyClass="panel-body no-padding partition-green" onRefresh={loadData}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <form onSubmit={handleSave} className="form-horizontal">
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Branch Code</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={branchCode} readOnly />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Branch Name *</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={branchName} onChange={(e) => setBranchName(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Address *</label>
                      <div className="col-sm-8">
                        <textarea className="form-control" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Assign Users</label>
                      <div className="col-sm-8" style={{ maxHeight: '200px', overflowY: 'auto', border: '1px solid #ddd', padding: '8px', textTransform: 'none' }}>
                        {users.map((u) => (
                          <div key={u.user_code} className="checkbox" style={{ marginTop: 0, marginBottom: '4px' }}>
                            <label>
                              <input
                                type="checkbox"
                                checked={selectedUserIds.includes(String(u.user_code))}
                                onChange={() => toggleUser(u.user_code)}
                              />
                              {u.userss}
                            </label>
                          </div>
                        ))}
                      </div>
                    </div>
                    <hr />
                    {isEdit && (
                      <button
                        type="button"
                        className="btn btn-default pull-left"
                        onClick={() => {
                          setIsEdit(false);
                          setBranchName('');
                          setAddress('');
                          setSelectedUserIds([]);
                          loadData();
                        }}
                      >
                        Cancel
                      </button>
                    )}
                    <button type="submit" disabled={saving || rights.addRecord === false} className="btn btn-info pull-right">
                      {saving ? 'Saving...' : isEdit ? 'Update' : 'Save'}
                    </button>
                    <div className="clearfix"></div>
                  </form>
                </div>
              </div>
            </div>
          </RapidoPanel>
        </div>

        <div className="col-md-12 col-lg-6 col-sm-12">
          <RapidoPanel title="Branch List" bodyClass="panel-body no-padding partition-green" onRefresh={loadData}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <div className="table-responsive">
                    <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                          <th>Branch Code</th>
                          <th>Branch Name</th>
                          {rights.modifyRecord !== false && <th>Edit</th>}
                          {rights.deleteRecord !== false && <th>Delete</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 ? (
                          <tr><td colSpan={4}>No records Found</td></tr>
                        ) : (
                          rows.map((r) => (
                            <tr key={`${r.Branch_code}-${r.Branch}`}>
                              <td>{r.Branch_code}</td>
                              <td>{r.Branch}</td>
                              {rights.modifyRecord !== false && (
                                <td>
                                  <button type="button" onClick={() => handleEdit(r.Branch_code)} style={{ border: 'none', background: 'transparent' }}>
                                    <img src="/img/edit.png" alt="Edit" />
                                  </button>
                                </td>
                              )}
                              {rights.deleteRecord !== false && (
                                <td>
                                  <button type="button" onClick={() => handleDelete(r.Branch_code)} style={{ border: 'none', background: 'transparent' }}>
                                    <img src="/img/delete.png" alt="Delete" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </RapidoPanel>
        </div>
      </div>
    </div>
  );
}
