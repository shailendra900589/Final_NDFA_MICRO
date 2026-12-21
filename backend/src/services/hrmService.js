'use strict';

const Decimal = require('decimal.js');
const { pool, withTransaction } = require('../config/db');
const { parseFlexibleDate, getIstNowParts, getHeaderClockDash } = require('../utils/dates');
const { getCallerUser, getScopedBranches } = require('./membersService');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');

function roundHalfEven(v, dp = 2) {
  return new Decimal(v || 0).toDecimalPlaces(dp, Decimal.ROUND_HALF_EVEN);
}

async function getHrmInit(username) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const caller = scope.caller;
  const branches = scope.branches;
  const branchNames = branches.map((b) => String(b.Branch || '').trim()).filter(Boolean);
  const empClause = !scope.isAdmin
    ? (branchNames.length
      ? ` WHERE TRIM(UPPER(Branch)) IN (${branchNames.map(() => '?').join(',')})`
      : " WHERE 1=0")
    : '';
  const empParams = !scope.isAdmin ? branchNames : [];
  const [designations] = await pool.query('SELECT Id, Designation, IsActive FROM mst_empdesignation WHERE IFNULL(IsActive, 1) = 1 ORDER BY Designation');
  const [employees] = await pool.query(
    `SELECT SrNo, EmpCode, Branch, Designation, Name, FatherName, MobileNo, EmailId,
            DATE_FORMAT(Dob, '%Y-%m-%d') AS DobIso, DATE_FORMAT(JoiningDate, '%Y-%m-%d') AS JoinIso,
            BasicSalary, CasualLeaves, SickLeaves, fixed_allowance, fixed_deduction, income_tax,
            nomonth_fixeddeduction, nomonth_incometax, privilege_leave, maternity_leave, paternity_leave,
            mandatory_leave, extra_ordinary_leave, Photo, AadharNo, PanNo, Address, City, State, PinCode, Nationality, PrevExp
     FROM tblemployeeregistration${empClause} ORDER BY SrNo DESC`,
    empParams
  );
  const [salaryHeads] = await pool.query('SELECT * FROM mst_salaryadditions ORDER BY Type, HeadName');
  const [deducHeads] = await pool.query('SELECT deduc FROM deduction_master ORDER BY deduc');
  const [agents] = await pool.query("SELECT FO_ID, Name, Branch, CONCAT(FO_ID, '; ', Name) AS FO_ID_Name FROM agent_master WHERE FO_ID <> '09999999' ORDER BY Name");
  return {
    serverTime: getHeaderClockDash(new Date()),
    branches,
    designations,
    employees,
    salaryHeads,
    deducHeads,
    agents,
    userCode: caller.userCode,
  };
}

// ---------- 1. Employee Designation ----------
async function listDesignations() {
  const [rows] = await pool.query('SELECT * FROM mst_empdesignation ORDER BY Id DESC');
  return rows;
}
async function saveDesignation({ id = '', designation }) {
  if (!designation?.trim()) throw new Error('Designation name is required.');
  if (id) {
    await pool.query('UPDATE mst_empdesignation SET Designation = ? WHERE Id = ?', [designation.trim(), Number(id)]);
    return 'Record Successfully Updated !!!';
  }
  await pool.query('INSERT INTO mst_empdesignation (Designation, IsActive, EntryDate) VALUES (?, 1, NOW(3))', [designation.trim()]);
  return 'Record Saved Successfully !';
}
async function deleteDesignation(id) {
  await pool.query('DELETE FROM mst_empdesignation WHERE Id = ?', [Number(id)]);
  return 'Record Deleted Successfully !';
}

// ---------- 2. Employee Registration ----------
async function getNextEmpCode() {
  const [rows] = await pool.query('SELECT IFNULL(MAX(SrNo), 0) + 1 AS nxt FROM tblemployeeregistration');
  return `EMP${String(rows[0].nxt).padStart(4, '0')}`;
}

async function saveEmployee(payload, photoFile = null) {
  const empCode = payload.empCode || (await getNextEmpCode());
  const dobIso = parseFlexibleDate(payload.dob)?.isoDate || null;
  const joinIso = parseFlexibleDate(payload.joiningDate)?.isoDate || getIstNowParts(new Date()).isoDate;

  if (payload.srNo) {
    await pool.query(
      `UPDATE tblemployeeregistration SET
         Branch=?, Designation=?, Name=?, FatherName=?, MobileNo=?, Dob=?, Address=?, City=?, State=?, PinCode=?,
         EmailId=?, PrevExp=?, JoiningDate=?, BasicSalary=?, CasualLeaves=?, SickLeaves=?, AadharNo=?, PanNo=?,
         Nationality=?, fixed_allowance=?, fixed_deduction=?, income_tax=?, nomonth_fixeddeduction=?, nomonth_incometax=?,
         privilege_leave=?, maternity_leave=?, paternity_leave=?, mandatory_leave=?, extra_ordinary_leave=?,
         Photo=COALESCE(?, Photo)
       WHERE SrNo = ?`,
      [
        payload.branch || '', payload.designation || '', payload.name || '', payload.fatherName || '', payload.mobileNo || '',
        dobIso, payload.address || '', payload.city || '', payload.state || '', payload.pinCode || '',
        payload.emailId || '', payload.prevExp || '', joinIso, new Decimal(payload.basicSalary || 0).toFixed(2),
        Number(payload.casualLeaves || 0), Number(payload.sickLeaves || 0), payload.aadharNo || '', payload.panNo || '',
        payload.nationality || 'Indian', new Decimal(payload.fixedAllowance || 0).toFixed(2),
        new Decimal(payload.fixedDeduction || 0).toFixed(2), new Decimal(payload.incomeTax || 0).toFixed(2),
        Number(payload.noMonthFixedDeduction || 0), String(payload.noMonthIncomeTax || '0'),
        Number(payload.privilegeLeave || 0), Number(payload.maternityLeave || 0), Number(payload.paternityLeave || 0),
        Number(payload.mandatoryLeave || 0), Number(payload.extraOrdinaryLeave || 0),
        photoFile || null, Number(payload.srNo),
      ]
    );
    return { empCode, message: 'Employee Updated Successfully !' };
  }

  await pool.query(
    `INSERT INTO tblemployeeregistration (
       EmpCode, Branch, Designation, Name, FatherName, MobileNo, Dob, Address, City, State, PinCode,
       EmailId, PrevExp, JoiningDate, BasicSalary, CasualLeaves, SickLeaves, AadharNo, PanNo, Photo,
       IsActive, Nationality, fixed_allowance, nomonth_fixeddeduction, income_tax, fixed_deduction, nomonth_incometax,
       extra_ordinary_leave, privilege_leave, maternity_leave, paternity_leave, mandatory_leave
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      empCode, payload.branch || '', payload.designation || '', payload.name || '', payload.fatherName || '', payload.mobileNo || '',
      dobIso, payload.address || '', payload.city || '', payload.state || '', payload.pinCode || '',
      payload.emailId || '', payload.prevExp || '', joinIso, new Decimal(payload.basicSalary || 0).toFixed(2),
      Number(payload.casualLeaves || 0), Number(payload.sickLeaves || 0), payload.aadharNo || '', payload.panNo || '',
      photoFile || 'No file Choosen...', payload.nationality || 'Indian',
      new Decimal(payload.fixedAllowance || 0).toFixed(2), Number(payload.noMonthFixedDeduction || 0),
      new Decimal(payload.incomeTax || 0).toFixed(2), new Decimal(payload.fixedDeduction || 0).toFixed(2),
      String(payload.noMonthIncomeTax || '0'), Number(payload.extraOrdinaryLeave || 0), Number(payload.privilegeLeave || 0),
      Number(payload.maternityLeave || 0), Number(payload.paternityLeave || 0), Number(payload.mandatoryLeave || 0),
    ]
  );
  return { empCode, message: `Employee Registered Successfully (${empCode}) !` };
}

async function deleteEmployee(srNo) {
  await pool.query('DELETE FROM tblemployeeregistration WHERE SrNo = ?', [Number(srNo)]);
  return 'Record Deleted Successfully !';
}

// ---------- 3. Employee Transfer ----------
async function listEmployeeTransfers() {
  const [rows] = await pool.query('SELECT * FROM tblempbranchchange ORDER BY ID DESC LIMIT 5000');
  return rows;
}
async function transferEmployee({ foId, empName, oldBranch, newBranch, centerName }, username) {
  if (!foId || !newBranch) throw new Error('Select Employee and New Branch.');
  return withTransaction(async (conn) => {
    await conn.query('UPDATE agent_master SET Branch = ? WHERE FO_ID = ?', [newBranch, foId]);
    await conn.query(
      'INSERT INTO tblempbranchchange (EmployeeName, OldBranch, NewBranch, CenterName, Date, UserId) VALUES (?, ?, ?, ?, NOW(3), ?)',
      [empName || foId, oldBranch || '', newBranch, centerName || '', username]
    );
    return 'Employee Transferred Successfully !';
  });
}

// ---------- 4. Attendance & Leave ----------
async function listAttendanceLeaves({ empLabel = '', type = '' } = {}) {
  let sql = `SELECT Id, Emp_Id, DATE_FORMAT(Start_Date, '%d-%b-%Y') AS StartFmt, DATE_FORMAT(End_Date, '%d-%b-%Y') AS EndFmt,
                    TpyeOfLeave, Description, CasualLeaves, SickLeaves, privilege_leave, maternity_leave, paternity_leave, mandatory_leave, extra_ordinary_leave
             FROM employeeleave_details WHERE 1=1`;
  const params = [];
  if (empLabel) { sql += ' AND Emp_Id LIKE ?'; params.push(`%${empLabel}%`); }
  if (type === 'Absent') sql += " AND TpyeOfLeave = 'Absent'";
  else if (type === 'Leave') sql += " AND IFNULL(TpyeOfLeave,'') <> 'Absent'";
  sql += ' ORDER BY Id DESC LIMIT 5000';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function markAttendanceOrLeave(payload) {
  const startIso = parseFlexibleDate(payload.startDate)?.isoDate || getIstNowParts(new Date()).isoDate;
  const endIso = payload.isAbsent
    ? new Date(new Date(`${startIso}T00:00:00`).getTime() + 86400000).toISOString().slice(0, 10)
    : (parseFlexibleDate(payload.endDate)?.isoDate || startIso);

  const days = Math.max(1, Math.round((new Date(`${endIso}T00:00:00`) - new Date(`${startIso}T00:00:00`)) / 86400000) + (payload.isAbsent ? 0 : 1));
  const leaveType = payload.isAbsent ? 'Absent' : (payload.leaveType || 'Casual Leaves (Annually)');

  await pool.query(
    `INSERT INTO employeeleave_details (
       Emp_Id, Start_Date, End_Date, TpyeOfLeave, Description, EntryDate,
       CasualLeaves, SickLeaves, privilege_leave, maternity_leave, paternity_leave, mandatory_leave, extra_ordinary_leave
     ) VALUES (?, ?, ?, ?, ?, NOW(3), ?, ?, ?, ?, ?, ?, ?)`,
    [
      payload.empLabel || payload.empCode, startIso, endIso, leaveType, payload.description || '',
      leaveType === 'Casual Leaves (Annually)' ? String(days) : '0',
      leaveType === 'Sick Leave(Annualy)' ? String(days) : '0',
      leaveType === 'Previlage Leave' ? String(days) : '0',
      leaveType === 'Maternity Leave' ? String(days) : '0',
      leaveType === 'Paternity Leave' ? String(days) : '0',
      leaveType === 'Mandatory Leave' ? String(days) : '0',
      leaveType === 'extra_ordinary_leave' ? String(days) : '0',
    ]
  );
  return 'Record Saved Successfully !';
}

// ---------- 5. Salary Additions / Deduction Heads ----------
async function saveSalaryHead({ id = '', headName, amount = 0, type = 'Addition', percentage = 0 }) {
  if (!headName?.trim()) throw new Error('Head Name required.');
  if (id) {
    await pool.query(
      'UPDATE mst_salaryadditions SET HeadName=?, Amount=?, Type=?, Persentage=? WHERE Id=?',
      [headName.trim(), new Decimal(amount || 0).toFixed(2), type, Number(percentage || 0), Number(id)]
    );
    return 'Updated Successfully !';
  }
  await pool.query(
    'INSERT INTO mst_salaryadditions (HeadName, Amount, Type, EntryDate, Persentage) VALUES (?, ?, ?, NOW(3), ?)',
    [headName.trim(), new Decimal(amount || 0).toFixed(2), type, Number(percentage || 0)]
  );
  return 'Record Saved Successfully !';
}

async function deleteSalaryHead(id) {
  await pool.query('DELETE FROM mst_salaryadditions WHERE Id = ?', [Number(id)]);
  return 'Deleted Successfully !';
}

async function saveDeductionHead({ deduc }) {
  if (!deduc?.trim()) throw new Error('Deduction head name required.');
  const [dup] = await pool.query('SELECT COUNT(1) AS cnt FROM deduction_master WHERE deduc = ?', [deduc.trim()]);
  if (!Number(dup[0].cnt)) {
    await pool.query('INSERT INTO deduction_master (deduc) VALUES (?)', [deduc.trim()]);
  }
  return 'Record Saved Successfully';
}
async function deleteDeductionHead(deduc) {
  await pool.query('DELETE FROM deduction_master WHERE deduc = ?', [String(deduc)]);
  return 'Record Deleted Successfully !';
}

// ---------- 6. Salary Calculation (frmSalaryCalculation.aspx) ----------
function calculateMonthlySalary({
  basicSalary = 0,
  casualTaken = 0,
  sickTaken = 0,
  sickEntitled = 0,
  additions = [],
  deductions = [],
  fixedAllowance = 0,
  fixedDeduction = 0,
  incomeTax = 0,
  applyDeductions = true,
}) {
  const basic = new Decimal(basicSalary || 0);
  const perDay = basic.div(30);
  const cTaken = Number(casualTaken || 0);
  const sTaken = Number(sickTaken || 0);
  const sEnt = Number(sickEntitled || 0);

  const casDed = cTaken > 0 ? roundHalfEven(perDay.times(cTaken), 2) : new Decimal(0);
  const sickDed = sTaken > sEnt ? roundHalfEven(perDay.times(sTaken - sEnt), 2) : new Decimal(0);

  const addSum = additions.reduce((a, r) => a.plus(new Decimal(r.amount || 0)), new Decimal(0)).plus(applyDeductions ? new Decimal(fixedAllowance || 0) : 0);
  const dedHeadSum = applyDeductions
    ? deductions.reduce((a, r) => a.plus(new Decimal(r.amount || 0)), new Decimal(0)).plus(new Decimal(fixedDeduction || 0)).plus(new Decimal(incomeTax || 0))
    : new Decimal(0);

  const netSalary = basic.plus(addSum).minus(casDed.plus(sickDed).plus(dedHeadSum));
  return {
    basicSalary: basic.toFixed(2),
    casualDeduction: casDed.toFixed(2),
    sickDeduction: sickDed.toFixed(2),
    totalAddition: addSum.toFixed(2),
    totalDeduction: casDed.plus(sickDed).plus(dedHeadSum).toFixed(2),
    netSalary: netSalary.toFixed(2),
  };
}

async function saveSalaryCalculation(payload) {
  const { empCode, month, year } = payload;
  if (!empCode || !month || !year) throw new Error('Select Employee, Year, and Month.');

  const calc = calculateMonthlySalary(payload);
  return withTransaction(async (conn) => {
    await conn.query('DELETE FROM tbl_empsalarydetail WHERE EmpCode = ? AND Month = ? AND Year = ?', [empCode, month, String(year)]);
    await conn.query('DELETE FROM tbl_salaryadditiondetails WHERE EmployeeId = ? AND Month = ? AND Fin_Year = ?', [empCode, month, String(year)]);
    await conn.query('DELETE FROM tbl_salarydeductiondetails WHERE EmpCode = ? AND Month = ? AND Fin_Year = ?', [empCode, month, String(year)]);

    const [maxS] = await conn.query('SELECT IFNULL(MAX(SrNo), 0) + 1 AS sid FROM tbl_empsalarydetail FOR UPDATE');
    const salaryId = Number(maxS[0].sid);

    await conn.query(
      `INSERT INTO tbl_empsalarydetail (
         SalaryId, EmpCode, Month, Year, BasicSalary, TotalLeaveTakenCasual, TotalLeaveTakenSick,
         CasualLeaveDeduction, SickLeaveDeduction, TotalAddtion, TotalDeduction, TotalSalary,
         FixedAllowance, FixedDeductionAmount, IncomeTax, NoOfLeave, LeaveAmount, PaymentDate, EntryDate
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), NOW(3))`,
      [
        salaryId, empCode, month, String(year), calc.basicSalary,
        Number(payload.casualTaken || 0), Number(payload.sickTaken || 0),
        calc.casualDeduction, calc.sickDeduction, calc.totalAddition, calc.totalDeduction, calc.netSalary,
        new Decimal(payload.fixedAllowance || 0).toFixed(2), Math.round(Number(payload.fixedDeduction || 0)),
        Math.round(Number(payload.incomeTax || 0)), Number(payload.casualTaken || 0), calc.casualDeduction,
      ]
    );

    for (const a of (payload.additions || [])) {
      if (Number(a.amount || 0) > 0) {
        await conn.query(
          'INSERT INTO tbl_salaryadditiondetails (SalaryId, HeadName, Month, Fin_Year, Amount, EmployeeId) VALUES (?, ?, ?, ?, ?, ?)',
          [salaryId, a.headName, month, String(year), new Decimal(a.amount).toFixed(2), empCode]
        );
      }
    }
    for (const d of (payload.deductions || [])) {
      if (Number(d.amount || 0) > 0) {
        await conn.query(
          'INSERT INTO tbl_salarydeductiondetails (SalaryId, HeadName, Amount, Month, Fin_Year, EmpCode) VALUES (?, ?, ?, ?, ?, ?)',
          [salaryId, d.headName, new Decimal(d.amount).toFixed(2), month, String(year), empCode]
        );
      }
    }

    return { salaryId, ...calc, message: 'Salary Detail Saved Successfully !' };
  });
}

// ---------- 7. HRM Reports ----------
async function getSalaryReport({ branch = 'All', month = '', year = '', empCode = '' } = {}, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  let sql = `SELECT s.*, e.Name, e.Branch, e.Designation
             FROM tbl_empsalarydetail s
             LEFT JOIN tblemployeeregistration e ON e.EmpCode COLLATE utf8mb4_general_ci = s.EmpCode COLLATE utf8mb4_general_ci
             WHERE 1=1`;
  const params = [];
  if (!scope.isAdmin) {
    const allowedNames = scope.branches.map((b) => String(b.Branch || '').trim()).filter(Boolean);
    const reqB = String(branch || '').trim().toUpperCase();
    if (reqB && reqB !== 'ALL' && allowedNames.includes(reqB)) {
      sql += ' AND UPPER(TRIM(e.Branch)) = ?';
      params.push(reqB);
    } else if (allowedNames.length) {
      sql += ` AND UPPER(TRIM(e.Branch)) IN (${allowedNames.map(() => '?').join(',')})`;
      params.push(...allowedNames);
    } else {
      sql += ' AND 1=0';
    }
  } else if (branch && branch !== 'All') { sql += ' AND UPPER(TRIM(e.Branch)) = UPPER(TRIM(?))'; params.push(String(branch)); }
  if (month) { sql += ' AND s.Month = ?'; params.push(String(month)); }
  if (year) { sql += ' AND s.Year = ?'; params.push(String(year)); }
  if (empCode) { sql += ' AND s.EmpCode = ?'; params.push(String(empCode)); }
  sql += ' ORDER BY s.SrNo DESC LIMIT 5000';
  const [rows] = await pool.query(sql, params);
  const netTotal = rows.reduce((a, r) => a.plus(new Decimal(r.TotalSalary || 0)), new Decimal(0)).toFixed(2);
  return { rows, netTotal };
}

module.exports = {
  getHrmInit,
  listDesignations,
  saveDesignation,
  deleteDesignation,
  getNextEmpCode,
  saveEmployee,
  deleteEmployee,
  listEmployeeTransfers,
  transferEmployee,
  listAttendanceLeaves,
  markAttendanceOrLeave,
  saveSalaryHead,
  deleteSalaryHead,
  saveDeductionHead,
  deleteDeductionHead,
  calculateMonthlySalary,
  saveSalaryCalculation,
  getSalaryReport,
};
