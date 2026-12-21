import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function FeesMasterPage() {
  const [regFeeInput, setRegFeeInput] = useState('');
  const [agentFeeInput, setAgentFeeInput] = useState('');
  const [shareFeeInput, setShareFeeInput] = useState('');
  const [shareInclusive, setShareInclusive] = useState(false);

  const [data, setData] = useState({ regFees: [], agentFees: [], shareFees: [] });
  const [rights, setRights] = useState({});
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/fees');
    setData({ regFees: res.regFees || [], agentFees: res.agentFees || [], shareFees: res.shareFees || [] });
    setRights(res.rights || {});
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  async function saveFee(kind, value, inclusive = false) {
    if (value === '' || value === null) {
      setStatus({ type: 'warning', text: '*Please Fill fee amount' });
      return;
    }
    try {
      const res = await apiFetch('/api/masters/fees', {
        method: 'POST',
        body: JSON.stringify({ kind, value, inclusive }),
      });
      setStatus({ type: 'success', text: res.message });
      if (kind === 'reg') setRegFeeInput('');
      if (kind === 'agent') setAgentFeeInput('');
      if (kind === 'share') setShareFeeInput('');
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  async function deleteFee(kind, value) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch('/api/masters/fees', {
        method: 'DELETE',
        body: JSON.stringify({ kind, value }),
      });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Fees Master" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />

      <div className="row">
        <div className="col-md-4">
          <RapidoPanel title="Member Reg. Fee" bodyClass="panel-body padding-15" onRefresh={loadData}>
            <div className="input-group" style={{ marginBottom: '10px' }}>
              <input type="number" step="0.01" className="form-control" placeholder="Enter Reg Fees" value={regFeeInput} onChange={(e) => setRegFeeInput(e.target.value)} />
              <span className="input-group-btn">
                <button type="button" className="btn btn-info" disabled={rights.addRecord === false} onClick={() => saveFee('reg', regFeeInput)}>Save</button>
              </span>
            </div>
            <table className="table table-bordered table-condensed">
              <thead><tr><th>Reg Fees</th><th>Edit</th><th>Delete</th></tr></thead>
              <tbody>
                {data.regFees.map((r) => (
                  <tr key={r.RegFees}>
                    <td>{r.RegFees}</td>
                    <td><button type="button" onClick={() => setRegFeeInput(String(r.RegFees))} style={{ border: 'none', background: 'transparent' }}><img src="/img/edit.png" alt="Edit" /></button></td>
                    <td><button type="button" onClick={() => deleteFee('reg', r.RegFees)} style={{ border: 'none', background: 'transparent' }}><img src="/img/delete.png" alt="Delete" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </RapidoPanel>
        </div>

        <div className="col-md-4">
          <RapidoPanel title="Employee / Agent Fee" bodyClass="panel-body padding-15" onRefresh={loadData}>
            <div className="input-group" style={{ marginBottom: '10px' }}>
              <input type="number" step="0.01" className="form-control" placeholder="Enter Agent Fees" value={agentFeeInput} onChange={(e) => setAgentFeeInput(e.target.value)} />
              <span className="input-group-btn">
                <button type="button" className="btn btn-info" disabled={rights.addRecord === false} onClick={() => saveFee('agent', agentFeeInput)}>Save</button>
              </span>
            </div>
            <table className="table table-bordered table-condensed">
              <thead><tr><th>Agent Fees</th><th>Edit</th><th>Delete</th></tr></thead>
              <tbody>
                {data.agentFees.map((r) => (
                  <tr key={r.AgentFees}>
                    <td>{r.AgentFees}</td>
                    <td><button type="button" onClick={() => setAgentFeeInput(String(r.AgentFees))} style={{ border: 'none', background: 'transparent' }}><img src="/img/edit.png" alt="Edit" /></button></td>
                    <td><button type="button" onClick={() => deleteFee('agent', r.AgentFees)} style={{ border: 'none', background: 'transparent' }}><img src="/img/delete.png" alt="Delete" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </RapidoPanel>
        </div>

        <div className="col-md-4">
          <RapidoPanel title="Share Fee" bodyClass="panel-body padding-15" onRefresh={loadData}>
            <div className="form-group">
              <input type="number" step="0.01" className="form-control" placeholder="Enter Per Share Amount" value={shareFeeInput} onChange={(e) => setShareFeeInput(e.target.value)} />
            </div>
            <div className="checkbox">
              <label><input type="checkbox" checked={shareInclusive} onChange={(e) => setShareInclusive(e.target.checked)} /> Inclusive</label>
            </div>
            <button type="button" className="btn btn-info btn-sm" style={{ marginBottom: '10px' }} disabled={rights.addRecord === false} onClick={() => saveFee('share', shareFeeInput, shareInclusive)}>Save Changes</button>
            <table className="table table-bordered table-condensed">
              <thead><tr><th>Share Fees</th><th>Inclusive</th><th>Edit</th><th>Delete</th></tr></thead>
              <tbody>
                {data.shareFees.map((r) => (
                  <tr key={r.ShareFees}>
                    <td>{r.ShareFees}</td>
                    <td>{Number(r.Inclusive) === 1 ? 'Yes' : 'No'}</td>
                    <td><button type="button" onClick={() => { setShareFeeInput(String(r.ShareFees)); setShareInclusive(Number(r.Inclusive) === 1); }} style={{ border: 'none', background: 'transparent' }}><img src="/img/edit.png" alt="Edit" /></button></td>
                    <td><button type="button" onClick={() => deleteFee('share', r.ShareFees)} style={{ border: 'none', background: 'transparent' }}><img src="/img/delete.png" alt="Delete" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </RapidoPanel>
        </div>
      </div>
    </div>
  );
}
