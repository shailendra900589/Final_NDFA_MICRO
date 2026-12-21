import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchId } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';
import { istToday } from '../../utils/dateIst';

export default function MemberFinalApprovalPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const qBranchId = searchParams.get('branchId') || '';
  const qAppNo = searchParams.get('appNo') || '';
  const fromReg = searchParams.get('fromReg') === '1';

  const [lookups, setLookups] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [rows, setRows] = useState([]);
  const [active, setActive] = useState(null);
  const [form, setForm] = useState(null);
  const [status, setStatus] = useState(() => (
    location.state?.flashMessage
      ? { type: 'success', message: `${location.state.flashMessage} — Now click Approve to move App #${searchParams.get('appNo') || ''} to Disbursement.` }
      : { type: '', message: '' }
  ));
  const [busy, setBusy] = useState(false);
  const [overrides, setOverrides] = useState({});

  async function loadList(bId = branchId, targetApp = '') {
    const lk = lookups || (await apiFetch('/api/members/lookups'));
    if (!lookups) setLookups(lk);
    const effectiveB = bId || pickInitialBranchId(user, lk.branches || [], qBranchId);
    if (effectiveB !== branchId) setBranchId(effectiveB);
    const fa = await apiFetch(`/api/members/approvals/final?branchId=${encodeURIComponent(effectiveB || 'All')}`);
    const list = fa.rows || [];
    setRows(list);
    if (targetApp) {
      const hit = list.find((r) => String(r.appNo) === String(targetApp));
      if (hit) await openItem(hit);
    }
  }

  useEffect(() => {
    loadList(qBranchId || '', qAppNo).catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [user, qBranchId, qAppNo]);

  async function openItem(r) {
    const det = await apiFetch(`/api/members/bank-vehicle/${encodeURIComponent(r.appNo)}`);
    const d = det.detail || r;
    setActive(d);
    setOverrides({});
    setForm({
      memberId: d.Member_Id,
      appNo: d.appNo,
      prodAmo: String(d.Prod_Amo || '0'),
      noOfInst: d.Prod_Name === 'Fixi Loan' ? '0' : String(d.NoOfInst || '12'),
      denomAmount: String(d.DenomAmount || '0'),
      interestAmt: String(d.InterestAmt || '0'),
      planMode: d.PlanMode || 'Monthly',
      bankAccNo: d.BankaccNo || '',
      bankAccName: d.BankaccName || d.Name || '',
      bankName: d.BankName || '',
      bankBranch: d.BankBranch || '',
      bankIfscCode: d.BankIfscCode || '',
      accountType: d.AccountType || 'SAVING',
      authenticationMode: d.AuthenticationMode || 'NETBANKING',
      bankCodeApi: d.BankCodeApi || '',
      collectorId: d.CollectorId || d.Agent_Code || '',
      loanStartDate: /^\d{4}-\d{2}-\d{2}/.test(String(d.LoanStartDate || '')) ? String(d.LoanStartDate).slice(0, 10) : istToday(),
      legalCharge: String(d.Legalcharge || '0'),
      gstAmount: String(d.GSTAmount || d.FormFee || '0'),
      documentCharge: String(d.Documentcharge || '0'),
      processFee: String(d.procesfee || '0'),
      insuranceFee: String(d.insurancefee || '0'),
      disbursmentAmt: String(d.DisbursmentAmt || '0'),
      oldDisbursmentAmt: String(d.DisbursmentAmt || '0'),
    });
  }

  function updateFeeAndNet(nextForm) {
    const net = Number(nextForm.prodAmo || 0) - (
      Number(nextForm.processFee || 0) +
      Number(nextForm.documentCharge || 0) +
      Number(nextForm.gstAmount || 0) +
      Number(nextForm.legalCharge || 0) +
      Number(nextForm.insuranceFee || 0)
    );
    setForm({ ...nextForm, disbursmentAmt: net.toFixed(2) });
  }

  async function handleApprove(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/approvals/final', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      const approvedApp = form.appNo;
      const approvedBranch = active?.Branch_ID || branchId;
      setStatus({ type: 'success', message: res.message });
      setActive(null);
      setForm(null);
      if (fromReg || qAppNo) {
        navigate(`/plan-purchase-new?branchId=${encodeURIComponent(approvedBranch)}&appNo=${encodeURIComponent(approvedApp)}&fromApprove=1`, {
          state: { flashMessage: res.message },
        });
        return;
      }
      await loadList(branchId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Customer Final Approval" subtitle="Approval / Final Sanction Approval" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Awaiting Final Approval ({rows.length})</h4>
          <select className="form-control input-sm" style={{ width: 220 }} value={branchId} onChange={(e) => { setBranchId(e.target.value); loadList(e.target.value); }}>
            {isAdmin && <option value="All">All Branches</option>}
            {(lookups?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
          </select>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Action</th>
                <th>Member ID</th>
                <th>App No</th>
                <th>Name</th>
                <th>Branch</th>
                <th>Plan</th>
                <th>Loan Amt</th>
                <th>EMI</th>
                <th>No. Inst</th>
                <th>Disb Amt</th>
                <th>Reg Date</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.Member_Id}_${r.appNo}`}>
                  <td>
                    <button className="btn btn-xs btn-primary" onClick={() => openItem(r)}>Review & Approve</button>
                  </td>
                  <td>{r.Member_Id}</td>
                  <td>{r.appNo}</td>
                  <td>{r.Name}</td>
                  <td>{r.Branch}</td>
                  <td>{r.Prod_Name}</td>
                  <td>{r.Prod_Amo}</td>
                  <td>{r.DenomAmount}</td>
                  <td>{r.NoOfInst}</td>
                  <td>{r.DisbursmentAmt}</td>
                  <td>{r.regDate}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={11} className="text-center">No members awaiting final approval.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {active && form && (
        <div className="row">
          <div className="col-md-5">
            <div className="panel panel-info">
              <div className="panel-heading"><h4 className="panel-title">Applicant &amp; Vehicle / KYC Summary ({active.Member_Id})</h4></div>
              <div className="panel-body" style={{ fontSize: 12 }}>
                <table className="table table-bordered table-condensed" style={{ marginBottom: 8 }}>
                  <tbody>
                    <tr><th>Name</th><td>{active.Name}</td></tr>
                    <tr><th>Branch</th><td>{active.Branch}</td></tr>
                    <tr><th>FO Code / Name</th><td>{active.Agent_Code} / {active.Agent_Name}</td></tr>
                    <tr><th>Mobile / Aadhaar</th><td>{active.mobile} / {active.AdharNo}</td></tr>
                    <tr><th>Bank Holder / Bank</th><td>{active.BankaccName} / {active.BankName} ({active.BankBranch})</td></tr>
                    {active.ProductName && (
                      <>
                        <tr><th>Vehicle / Make</th><td>{active.ProductName} / {active.Manufacture} {active.Make}</td></tr>
                        <tr><th>Asset Cost (Net)</th><td>Ex: {active.Exshowroom} | GST: {active.GSTAmount} | Net: <strong>{active.NetAssetCost}</strong></td></tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="col-md-7">
            <div className="panel panel-default">
              <div className="panel-heading"><h4 className="panel-title">Final Approval Review: {active.Name} ({form.appNo})</h4></div>
              <form onSubmit={handleApprove}>
                <div className="panel-body">
                  <div className="row">
                    <div className="col-md-4 form-group">
                      <label><input type="checkbox" checked={Boolean(overrides.prodAmo)} onChange={(e) => setOverrides({ ...overrides, prodAmo: e.target.checked })} /> Sanctioned Loan</label>
                      <input className="form-control input-sm" readOnly={!overrides.prodAmo} value={form.prodAmo} onChange={(e) => updateFeeAndNet({ ...form, prodAmo: e.target.value })} />
                    </div>
                    <div className="col-md-4 form-group">
                      <label><input type="checkbox" checked={Boolean(overrides.planMode)} onChange={(e) => setOverrides({ ...overrides, planMode: e.target.checked })} /> Mode</label>
                      <select className="form-control input-sm" disabled={active?.Prod_Name === 'Fixi Loan' || !overrides.planMode} value={form.planMode} onChange={(e) => setForm({ ...form, planMode: e.target.value })}>
                        <option value="Monthly">Monthly</option>
                        <option value="Weekly">Weekly</option>
                        <option value="Daily">Daily</option>
                        <option value="Semi-Monthly">Semi-Monthly</option>
                      </select>
                    </div>
                    <div className="col-md-4 form-group">
                      <label><input type="checkbox" checked={Boolean(overrides.noOfInst)} onChange={(e) => setOverrides({ ...overrides, noOfInst: e.target.checked })} /> Installments</label>
                      <input className="form-control input-sm" readOnly={!overrides.noOfInst} value={form.noOfInst} onChange={(e) => setForm({ ...form, noOfInst: e.target.value })} />
                    </div>
                  </div>
                  <div className="row">
                    <div className="col-md-3 form-group">
                      <label><input type="checkbox" checked={Boolean(overrides.processFee)} onChange={(e) => setOverrides({ ...overrides, processFee: e.target.checked })} /> Proc Fee</label>
                      <input className="form-control input-sm" readOnly={!overrides.processFee} value={form.processFee} onChange={(e) => updateFeeAndNet({ ...form, processFee: e.target.value })} />
                    </div>
                    <div className="col-md-3 form-group">
                      <label><input type="checkbox" checked={Boolean(overrides.documentCharge)} onChange={(e) => setOverrides({ ...overrides, documentCharge: e.target.checked })} /> Doc Charge</label>
                      <input className="form-control input-sm" readOnly={!overrides.documentCharge} value={form.documentCharge} onChange={(e) => updateFeeAndNet({ ...form, documentCharge: e.target.value })} />
                    </div>
                    <div className="col-md-3 form-group">
                      <label><input type="checkbox" checked={Boolean(overrides.gstAmount)} onChange={(e) => setOverrides({ ...overrides, gstAmount: e.target.checked })} /> GST Amt</label>
                      <input className="form-control input-sm" readOnly={!overrides.gstAmount} value={form.gstAmount} onChange={(e) => updateFeeAndNet({ ...form, gstAmount: e.target.value })} />
                    </div>
                    <div className="col-md-3 form-group">
                      <label><input type="checkbox" checked={Boolean(overrides.legalCharge)} onChange={(e) => setOverrides({ ...overrides, legalCharge: e.target.checked })} /> Legal Charge</label>
                      <input className="form-control input-sm" readOnly={!overrides.legalCharge} value={form.legalCharge} onChange={(e) => updateFeeAndNet({ ...form, legalCharge: e.target.value })} />
                    </div>
                  </div>
                  <div className="row">
                    <div className="col-md-3 form-group"><label>EMI Amount</label><input className="form-control input-sm" readOnly={active?.Prod_Name === 'Fixi Loan'} value={form.denomAmount} onChange={(e) => setForm({ ...form, denomAmount: e.target.value })} /></div>
                    <div className="col-md-3 form-group"><label>Interest Amt</label><input className="form-control input-sm" value={form.interestAmt} onChange={(e) => setForm({ ...form, interestAmt: e.target.value })} /></div>
                    <div className="col-md-3 form-group"><label>Net Disbursement</label><input className="form-control input-sm" style={{ fontWeight: 'bold' }} value={form.disbursmentAmt} onChange={(e) => setForm({ ...form, disbursmentAmt: e.target.value })} /></div>
                    <div className="col-md-3 form-group"><label>EMI Start Date</label><input className="form-control input-sm" type="date" value={form.loanStartDate} onChange={(e) => setForm({ ...form, loanStartDate: e.target.value })} /></div>
                  </div>
                  <div className="row">
                    <div className="col-md-3 form-group"><label>Bank Acc No</label><input className="form-control input-sm" value={form.bankAccNo} onChange={(e) => setForm({ ...form, bankAccNo: e.target.value })} /></div>
                    <div className="col-md-3 form-group"><label>IFSC Code</label><input className="form-control input-sm" value={form.bankIfscCode} onChange={(e) => setForm({ ...form, bankIfscCode: e.target.value })} /></div>
                    <div className="col-md-3 form-group">
                      <label>NPCI Bank</label>
                      <select className="form-control input-sm" value={form.bankCodeApi} onChange={(e) => setForm({ ...form, bankCodeApi: e.target.value })}>
                        <option value="">-- Select NPCI Bank --</option>
                        {(lookups?.npciBanks || []).map((nb) => <option key={nb.BCode} value={nb.BCode}>{nb.BankName}</option>)}
                      </select>
                    </div>
                    <div className="col-md-3 form-group">
                      <label>Collector</label>
                      <select className="form-control input-sm" value={form.collectorId} onChange={(e) => setForm({ ...form, collectorId: e.target.value })}>
                        <option value="">-- Select --</option>
                        {(lookups?.agents || []).map((a) => <option key={a.FO_ID} value={a.FO_ID}>{a.FO_ID_Name}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
                <div className="panel-footer">
                  <button className="btn btn-success btn-sm" type="submit" disabled={busy}>
                    {busy ? 'Approving...' : 'Final Approve for Disbursement'}
                  </button>{' '}
                  <button className="btn btn-default btn-sm" type="button" onClick={() => { setActive(null); setForm(null); }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
