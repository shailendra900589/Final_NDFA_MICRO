import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function CompanyDetPage() {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [webcontact, setWebcontact] = useState('');
  const [rows, setRows] = useState([]);
  const [rights, setRights] = useState({});
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/company');
    setRows(res.rows || []);
    setRights(res.rights || {});
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  async function handleSave(e) {
    e.preventDefault();
    if (!name.trim()) {
      setStatus({ type: 'warning', text: '* Please Fill Company Name' });
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const res = await apiFetch('/api/masters/company', {
        method: 'POST',
        body: JSON.stringify({ name, address, webcontact }),
      });
      setStatus({ type: 'success', text: res.message });
      setName('');
      setAddress('');
      setWebcontact('');
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch('/api/masters/company', { method: 'DELETE' });
      setStatus({ type: 'success', text: res.message });
      setName('');
      setAddress('');
      setWebcontact('');
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Company Profile" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />
      <div className="row">
        <div className="col-md-12 col-lg-5 col-sm-12">
          <RapidoPanel title="Company Details" bodyClass="panel-body no-padding partition-green" onRefresh={loadData}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <form onSubmit={handleSave} className="form-horizontal">
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Company Name *</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={name} onChange={(e) => setName(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Address</label>
                      <div className="col-sm-8">
                        <textarea className="form-control" rows={3} value={address} onChange={(e) => setAddress(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Website / Contact</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={webcontact} onChange={(e) => setWebcontact(e.target.value)} />
                      </div>
                    </div>
                    <hr />
                    <button type="submit" disabled={saving || rights.addRecord === false} className="btn btn-info pull-right">
                      {saving ? 'Saving...' : 'Save'}
                    </button>
                    <div className="clearfix"></div>
                  </form>
                </div>
              </div>
            </div>
          </RapidoPanel>
        </div>

        <div className="col-md-12 col-lg-7 col-sm-12">
          <RapidoPanel title="Company Details List" bodyClass="panel-body no-padding partition-green" onRefresh={loadData}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <div className="table-responsive">
                    <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                          <th>Name</th>
                          <th>Address</th>
                          <th>Webcontact</th>
                          {rights.modifyRecord !== false && <th>Edit</th>}
                          {rights.deleteRecord !== false && <th>Delete</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 ? (
                          <tr><td colSpan={5}>No records Found</td></tr>
                        ) : (
                          rows.map((r) => (
                            <tr key={r.Name}>
                              <td>{r.Name}</td>
                              <td>{r.Address}</td>
                              <td>{r.Webcontact}</td>
                              {rights.modifyRecord !== false && (
                                <td>
                                  <button type="button" onClick={() => { setName(r.Name); setAddress(r.Address || ''); setWebcontact(r.Webcontact || ''); }} style={{ border: 'none', background: 'transparent' }}>
                                    <img src="/img/edit.png" alt="Edit" />
                                  </button>
                                </td>
                              )}
                              {rights.deleteRecord !== false && (
                                <td>
                                  <button type="button" onClick={handleDelete} style={{ border: 'none', background: 'transparent' }}>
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
