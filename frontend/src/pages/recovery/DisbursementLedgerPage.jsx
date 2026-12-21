import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

export default function DisbursementLedgerPage() {
  const [init, setInit] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [loans, setLoans] = useState([]);
  const [loanId, setLoanId] = useState('');
  const [oldDetail, setOldDetail] = useState(null);
  const [newGroupCode, setNewGroupCode] = useState('2');
  const [heads, setHeads] = useState([]);
  const [newAccountCode, setNewAccountCode] = useState('');
  const [newAccountName, setNewAccountName] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    apiFetch('/api/recovery/init')
      .then((res) => {
        setInit(res);
        setBranchId(res.branches?.[0]?.Branch_ID || '');
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  useEffect(() => {
    if (!branchId) return;
    apiFetch(`/api/recovery/filters?branchId=${encodeURIComponent(branchId)}`)
      .then((res) => setLoans(res.loans || []))
      .catch(() => {});
  }, [branchId]);

  useEffect(() => {
    if (!branchId || !newGroupCode) return;
    apiFetch(`/api/members/account-heads?groupCode=${newGroupCode}&branchId=${branchId}`)
      .then((res) => {
        setHeads(res.rows || []);
        setNewAccountCode(String(res.rows?.[0]?.account_code || ''));
        setNewAccountName(res.rows?.[0]?.account_name || '');
      })
      .catch(() => {});
  }, [branchId, newGroupCode]);

  async function onLoanChange(id) {
    setLoanId(id);
    if (!id) return setOldDetail(null);
    const res = await apiFetch(`/api/recovery/utils/disb-ledger-detail?loanId=${encodeURIComponent(id)}&branchId=${encodeURIComponent(branchId)}`);
    setOldDetail(res.detail || null);
  }

  async function handleTransfer(e) {
    e.preventDefault();
    if (!loanId) return setStatus({ type: 'warning', message: 'Select any one Loan.' });
    try {
      const res = await apiFetch('/api/recovery/utils/disb-ledger-transfer', {
        method: 'POST',
        body: JSON.stringify({ branchId, loanId, newGroupCode, newAccountCode, newAccountName }),
      });
      setStatus({ type: 'success', message: res.message });
      await onLoanChange(loanId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Disbursement Ledger Transfer" subtitle="Utilities / Disbursement Ledger Transfer" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Change Disbursement Payment Mode / Ledger</h4></div>
        <form onSubmit={handleTransfer}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select className="form-control input-sm" value={branchId} onChange={(e) => { setBranchId(e.target.value); setLoanId(''); }}>
                  {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Loan Account *</label>
                <select className="form-control input-sm" value={loanId} onChange={(e) => onLoanChange(e.target.value)}>
                  <option value="">-- Select Loan --</option>
                  {loans.map((l) => <option key={l.LoanId} value={l.LoanId}>{l.LoanName}</option>)}
                </select>
              </div>
              <div className="col-md-5 form-group">
                <label>Current Disbursement Ledger</label>
                <input className="form-control input-sm" value={oldDetail ? `${oldDetail.PaymentMode || ''} — ${oldDetail.oldAccountName || ''} (Voucher ${oldDetail.VoucherNos || ''})` : ''} readOnly />
              </div>
            </div>

            <div className="row">
              <div className="col-md-3 form-group">
                <label>New Payment Mode</label>
                <select className="form-control input-sm" value={newGroupCode} onChange={(e) => setNewGroupCode(e.target.value)}>
                  {(init?.payModes || []).map((m) => <option key={m.group_code} value={m.group_code}>{m.group_name}</option>)}
                </select>
              </div>
              <div className="col-md-5 form-group">
                <label>New Account Head</label>
                <select
                  className="form-control input-sm"
                  value={newAccountCode}
                  onChange={(e) => {
                    const h = heads.find((x) => String(x.account_code) === e.target.value);
                    setNewAccountCode(e.target.value);
                    setNewAccountName(h?.account_name || '');
                  }}
                >
                  {heads.map((h) => <option key={h.account_code} value={h.account_code}>{h.account_name}</option>)}
                </select>
              </div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">Transfer Ledger</button>
          </div>
        </form>
      </div>
    </div>
  );
}
