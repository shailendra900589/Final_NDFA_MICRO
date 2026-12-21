import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser, pickInitialBranchName } from '../../utils/branchAccess';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const TITLES = {
  employees: 'Employee Register Report',
  'salary-details': 'Employee Salary Details Report',
  leave: 'Employee Leave Report',
  absent: 'Employee Absent Details Report',
  'salary-report': 'Monthly Salary Report',
};

export default function HrmReportsPage({ reportType = 'employees' }) {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [init, setInit] = useState(null);
  const [rows, setRows] = useState([]);
  const [netTotal, setNetTotal] = useState('0.00');
  const [branch, setBranch] = useState('');
  const [empCode, setEmpCode] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  const version = React.useRef(0);
  const timer = React.useRef(null);
  async function loadData(b = branch, emp = empCode) {
    clearTimeout(timer.current);
    const current = ++version.current;
    const ini = init || (await apiFetch('/api/hrm/init'));
    if (current !== version.current) return;
    if (!init) setInit(ini);
    const effectiveB = b || pickInitialBranchName(user, ini.branches || []) || 'All';
    if (effectiveB !== branch) setBranch(effectiveB);

    if (reportType === 'employees') {
      const list = (ini.employees || []).filter((e) => effectiveB === 'All' || String(e.Branch || '').trim().toUpperCase() === String(effectiveB).trim().toUpperCase());
      setRows(list.filter(row => Object.values(row).join(' ').toLowerCase().includes(emp.trim().toLowerCase())));
    } else if (reportType === 'salary-details' || reportType === 'salary-report') {
      const res = await apiFetch(`/api/hrm/salary/report?branch=${encodeURIComponent(effectiveB)}&empCode=${encodeURIComponent(emp)}`);
      if (current !== version.current) return;
      setRows(res.rows || []);
      setNetTotal(res.netTotal || '0.00');
    } else if (reportType === 'leave' || reportType === 'absent') {
      const t = reportType === 'absent' ? 'Absent' : 'Leave';
      const res = await apiFetch(`/api/hrm/attendance?type=${t}&empLabel=${encodeURIComponent(emp)}`);
      if (current !== version.current) return;
      setRows(res.rows || []);
    }
  }

  useEffect(() => {
    timer.current = setTimeout(() => loadData().catch(err => setStatus({ type: 'danger', message: err.message })), 250);
    return () => { clearTimeout(timer.current); version.current++; };
  }, [branch, empCode, reportType, user]);

  return (
    <div>
      <PageHeader title={TITLES[reportType] || 'HRM Report'} subtitle={`HRM / ${TITLES[reportType]}`} />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <h4 className="panel-title">
            {TITLES[reportType]} ({rows.length}) {(reportType === 'salary-details' || reportType === 'salary-report') ? `— Net Total: Rs. ${netTotal}` : ''}
          </h4>
          <div style={{ display: 'flex', gap: 6 }}>
            <select className="form-control input-sm" value={branch} onChange={(e) => { setBranch(e.target.value); }}>
              {isAdmin && <option value="All">All Branches</option>}
              {(init?.branches || []).map((b) => <option key={b.Branch_ID} value={b.Branch}>{b.Branch}</option>)}
            </select>
            <input className="form-control input-sm" placeholder="Filter Emp Code/Name" value={empCode} onChange={(e) => setEmpCode(e.target.value)} />
            <button className="btn btn-primary btn-sm" onClick={() => loadData(branch, empCode)}>Filter</button>
            <button className="btn btn-default btn-sm" onClick={() => window.print()}>Print</button>
          </div>
        </div>
        <div className="panel-body table-responsive">
          {reportType === 'employees' ? (
            <table className="table table-bordered table-striped table-condensed">
              <thead><tr><th>Code</th><th>Name</th><th>Designation</th><th>Branch</th><th>Mobile</th><th>Joining Date</th><th>Basic Salary</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.SrNo}><td>{r.EmpCode}</td><td>{r.Name}</td><td>{r.Designation}</td><td>{r.Branch}</td><td>{r.MobileNo}</td><td>{r.JoinIso}</td><td>{r.BasicSalary}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (reportType === 'leave' || reportType === 'absent') ? (
            <table className="table table-bordered table-striped table-condensed">
              <thead><tr><th>Employee</th><th>Type</th><th>Start Date</th><th>End Date</th><th>Casual</th><th>Sick</th><th>Description</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.Id}><td>{r.Emp_Id}</td><td>{r.TpyeOfLeave}</td><td>{r.StartFmt}</td><td>{r.EndFmt}</td><td>{r.CasualLeaves}</td><td>{r.SickLeaves}</td><td>{r.Description}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="table table-bordered table-striped table-condensed">
              <thead><tr><th>Salary ID</th><th>Emp Code</th><th>Name</th><th>Branch</th><th>Month/Year</th><th>Basic</th><th>Additions</th><th>Deductions</th><th>Net Pay</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.SrNo}><td>{r.SalaryId}</td><td>{r.EmpCode}</td><td>{r.Name}</td><td>{r.Branch}</td><td>{r.Month} {r.Year}</td><td>{r.BasicSalary}</td><td>{r.TotalAddtion}</td><td>{r.TotalDeduction}</td><td><strong>{r.TotalSalary}</strong></td></tr>
                ))}
              </tbody>
            </table>
          )}
          {!rows.length && <div className="text-center text-muted" style={{ padding: 15 }}>No records found.</div>}
        </div>
      </div>
    </div>
  );
}
