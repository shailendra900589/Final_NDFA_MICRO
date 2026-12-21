import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function HrmSalaryMasterPage({ mode = 'master' }) {
  const [init, setInit] = useState(null);
  const [headName, setHeadName] = useState('');
  const [amount, setAmount] = useState('0');
  const [type, setType] = useState('Addition');
  const [deducName, setDeducName] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadAll() {
    const ini = await apiFetch('/api/hrm/init');
    setInit(ini);
  }

  useEffect(() => {
    loadAll().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [mode]);

  async function saveSalaryHead(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/hrm/salary-heads', { method: 'POST', body: JSON.stringify({ headName, amount, type }) });
      setStatus({ type: 'success', message: res.message });
      setHeadName('');
      setAmount('0');
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function saveDeducHead(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/hrm/deduction-heads', { method: 'POST', body: JSON.stringify({ deduc: deducName }) });
      setStatus({ type: 'success', message: res.message });
      setDeducName('');
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader
        title={mode === 'deduction' ? 'Salary Deduction Head Master' : 'Salary Master & Addition/Deduction Heads'}
        subtitle="HRM / Salary Configuration"
      />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      {mode === 'deduction' ? (
        <div className="panel panel-default">
          <div className="panel-heading"><h4 className="panel-title">Deduction Heads ({(init?.deducHeads || []).length})</h4></div>
          <div className="panel-body">
            <form onSubmit={saveDeducHead} style={{ display: 'flex', gap: 8, marginBottom: 15, maxWidth: 480 }}>
              <input className="form-control input-sm" placeholder="Deduction Head Name..." value={deducName} onChange={(e) => setDeducName(e.target.value)} required />
              <button type="submit" className="btn btn-primary btn-sm">Save</button>
            </form>
            <table className="table table-bordered table-condensed">
              <thead><tr><th>Deduction Head Name</th><th>Action</th></tr></thead>
              <tbody>
                {(init?.deducHeads || []).map((d) => (
                  <tr key={d.deduc}>
                    <td>{d.deduc}</td>
                    <td>
                      <button className="btn btn-xs btn-danger" onClick={async () => { await apiFetch(`/api/hrm/deduction-heads/${encodeURIComponent(d.deduc)}`, { method: 'DELETE' }); await loadAll(); }}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="panel panel-default">
          <div className="panel-heading"><h4 className="panel-title">Salary Additions & Deductions ({(init?.salaryHeads || []).length})</h4></div>
          <div className="panel-body">
            <form onSubmit={saveSalaryHead} style={{ display: 'flex', gap: 8, marginBottom: 15, flexWrap: 'wrap' }}>
              <input className="form-control input-sm" style={{ width: 220 }} placeholder="Head Name..." value={headName} onChange={(e) => setHeadName(e.target.value)} required />
              <select className="form-control input-sm" style={{ width: 140 }} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="Addition">Addition</option>
                <option value="Deduction">Deduction</option>
              </select>
              <input className="form-control input-sm" style={{ width: 120 }} type="number" step="0.01" placeholder="Default Amt" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button type="submit" className="btn btn-primary btn-sm">Add Head</button>
            </form>
            <table className="table table-bordered table-condensed">
              <thead><tr><th>Head Name</th><th>Type</th><th>Default Amount</th><th>Action</th></tr></thead>
              <tbody>
                {(init?.salaryHeads || []).map((h) => (
                  <tr key={h.Id}>
                    <td>{h.HeadName}</td>
                    <td>{h.Type}</td>
                    <td>{h.Amount}</td>
                    <td>
                      <button className="btn btn-xs btn-danger" onClick={async () => { await apiFetch(`/api/hrm/salary-heads/${h.Id}`, { method: 'DELETE' }); await loadAll(); }}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
