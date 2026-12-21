import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../api/client';
import StatusAlert from '../../components/StatusAlert';
import { LEGACY_REG_CSS, SearchableSelect } from '../members/MemberWizardComponents';
import { getLiveClockUpper } from '../reports/MandatesReportPage';

const REV_CSS = `
  ${LEGACY_REG_CSS}
  .nd-rev-filter-card {
    background: #f5f6f8;
    border: 1px solid #d5d8dc;
    border-radius: 3px;
    padding: 12px 16px 10px 16px;
    margin-bottom: 14px;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
  }
  .nd-rev-filter-card label.nd-lbl {
    display: block;
    font-size: 11px;
    font-weight: 700;
    color: #3a3f45;
    text-transform: uppercase;
    margin-bottom: 5px;
  }
  .nd-rev-tbl thead th {
    background: #de3e07 !important;
    color: #ffffff !important;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    white-space: nowrap;
    vertical-align: middle !important;
    border-color: #c73706 !important;
  }
  .nd-rev-tbl tbody td {
    font-size: 12px;
    vertical-align: middle !important;
    color: #330099;
    white-space: nowrap;
  }
`;

function csvCell(val) {
  let s = String(val ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Recovery Delete (RecoveryReverse.aspx / RECOVERY DELETE) utility and audit grid.
 * Displays complete loan collection receipts for the selected branch/loan and safely
 * reverses a single collection row alongside its EMI card and accounting vouchers.
 */
export default function RecoveryReversePage() {
  const [clock, setClock] = useState(getLiveClockUpper);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [loans, setLoans] = useState([]);
  const [loanId, setLoanId] = useState('ALL');
  const [rows, setRows] = useState([]);
  const [quickFilter, setQuickFilter] = useState('');
  const [loadingRows, setLoadingRows] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [status, setStatus] = useState({ type: '', message: '' });

  const loadSeqRef = useRef(0);
  const rowSeqRef = useRef(0);

  useEffect(() => {
    const id = setInterval(() => setClock(getLiveClockUpper()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    apiFetch('/api/recovery/init')
      .then((res) => {
        const list = res.branches || [];
        setBranches(list);
        setBranchId((prev) => prev || list[0]?.Branch_ID || '');
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  useEffect(() => {
    if (!branchId) return;
    const seq = ++loadSeqRef.current;
    apiFetch(`/api/recovery/filters?branchId=${encodeURIComponent(branchId)}`)
      .then((res) => {
        if (loadSeqRef.current !== seq) return;
        setLoans(res.loans || []);
      })
      .catch((err) => {
        if (loadSeqRef.current !== seq) return;
        setStatus({ type: 'danger', message: err.message });
      });
  }, [branchId]);

  const fetchRows = useCallback(async (targetBranchId, targetLoanId) => {
    if (!targetBranchId) {
      setRows([]);
      return;
    }
    const seq = ++rowSeqRef.current;
    setLoadingRows(true);
    try {
      const res = await apiFetch(
        `/api/recovery/utils/reverse-dates?branchId=${encodeURIComponent(targetBranchId)}&loanId=${encodeURIComponent(targetLoanId || 'ALL')}`
      );
      if (rowSeqRef.current !== seq) return;
      setRows(res.rows || []);
    } catch (err) {
      if (rowSeqRef.current !== seq) return;
      setStatus({ type: 'danger', message: err.message });
      setRows([]);
    } finally {
      if (rowSeqRef.current === seq) setLoadingRows(false);
    }
  }, []);

  useEffect(() => {
    fetchRows(branchId, loanId);
  }, [branchId, loanId, fetchRows]);

  const branchOpts = useMemo(
    () => branches.map((b) => ({ value: String(b.Branch_ID), label: String(b.Branch || b.Branch_ID).toUpperCase() })),
    [branches]
  );

  const loanOpts = useMemo(
    () => [
      { value: 'ALL', label: '-- ALL BRANCH LOANS (RECENT 500 RECEIPTS) --' },
      ...loans.map((l) => ({ value: String(l.LoanId), label: String(l.LoanName || l.LoanId).toUpperCase() })),
    ],
    [loans]
  );

  const filteredRows = useMemo(() => {
    const q = quickFilter.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      String(r.customerId || '').toLowerCase().includes(q)
      || String(r.loanId || '').toLowerCase().includes(q)
      || String(r.customerName || '').toLowerCase().includes(q)
      || String(r.paymentDateDisplay || r.InsDate1 || '').toLowerCase().includes(q)
      || String(r.voucherId || '').toLowerCase().includes(q)
    );
  }, [rows, quickFilter]);

  const totalPaidSum = useMemo(
    () => filteredRows.reduce((acc, r) => acc + Number(r.totalPaid || 0), 0),
    [filteredRows]
  );

  async function handleDeleteRow(row) {
    const amtText = Number(row.totalPaid || 0).toFixed(2);
    const ok = window.confirm(
      `Delete recovery for ${row.loanId} (${row.customerName}) on ${row.paymentDateDisplay} for Rs. ${amtText} [${row.voucherId}]?`
    );
    if (!ok) return;

    setDeletingId(row.id || `${row.loanId}_${row.paymentDate}`);
    try {
      const res = await apiFetch('/api/recovery/utils/reverse-recovery', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          loanId: row.loanId,
          payDate: row.paymentDate || row.InsDate,
          paymentDetId: row.id || null,
        }),
      });
      setStatus({ type: 'success', message: res.message || 'Sucessfully Reversed..' });
      await fetchRows(branchId, loanId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setDeletingId(null);
    }
  }

  function handleExportCsv() {
    if (!filteredRows.length) return;
    const headers = ['S NO', 'CUSTOMER ID', 'LOAN ID', 'CUSTOMER NAME', 'PAYMENT DATE', 'TOTALPAID', 'VOUCHER ID'];
    const lines = [headers.map(csvCell).join(',')];
    filteredRows.forEach((r, idx) => {
      lines.push(
        [
          idx + 1,
          r.customerId,
          r.loanId,
          r.customerName,
          r.paymentDateDisplay || r.InsDate1,
          Number(r.totalPaid || 0).toFixed(2),
          r.voucherId,
        ].map(csvCell).join(',')
      );
    });
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recovery-delete-${loanId || branchId || 'report'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="nd-reg-page">
      <style>{REV_CSS}</style>

      <div className="nd-reg-topbar">
        <h3 className="nd-reg-heading">RECOVERY DELETE</h3>
        <span style={{ fontSize: 12, fontWeight: 600, color: '#444' }}>{clock}</span>
      </div>

      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="nd-rev-filter-card">
        <div className="row">
          <div className="col-sm-3 col-md-3 form-group" style={{ marginBottom: 4 }}>
            <label className="nd-lbl">BRANCH</label>
            <SearchableSelect
              value={branchId}
              options={branchOpts}
              placeholder="SELECT BRANCH"
              uppercaseDisplay
              onChange={(val) => {
                setBranchId(val);
                setLoanId('ALL');
                setQuickFilter('');
              }}
            />
          </div>
          <div className="col-sm-6 col-md-5 form-group" style={{ marginBottom: 4 }}>
            <label className="nd-lbl">LOANID</label>
            <SearchableSelect
              value={loanId}
              options={loanOpts}
              placeholder="SELECT LOANID"
              uppercaseDisplay
              onChange={(val) => setLoanId(val || 'ALL')}
            />
          </div>
        </div>
      </div>

      <div className="nd-black-panel">
        <div className="nd-black-panel-head" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span>RECOVERY DELETE</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, fontWeight: 500, color: '#e2e8f0' }}>
              {filteredRows.length} Records &middot; Total Paid: Rs. {totalPaidSum.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <input
              id="rev-quick-filter"
              type="text"
              className="form-control input-sm"
              style={{ width: 210, height: 26, fontSize: 11, background: '#fff', color: '#111' }}
              placeholder="Search Voucher / Date / Loan..."
              value={quickFilter}
              onChange={(e) => setQuickFilter(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-success btn-xs"
              style={{ fontWeight: 600 }}
              disabled={!filteredRows.length}
              onClick={handleExportCsv}
            >
              Export CSV
            </button>
          </div>
        </div>

        <div style={{ padding: 12 }}>
          <div className="table-responsive" style={{ maxHeight: 560, overflowY: 'auto' }}>
            <table className="table table-bordered table-hover table-condensed nd-rev-tbl" style={{ marginBottom: 0 }}>
              <thead>
                <tr>
                  <th style={{ width: 64 }}>S NO</th>
                  <th>CUSTOMER ID</th>
                  <th>LOAN ID</th>
                  <th>CUSTOMER NAME</th>
                  <th>PAYMENT DATE</th>
                  <th style={{ textAlign: 'right' }}>TOTALPAID</th>
                  <th>VOUCHER ID</th>
                  <th style={{ width: 80, textAlign: 'center' }} />
                </tr>
              </thead>
              <tbody>
                {loadingRows && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 18, color: '#555' }}>
                      Loading recovery records...
                    </td>
                  </tr>
                )}
                {!loadingRows && !filteredRows.length && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 18, color: '#64748b' }}>
                      No recovery collections found for the selected filter.
                    </td>
                  </tr>
                )}
                {!loadingRows && filteredRows.map((r, idx) => {
                  const rowKey = r.id || `${r.loanId}_${r.paymentDate}_${idx}`;
                  const isBusy = deletingId === (r.id || `${r.loanId}_${r.paymentDate}`);
                  return (
                    <tr key={rowKey}>
                      <td>{idx + 1}</td>
                      <td>{r.customerId}</td>
                      <td>{r.loanId}</td>
                      <td>{r.customerName}</td>
                      <td>{r.paymentDateDisplay || r.InsDate1}</td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {Number(r.totalPaid || 0).toFixed(2)}
                      </td>
                      <td>{r.voucherId}</td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          style={{ background: '#2c6fb8', borderColor: '#255d9a', padding: '2px 10px', fontSize: 11, fontWeight: 600 }}
                          disabled={Boolean(deletingId)}
                          onClick={() => handleDeleteRow(r)}
                        >
                          {isBusy ? '...' : 'Delete'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {filteredRows.length > 0 && (
                <tfoot>
                  <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                    <td colSpan={5} style={{ textAlign: 'right', color: '#1e293b' }}>
                      Total ({filteredRows.length}):
                    </td>
                    <td style={{ textAlign: 'right', color: '#1e293b', fontVariantNumeric: 'tabular-nums' }}>
                      {totalPaidSum.toFixed(2)}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
