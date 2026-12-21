import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function HrmEmployeeTransferPage() {
  const [init, setInit] = useState(null);
  const [rows, setRows] = useState([]);
  const [foId, setFoId] = useState('');
  const [oldBranch, setOldBranch] = useState('');
  const [newBranch, setNewBranch] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadAll() {
    const [ini, tr] = await Promise.all([apiFetch('/api/hrm/init'), apiFetch('/api/hrm/transfers')]);
    setInit(ini);
    setRows(tr.rows || []);
    if (!newBranch && ini.branches?.length) setNewBranch(ini.branches[0].Branch);
  }

  useEffect(() => {
    loadAll().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function handleTransfer(e) {
    e.preventDefault();
    const ag = init?.agents?.find((x) => x.FO_ID === foId);
    try {
      const res = await apiFetch('/api/hrm/transfers', {
        method: 'POST',
        body: JSON.stringify({ foId, empName: ag?.FO_ID_Name || foId, oldBranch, newBranch }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Employee Branch Transfer" subtitle="HRM / Employee Transfer" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Transfer Employee / Field Officer</h4></div>
        <form onSubmit={handleTransfer}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-4 form-group">
                <label>Employee / FO *</label>
                <select
                  className="form-control input-sm"
                  value={foId}
                  onChange={(e) => {
                    const a = init?.agents?.find((x) => x.FO_ID === e.target.value);
                    setFoId(e.target.value);
                    setOldBranch(a?.Branch || '');
                  }}
                  required
                >
                  <option value="">-- Select Employee --</option>
                  {(init?.agents || []).map((a) => <option key={a.FO_ID} value={a.FO_ID}>{a.FO_ID_Name}</option>)}
                </select>
              </div>
              <div className="col-md-2 form-group"><label>Current Branch</label><input className="form-control input-sm" value={oldBranch} readOnly /></div>
              <div className="col-md-3 form-group">
                <label>New Branch *</label>
                <select className="form-control input-sm" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} required>
                  {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch}>{b.Branch}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">Transfer Employee</button>
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Transfer History ({rows.length})</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead><tr><th>Employee</th><th>Old Branch</th><th>New Branch</th><th>Date</th><th>By</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.ID}><td>{r.EmployeeName}</td><td>{r.OldBranch}</td><td>{r.NewBranch}</td><td>{r.Date ? String(r.Date).slice(0, 10) : ''}</td><td>{r.UserId}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
