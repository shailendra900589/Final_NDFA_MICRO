import useAutoRead from '../../api/useAutoRead';
import React, { useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';
import { istToday } from '../../utils/dateIst';

export default function CustomerApprovalPage() {
  const [rows, setRows] = useState([]);
  const [memberId, setMemberId] = useState('');
  const [regDate, setRegDate] = useState('');
  const [approvalDate, setApprovalDate] = useState(istToday);
  const [selected, setSelected] = useState([]);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  const loadRows = useAutoRead(
    `/api/members/approvals/customer?memberId=${encodeURIComponent(memberId)}&regDate=${encodeURIComponent(regDate)}`,
    (res) => {
      setRows(res.rows || []);
      setSelected([]);
    },
    setStatus,
    () => { setRows([]); setSelected([]); },
  );


  function isSelected(r) {
    return selected.some((x) => x.memberId === r.Member_Id && x.appNo === r.appNo);
  }

  function toggleRow(r) {
    setSelected((prev) =>
      isSelected(r)
        ? prev.filter((x) => !(x.memberId === r.Member_Id && x.appNo === r.appNo))
        : [...prev, { memberId: r.Member_Id, appNo: r.appNo }]
    );
  }

  async function decide(decision) {
    if (!selected.length) return setStatus({ type: 'warning', message: 'Select atleast one record from list then try again' });
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/approvals/customer', {
        method: 'POST',
        body: JSON.stringify({ items: selected, decision, date: approvalDate }),
      });
      setStatus({ type: 'success', message: res.message });
      await loadRows();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Customer Approval (Level 1)" subtitle="Approval / Customer Approval" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="panel-title">Pending Level-1 Customer Approvals ({rows.length})</h4>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="form-control input-sm" placeholder="Member ID..." value={memberId} onChange={(e) => setMemberId(e.target.value)} />
            <input className="form-control input-sm" type="date" value={regDate} onChange={(e) => setRegDate(e.target.value)} />
            <button className="btn btn-default btn-sm" onClick={() => loadRows()}>Search</button>
          </div>
        </div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead>
              <tr>
                <th style={{ width: 35 }}>
                  <input
                    type="checkbox"
                    checked={rows.length > 0 && selected.length === rows.length}
                    onChange={(e) => setSelected(e.target.checked ? rows.map((r) => ({ memberId: r.Member_Id, appNo: r.appNo })) : [])}
                  />
                </th>
                <th>Member ID</th>
                <th>App No</th>
                <th>Name</th>
                <th>Father Name</th>
                <th>Mobile</th>
                <th>Aadhaar</th>
                <th>Branch</th>
                <th>Plan</th>
                <th>Amount</th>
                <th>Reg Date</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.Member_Id}_${r.appNo}`}>
                  <td><input type="checkbox" checked={isSelected(r)} onChange={() => toggleRow(r)} /></td>
                  <td>{r.Member_Id}</td>
                  <td>{r.appNo}</td>
                  <td>{r.Name}</td>
                  <td>{r.f_name}</td>
                  <td>{r.mobile}</td>
                  <td>{r.AdharNo}</td>
                  <td>{r.Branch}</td>
                  <td>{r.Prod_Name}</td>
                  <td>{r.Prod_Amo}</td>
                  <td>{r.regDate}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={11} className="text-center">No customers awaiting Level-1 approval.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="panel-footer" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <label style={{ margin: 0 }}>Approval Date:</label>
          <input type="date" className="form-control input-sm" style={{ width: 160 }} value={approvalDate} onChange={(e) => setApprovalDate(e.target.value)} />
          <button className="btn btn-success btn-sm" disabled={busy || !selected.length} onClick={() => decide('approve')}>
            Approve Selected ({selected.length})
          </button>
          <button className="btn btn-danger btn-sm" disabled={busy || !selected.length} onClick={() => decide('disapprove')}>
            Disapprove Selected
          </button>
        </div>
      </div>
    </div>
  );
}
