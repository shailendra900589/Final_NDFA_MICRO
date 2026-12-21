import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function BankUpdatePage() {
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const row = rows.find((item) => String(item.accountCode) === selected);

  async function load() {
    const result = await apiFetch('/api/accounting/dashboard-banks');
    setRows(result.rows || []);
  }

  useEffect(() => {
    load().catch((error) => setStatus({ type: 'danger', message: error.message }));
  }, []);

  function select(value) {
    setSelected(value);
    setName(rows.find((item) => String(item.accountCode) === value)?.accountName || '');
    setStatus(null);
  }

  async function save(event) {
    event.preventDefault();
    if (!row || busy || !name.trim() || name.trim() === row.accountName) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await apiFetch('/api/accounting/dashboard-banks/' + row.accountCode, {
        method: 'PATCH', body: JSON.stringify({ name: name.trim(), expectedName: row.accountName }),
      });
      await load();
      setStatus({ type: 'success', message: result.message });
    } catch (error) {
      setStatus({ type: 'danger', message: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <PageHeader title="Bank Update" subtitle="Master / Bank Update" />
      {status && <StatusAlert type={status.type} message={status.message} onClose={() => setStatus(null)} />}
      <form className="panel panel-default" onSubmit={save}>
        <div className="panel-body">
          <p>Rename a dashboard bank across all branches.</p>
          <div className="row">
            <label className="col-sm-6 form-group">Bank
              <select className="form-control" value={selected} disabled={busy} onChange={(event) => select(event.target.value)} required>
                <option value="">Select bank</option>
                {rows.map((item) => <option key={item.accountCode} value={String(item.accountCode)}>{item.accountName}</option>)}
              </select>
            </label>
            <label className="col-sm-6 form-group">Bank name
              <input className="form-control" value={name} maxLength={80} disabled={!row || busy}
                onChange={(event) => setName(event.target.value)} required />
            </label>
          </div>
          <button className="btn btn-primary" type="submit" disabled={!row || busy || !name.trim() || name.trim() === row.accountName}>Save Bank Name</button>
        </div>
      </form>
    </main>
  );
}
