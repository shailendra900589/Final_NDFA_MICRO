import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import RapidoPanel from '../../components/RapidoPanel';
import StatusAlert from '../../components/StatusAlert';

export default function AllotLoanToCollectorPage() {
  const { user } = useAuth();
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [collectorId, setCollectorId] = useState('');
  const [collectorName, setCollectorName] = useState('');
  const [loans, setLoans] = useState([]);
  const [selected, setSelected] = useState({});
  const [serverTime, setServerTime] = useState('');
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadLoans = useCallback(async (bId) => {
    const res = await apiFetch(`/api/masters/allot-collector/loans?branchId=${encodeURIComponent(bId)}`);
    setLoans(res.rows || []);
    setSelected({});
  }, []);

  useEffect(() => {
    apiFetch('/api/masters/allot-collector/init')
      .then((res) => {
        const list = res.branches || [];
        setBranches(list);
        if (res.serverTime) setServerTime(res.serverTime);
        const initB = pickInitialBranchId(user, list);
        setBranchId(initB);
        return loadLoans(initB);
      })
      .catch((err) => setStatus({ type: 'danger', text: err.message }));
  }, [loadLoans, user]);

  async function lookupCollector(val) {
    setCollectorId(val);
    setCollectorName('');
    if (!val.trim()) return;
    try {
      const res = await apiFetch(`/api/masters/allot-collector/lookup?collectorId=${encodeURIComponent(val.trim())}`);
      if (res.found) {
        setCollectorName(res.name);
      } else {
        setStatus({ type: 'warning', text: res.message || 'Collector id does not exist..' });
      }
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    const loanIds = loans.filter((l) => selected[l.LoanId]).map((l) => l.LoanId);
    if (!collectorId.trim() || !collectorName) {
      setStatus({ type: 'warning', text: 'Collector id is not exist..' });
      return;
    }
    if (!loanIds.length) {
      setStatus({ type: 'warning', text: 'Please select at least one Loan ID.' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/masters/allot-collector/save', {
        method: 'POST',
        body: JSON.stringify({ collectorId: collectorId.trim(), loanIds }),
      });
      setStatus({ type: 'success', text: res.message });
      await loadLoans(branchId);
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="container">
      <PageHeader title="Allot Loan To Collector" serverTime={serverTime} />
      <StatusAlert status={status} onDismiss={() => setStatus(null)} />

      <RapidoPanel title="Loan Allotment" bodyClass="panel-body padding-15" onRefresh={() => loadLoans(branchId)}>
        <form onSubmit={handleSave} className="row" style={{ marginBottom: '12px' }}>
          <div className="col-md-3 form-group">
            <label>Branch</label>
            <select className="form-control" value={branchId} onChange={(e) => { setBranchId(e.target.value); loadLoans(e.target.value); }}>
              {branches.map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
            </select>
          </div>
          <div className="col-md-3 form-group">
            <label>Collector ID *</label>
            <input className="form-control" value={collectorId} onChange={(e) => setCollectorId(e.target.value)} onBlur={(e) => lookupCollector(e.target.value)} placeholder="e.g. employee code" />
          </div>
          <div className="col-md-3 form-group">
            <label>Collector Name</label>
            <input className="form-control" value={collectorName} readOnly />
          </div>
          <div className="col-md-3" style={{ paddingTop: '24px' }}>
            <button type="submit" disabled={saving} className="btn btn-info">{saving ? 'Saving...' : 'Save'}</button>
          </div>
        </form>

        <div className="table-responsive" style={{ maxHeight: '450px', overflowY: 'auto' }}>
          <table className="table table-bordered table-condensed" style={{ textTransform: 'none' }}>
            <thead>
              <tr style={{ backgroundColor: '#DE3E07', color: '#FFFFCC' }}>
                <th>SNo.</th>
                <th><input type="checkbox" onChange={(e) => {
                  const checked = e.target.checked;
                  const map = {};
                  if (checked) loans.forEach((l) => { map[l.LoanId] = true; });
                  setSelected(map);
                }} /></th>
                <th>Loan ID</th>
                <th>Member ID</th>
                <th>Name</th>
                <th>Branch</th>
                <th>Disb. Date</th>
                <th>Collector</th>
              </tr>
            </thead>
            <tbody>
              {loans.length === 0 ? (
                <tr><td colSpan={8}>No records Found</td></tr>
              ) : (
                loans.map((l, idx) => (
                  <tr key={l.LoanId}>
                    <td>{idx + 1}</td>
                    <td><input type="checkbox" checked={Boolean(selected[l.LoanId])} onChange={(e) => setSelected((p) => ({ ...p, [l.LoanId]: e.target.checked }))} /></td>
                    <td>{l.LoanId}</td>
                    <td>{l.Member_id}</td>
                    <td>{l.Name}</td>
                    <td>{l.Branch}</td>
                    <td>{l.Disb_Date}</td>
                    <td>{l.CollectorId}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </RapidoPanel>
    </div>
  );
}
