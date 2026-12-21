import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function LoanBranchTransferPage() {
  const [branches, setBranches] = useState([]);
  const [fromBranch, setFromBranch] = useState('');
  const [loans1, setLoans1] = useState([]);
  const [loanId1, setLoanId1] = useState('');
  const [toBranch, setToBranch] = useState('');

  const [sdBranch, setSdBranch] = useState('');
  const [sdLoans, setSdLoans] = useState([]);
  const [sdLoanId, setSdLoanId] = useState('');
  const [curStartDate, setCurStartDate] = useState('');
  const [newStartDate, setNewStartDate] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    apiFetch('/api/recovery/init')
      .then((res) => {
        const list = res.branches || [];
        setBranches(list);
        const first = list[0]?.Branch_ID || '';
        setFromBranch(first);
        setToBranch(list[1]?.Branch_ID || first);
        setSdBranch(first);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  useEffect(() => {
    if (!fromBranch) return;
    apiFetch(`/api/recovery/filters?branchId=${encodeURIComponent(fromBranch)}`)
      .then((res) => setLoans1(res.loans || []))
      .catch(() => {});
  }, [fromBranch]);

  useEffect(() => {
    if (!sdBranch) return;
    apiFetch(`/api/recovery/utils/start-date-loans?branchId=${encodeURIComponent(sdBranch)}`)
      .then((res) => setSdLoans(res.rows || []))
      .catch(() => {});
  }, [sdBranch]);

  async function handleBranchTransfer(e) {
    e.preventDefault();
    const targetB = branches.find((b) => b.Branch_ID === toBranch);
    try {
      const res = await apiFetch('/api/recovery/utils/branch-transfer', {
        method: 'POST',
        body: JSON.stringify({
          oldBranchId: fromBranch,
          loanId: loanId1,
          newBranchId: toBranch,
          newBranchName: targetB?.Branch || '',
        }),
      });
      setStatus({ type: 'success', message: res.message });
      setLoanId1('');
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function handleStartDateUpdate(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/recovery/utils/start-date-update', {
        method: 'POST',
        body: JSON.stringify({ branchId: sdBranch, loanId: sdLoanId, newStartDate }),
      });
      setStatus({ type: 'success', message: res.message });
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Loan Branch Transfer & Start Date Update" subtitle="Utilities / Transfer & Start Date" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">1. Transfer Loan to Another Branch</h4></div>
        <form onSubmit={handleBranchTransfer}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-4 form-group">
                <label>From Branch *</label>
                <select className="form-control input-sm" value={fromBranch} onChange={(e) => setFromBranch(e.target.value)}>
                  {branches.map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Loan Account *</label>
                <select className="form-control input-sm" value={loanId1} onChange={(e) => setLoanId1(e.target.value)}>
                  <option value="">-- Select Loan --</option>
                  {loans1.map((l) => <option key={l.LoanId} value={l.LoanId}>{l.LoanName}</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Transfer To Branch *</label>
                <select className="form-control input-sm" value={toBranch} onChange={(e) => setToBranch(e.target.value)}>
                  {branches.map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">Transfer Branch</button>
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">2. Update Loan EMI Start Date</h4></div>
        <form onSubmit={handleStartDateUpdate}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select className="form-control input-sm" value={sdBranch} onChange={(e) => setSdBranch(e.target.value)}>
                  {branches.map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Loan (EMI #2 Unpaid) *</label>
                <select
                  className="form-control input-sm"
                  value={sdLoanId}
                  onChange={(e) => {
                    const found = sdLoans.find((x) => x.LoanId === e.target.value);
                    setSdLoanId(e.target.value);
                    setCurStartDate(found?.loanStartDate || '');
                  }}
                >
                  <option value="">-- Select Loan --</option>
                  {sdLoans.map((l) => <option key={l.LoanId} value={l.LoanId}>{l.LoanName}</option>)}
                </select>
              </div>
              <div className="col-md-2 form-group"><label>Existing Start Date</label><input className="form-control input-sm" value={curStartDate} readOnly /></div>
              <div className="col-md-3 form-group"><label>New Start Date *</label><input type="date" className="form-control input-sm" value={newStartDate} onChange={(e) => setNewStartDate(e.target.value)} /></div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-warning btn-sm">Update Start Date</button>
          </div>
        </form>
      </div>
    </div>
  );
}
