import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const INITIAL = {
  memberId: '',
  branchId: '',
  branchName: '',
  loanTypeId: '',
  planTypeId: '',
  name: '',
  mobileNo: '',
  emailId: '',
  fatherName: '',
  motherName: '',
  address: '',
  pincode: '',
  loanAmount: '0',
  regFees: '0',
  paymentModeGroup: '',
  paymentModeName: 'Cash Accounts',
  bankCode: '',
  bankName: '',
};

export default function CustomerRegistrationPage() {
  const [lookups, setLookups] = useState(null);
  const [rows, setRows] = useState([]);
  const [heads, setHeads] = useState([]);
  const [form, setForm] = useState(INITIAL);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    const [lk, cr] = await Promise.all([
      apiFetch('/api/members/lookups'),
      apiFetch('/api/members/customer-reg'),
    ]);
    setLookups(lk);
    setRows(cr.rows || []);
    setForm((prev) => ({
      ...prev,
      branchId: prev.branchId || lk.branches?.[0]?.Branch_ID || '',
      branchName: prev.branchName || lk.branches?.[0]?.Branch || '',
      loanTypeId: prev.loanTypeId || String(lk.planTypes?.[0]?.Lid || ''),
      planTypeId: prev.planTypeId || lk.products?.[0]?.ProductID || '',
      regFees: prev.regFees === '0' ? String(lk.defaultRegFee || '0') : prev.regFees,
      paymentModeGroup: prev.paymentModeGroup || String(lk.bankGroups?.[0]?.group_code || ''),
      paymentModeName: prev.paymentModeName || lk.bankGroups?.[0]?.group_name || 'Cash Accounts',
    }));
  }

  useEffect(() => {
    loadAll().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  useEffect(() => {
    if (!form.paymentModeGroup) return;
    apiFetch(`/api/members/account-heads?groupCode=${form.paymentModeGroup}&branchId=${form.branchId}`)
      .then((res) => {
        setHeads(res.rows || []);
        if (res.rows?.length) {
          setForm((prev) => ({
            ...prev,
            bankCode: prev.bankCode || String(res.rows[0].account_code),
            bankName: prev.bankName || res.rows[0].account_name,
          }));
        }
      })
      .catch(() => {});
  }, [form.paymentModeGroup, form.branchId]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.mobileNo.trim()) {
      return setStatus({ type: 'warning', message: 'Customer Name and Mobile No are required.' });
    }
    setBusy(true);
    setStatus({ type: '', message: '' });
    try {
      const res = await apiFetch('/api/members/customer-reg', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setStatus({ type: 'success', message: res.message });
      setForm({
        ...INITIAL,
        branchId: lookups?.branches?.[0]?.Branch_ID || '',
        branchName: lookups?.branches?.[0]?.Branch || '',
        loanTypeId: String(lookups?.planTypes?.[0]?.Lid || ''),
        planTypeId: lookups?.products?.[0]?.ProductID || '',
        regFees: String(lookups?.defaultRegFee || '0'),
        paymentModeGroup: String(lookups?.bankGroups?.[0]?.group_code || ''),
        paymentModeName: lookups?.bankGroups?.[0]?.group_name || 'Cash Accounts',
      });
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  function handleEdit(r) {
    setForm({
      ...INITIAL,
      memberId: r.MemberId || '',
      branchId: r.Branch_ID || '',
      branchName: r.Branch || '',
      loanTypeId: String(r.LoanTypeId || ''),
      planTypeId: String(r.PlanTypeId || ''),
      name: r.Name || '',
      mobileNo: r.MobileNo || '',
      emailId: r.EmailId || '',
      fatherName: r.FatherName || '',
      motherName: r.MotherName || '',
      address: r.Address || '',
      pincode: r.Pincode || '',
      loanAmount: String(r.LoanAmount || '0'),
      regFees: String(r.RegFees || '0'),
      bankCode: String(r.bank_code || ''),
      bankName: r.bank_name || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleDelete(memberId) {
    if (!window.confirm(`Delete registration ${memberId}?`)) return;
    try {
      const res = await apiFetch(`/api/members/customer-reg/${encodeURIComponent(memberId)}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Customer Quick Registration" subtitle="Entry / Customer Registration" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading">
          <h4 className="panel-title">{form.memberId ? `Edit Customer (${form.memberId})` : 'New Customer Quick Registration'}</h4>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Branch</label>
                <select
                  className="form-control input-sm"
                  value={form.branchId}
                  onChange={(e) => {
                    const b = lookups?.branches?.find((x) => x.Branch_ID === e.target.value);
                    setForm({ ...form, branchId: e.target.value, branchName: b?.Branch || '' });
                  }}
                >
                  {(lookups?.branches || []).map((b) => (
                    <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Loan Type</label>
                <select
                  className="form-control input-sm"
                  value={form.loanTypeId}
                  onChange={(e) => setForm({ ...form, loanTypeId: e.target.value })}
                >
                  {(lookups?.planTypes || []).map((t) => (
                    <option key={t.Lid} value={t.Lid}>{t.LoanType}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Plan Name</label>
                <select
                  className="form-control input-sm"
                  value={form.planTypeId}
                  onChange={(e) => setForm({ ...form, planTypeId: e.target.value })}
                >
                  {(lookups?.products || []).map((p) => (
                    <option key={p.ProductID} value={p.ProductID}>{p.Prod_Name}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-3 form-group">
                <label>Customer Name *</label>
                <input className="form-control input-sm" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
            </div>

            <div className="row">
              <div className="col-md-3 form-group">
                <label>Mobile No *</label>
                <input className="form-control input-sm" maxLength={15} value={form.mobileNo} onChange={(e) => setForm({ ...form, mobileNo: e.target.value })} required />
              </div>
              <div className="col-md-3 form-group">
                <label>Email ID</label>
                <input className="form-control input-sm" type="email" value={form.emailId} onChange={(e) => setForm({ ...form, emailId: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Father Name</label>
                <input className="form-control input-sm" value={form.fatherName} onChange={(e) => setForm({ ...form, fatherName: e.target.value })} />
              </div>
              <div className="col-md-3 form-group">
                <label>Mother Name</label>
                <input className="form-control input-sm" value={form.motherName} onChange={(e) => setForm({ ...form, motherName: e.target.value })} />
              </div>
            </div>

            <div className="row">
              <div className="col-md-4 form-group">
                <label>Address</label>
                <input className="form-control input-sm" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Pincode</label>
                <input className="form-control input-sm" maxLength={10} value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Loan Amount</label>
                <input className="form-control input-sm" type="number" step="0.01" value={form.loanAmount} onChange={(e) => setForm({ ...form, loanAmount: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Reg. Fees</label>
                <input className="form-control input-sm" type="number" step="0.01" value={form.regFees} onChange={(e) => setForm({ ...form, regFees: e.target.value })} />
              </div>
              <div className="col-md-2 form-group">
                <label>Payment Mode</label>
                <select
                  className="form-control input-sm"
                  value={form.paymentModeGroup}
                  onChange={(e) => {
                    const g = lookups?.bankGroups?.find((x) => String(x.group_code) === e.target.value);
                    setForm({ ...form, paymentModeGroup: e.target.value, paymentModeName: g?.group_name || '', bankCode: '', bankName: '' });
                  }}
                >
                  {(lookups?.bankGroups || []).map((g) => (
                    <option key={g.group_code} value={g.group_code}>{g.group_name}</option>
                  ))}
                </select>
              </div>
            </div>

            {!form.memberId && (
              <div className="row">
                <div className="col-md-4 form-group">
                  <label>Account Head / Ledger</label>
                  <select
                    className="form-control input-sm"
                    value={form.bankCode}
                    onChange={(e) => {
                      const h = heads.find((x) => String(x.account_code) === e.target.value);
                      setForm({ ...form, bankCode: e.target.value, bankName: h?.account_name || '' });
                    }}
                  >
                    {heads.map((h) => (
                      <option key={h.account_code} value={h.account_code}>{h.account_name}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
          <div className="panel-footer">
            <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
              {busy ? 'Saving...' : form.memberId ? 'Update Customer' : 'Save Customer Registration'}
            </button>
            {form.memberId && (
              <button
                className="btn btn-default btn-sm"
                type="button"
                style={{ marginLeft: 8 }}
                onClick={() => setForm(INITIAL)}
              >
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading">
          <h4 className="panel-title">Registered Customers ({rows.length})</h4>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th>Member ID</th>
                <th>Name</th>
                <th>Mobile</th>
                <th>Father Name</th>
                <th>Loan Type</th>
                <th>Plan</th>
                <th>Loan Amt</th>
                <th>Reg Fees</th>
                <th>Branch</th>
                <th>Voucher</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.MemberId}>
                  <td>{r.MemberId}</td>
                  <td>{r.Name}</td>
                  <td>{r.MobileNo}</td>
                  <td>{r.FatherName}</td>
                  <td>{r.LoanType}</td>
                  <td>{r.Prod_Name}</td>
                  <td>{r.LoanAmount}</td>
                  <td>{r.RegFees}</td>
                  <td>{r.Branch}</td>
                  <td>{r.VoucherNos}</td>
                  <td>
                    <button className="btn btn-xs btn-info" onClick={() => handleEdit(r)}>Edit</button>{' '}
                    <button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.MemberId)}>Delete</button>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr><td colSpan={11} className="text-center">No customer registrations found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
