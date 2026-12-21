import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function AddDesignationPage() {
  const [desRank, setDesRank] = useState('');
  const [position, setPosition] = useState('');
  const [oldPosition, setOldPosition] = useState('');
  const [rows, setRows] = useState([]);
  const [rights, setRights] = useState({});
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/designations');
    setRows(res.rows || []);
    setRights(res.rights || {});
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  async function handleSave(e) {
    e.preventDefault();
    if (!desRank || !position.trim()) {
      setStatus({ type: 'warning', text: '* Please Fill Rank and Designation Name' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/masters/designations', {
        method: 'POST',
        body: JSON.stringify({ desRank, position, oldPosition }),
      });
      setStatus({ type: 'success', text: res.message });
      setDesRank('');
      setPosition('');
      setOldPosition('');
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(rank) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch(`/api/masters/designations/${encodeURIComponent(rank)}`, { method: 'DELETE' });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Designation Master" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />
      <div className="row">
        <div className="col-md-12 col-lg-5 col-sm-12">
          <RapidoPanel title="Designation Details" bodyClass="panel-body no-padding partition-green" onRefresh={loadData}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <form onSubmit={handleSave} className="form-horizontal">
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Rank *</label>
                      <div className="col-sm-8">
                        <input type="number" className="form-control" value={desRank} onChange={(e) => setDesRank(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Designation *</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={position} onChange={(e) => setPosition(e.target.value)} />
                      </div>
                    </div>
                    <hr />
                    <button type="submit" disabled={saving || rights.addRecord === false} className="btn btn-info pull-right">
                      {saving ? 'Saving...' : oldPosition ? 'Update' : 'Save'}
                    </button>
                    <div className="clearfix"></div>
                  </form>
                </div>
              </div>
            </div>
          </RapidoPanel>
        </div>

        <div className="col-md-12 col-lg-7 col-sm-12">
          <RapidoPanel title="Designation List" bodyClass="panel-body no-padding partition-green" onRefresh={loadData}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                        <th>Rank</th>
                        <th>Designation</th>
                        {rights.modifyRecord !== false && <th>Edit</th>}
                        {rights.deleteRecord !== false && <th>Delete</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.length === 0 ? (
                        <tr><td colSpan={4}>No records Found</td></tr>
                      ) : (
                        rows.map((r) => (
                          <tr key={r.DesRank}>
                            <td>{r.DesRank}</td>
                            <td>{r.Position}</td>
                            {rights.modifyRecord !== false && (
                              <td>
                                <button type="button" onClick={() => { setDesRank(String(r.DesRank)); setPosition(r.Position); setOldPosition(r.Position); }} style={{ border: 'none', background: 'transparent' }}>
                                  <img src="/img/edit.png" alt="Edit" />
                                </button>
                              </td>
                            )}
                            {rights.deleteRecord !== false && (
                              <td>
                                <button type="button" onClick={() => handleDelete(r.DesRank)} style={{ border: 'none', background: 'transparent' }}>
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
          </RapidoPanel>
        </div>
      </div>
    </div>
  );
}
