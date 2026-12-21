import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export default function RecoveryIndivPage({ isBranch = false }) {
  const [init, setInit] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [loanId, setLoanId] = useState('');
  const [insDate, setInsDate] = useState('');
  const [payDate, setPayDate] = useState(today);
  const [backDateEntry, setBackDateEntry] = useState(false);

  const isBranchAllowedForBackDate = Boolean(
    init?.backDateBranchIds?.includes(String(branchId))
  );
  const canBackDate = Boolean((Number(init?.backDays || 0) > 0 && isBranchAllowedForBackDate));
  const minBackDate = (() => {
    const days = Number(init?.backDays || 0);
    const base = today();
    if (days <= 0 || !isBranchAllowedForBackDate) return base;
    const [y, m, d] = base.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
  })();

  const [loans, setLoans] = useState([]);
  const [insDates, setInsDates] = useState([]);
  const [rows, setRows] = useState([]);
  const [headsByRow, setHeadsByRow] = useState({});
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch('/api/recovery/init')
      .then((res) => {
        setInit(res);
        const defBranch = res.branches?.[0]?.Branch_ID || '';
        setBranchId(defBranch);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  useEffect(() => {
    if (!branchId) return;
    apiFetch(`/api/recovery/filters?branchId=${encodeURIComponent(branchId)}&loanId=${encodeURIComponent(loanId)}`)
      .then((res) => {
        setLoans(res.loans || []);
        setInsDates(res.insDates || []);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [branchId, loanId]);

  async function loadGrid() {
    if (!branchId) return setStatus({ type: 'warning', message: 'Please select a branch.' });
    if (!loanId && !insDate) {
      return setStatus({ type: 'warning', message: 'Select either a Loan ID or an Installment Date to load EMIs.' });
    }
    setBusy(true);
    setStatus({ type: '', message: '' });
    try {
      const res = await apiFetch(
        `/api/recovery/bind?branchId=${encodeURIComponent(branchId)}&insDate=${encodeURIComponent(insDate)}&loanId=${encodeURIComponent(loanId)}&payDate=${encodeURIComponent(payDate)}`
      );
      const loaded = (res.rows || []).map((r) => ({
        ...r,
        editLateFee: String(r.LateFee || '0'),
        editPaidAmt: String(r.PaidAmo || '0'),
        remark: 'Present',
        paymentModeGroup: '',
        paymentModeName: '',
        accountHeadCode: '0',
        utrNo: '',
        chequeDate: '',
        payRemarks: '',
        include: true,
      }));
      setHeadsByRow({});
      setRows(loaded);
      if (!loaded.length) {
        setStatus({ type: 'info', message: 'No unpaid installments found matching selection.' });
      }
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function onModeChange(idx, groupCode) {
    const modeObj = (init?.payModes || []).find((m) => String(m.group_code) === String(groupCode));
    const modeName = groupCode === 'CHEQUE' ? 'Cheque' : (modeObj?.group_name || '');
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, paymentModeGroup: groupCode, paymentModeName: modeName, accountHeadCode: '0' } : r))
    );
    setHeadsByRow((prev) => ({ ...prev, [idx]: [] }));
    if (groupCode && groupCode !== 'CHEQUE') {
      try {
        const res = await apiFetch(`/api/members/account-heads?groupCode=${encodeURIComponent(groupCode)}&branchId=${encodeURIComponent(branchId)}`);
        const heads = res.rows || [];
        setHeadsByRow((prev) => ({ ...prev, [idx]: heads }));
        if (heads.length === 1) {
          setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, accountHeadCode: String(heads[0].account_code) } : r)));
        }
      } catch (err) {
        setStatus({ type: 'danger', message: err.message });
      }
    }
  }

  function updateRow(idx, patch) {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const next = { ...r, ...patch };
        if (patch.editLateFee !== undefined) {
          const sum = Number(next.payable_amount || 0) + Number(next.Bouncingcharge || 0) + Number(patch.editLateFee || 0);
          next.editPaidAmt = sum.toFixed(2);
        }
        return next;
      })
    );
  }

  async function handleSave() {
    const active = rows.filter((r) => r.include && Number(r.editPaidAmt || 0) > 0);
    if (!active.length) return setStatus({ type: 'warning', message: 'No rows with positive paid amount to save.' });
    setBusy(true);
    try {
      const payload = {
        branchId,
        insDate,
        payDate,
        backDateEntry,
        isBranchRecovery: isBranch,
        rows: active.map((r) => ({
          loanId: r.loan_id,
          memId: r.mem_id,
          sNo: r.sNo,
          paidAmt: r.editPaidAmt,
          lateFee: r.editLateFee,
          actualLateFee: r.LateFee,
          remark: r.remark,
          paymentModeGroup: r.paymentModeGroup,
          paymentModeName: r.paymentModeName,
          accountHeadCode: r.accountHeadCode,
          utrNo: r.utrNo,
          chequeDate: r.chequeDate,
          payRemarks: r.payRemarks,
          isCheque: r.paymentModeName === 'Cheque',
        })),
      };
      const res = await apiFetch('/api/recovery/submit', { method: 'POST', body: JSON.stringify(payload) });
      setStatus({ type: 'success', message: res.message });
      await loadGrid();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  const totalSelectedPay = rows
    .filter((r) => r.include)
    .reduce((acc, r) => acc + Number(r.editPaidAmt || 0), 0)
    .toFixed(2);

  return (
    <div>
      <PageHeader
        title={isBranch ? 'Branch EMI Collection' : 'EMI Collection'}
        subtitle={isBranch ? 'Entry / Branch Recovery' : 'Entry / EMI Collection'}
      />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Collection Filter</h4></div>
        <div className="panel-body">
          <div className="row">
            <div className="col-md-3 form-group">
              <label>Branch *</label>
              <select className="form-control input-sm" value={branchId} onChange={(e) => { setBranchId(e.target.value); setLoanId(''); setInsDate(''); setHeadsByRow({}); setRows([]); }}>
                {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
              </select>
            </div>
            <div className="col-md-3 form-group">
              <label>Loan Account</label>
              <select className="form-control input-sm" value={loanId} onChange={(e) => setLoanId(e.target.value)}>
                <option value="">-- Any Loan --</option>
                {loans.map((l) => <option key={l.LoanId} value={l.LoanId}>{l.LoanName}</option>)}
              </select>
            </div>
            <div className="col-md-3 form-group">
              <label>Installment Due Date</label>
              <select className="form-control input-sm" value={insDate} onChange={(e) => setInsDate(e.target.value)}>
                <option value="">-- Any Unpaid Date --</option>
                {insDates.map((d) => <option key={d.InsDate} value={d.InsDate}>{d.InsDateFmt}</option>)}
              </select>
            </div>
          </div>

          <div className="row">
            <div className="col-md-3 form-group">
              <label>Payment Date *</label>
              <input
                type="date"
                className="form-control input-sm"
                value={payDate}
                min={minBackDate}
                max={today()}
                disabled={!backDateEntry || !canBackDate}
                onChange={(e) => setPayDate(e.target.value)}
              />
            </div>
            <div className="col-md-3 form-group" style={{ paddingTop: 22 }}>
              <label>
                <input type="checkbox" disabled={!canBackDate} checked={backDateEntry && canBackDate} onChange={(e) => {
                  setBackDateEntry(e.target.checked);
                  if (!e.target.checked && payDate !== today()) setPayDate(today());
                }} /> Back Date Entry
              </label>
            </div>
            <div className="col-md-3 form-group" style={{ paddingTop: 20 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={loadGrid} disabled={busy}>
                {busy ? 'Loading...' : 'Load Due Installments'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Installments Due ({rows.length}) — Total Payable: Rs. {totalSelectedPay}</h4>
          <button className="btn btn-success btn-sm" disabled={busy || !rows.length} onClick={handleSave}>
            {busy ? 'Saving...' : 'Save Collection'}
          </button>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Use</th>
                <th>Loan ID / Ins#</th>
                <th>Customer</th>
                <th>Due Date</th>
                <th>Prin + Int = EMI</th>
                <th>Arrear</th>
                <th>Bounce</th>
                <th>Late Fee</th>
                <th>Paid Amt</th>
                <th>Pay Mode *</th>
                <th>Account Head *</th>
                <th>UTR / Cheque</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={`${r.loan_id}_${r.sNo}`}>
                  <td><input type="checkbox" checked={r.include} onChange={(e) => updateRow(idx, { include: e.target.checked })} /></td>
                  <td><strong>{r.loan_id}</strong> (#{r.sNo})<br /><small>OS: {r.OutStanding}</small></td>
                  <td>{r.mem_name}<br /><small>{r.mem_id}</small></td>
                  <td>{r.InsDateFmt}</td>
                  <td>{r.principel} + {r.interest} = <strong>{r.total}</strong></td>
                  <td>{r.arrear_amount}</td>
                  <td>{r.Bouncingcharge}</td>
                  <td style={{ width: 90 }}>
                    <input className="form-control input-sm" type="number" step="0.01" value={r.editLateFee} onChange={(e) => updateRow(idx, { editLateFee: e.target.value })} />
                  </td>
                  <td style={{ width: 105 }}>
                    <input className="form-control input-sm" type="number" step="0.01" value={r.editPaidAmt} onChange={(e) => updateRow(idx, { editPaidAmt: e.target.value })} />
                  </td>
                  <td style={{ width: 130 }}>
                    <select className="form-control input-sm" value={r.paymentModeGroup} onChange={(e) => onModeChange(idx, e.target.value)}>
                      <option value="">-- Select --</option>
                      {(init?.payModes || []).map((m) => <option key={m.group_code} value={m.group_code}>{m.group_name}</option>)}
                      <option value="CHEQUE">Cheque</option>
                    </select>
                  </td>
                  <td style={{ width: 150 }}>
                    <select className="form-control input-sm" value={r.accountHeadCode} disabled={r.paymentModeName === 'Cheque'} onChange={(e) => updateRow(idx, { accountHeadCode: e.target.value })}>
                      <option value="0">-- Select --</option>
                      {(headsByRow[idx] || []).map((h) => <option key={h.account_code} value={h.account_code}>{h.account_name}</option>)}
                    </select>
                  </td>
                  <td style={{ width: 120 }}>
                    <input className="form-control input-sm" placeholder="UTR/Chq#" value={r.utrNo} onChange={(e) => updateRow(idx, { utrNo: e.target.value })} />
                    {r.paymentModeName === 'Cheque' && (
                      <input type="date" className="form-control input-sm" style={{ marginTop: 4 }} value={r.chequeDate} onChange={(e) => updateRow(idx, { chequeDate: e.target.value })} />
                    )}
                  </td>
                  <td style={{ width: 130 }}>
                    <input className="form-control input-sm" placeholder="Remark..." value={r.payRemarks} onChange={(e) => updateRow(idx, { payRemarks: e.target.value })} />
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={13} className="text-center">Select Loan or Installment Date and click Load Due Installments.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
