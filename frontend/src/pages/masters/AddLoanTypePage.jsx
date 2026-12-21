import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function AddLoanTypePage() {
  const [loanType, setLoanType] = useState('');
  const [editTid, setEditTid] = useState(null);
  const [rows, setRows] = useState([]);
  const [rights, setRights] = useState({});
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/masters/loan-types');
    setRows(res.rows || []);
    setRights(res.rights || {});
    if (res.serverTime) setServerTime(res.serverTime);
  }, []);

  useEffect(() => {
    loadData().catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadData]);

  async function handleSave(e) {
    e.preventDefault();
    if (!loanType.trim()) {
      setStatus({ type: 'warning', text: '* Please Fill Loan Type' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/masters/loan-types', {
        method: 'POST',
        body: JSON.stringify({ tid: editTid, loanType }),
      });
      setStatus({ type: 'success', text: res.message });
      setLoanType('');
      setEditTid(null);
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(tid) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch(`/api/masters/loan-types/${encodeURIComponent(tid)}`, { method: 'DELETE' });
      setStatus({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  return (
    <div className="container">
      <PageHeader title="Loan Type Master" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />
      <div className="row">
        <div className="col-md-12 col-lg-5 col-sm-12">
          <RapidoPanel title="Loan Type Details" bodyClass="panel-body no-padding partition-green" onRefresh={loadData}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <form onSubmit={handleSave} className="form-horizontal">
                    <div className="form-group">
                      <label className="col-sm-4 control-label">Loan Type *</label>
                      <div className="col-sm-8">
                        <input className="form-control" value={loanType} onChange={(e) => setLoanType(e.target.value)} />
                      </div>
                    </div>
                    <hr />
                    {editTid && (
                      <button type="button" className="btn btn-default pull-left" onClick={() => { setEditTid(null); setLoanType(''); }}>
                        Cancel
                      </button>
                    )}
                    <button type="submit" disabled={saving || rights.addRecord === false} className="btn btn-info pull-right">
                      {saving ? 'Saving...' : editTid ? 'Update' : 'Save'}
                    </button>
                    <div className="clearfix"></div>
                  </form>
                </div>
              </div>
            </div>
          </RapidoPanel>
        </div>

        <div className="col-md-12 col-lg-7 col-sm-12">
          <RapidoPanel title="Loan Type List" bodyClass="panel-body no-padding partition-green" onRefresh={loadData}>
            <div className="col-md-12 no-padding partition-white">
              <div className="partition">
                <div className="partition-body padding-15">
                  <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                        <th>SR No.</th>
                        <th>Loan Type</th>
                        {rights.modifyRecord !== false && <th>Edit</th>}
                        {rights.deleteRecord !== false && <th>Delete</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.length === 0 ? (
                        <tr><td colSpan={4}>No records Found</td></tr>
                      ) : (
                        rows.map((r, i) => (
                          <tr key={r.Tid}>
                            <td>{i + 1}</td>
                            <td>{r.LoanType}</td>
                            {rights.modifyRecord !== false && (
                              <td>
                                <button type="button" onClick={() => { setEditTid(r.Tid); setLoanType(r.LoanType); }} style={{ border: 'none', background: 'transparent' }}>
                                  <img src="/img/edit.png" alt="Edit" />
                                </button>
                              </td>
                            )}
                            {rights.deleteRecord !== false && (
                              <td>
                                <button type="button" onClick={() => handleDelete(r.Tid)} style={{ border: 'none', background: 'transparent' }}>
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
