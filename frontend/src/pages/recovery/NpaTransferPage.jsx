import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function NpaTransferPage() {
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [loans, setLoans] = useState([]);
  const [loanId, setLoanId] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    apiFetch('/api/recovery/init')
      .then((res) => {
        setBranches(res.branches || []);
        setBranchId(res.branches?.[0]?.Branch_ID || '');
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function loadLoans(bId = branchId) {
    if (!bId) return;
    const res = await apiFetch(`/api/recovery/utils/npa-loans?branchId=${encodeURIComponent(bId)}`);
    setLoans(res.rows || []);
    setLoanId('');
  }

  useEffect(() => {
    loadLoans(branchId).catch(() => {});
  }, [branchId]);

  async function handleTransfer(e) {
    e.preventDefault();
    if (!loanId) return setStatus({ type: 'warning', message: 'Please select a loan.' });
    if (!window.confirm(`Mark Loan ${loanId} as NPA?`)) return;
    try {
      const res = await apiFetch('/api/recovery/utils/npa-transfer', {
        method: 'POST',
        body: JSON.stringify({ loanId }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadLoans(branchId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="NPA Transfer" subtitle="Utilities / Mark Loan as NPA" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Transfer Active Loan to NPA</h4></div>
        <form onSubmit={handleTransfer}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-4 form-group">
                <label>Branch *</label>
                <select className="form-control input-sm" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  {branches.map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-5 form-group">
                <label>Loan Account (Non-NPA) *</label>
                <select className="form-control input-sm" value={loanId} onChange={(e) => setLoanId(e.target.value)}>
                  <option value="">-- Select Loan --</option>
                  {loans.map((l) => <option key={l.LoanId} value={l.LoanId}>{l.LoanName}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-warning btn-sm">Transfer to NPA</button>
          </div>
        </form>
      </div>
    </div>
  );
}
