'use strict';

const Decimal = require('decimal.js');
const reconcileCardPrincipal = require('./reconcileCardPrincipal');
const loanCardInterest = require('./loanCardInterest');
const ExcelJS = require('exceljs');
const { pool } = require('../config/db');
const { getCallerUser, getScopedBranches, getPostOfficesByPincode } = require('./membersService');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');
const { getCompanyHeader } = require('./printLettersService');
const { getIstNowParts, parseFlexibleDate } = require('../utils/dates');
const { getSetuRuntimeConfig } = require('../config/setu');
const { refreshPredebitNotificationStatus, syncExecutionStatusBatch, formatExecReason } = require('./mandateService');

function toIso(d) {
  if (!d) return '';
  const p = parseFlexibleDate(String(d).trim().slice(0, 10));
  return p ? p.isoDate : String(d).trim().slice(0, 10);
}

function fmtShortDdMmmYy(d) {
  if (!d) return '';
  const iso = d instanceof Date ? getIstNowParts(d).isoDate : toIso(d);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fmtDisp(d);
  const [y, m, day] = iso.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${day}-${months[Number(m) - 1] || m}-${y.slice(-2)}`;
}

function fmtCleanMoney(v) {
  const d = new Decimal(v || 0);
  return d.isInteger() ? d.toFixed(0) : d.toFixed(2);
}

function fmtDisp(d) {
  if (!d) return '';
  if (d instanceof Date) return getIstNowParts(d).ddMmmYyyyDash;
  const s = String(d).trim();
  const p = parseFlexibleDate(s.slice(0, 10));
  return p?.ddMmmYyyySlash ? p.ddMmmYyyySlash.replace(/\//g, '-') : s.slice(0, 10);
}

function fmtMoney(v) {
  return new Decimal(v || 0).toFixed(2);
}

function fmtSpaceUpper(d) {
  if (!d) return '';
  if (d instanceof Date) return getIstNowParts(d).ddMmmYyyySpaceUpper;
  const s = String(d).trim();
  const p = parseFlexibleDate(s.slice(0, 10));
  if (p?.ddMmmYyyySlash) return p.ddMmmYyyySlash.replace(/\//g, ' ').toUpperCase();
  return s.slice(0, 10).toUpperCase();
}

function fmtDashUpper(d) {
  if (!d) return '';
  return fmtDisp(d).toUpperCase();
}

function normalizeDocUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || s.startsWith('/')) return s;
  const cleaned = s.replace(/^~[/\\]+/, '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (cleaned.toLowerCase().startsWith('documentupload/')) return `/${cleaned}`;
  if (cleaned.toLowerCase().startsWith('employeephoto/')) return `/${cleaned}`;
  return `/DocumentUpload/${cleaned}`;
}

function diffDaysIso(laterIso, earlierIso) {
  if (!laterIso || !earlierIso) return '';
  const [y1, m1, d1] = String(laterIso).split('-').map(Number);
  const [y2, m2, d2] = String(earlierIso).split('-').map(Number);
  if (!y1 || !y2) return '';
  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000);
}

function fmtDdMmYyyy8(raw) {
  const s = String(raw || '').trim();
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 8)}`;
  const iso = toIso(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-');
    return `${d}-${m}-${y}`;
  }
  return s;
}

function fmtDdMmYyyySlash(val) {
  if (!val) return '';
  if (val instanceof Date) return getIstNowParts(val).ddMmYyyySlash;
  const s = String(val).trim();
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 2)}/${s.slice(2, 4)}/${s.slice(4, 8)}`;
  const p = parseFlexibleDate(s.slice(0, 10));
  if (p?.isoDate) {
    const [y, m, d] = p.isoDate.split('-');
    return `${d}/${m}/${y}`;
  }
  return s.slice(0, 10);
}

function fmtDdMmYyyyTimeIst(val) {
  if (!val) return '';
  const dt = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(dt.getTime())) return fmtDdMmYyyySlash(val);
  const p = getIstNowParts(dt);
  const hh = String(p.hour24 % 12 === 0 ? 12 : p.hour24 % 12).padStart(2, '0');
  const mm = String(p.minute).padStart(2, '0');
  const ampm = p.hour24 >= 12 ? 'PM' : 'AM';
  return `${p.ddMmYyyySlash} ${hh}:${mm} ${ampm}`;
}

function fmtPaiseToRupees(paiseVal) {
  if (paiseVal == null || paiseVal === '') return '';
  const d = new Decimal(paiseVal || 0).div(100);
  return d.isInteger() ? d.toFixed(0) : d.toFixed(2);
}

function getPrintClockNow() {
  const nowIst = getIstNowParts();
  return `${nowIst.ddMmmYyyyDash.toUpperCase()} ${nowIst.ampmTime}`;
}

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const expiryCollector = "COALESCE(NULLIF(TRIM(p.CollectorId), ''), NULLIF(TRIM(m.CollectorId), ''), NULLIF(TRIM(p.Agent_Code), ''))";
const expiryMemberJoin = 'LEFT JOIN memberdetails m ON m.ID = (SELECT MIN(md.ID) FROM memberdetails md WHERE md.Member_Id=p.Member_id AND md.appNo=p.appNo)';
const expiryCollectorName = "(SELECT MAX(NULLIF(TRIM(a.Name),'')) FROM agent_master a WHERE a.FO_ID COLLATE utf8mb4_general_ci = " + expiryCollector + " COLLATE utf8mb4_general_ci)";

async function getReportFilters(username, { reportKey = '', branchId = '', branchName = '', memberId = '', loanStatus = '' } = {}) {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const caller = scope.caller;
  const branches = scope.branches;
  const isAdmin = scope.isAdmin;
  if (!isAdmin) {
    const allowedIds = new Set(scope.allowedBranchIds.map(String));
    const allowedNames = new Set(branches.map((b) => String(b.Branch || '').trim().toUpperCase()));
    if (!branchId || branchId === 'All' || !allowedIds.has(String(branchId))) {
      branchId = branches[0]?.Branch_ID || '__NONE__';
    }
    if (branchName && (branchName === 'All' || !allowedNames.has(String(branchName).trim().toUpperCase()))) {
      branchName = '';
    }
  }

  if (reportKey === 'loan-expiry-report') {
    const branch = buildBranchInClause('p.Branch_ID', scope.branchFilterIds);
    const [assignments] = await pool.query(
      "SELECT p.Branch_ID, p.Member_id AS Member_Id, p.Name, p.Agent_Code AS FO_ID, p.Agent_Name, " +
      expiryCollector + " AS CollectorId, " + expiryCollectorName + " AS CollectorName " +
      "FROM purchase_details p " + expiryMemberJoin +
      " WHERE p.Loan_Status='Sanctioned' AND NOT EXISTS (SELECT 1 FROM client_settled cs WHERE cs.loan_id=p.LoanId)" +
      branch.clause + " ORDER BY p.Member_id", branch.params);
    return { branches, assignments };
  }
  const [loanTypes] = isAdmin
    ? await pool.query('SELECT DISTINCT Tid, Code, LoanType FROM loantype ORDER BY Tid')
    : await pool.query(
        'SELECT DISTINCT Tid, Code, LoanType FROM loantype WHERE Code IN (SELECT LoanType FROM loantypeuser WHERE UserName = ?) ORDER BY Tid',
        [username]
      );

  const [products] = await pool.query("SELECT DISTINCT ProductID, Prod_Name FROM product_master WHERE IFNULL(ProductStatus,'On')='On' ORDER BY Prod_Name");
  if (reportKey === 'default-loan-account' && !products.some(p => p.Prod_Name === 'Fixi Loan'))
    products.push({Prod_Name:'Fixi Loan'});
  const [loanProductsRows] = await pool.query(
    `SELECT DISTINCT Prod_Name
     FROM (
       SELECT DISTINCT Prod_Name FROM product_master WHERE Prod_Name IS NOT NULL AND TRIM(Prod_Name) != ''
       UNION
       SELECT DISTINCT Prod_Name FROM purchase_details WHERE Prod_Name IS NOT NULL AND TRIM(Prod_Name) != ''
     ) p
     ORDER BY Prod_Name ASC`
  );
  const loanProducts = loanProductsRows.map((p) => p.Prod_Name);
  const [purposes] = await pool.query('SELECT DISTINCT Purpose FROM purpose_master ORDER BY Purpose');
  const [statuses] = await pool.query("SELECT DISTINCT mem_status FROM memberdetails WHERE mem_status IS NOT NULL AND mem_status != ''");
  const [users] = await pool.query('SELECT DISTINCT user_code, username, CONCAT(user_code, "; ", username) AS label FROM user_administration ORDER BY user_code');
  const [collectors] = await pool.query('SELECT DISTINCT CollectorId, Name FROM tblcollectorregistration ORDER BY Name');

  const branchCond = branchId && branchId !== 'All'
    ? { sql: 'Branch_ID = ?', val: branchId }
    : (branchName && branchName !== 'All' && branchName !== 'ALL' ? { sql: 'UPPER(Branch) = UPPER(?)', val: branchName } : null);

  const normStatusUpper = String(loanStatus || '').trim().toUpperCase();
  const settledCond = normStatusUpper === 'CLOSE' || normStatusUpper === 'SETTLED'
    ? " AND (UPPER(IFNULL(Loan_Status,'')) = 'SETTLED' OR LoanId IN (SELECT DISTINCT loan_id FROM client_settled))"
    : (normStatusUpper === 'ACTIVE'
        ? " AND UPPER(IFNULL(Loan_Status,'')) != 'SETTLED' AND LoanId NOT IN (SELECT DISTINCT loan_id FROM client_settled)"
        : '');

  const resolvedBranchObj = branchId && branchId !== 'All'
    ? branches.find((b) => String(b.Branch_ID) === String(branchId))
    : null;
  const resolvedBranchName = resolvedBranchObj?.Branch || (branchName && branchName !== 'All' && branchName !== 'ALL' ? branchName : '');

  const [centers] = branchCond
    ? await pool.query(`SELECT DISTINCT Center_code, UPPER(Center_Name) AS Center_Name FROM center_master WHERE ${branchCond.sql} ORDER BY Center_Name`, [branchCond.val])
    : await pool.query('SELECT DISTINCT Center_code, UPPER(Center_Name) AS Center_Name FROM center_master ORDER BY Center_Name LIMIT 5000');

  const [agents] = resolvedBranchName
    ? await pool.query("SELECT DISTINCT FO_ID, CONCAT(FO_ID, '; ', Name) AS FO_ID_Name FROM agent_master WHERE UPPER(TRIM(Branch)) = UPPER(TRIM(?)) ORDER BY Name", [resolvedBranchName])
    : await pool.query("SELECT DISTINCT FO_ID, CONCAT(FO_ID, '; ', Name) AS FO_ID_Name FROM agent_master ORDER BY Name LIMIT 5000");

  const memWhereParts = ['1=1'];
  const memParams = [];
  if (branchCond) {
    memWhereParts.push(branchId && branchId !== 'All' ? 'p.Branch_ID = ?' : 'UPPER(p.Branch) = UPPER(?)');
    memParams.push(branchCond.val);
  }
  if (normStatusUpper === 'CLOSE' || normStatusUpper === 'SETTLED') memWhereParts.push("(UPPER(IFNULL(p.Loan_Status,'')) = 'SETTLED' OR p.LoanId IN (SELECT DISTINCT loan_id FROM client_settled))");
  else if (normStatusUpper === 'ACTIVE') memWhereParts.push("UPPER(IFNULL(p.Loan_Status,'')) != 'SETTLED' AND p.LoanId NOT IN (SELECT DISTINCT loan_id FROM client_settled)");

  const [members] = await pool.query(
    `SELECT DISTINCT p.Member_id AS Member_Id, CONCAT(p.Member_id, '; ', p.Name) AS MemName, p.Name
     FROM purchase_details p
     JOIN memberdetails m
       ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
      AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
     WHERE ${memWhereParts.join(' AND ')}
     ORDER BY p.Member_id ASC LIMIT 5000`,
    memParams
  );

  let loans = [];
  if (memberId && memberId !== 'All') {
    const [lRows] = await pool.query(
      `SELECT DISTINCT LoanId, CONCAT(LoanId, ' / ', Name) AS LoanName FROM purchase_details WHERE Member_id = ?${settledCond} ORDER BY LoanId ASC`,
      [memberId]
    );
    loans = lRows;
  } else if (branchCond) {
    const [lRows] = await pool.query(
      `SELECT DISTINCT LoanId, CONCAT(LoanId, ' / ', Member_id, ' / ', Name) AS LoanName FROM purchase_details WHERE ${branchCond.sql}${settledCond} ORDER BY LoanId DESC LIMIT 10000`,
      [branchCond.val]
    );
    loans = lRows;
  } else {
    const [lRows] = await pool.query(
      `SELECT DISTINCT LoanId, CONCAT(LoanId, ' / ', Member_id, ' / ', Name) AS LoanName FROM purchase_details WHERE 1=1${settledCond} ORDER BY LoanId DESC LIMIT 10000`
    );
    loans = lRows;
  }

  const mcWhere = branchCond
    ? (branchId && branchId !== 'All' ? 'p.Branch_ID = ?' : 'UPPER(p.Branch) = UPPER(?)')
    : '1=1';
  const mcParams = branchCond ? [branchCond.val] : [];
  const [mandateCustomers] = await pool.query(
    `SELECT DISTINCT p.LoanId,
            CONCAT(p.LoanId, ' / ', p.Member_id, ' / ', UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), '')))) AS LoanName,
            p.Member_id,
            UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), ''))) AS Name
     FROM purchase_details p
     INNER JOIN subcriptionreq r ON r.LoanId COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci
     LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                               AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
     WHERE ${mcWhere}
     ORDER BY p.LoanId ASC LIMIT 10000`,
    mcParams
  );
  const [revokeMandateCustomers] = await pool.query(
    `SELECT DISTINCT p.LoanId,
            CONCAT(p.LoanId, ' / ', p.Member_id, ' / ', UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), '')))) AS LoanName,
            p.Member_id,
            UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), ''))) AS Name
     FROM purchase_details p
     LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                               AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
     WHERE ${mcWhere}
       AND (p.LoanId COLLATE utf8mb4_general_ci IN (SELECT DISTINCT LoanId COLLATE utf8mb4_general_ci FROM subcriptionreqrevokehistory)
         OR p.LoanId COLLATE utf8mb4_general_ci IN (SELECT DISTINCT LoanId COLLATE utf8mb4_general_ci FROM subcriptionreq WHERE LOWER(IFNULL(Status,'')) IN ('completed','revoke','revoked')))
     ORDER BY p.LoanId ASC LIMIT 10000`,
    mcParams
  );

  const today = getIstNowParts().isoDate;
  return {
    branches,
    centers,
    agents,
    loanTypes,
    products,
    loanProducts,
    purposes,
    statuses: statuses.map((s) => s.mem_status),
    users,
    collectors,
    paymentModes: [
      { value: '2', label: 'Bank Accounts' },
      { value: '7', label: 'Cash Accounts' },
    ],
    members,
    loans,
    mandateCustomers,
    revokeMandateCustomers,
    defaultFromDate: addDaysIso(today, -30),
    defaultToDate: today,
    company: await getCompanyHeader(),
  };
}

function sumCols(rows, keys) {
  const out = {};
  for (const k of keys) {
    out[k] = rows.reduce((acc, r) => acc.plus(r[k] || 0), new Decimal(0)).toFixed(2);
  }
  return out;
}

/**
 * Executes any migrated report and returns structured headers, rows, totals, and optional multi-section tables.
 */
async function runReport(reportKey, q = {}, username = 'superadmin') {
  const company = await getCompanyHeader();
  const scope = await resolveCallerBranchScope(username, q.branchId, { defaultToFirst: false });
  let branchId = q.branchId && q.branchId !== 'All' ? String(q.branchId).trim() : null;
  let branchName = q.branchName && q.branchName !== 'All' ? String(q.branchName).trim() : null;
  if (!scope.isAdmin) {
    const allowedSet = new Set(scope.allowedBranchIds.map(String));
    const allowedNameSet = new Set(scope.branches.map((b) => String(b.Branch || '').trim().toUpperCase()));
    if (!branchId || !allowedSet.has(branchId)) {
      branchId = scope.allowedBranchIds[0] || '__NONE__';
    }
    if (branchName && !allowedNameSet.has(branchName.toUpperCase())) {
      branchName = scope.branches[0]?.Branch ? String(scope.branches[0].Branch).trim() : '__NONE__';
    }
  }
  const centerName = q.centerName && q.centerName !== 'All' ? String(q.centerName).trim() : null;
  const memberId = q.memberId && q.memberId !== 'All' ? String(q.memberId).trim() : null;
  const loanId = q.loanId && q.loanId !== 'All' ? String(q.loanId).trim() : null;
  const product = q.product && q.product !== 'All' ? String(q.product).trim() : null;
  const loanType = q.loanType && q.loanType !== 'All' ? String(q.loanType).trim() : null;
  const agentCode = q.agentCode && q.agentCode !== 'All' ? String(q.agentCode).trim() : null;
  const collectorCode = q.collectorCode && q.collectorCode !== 'All' ? String(q.collectorCode).trim() : null;
  const bucket = q.bucket && q.bucket !== 'All' && q.bucket !== '0' ? String(q.bucket).trim() : null;
  const npaStatus = q.npaStatus && q.npaStatus !== 'All' ? String(q.npaStatus).trim() : null;
  const status = q.status && q.status !== 'All' ? String(q.status).trim() : null;
  const purpose = q.purpose && q.purpose !== 'All' ? String(q.purpose).trim() : null;
  const paymentMode = q.paymentMode && q.paymentMode !== 'All' ? String(q.paymentMode).trim() : null;
  const search = q.search ? String(q.search).trim() : null;
  const todayIso = getIstNowParts().isoDate;
  const fromDate = toIso(q.fromDate) || null;
  const toDate = toIso(q.toDate) || null;
  const maxRows = Math.min(50000, Math.max(10, Number(q.limit) || 50000));

  /* 1. Loan Card Sheet (exact LoanCard.cs / LoanCard.aspx parity) */
  if (reportKey === 'loan-card') {
    const targetLoan = loanId;
    if (!targetLoan) {
      return {
        reportKey,
        title: 'Loan Card',
        columns: [],
        rows: [],
        grid2Rows: [],
        documents: [],
        summary: {},
        company,
        meta: { note: 'Please select a Customer ID and Loan ID to view the Loan Card.' },
      };
    }

    const [pdRows] = await pool.query(
      `SELECT pd.*,
              CONCAT(IFNULL(pd.Agent_Code, ''), ' / ', IFNULL(pd.Agent_Name, '')) AS AgNae,
              am.Name AS CollectorName,
              CASE WHEN pd.Loan_Status = 'Settled' THEN 'Closed' ELSE 'Active' END AS computedStatus
       FROM purchase_details pd
       LEFT JOIN agent_master am
         ON am.FO_ID COLLATE utf8mb4_general_ci = pd.CollectorId COLLATE utf8mb4_general_ci
       WHERE pd.LoanId = ?
       LIMIT 1`,
      [targetLoan]
    );
    const pd = pdRows[0];
    if (!pd || (!scope.isAdmin && scope.allowedBranchIds.length && !scope.allowedBranchIds.includes(String(pd.Branch_ID || '').trim()))) {
      return {
        reportKey,
        title: 'Loan Card',
        columns: [],
        rows: [],
        grid2Rows: [],
        documents: [],
        summary: {},
        company,
        meta: { note: `No loan found for Loan ID ${targetLoan}.` },
      };
    }

    const targetMember = memberId || pd.Member_id;
    const [[mRows], [settledRows], [mandateRows], [extraSumRows], [lateSumRows], [odSumRows], [payDetRows], [docRows]] = await Promise.all([
      pool.query(
        `SELECT m.*,
                (SELECT st.statename FROM tblstatemaster st WHERE st.StateId=BINARY m.PresentStateCode LIMIT 1) AS CardState,
                (SELECT d.DistrictName FROM tbl_district d WHERE d.Id=BINARY m.PresentDistrict AND d.StateId=BINARY m.PresentStateCode LIMIT 1) AS CardDistrict,
                (SELECT st.statename FROM tblstatemaster st WHERE st.StateId=BINARY m.PermanentStateCode LIMIT 1) AS PermanentStateName,
                (SELECT d.DistrictName FROM tbl_district d WHERE d.Id=BINARY m.PermanentDistrict AND d.StateId=BINARY m.PermanentStateCode LIMIT 1) AS PermanentDistrictName,
                (SELECT st.statename FROM tblstatemaster st WHERE st.StateId=BINARY tg.Guranterpermanentstate LIMIT 1) AS GuarStateName,
                (SELECT d.DistrictName FROM tbl_district d WHERE d.Id=BINARY tg.Guranterpermanentdistrict AND d.StateId=BINARY tg.Guranterpermanentstate LIMIT 1) AS GuarDistrictName,
                (SELECT st.statename FROM tblstatemaster st WHERE st.StateId=BINARY tg.Guranterpresentstate LIMIT 1) AS GuarPresentStateName,
                (SELECT d.DistrictName FROM tbl_district d WHERE d.Id=BINARY tg.Guranterpresentdistrict AND d.StateId=BINARY tg.Guranterpresentstate LIMIT 1) AS GuarPresentDistrictName,
                tg.Pincode AS GuarPin, tg.Guranterpresentpincode AS GuarPresentPin,
                tg.Guranterpermanentstate, tg.Guranterpermanentdistrict,
                tg.Guranterpresentstate, tg.Guranterpresentdistrict,
                tg.Guranterpresentaddress AS GuarantorPresentAddress,
                tg.GuranterName,
                tg.GuarFather AS LinkedGuarantorFather,
                tg.GuranterRelation,
                tg.GuranterMobileNo,
                tg.GuranterAdharNo,
                tg.GuranterAddress
         FROM memberdetails m
         LEFT JOIN tbl_guranterdetail tg
           ON tg.AppId COLLATE utf8mb4_general_ci = m.appNo COLLATE utf8mb4_general_ci
         WHERE m.Member_Id = ? AND m.appNo = ?
         ORDER BY (NULLIF(TRIM(tg.GuranterName), '') IS NULL), tg.Id
         LIMIT 1`,
        [pd.Member_id, pd.appNo]
      ),
      pool.query(
        "SELECT memid, status, DATE_FORMAT(date, '%d-%b-%Y') AS settledDate FROM client_settled WHERE loan_id = ? LIMIT 1",
        [targetLoan]
      ),
      pool.query('SELECT subscription_id, amount, amountRule, frequency FROM subcriptionreq WHERE LoanId = ? ORDER BY Id DESC LIMIT 1', [targetLoan]),
      pool.query("SELECT IFNULL(SUM(paid), 0) AS ExtraPaid FROM loancardsummary WHERE Remark = 'Extra Payment' AND loan_id = ?", [targetLoan]),
      pool.query("SELECT IFNULL(SUM(paid), 0) AS PaidLate FROM loancardsummary WHERE Remark = 'Late Fees' AND loan_id = ?", [targetLoan]),
      pool.query("SELECT IFNULL(SUM(paid), 0) AS OverDueInterestPaid FROM loancardsummary WHERE Remark = 'OverDue Interest' AND loan_id = ?", [targetLoan]),
      pool.query(
        `SELECT mem_id, DATE_FORMAT(payment_date, '%d-%b-%Y') AS payment_date, payment_amt,
                branch, center, loan_id, username, EntryNo, Id, Branch_ID, Center_ID,
                LateFee, PaymentMode, UTRNo, PaymentRemark
         FROM payment_det
         WHERE mem_id = ? AND loan_id = ?
         ORDER BY payment_date ASC, Id ASC`,
        [targetMember, targetLoan]
      ),
      pool.query('SELECT * FROM tbldocuments WHERE Member_Id = ? AND AppNo = ? LIMIT 1', [pd.Member_id, pd.appNo]),
    ]);
    const m = mRows[0] || {};
    const settled = settledRows[0] || null;
    const mandate = mandateRows[0];
    const mandateId = mandate?.subscription_id || '';
    const mandateMaxAmount = mandateId && String(mandate.amountRule).trim().toLowerCase() === 'max'
      && String(mandate.frequency).trim().toLowerCase() === 'as presented' && Number(mandate.amount) > 0
      ? new Decimal(mandate.amount).div(100).toFixed(2)
      : '';

    let [rawSched] = await pool.query(
      `SELECT DISTINCT sNo, InsDate, Princepal, Interest, IFNULL(CollectionCharge,0) AS CollectionCharge, Total, Status,
              IFNULL(arrear, 0) AS arrear, Remark, paDate, PlanMode,
              IFNULL(LateFee, 0) AS LateFee, IFNULL(paid, 0) AS paid, IFNULL(ExtraAmount, 0) AS ExtraAmount
       FROM loancarduser
       WHERE MemID = ? AND loan_id = ?
       ORDER BY CAST(sNo AS UNSIGNED) ASC`,
      [targetMember, targetLoan]
    );
    let isFixedCard = false;
    if (!rawSched.length) {
      const [nonEmi] = await pool.query(
        `SELECT DISTINCT sNo, InsDate, Princepal, Interest, Total, Status,
                IFNULL(arrear, 0) AS arrear, Remark, paDate, PlanMode,
                IFNULL(LateFee, 0) AS LateFee, IFNULL(paid, 0) AS paid, 0 AS ExtraAmount
         FROM nonemi_loancarduser
         WHERE MemID = ? AND loan_id = ?
         ORDER BY CAST(sNo AS UNSIGNED) ASC`,
        [targetMember, targetLoan]
      );
      if (nonEmi.length) {
        rawSched = nonEmi;
        isFixedCard = true;
      }
    }

    const sortedPaid = [...rawSched].sort((a, b) => {
      const hasA = a.paDate ? 0 : 1;
      const hasB = b.paDate ? 0 : 1;
      if (hasA !== hasB) return hasA - hasB;
      if (a.paDate && b.paDate) {
        const ia = toIso(a.paDate);
        const ib = toIso(b.paDate);
        if (ia !== ib) return ia.localeCompare(ib);
      }
      return Number(a.sNo || 0) - Number(b.sNo || 0);
    });

    let runningTotal = new Decimal(0);
    let totalLoanAmount = new Decimal(0);
    let totalPaid = new Decimal(0);
    let totalExtraFromUser = new Decimal(0);
    let totalLateFromUser = new Decimal(0);

    const rows = rawSched.map((r, i) => {
      const totalDec = new Decimal(r.Total || 0);
      const prinDec = new Decimal(r.Princepal || 0);

      const paidDec = new Decimal(r.paid || 0);
      const arrDec = new Decimal(r.arrear || 0);
      const lateDec = new Decimal(r.LateFee || 0);
      totalLoanAmount = totalLoanAmount.plus(totalDec);
      totalPaid = totalPaid.plus(paidDec);
      totalExtraFromUser = totalExtraFromUser.plus(r.ExtraAmount || 0);
      totalLateFromUser = totalLateFromUser.plus(lateDec);

      runningTotal = runningTotal.plus(totalDec);
      const insIso = toIso(r.InsDate);
      const t2PaDate = sortedPaid[i]?.paDate || null;
      const payIso = t2PaDate ? toIso(t2PaDate) : '';
      const nextRow = i < rawSched.length - 1 ? rawSched[i + 1] : null;
      const diffDays = payIso && insIso ? String(diffDaysIso(payIso, insIso)) : '';

      let expectLate = new Decimal(0);
      if (String(r.Status || '') !== 'Paid' && insIso) {
        const daysPastDue = diffDaysIso(todayIso, addDaysIso(insIso, 1));
        if (typeof daysPastDue === 'number' && daysPastDue > 0) {
          const capped = Math.min(15, daysPastDue);
          expectLate = totalDec.minus(paidDec).times(2).div(100).times(capped).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
        }
      }

      return {
        sNo: r.sNo,
        Instalment_no: `${r.sNo} to ${r.sNo}`,
        recieptDate: fmtSpaceUpper(r.InsDate),
        NextDate: nextRow ? fmtSpaceUpper(nextRow.InsDate) : '',
        InsDate: toIso(r.InsDate),
        Princepal: prinDec.toFixed(2),
        ...loanCardInterest(r),
        Total: totalDec.toFixed(2),
        paid: paidDec.toFixed(2),
        arrear: arrDec.toFixed(2),
        payment_date: t2PaDate ? fmtSpaceUpper(t2PaDate) : '',
        FinalTotal: runningTotal.toFixed(2),
        LateFee: lateDec.toFixed(2),
        ExpectLateFe: expectLate.toFixed(2),
        Status: r.Status || '',
        Remark: r.Remark || '',
        DateDifference: diffDays,
      };
    });

    const dueByDate = new Map();
    const paidByDate = new Map();
    for (const r of rawSched) {
      const insIso = toIso(r.InsDate);
      if (!insIso) continue;
      if (insIso < todayIso) {
        const prev = dueByDate.get(insIso) || { insDate: insIso, Total: new Decimal(0), ScheduledCount: 0 };
        const rowTot = new Decimal(r.Total || 0);
        if (rowTot.gt(prev.Total)) prev.Total = rowTot;
        prev.ScheduledCount += 1;
        dueByDate.set(insIso, prev);
      }
      if (r.paDate) {
        const pIso = toIso(r.paDate);
        if (pIso) paidByDate.set(pIso, (paidByDate.get(pIso) || 0) + 1);
      }
    }
    const dueList = Array.from(dueByDate.values()).sort((a, b) => a.insDate.localeCompare(b.insDate));
    const paidEntries = Array.from(paidByDate.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const lfAmt = new Decimal(m.LateFeeAmount || 0);
    const lfType = String(m.LateFeeType || 'Flat').trim().toLowerCase();
    let cumDue = 0;
    let totalChargeableLateFine = new Decimal(0);
    for (const d of dueList) {
      cumDue += d.ScheduledCount;
      const sameDay = paidByDate.get(d.insDate) || 0;
      let cumPaid = 0;
      for (const [pdIso, cnt] of paidEntries) {
        if (pdIso <= d.insDate) cumPaid += cnt;
      }
      if (sameDay === 0 && cumPaid < cumDue) {
        let bounceFee;
        if (lfAmt.gt(0)) {
          bounceFee = lfType === 'percent'
            ? d.Total.times(lfAmt).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN)
            : lfAmt;
        } else {
          bounceFee = d.Total.lte(500) ? new Decimal(290) : new Decimal(390);
        }
        totalChargeableLateFine = totalChargeableLateFine.plus(bounceFee);
      }
    }

    const paidLateSummary = new Decimal(lateSumRows[0]?.PaidLate || 0);
    const totalPaidLateFine = totalLateFromUser.plus(paidLateSummary);
    const totalDueLateFine = Decimal.max(0, totalChargeableLateFine.minus(totalPaidLateFine));
    const totalDueAmount = Decimal.max(0, totalLoanAmount.minus(totalPaid));
    const extraPaidAmount = new Decimal(extraSumRows[0]?.ExtraPaid || 0).plus(totalExtraFromUser);
    const overDueInterestPaid = new Decimal(odSumRows[0]?.OverDueInterestPaid || 0);

    const maxInsDate = rawSched.length ? rawSched.reduce((mx, r) => (toIso(r.InsDate) > mx ? toIso(r.InsDate) : mx), '') : '';
    const loanClosedDate = maxInsDate ? fmtDashUpper(maxInsDate) : '01-JAN-1901';
    const rawPlanMode = rawSched[0]?.PlanMode || m.PlanMode || pd.PlanMode || '';
    const displayPlanMode = String(rawPlanMode).toLowerCase() === 'biweekly' ? 'FORTNIGHT' : String(rawPlanMode || '').toUpperCase();
    const emiAmount = rawSched[0]?.Total ? new Decimal(rawSched[0].Total).toFixed(2) : fmtMoney(m.DenomAmount || 0);
    const prodAmo = new Decimal(m.Prod_Amo || pd.Net_Price || 0);
    const disbAmt = m.DisbursmentAmt != null && m.DisbursmentAmt !== ''
      ? new Decimal(m.DisbursmentAmt)
      : prodAmo
          .minus(m.procesfee || 0)
          .minus(m.insurancefee || 0)
          .minus(m.FormFee || 0)
          .minus(m.Documentcharge || 0)
          .minus(m.Legalcharge || 0)
          .minus(m.Collectioncharge || 0);

    const nowIst = getIstNowParts();
    const printDateTime = `${nowIst.ddMmmYyyyDash.toUpperCase()} ${nowIst.ampmTime}`;
    const clean = value => String(value ?? '').trim().toUpperCase();
    const pin = value => /^[1-9]\d{5}$/.test(clean(value)) ? clean(value) : '';
    const place = (name, code) => clean(name) || (/[^0-9\s]/.test(clean(code)) ? clean(code) : '');
    const joinAddress = (...parts) => parts.map(clean).reduce((line, part) =>
      !part || line.includes(part) ? line : [line, part].filter(Boolean).join(', '), '');
    const present = clean(m.Presentresidencaddress);
    const permanent = clean(m.Permanantresidencaddress);
    const currentPin = pin(m.PresentPincode);
    const permanentPin = pin(m.PermanantPincode);
    const usePermanent = !present && !currentPin && !clean(m.PresentPostOffice) && !!(permanent || permanentPin);
    const permState = place(m.PermanentStateName, m.PermanentStateCode);
    const permDistrict = place(m.PermanentDistrictName, m.PermanentDistrict);
    const officeMember = usePermanent ? {
      PresentPostOffice: m.PermanentPostOffice, PresentPincode: permanentPin,
      Presentresidencaddress: permanent,
    } : { ...m, PresentPincode: currentPin };
    const postOffice = await require('./loanCardOffice')(officeMember, getPostOfficesByPincode);
    const stateAndPin = (usePermanent ? [permState, permanentPin] :
      [place(m.CardState, m.PresentStateCode), currentPin]).filter(Boolean).join(' & ');
    let address = present || clean(m.Address);
    if (usePermanent) address = 'PERMANENT: ' + permanent;
    else if ((permanent && permanent !== present) || (permanentPin && permanentPin !== currentPin)) {
      address += (address ? ' | ' : '') + 'PERMANENT: ' +
        joinAddress(permanent, m.PermanentPostOffice, permDistrict, permState, permanentPin);
    }
    const guarPermanent = joinAddress(m.GuranterAddress, place(m.GuarDistrictName, m.Guranterpermanentdistrict),
      place(m.GuarStateName, m.Guranterpermanentstate), pin(m.GuarPin));
    const guarCurrent = joinAddress(m.GuarantorPresentAddress, place(m.GuarPresentDistrictName, m.Guranterpresentdistrict),
      place(m.GuarPresentStateName, m.Guranterpresentstate), pin(m.GuarPresentPin));
    const guarantorAddress = !guarPermanent ? guarCurrent || clean(m.GurAddress) :
      guarCurrent && !guarPermanent.includes(guarCurrent) && (clean(m.GuarantorPresentAddress) || pin(m.GuarPresentPin))
        ? 'PERMANENT: ' + guarPermanent + ' | PRESENT: ' + guarCurrent : guarPermanent;
    const empCodeName = pd.Agent_Code || m.Agent_Code
      ? `${pd.Agent_Code || m.Agent_Code || ''} / ${pd.Agent_Name || m.Agent_Name || ''}`.trim()
      : '';
    const collectorCodeName = pd.CollectorId
      ? `${pd.CollectorId} / ${String(pd.CollectorName || '').trim()}`.trim()
      : '';

    const docDoc = docRows[0] || {};
    const docFields = [
      ['Customer Photo', docDoc.Image_Path, docDoc.ImageStatus, docDoc.ImageRemark],
      ['Thumb / Signature', docDoc.ThumbSign_Path, docDoc.ThumbSignStatus, docDoc.ThumbSignRemark],
      ['Aadhaar Front', docDoc.Aadhaar_Path, docDoc.AadhaarStatus, docDoc.AadhaarRemark],
      ['Aadhaar Back', docDoc.AadhaarB_Path, docDoc.AadhaarBStatus, docDoc.AadhaarBRemark],
      ['PAN Card', docDoc.PanCard_Path, docDoc.PanStatus, docDoc.PanRemark],
      ['Udyam Certificate', docDoc.UdyamCertPath, docDoc.UdyamStatus, docDoc.UdyamRemark],
      ['Driving Licence', docDoc.DrivLicPath, docDoc.DrivStatus, docDoc.DrivRemark],
      ['Rent Agreement', docDoc.RentAgrPath, docDoc.RentStatus, docDoc.RentRemark],
      ['Electricity Bill', docDoc.ElectPath, docDoc.ElectStatus, docDoc.ElectRemark],
      ['PDC Cheque', docDoc.PDCChequePath, docDoc.PDCChequeStatus, docDoc.PDCChequeRemark],
      ['Cheque Copy', docDoc.Cheque_Path, docDoc.ChequeStatus, docDoc.ChequeRemark],
      ['Sanction / Stamp File', docDoc.SunctionFile_Path, docDoc.SunctionStatus, docDoc.SunctionRemark],
      ['Bank Passbook', docDoc.Passbook_Path, docDoc.PassStatus, docDoc.PassRemark],
      ['Business Visit Photo', docDoc.BusiVisit_Path, docDoc.BusiVisitStatus, docDoc.BusiVisitRemark],
      ['Residence Visit Photo', docDoc.ResiVisit_Path, null, ''],
      ['Other Document', docDoc.OtherDocPath, docDoc.OtherDocStatus, docDoc.OtherDocRemark],
      ['Guarantor Photo', docDoc.GurPhoto_Path, docDoc.GurPhotoStatus, docDoc.GurPhotoRemark],
      ['Guarantor PAN', docDoc.GurPan_Path, docDoc.GurPanStatus, docDoc.GurPanRemark],
      ['Guarantor Aadhaar Front', docDoc.GurAdhar_Path, docDoc.GurAdharStatus, docDoc.GurAdharRemark],
      ['Guarantor Aadhaar Back', docDoc.GurAadhaarB_Path, docDoc.GurAadhaarBStatus, docDoc.GurAadhaarBRemark],
      ['Guarantor Cheque', docDoc.GurCheque_Path, docDoc.GurChequeStatus, docDoc.GurChequeRemark],
      ['Guarantor Bank Passbook', docDoc.GurBank_Path, docDoc.GurBankStatus, docDoc.GurBankRemark],
    ];
    const documents = [];
    for (const [label, pathVal, stVal, rmkVal] of docFields) {
      const url = normalizeDocUrl(pathVal);
      if (url) {
        documents.push({
          label,
          url,
          status: stVal === 1 ? 'Approved' : stVal === 2 ? 'Rejected' : stVal === 3 ? 'Review' : 'Uploaded',
          remark: rmkVal || '',
        });
      }
    }

    // Older flat schedules rounded the two components independently.
    // Allocate a one-paisa split difference only after verifying the EMI total.
    if (!isFixedCard && String(m.IntrestMethod).trim().toLowerCase() === 'flat' &&
        rows.length === Number(m.NoOfInst) && m.InterestAmt != null &&
        totalLoanAmount.eq(prodAmo.plus(m.InterestAmt).plus(m.Collectioncharge || 0))) {
      for (const row of rows) {
        const interest = new Decimal(row.Total).minus(row.Princepal);
        const delta = interest.minus(row.Interest);
        if (delta.abs().eq('0.01') && interest.gte(row.AddedCollectionCharge)) {
          row.Interest = interest.toFixed(2);
          row.RecordedInterest = interest.minus(row.AddedCollectionCharge).toFixed(2);
        }
      }
    }
    let fixiInfo;
    if (pd.Prod_Name === 'Fixi Loan' && pd.Loan_Status === 'Sanctioned' && !settled && !rawSched.length) {
      fixiInfo = await require('./recoveryService').getFixedLoanInfo(targetLoan, username);
      rows.push(...require('./fixiCard')(fixiInfo,todayIso,fmtSpaceUpper));
    }
    const roundingInfo = !fixiInfo && !isFixedCard && reconcileCardPrincipal(rows, m);
    const summary = sumCols(rows, ['Princepal', 'Interest', 'Total', 'paid', 'arrear', 'LateFee', 'FinalTotal']);
    summary.footerRounded = {
      Princepal: summary.Princepal,
      Interest: summary.Interest,
      Total: summary.Total,
      paid: String(Math.round(Number(summary.paid || 0))),
      FinalTotal: summary.Total,
      LateFee: String(Math.round(Number(summary.LateFee || 0))),
    };

    const grid2Rows = payDetRows.map((r) => ({
      ...r,
      payment_date: String(r.payment_date || '').toUpperCase(),
      payment_amt: fmtMoney(r.payment_amt),
    }));
    const grid2Total = grid2Rows.reduce((s, r) => s.plus(r.payment_amt || 0), new Decimal(0)).toFixed(2);

    const card = {
      isFixedCard,
      printDateTime,
      headerTitle: `LOAN CARD (${pd.Member_id}: ${String(pd.Name || m.Name || '').toUpperCase()})`,
      isSettled: Boolean(settled || String(pd.Loan_Status || '').toLowerCase() === 'settled'),
      settledText: settled || String(pd.Loan_Status || '').toLowerCase() === 'settled' ? 'Settled!' : '',
      branch: String(pd.Branch || m.Branch || '').toUpperCase(),
      appNo: String(pd.appNo || ''),
      center: String(pd.CenterName || m.Center_Name || '').toUpperCase(),
      name: String(pd.Name || m.Name || '').toUpperCase(),
      customerCode: String(pd.Member_id || '').toUpperCase(),
      mobileNo: m.mobile || '',
      altMobileNo: m.AltMobile || '',
      aadharCard: m.AdharNo || (/^\d{12}$/.test(m.identitty_no || '') ? m.identitty_no : ''),
      panCard: String(m.panno || '').trim().toUpperCase(),
      gender: String(m.gender || '').toUpperCase(),
      dob: fmtDashUpper(m.Mdob),
      fatherName: String(m.f_name || '').toUpperCase(),
      stateAndPin: stateAndPin.toUpperCase(),
      address,
      postOffice: postOffice,
      district: usePermanent ? permDistrict : place(m.CardDistrict, m.PresentDistrict),
      nomineeName: String(m.NewNomneeName || m.NomName || '').toUpperCase(),
      nomineeAge: m.NewNomneeAge || m.NomAge || (m.age ? String(m.age) : ''),
      nomineeRelation: String(m.NewNomneeRelation || m.Relation || '').toUpperCase(),
      guarantorName: String(m.GuranterName || m.GuarenteerName || '').toUpperCase(),
      guarantorFather: String(m.LinkedGuarantorFather || m.GuarFather || '').toUpperCase(),
      guarantorRelation: String(m.GuranterRelation || '').toUpperCase(),
      guarantorMobile: m.GuranterMobileNo || m.Guarant_Mobile || m.GurMobNo || '',
      guarantorAadhar: m.GuranterAdharNo || m.GurAdharNo || '',
      guarantorAddress,
      employeeNameCode: empCodeName.toUpperCase(),
      collectorNameCode: collectorCodeName.toUpperCase(),
      plan: String(pd.Prod_Name || m.Prod_Name || '').toUpperCase(),
      loanAmount: prodAmo.toFixed(2),
      disbursedAmount: disbAmt.toFixed(2),
      disbursementDate: fmtSpaceUpper(pd.Disb_Date),
      loanStartDate: fmtSpaceUpper(pd.loan_Start_Date),
      emiAmount,
      loanId: String(pd.LoanId || targetLoan).toUpperCase(),
      recoveryMode: displayPlanMode,
      totalPaidAmount: fixiInfo ? grid2Total : totalPaid.toFixed(2),
      totalDueAmount: fixiInfo ? fixiInfo.interestDue : totalDueAmount.toFixed(2),
      totalPaidLateFine: totalPaidLateFine.toFixed(2),
      totalDueLateFine: totalDueLateFine.toFixed(2),
      totalChargeableLateFine: totalChargeableLateFine.toFixed(2),
      noOfInstallments: String(rawSched.length),
      extraPaidAmount: extraPaidAmount.toFixed(2),
      loanClosedDate,
      totalLoanAmount: totalLoanAmount.toFixed(2),
      overDueInterestPaid: overDueInterestPaid.toFixed(2),
      loanStatus: String(pd.computedStatus || 'Active'),
      mandateId,
    };

    const overdue = await require('./recoveryService').computeOverdueSummary(pool, targetLoan, todayIso);
    card.overDueInterestDue = isFixedCard ? 'â€”' : overdue.remaining;
    const loanInfoRows = [
      ['PLAN', card.plan, 'LOAN AMT', card.loanAmount, 'PROCESSING FEE', fmtMoney(m.procesfee || 0)],
      ['DOCUMENT & GST', new Decimal(m.Documentcharge || 0).plus(m.GSTAmount || 0).toFixed(2), 'DISBURSED AMOUNT', card.disbursedAmount, 'EMI AMT', card.emiAmount],
      ['INTEREST AMT', Decimal.max(0, totalLoanAmount.minus(prodAmo)).toFixed(2), 'LOAN AMOUNT WITH INTEREST', card.totalLoanAmount, 'RECOVERY MODE', card.recoveryMode],
      ['LOAN ID', card.loanId, 'DISBURSED DATE', fmtDashUpper(pd.Disb_Date), 'EMI START DATE', fmtDashUpper(pd.loan_Start_Date || rawSched[0]?.InsDate)],
      ['NO. OF EMI', card.noOfInstallments, 'TOTAL PAID AMT', card.totalPaidAmount, 'TOTAL DUE AMT', card.totalDueAmount],
      ['EXTRA PAID AMT', card.extraPaidAmount, 'TOTAL LATE FEE PAID', card.totalPaidLateFine, 'TOTAL LATE FEE DUE', card.totalDueLateFine],
      ['LOAN STATUS', card.loanStatus, 'OVERDUE INTEREST PAID AMT', card.overDueInterestPaid, 'OVERDUE INTEREST DUE AMT', card.overDueInterestDue],
      ['LOAN CLOSE DATE', card.loanClosedDate, 'MANDATE ID', card.mandateId, 'MANDATE MAX AMT', mandateMaxAmount],
    ];
    if (roundingInfo) loanInfoRows.push(roundingInfo);

    return {
      reportKey,
      title: 'Loan Card',
      columns: [
        { key: 'Instalment_no', label: 'Instalment' },
        { key: 'recieptDate', label: 'Date' },
        { key: 'NextDate', label: 'Next Date' },
        { key: 'Princepal', label: 'Principle' },
        { key: 'Interest', label: 'Total Interest' },
        { key: 'Total', label: 'Total' },
        { key: 'paid', label: 'Paid Amount' },
        { key: 'arrear', label: 'Arrear' },
        { key: 'payment_date', label: 'Payment Date' },
        { key: 'FinalTotal', label: 'Final Total' },
        { key: 'LateFee', label: 'LateFees' },
        { key: 'Status', label: 'Status' },
        { key: 'Remark', label: 'Remark' },
      ],
      rows,
      grid2Rows,
      grid2Total,
      documents,
      summary,
      meta: { ...pd, card, loanInfoRows },
      company,
    };
  }

  /* 2. Member Report */
  if (reportKey === 'member-report' || reportKey === 'member-report-new') {
    const conds = ['1=1'];
    const params = [];
    if (branchId) { conds.push('Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(Branch) = UPPER(?)'); params.push(branchName); }
    if (centerName) { conds.push('UPPER(Center_Name) = UPPER(?)'); params.push(centerName); }
    if (fromDate) { conds.push('regDate >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('regDate <= ?'); params.push(toDate); }
    if (agentCode) { conds.push('Agent_Code = ?'); params.push(agentCode); }
    if (product) { conds.push('Prod_Name = ?'); params.push(product); }
    if (status) { conds.push('mem_status = ?'); params.push(status); }
    if (purpose) { conds.push('purpose = ?'); params.push(purpose); }
    if (loanType) { conds.push('LoanType = ?'); params.push(loanType); }
    if (search) { conds.push('(Name LIKE ? OR Member_Id LIKE ? OR appNo LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    params.push(maxRows);

    const [rowsRaw] = await pool.query(
      `SELECT Member_Id, appNo, Name, purpose, Prod_Amo, FormFee, regDate,
              CONCAT(Agent_Code, '/', IFNULL(Agent_Name,'')) AS FOName,
              CONCAT(IFNULL(NomName,''), '/', IFNULL(Relation,'')) AS Nomrel,
              panno, Branch, Prod_Name, Center_Name, UserId, mem_status
       FROM memberdetails
       WHERE ${conds.join(' AND ')}
       ORDER BY ID DESC LIMIT ?`,
      params
    );
    const rows = rowsRaw.map((r) => ({ ...r, regDate: fmtDisp(r.regDate), Prod_Amo: fmtMoney(r.Prod_Amo), FormFee: fmtMoney(r.FormFee) }));
    return {
      title: 'Customer / Member Report',
      columns: [
        { key: 'Member_Id', label: 'Customer ID' },
        { key: 'appNo', label: 'App No' },
        { key: 'Name', label: 'Name' },
        { key: 'purpose', label: 'Purpose' },
        { key: 'Prod_Name', label: 'Product' },
        { key: 'Prod_Amo', label: 'Amount' },
        { key: 'FormFee', label: 'Form Fee' },
        { key: 'regDate', label: 'Reg Date' },
        { key: 'FOName', label: 'FO Code / Name' },
        { key: 'Nomrel', label: 'Nominee / Rel' },
        { key: 'panno', label: 'PAN No' },
        { key: 'Branch', label: 'Branch' },
        { key: 'Center_Name', label: 'Center' },
        { key: 'mem_status', label: 'Status' },
      ],
      rows,
      summary: sumCols(rows, ['Prod_Amo', 'FormFee']),
      company,
    };
  }

  /* 3. Disbursement Report */
  if (reportKey === 'disbursement-report' || reportKey === 'disbursement-det-report-new') {
    const conds = ['1=1'];
    const params = [];
    if (q.branchIds) {
      const ids = [...new Set(String(q.branchIds).split(',').map(id => id.trim()).filter(Boolean))];
      const allowed = new Set(scope.allowedBranchIds.map(String));
      if (!ids.length || (!scope.isAdmin && ids.some(id => !allowed.has(id)))) {
        throw Object.assign(new Error('Invalid branch selection'), { status: 403 });
      }
      conds.push('A.Branch_ID IN (' + ids.map(() => '?').join(',') + ')');
      params.push(...ids);
    } else if (branchId) { conds.push('A.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(A.Branch) = UPPER(?)'); params.push(branchName); }
    if (centerName) { conds.push('UPPER(A.CenterName) = UPPER(?)'); params.push(centerName); }
    if (fromDate) { conds.push('A.Disb_Date >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('A.Disb_Date <= ?'); params.push(toDate); }
    if (agentCode) { conds.push('A.Agent_Code = ?'); params.push(agentCode); }
    if (product) { conds.push('A.Prod_Name = ?'); params.push(product); }
    if (loanType) { conds.push('md.LoanType = ?'); params.push(loanType); }
    if (q.paymentMode && q.paymentMode !== 'All') {
      conds.push('A.PaymentMode = ?');
      params.push(q.paymentMode);
    }
    if (q.newBusiness === 'New') {
      conds.push('A.appNo = (SELECT MIN(firstApp.appNo) FROM memberdetails firstApp WHERE firstApp.Member_Id = A.Member_id)');
    }
    if (status) {
      const stLower = status.toLowerCase();
      if (stLower === 'disbursed' || stLower === 'sanctioned') conds.push("A.Loan_Status = 'Sanctioned'");
      else conds.push('A.Loan_Status = ?'), params.push(status);
    }
    if (search) { conds.push('(A.Name LIKE ? OR A.LoanId LIKE ? OR A.Member_id LIKE ? OR A.appNo LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`); }
    params.push(maxRows);

    const [rowsRaw] = await pool.query(
      `SELECT A.Member_id, A.appNo, A.LoanId, A.Name, A.Prod_Name,
              IFNULL(md.Prod_Amo, 0) AS Prod_Amo,
              IFNULL(md.DisbursmentAmt, 0) AS DisbursmentAmt,
              IFNULL(md.Documentcharge, 0) AS DocFee, IFNULL(md.insurancefee, 0) AS InsuranceFee, IFNULL(md.GSTAmount, 0) AS GSTAmount, IFNULL(md.procesfee, 0) AS procesfee,
              COALESCE(A.PlanMode, md.PlanMode) AS Frequency, IFNULL(md.TimePeriod, 0) AS Tenure,
              A.Disb_Date, md.ROI, A.loan_Start_Date, A.Branch, A.CenterName,
              COALESCE(NULLIF(A.Agent_Name, ''), NULLIF(A.Agent_Code, ''), 'Unassigned') AS FOName, A.Agent_Code, A.UserId,
              CASE WHEN A.Loan_Status = 'Sanctioned' THEN 'Disbursed' ELSE A.Loan_Status END AS Loan_Status,
              CASE WHEN md.LoanType = 'D' THEN 'COMMERCIAL VEHICLE' ELSE 'SARAL MSME' END AS LType,
              md.mobile, md.AgencyName, md.AgencymobileNo
       FROM purchase_details A
       LEFT JOIN memberdetails md ON md.ID = (SELECT MIN(m.ID) FROM memberdetails m WHERE m.appNo = A.appNo AND m.Member_Id = A.Member_id)
       WHERE ${conds.join(' AND ')}
       ORDER BY A.Disb_Date, A.Branch_ID, A.Member_id, A.LoanId LIMIT ?`,
      params
    );
    const rows = rowsRaw.map((r) => ({
      ...r,
      Disb_Date: fmtDisp(r.Disb_Date),
      loan_Start_Date: fmtDisp(r.loan_Start_Date),
      Prod_Amo: fmtMoney(r.Prod_Amo),
      DisbursmentAmt: fmtMoney(r.DisbursmentAmt),
      procesfee: fmtMoney(r.procesfee),
      DocFee: fmtMoney(r.DocFee),
      InsuranceFee: fmtMoney(r.InsuranceFee),
      GSTAmount: fmtMoney(r.GSTAmount),
    }));

    // Summary by Branch + FO
    const foMap = new Map();
    for (const r of rows) {
      const k = `${r.Branch}|${r.Agent_Code || r.FOName}`;
      if (!foMap.has(k)) foMap.set(k, { branch: r.Branch, fo: r.FOName, NoofMem: 0, LoanAmt: new Decimal(0), DisbAmt: new Decimal(0), ProcFee: new Decimal(0) });
      const e = foMap.get(k);
      e.NoofMem += 1;
      e.LoanAmt = e.LoanAmt.plus(r.Prod_Amo);
      e.DisbAmt = e.DisbAmt.plus(r.DisbursmentAmt);
      e.ProcFee = e.ProcFee.plus(r.procesfee);
    }
    const foSummary = [...foMap.values()].map((x) => ({
      ...x,
      LoanAmt: x.LoanAmt.toFixed(2),
      DisbAmt: x.DisbAmt.toFixed(2),
      ProcFee: x.ProcFee.toFixed(2),
    }));

    return {
      title: 'Disbursement Details',
      columns: [
        { key: 'Branch', label: 'Branch' },
        { key: 'appNo', label: 'App No' },
        { key: 'Member_id', label: 'Customer ID' },
        { key: 'Name', label: 'Name' },
        { key: 'mobile', label: 'Cust Mobile No' },
        { key: 'Prod_Name', label: 'Product Name' },
        { key: 'LoanId', label: 'Loan ID' },
        { key: 'ROI', label: 'ROI' },
        { key: 'Frequency', label: 'Frequency' },
        { key: 'Tenure', label: 'Tenure' },
        { key: 'Prod_Amo', label: 'Amount' },
        { key: 'procesfee', label: 'Process Fee' },
        { key: 'DocFee', label: 'Doc Fee' },
        { key: 'InsuranceFee', label: 'Insurance Fee' },
        { key: 'GSTAmount', label: 'GST Amount' },
        { key: 'DisbursmentAmt', label: 'Disbursement Amount' },
        { key: 'Disb_Date', label: 'Disb Date' },
        { key: 'loan_Start_Date', label: 'EMI Start Date' },
        { key: 'Loan_Status', label: 'Loan Status' },
      ],
      rows,
      summary: sumCols(rows, ['Prod_Amo', 'DisbursmentAmt', 'procesfee', 'DocFee', 'InsuranceFee', 'GSTAmount']),
      extraTables: [
        {
          title: 'FO Summary',
          columns: [
            { key: 'branch', label: 'Branch' },
            { key: 'fo', label: 'Field Officer' },
            { key: 'NoofMem', label: 'No. of Customers' },
            { key: 'LoanAmt', label: 'Loan Amount' },
            { key: 'ProcFee', label: 'Proc. Fee' },
            { key: 'DisbAmt', label: 'Disbursed Amt' },
          ],
          rows: foSummary,
          summary: { ...sumCols(foSummary, ['LoanAmt', 'DisbAmt', 'ProcFee']), NoofMem: rows.length },
        },
      ],
      company,
    };
  }

  /* 4. Recovery Collection Details Report (exact Recovery_Coll_Det_Report.cs + rpt-recovery parity) */
  if (reportKey === 'recovery-report' || reportKey === 'recovery-coll-det-report-new') {
    const branch = buildBranchInClause("COALESCE(NULLIF(A.Branch_ID, ''), p.Branch_ID) COLLATE utf8mb4_general_ci", scope.branchFilterIds);
    const conds = ['A.payment_date IS NOT NULL'];
    const params = [];
    if (fromDate) { conds.push('A.payment_date >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('A.payment_date <= ?'); params.push(toDate); }
    if (branchName && !scope.branchFilterIds) {
      conds.push("UPPER(TRIM(COALESCE(NULLIF(p.Branch, ''), A.branch))) = UPPER(TRIM(?))");
      params.push(branchName);
    }
    if (centerName) {
      conds.push("UPPER(TRIM(COALESCE(NULLIF(A.center, ''), p.CenterName))) = UPPER(TRIM(?))");
      params.push(centerName);
    }
    if (memberId) {
      conds.push("COALESCE(NULLIF(A.mem_id, ''), p.Member_id) = ?");
      params.push(memberId);
    }
    if (loanId) { conds.push('A.loan_id = ?'); params.push(loanId); }
    if (paymentMode) {
      const pmLower = paymentMode.toLowerCase();
      if (pmLower === '2' || pmLower === 'bank accounts' || pmLower === 'bank') {
        conds.push("IFNULL(NULLIF(TRIM(A.PaymentMode), ''), '2') IN ('2', 'Bank Accounts')");
      } else if (pmLower === '7' || pmLower === 'cash accounts' || pmLower === 'cash') {
        conds.push("TRIM(A.PaymentMode) IN ('7', 'Cash Accounts')");
      } else {
        conds.push('TRIM(A.PaymentMode) = ?');
        params.push(paymentMode);
      }
    }
    if (agentCode) { conds.push('p.Agent_Code = ?'); params.push(agentCode); }
    if (product) { conds.push('p.Prod_Name = ?'); params.push(product); }
    if (loanType) {
      conds.push('EXISTS (SELECT 1 FROM memberdetails m WHERE m.appNo = p.appNo AND m.Member_Id = p.Member_id AND m.LoanType = ?)');
      params.push(loanType);
    }
    if (search) {
      conds.push('(p.Name LIKE ? OR A.loan_id LIKE ? OR A.mem_id LIKE ? OR p.Member_id LIKE ?)');
      params.push(...Array(4).fill(`%${search}%`));
    }
    const [rowsRaw] = await pool.query(
      `SELECT COALESCE(NULLIF(A.mem_id, ''), p.Member_id) AS MemID, p.appNo,
              A.loan_id, p.Name, p.Prod_Name, A.payment_date,
              COALESCE(A.payment_amt, 0) AS receiptAmount,
              COALESCE(NULLIF(A.LateFee, 0), A.LateFees, 0) AS embeddedFee,
              A.PaymentType,
              TRIM(COALESCE(NULLIF(p.Branch, ''), A.branch, '')) AS branchName,
              COALESCE(NULLIF(A.center, ''), p.CenterName) AS centername,
              COALESCE(NULLIF(A.Center_ID, ''), p.Center_ID) AS Center_ID,
              p.Agent_Name AS AgentName, A.PaymentMode,
              COALESCE(NULLIF(A.PaymentRemark, ''), NULLIF(A.PaymentRemarkRemark, ''), A.PaymentType, '') AS PaymentRemark,
              COALESCE(NULLIF(A.VoucherNos, ''), NULLIF(A.VoucherNoSettelment, ''), NULLIF(A.VoucherNosReducing, ''), '') AS VoucherId
       FROM payment_det A
       LEFT JOIN purchase_details p ON p.LoanId = A.loan_id
       WHERE ${conds.join(' AND ')}${branch.clause}
       ORDER BY A.payment_date ASC, MemID ASC, A.loan_id ASC, A.Id ASC LIMIT ?`,
      [...params, ...branch.params, Math.floor(maxRows)]
    );

    let sumPaid = new Decimal(0);
    let sumLateFee = new Decimal(0);
    let sumTotal = new Decimal(0);
    const rows = rowsRaw.map(({ receiptAmount, embeddedFee, PaymentType, PaymentMode, ...r }) => {
      const isLateFeeReceipt = String(PaymentType || '').trim().toLowerCase() === 'late fees';
      const paid = new Decimal(receiptAmount || 0);
      const fee = new Decimal(embeddedFee || 0);
      const rowTotal = isLateFeeReceipt ? paid : paid.plus(fee);
      sumPaid = sumPaid.plus(isLateFeeReceipt ? 0 : paid);
      sumLateFee = sumLateFee.plus(isLateFeeReceipt ? paid : fee);
      sumTotal = sumTotal.plus(rowTotal);

      const rawMode = String(PaymentMode ?? '').trim();
      let dispMode = 'Bank Accounts';
      if (rawMode === '7' || rawMode.toLowerCase() === 'cash accounts' || rawMode.toLowerCase() === 'cash') {
        dispMode = 'Cash Accounts';
      } else if (rawMode && rawMode !== '2' && rawMode.toLowerCase() !== 'bank accounts') {
        dispMode = rawMode;
      }

      return {
        ...r,
        payment_date: fmtShortDdMmmYy(r.payment_date),
        payment_amt: fmtCleanMoney(rowTotal),
        PaymentMode: dispMode,
        PaymentRemark: r.PaymentRemark || '',
        VoucherId: r.VoucherId || '',
      };
    });

    let latestAvailableIso = '';
    if (!rows.length) {
      const latestBranch = buildBranchInClause("COALESCE(NULLIF(Branch_ID, ''), '') COLLATE utf8mb4_general_ci", scope.branchFilterIds);
      const [maxRowsRes] = await pool.query(
        `SELECT DATE_FORMAT(MAX(payment_date), '%Y-%m-%d') AS maxDt
         FROM payment_det
         WHERE payment_date IS NOT NULL${latestBranch.clause}`,
        latestBranch.params
      );
      latestAvailableIso = maxRowsRes[0]?.maxDt || '';
    }

    const fromDisp = fromDate ? fmtDashUpper(fromDate) : '';
    const toDisp = toDate ? fmtDashUpper(toDate) : '';
    const metaTags = [];
    if (fromDisp) metaTags.push(`DATE FROM: ${fromDisp}`);
    if (toDisp) metaTags.push(`DATE TO: ${toDisp}`);
    if (branchName && branchName !== 'All') metaTags.push(`BRANCH: ${branchName.toUpperCase()}`);

    const summary = {
      payment_date: 'TOTAL :',
      payment_amt: sumTotal.toFixed(2),
      PaidAmt: sumPaid.toFixed(2),
      LateFeeAmt: sumLateFee.toFixed(2),
    };

    return {
      reportKey,
      title: 'Recovery Collection Details',
      columns: [
        { key: 'MemID', label: 'Customer ID' },
        { key: 'loan_id', label: 'Loan ID' },
        { key: 'Name', label: 'Name' },
        { key: 'payment_date', label: 'Date' },
        { key: 'payment_amt', label: 'Payment Amount' },
        { key: 'branchName', label: 'Branch Name' },
        { key: 'PaymentMode', label: 'Payment Mode' },
        { key: 'PaymentRemark', label: 'Payment Remark' },
        { key: 'VoucherId', label: 'Voucher Id' },
      ],
      rows,
      summary,
      company,
      meta: {
        printDateTime: getPrintClockNow(),
        sheetTitle: 'RECOVERY COLLECTION DETAILS SHEET',
        sheetSubTitle: metaTags.length
          ? `RECOVERY COLLECTION SHEET ( ${metaTags.join(' ')} )`
          : 'RECOVERY COLLECTION SHEET',
        hideCompanyHeader: true,
        headerTheme: 'green',
        numericKeys: ['payment_amt'],
        latestAvailableIso,
        latestAvailableLabel: latestAvailableIso ? fmtDashUpper(latestAvailableIso) : '',
      },
    };
  }

  /* 5. Recovery Summary Report (Exact .NET ProcSummaryReport / RecoverySummaryReport.aspx GridView3 Parity) */
  if (reportKey === 'recovery-summary-report' || reportKey === 'rec-summ-det-report-new' || reportKey === 'rec-summ-det-report') {
    const emptyRes = () => ({
      reportKey,
      title: 'Recovery Summary Report',
      columns: [
        { key: 'loan_id', label: 'LOAN ID' },
        { key: 'regDate', label: 'LOAN DATE' },
        { key: 'MemName', label: 'HOLDER NAME' },
        { key: 'branchName', label: 'BRANCH NAME' },
        { key: 'Prod_Amo', label: 'LOAN AMOUNT' },
        { key: 'Total', label: 'TOTAL LOAN AMOUNT' },
        { key: 'DenomAmount', label: 'EMI AMOUNT' },
        { key: 'NoOfInst', label: 'EMI NO' },
        { key: 'paDate', label: 'LAST PAYMENT DATE' },
        { key: 'TotalPrincipalPaid', label: 'PRINCIPAL AMOUNT' },
        { key: 'TotalInterest', label: 'INTEREST AMOUNT' },
        { key: 'Collectioncharge', label: 'COLLECTION CHARGE' },
        { key: 'LateFeeAmt', label: 'LATE FEE' },
        { key: 'extrapaid', label: 'EXTRA PAID AMOUNT' },
        { key: 'TotalPaidAmt', label: 'FINAL TOTAL AMOUNT PAID' },
        { key: 'Status', label: 'LOAN STATUS' },
      ],
      rows: [],
      summary: {},
      extraTables: [],
      company,
      meta: {
        printDateTime: getPrintClockNow(),
        sheetTitle: 'RECOVERY SUMMARY SHEET',
        sheetSubTitle: 'RECOVERY SUMMARY SHEET ()',
        detailsTitle: 'RECOVERY SUMMARY DETAILS',
        hideCompanyHeader: true,
        numericKeys: [
          'Prod_Amo', 'Total', 'DenomAmount', 'NoOfInst',
          'TotalPrincipalPaid', 'TotalInterest', 'Collectioncharge',
          'LateFeeAmt', 'extrapaid', 'TotalPaidAmt',
        ],
      },
    });

    const payConds = ['p.loan_id IS NOT NULL', "TRIM(p.loan_id) != ''"];
    const payParams = [];
    const lcuConds = ['1=1'];
    const lcuParams = [];

    if (fromDate) {
      payConds.push('p.payment_date >= ?');
      payParams.push(fromDate);
      lcuConds.push('DATE(l.paDate) >= ?');
      lcuParams.push(fromDate);
    }
    if (toDate) {
      payConds.push('p.payment_date <= ?');
      payParams.push(toDate);
      lcuConds.push('DATE(l.paDate) <= ?');
      lcuParams.push(toDate);
    }
    if (loanId) {
      payConds.push('p.loan_id COLLATE utf8mb4_general_ci = ?');
      payParams.push(loanId);
      lcuConds.push('l.loan_id COLLATE utf8mb4_general_ci = ?');
      lcuParams.push(loanId);
    }

    const pdConds = ['1=1'];
    const pdParams = [];
    const branchScope = buildBranchInClause(
      "COALESCE(NULLIF(TRIM(pd.Branch_ID), ''), '') COLLATE utf8mb4_general_ci",
      scope.branchFilterIds
    );
    if (branchId) {
      pdConds.push('pd.Branch_ID COLLATE utf8mb4_general_ci = ?');
      pdParams.push(branchId);
    } else if (branchName) {
      pdConds.push('UPPER(TRIM(pd.Branch)) = UPPER(TRIM(?))');
      pdParams.push(branchName);
    }
    if (centerName) {
      pdConds.push('UPPER(TRIM(pd.CenterName)) = UPPER(TRIM(?))');
      pdParams.push(centerName);
    }
    if (loanId) {
      pdConds.push('pd.LoanId COLLATE utf8mb4_general_ci = ?');
      pdParams.push(loanId);
    }
    if (memberId) {
      pdConds.push('pd.Member_id COLLATE utf8mb4_general_ci = ?');
      pdParams.push(memberId);
    }
    const effectiveCollector = collectorCode || agentCode || null;
    if (effectiveCollector) {
      pdConds.push("COALESCE(NULLIF(TRIM(pd.CollectorId), ''), NULLIF(TRIM(pd.Agent_Code), ''), '') COLLATE utf8mb4_general_ci = ?");
      pdParams.push(effectiveCollector);
    }
    if (product) {
      pdConds.push('pd.Prod_Name = ?');
      pdParams.push(product);
    }
    if (loanType) {
      pdConds.push('m.LoanType = ?');
      pdParams.push(loanType);
    }
    const rawLoanStatus = String(q.loanStatus || status || '').trim().toUpperCase();
    if (rawLoanStatus && rawLoanStatus !== 'ALL') {
      if (rawLoanStatus === 'CLOSE' || rawLoanStatus === 'SETTLED' || rawLoanStatus === 'CLOSED') {
        pdConds.push("(UPPER(TRIM(IFNULL(pd.Loan_Status, ''))) = 'SETTLED' OR cs.loan_id IS NOT NULL)");
      } else if (rawLoanStatus === 'ACTIVE') {
        pdConds.push("(UPPER(TRIM(IFNULL(pd.Loan_Status, ''))) != 'SETTLED' AND cs.loan_id IS NULL)");
      }
    }
    if (search) {
      const like = `%${search}%`;
      pdConds.push('(pd.LoanId LIKE ? OR pd.Member_id LIKE ? OR UPPER(COALESCE(NULLIF(TRIM(m.Name), \'\'), pd.Name, \'\')) LIKE UPPER(?))');
      pdParams.push(like, like, like);
    }

    const [payAggRows] = await pool.query(
      `SELECT pd.LoanId AS loan_id,
              DATE_FORMAT(COALESCE(m.RegDate, pd.EntryDate, pd.Disb_Date), '%Y-%m-%d') AS regDate,
              UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), pd.Name, ''))) AS MemName,
              UPPER(TRIM(COALESCE(NULLIF(TRIM(pd.Branch), ''), ''))) AS branchName,
              COALESCE(m.Prod_Amo, 0) AS memProdAmo,
              CASE WHEN UPPER(TRIM(IFNULL(pd.Loan_Status, ''))) = 'SETTLED' OR cs.loan_id IS NOT NULL
                   THEN 'CLOSE' ELSE 'ACTIVE' END AS loanStatus,
              COALESCE(pdet.pdetTotAmt, 0) AS pdetTotAmt,
              COALESCE(pdet.explicitExtraAmt, 0) AS explicitExtraAmt,
              COALESCE(pdet.pdetRemLF, 0) AS pdetRemLF,
              COALESCE(pdet.pdetSettleLF, 0) AS pdetSettleLF,
              COALESCE(pdet.pdetNonSettleLF, 0) AS pdetNonSettleLF,
              DATE_FORMAT(pdet.lastPayDate, '%Y-%m-%d') AS lastPayDate
       FROM purchase_details pd
       ${loanId && !fromDate && !toDate ? 'LEFT' : 'INNER'} JOIN (
         SELECT p.loan_id,
                SUM(COALESCE(p.payment_amt, 0)) AS pdetTotAmt,
                SUM(CASE WHEN UPPER(TRIM(COALESCE(p.Remarks, ''))) = 'EXTRA'
                         THEN COALESCE(p.payment_amt, 0) ELSE 0 END) AS explicitExtraAmt,
                SUM(CASE WHEN UPPER(TRIM(COALESCE(p.Remarks, ''))) = 'LATE FEE PAYMENT'
                           OR UPPER(TRIM(COALESCE(p.PaymentType, ''))) = 'LATE FEES'
                         THEN COALESCE(p.payment_amt, 0) ELSE 0 END) AS pdetRemLF,
                SUM(CASE WHEN UPPER(TRIM(COALESCE(p.Remarks, ''))) = 'SETTLE'
                         THEN COALESCE(NULLIF(p.LateFee, 0), p.LateFees, 0) ELSE 0 END) AS pdetSettleLF,
                SUM(CASE WHEN UPPER(TRIM(COALESCE(p.Remarks, ''))) NOT IN ('SETTLE', 'LATE FEE PAYMENT')
                          AND UPPER(TRIM(COALESCE(p.PaymentType, ''))) != 'LATE FEES'
                         THEN COALESCE(NULLIF(p.LateFee, 0), p.LateFees, 0) ELSE 0 END) AS pdetNonSettleLF,
                MAX(p.payment_date) AS lastPayDate
         FROM payment_det p
         WHERE ${payConds.join(' AND ')}
         GROUP BY p.loan_id
       ) pdet ON pdet.loan_id COLLATE utf8mb4_general_ci = pd.LoanId COLLATE utf8mb4_general_ci
       LEFT JOIN memberdetails m
         ON m.Member_Id COLLATE utf8mb4_general_ci = pd.Member_id COLLATE utf8mb4_general_ci
        AND m.appNo COLLATE utf8mb4_general_ci = pd.appNo COLLATE utf8mb4_general_ci
       LEFT JOIN (SELECT DISTINCT loan_id FROM client_settled) cs
         ON cs.loan_id COLLATE utf8mb4_general_ci = pd.LoanId COLLATE utf8mb4_general_ci
       WHERE ${pdConds.join(' AND ')}${branchScope.clause}
       ORDER BY pd.LoanId ASC
       LIMIT ?`,
      [...payParams, ...pdParams, ...branchScope.params, Math.floor(maxRows)]
    );

    if (!payAggRows.length) {
      return emptyRes();
    }

    const matchedIds = payAggRows.map((r) => r.loan_id);
    const idPh = matchedIds.map(() => '?').join(',');
    const [schedRows] = await pool.query(
      `SELECT l.loan_id,
              MAX(COALESCE(l.Prod_Amo, 0)) AS Prod_Amo,
              SUM(COALESCE(l.Total, 0)) AS TotalLoanAmt,
              MAX(CASE WHEN l.sNo = 1 THEN COALESCE(l.Total, 0) ELSE 0 END) AS firstTotal,
              MAX(COALESCE(l.Total, 0)) AS maxTotal,
              MAX(CASE WHEN l.sNo = 1 THEN COALESCE(l.Princepal, 0) ELSE 0 END) AS firstPrin,
              MAX(COALESCE(l.Princepal, 0)) AS maxPrin,
              MAX(CASE WHEN l.sNo = 1 THEN COALESCE(l.Interest, 0) ELSE 0 END) AS firstInt,
              MAX(COALESCE(l.Interest, 0)) AS maxInt,
              MAX(CASE WHEN l.sNo = 1 THEN COALESCE(l.CollectionCharge, 0) ELSE 0 END) AS firstCC,
              MAX(COALESCE(l.CollectionCharge, 0)) AS maxCC,
              MAX(CASE WHEN l.sNo = 1 THEN COALESCE(l.IntrestCharge, 0) ELSE 0 END) AS firstIC,
              MAX(COALESCE(l.IntrestCharge, 0)) AS maxIC,
              SUM(CASE WHEN (${lcuConds.join(' AND ')}) THEN COALESCE(l.LateFee, 0) ELSE 0 END) AS luLateFee
       FROM loancarduser l
       WHERE l.loan_id COLLATE utf8mb4_general_ci IN (${idPh})
       GROUP BY l.loan_id`,
      [...lcuParams, ...matchedIds]
    );
    const schedMap = new Map();
    for (const s of schedRows) schedMap.set(s.loan_id, s);

    const rows = [];
    for (const r of payAggRows) {
      const s = schedMap.get(r.loan_id) || {};
      const prodAmo = new Decimal(Number(s.Prod_Amo || 0) > 0 ? s.Prod_Amo : (r.memProdAmo || 0));
      const totalLoanAmt = new Decimal(s.TotalLoanAmt || 0);
      const firstTot = new Decimal(s.firstTotal || 0);
      const emiAmt = firstTot.gt(0) ? firstTot : new Decimal(s.maxTotal || 0);

      const useFirst = firstTot.gt(0);
      const perPrin = new Decimal(useFirst ? (s.firstPrin || 0) : (s.maxPrin || 0));
      const rawPerCC = new Decimal(useFirst ? (s.firstCC || 0) : (s.maxCC || 0));
      const rawPerIC = new Decimal(useFirst ? (s.firstIC || 0) : (s.maxIC || 0));
      const rawPerInt = new Decimal(useFirst ? (s.firstInt || 0) : (s.maxInt || 0));
      const hasCollSplit = rawPerCC.gt(0) && rawPerIC.gt(0);
      const perInt = hasCollSplit ? rawPerIC : rawPerInt;
      const perCC = rawPerCC;

      const pdetTot = new Decimal(r.pdetTotAmt || 0);
      const explicitExtra = new Decimal(r.explicitExtraAmt || 0);
      const rawLF = Decimal.max(new Decimal(s.luLateFee || 0), new Decimal(r.pdetNonSettleLF || 0))
        .plus(r.pdetSettleLF || 0)
        .plus(r.pdetRemLF || 0);
      const lateFeeAmt = Decimal.min(pdetTot, rawLF);

      const remForEmis = Decimal.max(0, pdetTot.minus(lateFeeAmt).minus(explicitExtra));
      const emiNo = emiAmt.gt(0)
        ? remForEmis.plus('0.0001').div(emiAmt).floor().toNumber()
        : 0;
      const remainderAmt = emiAmt.gt(0)
        ? Decimal.max(0, remForEmis.minus(emiAmt.times(emiNo)))
        : remForEmis;

      const prinAmt = perPrin.times(emiNo);
      const intAmt = perInt.times(emiNo);
      const ccAmt = perCC.times(emiNo);
      const extraPaid = explicitExtra.plus(remainderAmt);

      rows.push({
        loan_id: r.loan_id,
        regDate: r.regDate || '',
        MemName: r.MemName || '',
        branchName: r.branchName || '',
        Prod_Amo: prodAmo.toFixed(2),
        Total: totalLoanAmt.toFixed(2),
        DenomAmount: emiAmt.toFixed(2),
        NoOfInst: emiNo,
        paDate: r.lastPayDate || '',
        TotalPrincipalPaid: prinAmt.toFixed(2),
        TotalInterest: intAmt.toFixed(2),
        Collectioncharge: ccAmt.toFixed(2),
        LateFeeAmt: lateFeeAmt.toFixed(2),
        extrapaid: extraPaid.toFixed(2),
        TotalPaidAmt: pdetTot.toFixed(2),
        Status: r.loanStatus || 'ACTIVE',
      });
    }

    const sumKeys = [
      'Prod_Amo', 'Total', 'DenomAmount', 'NoOfInst',
      'TotalPrincipalPaid', 'TotalInterest', 'Collectioncharge',
      'LateFeeAmt', 'extrapaid', 'TotalPaidAmt',
    ];
    const summary = sumCols(rows, sumKeys);
    if (summary.NoOfInst !== undefined) {
      summary.NoOfInst = String(Math.round(Number(summary.NoOfInst || 0)));
    }
    summary.branchName = 'Total:-';

    const resolvedBranchObj = branchId
      ? scope.branches.find((b) => String(b.Branch_ID) === String(branchId))
      : null;
    const subTags = [];
    if (fromDate) subTags.push(`FROM: ${fmtDashUpper(fromDate)}`);
    if (toDate) subTags.push(`TO: ${fmtDashUpper(toDate)}`);
    if (resolvedBranchObj?.Branch || branchName) {
      subTags.push(`BRANCH: ${String(resolvedBranchObj?.Branch || branchName).trim().toUpperCase()}`);
    }
    if (loanId) subTags.push(`LOAN ID: ${loanId}`);
    if (rawLoanStatus && rawLoanStatus !== 'ALL') subTags.push(`STATUS: ${rawLoanStatus}`);

    return {
      reportKey,
      title: 'Recovery Summary Report',
      columns: [
        { key: 'loan_id', label: 'LOAN ID' },
        { key: 'regDate', label: 'LOAN DATE' },
        { key: 'MemName', label: 'HOLDER NAME' },
        { key: 'branchName', label: 'BRANCH NAME' },
        { key: 'Prod_Amo', label: 'LOAN AMOUNT' },
        { key: 'Total', label: 'TOTAL LOAN AMOUNT' },
        { key: 'DenomAmount', label: 'EMI AMOUNT' },
        { key: 'NoOfInst', label: 'EMI NO' },
        { key: 'paDate', label: 'LAST PAYMENT DATE' },
        { key: 'TotalPrincipalPaid', label: 'PRINCIPAL AMOUNT' },
        { key: 'TotalInterest', label: 'INTEREST AMOUNT' },
        { key: 'Collectioncharge', label: 'COLLECTION CHARGE' },
        { key: 'LateFeeAmt', label: 'LATE FEE' },
        { key: 'extrapaid', label: 'EXTRA PAID AMOUNT' },
        { key: 'TotalPaidAmt', label: 'FINAL TOTAL AMOUNT PAID' },
        { key: 'Status', label: 'LOAN STATUS' },
      ],
      rows,
      summary,
      extraTables: [],
      company,
      meta: {
        printDateTime: getPrintClockNow(),
        sheetTitle: 'RECOVERY SUMMARY SHEET',
        sheetSubTitle: subTags.length
          ? `RECOVERY SUMMARY SHEET ( ${subTags.join(' ')} )`
          : 'RECOVERY SUMMARY SHEET ()',
        detailsTitle: 'RECOVERY SUMMARY DETAILS',
        hideCompanyHeader: true,
        numericKeys: sumKeys,
      },
    };
  }

  /* 6. Settlement Report */
  if (reportKey === 'settled-report' || reportKey === 'settled-report-news' || reportKey === 'settled-report-new') {
    const conds = ['1=1'];
    const params = [];
    const branchScope = buildBranchInClause('c.Branch_ID', scope.branchFilterIds);
    if (branchName && !branchScope.clause) { conds.push('UPPER(c.branch) = UPPER(?)'); params.push(branchName); }
    if (fromDate) { conds.push('c.date >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('c.date < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(toDate); }
    if (product) { conds.push('m.Prod_Name = ?'); params.push(product); }
    if (search) { conds.push('(c.Name LIKE ? OR c.loan_id LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
    if (loanId) { conds.push('c.loan_id = ?'); params.push(loanId); }
    if (status) { conds.push('c.remarkFin = ?'); params.push(status); }
    if (q.paymentMode === 'Cash' || q.paymentMode === 'Bank') {
      conds.push(`${q.paymentMode === 'Bank' ? 'NOT ' : ''}EXISTS (
        SELECT 1 FROM payment_det pd
        JOIN cash_receipt_voucher cv ON cv.voucherno = pd.VoucherNoSettelment
        WHERE pd.loan_id = c.loan_id
          AND pd.VoucherNoSettelment IS NOT NULL AND pd.VoucherNoSettelment <> ''
      )`);
    }

    const [rowsRaw] = await pool.query(
      `SELECT c.memid, c.loan_id, c.Name, c.branch AS BranchName, c.ProdAmo AS TotalPrincipal, c.SettAmount,
              c.date, c.userid, c.PaymentRemark, m.Prod_Name
       FROM client_settled c
       LEFT JOIN memberdetails m ON m.ID = (SELECT MIN(md.ID) FROM memberdetails md WHERE md.Member_Id = c.memid AND md.appNo = c.appNo)
       WHERE ${conds.join(' AND ')}${branchScope.clause}
       ORDER BY c.date DESC, c.loan_id LIMIT ?`,
      [...params, ...branchScope.params, Math.floor(maxRows)]
    );
    const settledLoanIds = [...new Set(rowsRaw.map((r) => r.loan_id).filter(Boolean))];
    const lcuMap = new Map();
    const payMap = new Map();
    if (settledLoanIds.length) {
      const ph = settledLoanIds.map(() => '?').join(',');
      const [[lcuAgg], [payAgg]] = await Promise.all([
        pool.query(`SELECT loan_id, IFNULL(SUM(Total), 0) AS ProdAmo FROM loancarduser WHERE loan_id IN (${ph}) GROUP BY loan_id`, settledLoanIds),
        pool.query(`SELECT loan_id, IFNULL(SUM(payment_amt), 0) AS TotalPaid FROM payment_det WHERE loan_id IN (${ph}) GROUP BY loan_id`, settledLoanIds),
      ]);
      lcuAgg.forEach((a) => lcuMap.set(a.loan_id, a.ProdAmo));
      payAgg.forEach((a) => payMap.set(a.loan_id, a.TotalPaid));
    }
    const rows = rowsRaw.map((r) => {
      const prodAmo = new Decimal(lcuMap.get(r.loan_id) || r.TotalPrincipal || 0);
      const totalPaid = new Decimal(payMap.get(r.loan_id) || 0);
      const sett = new Decimal(r.SettAmount || 0);
      return {
        ...r,
        date: fmtDisp(r.date),
        ProdAmo: prodAmo.toFixed(2),
        SettAmount: sett.toFixed(2),
        PaidAmount: totalPaid.minus(sett).toFixed(2),
        TotalPaid: totalPaid.toFixed(2),
      };
    });
    return {
      title: 'Settlement Report',
      columns: [
        { key: 'BranchName', label: 'Branch Name' }, { key: 'memid', label: 'Customer ID' },
        { key: 'Name', label: 'Name' }, { key: 'loan_id', label: 'Loan ID' },
        { key: 'ProdAmo', label: 'Total Loan Amount' },
        { key: 'PaidAmount', label: 'Paid Amount' }, { key: 'SettAmount', label: 'Settled Amount' },
        { key: 'TotalPaid', label: 'Total Paid Amount' }, { key: 'date', label: 'Settled Date' },
        { key: 'PaymentRemark', label: 'Payment Remark' },
      ],
      rows,
      summary: sumCols(rows, ['ProdAmo', 'PaidAmount', 'SettAmount', 'TotalPaid']),
      meta: { sheetTitle: 'Settlement Report Sheet', numericKeys: ['ProdAmo', 'PaidAmount', 'SettAmount', 'TotalPaid'] },
      company,
    };
  }

  /* 7. Active / Loan Account Open Report */
  if (reportKey === 'loan-account-open-report' || reportKey === 'loan-account-open-report-new') {
    const conds = ["A.Loan_Status != 'Settled'"];
    const params = [];
    if (branchId) { conds.push('A.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(A.Branch) = UPPER(?)'); params.push(branchName); }
    if (centerName) { conds.push('UPPER(A.CenterName) = UPPER(?)'); params.push(centerName); }
    if (agentCode) { conds.push('A.Agent_Code = ?'); params.push(agentCode); }
    if (product) { conds.push('A.Prod_Name = ?'); params.push(product); }
    if (loanType) { conds.push('md.LoanType = ?'); params.push(loanType); }
    if (fromDate) { conds.push('A.Disb_Date >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('A.Disb_Date <= ?'); params.push(toDate); }
    if (search) { conds.push('(A.Name LIKE ? OR A.LoanId LIKE ? OR A.Member_id LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    params.push(maxRows);

    const [rowsRaw] = await pool.query(
      `SELECT A.Member_id, A.appNo, A.LoanId, A.Name, A.Prod_Name, IFNULL(md.Prod_Amo, 0) AS Amount,
              COALESCE(A.PlanMode, md.PlanMode) AS Frequency, IFNULL(md.TimePeriod, 0) AS Tenure,
              A.Disb_Date, A.loan_Start_Date, A.Branch, CONCAT(A.Agent_Code, ' / ', A.Agent_Name) AS FOName, A.CenterName
       FROM purchase_details A
       LEFT JOIN memberdetails md ON md.appNo COLLATE utf8mb4_general_ci = A.appNo COLLATE utf8mb4_general_ci
       WHERE ${conds.join(' AND ')}
       ORDER BY A.Disb_Date DESC LIMIT ?`,
      params
    );
    const rows = rowsRaw.map((r) => ({ ...r, Disb_Date: fmtDisp(r.Disb_Date), loan_Start_Date: fmtDisp(r.loan_Start_Date), Amount: fmtMoney(r.Amount) }));
    return {
      title: 'Active Loan Account Open Report',
      columns: [
        { key: 'Member_id', label: 'Customer ID' }, { key: 'appNo', label: 'App No' },
        { key: 'LoanId', label: 'Loan ID' }, { key: 'Name', label: 'Name' },
        { key: 'Prod_Name', label: 'Product' }, { key: 'Amount', label: 'Amount' },
        { key: 'Frequency', label: 'Frequency' }, { key: 'Tenure', label: 'Tenure' },
        { key: 'Disb_Date', label: 'Disb Date' }, { key: 'loan_Start_Date', label: 'Effective Date' },
        { key: 'Branch', label: 'Branch' }, { key: 'FOName', label: 'FO' }, { key: 'CenterName', label: 'Center' },
      ],
      rows,
      summary: sumCols(rows, ['Amount']),
      company,
    };
  }

  /* 8. Collection & Demand Sheet */
  if (reportKey === 'coll-dem-sheet' || reportKey === 'coll-dem-sheet-new') {
    const fDt = fromDate || todayIso;
    const tDt = toDate || todayIso;
    const conds = ['l.InsDate >= ?', 'l.InsDate <= ?'];
    const params = [fDt, tDt];
    if (branchId) { conds.push('l.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(l.branchName) = UPPER(?)'); params.push(branchName); }
    if (centerName) { conds.push('UPPER(l.centername) = UPPER(?)'); params.push(centerName); }
    if (agentCode) { conds.push("COALESCE(NULLIF(p.Agent_Code,''), l.Agent_code) = ?"); params.push(agentCode); }
    if (product) { conds.push("COALESCE(NULLIF(p.Prod_Name,''), l.Prod_Name) = ?"); params.push(product); }
    if (loanId) { conds.push('l.loan_id = ?'); params.push(loanId); }
    if (search) { conds.push('(l.MemName LIKE ? OR l.loan_id LIKE ? OR l.MemID LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    params.push(maxRows);

    const [rowsRaw] = await pool.query(
      `SELECT l.loan_id, l.MemID, l.MemName, l.sNo, l.InsDate, l.Princepal AS Prin, l.Interest AS Intr,
              l.Total, IFNULL(l.paid, 0) AS Paid, IFNULL(l.arrear, 0) AS Arrear, l.Status,
              IFNULL(p.Loan_Status, 'Sanctioned') AS LoanStatus,
              l.branchName, l.centername, COALESCE(NULLIF(p.Agent_Name,''), l.Agent_Name) AS Agent_Name
       FROM loancarduser l
       LEFT JOIN purchase_details p ON p.LoanId COLLATE utf8mb4_general_ci = l.loan_id COLLATE utf8mb4_general_ci
       WHERE ${conds.join(' AND ')}
       ORDER BY l.centername, l.MemName, l.sNo LIMIT ?`,
      params
    );
    const rows = rowsRaw.map((r) => ({
      ...r,
      InsDate: fmtDisp(r.InsDate),
      Prin: fmtMoney(r.Prin),
      Intr: fmtMoney(r.Intr),
      Total: fmtMoney(r.Total),
      Paid: fmtMoney(r.Paid),
      Outs: new Decimal(r.Total || 0).minus(r.Paid || 0).toFixed(2),
    }));
    return {
      title: 'Collection & Demand Sheet',
      columns: [
        { key: 'centername', label: 'Center' }, { key: 'loan_id', label: 'Loan ID' },
        { key: 'MemID', label: 'Member ID' }, { key: 'MemName', label: 'Member Name' },
        { key: 'sNo', label: 'Inst #' }, { key: 'InsDate', label: 'Due Date' },
        { key: 'Prin', label: 'Principal' }, { key: 'Intr', label: 'Interest' },
        { key: 'Total', label: 'Demand Total' }, { key: 'Paid', label: 'Paid' },
        { key: 'Outs', label: 'Balance Due' }, { key: 'Status', label: 'Inst Status' },
        { key: 'LoanStatus', label: 'Loan Status' }, { key: 'Agent_Name', label: 'CO / FO' },
      ],
      rows,
      summary: sumCols(rows, ['Prin', 'Intr', 'Total', 'Paid', 'Outs']),
      company,
    };
  }

  /* 9. Consumer Guide 70 & 10. CIBIL MFI Report */
  if (reportKey === 'consumer-guide' || reportKey === 'cibil-mfi-report') {
    const conds = ['1=1'];
    const params = [];
    if (branchId) { conds.push('p.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(p.Branch) = UPPER(?)'); params.push(branchName); }
    if (fromDate) { conds.push('p.Disb_Date >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('p.Disb_Date <= ?'); params.push(toDate); }
    params.push(maxRows);

    const [loans] = await pool.query(
      `SELECT p.LoanId, p.Member_id, p.appNo, p.Branch_ID, p.Center_ID, p.Branch, p.CenterName,
              p.Agent_Code, p.Disb_Date, p.Loan_Status,
              m.Name, m.Mdob, m.age, m.gender, m.f_name, m.NomName, m.Relation,
              m.AdharNo, m.panno, m.mobile, m.EmailId, m.Permanantresidencaddress, m.PermanantPincode,
              m.Presentresidencaddress, m.PresentPincode, m.BankName, m.BankBranch, m.BankaccNo,
              m.OccupationStudent, m.purpose, m.Prod_Amo, m.NoOfInst, m.PlanMode, m.DenomAmount, m.ROI, m.regDate
       FROM purchase_details p
       INNER JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                                 AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
       WHERE ${conds.join(' AND ')}
       ORDER BY p.Disb_Date DESC LIMIT ?`,
      params
    );

    const loanIds = loans.map((l) => l.LoanId);
    const balMap = new Map();
    if (loanIds.length) {
      const ph = loanIds.map(() => '?').join(',');
      const [balRows] = await pool.query(
        `SELECT loan_id,
                SUM(CASE WHEN Status = 'Unpaid' THEN IFNULL(Total, 0) - IFNULL(paid, 0) ELSE 0 END) AS CurrentBalance,
                SUM(CASE WHEN Status = 'Unpaid' AND InsDate <= ? THEN IFNULL(Total, 0) - IFNULL(paid, 0) ELSE 0 END) AS OverDue,
                MAX(paDate) AS LastPayDate,
                MAX(CASE WHEN Status = 'Unpaid' AND InsDate < ? THEN DATEDIFF(?, InsDate) ELSE 0 END) AS DPD
         FROM loancarduser
         WHERE loan_id IN (${ph})
         GROUP BY loan_id`,
        [todayIso, todayIso, todayIso, ...loanIds]
      );
      balRows.forEach((b) => balMap.set(b.loan_id, b));
    }

    if (reportKey === 'consumer-guide') {
      const rows = loans.map((l) => {
        const b = balMap.get(l.LoanId) || {};
        return {
          ConsumerName: l.Name,
          DOB: l.Mdob || '',
          Gender: l.gender || '',
          PAN: l.panno || '',
          Mobile: l.mobile || '',
          Address: l.Permanantresidencaddress || '',
          PinCode: l.PermanantPincode || '',
          MemberCode: l.Member_id,
          Aadhar: l.AdharNo || '',
          AccountNo: l.LoanId,
          DisbDate: fmtDisp(l.Disb_Date),
          SanctionedAmount: fmtMoney(l.Prod_Amo),
          CurrentBalance: fmtMoney(b.CurrentBalance || 0),
          OverDueAmount: fmtMoney(b.OverDue || 0),
          OverDueDays: Number(b.DPD || 0),
          NoOfInstallment: l.NoOfInst || 0,
          ROI: l.ROI || 0,
          EMIAmount: fmtMoney(l.DenomAmount),
          Frequency: l.PlanMode || '',
          LastPaymentDate: fmtDisp(b.LastPayDate),
          Status: l.Loan_Status,
        };
      });
      return {
        title: 'Consumer Guide 70 CIBIL Report',
        columns: [
          { key: 'MemberCode', label: 'Member Code' }, { key: 'AccountNo', label: 'Account No' },
          { key: 'ConsumerName', label: 'Consumer Name' }, { key: 'DOB', label: 'DOB' },
          { key: 'Gender', label: 'Gender' }, { key: 'PAN', label: 'PAN' },
          { key: 'Aadhar', label: 'Aadhaar' }, { key: 'Mobile', label: 'Mobile' },
          { key: 'DisbDate', label: 'Disb Date' }, { key: 'SanctionedAmount', label: 'Sanctioned Amt' },
          { key: 'CurrentBalance', label: 'Current Balance' }, { key: 'OverDueAmount', label: 'Overdue Amt' },
          { key: 'OverDueDays', label: 'Overdue Days' }, { key: 'EMIAmount', label: 'EMI' }, { key: 'Status', label: 'Status' },
        ],
        rows,
        summary: sumCols(rows, ['SanctionedAmount', 'CurrentBalance', 'OverDueAmount']),
        company,
      };
    }

    const rows = loans.map((l) => {
      const b = balMap.get(l.LoanId) || {};
      const dtFmt = (val) => toIso(val).replace(/-/g, '').split('').reverse().join('') ? (toIso(val) ? toIso(val).split('-').reverse().join('') : '') : '';
      return {
        MemberSegment: 'M01',
        MemberIdentifier: l.Member_id,
        Branch_ID: l.Branch_ID || '',
        CenterIdentifier: l.Center_ID || '',
        GroupId: l.Center_ID || '',
        MemberName: l.Name,
        DateOfBirth: l.Mdob || '',
        MemberAge: l.age || '',
        GenderType: l.gender || '',
        MarialStatusCode: '',
        KeyPersonName: l.f_name || '',
        KeyPersonRelation: 'FATHER',
        MemberName1: '', MemberRelation1: '', MemberName2: '', MemberRelation2: '',
        MemberName3: '', MemberRelation3: '', MemberName4: '',
        NominiName: l.NomName || '',
        NominiRelation: l.Relation || '',
        NewNomneeAge: '',
        AdharNo: l.AdharNo || '',
        panno: l.panno || '',
        MobileNo1: l.mobile || '',
        MobileType1: '03',
        MobileNo2: '', MobileType2: '',
        Noofdependchildren: '0',
        BankName: l.BankName || '',
        BankBranch: l.BankBranch || '',
        BankaccNo: l.BankaccNo || '',
        OccupationStudent: l.OccupationStudent || '',
        MonthlyFamilyIncome: '0', MonthlyFamilyExpensess: '0',
        AddressSegment: 'A01',
        PermanentAddress: (l.Permanantresidencaddress || '').replace(/\|/g, ' '),
        PermanantPincode: l.PermanantPincode || '',
        PermanentStateCode: '09',
        Presentresidencaddress: (l.Presentresidencaddress || '').replace(/\|/g, ' '),
        PresentPincode: l.PresentPincode || '',
        PresentStateCode: '09',
        AccountSegment: 'L01',
        Uniqeaccountrefno: l.appNo,
        AccountNumber: l.LoanId,
        Center_ID: l.Center_ID || '',
        Loanofficer: l.Agent_Code || '',
        DateOfAccount: dtFmt(l.Disb_Date),
        LoanCode: 'M01',
        LoanCycleId: '1',
        LoanPurpose: l.purpose || '',
        AccountStatus: l.Loan_Status === 'Settled' ? '05' : '01',
        ApplicationDate: dtFmt(l.regDate),
        DisbursmentDate: dtFmt(l.Disb_Date),
        LoanClosedDate: l.Loan_Status === 'Settled' ? dtFmt(b.LastPayDate) : '',
        SanctionedAmount: Math.round(Number(l.Prod_Amo || 0)),
        TotalamountDisbursed: Math.round(Number(l.Prod_Amo || 0)),
        NoOfInst: l.NoOfInst || 0,
        Repaymentfrequency: l.PlanMode || '',
        DenomAmount: Math.round(Number(l.DenomAmount || 0)),
        CurrentBalance: Math.round(Number(b.CurrentBalance || 0)),
        Amountoverdue: Math.round(Number(b.OverDue || 0)),
        PDP: Number(b.DPD || 0),
      };
    });
    return {
      title: 'CIBIL MFI Bureau Report (.CDS Export)',
      columns: [
        { key: 'MemberIdentifier', label: 'Member ID' }, { key: 'AccountNumber', label: 'Account No' },
        { key: 'MemberName', label: 'Member Name' }, { key: 'Branch_ID', label: 'Branch' },
        { key: 'AdharNo', label: 'UID' }, { key: 'panno', label: 'PAN' }, { key: 'MobileNo1', label: 'Mobile' },
        { key: 'SanctionedAmount', label: 'Sanctioned Amt' }, { key: 'CurrentBalance', label: 'Current Balance' },
        { key: 'Amountoverdue', label: 'Overdue' }, { key: 'PDP', label: 'DPD' }, { key: 'Repaymentfrequency', label: 'Freq' },
      ],
      rows,
      summary: sumCols(rows, ['SanctionedAmount', 'CurrentBalance', 'Amountoverdue']),
      supportsCdsExport: true,
      company,
    };
  }

  /* 12. Extra Amount Report */
  if (reportKey === 'extra-amount-report') {
    const conds = ['IFNULL(l.ExtraAmount, 0) > 0'];
    const params = [];
    if (branchId) { conds.push('l.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(l.branchName) = UPPER(?)'); params.push(branchName); }
    if (fromDate) { conds.push('l.paDate >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('l.paDate <= ?'); params.push(toDate); }
    if (search) { conds.push('(l.MemName LIKE ? OR l.loan_id LIKE ? OR l.MemID LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    params.push(maxRows);
    const [rowsRaw] = await pool.query(
      `SELECT l.MemID, l.loan_id, l.MemName, l.branchName, l.Total AS InstallmentAmt, l.ExtraAmount, l.Prod_Name, l.paDate, l.PaymentRemark
       FROM loancarduser l
       WHERE ${conds.join(' AND ')}
       ORDER BY l.paDate DESC LIMIT ?`,
      params
    );
    const rows = rowsRaw.map((r) => ({ ...r, paDate: fmtDisp(r.paDate), InstallmentAmt: fmtMoney(r.InstallmentAmt), ExtraAmount: fmtMoney(r.ExtraAmount) }));
    return {
      title: 'Extra Paid Amount Report',
      columns: [
        { key: 'MemID', label: 'Customer ID' }, { key: 'loan_id', label: 'Loan ID' },
        { key: 'MemName', label: 'Name' }, { key: 'branchName', label: 'Branch' },
        { key: 'InstallmentAmt', label: 'Installment Amt' }, { key: 'ExtraAmount', label: 'Extra Amount' },
        { key: 'Prod_Name', label: 'Product' }, { key: 'paDate', label: 'Payment Date' }, { key: 'PaymentRemark', label: 'Remark' },
      ],
      rows,
      summary: sumCols(rows, ['ExtraAmount']),
      company,
    };
  }

  /* 13. Loan Expiry Report */
  if (reportKey === 'loan-expiry-report') {
    const cutoff = toDate || todayIso;
    const branch = buildBranchInClause('p.Branch_ID', scope.branchFilterIds);
    // Interest-only schedules omit principal from their instalment totals.
    const payable = "schedule.TotalAmount + CASE WHEN LOWER(TRIM(m.IntrestMethod))='interest' AND schedule.PrincipalAmount=0 THEN COALESCE(m.Prod_Amo,0) ELSE 0 END";
    const conditions = [
      "p.Loan_Status = 'Sanctioned'",
      'NOT EXISTS (SELECT 1 FROM client_settled s WHERE s.loan_id = p.LoanId)',
      'schedule.Maturity <= ?',
      payable + ' > schedule.PaidAmount',
    ];
    const params = [cutoff, cutoff];
    if (loanId) { conditions.push('p.LoanId = ?'); params.push(loanId); }
    if (fromDate) { conditions.push('schedule.Maturity >= ?'); params.push(fromDate); }
    if (branchName && !branch.clause) { conditions.push('p.Branch = ?'); params.push(branchName); }
    if (memberId) { conditions.push('p.Member_id = ?'); params.push(memberId); }
    if (agentCode) { conditions.push('p.Agent_Code = ?'); params.push(agentCode); }
    if (collectorCode) { conditions.push(expiryCollector + ' COLLATE utf8mb4_general_ci = ?'); params.push(collectorCode); }
    if (npaStatus) { conditions.push("COALESCE(NULLIF(p.NPAStatus, ''), 'No') = ?"); params.push(npaStatus); }

    const [data] = await pool.query(
      `SELECT CONCAT(p.Member_id, ' (', p.Name, ')') AS MemberDetail,
              p.LoanId, p.Branch, p.Disb_Date, m.mobile, CONCAT_WS(' / ', ${expiryCollector}, ${expiryCollectorName}) AS Collector,
              COALESCE(NULLIF(m.PlanMode, ''), p.PlanMode) AS PlanMode,
              schedule.Installments AS Tenure,
              schedule.Maturity AS LoanClosedDate, DATEDIFF(?, schedule.Maturity) AS DelayDays,
              COALESCE(m.Prod_Amo, schedule.PrincipalAmount) AS LoanAmount,
              GREATEST(0, (${payable}) - COALESCE(m.Prod_Amo, schedule.PrincipalAmount)) AS InterestAmount,
              (${payable}) AS TotalAmount, schedule.PaidAmount,
              (${payable}) - schedule.PaidAmount AS UnpaidAmount,
              schedule.LateFee, m.LateFeeAmount, m.LateFeeType,
              (SELECT pm.LateFee FROM product_master pm WHERE pm.ProductID COLLATE utf8mb4_general_ci = p.ProductID COLLATE utf8mb4_general_ci LIMIT 1) AS PlanFee,
              (SELECT pm.LateFeesType FROM product_master pm WHERE pm.ProductID COLLATE utf8mb4_general_ci = p.ProductID COLLATE utf8mb4_general_ci LIMIT 1) AS LateFeesType,
              (SELECT COALESCE(SUM(ls.paid),0) FROM loancardsummary ls
                WHERE ls.loan_id=p.LoanId AND ls.MemID=p.Member_id AND ls.Remark='Late Fees') AS ExtraFeePaid,
              (SELECT COALESCE(SUM(pay.payment_amt),0) FROM payment_det pay
                WHERE pay.loan_id=p.LoanId AND pay.PaymentType='OverDue Interest') AS OverduePaid,
              COALESCE((SELECT lastInst.Interest FROM loancarduser lastInst
                WHERE lastInst.loan_id = p.LoanId
                ORDER BY lastInst.InsDate DESC, lastInst.sNo DESC LIMIT 1), 0) AS LastInterest
       FROM purchase_details p
       JOIN (
         SELECT loan_id, MAX(InsDate) AS Maturity, COUNT(*) AS Installments,
                SUM(COALESCE(Princepal, 0)) AS PrincipalAmount,
                SUM(COALESCE(Interest, 0)) AS InterestAmount,
                SUM(COALESCE(Total, 0)) AS TotalAmount,
                SUM(COALESCE(paid, 0)) AS PaidAmount, SUM(COALESCE(LateFee, 0)) AS LateFee
         FROM loancarduser GROUP BY loan_id
       ) schedule ON schedule.loan_id = p.LoanId
       ${expiryMemberJoin}
       WHERE ${conditions.join(' AND ')}${branch.clause}
       ORDER BY p.Member_id, p.LoanId LIMIT ?`,
      [...params, ...branch.params, Math.floor(maxRows)]
    );

    const accrue = require('./lateFeeAccrual');
    const events = new Map();
    // Fetch the two daily count series in batches instead of querying each loan.
    for (let start = 0; start < data.length; start += 500) {
      const ids = data.slice(start, start + 500).map(r => r.LoanId);
      const [dates] = await pool.query(
        "SELECT loan_id, DATE_FORMAT(InsDate,'%Y-%m-%d') AS dayKey, MAX(COALESCE(Total,0)) AS Total, COUNT(*) AS cnt, 0 AS payment " +
        "FROM loancarduser WHERE loan_id IN (?) AND InsDate < ? GROUP BY loan_id, dayKey " +
        "UNION ALL SELECT loan_id, DATE_FORMAT(paDate,'%Y-%m-%d') AS dayKey, 0, COUNT(*), 1 " +
        "FROM loancarduser WHERE loan_id IN (?) AND paDate IS NOT NULL GROUP BY loan_id, dayKey ORDER BY dayKey",
        [ids, cutoff, ids]);
      for (const d of dates) {
        if (!events.has(d.loan_id)) events.set(d.loan_id, { due: [], paid: [] });
        const entry = events.get(d.loan_id);
        if (Number(d.payment)) entry.paid.push({ paDate: d.dayKey, cnt: d.cnt });
        else entry.due.push({ insDate: d.dayKey, cnt: d.cnt, Total: d.Total });
      }
    }
    const amounts = ['LoanAmount', 'InterestAmount', 'TotalAmount', 'PaidAmount', 'UnpaidAmount', 'LateFee', 'LateFeeDue', 'OverdueInterest', 'TotalDue'];
    const rows = data.map(({ LastInterest, LateFeeAmount, LateFeeType, PlanFee, LateFeesType, ExtraFeePaid, OverduePaid, ...row }) => {
      const frequency = String(row.PlanMode || '').trim().toLowerCase();
      const daysPerInstallment = frequency === 'monthly' ? 30 : frequency === 'weekly' ? 7 : 1;
      const gross = new Decimal(row.DelayDays).times(new Decimal(LastInterest).div(daysPerInstallment))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
      const { due = [], paid = [] } = events.get(row.LoanId) || {};
      const { totalFee } = accrue(due, paid, { LateFeeAmount, LateFeeType, LateFee: PlanFee, LateFeesType });
      row.LateFee = new Decimal(row.LateFee).plus(ExtraFeePaid);
      row.LateFeeDue = Decimal.max(0, totalFee.minus(row.LateFee)).toDecimalPlaces(2);
      row.OverdueInterest = Decimal.max(0, gross.minus(OverduePaid));
      row.TotalDue = new Decimal(row.UnpaidAmount).plus(row.LateFeeDue).plus(row.OverdueInterest);
      return {
        ...row,
        LoanState:'Outstanding', Disb_Date:fmtDisp(row.Disb_Date), LoanCloseDate:'',
        LoanClosedDate: fmtDisp(row.LoanClosedDate),
        ...Object.fromEntries(amounts.map((key) => [key, fmtMoney(row[key])])),
      };
    });
    const closedConditions = [
      "NOT EXISTS (SELECT 1 FROM loancarduser u WHERE u.loan_id = p.LoanId AND u.Status = 'Unpaid')",
      'NOT EXISTS (SELECT 1 FROM client_settled cs WHERE cs.loan_id = p.LoanId)',
      'EXISTS (SELECT 1 FROM memberdetails m WHERE m.Member_Id = p.Member_id AND m.appNo = p.appNo)',
    ];
    const closedParams = [todayIso, todayIso];
    if (branchName && !branch.clause) { closedConditions.push('p.Branch = ?'); closedParams.push(branchName); }
    if (fromDate) { closedConditions.push('ledger.LoanCloseDate >= ?'); closedParams.push(fromDate); }
    if (toDate) { closedConditions.push('ledger.LoanCloseDate <= ?'); closedParams.push(toDate); }
    if (memberId) { closedConditions.push('p.Member_id = ?'); closedParams.push(memberId); }
    if (agentCode) { closedConditions.push('p.Agent_Code = ?'); closedParams.push(agentCode); }
    if (collectorCode) { closedConditions.push(expiryCollector + ' COLLATE utf8mb4_general_ci = ?'); closedParams.push(collectorCode); }
    if (npaStatus) { closedConditions.push("COALESCE(NULLIF(p.NPAStatus, ''), 'No') = ?"); closedParams.push(npaStatus); }
    if (loanId) { closedConditions.push('p.LoanId = ?'); closedParams.push(loanId); }
    const loanSearch = String(q.loanSearch || search || '').trim();
    if (loanSearch) {
      closedConditions.push("p.LoanId LIKE ? ESCAPE '!'");
      closedParams.push(`%${loanSearch.replace(/[!%_]/g, '!$&')}%`);
    }

    const [completed] = await pool.query(
      `SELECT p.LoanId, p.Member_id, p.Name, p.Branch, p.Prod_Name AS PlanMode, p.Disb_Date,
              ledger.LoanCloseDate, ledger.Paid, ledger.Maturity, ledger.Tenure,
              m.mobile, CONCAT_WS(' / ', ${expiryCollector}, ${expiryCollectorName}) AS Collector,
              m.Prod_Amo AS LoanAmount, ledger.InterestAmount, ledger.LateFee, COALESCE(lastInst.Interest, 0) AS LastInterest,
              COALESCE(NULLIF(lastInst.PlanMode, ''), p.Prod_Name) AS Frequency,
              GREATEST(0, COALESCE(DATEDIFF(
                CASE WHEN p.Loan_Status = 'Sanctioned' THEN ? ELSE COALESCE(ledger.LoanCloseDate, ?) END,
                lastInst.InsDate
              ), 0)) AS DelayDays
       FROM purchase_details p
       JOIN (
         SELECT loan_id, MAX(paDate) AS LoanCloseDate, MAX(InsDate) AS Maturity, COUNT(*) AS Tenure, SUM(Interest) AS InterestAmount, SUM(LateFee) AS LateFee, SUM(COALESCE(paid, 0)) AS Paid
         FROM loancarduser GROUP BY loan_id
       ) ledger ON ledger.loan_id = p.LoanId
       LEFT JOIN loancarduser lastInst ON lastInst.loan_id = p.LoanId AND lastInst.sNo = (
         SELECT u.sNo FROM loancarduser u WHERE u.loan_id = p.LoanId
         ORDER BY u.InsDate DESC, u.sNo DESC LIMIT 1
       )
       ${expiryMemberJoin}
       WHERE ${closedConditions.join(' AND ')}${branch.clause}
       ORDER BY p.LoanId LIMIT ?`,
      [...closedParams, ...branch.params, Math.floor(maxRows)]
    );
    const closedRows = completed.map(({ LastInterest, Frequency, DelayDays, ...row }) => {
      const frequency = String(Frequency || '').trim().toLowerCase();
      const daysPerInstallment = frequency === 'monthly' ? 30 : frequency === 'weekly' ? 7 : 1;
      return {
        LoanId:row.LoanId, Branch:row.Branch, PlanMode:row.PlanMode, Collector:row.Collector, mobile:row.mobile,
        MemberDetail: row.Member_id + ' (' + row.Name + ')', LoanState:'Closed',
        LoanClosedDate:fmtDisp(row.Maturity), Tenure:row.Tenure, DelayDays,
        LoanAmount:fmtMoney(row.LoanAmount), InterestAmount:fmtMoney(row.InterestAmount),
        TotalAmount:fmtMoney(new Decimal(row.LoanAmount||0).plus(row.InterestAmount||0)),
        PaidAmount:fmtMoney(row.Paid), LateFee:fmtMoney(row.LateFee),
        UnpaidAmount:'0.00', LateFeeDue:'0.00', TotalDue:'0.00',
        Disb_Date: fmtDisp(row.Disb_Date),
        LoanCloseDate: fmtDisp(row.LoanCloseDate),

        OverdueInterest: fmtMoney(new Decimal(LastInterest).times(DelayDays).div(daysPerInstallment)),
      };
    });
    const combined = new Map(rows.map(r=>[r.LoanId,r]));
    for (const row of closedRows) {
      const outstanding = combined.get(row.LoanId);
      // A fully marked schedule may still have a balance. Never erase that exposure.
      if (outstanding) {
        outstanding.LoanState = 'Review';
        outstanding.LoanCloseDate = row.LoanCloseDate;
      } else combined.set(row.LoanId,row);
    }
    const merged = [...combined.values()].sort((a,b)=>String(a.LoanId).localeCompare(String(b.LoanId))).slice(0,maxRows);
    return {
      title: 'Loan Expiry Report',
      columns: [
        { key: 'MemberDetail', label: 'Member Detail' }, { key: 'LoanId', label: 'Loan ID' },
        { key: 'Disb_Date', label: 'Disb. Date' },
        { key: 'Branch', label: 'Branch Name' },
        { key: 'mobile', label: 'Mobile No.' },
        { key: 'Tenure', label: 'Loan Tenure' }, { key: 'LoanClosedDate', label: 'Loan Expiry Date' },
        { key: 'DelayDays', label: 'Overdue Days' }, { key: 'LoanAmount', label: 'Total Loan Amount' },
        { key: 'InterestAmount', label: 'Total Interest Amount' }, { key: 'TotalAmount', label: 'Total Payable Amount' },
        { key: 'PaidAmount', label: 'Paid Amount' }, { key: 'UnpaidAmount', label: 'Outstanding Amount' },
        { key: 'LateFeeDue', label: 'Late Fees Due' }, { key: 'OverdueInterest', label: 'Overdue Interest Payable' },
        { key: 'TotalDue', label: 'Total Due' },
      ],
      rows: merged,
      summary: sumCols(merged, amounts),
      meta: { sheetTitle: 'Loan Expiry Report', sheetSubTitle: `Loan expiry through ${fmtDisp(cutoff)}`, numericKeys: amounts },
      company,
    };
  }

  /* 14. Loan Grantor Report */
  if (reportKey === 'loan-grantor-report') {
    const conds = ['1=1'];
    const params = [];
    if (branchId) { conds.push('p.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(p.Branch) = UPPER(?)'); params.push(branchName); }
    if (centerName) { conds.push('UPPER(p.CenterName) = UPPER(?)'); params.push(centerName); }
    if (agentCode) { conds.push('p.Agent_Code = ?'); params.push(agentCode); }
    if (product) { conds.push('p.Prod_Name = ?'); params.push(product); }
    if (loanType) { conds.push('m.LoanType = ?'); params.push(loanType); }
    if (fromDate) { conds.push('p.Disb_Date >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('p.Disb_Date <= ?'); params.push(toDate); }
    if (search) {
      conds.push('(p.Name LIKE ? OR p.LoanId LIKE ? OR p.Member_id LIKE ? OR IFNULL(m.GuarenteerName,\'\') LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    params.push(maxRows);

    const [pdRows] = await pool.query(
      `SELECT p.LoanId, p.Member_id, p.Name, p.Branch, p.Disb_Date,
              m.GuarenteerName, COALESCE(NULLIF(m.Guarant_Mobile,''), m.GurMobNo, '') AS GurMobNo,
              IFNULL(m.GuarFather,'') AS GuarFather, m.GurAddress, IFNULL(m.Prod_Amo, 0) AS Amount
       FROM purchase_details p
       LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                                 AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
       WHERE ${conds.join(' AND ')}
       ORDER BY p.Disb_Date DESC LIMIT ?`,
      params
    );
    const aggMap = new Map();
    if (pdRows.length) {
      const ph = pdRows.map(() => '?').join(',');
      const [agg] = await pool.query(
        `SELECT loan_id, SUM(IFNULL(paid,0)) AS PaidAmount, SUM(IFNULL(Total,0)) - SUM(IFNULL(paid,0)) AS UnpaidAmount
         FROM loancarduser WHERE loan_id IN (${ph}) GROUP BY loan_id`,
        pdRows.map((x) => x.LoanId)
      );
      agg.forEach((a) => aggMap.set(a.loan_id, a));
    }
    const rows = pdRows.map((r) => {
      const a = aggMap.get(r.LoanId) || {};
      return {
        ...r,
        Disb_Date: fmtDisp(r.Disb_Date),
        Amount: fmtMoney(r.Amount),
        PaidAmount: fmtMoney(a.PaidAmount || 0),
        UnpaidAmount: fmtMoney(a.UnpaidAmount || 0),
      };
    });
    return {
      title: 'Loan Guarantor Report',
      columns: [
        { key: 'LoanId', label: 'Loan ID' }, { key: 'Member_id', label: 'Customer ID' },
        { key: 'Name', label: 'Borrower Name' }, { key: 'Branch', label: 'Branch' },
        { key: 'GuarenteerName', label: 'Guarantor Name' }, { key: 'GuarFather', label: 'Father / CareOf' },
        { key: 'GurMobNo', label: 'Guarantor Mobile' }, { key: 'Amount', label: 'Amount' },
        { key: 'PaidAmount', label: 'Paid Amount' }, { key: 'UnpaidAmount', label: 'Unpaid Amount' },
      ],
      rows,
      summary: sumCols(rows, ['Amount', 'PaidAmount', 'UnpaidAmount']),
      company,
    };
  }

  /* 15. Loan Account Summary Report (SP_ProcBranchSummary 17-column exact parity) */
  if (reportKey === 'loan-account-report') {
    const tillDate = toIso(q.tillDate) || toDate || todayIso;
    const npaStatus = q.npaStatus && q.npaStatus !== 'All' ? String(q.npaStatus).trim() : null;
    const conds = ["p.Loan_Status != 'Settled'", 'p.Disb_Date <= ?'];
    const params = [tillDate];
    if (branchId) { conds.push('p.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(p.Branch) = UPPER(?)'); params.push(branchName); }
    if (agentCode) { conds.push('p.Agent_Code = ?'); params.push(agentCode); }
    if (memberId) { conds.push('p.Member_id = ?'); params.push(memberId); }
    if (product) { conds.push('UPPER(p.Prod_Name) = UPPER(?)'); params.push(product); }
    if (npaStatus) { conds.push('IFNULL(p.NPAStatus, "No") = ?'); params.push(npaStatus); }
    if (loanId) { conds.push('p.LoanId = ?'); params.push(loanId); }
    if (search) {
      conds.push('(p.Name LIKE ? OR p.LoanId LIKE ? OR p.Member_id LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    params.push(maxRows);

    const [pdRows] = await pool.query(
      `SELECT UPPER(TRIM(p.Branch)) AS branchName,
              p.Member_id,
              UPPER(p.Name) AS MemName,
              p.LoanId AS loan_id,
              IFNULL(m.Prod_Amo, 0) AS Prod_Amo,
              IFNULL(m.DenomAmount, 0) AS DenomAmount
       FROM purchase_details p
       LEFT JOIN memberdetails m
         ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
        AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
       WHERE ${conds.join(' AND ')}
       ORDER BY p.LoanId ASC LIMIT ?`,
      params
    );

    const lcuMap = new Map();
    const payMap = new Map();
    const lcsExtraMap = new Map();
    if (pdRows.length) {
      const ph = pdRows.map(() => '?').join(',');
      const lIds = pdRows.map((x) => x.loan_id);
      const [[lcuRows], [payRows], [extRows]] = await Promise.all([
        pool.query(
          `SELECT loan_id,
                  SUM(IFNULL(Princepal, 0)) AS PricipleAmt,
                  SUM(IFNULL(Interest, 0)) AS InterestAmt,
                  SUM(IFNULL(Total, 0)) AS TotalAmount,
                  MAX(IFNULL(Total, 0)) AS EmiMax,
                  SUM(CASE WHEN paDate <= ? OR paDate IS NULL THEN IFNULL(LateFee, 0) ELSE 0 END) AS LateFeeAmt
           FROM loancarduser
           WHERE loan_id IN (${ph})
           GROUP BY loan_id`,
          [tillDate, ...lIds]
        ),
        pool.query(
          `SELECT loan_id, SUM(IFNULL(payment_amt, 0)) AS TotalPayDet
           FROM payment_det
           WHERE loan_id IN (${ph}) AND payment_date <= ?
           GROUP BY loan_id`,
          [...lIds, tillDate]
        ),
        pool.query(
          `SELECT loan_id, SUM(IFNULL(paid, 0)) AS ExplicitExtra
           FROM loancardsummary
           WHERE loan_id IN (${ph}) AND Remark = 'Extra Payment' AND paDate <= ?
           GROUP BY loan_id`,
          [...lIds, tillDate]
        ),
      ]);
      lcuRows.forEach((a) => lcuMap.set(a.loan_id, a));
      payRows.forEach((a) => payMap.set(a.loan_id, a));
      extRows.forEach((a) => lcsExtraMap.set(a.loan_id, a));
    }

    const rows = pdRows.map((r) => {
      const a = lcuMap.get(r.loan_id) || {};
      const pAmt = payMap.get(r.loan_id)?.TotalPayDet ?? 0;
      const explExtra = new Decimal(lcsExtraMap.get(r.loan_id)?.ExplicitExtra || 0);
      const totPrin = new Decimal(a.PricipleAmt || 0);
      const totInt = new Decimal(a.InterestAmt || 0);
      const totLoan = new Decimal(a.TotalAmount || 0);
      const emi = new Decimal(a.EmiMax || r.DenomAmount || 0);
      const lateFeePaid = new Decimal(a.LateFeeAmt || 0);
      const totalPaidAmt = new Decimal(pAmt || 0);
      const netPaid = Decimal.max(0, totalPaidAmt.minus(lateFeePaid));

      let emiPaidBase = new Decimal(0);
      let extraPaid = new Decimal(0);
      if (emi.gt(0) && explExtra.gt(0) && netPaid.minus(explExtra).gte(totLoan) && explExtra.mod(emi).eq(0)) {
        extraPaid = explExtra;
        emiPaidBase = netPaid.minus(explExtra);
      } else if (emi.gt(0)) {
        const wholeEmis = netPaid.div(emi).floor();
        emiPaidBase = wholeEmis.times(emi);
        extraPaid = netPaid.minus(emiPaidBase);
      } else {
        emiPaidBase = netPaid;
      }

      let prinPaid = new Decimal(0);
      let intPaid = new Decimal(0);
      if (totLoan.gt(0) && emiPaidBase.gt(0)) {
        prinPaid = emiPaidBase.times(totPrin).div(totLoan).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
        intPaid = emiPaidBase.minus(prinPaid).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
      }

      const intDue = Decimal.max(0, totInt.minus(intPaid));
      const prinDue = Decimal.max(0, totPrin.minus(prinPaid));
      const totDue = Decimal.max(0, totLoan.minus(emiPaidBase));

      return {
        branchName: r.branchName,
        Member_id: r.Member_id,
        MemName: r.MemName,
        loan_id: r.loan_id,
        Prod_Amo: fmtMoney(r.Prod_Amo),
        PricipleAmt: totPrin.toFixed(2),
        InterestAmt: totInt.toFixed(2),
        TotalAmount: totLoan.toFixed(2),
        TotalInterest: intPaid.toFixed(2),
        TotalPrincipalPaid: prinPaid.toFixed(2),
        LateFeeAmt: lateFeePaid.toFixed(2),
        extrapaid: extraPaid.toFixed(2),
        TotalPaidAmt: totalPaidAmt.toFixed(2),
        Interestdue: intDue.toFixed(2),
        Principledue: prinDue.toFixed(2),
        Totaldue: totDue.toFixed(2),
      };
    });

    return {
      reportKey,
      title: 'Loan Account Report',
      columns: [
        { key: 'branchName', label: 'BRANCH' },
        { key: 'Member_id', label: 'CUSTOMER ID' },
        { key: 'MemName', label: 'BORROWER NAME' },
        { key: 'loan_id', label: 'LOAN ID' },
        { key: 'Prod_Amo', label: 'SANCTIONED AMT.' },
        { key: 'PricipleAmt', label: 'TOTAL PRINCIPLE' },
        { key: 'InterestAmt', label: 'TOTAL INTEREST' },
        { key: 'TotalAmount', label: 'TOTAL LOAN AMOUNT' },
        { key: 'TotalInterest', label: 'TOTAL INTEREST PAID' },
        { key: 'TotalPrincipalPaid', label: 'TOTAL PRINCIPAL PAID' },
        { key: 'LateFeeAmt', label: 'LATE FEE PAID' },
        { key: 'extrapaid', label: 'EXTRA PAID AMOUNT' },
        { key: 'TotalPaidAmt', label: 'TOTAL PAID' },
        { key: 'Interestdue', label: 'TOTAL INTEREST DUE' },
        { key: 'Principledue', label: 'TOTAL PRINCIPAL DUE' },
        { key: 'Totaldue', label: 'TOTAL DUE' },
      ],
      rows,
      summary: sumCols(rows, [
        'Prod_Amo', 'PricipleAmt', 'InterestAmt', 'TotalAmount',
        'TotalInterest', 'TotalPrincipalPaid', 'LateFeeAmt', 'extrapaid',
        'TotalPaidAmt', 'Interestdue', 'Principledue', 'Totaldue',
      ]),
      meta: {
        printDateTime: getPrintClockNow(),
        tillDateDisp: fmtDashUpper(tillDate),
        sheetHeading: 'DEFAULT LOAN ACCOUNTS SHEET',
        sheetSubTitle: 'LOAN ACCOUNTS OF PENDING INSTALLMENTS ()',
      },
      company,
    };
  }

  /* 16. Default Loan Accounts (Due Installments) â€” exact Usp_PendingLoanAccounts / DefaultLoanAccount.aspx parity */
  if (reportKey === 'default-loan-account') {
    const asOf = toIso(q.tillDate) || toDate || todayIso;
    const common = [
      "p.Loan_Status = 'Sanctioned'",
      'NOT EXISTS (SELECT 1 FROM client_settled s WHERE s.loan_id = p.LoanId)',
    ];
    const conds = [
      ...common,
      "COALESCE(p.Prod_Name,'') <> 'Fixi Loan'", 
      "cu.Status = 'Unpaid'",
      'cu.InsDate < DATE_ADD(?, INTERVAL 1 DAY)',
      // Complement the expiry report's MAX(InsDate) <= cutoff, before bucket counts and LIMIT.
      'EXISTS (SELECT 1 FROM loancarduser remaining WHERE remaining.loan_id = p.LoanId AND remaining.InsDate > ?)',
    ];
    const params = [asOf, asOf];
    if (fromDate) { conds.push('cu.InsDate >= ?'); params.push(fromDate); }

    const filterStart = conds.length, paramStart = params.length;
    const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
    if (!scope.isAdmin) {
      const bClause = buildBranchInClause('p.Branch_ID', scope.allowedBranchIds);
      if (bClause.clause) {
        conds.push(bClause.clause.replace(/^ AND /, ''));
        params.push(...bClause.params);
      }
    }
    if (branchId) { conds.push('p.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(p.Branch) = UPPER(?)'); params.push(branchName); }
    if (centerName) { conds.push('UPPER(p.CenterName) = UPPER(?)'); params.push(centerName); }
    if (memberId) { conds.push('p.Member_id = ?'); params.push(memberId); }
    if (agentCode) { conds.push('p.Agent_Code = ?'); params.push(agentCode); }
    if (collectorCode) { conds.push('p.CollectorId = ?'); params.push(collectorCode); }
    if (product) { conds.push('p.Prod_Name = ?'); params.push(product); }
    if (npaStatus === 'Yes' || npaStatus === 'No') {
      conds.push("IFNULL(p.NPAStatus, 'No') = ?");
      params.push(npaStatus);
    }
    if (search) { conds.push('(p.Name LIKE ? OR p.LoanId LIKE ? OR p.Member_id LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }

    const fixiConditions = [...common, ...conds.slice(filterStart), "p.Prod_Name='Fixi Loan'", "p.Disb_Date < DATE_ADD(?, INTERVAL 1 DAY)"];
    const fixiCutoff = asOf < todayIso ? asOf : todayIso;
    const fixiParams = [...params.slice(paramStart), fixiCutoff];
    const buckets = new Map([
      ['3', [0,3]], ['7', [4,7]], ['15', [8,15]], ['30', [16,30]], ['500', [31]],
      ['0-3', [0,3]], ['4-7', [4,7]], ['8-15', [8,15]], ['16-30', [16,30]], ['>30', [31]],
    ]);
    const selected = [...new Set((bucket || '').split(',').map(v => v.trim()).filter(Boolean))];
    let havingSql = '';
    if (selected.length && !selected.includes('All')) {
      const clauses = selected.map(key => {
        const range = buckets.get(key);
        if (!range) throw new Error('Invalid pending EMI bucket');
        params.push(...range);
        return range.length === 1 ? 'PendingInst >= ?' : 'PendingInst BETWEEN ? AND ?';
      });
      havingSql = 'HAVING (' + clauses.join(' OR ') + ')';
    }
    if (!loanType) params.push(Math.floor(maxRows));

    const [dueRows] = await pool.query(
      `SELECT p.Branch, p.Member_id, p.Name, p.LoanId, p.appNo,
              p.Disb_Date, p.Prod_Name,
              CONCAT(IFNULL(p.Agent_Code, ''), '(', IFNULL(p.Agent_Name, ''), ')') AS Agent_Name,
              COUNT(cu.loan_id) AS PendingInst,
              MIN(cu.InsDate) AS FirstDueDate,
              SUM(COALESCE(cu.Total, 0) - COALESCE(cu.paid, 0)) AS DueAmt
       FROM loancarduser cu
       INNER JOIN purchase_details p ON p.LoanId = cu.loan_id
       WHERE ${conds.join(' AND ')}
       GROUP BY p.Branch, p.Member_id, p.Name, p.LoanId, p.appNo, p.Disb_Date, p.Prod_Name, p.Agent_Code, p.Agent_Name
       ${havingSql}
       ORDER BY DATE_FORMAT(p.Disb_Date, '%d/%m/%Y') DESC, p.LoanId ASC
       ${!loanType ? 'LIMIT ?' : ''}`,
      params
    );

    if (!product || product.toLowerCase() === 'fixi loan') {
      const { pendingFixi } = require('../utils/fixiLoan');
      const [loans] = await pool.query(
        `SELECT p.Branch,p.Member_id,p.Name,p.LoanId,p.appNo,p.Disb_Date,p.Prod_Name,p.PlanMode,
                DATE_FORMAT(p.Disb_Date,'%Y-%m-%d') regDateIso,m.Prod_Amo originalAmount,
                IFNULL(m.ROI,60) ROI,m.InterestDuration
         FROM purchase_details p JOIN memberdetails m ON m.appNo=p.appNo AND m.Member_Id=p.Member_id
         WHERE ${fixiConditions.join(' AND ')} ORDER BY p.LoanId DESC`,fixiParams);
      const groups = new Map(loans.map(l=>[l.LoanId,[]]));
      if (groups.size) {
        const [payments] = await pool.query(
          `SELECT loan_id,DATE_FORMAT(payment_date,'%Y-%m-%d') day,payment_amt amount,Remarks split
           FROM payment_det WHERE loan_id IN (?) AND payment_date < DATE_ADD(?, INTERVAL 1 DAY)
           ORDER BY payment_date,Id`,[[...groups.keys()],fixiCutoff]);
        for (const r of payments) groups.get(r.loan_id).push(r);
      }
      const active = [];
      for (const loan of loans) {
        const detail = pendingFixi({...loan,receipts:groups.get(loan.LoanId)},fixiCutoff,fromDate);
        if (!detail.PendingInst || !new Decimal(detail.DueAmt).gt(0)) continue;
        if (havingSql && !selected.some(key=>{
          const [min,max=Infinity] = buckets.get(key);
          return detail.PendingInst>=min && detail.PendingInst<=max;
        })) continue;
        active.push({...loan,...detail});
      }
      dueRows.unshift(...active);
    }

    const loanIds = dueRows.map((r) => r.LoanId).filter(Boolean);
    const appNos = [...new Set(dueRows.map((r) => r.appNo).filter(Boolean))];
    const aggMap = new Map();
    const memMap = new Map();
    const guarMap = new Map();
    if (loanIds.length) {
      const phL = loanIds.map(() => '?').join(',');
      const phA = appNos.length ? appNos.map(() => '?').join(',') : null;
      const [[aggRows], [memRows], [guarRows]] = await Promise.all([
        pool.query(
          `SELECT l.loan_id,
                  SUM(COALESCE(l.paid, 0)) AS TotalPaid,
                  SUM(COALESCE(l.Total, 0) - COALESCE(l.paid, 0)) AS TotalUnpaidAmt,
                  SUBSTRING_INDEX(GROUP_CONCAT(l.Total ORDER BY l.sNo ASC SEPARATOR '|'), '|', 1) AS FirstTotal,
                  DATE_FORMAT(MAX(l.InsDate), '%Y-%m-%d') AS ClosedDate
           FROM loancarduser l
           WHERE l.loan_id IN (${phL})
           GROUP BY l.loan_id`,
          loanIds
        ),
        phA
          ? pool.query(
              `SELECT ID, appNo, mobile, AltMobile, GuarenteerName, Guarant_Mobile, GurMobNo, LoanType
               FROM memberdetails
               WHERE appNo IN (${phA})
               ORDER BY ID ASC`,
              appNos
            )
          : [[]],
        phA
          ? pool.query(
              `SELECT Id, AppId, GuranterName, GuranterMobileNo
               FROM tbl_guranterdetail
               WHERE AppId IN (${phA})
               ORDER BY Id ASC`,
              appNos
            )
          : [[]],
      ]);
      for (const a of aggRows) aggMap.set(String(a.loan_id || '').toUpperCase(), a);
      for (const m of memRows) {
        const ak = String(m.appNo || '').toUpperCase();
        if (ak && !memMap.has(ak)) memMap.set(ak, m);
      }
      for (const g of guarRows) {
        const ak = String(g.AppId || '').toUpperCase();
        if (ak && !guarMap.has(ak)) guarMap.set(ak, g);
      }
    }

    const rows = [];
    for (const row of dueRows) {
      const ak = String(row.appNo || '').toUpperCase();
      const mem = memMap.get(ak);
      if (!mem) continue;
      if (loanType && String(mem.LoanType || '') !== loanType) continue;
      const guar = guarMap.get(ak) || {};
      const agg = row.aggregate || aggMap.get(String(row.LoanId || '').toUpperCase()) || {};
      rows.push({
        Branch: row.Branch || '',
        Member_id: row.Member_id || '',
        Name: row.Name || '',
        LoanId: row.LoanId || '',
        CustomerPhone: [mem.mobile, mem.AltMobile]
          .map((v) => String(v || '').trim())
          .filter(Boolean)
          .join(' '),
        GuarenteerName: String(guar.GuranterName || '').trim() || mem.GuarenteerName || '',
        GurMobNo: String(guar.GuranterMobileNo || '').trim() || String(mem.Guarant_Mobile || '').trim() || mem.GurMobNo || '',
        Disb_Date: fmtDdMmYyyySlash(row.Disb_Date),
        ClosedDate: row.aggregate ? 'Fixi Loan (Open)' : fmtDdMmYyyySlash(agg.ClosedDate),
        NextInstDate: row.FirstDueDate ? fmtDdMmYyyySlash(row.FirstDueDate) : '—',
        PendingInst: Number(row.PendingInst || 0),
        InstallmentAmt: fmtMoney(agg.FirstTotal || 0),
        DueAmt: fmtMoney(row.DueAmt),
        TotalPaid: fmtMoney(agg.TotalPaid || 0),
        TotalDueAmt: fmtMoney(agg.TotalUnpaidAmt || 0),
        Prod_Name: row.Prod_Name || '',
        Agent_Name: row.Agent_Name || '',
      });
      if (rows.length >= maxRows) break;
    }

    const summary = sumCols(rows, ['InstallmentAmt', 'DueAmt', 'TotalPaid', 'TotalDueAmt']);
    summary.PendingInst = 'TOTAL :';

    return {
      reportKey,
      title: 'Pending EMI Report',
      columns: [
        { key: 'Branch', label: 'BRANCH' },
        { key: 'Member_id', label: 'CUSTOMER ID' },
        { key: 'Name', label: 'NAME' },
        { key: 'LoanId', label: 'LOAN ID' },
        { key: 'CustomerPhone', label: 'CUSTOMER. PHONE' },
        { key: 'GuarenteerName', label: 'GUARANTOR NAME' },
        { key: 'GurMobNo', label: 'GUAR. PHONE' },
        { key: 'Disb_Date', label: 'DISB.DATE' },
        { key: 'ClosedDate', label: 'EXPIRY DATE' },
        { key: 'NextInstDate', label: 'INSTDATE' },
        { key: 'PendingInst', label: 'Due Inst.' },
        { key: 'InstallmentAmt', label: 'INST. AMT' },
        { key: 'DueAmt', label: 'DUE AMT' },
        { key: 'TotalPaid', label: 'TOTAL PAID AMT' },
        { key: 'TotalDueAmt', label: 'TOTAL DUE AMT' },
      ],
      rows,
      summary,
      company,
      meta: {
        printDateTime: getPrintClockNow(),
        sheetTitle: 'Pending EMI Report',
        sheetSubTitle: 'Pending EMI Report',
        hideCompanyHeader: true,
        tillDate: asOf,
      },
    };
  }

  /* 17, 18, 19, 20. Mandates Reports (exact MandatesReport.cs / MandatesDetailsReport.cs / RevokeMandatesReport.cs / RevokeMandatesDetailsReport.cs parity) */
  if (reportKey === 'mandates-report') {
    const fDt = fromDate || '2025-10-01';
    const tDt = toIso(q.tillDate) || toDate || todayIso;
    const mandateStatus = String(q.mandateStatus || q.status || 'All').trim().toLowerCase();
    const conds = ['DATE(req.PaymentDate) >= ?', 'DATE(req.PaymentDate) <= ?'];
    const params = [fDt, tDt];
    if (branchId) { conds.push('pu.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(pu.Branch) = UPPER(?)'); params.push(branchName); }
    if (loanId) { conds.push('pu.LoanId = ?'); params.push(loanId); }
    if (search) { conds.push('(pu.Name LIKE ? OR pu.LoanId LIKE ? OR pu.Member_id LIKE ? OR req.subscription_id LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`); }

    if (mandateStatus === 'all' || !mandateStatus) {
      conds.push("LOWER(IFNULL(req.Status, '')) NOT IN ('completed')");
    } else if (mandateStatus === 'live') {
      conds.push("LOWER(IFNULL(req.Status, '')) = 'live'");
    } else if (mandateStatus === 'pending') {
      conds.push("LOWER(IFNULL(req.Status, '')) = 'pending'");
    } else if (mandateStatus === 'initiated') {
      conds.push("LOWER(IFNULL(req.Status, '')) = 'initiated'");
    } else if (mandateStatus === 'completed') {
      conds.push("LOWER(IFNULL(req.Status, '')) = 'completed'");
    } else if (mandateStatus === 'revoked' || mandateStatus === 'revoke') {
      conds.push("LOWER(IFNULL(req.Status, '')) NOT IN ('live', 'pending', 'completed')");
    }
    const mandateMax = Math.min(50000, Math.max(50, Number(q.limit) || 5000));
    params.push(mandateMax);

    const [rowsRaw] = await pool.query(
      `SELECT DATE_FORMAT(req.PaymentDate, '%d-%m-%Y') AS Createdate,
              req.subscription_id AS MandatesId,
              UPPER(IFNULL(req.Status, '')) AS MandateStatus,
              UPPER(IFNULL(req.frequency, '')) AS frequency,
              pu.Member_id AS MemID,
              pu.LoanId AS loan_id,
              UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(pu.Name), ''))) AS Name,
              UPPER(IFNULL(pu.Prod_Name, '')) AS Prod_Name,
              req.startDate AS rawStartDate,
              req.endDate AS rawEndDate,
              ROUND(IFNULL(req.amount, 0) / 100, 2) AS payment_amt,
              UPPER(IFNULL(pu.Branch, '')) AS branchName,
              IFNULL(req.shortLink, '') AS rawLink
       FROM subcriptionreq req
       INNER JOIN purchase_details pu ON pu.LoanId COLLATE utf8mb4_general_ci = req.LoanId COLLATE utf8mb4_general_ci
       LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = pu.Member_id COLLATE utf8mb4_general_ci
                                 AND m.appNo COLLATE utf8mb4_general_ci = pu.appNo COLLATE utf8mb4_general_ci
       WHERE ${conds.join(' AND ')}
       ORDER BY req.LoanId ASC LIMIT ?`,
      params
    );

    const rows = rowsRaw.map((r) => ({
      ...r,
      startDate: fmtDdMmYyyy8(r.rawStartDate),
      endDate: fmtDdMmYyyy8(r.rawEndDate),
      shortLink: String(r.rawLink || '').toUpperCase(),
      rawShortLink: r.rawLink || '',
      hasView: true,
    }));

    return {
      reportKey,
      title: 'Mandates Report',
      columns: [
        { key: 'MandatesId', label: 'MANDATES ID' },
        { key: 'MandateStatus', label: 'MANDATES STATUS' },
        { key: 'frequency', label: 'FREQUENCY' },
        { key: 'MemID', label: 'CUSTOMER ID' },
        { key: 'loan_id', label: 'LOAN ID' },
        { key: 'Name', label: 'NAME' },
        { key: 'Createdate', label: 'CREATE_DATE' },
        { key: 'startDate', label: 'START_DATE' },
        { key: 'endDate', label: 'END_DATE' },
        { key: 'branchName', label: 'BRANCH NAME' },
        { key: 'shortLink', label: 'MANDATES PAYMENT LINK' },
      ],
      rows,
      summary: {},
      meta: {
        printDateTime: getPrintClockNow(),
        fromDateDisp: fmtDashUpper(fDt),
        toDateDisp: fmtDashUpper(tDt),
        sheetSubTitle: `MANDATES REPORT SHEET ( DATE FROM: ${fmtDashUpper(fDt)} DATE TO: ${fmtDashUpper(tDt)} )`,
      },
      company,
    };
  }

  if (reportKey === 'mandates-details-report' || reportKey === 'revoke-mandates-details-report') {
    const isRevoke = reportKey === 'revoke-mandates-details-report';
    const targetLoan = loanId;
    const targetMandate = q.mandateId ? String(q.mandateId).trim() : null;
    if (!targetLoan && !targetMandate) {
      return {
        reportKey,
        title: isRevoke ? 'Revoked Mandates Collection Report' : 'Mandates Collection Report Sheet',
        columns: [],
        rows: [],
        summary: {},
        meta: {
          printDateTime: getPrintClockNow(),
          sheetHeading: isRevoke ? 'REVOKE MANDATES COLLECTION REPORT SHEET' : 'MANDATES COLLECTION REPORT SHEET',
          sheetSubTitle: 'MANDATES REPORT SHEET ()',
          note: 'Please select a Loan ID or click View on a Mandate row.',
        },
        company,
      };
    }

    let reqTbl = isRevoke ? 'subcriptionreqrevokehistory' : 'subcriptionreq';
    let pnTbl = isRevoke ? 'subprenotificationrevokehistory' : 'subprenotification';
    let exTbl = isRevoke ? 'subsexecutionrevokehistory' : 'subsexecution';

    // Scope both the history lookup and its active-mandate fallback before any sync.
    const detailScope = buildBranchInClause('pu.Branch_ID', scope.branchFilterIds);
    const reqConds = ['1=1' + detailScope.clause];
    const reqParams = [...detailScope.params];
    if (targetLoan) { reqConds.push('req.LoanId = ?'); reqParams.push(targetLoan); }
    if (targetMandate) { reqConds.push('req.subscription_id = ?'); reqParams.push(targetMandate); }

    let [reqRows] = await pool.query(
      `SELECT req.*, pu.Member_id AS MemID,
              UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(pu.Name), ''))) AS BorrowerName,
              pu.Branch AS branchName, pu.Prod_Name
       FROM ${reqTbl} req
       INNER JOIN purchase_details pu ON pu.LoanId COLLATE utf8mb4_general_ci = req.LoanId COLLATE utf8mb4_general_ci
       LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = pu.Member_id COLLATE utf8mb4_general_ci
                                 AND m.appNo COLLATE utf8mb4_general_ci = pu.appNo COLLATE utf8mb4_general_ci
       WHERE ${reqConds.join(' AND ')}
       ORDER BY req.Id DESC LIMIT 1`,
      reqParams
    );
    if (!reqRows.length && isRevoke) {
      reqTbl = 'subcriptionreq';
      pnTbl = 'subprenotification';
      exTbl = 'subsexecution';
      [reqRows] = await pool.query(
        `SELECT req.*, pu.Member_id AS MemID,
                UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(pu.Name), ''))) AS BorrowerName,
                pu.Branch AS branchName, pu.Prod_Name
         FROM subcriptionreq req
         INNER JOIN purchase_details pu ON pu.LoanId COLLATE utf8mb4_general_ci = req.LoanId COLLATE utf8mb4_general_ci
         LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = pu.Member_id COLLATE utf8mb4_general_ci
                                   AND m.appNo COLLATE utf8mb4_general_ci = pu.appNo COLLATE utf8mb4_general_ci
         WHERE ${reqConds.join(' AND ')}
         ORDER BY req.Id DESC LIMIT 1`,
        reqParams
      );
    }
    const reqHeader = reqRows[0];
    if (!reqHeader) {
      return {
        reportKey,
        title: isRevoke ? 'Revoked Mandates Collection Report' : 'Mandates Collection Report Sheet',
        columns: [],
        rows: [],
        summary: {},
        meta: {
          printDateTime: getPrintClockNow(),
          sheetHeading: isRevoke ? 'REVOKE MANDATES COLLECTION REPORT SHEET' : 'MANDATES COLLECTION REPORT SHEET',
          sheetSubTitle: 'MANDATES REPORT SHEET ()',
          note: 'NO RECORD FOUND',
        },
        company,
      };
    }

    const mId = reqHeader.subscription_id;
    const lId = reqHeader.LoanId;
    const cfg = getSetuRuntimeConfig();
    const shouldSyncPending = q.syncPending === 'true' || (cfg.mode === 'live' && q.syncPending !== 'false');
    if (!isRevoke && shouldSyncPending) {
      try {
        const [pendingPns] = await pool.query(
          `SELECT EntryId, LoanId, mandateId, sequenceNumber
           FROM ${pnTbl}
           WHERE LoanId = ? AND mandateId = ? AND LOWER(IFNULL(status, '')) = 'pending'
           ORDER BY EntryId DESC LIMIT 25`,
          [lId, mId]
        );
        if (pendingPns.length) {
          await refreshPredebitNotificationStatus(
            pendingPns.map((x) => ({
              loanId: x.LoanId,
              entryId: x.EntryId,
              sequenceNumber: x.sequenceNumber,
              ...(q.simulateStatus ? { simulateStatus: q.simulateStatus } : {}),
            }))
          );
        }
      } catch (_) {
        // Non-fatal: still render details report from DB
      }
    }

    const [[pnRows], [exRows]] = await Promise.all([
      pool.query(
        `SELECT EntryId, mandateId, sequenceNumber, status, ExecutionStatus, Remark, createdAt, entryDate, executionDate, amount
         FROM ${pnTbl}
         WHERE LoanId = ? AND mandateId = ?
         ORDER BY CAST(IFNULL(sequenceNumber, 0) AS UNSIGNED) ASC, EntryId ASC`,
        [lId, mId]
      ),
      pool.query(
        `SELECT EntryId, mandateId, sequenceNumber, status, createdAt, entryDate, executionDate, amount,
                Description, Code, NpciErrCode, NpciErrDesc, NpciRespCode, NpciRespDesc, SetuDescription
         FROM ${exTbl}
         WHERE LoanId = ? AND mandateId = ?
         ORDER BY CAST(IFNULL(sequenceNumber, 0) AS UNSIGNED) ASC, EntryId ASC`,
        [lId, mId]
      ),
    ]);

    // Merge Pre-Notification rows with Execution rows by sequenceNumber (capturing both paired and orphan executions)
    const exBySeq = new Map();
    const usedExIds = new Set();
    for (const ex of exRows) {
      const k = String(ex.sequenceNumber || '');
      const prev = exBySeq.get(k);
      if (prev && String(prev.status || '').toLowerCase() === 'success' && String(ex.status || '').toLowerCase() !== 'success') {
        continue;
      }
      exBySeq.set(k, ex);
    }

    const combined = [];
    for (const pn of pnRows) {
      const k = String(pn.sequenceNumber || '');
      const ex = exBySeq.get(k) || null;
      if (ex) usedExIds.add(ex.EntryId);
      const rawNotifStatus = String(pn.status || '').toUpperCase();
      const notifRemarkClean = pn.Remark && pn.Remark !== 'Status Update' && pn.Remark !== 'Update By webhook' ? pn.Remark : '';
      const descText = ex
        ? (formatExecReason(ex) || ex.Description || '')
        : (rawNotifStatus === 'FAILED' ? (pn.Remark || '') : notifRemarkClean);
      combined.push({
        seqNum: Number(pn.sequenceNumber || 0),
        entrySort: Number(pn.EntryId || 0),
        MandatesId: mId,
        sequenceNumber: pn.sequenceNumber || '',
        MandateStatus: isRevoke ? 'REVOKE' : String(reqHeader.Status || '').toUpperCase(),
        NotificationStatus: rawNotifStatus === 'SUCCESS' ? 'SENT' : rawNotifStatus,
        ExecutionStatus: String(ex?.status || '').toUpperCase(),
        frequency: String(reqHeader.frequency || '').toUpperCase(),
        MemID: reqHeader.MemID || '',
        loan_id: lId,
        Name: String(reqHeader.BorrowerName || '').toUpperCase(),
        NotificationDate: fmtDdMmYyyySlash(pn.createdAt || pn.entryDate),
        ExecutionDate: ex ? fmtDdMmYyyySlash(ex.executionDate || ex.createdAt || ex.entryDate) : fmtDdMmYyyySlash(pn.executionDate),
        payment_amt: fmtPaiseToRupees(ex?.amount ?? pn.amount),
        branchName: String(reqHeader.branchName || '').toUpperCase(),
        Description: String(descText || '').toUpperCase(),
      });
    }
    for (const ex of exRows) {
      if (usedExIds.has(ex.EntryId)) continue;
      combined.push({
        seqNum: Number(ex.sequenceNumber || 0),
        entrySort: Number(ex.EntryId || 0) + 10000000,
        MandatesId: mId,
        sequenceNumber: ex.sequenceNumber || '',
        MandateStatus: isRevoke ? 'REVOKE' : String(reqHeader.Status || '').toUpperCase(),
        NotificationStatus: '',
        ExecutionStatus: String(ex.status || '').toUpperCase(),
        frequency: String(reqHeader.frequency || '').toUpperCase(),
        MemID: reqHeader.MemID || '',
        loan_id: lId,
        Name: String(reqHeader.BorrowerName || '').toUpperCase(),
        NotificationDate: '',
        ExecutionDate: fmtDdMmYyyySlash(ex.executionDate || ex.createdAt || ex.entryDate),
        payment_amt: fmtPaiseToRupees(ex.amount),
        branchName: String(reqHeader.branchName || '').toUpperCase(),
        Description: String(formatExecReason(ex) || ex.Description || '').toUpperCase(),
      });
    }
    const [verified]=await pool.query(`SELECT execution_id,seq,rrn,paise,DATE_FORMAT(COALESCE(actual_day,debit_day),'%d/%m/%Y') day, DATE_FORMAT(debit_day,'%d/%m/%Y') scheduled, actual_day
      FROM setu_debit_register WHERE loan_id=? AND mandate_id=?`,[lId,mId]);
    const remaining=new Map(verified.map(d=>[String(d.seq),d]));
    for(let i=0;i<combined.length;i++){
      const row=combined[i],k=String(row.sequenceNumber);
      const d=remaining.get(k);
      row.RequestedAmount=row.payment_amt;
      row.payment_amt='0.00';
      if(d && (row.ExecutionStatus==='SUCCESS'||!exBySeq.has(k)||exBySeq.get(k)?.status!=='success')){
        Object.assign(row,{ExecutionStatus:'SUCCESS',ExecutionDate:d.day,DebitDate:d.actual_day?d.day:'Unverified',ScheduledDay:d.scheduled,RRN:d.rrn,ExecutionId:d.execution_id,
          payment_amt:new Decimal(d.paise).div(100).toFixed(2),Description:'SUCCESS'});
        remaining.delete(k);
      }else if(row.ExecutionStatus==='SUCCESS'){
        combined.splice(i--,1);
      }
    }
    for(const d of remaining.values())combined.push({seqNum:Number(d.seq),sequenceNumber:d.seq,
      MandatesId:mId,loan_id:lId,MemID:reqHeader.MemID,Name:reqHeader.BorrowerName,
      branchName:reqHeader.branchName,ExecutionDate:d.day,DebitDate:d.actual_day?d.day:'Unverified',ScheduledDay:d.scheduled,ExecutionStatus:'SUCCESS',RRN:d.rrn,
      ExecutionId:d.execution_id,payment_amt:new Decimal(d.paise).div(100).toFixed(2),Description:'SUCCESS'});
    combined.sort((a, b) => (a.seqNum - b.seqNum) || (a.entrySort - b.entrySort));

    const totalSuccessAmt = combined
      .filter((r) => r.ExecutionStatus === 'SUCCESS')
      .reduce((acc, r) => acc.plus(r.payment_amt || 0), new Decimal(0))
      .toFixed(2);

    return {
      reportKey,
      title: isRevoke ? 'Revoked Mandates Collection Report' : 'Mandates Collection Report Sheet',
      columns: [
        { key: 'MandatesId', label: 'MANDATES ID' },
        { key: 'sequenceNumber', label: 'SEQUENCE NO' },
        { key: 'MandateStatus', label: 'MANDATES STATUS' },
        { key: 'NotificationStatus', label: 'NOTIFICATION STATUS' },
        { key: 'ExecutionStatus', label: 'EXECUTION STATUS' },
        { key: 'frequency', label: 'FREQUENCY' },
        { key: 'MemID', label: 'CUSTOMER ID' },
        { key: 'loan_id', label: 'LOAN ID' },
        { key: 'Name', label: 'NAME' },
        { key: 'NotificationDate', label: 'NOTIFICATION DATE' },
        { key: 'ExecutionDate', label: 'EXECUTION DATE' },
        { key: 'ScheduledDay', label: 'SCHEDULED DATE' }, { key: 'DebitDate', label: 'SETU DEBIT DATE (IST)' },
        { key: 'RequestedAmount', label: 'REQUESTED' }, { key: 'RRN', label:'SETU RRN' },
        { key: 'payment_amt', label: 'PAYMENT AMOUNT' },
        { key: 'branchName', label: 'BRANCH NAME' },
        { key: 'Description', label: 'MANDATES EXECUTION DESCRIPTION' },
      ],
      rows: combined,
      summary: { totalSuccessAmt },
      meta: {
        ...reqHeader,
        printDateTime: getPrintClockNow(),
        sheetHeading: isRevoke ? 'REVOKE MANDATES COLLECTION REPORT SHEET' : 'MANDATES COLLECTION REPORT SHEET',
        sheetSubTitle: 'MANDATES REPORT SHEET ()',
      },
      company,
    };
  }

  if (reportKey === 'revoke-mandates-report') {
    const fDt = fromDate || '2025-10-01';
    const tDt = toIso(q.tillDate) || toDate || todayIso;
    const mandateStatus = String(q.mandateStatus || q.status || 'All').trim().toLowerCase();
    const outerConds = ['DATE(PaymentDate) >= ?', 'DATE(PaymentDate) <= ?'];
    const outerParams = [fDt, tDt];
    if (branchId) { outerConds.push('Branch_ID = ?'); outerParams.push(branchId); }
    else if (branchName) { outerConds.push('UPPER(branchName) = UPPER(?)'); outerParams.push(branchName); }
    if (loanId) { outerConds.push('loan_id = ?'); outerParams.push(loanId); }
    if (search) { outerConds.push('(Name LIKE ? OR loan_id LIKE ? OR MemID LIKE ? OR MandatesId LIKE ?)'); outerParams.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`); }

    if (mandateStatus === 'all' || !mandateStatus) {
      outerConds.push("LOWER(MandateStatus) IN ('completed', 'revoke')");
    } else if (mandateStatus === 'completed') {
      outerConds.push("LOWER(MandateStatus) = 'completed'");
    } else {
      outerConds.push("LOWER(MandateStatus) = 'revoke'");
    }
    const revokeMax = Math.min(10000, Math.max(50, Number(q.limit) || 5000));
    outerParams.push(revokeMax);

    const [rowsRaw] = await pool.query(
      `SELECT Createdate, MandatesId, MandateStatus, frequency, MemID, loan_id, Name, Prod_Name,
              rawStartDate, rawEndDate, payment_amt, branchName, rawLink
       FROM (
         SELECT req.PaymentDate,
                DATE_FORMAT(req.PaymentDate, '%d-%m-%Y') AS Createdate,
                req.subscription_id AS MandatesId,
                'REVOKE' AS MandateStatus,
                UPPER(IFNULL(req.frequency, '')) AS frequency,
                pu.Member_id AS MemID,
                pu.LoanId AS loan_id,
                UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(pu.Name), ''))) AS Name,
                UPPER(IFNULL(pu.Prod_Name, '')) AS Prod_Name,
                req.startDate AS rawStartDate,
                req.endDate AS rawEndDate,
                ROUND(IFNULL(req.amount, 0) / 100, 2) AS payment_amt,
                UPPER(IFNULL(pu.Branch, '')) AS branchName,
                pu.Branch_ID,
                IFNULL(req.shortLink, '') AS rawLink
         FROM subcriptionreqrevokehistory req
         INNER JOIN purchase_details pu ON pu.LoanId COLLATE utf8mb4_general_ci = req.LoanId COLLATE utf8mb4_general_ci
         LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = pu.Member_id COLLATE utf8mb4_general_ci
                                   AND m.appNo COLLATE utf8mb4_general_ci = pu.appNo COLLATE utf8mb4_general_ci

         UNION ALL

         SELECT req.PaymentDate,
                DATE_FORMAT(req.PaymentDate, '%d-%m-%Y') AS Createdate,
                req.subscription_id AS MandatesId,
                UPPER(IFNULL(req.Status, '')) AS MandateStatus,
                UPPER(IFNULL(req.frequency, '')) AS frequency,
                pu.Member_id AS MemID,
                pu.LoanId AS loan_id,
                UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(pu.Name), ''))) AS Name,
                UPPER(IFNULL(pu.Prod_Name, '')) AS Prod_Name,
                req.startDate AS rawStartDate,
                req.endDate AS rawEndDate,
                ROUND(IFNULL(req.amount, 0) / 100, 2) AS payment_amt,
                UPPER(IFNULL(pu.Branch, '')) AS branchName,
                pu.Branch_ID,
                IFNULL(req.shortLink, '') AS rawLink
         FROM subcriptionreq req
         INNER JOIN purchase_details pu ON pu.LoanId COLLATE utf8mb4_general_ci = req.LoanId COLLATE utf8mb4_general_ci
         LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = pu.Member_id COLLATE utf8mb4_general_ci
                                   AND m.appNo COLLATE utf8mb4_general_ci = pu.appNo COLLATE utf8mb4_general_ci
       ) t
       WHERE ${outerConds.join(' AND ')}
       ORDER BY PaymentDate DESC, loan_id ASC LIMIT ?`,
      outerParams
    );

    const rows = rowsRaw.map((r) => ({
      ...r,
      startDate: fmtDdMmYyyy8(r.rawStartDate),
      endDate: fmtDdMmYyyy8(r.rawEndDate),
      shortLink: String(r.rawLink || '').toUpperCase(),
      rawShortLink: r.rawLink || '',
      hasView: true,
      detailsKey: r.MandateStatus === 'COMPLETED' ? 'mandates-details-report' : 'revoke-mandates-details-report',
    }));

    return {
      reportKey,
      title: 'Revoke Mandates Report',
      columns: [
        { key: 'MandatesId', label: 'MANDATES ID' },
        { key: 'MandateStatus', label: 'MANDATES STATUS' },
        { key: 'frequency', label: 'FREQUENCY' },
        { key: 'MemID', label: 'CUSTOMER ID' },
        { key: 'loan_id', label: 'LOAN ID' },
        { key: 'Name', label: 'NAME' },
        { key: 'Createdate', label: 'CREATE_DATE' },
        { key: 'startDate', label: 'START_DATE' },
        { key: 'endDate', label: 'END_DATE' },
        { key: 'branchName', label: 'BRANCH NAME' },
        { key: 'shortLink', label: 'MANDATES PAYMENT LINK' },
      ],
      rows,
      summary: {},
      meta: {
        printDateTime: getPrintClockNow(),
        fromDateDisp: fmtDashUpper(fDt),
        toDateDisp: fmtDashUpper(tDt),
        sheetSubTitle: `REVOKE MANDATES REPORT SHEET ( DATE FROM: ${fmtDashUpper(fDt)} DATE TO: ${fmtDashUpper(tDt)} )`,
      },
      company,
    };
  }

  if (reportKey === 'mandates-on-date-report') {
    const fDt = fromDate || todayIso;
    const tDt = toDate || todayIso;
    const onDateMax = Math.min(50000, Math.max(50, Number(q.limit) || 25000));
    const dateBasisRaw = String(q.dateBasis || 'notification').trim().toLowerCase();
    const dateBasis = ['all', 'execution', 'notification'].includes(dateBasisRaw) ? dateBasisRaw : 'notification';
    const scheduledDate = toIso(q.scheduledDate) || '';
    const scheduledFormats = scheduledDate
      ? [scheduledDate, scheduledDate.split('-').reverse().join('')]
      : [];
    const notifFilterRaw = q.notificationStatus && q.notificationStatus !== 'All' ? String(q.notificationStatus).trim() : null;
    const execFilterRaw = q.executionStatus && q.executionStatus !== 'All' ? String(q.executionStatus).trim() : null;
    const normNotif = notifFilterRaw ? (notifFilterRaw.toLowerCase() === 'sent' ? 'success' : notifFilterRaw) : null;
    const toEpochMs = (val) => {
      if (!val) return 0;
      if (val instanceof Date) return val.getTime();
      const s = String(val).trim();
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) {
        const t = Date.parse(`${s.replace(' ', 'T')}+05:30`);
        return Number.isNaN(t) ? 0 : t;
      }
      const t = Date.parse(s);
      return Number.isNaN(t) ? 0 : t;
    };

    // Auto-sync any pending Setu notification & initiated/pending execution rows in this date window when running live
    // (or explicitly requested via Refresh Status) so Current Mandates Report shows live SUCCESS / FAILED immediately.
    const cfg = getSetuRuntimeConfig();
    const shouldSyncPending = q.syncPending === 'true' || (cfg.mode === 'live' && q.syncPending !== 'false');
    let syncedNotifCount = 0;
    let syncedNotifUpdated = 0;
    let syncedExecCount = 0;
    let syncedExecUpdated = 0;
    if (shouldSyncPending) {
      if (dateBasis !== 'execution') {
        try {
          const syncConds = [
            '((pn.entryDate >= ? AND pn.entryDate <= ?) OR (pn.entryDate IS NULL AND SUBSTRING(pn.createdAt, 1, 10) BETWEEN ? AND ?))',
            "LOWER(IFNULL(pn.status, '')) IN ('pending', 'initiated')",
          ];
          const syncParams = [`${fDt} 00:00:00`, `${tDt} 23:59:59`, fDt, tDt];
          if (loanId) { syncConds.push('pn.LoanId = ?'); syncParams.push(loanId); }
          const [pendingPns] = await pool.query(
            `SELECT pn.EntryId, pn.LoanId, pn.mandateId, pn.sequenceNumber
             FROM subprenotification pn
             WHERE ${syncConds.join(' AND ')}
             ORDER BY pn.EntryId DESC LIMIT 500`,
            syncParams
          );
          syncedNotifCount = pendingPns.length;
          if (pendingPns.length) {
            const syncRes = await refreshPredebitNotificationStatus(
              pendingPns.map((x) => ({
                loanId: x.LoanId,
                entryId: x.EntryId,
                sequenceNumber: x.sequenceNumber,
                ...(q.simulateStatus ? { simulateStatus: q.simulateStatus } : {}),
              }))
            );
            syncedNotifUpdated = (syncRes?.results || []).filter((r) => r.ok && String(r.status || '').toLowerCase() !== 'pending').length;
          }
        } catch (_) {
          // Non-fatal: still render report from current DB state
        }
      }
      try {
        const execSyncConds = [
          "LOWER(IFNULL(se.status, '')) IN ('pending', 'initiated')",
          "LOWER(IFNULL(pn.status, '')) = 'success'",
          '((se.entryDate >= ? AND se.entryDate <= ?) OR (se.entryDate IS NULL AND SUBSTRING(se.createdAt, 1, 10) BETWEEN ? AND ?) OR (pn.entryDate >= ? AND pn.entryDate <= ?))',
        ];
        const execSyncParams = [`${fDt} 00:00:00`, `${tDt} 23:59:59`, fDt, tDt, `${fDt} 00:00:00`, `${tDt} 23:59:59`];
        if (loanId) { execSyncConds.push('se.LoanId = ?'); execSyncParams.push(loanId); }
        const [pendingExecs] = await pool.query(
          `SELECT pn.EntryId, pn.LoanId, pn.sequenceNumber
           FROM subsexecution se
           INNER JOIN subprenotification pn
             ON pn.LoanId COLLATE utf8mb4_general_ci = se.LoanId COLLATE utf8mb4_general_ci
            AND pn.sequenceNumber COLLATE utf8mb4_general_ci = se.sequenceNumber COLLATE utf8mb4_general_ci
           WHERE ${execSyncConds.join(' AND ')}
           ORDER BY se.EntryId DESC LIMIT 200`,
          execSyncParams
        );
        syncedExecCount = pendingExecs.length;
        if (pendingExecs.length) {
          const execRes = await syncExecutionStatusBatch({
            items: pendingExecs.map((x) => ({
              loanId: x.LoanId,
              entryId: x.EntryId,
              sequenceNumber: x.sequenceNumber,
            })),
            ...(q.simulateOutcome || q.simulateStatus ? { simulateOutcome: q.simulateOutcome || q.simulateStatus } : {}),
          });
          syncedExecUpdated = (execRes?.results || []).filter((r) => r.ok && !['pending', 'initiated'].includes(String(r.status || '').toLowerCase())).length;
        }
      } catch (_) {
        // Non-fatal: still render report from current DB state
      }
    }

    const notifConds = scheduledDate
      ? ['pn.executionDate IN (?, ?)']
      : ['((pn.entryDate >= ? AND pn.entryDate <= ?) OR (pn.entryDate IS NULL AND SUBSTRING(pn.createdAt, 1, 10) BETWEEN ? AND ?))'];
    const notifParams = scheduledDate ? scheduledFormats : [`${fDt} 00:00:00`, `${tDt} 23:59:59`, fDt, tDt];
    if (loanId) { notifConds.push('pn.LoanId = ?'); notifParams.push(loanId); }
    notifParams.push(onDateMax * 2);

    const execConds = [
      '((ex.entryDate >= ? AND ex.entryDate <= ?) OR (ex.entryDate IS NULL AND SUBSTRING(ex.createdAt, 1, 10) BETWEEN ? AND ?))',
    ];
    const execParams = [`${fDt} 00:00:00`, `${tDt} 23:59:59`, fDt, tDt];
    if (loanId) { execConds.push('ex.LoanId = ?'); execParams.push(loanId); }
    execParams.push(onDateMax * 2);

    const [[notifsByDate], [execsByDate]] = await Promise.all([
      dateBasis !== 'execution'
        ? pool.query(
            `SELECT pn.EntryId, pn.mandateId AS MandatesId, pn.sequenceNumber,
                    UPPER(IFNULL(pn.status, '')) AS NotificationStatus,
                    UPPER(IFNULL(pn.ExecutionStatus, '')) AS ExecutionStatus,
                    pn.Remark,
                    pn.LoanId AS loan_id,
                    pn.createdAt, pn.entryDate, pn.executionDate,
                    pn.amount
             FROM subprenotification pn
             WHERE ${notifConds.join(' AND ')}
             ORDER BY pn.EntryId ASC LIMIT ?`,
            notifParams
          )
        : Promise.resolve([[]]),
      dateBasis !== 'notification'
        ? pool.query(
            `SELECT ex.EntryId, ex.LoanId, ex.mandateId, ex.sequenceNumber, ex.status, ex.executionDate, ex.createdAt, ex.entryDate,
                    ex.Description, ex.Code, ex.NpciErrCode, ex.NpciErrDesc, ex.NpciRespCode, ex.NpciRespDesc, ex.SetuDescription, ex.amount
             FROM subsexecution ex
             WHERE ${execConds.join(' AND ')}
             ORDER BY ex.EntryId ASC LIMIT ?`,
            execParams
          )
        : Promise.resolve([[]]),
    ]);

    // Merge today's/range notifications + today's/range executions cleanly using fast indexed LoanId lookups (zero 48k x 48k join).
    const exMap = new Map();
    const normKey = (a, b, c = '') => `${String(a || '').trim().toUpperCase()}|${String(b || '').trim().toUpperCase()}${c !== undefined && c !== null && c !== '' ? `|${String(c).trim()}` : ''}`;
    const recordExec = (e) => {
      const k = normKey(e.LoanId, e.mandateId, e.sequenceNumber);
      const prev = exMap.get(k);
      if (prev && String(prev.status || '').toLowerCase() === 'success' && String(e.status || '').toLowerCase() !== 'success') {
        return;
      }
      exMap.set(k, e);
    };
    execsByDate.forEach(recordExec);

    const seenSeq = new Set();
    const itemsList = [];
    for (const n of notifsByDate) {
      const k = normKey(n.loan_id, n.MandatesId, n.sequenceNumber);
      if (!seenSeq.has(k)) {
        seenSeq.add(k);
        itemsList.push(n);
      }
    }

    // Lookup parent notifications for executions in range whose notifications were sent on an earlier date (e.g. 09-Dec -> executed 11-Dec).
    const missingExecKeys = [];
    const missingExecLoanIds = new Set();
    for (const [k, ex] of exMap.entries()) {
      if (!seenSeq.has(k)) {
        missingExecKeys.push(k);
        if (ex.LoanId) missingExecLoanIds.add(ex.LoanId);
      }
    }

    const pnBySeq = new Map();
    if (missingExecLoanIds.size) {
      const exLoanArr = [...missingExecLoanIds];
      const phEx = exLoanArr.map(() => '?').join(',');
      const [parentPns] = await pool.query(
        `SELECT pn.EntryId, pn.mandateId AS MandatesId, pn.sequenceNumber,
                UPPER(IFNULL(pn.status, '')) AS NotificationStatus,
                UPPER(IFNULL(pn.ExecutionStatus, '')) AS ExecutionStatus,
                pn.Remark,
                pn.LoanId AS loan_id,
                pn.createdAt, pn.entryDate, pn.executionDate,
                pn.amount
         FROM subprenotification pn
         WHERE pn.LoanId IN (${phEx})
         ORDER BY pn.EntryId ASC`,
        exLoanArr
      );
      for (const pn of parentPns) {
        pnBySeq.set(normKey(pn.loan_id, pn.MandatesId, pn.sequenceNumber), pn);
      }
    }

    for (const k of missingExecKeys) {
      if (seenSeq.has(k)) continue;
      seenSeq.add(k);
      const pn = pnBySeq.get(k);
      if (pn) {
        itemsList.push(pn);
      } else {
        const ex = exMap.get(k);
        itemsList.push({
          EntryId: Number(ex.EntryId || 0),
          MandatesId: ex.mandateId,
          sequenceNumber: ex.sequenceNumber || '',
          NotificationStatus: '',
          ExecutionStatus: String(ex.status || '').toUpperCase(),
          Remark: '',
          loan_id: ex.LoanId,
          createdAt: null,
          entryDate: ex.entryDate,
          executionDate: ex.executionDate || '',
          amount: ex.amount,
          _orphanEx: true,
        });
      }
    }

    // Scheduled requests retain their original basis for pre-debit operations.
    // Historical records without a confirmed timestamp are labelled separately.
    const debitBasis = scheduledDate ? 'debit_day' : 'COALESCE(actual_day,debit_day)';
    const [debits]=await pool.query(
      `SELECT execution_id,mandate_id,seq,loan_id,rrn,paise,origin,payment_id,
        DATE_FORMAT(COALESCE(actual_day,debit_day),'%Y-%m-%d') AS day, actual_day, DATE_FORMAT(debit_day,'%d/%m/%Y') scheduled FROM setu_debit_register
        WHERE ${debitBasis} BETWEEN ? AND ? ${loanId?'AND loan_id=?':''}
        ORDER BY day DESC,execution_id DESC`,
      [scheduledDate||fDt,scheduledDate||tDt,...(loanId?[loanId]:[])]);
    const bySeq=new Map(itemsList.map(n=>[normKey(n.loan_id,n.MandatesId,n.sequenceNumber),n]));
    const missingParents=new Map();
    for(const d of debits){
      const key=normKey(d.loan_id,d.mandate_id,d.seq);
      let n=bySeq.get(key);
      if(!n){
        n={loan_id:d.loan_id,MandatesId:d.mandate_id,sequenceNumber:d.seq,NotificationStatus:''};
        itemsList.push(n);
        bySeq.set(key,n);
        missingParents.set(key,n);
      }
      n.debit=d;
    }
    if(missingParents.size){
      const ids=[...new Set(debits.map(d=>d.mandate_id))];
      const [parents]=await pool.query(`SELECT LoanId,mandateId,sequenceNumber,status,createdAt,entryDate
        FROM subprenotification WHERE mandateId IN (?) ORDER BY EntryId`,[ids]);
      for(const parent of parents){
        const n=missingParents.get(normKey(parent.LoanId,parent.mandateId,parent.sequenceNumber));
        if(n)Object.assign(n,{NotificationStatus:parent.status,createdAt:parent.createdAt,entryDate:parent.entryDate});
      }
    }
    const lIds = [...new Set(itemsList.map((n) => n.loan_id).filter(Boolean))];
    const notifLoanIds = [...new Set(notifsByDate.map((n) => n.loan_id).filter(Boolean))];
    const pdMap = new Map();
    const subMap = new Map();
    if (lIds.length) {
      const ph = lIds.map(() => '?').join(',');
      const [[pds], [subs], [exRows]] = await Promise.all([
        pool.query(
          `SELECT p.LoanId, p.Member_id, UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), ''))) AS Name, UPPER(TRIM(p.Branch)) AS Branch, p.Branch_ID, m.mobile
           FROM purchase_details p
           LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                                     AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
           WHERE p.LoanId IN (${ph})`,
          lIds
        ),
        pool.query(`SELECT subscription_id, LoanId, UPPER(IFNULL(Status,'')) AS Status, UPPER(IFNULL(frequency,'')) AS frequency, shortLink FROM subcriptionreq WHERE LoanId IN (${ph})`, lIds),
        notifLoanIds.length
          ? pool.query(
              `SELECT EntryId, LoanId, mandateId, sequenceNumber, status, executionDate, createdAt, entryDate,
                      Description, Code, NpciErrCode, NpciErrDesc, NpciRespCode, NpciRespDesc, SetuDescription, amount
               FROM subsexecution
               WHERE LoanId IN (${notifLoanIds.map(() => '?').join(',')})
               ORDER BY EntryId ASC`,
              notifLoanIds
            )
          : Promise.resolve([[]]),
      ]);
      pds.forEach((p) => pdMap.set(String(p.LoanId || '').trim().toUpperCase(), p));
      subs.forEach((s) => subMap.set(`${String(s.LoanId || '').trim().toUpperCase()}|${String(s.subscription_id || '').trim().toUpperCase()}`, s));
      const missingSubLoanIds = [...new Set(
        itemsList
          .filter((n) => !subMap.has(`${String(n.loan_id || '').trim().toUpperCase()}|${String(n.MandatesId || '').trim().toUpperCase()}`))
          .map((n) => n.loan_id)
          .filter(Boolean)
      )];
      if (missingSubLoanIds.length) {
        const phMiss = missingSubLoanIds.map(() => '?').join(',');
        const [[histSubs], [revSubs]] = await Promise.all([
          pool.query(`SELECT subscription_id, LoanId, UPPER(IFNULL(Status,'')) AS Status, UPPER(IFNULL(frequency,'')) AS frequency, shortLink FROM subcriptionreqhistory WHERE LoanId IN (${phMiss})`, missingSubLoanIds).catch(() => [[]]),
          pool.query(`SELECT subscription_id, LoanId, UPPER(IFNULL(Status,'')) AS Status, UPPER(IFNULL(frequency,'')) AS frequency, shortLink FROM subcriptionreqrevokehistory WHERE LoanId IN (${phMiss})`, missingSubLoanIds).catch(() => [[]]),
        ]);
        for (const hs of [...histSubs, ...revSubs]) {
          const hk = `${String(hs.LoanId || '').trim().toUpperCase()}|${String(hs.subscription_id || '').trim().toUpperCase()}`;
          if (!subMap.has(hk)) subMap.set(hk, hs);
        }
      }
      exRows.forEach(recordExec);
    }

    const rowsUnsorted = [];
    for (const n of itemsList) {
      const d=n.debit;
      const p = pdMap.get(String(n.loan_id || '').trim().toUpperCase()) ||
        (d && scope.isAdmin && !branchId && !branchName ? {Branch:'UNASSIGNED',Name:'Unmatched loan'} : null);
      const s = subMap.get(normKey(n.loan_id,n.MandatesId)) || (d ? {} : null);
      if (!p || !s) continue;
      if (branchId && p.Branch_ID !== branchId) continue;
      if (branchName && String(p.Branch || '').trim().toUpperCase() !== branchName.toUpperCase()) continue;
      const ex = exMap.get(normKey(n.loan_id, n.MandatesId, n.sequenceNumber)) || null;
      const notifStatusDisp = String(n.NotificationStatus || '').toUpperCase();
      const originalStatus=ex ? String(ex.status || '').toUpperCase()
        : (notifStatusDisp === 'FAILED' ? '' : String(n.ExecutionStatus || 'PENDING').toUpperCase());
      if(!d && originalStatus==='SUCCESS')continue;
      const execStatusDisp=d?'SUCCESS':originalStatus;
      if (normNotif && notifStatusDisp !== normNotif.toUpperCase()) continue;
      if (execFilterRaw && execStatusDisp !== execFilterRaw.toUpperCase()) continue;
      if (!normNotif && !execFilterRaw && status && status !== 'All') {
        const legacySt = (status.toLowerCase() === 'sent' ? 'success' : status).toUpperCase();
        if (notifStatusDisp !== legacySt && execStatusDisp !== legacySt) continue;
      }
      if (search) {
        const sLow = search.toLowerCase();
        if (!`${p.Name} ${n.loan_id} ${p.Member_id} ${n.MandatesId}`.toLowerCase().includes(sLow)) continue;
      }

      const descDisp = ex
        ? (formatExecReason(ex) || ex.Description || '')
        : (notifStatusDisp === 'FAILED' ? (n.Remark || '') : '');
      const sortMs = d ? Date.parse(d.day) : Math.max(toEpochMs(ex?.entryDate || ex?.createdAt), toEpochMs(n.entryDate || n.createdAt));

      rowsUnsorted.push({
        _sortMs: sortMs,
        _sortId: Number(n.EntryId || ex?.EntryId || 0),
        _hasExec: Boolean(d||ex),
        MandatesId: n.MandatesId,
        sequenceNumber: n.sequenceNumber,
        MandateStatus: s.Status || '',
        NotificationStatus: notifStatusDisp,
        ExecutionStatus: execStatusDisp,
        frequency: s.frequency || '',
        MemID: p.Member_id,
        loan_id: n.loan_id,
        Name: p.Name,
        mobile: p.mobile || '',
        ...(scheduledDate ? { ScheduledExecutionDate: fmtDdMmYyyySlash(n.executionDate), HasExecution: Boolean(d||ex) } : {}),
        NotificationDate: n._orphanEx ? '' : fmtDdMmYyyyTimeIst(n.createdAt || n.entryDate),
        ExecutionDate: d ? d.day.split('-').reverse().join('/') : ex ? fmtDdMmYyyyTimeIst(ex.entryDate || ex.createdAt || ex.executionDate) : fmtDdMmYyyySlash(n.executionDate),
        payment_amt: d ? new Decimal(d.paise).div(100).toFixed(2) : '0.00',
        RequestedAmount: fmtPaiseToRupees(n.amount ?? ex?.amount ?? d?.paise) || '0',
        DebitDate:d ? (d.actual_day ? d.day.split('-').reverse().join('/') : 'Unverified') : '',
        ScheduledDay:d?.scheduled||fmtDdMmYyyySlash(n.executionDate),
        RRN:d?.rrn||'', ExecutionId:d?.execution_id||'',
        branchName: p.Branch,
        Description: d ? (!d.loan_id?'UNMAPPED SETU DEBIT':d.origin==='live'&&!d.payment_id?'SUCCESS - ALLOCATION PENDING':'SUCCESS') : String(descDisp || '').toUpperCase(),
      });
    }

    {
      rowsUnsorted.sort((a, b) => (b._sortMs - a._sortMs) || (b._sortId - a._sortId));
    }

    if(rowsUnsorted.length>onDateMax)throw Error('Select a shorter date range to avoid incomplete totals.');
    const rowsRaw = rowsUnsorted.map(({ _sortMs, _sortId, _hasExec, ...row }) => row);
    let successCount = 0;
    let failedCount = 0;
    let notifSuccessCount = 0;
    let notifFailedCount = 0;
    let notifPendingCount = 0;
    let pendingCount = 0;
    let initiatedCount = 0;
    let execCount = 0;
    let successAmt = new Decimal(0);
    for (const r of rowsUnsorted.slice(0, onDateMax)) {
      if (r._hasExec) execCount += 1;
      if (r.NotificationStatus === 'SUCCESS') notifSuccessCount += 1;
      else if (r.NotificationStatus === 'FAILED') notifFailedCount += 1;
      else if (r.NotificationStatus === 'PENDING' || r.NotificationStatus === 'INITIATED') notifPendingCount += 1;
      if (r.ExecutionStatus === 'SUCCESS') {
        successCount += 1;
        successAmt = successAmt.plus(r.payment_amt || 0);
      } else if (r.ExecutionStatus === 'FAILED') {
        failedCount += 1;
      } else if (r.ExecutionStatus === 'INITIATED') {
        initiatedCount += 1;
      } else if (r.ExecutionStatus === 'PENDING') {
        pendingCount += 1;
      }
    }

    const basisLabel = dateBasis === 'execution'
      ? 'EXECUTION DATE'
      : (dateBasis === 'all' ? 'ALL ACTIVITY' : 'NOTIFICATION DATE');
    let latestAvailableIso = '';
    if (!rowsRaw.length) {
      const [[latestRow]] = await pool.query(
        "SELECT DATE_FORMAT(MAX(entryDate), '%Y-%m-%d') AS maxDt FROM subprenotification WHERE entryDate IS NOT NULL"
      );
      latestAvailableIso = latestRow?.maxDt || '';
    }
    return {
      reportKey,
      title: 'Current Mandates & Predebit Status Report',
      columns: [
        { key: 'MandatesId', label: 'MANDATES ID' }, { key: 'sequenceNumber', label: 'SEQUENCE NO' },
        { key: 'MandateStatus', label: 'MANDATES STATUS' }, { key: 'NotificationStatus', label: 'NOTIFICATION STATUS' },
        { key: 'ExecutionStatus', label: 'EXECUTION STATUS' }, { key: 'frequency', label: 'FREQUENCY' },
        { key: 'MemID', label: 'CUSTOMER ID' }, { key: 'loan_id', label: 'LOAN ID' },
        { key: 'Name', label: 'NAME' }, { key: 'mobile', label: 'MOBILE' },
        { key: 'NotificationDate', label: 'NOTIFICATION DATE' }, { key: 'ExecutionDate', label: 'EXECUTION DATE' },
        { key: 'ScheduledDay', label: 'SCHEDULED DATE' }, { key: 'DebitDate', label: 'SETU DEBIT DATE (IST)' },
        { key: 'RequestedAmount', label: 'REQUESTED' }, { key: 'RRN', label:'SETU RRN' },
        { key: 'payment_amt', label: 'PAYMENT AMOUNT' }, { key: 'branchName', label: 'BRANCH NAME' },
        { key: 'Description', label: 'MANDATES EXECUTION DESCRIPTION' },
      ],
      rows: rowsRaw,
      summary: {
        ...sumCols(rowsRaw, ['payment_amt']),
        totalCount: rowsRaw.length,
        execCount,
        notifOnlyCount: rowsRaw.length - execCount,
        notifSuccessCount,
        notifFailedCount,
        notifPendingCount,
        successCount,
        failedCount,
        pendingCount,
        initiatedCount,
        successAmt: successAmt.toFixed(2),
      },
      meta: {
        printDateTime: getPrintClockNow(),
        sheetSubTitle: `MANDATES ON DATE REPORT (SETU DEBITS BY ${scheduledDate?'SCHEDULED DATE':'ACTUAL DEBIT DATE (IST)'}${rowsRaw.some(r=>r.DebitDate==='Unverified')?' INCLUDING UNVERIFIED LEGACY DATES':''}, OTHER ACTIVITY BY ${basisLabel}: ${fmtDashUpper(fDt)} TO ${fmtDashUpper(tDt)})`,
        latestAvailableIso,
        syncInfo: shouldSyncPending
          ? {
              explicit: q.syncPending === 'true',
              syncedNotifCount,
              syncedNotifUpdated,
              syncedExecCount,
              syncedExecUpdated,
            }
          : null,
      },
      company,
    };
  }

  /* 21. Auditor: Loan Balance Report */
  if (reportKey === 'loan-balance-report') {
    const conds = ['1=1'];
    const params = [];
    if (branchId) { conds.push('p.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(p.Branch) = UPPER(?)'); params.push(branchName); }
    if (fromDate) { conds.push('p.Disb_Date >= ?'); params.push(fromDate); }
    if (toDate) { conds.push('p.Disb_Date <= ?'); params.push(toDate); }
    params.push(maxRows);

    const [pdRows] = await pool.query(
      `SELECT p.LoanId, p.Name AS MemberName, p.Branch, p.Loan_Status AS Status, IFNULL(m.Prod_Amo, 0) AS LoanAmount
       FROM purchase_details p
       LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                                 AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
       WHERE ${conds.join(' AND ')}
       ORDER BY p.LoanId DESC LIMIT ?`,
      params
    );
    const aggMap = new Map();
    if (pdRows.length) {
      const ph = pdRows.map(() => '?').join(',');
      const [agg] = await pool.query(
        `SELECT loan_id, SUM(IFNULL(Princepal, 0)) AS PrincipleAmt, SUM(IFNULL(Interest, 0)) AS InterestAmt,
                SUM(IFNULL(LateFee, 0)) AS LateFee, SUM(IFNULL(paid, 0)) AS ReceivedAmt
         FROM loancarduser WHERE loan_id IN (${ph}) GROUP BY loan_id`,
        pdRows.map((x) => x.LoanId)
      );
      agg.forEach((a) => aggMap.set(a.loan_id, a));
    }
    const rows = pdRows.map((r) => {
      const a = aggMap.get(r.LoanId) || {};
      const bal = Decimal.max(0, new Decimal(a.PrincipleAmt || 0).plus(a.InterestAmt || 0).minus(a.ReceivedAmt || 0));
      return { ...r, LoanAmount: fmtMoney(r.LoanAmount), PrincipleAmt: fmtMoney(a.PrincipleAmt || 0), InterestAmt: fmtMoney(a.InterestAmt || 0), LateFee: fmtMoney(a.LateFee || 0), ReceivedAmt: fmtMoney(a.ReceivedAmt || 0), BalanceAmt: bal.toFixed(2) };
    });
    return {
      title: 'Auditor Loan Balance Report',
      columns: [
        { key: 'LoanId', label: 'Loan ID' }, { key: 'MemberName', label: 'Member Name' },
        { key: 'Branch', label: 'Branch' }, { key: 'LoanAmount', label: 'Loan Amount' },
        { key: 'PrincipleAmt', label: 'Principal' }, { key: 'InterestAmt', label: 'Interest' },
        { key: 'LateFee', label: 'Late Fee' }, { key: 'ReceivedAmt', label: 'Received Amt' },
        { key: 'BalanceAmt', label: 'Balance Amt' }, { key: 'Status', label: 'Status' },
      ],
      rows,
      summary: sumCols(rows, ['LoanAmount', 'ReceivedAmt', 'BalanceAmt']),
      company,
    };
  }

  /* 22. Auditor: Outstanding Principal & Interest */
  if (reportKey === 'auditor-outstanding') {
    const conds = ["p.Loan_Status != 'Settled'"];
    const params = [];
    if (branchId) { conds.push('p.Branch_ID = ?'); params.push(branchId); }
    else if (branchName) { conds.push('UPPER(p.Branch) = UPPER(?)'); params.push(branchName); }
    if (toDate) { conds.push('p.Disb_Date <= ?'); params.push(toDate); }
    params.push(maxRows);

    const [pdRows] = await pool.query(
      `SELECT p.LoanId, p.Name AS MemberName, p.Branch FROM purchase_details p WHERE ${conds.join(' AND ')} ORDER BY p.LoanId DESC LIMIT ?`,
      params
    );
    const aggMap = new Map();
    if (pdRows.length) {
      const ph = pdRows.map(() => '?').join(',');
      const [agg] = await pool.query(
        `SELECT loan_id, SUM(IFNULL(Princepal, 0)) AS TotalPrinciple,
                SUM(CASE WHEN Status = 'Paid' THEN IFNULL(Princepal, 0) ELSE 0 END) AS PrinciplePaid,
                SUM(IFNULL(Interest, 0)) AS TotalInterest,
                SUM(CASE WHEN Status = 'Paid' THEN IFNULL(Interest, 0) ELSE 0 END) AS InterestPaid
         FROM loancarduser WHERE loan_id IN (${ph}) GROUP BY loan_id`,
        pdRows.map((x) => x.LoanId)
      );
      agg.forEach((a) => aggMap.set(a.loan_id, a));
    }
    const rows = pdRows.map((r) => {
      const a = aggMap.get(r.LoanId) || {};
      return {
        ...r,
        TotalPrinciple: fmtMoney(a.TotalPrinciple || 0),
        PrinciplePaid: fmtMoney(a.PrinciplePaid || 0),
        OutstandingPrinciple: Decimal.max(0, new Decimal(a.TotalPrinciple || 0).minus(a.PrinciplePaid || 0)).toFixed(2),
        TotalInterest: fmtMoney(a.TotalInterest || 0),
        InterestPaid: fmtMoney(a.InterestPaid || 0),
        OutstandingInterest: Decimal.max(0, new Decimal(a.TotalInterest || 0).minus(a.InterestPaid || 0)).toFixed(2),
      };
    });
    return {
      title: 'Auditor Outstanding Principal & Interest Report',
      columns: [
        { key: 'LoanId', label: 'Loan ID' }, { key: 'MemberName', label: 'Member Name' }, { key: 'Branch', label: 'Branch' },
        { key: 'TotalPrinciple', label: 'Total Principal' }, { key: 'PrinciplePaid', label: 'Principal Paid' },
        { key: 'OutstandingPrinciple', label: 'Outstanding Principal' },
        { key: 'TotalInterest', label: 'Total Interest' }, { key: 'InterestPaid', label: 'Interest Paid' },
        { key: 'OutstandingInterest', label: 'Outstanding Interest' },
      ],
      rows,
      summary: sumCols(rows, ['TotalPrinciple', 'PrinciplePaid', 'OutstandingPrinciple', 'TotalInterest', 'InterestPaid', 'OutstandingInterest']),
      company,
    };
  }

  /* 23. Auditor: Customer Statement */
  if (reportKey === 'customer-statement') {
    if (!loanId) {
      return { title: 'Customer Account Statement', columns: [], rows: [], summary: {}, company, meta: { note: 'Please select a Loan ID to view Customer Statement.' } };
    }
    const [pd] = await pool.query('SELECT p.*, m.Prod_Amo FROM purchase_details p LEFT JOIN memberdetails m ON m.appNo = p.appNo WHERE p.LoanId = ? LIMIT 1', [loanId]);
    const [pays] = await pool.query('SELECT payment_date, payment_amt, PaymentMode, PaymentRemark, UTRNo FROM payment_det WHERE loan_id = ? ORDER BY payment_date ASC, Id ASC', [loanId]);

    const entries = [];
    let bal = new Decimal(pd[0]?.Prod_Amo || 0);
    if (pd[0]) {
      entries.push({
        TxDate: fmtDisp(pd[0].Disb_Date),
        Particulars: `Loan Disbursed (${pd[0].Prod_Name} - ${pd[0].LoanId})`,
        Debit: bal.toFixed(2),
        Credit: '0.00',
        Balance: bal.toFixed(2),
      });
    }
    for (const p of pays) {
      const cr = new Decimal(p.payment_amt || 0);
      bal = Decimal.max(0, bal.minus(cr));
      entries.push({
        TxDate: fmtDisp(p.payment_date),
        Particulars: `EMI Received (${p.PaymentRemark || p.PaymentMode || ''} ${p.UTRNo || ''})`.trim(),
        Debit: '0.00',
        Credit: cr.toFixed(2),
        Balance: bal.toFixed(2),
      });
    }
    return {
      title: `Customer Statement - ${loanId}`,
      columns: [
        { key: 'TxDate', label: 'Transaction Date' }, { key: 'Particulars', label: 'Particulars' },
        { key: 'Debit', label: 'Debit' }, { key: 'Credit', label: 'Credit' }, { key: 'Balance', label: 'Balance' },
      ],
      rows: entries,
      summary: sumCols(entries, ['Debit', 'Credit']),
      meta: pd[0] || {},
      company,
    };
  }

  throw new Error(`Unsupported report type: ${reportKey}`);
}

function renderLoanCardDocumentHtml(reportResult) {
  const c = reportResult.meta?.card || {};
  const co = reportResult.company || {};
  const rows = reportResult.rows || [];
  const grid2 = reportResult.grid2Rows || [];
  const fr = reportResult.summary?.footerRounded || {};
  const secRow = (title) => `<tr><td colspan="6" style="background:#eeeeee;font-weight:bold;padding:5px 8px;border:1px solid #bbb;">${escHtml(title)}</td></tr>`;
  const pairRow = (l1, v1, l2, v2, l3, v3) => `<tr>
    <td style="font-weight:bold;background:#fafafa;border:1px solid #ccc;padding:4px 6px;">${escHtml(l1)}</td><td style="border:1px solid #ccc;padding:4px 6px;">${escHtml(v1)}</td>
    <td style="font-weight:bold;background:#fafafa;border:1px solid #ccc;padding:4px 6px;">${escHtml(l2)}</td><td style="border:1px solid #ccc;padding:4px 6px;">${escHtml(v2)}</td>
    <td style="font-weight:bold;background:#fafafa;border:1px solid #ccc;padding:4px 6px;">${escHtml(l3)}</td><td style="border:1px solid #ccc;padding:4px 6px;">${escHtml(v3)}</td>
  </tr>`;

  const schedRowsHtml = rows
    .map(
      (r, idx) => `<tr style="background:${idx % 2 === 0 ? '#FFFBD6' : '#FFFFFF'};color:#333;">
        <td style="border:1px solid #ccc;padding:4px;">${idx + 1}</td>
        <td style="border:1px solid #ccc;padding:4px;">${escHtml(r.recieptDate)}</td>
        <td style="border:1px solid #ccc;padding:4px;">${escHtml(r.NextDate)}</td>
        <td style="border:1px solid #ccc;padding:4px;text-align:right;">${escHtml(r.Princepal)}</td>
        <td style="border:1px solid #ccc;padding:4px;text-align:right;">${escHtml(r.Interest)}</td>
        <td style="border:1px solid #ccc;padding:4px;text-align:right;">${escHtml(r.Total)}</td>
        <td style="border:1px solid #ccc;padding:4px;text-align:right;">${escHtml(r.paid)}</td>
        <td style="border:1px solid #ccc;padding:4px;text-align:right;">${escHtml(r.arrear)}</td>
        <td style="border:1px solid #ccc;padding:4px;">${escHtml(r.payment_date)}</td>
        <td style="border:1px solid #ccc;padding:4px;text-align:right;">${escHtml(r.FinalTotal)}</td>
        <td style="border:1px solid #ccc;padding:4px;text-align:right;">${escHtml(r.LateFee)}</td>
        <td style="border:1px solid #ccc;padding:4px;">${escHtml(r.Status)}</td>
        <td style="border:1px solid #ccc;padding:4px;">${escHtml(r.Remark)}</td>
      </tr>`
    )
    .join('');

  const g2Html = grid2
    .map(
      (g, idx) => `<tr style="background:${idx % 2 === 0 ? '#FFFBD6' : '#FFFFFF'};color:#333;">
        <td style="border:1px solid #ccc;padding:4px;">${idx + 1}</td>
        <td style="border:1px solid #ccc;padding:4px;">${escHtml(g.branch)}</td>
        <td style="border:1px solid #ccc;padding:4px;">${escHtml(g.payment_date)}</td>
        <td style="border:1px solid #ccc;padding:4px;text-align:right;">${escHtml(g.payment_amt)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escHtml(c.headerTitle || 'Loan Card')}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #222; margin: 16px; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 10px; font-size: 10.5px; }
</style>
</head>
<body>
  <div style="text-align:center;margin-bottom:8px;">
    <div style="font-size:15px;font-weight:bold;">${escHtml(String(co.name || 'NIRMALDHARA MICRO FOUNDATION').toUpperCase())}</div>
    <div style="font-size:11px;font-weight:bold;">${escHtml(String(co.address || '').toUpperCase())}</div>
    <div style="font-size:11px;font-weight:bold;">${escHtml(co.phone || co.website || '')}</div>
  </div>
  <div style="display:flex;justify-content:space-between;font-weight:bold;margin-bottom:6px;">
    <span>PRINT DATE &amp; TIME : ${escHtml(c.printDateTime)}</span>
    <span>${escHtml(c.headerTitle)}</span>
  </div>
  <table style="table-layout:fixed;overflow-wrap:anywhere">
    ${secRow('CUSTOMER INFO')}
    ${pairRow('BRANCH', c.branch, 'APPLICATION NO', c.appNo, 'CUSTOMER CODE', c.customerCode)}
    ${pairRow('CUSTOMER NAME', c.name, 'CONTACT NUMBER', c.mobileNo, 'ALTERNATE NUMBER', c.altMobileNo)}
    ${pairRow('AADHAAR', c.aadharCard, 'PAN', c.panCard, 'GENDER', c.gender)}
    ${pairRow('DOB', c.dob, 'FATHER NAME', c.fatherName, 'ADDRESS', c.address)}
    ${pairRow('POST OFFICE', c.postOffice, 'DISTRICT', c.district, 'STATE & PINCODE', c.stateAndPin)}
    ${secRow('GUARANTOR INFO')}
    ${pairRow('GUARANTOR NAME', c.guarantorName, 'GUARANTOR FATHER NAME', c.guarantorFather, 'GUARANTOR RELATION', c.guarantorRelation)}
    ${pairRow('GUARANTOR NO.', c.guarantorMobile, 'GUARANTOR AADHAAR', c.guarantorAadhar, 'GUARANTOR ADDRESS', c.guarantorAddress)}
    ${secRow('EMPLOYEE INFO')}
    ${pairRow('EMPLOYEE NAME & CODE', c.employeeNameCode, 'COLLECTOR NAME & CODE', c.collectorNameCode, '', '')}
    ${secRow('LOAN INFO')}
    ${(reportResult.meta.loanInfoRows || []).map((row) => pairRow(...row)).join('')}
  </table>
  <table>
    <thead>
      <tr style="background:#DE3E07;color:#FFFFFF;font-weight:bold;">
        <th style="border:1px solid #ccc;padding:5px;">#</th>
        <th style="border:1px solid #ccc;padding:5px;">Date</th>
        <th style="border:1px solid #ccc;padding:5px;">Next Date</th>
        <th style="border:1px solid #ccc;padding:5px;">Principle</th>
        <th style="border:1px solid #ccc;padding:5px;">Total Interest</th>
        <th style="border:1px solid #ccc;padding:5px;">Total</th>
        <th style="border:1px solid #ccc;padding:5px;">Paid Amount</th>
        <th style="border:1px solid #ccc;padding:5px;">Arrear</th>
        <th style="border:1px solid #ccc;padding:5px;">Payment Date</th>
        <th style="border:1px solid #ccc;padding:5px;">Final Total</th>
        <th style="border:1px solid #ccc;padding:5px;">LateFees</th>
        <th style="border:1px solid #ccc;padding:5px;">Status</th>
        <th style="border:1px solid #ccc;padding:5px;">Remark</th>
      </tr>
    </thead>
    <tbody>${schedRowsHtml}</tbody>
    <tfoot>
      <tr style="background:#DE3E07;color:#FFFFFF;font-weight:bold;">
        <td style="border:1px solid #ccc;padding:5px;" colspan="2"></td>
        <td style="border:1px solid #ccc;padding:5px;">TOTAL:-</td>
        <td style="border:1px solid #ccc;padding:5px;text-align:right;">${escHtml(fr.Princepal || '0')}</td>
        <td style="border:1px solid #ccc;padding:5px;text-align:right;">${escHtml(fr.Interest || '0')}</td>
        <td style="border:1px solid #ccc;padding:5px;text-align:right;">${escHtml(fr.Total || '0')}</td>
        <td style="border:1px solid #ccc;padding:5px;text-align:right;">${escHtml(fr.paid || '0')}</td>
        <td style="border:1px solid #ccc;padding:5px;"></td>
        <td style="border:1px solid #ccc;padding:5px;"></td>
        <td style="border:1px solid #ccc;padding:5px;text-align:right;">${escHtml(fr.FinalTotal || '0')}</td>
        <td style="border:1px solid #ccc;padding:5px;text-align:right;">${escHtml(fr.LateFee || '0')}</td>
        <td style="border:1px solid #ccc;padding:5px;" colspan="2"></td>
      </tr>
    </tfoot>
  </table>
  ${grid2.length ? `<table>
    <thead>
      <tr style="background:#DE3E07;color:#FFFFFF;font-weight:bold;">
        <th style="border:1px solid #ccc;padding:5px;">#</th>
        <th style="border:1px solid #ccc;padding:5px;">Branch Name</th>
        <th style="border:1px solid #ccc;padding:5px;">Payment Date</th>
        <th style="border:1px solid #ccc;padding:5px;">Paid Amount</th>
      </tr>
    </thead>
    <tbody>${g2Html}</tbody>
    <tfoot>
      <tr style="background:#DE3E07;color:#FFFFFF;font-weight:bold;">
        <td style="border:1px solid #ccc;padding:5px;" colspan="3">TOTAL PAID:-</td>
        <td style="border:1px solid #ccc;padding:5px;text-align:right;">${escHtml(reportResult.grid2Total || '0.00')}</td>
      </tr>
    </tfoot>
  </table>` : ''}
</body>
</html>`;
}

function exportReportToDocHtml(reportResult) {
  if (reportResult?.reportKey === 'loan-card' && reportResult.meta?.card) {
    return renderLoanCardDocumentHtml(reportResult);
  }
  const co = reportResult.company || {};
  const cols = reportResult.columns || [];
  const rows = reportResult.rows || [];
  const summary = reportResult.summary || {};
  const printTime = reportResult.meta?.printDateTime || getPrintClockNow();
  const subTitle = reportResult.meta?.sheetSubTitle || reportResult.title || '';
  const isGreen = reportResult.meta?.headerTheme === 'green';
  const numSet = new Set(reportResult.meta?.numericKeys || []);
  const thStyleBg = isGreen ? 'background:#62ad44;color:#111;border:1px solid #4c8a34;' : 'background:#DE3E07;color:#fff;border:1px solid #ccc;';
  const isWideTable = !isGreen && cols.length >= 10;
  const thPad = isWideTable ? '3px 4px' : '5px 6px';
  const tdPad = isWideTable ? '3px 4px' : '4px 6px';
  const thWrap = isWideTable ? 'white-space:normal;' : 'white-space:nowrap;';
  const tdWordBreak = isWideTable ? 'word-break:break-word;vertical-align:top;' : '';

  const head = cols.map((c) => `<th style="padding:${thPad};${thStyleBg}${thWrap}${isGreen ? 'text-align:center;' : ''}">${escHtml(c.label)}</th>`).join('');
  const body = rows
    .map(
      (r, idx) =>
        `<tr style="background:${isGreen ? (idx % 2 === 0 ? '#FFFFFF' : '#F7FAF6') : (idx % 2 === 0 ? '#FFFBD6' : '#FFFFFF')};color:#222;"><td style="border:1px solid #ccc;padding:${tdPad};${numSet.size ? 'text-align:right;' : ''}">${idx + 1}</td>${cols
          .map((c) => `<td style="border:1px solid #ccc;padding:${tdPad};${tdWordBreak}${numSet.has(c.key) ? 'text-align:right;white-space:nowrap;' : ''}">${escHtml(r[c.key] ?? '')}</td>`)
          .join('')}</tr>`
    )
    .join('');
  const footFirstCol = Object.values(summary).some((v) => String(v || '').toUpperCase().startsWith('TOTAL')) ? '' : 'TOTAL';
  const foot = Object.keys(summary).length && rows.length
    ? `<tfoot><tr style="${isGreen ? 'background:#62ad44;color:#111;' : 'background:#DE3E07;color:#fff;'}font-weight:bold;"><td style="border:1px solid #ccc;padding:${thPad};">${footFirstCol}</td>${cols
        .map((c) => `<td style="border:1px solid #ccc;padding:${thPad};${numSet.has(c.key) ? 'text-align:right;white-space:nowrap;' : ''}">${escHtml(summary[c.key] !== undefined ? summary[c.key] : '')}</td>`)
        .join('')}</tr></tfoot>`
    : '';
  const onDateSummaryHtml = reportResult?.reportKey === 'mandates-on-date-report'
    ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;font-size:8.5px;font-weight:bold;">
        <span style="border:1px solid #cbd5e1;padding:2px 6px;border-radius:3px;background:#f8fafc;">TOTAL ROWS: ${escHtml(summary.totalCount ?? rows.length)}</span>
        <span style="border:1px solid #bbf7d0;padding:2px 6px;border-radius:3px;background:#f0fdf4;color:#15803d;">NOTIF SUCCESS: ${escHtml(summary.notifSuccessCount ?? 0)}</span>
        <span style="border:1px solid #fecaca;padding:2px 6px;border-radius:3px;background:#fef2f2;color:#b91c1c;">NOTIF FAILED: ${escHtml(summary.notifFailedCount ?? 0)}</span>
        <span style="border:1px solid #fde68a;padding:2px 6px;border-radius:3px;background:#fffbeb;color:#92400e;">NOTIF PENDING: ${escHtml(summary.notifPendingCount ?? 0)}</span>
        <span style="border:1px solid #bbf7d0;padding:2px 6px;border-radius:3px;background:#f0fdf4;color:#15803d;">EXEC SUCCESS: ${escHtml(summary.successCount ?? 0)} (Rs.${escHtml(summary.successAmt ?? '0.00')})</span>
        <span style="border:1px solid #fecaca;padding:2px 6px;border-radius:3px;background:#fef2f2;color:#b91c1c;">EXEC FAILED: ${escHtml(summary.failedCount ?? 0)}</span>
        <span style="border:1px solid #fde68a;padding:2px 6px;border-radius:3px;background:#fffbeb;color:#92400e;">EXEC PENDING: ${escHtml(summary.pendingCount ?? 0)}</span>
      </div>`
    : '';

  const renderSubTable = (tbl) => {
    const tCols = tbl.columns || [];
    const tRows = tbl.rows || [];
    const tSum = tbl.summary || {};
    const tHead = tCols.map((c) => `<th style="border:1px solid #ccc;padding:5px;background:#DE3E07;color:#fff;white-space:nowrap;">${escHtml(c.label)}</th>`).join('');
    const tBody = tRows
      .map((r, idx) => `<tr style="background:${idx % 2 === 0 ? '#FFFBD6' : '#FFFFFF'};color:#222;"><td style="border:1px solid #ccc;padding:4px;">${idx + 1}</td>${tCols.map((c) => `<td style="border:1px solid #ccc;padding:4px;">${escHtml(r[c.key] ?? '')}</td>`).join('')}</tr>`)
      .join('');
    const tFoot = Object.keys(tSum).length && tRows.length
      ? `<tfoot><tr style="background:#DE3E07;color:#fff;font-weight:bold;"><td style="border:1px solid #ccc;padding:5px;">TOTAL</td>${tCols.map((c) => `<td style="border:1px solid #ccc;padding:5px;">${escHtml(tSum[c.key] !== undefined ? tSum[c.key] : '')}</td>`).join('')}</tr></tfoot>`
      : '';
    return `<h4 style="margin:14px 0 4px 0;font-size:11.5px;text-transform:uppercase;">${escHtml(tbl.title || '')}</h4><table><thead><tr><th style="border:1px solid #ccc;padding:5px;background:#DE3E07;color:#fff;">SNO.</th>${tHead}</tr></thead><tbody>${tBody || `<tr><td colspan="${tCols.length + 1}" style="text-align:center;padding:8px;">NO RECORD FOUND</td></tr>`}</tbody>${tFoot}</table>`;
  };
  const extraHtml = (reportResult.extraTables || []).map(renderSubTable).join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escHtml(reportResult.title || 'Report')}</title>
<style>
  @page { size: A4 landscape; margin: ${isWideTable ? '7mm' : '10mm'}; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: ${isWideTable ? '9px' : '10px'}; color: #222; margin: ${isWideTable ? '6px' : '12px'}; }
  table { border-collapse: collapse; width: 100%; font-size: ${isWideTable ? '7.5px' : '9.5px'}; table-layout: auto; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style>
</head>
<body>
  <div style="text-align:center;margin-bottom:8px;">
    <div style="font-size:14px;font-weight:bold;color:#d90000;">${escHtml(String(co.name || 'NIRMALDHARA MICRO FOUNDATION').toUpperCase())} (ASSOCIATION)</div>
    <div style="font-size:10.5px;font-weight:bold;">${escHtml(String(co.address || '').toUpperCase())}</div>
    <div style="font-size:10.5px;font-weight:bold;">${escHtml(co.phone || co.website || '')}</div>
  </div>
  <div style="display:flex;justify-content:space-between;font-weight:bold;margin-bottom:6px;">
    <span>PRINT DATE &amp; TIME : ${escHtml(printTime)}</span>
    <span>${escHtml(subTitle)}</span>
  </div>
  ${onDateSummaryHtml}
  ${extraHtml}
  ${extraHtml ? '<h4 style="margin:14px 0 4px 0;font-size:11.5px;text-transform:uppercase;">Details</h4>' : ''}
  <table>
    <thead><tr><th style="padding:${thPad};${thStyleBg}">${isGreen ? 'SNo.' : 'SNO.'}</th>${head}</tr></thead>
    <tbody>${body || `<tr><td colspan="${cols.length + 1}" style="text-align:center;padding:12px;">NO RECORD FOUND</td></tr>`}</tbody>
    ${foot}
  </table>
</body>
</html>`;
}

async function exportReportToExcel(reportResult) {
  const wb = new ExcelJS.Workbook();
  if (reportResult?.reportKey === 'loan-card' && reportResult.meta?.card) {
    const c = reportResult.meta.card;
    const co = reportResult.company || {};
    const ws = wb.addWorksheet('Loan Card');
    ws.columns = Array.from({ length: 6 }, () => ({ width: 24 }));
    ws.addRow([String(co.name || 'NIRMALDHARA MICRO FOUNDATION').toUpperCase()]).font = { bold: true, size: 14 };
    ws.addRow([String(co.address || '').toUpperCase()]).font = { bold: true };
    ws.addRow([`PRINT DATE & TIME: ${c.printDateTime}`, '', '', c.headerTitle]).font = { bold: true };
    ws.addRow([]);
    const addSec = (t) => { const r = ws.addRow([t]); r.font = { bold: true }; };
    addSec('CUSTOMER INFO');
    ws.addRow(['BRANCH', c.branch, 'APPLICATION NO', c.appNo, 'CUSTOMER CODE', c.customerCode]);
    ws.addRow(['CUSTOMER NAME', c.name, 'CONTACT NUMBER', c.mobileNo, 'ALTERNATE NUMBER', c.altMobileNo]);
    ws.addRow(['AADHAAR', c.aadharCard, 'PAN', c.panCard, 'GENDER', c.gender]);
    ws.addRow(['DOB', c.dob, 'FATHER NAME', c.fatherName, 'ADDRESS', c.address]);
    ws.addRow(['POST OFFICE', c.postOffice, 'DISTRICT', c.district, 'STATE & PINCODE', c.stateAndPin]);
    addSec('GUARANTOR INFO');
    ws.addRow(['GUARANTOR NAME', c.guarantorName, 'GUARANTOR FATHER NAME', c.guarantorFather, 'GUARANTOR RELATION', c.guarantorRelation]);
    ws.addRow(['GUARANTOR NO.', c.guarantorMobile, 'GUARANTOR AADHAAR', c.guarantorAadhar, 'GUARANTOR ADDRESS', c.guarantorAddress]);
    addSec('EMPLOYEE INFO');
    ws.addRow(['EMPLOYEE NAME & CODE', c.employeeNameCode, 'COLLECTOR NAME & CODE', c.collectorNameCode, '', '']);
    addSec('LOAN INFO');
    for (const row of reportResult.meta.loanInfoRows || []) ws.addRow(row);

    ws.eachRow(row => { row.alignment = { vertical: 'middle', wrapText: true }; });
    const wsSched = wb.addWorksheet('Installment Schedule');
    const cols = reportResult.columns || [];
    wsSched.columns = [{ header: 'SNo.', key: '__sno', width: 8 }, ...cols.map((col) => ({ header: col.label, key: col.key, width: 16 }))];
    wsSched.getRow(1).font = { bold: true };
    (reportResult.rows || []).forEach((r, idx) => wsSched.addRow({ __sno: idx + 1, ...r }));

    if ((reportResult.grid2Rows || []).length) {
      const wsPay = wb.addWorksheet('Payment History');
      wsPay.columns = [
        { header: '#', key: '__sno', width: 8 },
        { header: 'Branch Name', key: 'branch', width: 22 },
        { header: 'Payment Date', key: 'payment_date', width: 18 },
        { header: 'Paid Amount', key: 'payment_amt', width: 16 },
        { header: 'Payment Mode', key: 'PaymentMode', width: 16 },
        { header: 'UTR No', key: 'UTRNo', width: 20 },
      ];
      wsPay.getRow(1).font = { bold: true };
      reportResult.grid2Rows.forEach((g, idx) => wsPay.addRow({ __sno: idx + 1, ...g }));
    }
    return wb.xlsx.writeBuffer();
  }

  const safeSheetName = String(reportResult.title || 'Report')
    .replace(/[*?:\\/[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || 'Report';
  const ws = wb.addWorksheet(safeSheetName);
  const cols = reportResult.columns || [];
  ws.columns = [{ header: 'SNo.', key: '__sno', width: 8 }, ...cols.map((c) => ({ header: c.label, key: c.key, width: 18 }))];
  ws.getRow(1).font = { bold: true };
  (reportResult.rows || []).forEach((r, idx) => {
    ws.addRow({ __sno: idx + 1, ...r });
  });
  const summary = reportResult.summary || {};
  if (Object.keys(summary).length && (reportResult.rows || []).length) {
    const xlFirstCol = Object.values(summary).some((v) => String(v || '').toUpperCase().startsWith('TOTAL')) ? '' : 'TOTAL';
    const totRow = ws.addRow({ __sno: xlFirstCol, ...summary });
    totRow.font = { bold: true };
  }
  for (const tbl of reportResult.extraTables || []) {
    const subName = String(tbl.title || 'Summary')
      .replace(/[*?:\\/[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Summary';
    const xws = wb.addWorksheet(subName);
    const xCols = tbl.columns || [];
    xws.columns = [{ header: 'SNo.', key: '__sno', width: 8 }, ...xCols.map((c) => ({ header: c.label, key: c.key, width: 18 }))];
    xws.getRow(1).font = { bold: true };
    (tbl.rows || []).forEach((r, idx) => xws.addRow({ __sno: idx + 1, ...r }));
    const xSum = tbl.summary || {};
    if (Object.keys(xSum).length && (tbl.rows || []).length) {
      const xTot = xws.addRow({ __sno: 'TOTAL', ...xSum });
      xTot.font = { bold: true };
    }
  }
  return wb.xlsx.writeBuffer();
}

function buildCdsExportBuffer(reportResult) {
  const now = getIstNowParts();
  const ddMMyyyy = `${now.dd}${now.mm}${now.yyyy}`;
  const header = `HDRHMMFI1.9MFI0000542NIRMALDHARA MICRO FOUNDATION             ${ddMMyyyy}${ddMMyyyy}   HMcsv0911                     INHOUSE                       INHOUSE`;
  const lines = [header];
  const fields = [
    'MemberSegment', 'MemberIdentifier', 'Branch_ID', 'CenterIdentifier', 'GroupId', 'MemberName', 'DateOfBirth',
    'MemberAge', 'GenderType', 'MarialStatusCode', 'KeyPersonName', 'KeyPersonRelation', 'MemberName1', 'MemberRelation1',
    'MemberName2', 'MemberRelation2', 'MemberName3', 'MemberRelation3', 'MemberName4', 'NominiName', 'NominiRelation',
    'NewNomneeAge', 'AdharNo', 'panno', 'MobileNo1', 'MobileType1', 'MobileNo2', 'MobileType2', 'Noofdependchildren',
    'BankName', 'BankBranch', 'BankaccNo', 'OccupationStudent', 'MonthlyFamilyIncome', 'MonthlyFamilyExpensess',
    'AddressSegment', 'PermanentAddress', 'PermanantPincode', 'PermanentStateCode', 'Presentresidencaddress',
    'PresentPincode', 'PresentStateCode', 'AccountSegment', 'Uniqeaccountrefno', 'AccountNumber', 'Branch_ID',
    'Center_ID', 'Loanofficer', 'DateOfAccount', 'LoanCode', 'LoanCycleId', 'LoanPurpose', 'AccountStatus',
    'ApplicationDate', 'DisbursmentDate', 'LoanClosedDate', 'SanctionedAmount', 'TotalamountDisbursed', 'NoOfInst',
    'Repaymentfrequency', 'DenomAmount', 'CurrentBalance', 'Amountoverdue', 'PDP',
  ];
  for (const r of reportResult.rows || []) {
    lines.push(fields.map((f) => r[f] ?? '').join('|'));
  }
  lines.push('TRLHMMFI1.9MFI0000542');
  return {
    filename: `groupCDSMFI0000542_${ddMMyyyy}_${now.hour24}0000.cds`,
    content: lines.join('\r\n'),
  };
}

module.exports = {
  getReportFilters,
  runReport,
  exportReportToExcel,
  exportReportToDocHtml,
  buildCdsExportBuffer,
};
