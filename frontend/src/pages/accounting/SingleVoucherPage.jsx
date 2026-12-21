import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

import ReceiptDesk from './ReceiptDesk';
import PaymentDesk from './PaymentDesk';

const TITLES = {
  'cash-receipt': 'Receipt Voucher',
  'cash-payment': 'Payment Voucher',
  'bank-receipt': 'Bank Receipt Voucher',
  'bank-payment': 'Bank Payment Voucher',
};

export default function SingleVoucherPage({ type = 'cash-receipt' }) {
  const [classic, setClassic] = useState(false);
  if (type.endsWith('-receipt') && !classic) return <ReceiptDesk key={type} type={type} legacy={() => setClassic(true)} />;
  if (type.endsWith('-payment') && !classic) return <PaymentDesk key={type} type={type} legacy={() => setClassic(true)} />;
  return <><LegacyVoucher key={type} type={type} />{classic && <button className="btn btn-primary" onClick={() => setClassic(false)}>View Register</button>}</>;
}

function LegacyVoucher({ type }) {
  const isBank = type.startsWith('bank');
  const [init, setInit] = useState(null);
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [parties, setParties] = useState([]);
  const [banks, setBanks] = useState([]);
  const [bankCode, setBankCode] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountCode, setAccountCode] = useState('');
  const [accountName, setAccountName] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [narration, setNarration] = useState('');
  const [amount, setAmount] = useState('');
  const [balanceText, setBalanceText] = useState('0.00');
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadVouchers(bId = branchId, d = date) {
    if (!bId) return;
    const res = await apiFetch(`/api/accounting/vouchers?type=${type}&branchId=${encodeURIComponent(bId)}&date=${encodeURIComponent(d)}`);
    setRows(res.rows || []);
  }

  useEffect(() => {
    setStatus({ type: '', message: '' });
    apiFetch('/api/accounting/init')
      .then((res) => {
        setInit(res);
        setBranchId((prev) => prev || res.branches?.[0]?.Branch_ID || '');
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [type]);

  useEffect(() => {
    if (!branchId) return;
    Promise.all([
      apiFetch(`/api/accounting/branch-accounts?branchId=${encodeURIComponent(branchId)}`),
      loadVouchers(branchId, date),
    ])
      .then(([acc]) => {
        setParties(acc.parties || []);
        const bList = (acc.banks || []).filter((x) => isBank ? Number(x.group_code) !== 7 : Number(x.group_code) === 7);
        setBanks(bList);
        if (bList.length) {
          setBankCode(String(bList[0].account_code));
          setBankName(bList[0].account_name);
        }
        if (acc.parties?.length) {
          setAccountCode(String(acc.parties[0].account_code));
          setAccountName(acc.parties[0].account_name);
        }
      })
      .catch(() => {});
  }, [branchId, type, date]);

  useEffect(() => {
    if (!branchId || !bankCode) return;
    apiFetch(`/api/accounting/account-balance?branchId=${encodeURIComponent(branchId)}&accountCode=${bankCode}`)
      .then((res) => setBalanceText(`${res.absBalance} ${res.drCr}`))
      .catch(() => {});
  }, [branchId, bankCode]);

  async function handleSave(e) {
    e.preventDefault();
    try {
      const res = await apiFetch(`/api/accounting/vouchers/${type}`, {
        method: 'POST',
        body: JSON.stringify({ branchId, date, bankCode, bankName, accountCode, accountName, chequeNo, chequeDate, narration, amount }),
      });
      setStatus({ type: 'success', message: res.message });
      setAmount('');
      setNarration('');
      await loadVouchers(branchId, date);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function handleDelete(entryId) {
    if (!window.confirm('Delete this voucher?')) return;
    try {
      const res = await apiFetch(`/api/accounting/vouchers/${type}/${entryId}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await loadVouchers(branchId, date);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  const total = rows.reduce((a, r) => a + Number(r.amount || 0), 0).toFixed(2);

  return (
    <div>
      <PageHeader title={TITLES[type]} subtitle={`Accounts / ${TITLES[type]}`} />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between' }}>
          <h4 className="panel-title">New {TITLES[type]}</h4>
          <span className="label label-info">{isBank ? 'Bank' : 'Cash'} Balance: Rs. {balanceText}</span>
        </div>
        <form onSubmit={handleSave}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Branch *</label>
                <select className="form-control input-sm" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch}</option>)}
                </select>
              </div>
              <div className="col-md-2 form-group">
                <label>Voucher Date *</label>
                <input type="date" className="form-control input-sm" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              {isBank && (
                <div className="col-md-3 form-group">
                  <label>Bank Account *</label>
                  <select
                    className="form-control input-sm"
                    value={bankCode}
                    onChange={(e) => {
                      const b = banks.find((x) => String(x.account_code) === e.target.value);
                      setBankCode(e.target.value);
                      setBankName(b?.account_name || '');
                    }}
                  >
                    {banks.map((b) => <option key={b.account_code} value={b.account_code}>{b.account_name}</option>)}
                  </select>
                </div>
              )}
              <div className="col-md-4 form-group">
                <label>Account Head / Party *</label>
                <select
                  className="form-control input-sm"
                  value={accountCode}
                  onChange={(e) => {
                    const p = parties.find((x) => String(x.account_code) === e.target.value);
                    setAccountCode(e.target.value);
                    setAccountName(p?.account_name || '');
                  }}
                >
                  {parties.map((p) => <option key={p.account_code} value={p.account_code}>{p.account_name} ({p.account_code})</option>)}
                </select>
              </div>
            </div>

            <div className="row">
              <div className="col-md-2 form-group"><label>Amount *</label><input type="number" step="0.01" className="form-control input-sm" value={amount} onChange={(e) => setAmount(e.target.value)} required /></div>
              <div className="col-md-4 form-group"><label>Narration *</label><input className="form-control input-sm" value={narration} onChange={(e) => setNarration(e.target.value)} required /></div>
              {isBank && (
                <>
                  <div className="col-md-3 form-group"><label>Cheque / UTR No</label><input className="form-control input-sm" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} /></div>
                  <div className="col-md-3 form-group"><label>Cheque Date</label><input type="date" className="form-control input-sm" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} /></div>
                </>
              )}
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">Save Voucher</button>
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Vouchers on {date} ({rows.length}) â€” Total: Rs. {total}</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr><th>Voucher #</th><th>Date</th>{isBank && <th>Bank</th>}<th>Account</th><th>Narration</th><th>Amount</th><th>Action</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.entryid}>
                  <td>{r.voucherno}</td>
                  <td>{r.date1 ? String(r.date1).slice(0, 10) : ''}</td>
                  {isBank && <td>{r.bank_name}</td>}
                  <td>{r.account_name}</td>
                  <td>{r.narration}</td>
                  <td>{r.amount}</td>
                  <td><button className="btn btn-xs btn-danger" onClick={() => handleDelete(r.entryid)}>Delete</button></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={isBank ? 7 : 6} className="text-center">No vouchers on {date}.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
