import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';
import { istToday } from '../../utils/dateIst';

export default function HrmAttendancePage() {
  const today = istToday();
  const [employees, setEmployees] = useState([]);
  const [rows, setRows] = useState([]);
  const [isAbsent, setIsAbsent] = useState(false);
  const [empCode, setEmpCode] = useState('');
  const [leaveType, setLeaveType] = useState('Casual Leaves (Annually)');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });

  async function loadAll() {
    const [ini, att] = await Promise.all([apiFetch('/api/hrm/init'), apiFetch('/api/hrm/attendance')]);
    setEmployees(ini.employees || []);
    setRows(att.rows || []);
    if (!empCode && ini.employees?.length) setEmpCode(ini.employees[0].EmpCode);
  }

  useEffect(() => {
    loadAll().catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    const emp = employees.find((x) => x.EmpCode === empCode);
    const empLabel = emp ? `${emp.Name}-(${emp.EmpCode})` : empCode;
    try {
      const res = await apiFetch('/api/hrm/attendance', {
        method: 'POST',
        body: JSON.stringify({ empCode, empLabel, isAbsent, leaveType, startDate, endDate, description }),
      });
      setStatus({ type: 'success', message: res.message });
      setDescription('');
      await loadAll();
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Attendance & Leave Entry" subtitle="HRM / Attendance Master" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Mark Employee Leave / Absent</h4></div>
        <form onSubmit={handleSave}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-3 form-group">
                <label>Entry Mode</label>
                <select className="form-control input-sm" value={isAbsent ? 'absent' : 'leave'} onChange={(e) => setIsAbsent(e.target.value === 'absent')}>
                  <option value="leave">Leave Application</option>
                  <option value="absent">Mark Absent</option>
                </select>
              </div>
              <div className="col-md-4 form-group">
                <label>Employee *</label>
                <select className="form-control input-sm" value={empCode} onChange={(e) => setEmpCode(e.target.value)} required>
                  {employees.map((e) => <option key={e.EmpCode} value={e.EmpCode}>{e.Name}-({e.EmpCode})</option>)}
                </select>
              </div>
              {!isAbsent && (
                <div className="col-md-5 form-group">
                  <label>Leave Type *</label>
                  <select className="form-control input-sm" value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
                    <option value="Casual Leaves (Annually)">Casual Leaves (Annually)</option>
                    <option value="Sick Leave(Annualy)">Sick Leave (Annually)</option>
                    <option value="Previlage Leave">Privilege Leave</option>
                    <option value="Maternity Leave">Maternity Leave</option>
                    <option value="Paternity Leave">Paternity Leave</option>
                    <option value="Mandatory Leave">Mandatory Leave</option>
                    <option value="extra_ordinary_leave">Extra Ordinary Leave</option>
                  </select>
                </div>
              )}
            </div>
            <div className="row">
              <div className="col-md-3 form-group"><label>{isAbsent ? 'Absent Date *' : 'Start Date *'}</label><input type="date" className="form-control input-sm" value={startDate} onChange={(e) => setStartDate(e.target.value)} required /></div>
              {!isAbsent && <div className="col-md-3 form-group"><label>End Date *</label><input type="date" className="form-control input-sm" value={endDate} onChange={(e) => setEndDate(e.target.value)} required /></div>}
              <div className="col-md-6 form-group"><label>Description / Reason</label><input className="form-control input-sm" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
            </div>
          </div>
          <div className="panel-footer">
            <button type="submit" className="btn btn-primary btn-sm">Submit Entry</button>
          </div>
        </form>
      </div>

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Leave / Absent Entries ({rows.length})</h4></div>
        <div className="panel-body table-responsive">
          <table className="table table-bordered table-striped table-condensed">
            <thead><tr><th>Employee</th><th>Type</th><th>Start Date</th><th>End Date</th><th>Casual</th><th>Sick</th><th>Description</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.Id}><td>{r.Emp_Id}</td><td>{r.TpyeOfLeave}</td><td>{r.StartFmt}</td><td>{r.EndFmt}</td><td>{r.CasualLeaves}</td><td>{r.SickLeaves}</td><td>{r.Description}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
