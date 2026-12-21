import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function OtherMasterPage() {
  const [inputs, setInputs] = useState({ purpose: '', reason: '', identity: '', relation: '' });
  const [data, setData] = useState({ purposes: [], reasons: [], identities: [], relations: [] });
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/others');
    setData({
      purposes: res.purposes || [],
      reasons: res.reasons || [],
      identities: res.identities || [],
      relations: res.relations || [],
    });
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  async function handleSave(kind) {
    const value = inputs[kind];
    if (!String(value || '').trim()) {
      setStatus({ type: 'warning', text: '*Please Fill value' });
      return;
    }
    try {
      const res = await apiFetch('/api/masters/others', {
        method: 'POST',
        body: JSON.stringify({ kind, value }),
      });
      setStatus({ type: 'success', text: res.message });
      setInputs((p) => ({ ...p, [kind]: '' }));
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  async function handleDelete(kind, value) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch('/api/masters/others', {
        method: 'DELETE',
        body: JSON.stringify({ kind, value }),
      });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  const sections = [
    { key: 'purpose', title: 'Purpose Master', placeholder: 'Enter Purpose', rows: data.purposes.map((r) => r.Purpose) },
    { key: 'reason', title: 'Disapprove Reason Master', placeholder: 'Enter Reason', rows: data.reasons.map((r) => r.Reason) },
    { key: 'identity', title: 'Identity Proof Master', placeholder: 'Enter Identity', rows: data.identities.map((r) => r.Identity_Pr) },
    { key: 'relation', title: 'Relation Master', placeholder: 'Enter Relation', rows: data.relations.map((r) => r.Relation) },
  ];

  return (
    <div className="container">
      <PageHeader title="Miscellaneous Master" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />
      <div className="row">
        {sections.map((sec) => (
          <div className="col-md-6" key={sec.key}>
            <RapidoPanel title={sec.title} bodyClass="panel-body padding-15" onRefresh={loadData}>
              <div className="input-group" style={{ marginBottom: '10px' }}>
                <input
                  className="form-control"
                  placeholder={sec.placeholder}
                  value={inputs[sec.key]}
                  onChange={(e) => setInputs((p) => ({ ...p, [sec.key]: e.target.value }))}
                />
                <span className="input-group-btn">
                  <button type="button" className="btn btn-info" onClick={() => handleSave(sec.key)}>Save Changes</button>
                </span>
              </div>
              <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
                <thead><tr><th>Value</th><th style={{ width: '60px' }}>Edit</th><th style={{ width: '60px' }}>Delete</th></tr></thead>
                <tbody>
                  {sec.rows.length === 0 ? (
                    <tr><td colSpan={3}>No records Found</td></tr>
                  ) : (
                    sec.rows.map((val) => (
                      <tr key={val}>
                        <td>{val}</td>
                        <td><button type="button" onClick={() => setInputs((p) => ({ ...p, [sec.key]: val }))} style={{ border: 'none', background: 'transparent' }}><img src="/img/edit.png" alt="Edit" /></button></td>
                        <td><button type="button" onClick={() => handleDelete(sec.key, val)} style={{ border: 'none', background: 'transparent' }}><img src="/img/delete.png" alt="Delete" /></button></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </RapidoPanel>
          </div>
        ))}
      </div>
    </div>
  );
}
