import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import PageHeader from '../../components/PageHeader';
import StatusAlert from '../../components/StatusAlert';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function HrmSalaryCalculationPage() {
  const [init, setInit] = useState(null);
  const [empCode, setEmpCode] = useState('');
  const [month, setMonth] = useState(MONTHS[new Date().getMonth()]);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [casualTaken, setCasualTaken] = useState('0');
  const [sickTaken, setSickTaken] = useState('0');
  const [applyDeductions, setApplyDeductions] = useState(true);
  const [addAmounts, setAddAmounts] = useState({});
  const [dedAmounts, setDedAmounts] = useState({});
  const [calc, setCalc] = useState(null);
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    apiFetch('/api/hrm/init')
      .then((ini) => {
        setInit(ini);
        if (ini.employees?.length) setEmpCode(ini.employees[0].EmpCode);
      })
      .catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, []);

  const emp = init?.employees?.find((e) => e.EmpCode === empCode);
  const addHeads = (init?.salaryHeads || []).filter((h) => h.Type === 'Addition');
  const dedHeads = (init?.salaryHeads || []).filter((h) => h.Type === 'Deduction');

  async function doCalculate() {
    if (!emp) return;
    const res = await apiFetch('/api/hrm/salary/calculate', {
      method: 'POST',
      body: JSON.stringify({
        basicSalary: emp.BasicSalary || 0,
        casualTaken,
        sickTaken,
        sickEntitled: emp.SickLeaves || 0,
        additions: addHeads.map((h) => ({ headName: h.HeadName, amount: addAmounts[h.HeadName] || 0 })),
        deductions: dedHeads.map((h) => ({ headName: h.HeadName, amount: dedAmounts[h.HeadName] || 0 })),
        fixedAllowance: emp.fixed_allowance || 0,
        fixedDeduction: emp.fixed_deduction || 0,
        incomeTax: emp.income_tax || 0,
        applyDeductions,
      }),
    });
    setCalc(res);
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!emp) return;
    try {
      const res = await apiFetch('/api/hrm/salary/save', {
        method: 'POST',
        body: JSON.stringify({
          empCode,
          month,
          year,
          basicSalary: emp.BasicSalary || 0,
          casualTaken,
          sickTaken,
          sickEntitled: emp.SickLeaves || 0,
          additions: addHeads.map((h) => ({ headName: h.HeadName, amount: addAmounts[h.HeadName] || 0 })),
          deductions: dedHeads.map((h) => ({ headName: h.HeadName, amount: dedAmounts[h.HeadName] || 0 })),
          fixedAllowance: emp.fixed_allowance || 0,
          fixedDeduction: emp.fixed_deduction || 0,
          incomeTax: emp.income_tax || 0,
          applyDeductions,
        }),
      });
      setCalc(res);
      setStatus({ type: 'success', message: `${res.message} (Net Pay: Rs. ${res.netSalary})` });
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  return (
    <div>
      <PageHeader title="Monthly Salary Calculation" subtitle="HRM / Salary Calculation" />
      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      <div className="panel panel-default">
        <div className="panel-heading"><h4 className="panel-title">Payroll Calculation Form</h4></div>
        <form onSubmit={handleSave}>
          <div className="panel-body">
            <div className="row">
              <div className="col-md-4 form-group">
                <label>Employee *</label>
                <select className="form-control input-sm" value={empCode} onChange={(e) => setEmpCode(e.target.value)}>
                  {(init?.employees || []).map((e) => <option key={e.EmpCode} value={e.EmpCode}>{e.Name}-({e.EmpCode})</option>)}
                </select>
              </div>
              <div className="col-md-2 form-group">
                <label>Month</label>
                <select className="form-control input-sm" value={month} onChange={(e) => setMonth(e.target.value)}>
                  {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="col-md-2 form-group"><label>Year</label><input className="form-control input-sm" value={year} onChange={(e) => setYear(e.target.value)} /></div>
              <div className="col-md-2 form-group"><label>Casual Taken</label><input type="number" className="form-control input-sm" value={casualTaken} onChange={(e) => setCasualTaken(e.target.value)} /></div>
              <div className="col-md-2 form-group"><label>Sick Taken</label><input type="number" className="form-control input-sm" value={sickTaken} onChange={(e) => setSickTaken(e.target.value)} /></div>
            </div>

            {emp && (
              <div className="alert alert-info" style={{ padding: 8 }}>
                <strong>Branch:</strong> {emp.Branch} | <strong>Designation:</strong> {emp.Designation} | <strong>Basic:</strong> Rs. {emp.BasicSalary} | <strong>Fixed Allow:</strong> Rs. {emp.fixed_allowance || 0} | <strong>Tax:</strong> Rs. {emp.income_tax || 0}
              </div>
            )}

            <div className="row">
              <div className="col-md-6">
                <h5>Additions</h5>
                {addHeads.map((h) => (
                  <div className="form-group" key={h.Id}>
                    <label>{h.HeadName}</label>
                    <input type="number" step="0.01" className="form-control input-sm" value={addAmounts[h.HeadName] ?? h.Amount ?? 0} onChange={(e) => setAddAmounts({ ...addAmounts, [h.HeadName]: e.target.value })} />
                  </div>
                ))}
              </div>
              <div className="col-md-6">
                <h5>Deductions (<label><input type="checkbox" checked={applyDeductions} onChange={(e) => setApplyDeductions(e.target.checked)} /> Apply Deductions</label>)</h5>
                {dedHeads.map((h) => (
                  <div className="form-group" key={h.Id}>
                    <label>{h.HeadName}</label>
                    <input type="number" step="0.01" className="form-control input-sm" value={dedAmounts[h.HeadName] ?? h.Amount ?? 0} onChange={(e) => setDedAmounts({ ...dedAmounts, [h.HeadName]: e.target.value })} />
                  </div>
                ))}
              </div>
            </div>

            {calc && (
              <div className="alert alert-success">
                <strong>Basic:</strong> Rs. {calc.basicSalary} + <strong>Additions:</strong> Rs. {calc.totalAddition} - <strong>Deductions:</strong> Rs. {calc.totalDeduction} = <strong>Net Salary: Rs. {calc.netSalary}</strong>
              </div>
            )}
          </div>
          <div className="panel-footer">
            <button type="button" className="btn btn-info btn-sm" onClick={doCalculate}>Calculate</button>{' '}
            <button type="submit" className="btn btn-success btn-sm">Save Salary</button>
          </div>
        </form>
      </div>
    </div>
  );
}
