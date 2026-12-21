import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const INITIAL = {
  isEdit: false,
  groupCode: '',
  groupName: '',
  personalAccount: false,
  closeTo: 'Balance Sheet',
};

export default function AccountGroupPage() {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(INITIAL);
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadRows() {
    const res = await apiFetch('/api/accounting/groups');
    setRows(res.rows || []);
  }

  useEffect(() => {
    loadRows().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/accounting/groups', { method: 'POST', body: JSON.stringify(form) });
      setStatus({ type: 'success', message: res.message });
      setForm(INITIAL);
      await loadRows();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function handleDelete(code) {
    if (!window.confirm('Are you sure you want to Delete this Group?')) return;
    try {
      const res = await apiFetch(`/api/accounting/groups/${code}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadRows();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Account Group Master" subtitle="Accounts / Account Group" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">{form.isEdit ? `Edit Group #${form.groupCode}` : 'Add Account Group'}</h4></div>
        <form onSubmit={handleSave}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-4 form-group">
                <label>Group Name *</label>
                <input className="form-control input-sm" value={form.groupName} onChange={(e) => setForm({ ...form, groupName: e.target.value })} required />
              </div>
              <div className="col-md-3 form-group">
                <label>Close To</label>
                <select className="form-control input-sm" value={form.closeTo} onChange={(e) => setForm({ ...form, closeTo: e.target.value })}>
                  <option value="Balance Sheet">Balance Sheet</option>
                  <option value="P/L Account">P/L Account</option>
                  <option value="Trading Account">Trading Account</option>
                  <option value="Manuf. Account">Manuf. Account</option>
                </select>
              </div>
              <div className="col-md-3 form-group" style={{ paddingTop: 22 }}>
                <label><input type="checkbox" checked={form.personalAccount} onChange={(e) => setForm({ ...form, personalAccount: e.target.checked })} /> Personal Accounts Group</label>
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">{form.isEdit ? 'Update Group' : 'Save Group'}</button>
            {form.isEdit && (
              <button type="button" className="btn btn-default btn-sm" style={{ marginLeft: 8 }} onClick={() => setForm(INITIAL)}>Cancel</button>
            )}
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Account Groups ({rows.length})</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr><th>Code</th><th>Group Name</th><th>Close To</th><th>Personal A/c</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.group_code}>
                  <td>{r.group_code}</td>
                  <td>{r.group_name}</td>
                  <td>{r.close_to}</td>
                  <td>{r.personal_acount ? 'Yes' : 'No'}</td>
                  <td>
                    <button className="btn btn-xs btn-info" onClick={() => setForm({ isEdit: true, groupCode: r.group_code, groupName: r.group_name || '', personalAccount: Boolean(r.personal_acount), closeTo: r.close_to || 'Balance Sheet' })}>Edit</button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.group_code)}>Delete</button>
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
