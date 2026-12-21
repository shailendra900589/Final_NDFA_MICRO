import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function HrmDesignationPage() {
  const [rows, setRows] = useState([]);
  const [id, setId] = useState('');
  const [designation, setDesignation] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadRows() {
    const res = await apiFetch('/api/hrm/designations');
    setRows(res.rows || []);
  }

  useEffect(() => {
    loadRows().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/hrm/designations', { method: 'POST', body: JSON.stringify({ id, designation }) });
      setStatus({ type: 'success', message: res.message });
      setId('');
      setDesignation('');
      await loadRows();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function handleDelete(rowId) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch(`/api/hrm/designations/${rowId}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadRows();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Employee Designation Master" subtitle="HRM / Designation" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">{id ? `Edit Designation #${id}` : 'Add Employee Designation'}</h4></div>
        <form onSubmit={handleSave}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-5 form-group">
                <label>Designation Name *</label>
                <input className="form-control input-sm" value={designation} onChange={(e) => setDesignation(e.target.value)} required />
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">{id ? 'Update' : 'Save'}</button>
            {id && <button type="button" className="btn btn-default btn-sm" style={{ marginLeft: 8 }} onClick={() => { setId(''); setDesignation(''); }}>Cancel</button>}
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Designations ({rows.length})</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead><tr><th>ID</th><th>Designation</th><th>Active</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.Id}>
                  <td>{r.Id}</td>
                  <td>{r.Designation}</td>
                  <td>{r.IsActive ? 'Yes' : 'No'}</td>
                  <td>
                    <button className="btn btn-xs btn-info" onClick={() => { setId(String(r.Id)); setDesignation(r.Designation || ''); }}>Edit</button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.Id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
