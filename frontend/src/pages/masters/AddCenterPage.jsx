import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function AddCenterPage() {
  const [branchId, setBranchId] = useState('');
  const [centerCode, setCenterCode] = useState('');
  const [centerName, setCenterName] = useState('');
  const [address, setAddress] = useState('');
  const [meettime, setMeettime] = useState('');
  const [centerOff, setCenterOff] = useState('');
  const [centerType, setCenterType] = useState('');
  const [isEdit, setIsEdit] = useState(false);

  const [branches, setBranches] = useState([]);
  const [collectors, setCollectors] = useState([]);
  const [rows, setRows] = useState([]);
  const [rights, setRights] = useState({});
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async (selectedBId = '', keepEdit = false) => {
    const q = selectedBId ? `?branchId=${encodeURIComponent(selectedBId)}` : '';
    const res = await apiFetch(`/api/masters/centers${q}`);
    setBranches(res.branches || []);
    setCollectors(res.collectors || []);
    setRows(res.rows || []);
    setRights(res.rights || {});
    if (res.serverTime) setServerTime(res.serverTime);
    if (!keepEdit) {
      setBranchId(res.selectedBranchId || '');
      setCenterCode(res.nextCenterCode || '');
    }
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  async function handleBranchChange(val) {
    setBranchId(val);
    setIsEdit(false);
    await loadData(val, false);
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!branchId || !centerName.trim() || !meettime.trim() || !centerOff || !centerType) {
      setStatus({ type: 'warning', text: '* Please Fill all required fields (Branch, Center Name, Meet Time, Center Officer, Client Type)' });
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const res = await apiFetch('/api/masters/centers', {
        method: 'POST',
        body: JSON.stringify({ branchId, centerCode, centerName, address, meettime, centerOff, centerType, isEdit }),
      });
      setStatus({ type: 'success', text: res.message });
      setCenterName('');
      setAddress('');
      setMeettime('');
      setCenterOff('');
      setCenterType('');
      setIsEdit(false);
      await loadData(branchId, false);
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  function handleEdit(row) {
    setBranchId(row.Branch_ID || '');
    setCenterCode(row.Center_code || '');
    setCenterName(row.Center_Name || '');
    setAddress(row.Address || '');
    setMeettime(row.Meettime || '');
    setCenterOff(row.CenterOff || '');
    setCenterType(row.CenterType || '');
    setIsEdit(true);
    loadData(row.Branch_ID || '', true);
  }

  async function handleDelete(row) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch(`/api/masters/centers/${encodeURIComponent(row.Branch_ID)}/${encodeURIComponent(row.Center_code)}`, { method: 'DELETE' });
      setStatus({ type: 'success', text: res.message });
      await loadData(branchId, false);
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Center Master" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />
      <div className="row">
        <div className="col-md-12 col-lg-5 col-sm-12">
          <RapidoPanel title="Center Details" bodyClass="panel-body no-padding partition-green" onRefresh={() => loadData(branchId, isEdit)}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <form onSubmit={handleSave} className="form-horizontal">
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Branch *</label>
                      <div className="col-sm-8">
                        <select className="form-control" value={branchId} onChange={(e) => handleBranchChange(e.target.value)}>
                          {branches.map((b) => (
                            <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Center Code</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={centerCode} readOnly />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Center Name *</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={centerName} onChange={(e) => setCenterName(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Address</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={address} onChange={(e) => setAddress(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Meet Time *</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={meettime} onChange={(e) => setMeettime(e.target.value)} placeholder="e.g. 10:00 AM" />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Center Officer *</label>
                      <div className="col-sm-8">
                        <select className="form-control" value={centerOff} onChange={(e) => setCenterOff(e.target.value)}>
                          <option value="">-- Select --</option>
                          {collectors.map((c) => (
                            <option key={c.FO_ID} value={c.FO_ID}>{c.FO_ID_Name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Client Type *</label>
                      <div className="col-sm-8">
                        <select className="form-control" value={centerType} onChange={(e) => setCenterType(e.target.value)}>
                          <option value="">Select</option>
                          <option value="Group">Group</option>
                          <option value="Individual">Individual</option>
                        </select>
                      </div>
                    </div>
                    <hr />
                    {isEdit && (
                      <button type="button" className="btn btn-default pull-left" onClick={() => { setIsEdit(false); setCenterName(''); setAddress(''); setMeettime(''); loadData(branchId, false); }}>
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

        <div className="col-md-12 col-lg-7 col-sm-12">
          <RapidoPanel title="Center List" bodyClass="panel-body no-padding partition-green" onRefresh={() => loadData(branchId, isEdit)}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <div className="table-responsive" style={{ maxHeight: '450px', overflowY: 'auto' }}>
                    <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                          <th>Center Code</th>
                          <th>Center Name</th>
                          <th>Branch</th>
                          <th>Client Type</th>
                          {rights.modifyRecord !== false && <th>Edit</th>}
                          {rights.deleteRecord !== false && <th>Delete</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 ? (
                          <tr><td colSpan={6}>No records Found</td></tr>
                        ) : (
                          rows.map((r) => (
                            <tr key={`${r.Branch_ID}-${r.Center_code}`}>
                              <td>{r.Center_code}</td>
                              <td>{r.Center_Name}</td>
                              <td>{r.Branch}</td>
                              <td>{r.CenterType}</td>
                              {rights.modifyRecord !== false && (
                                <td>
                                  <button type="button" onClick={() => handleEdit(r)} style={{ border: 'none', background: 'transparent' }}>
                                    <img src="/img/edit.png" alt="Edit" />
                                  </button>
                                </td>
                              )}
                              {rights.deleteRecord !== false && (
                                <td>
                                  <button type="button" onClick={() => handleDelete(r)} style={{ border: 'none', background: 'transparent' }}>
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
