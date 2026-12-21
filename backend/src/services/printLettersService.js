'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { createRequire } = require('module');
const Decimal = require('decimal.js');
const { pool } = require('../config/db');
const { getCallerUser, getScopedBranches } = require('./membersService');
const { resolveCallerBranchScope } = require('../utils/branchScope');
const { numberToWords } = require('../utils/loanCalc');
const { getIstNowParts, parseFlexibleDate } = require('../utils/dates');

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(d) {
  if (!d) return '';
  if (d instanceof Date) {
    const p = getIstNowParts(d);
    return p.ddMmmYyyyDash;
  }
  const s = String(d).trim();
  const parsed = parseFlexibleDate(s.slice(0, 10));
  if (parsed?.ddMmmYyyySlash) return parsed.ddMmmYyyySlash.replace(/\//g, '-');
  return s.slice(0, 10);
}

function fmtMoney(v) {
  return new Decimal(v || 0).toFixed(2);
}

async function getCompanyHeader() {
  const [ac] = await pool.query('SELECT * FROM add_company LIMIT 1');
  const [cd] = await pool.query('SELECT * FROM company_details LIMIT 1');
  const a = ac[0] || {};
  const c = cd[0] || {};
  return {
    name: a.company_name || c.Name || 'Nirmaldhara Micro Foundation',
    address: a.Address || c.Address || '',
    email: a.emailId || '',
    website: a.Website || c.Webcontact || '',
    phone: [a.ContactNo1, a.ContactNo2].filter(Boolean).join(', ') || '',
  };
}

async function getPrintLookups(username, { documentType, branchName = '', branchId = '', centerName = '', memberId = '', loanId = '' } = {}) {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const caller = scope.caller;
  const branches = scope.branches;
  if (documentType === 'sanction-letter') {
    if (!scope.allowedBranchIds.length) return { branches: [], applications: [] };
    const [applications] = await pool.query(
      `SELECT p.Branch_ID AS branchId, p.Member_id AS memberId, p.Name AS name,
              p.appNo AS application, p.LoanId AS loan, m.ROI AS rate,
              DATE_FORMAT(COALESCE(m.FinalApproveDate,p.Disb_Date), '%d-%b-%Y') AS approved
       FROM purchase_details p
       JOIN memberdetails m ON m.ID = (SELECT MIN(md.ID) FROM memberdetails md
         WHERE md.Member_Id=p.Member_id AND md.appNo=p.appNo AND md.Branch_ID=p.Branch_ID)
       WHERE p.Branch_ID IN (?) AND p.LoanId <> '' AND p.appNo <> ''
         AND (p.Disb_Date IS NOT NULL OR m.FinalApproveDate IS NOT NULL)
         AND EXISTS (SELECT 1 FROM loancarduser l WHERE l.loan_id=p.LoanId AND l.MemID=p.Member_id AND l.InsDate IS NOT NULL)
       ORDER BY p.Disb_Date DESC, p.LoanId DESC`, [scope.allowedBranchIds]
    );
    return { branches, applications };
  }
  if (!scope.isAdmin) {
    const allowedIds = new Set(scope.allowedBranchIds.map(String));
    const allowedNames = new Set(branches.map((b) => String(b.Branch || '').trim().toUpperCase()));
    if (!branchId || !allowedIds.has(String(branchId))) {
      if (!branchName || !allowedNames.has(String(branchName).trim().toUpperCase())) {
        branchId = branches[0]?.Branch_ID || '__NONE__';
        branchName = '';
      }
    }
  }

  let members = [];
  if (branchName || branchId) {
    const [mRows] = await pool.query(
      `SELECT DISTINCT Member_Id, CONCAT(Member_Id, ' / ', Name) AS MemName, Name, appNo
       FROM memberdetails
       WHERE ${branchId ? 'Branch_ID = ?' : 'UPPER(Branch) = UPPER(?)'}
       ORDER BY Member_Id DESC LIMIT 2000`,
      [branchId || branchName]
    );
    members = mRows;
  }

  let appNos = [];
  if (memberId) {
    const [aRows] = await pool.query(
      `SELECT DISTINCT appNo, Prod_Name, Prod_Amo, DATE_FORMAT(regDate, '%d-%b-%Y') AS regDate, PlaceOfAgreement, DATE_FORMAT(DateOfAgreement, '%Y-%m-%d') AS DateOfAgreement
       FROM memberdetails
       WHERE Member_Id = ? ${branchName ? 'AND UPPER(Branch) = UPPER(?)' : ''}
       ORDER BY ID DESC`,
      branchName ? [memberId, branchName] : [memberId]
    );
    appNos = aRows;
  }

  let centers = [];
  if (branchName || branchId) {
    const [cRows] = await pool.query(
      `SELECT DISTINCT UPPER(Center_Name) AS Center_Name, Center_code
       FROM center_master
       WHERE ${branchId ? 'Branch_ID = ?' : 'UPPER(Branch) = UPPER(?)'}
       ORDER BY Center_Name`,
      [branchId || branchName]
    );
    centers = cRows;
  }

  let paymentDates = [];
  if ((branchName || branchId) && centerName) {
    const [dRows] = await pool.query(
      `SELECT DISTINCT DATE_FORMAT(payment_date, '%Y-%m-%d') AS isoDate, DATE_FORMAT(payment_date, '%d-%b-%Y') AS label
       FROM payment_det
       WHERE UPPER(branch) = UPPER(?) AND UPPER(center) = UPPER(?)
       ORDER BY payment_date DESC LIMIT 200`,
      [branchName, centerName]
    );
    paymentDates = dRows;
  }

  const [loans] = await pool.query(
    `SELECT DISTINCT LoanId, CONCAT(LoanId, ' ; ', Name, ' (', Member_id, ')') AS NNN, Member_id, Name, Branch
     FROM purchase_details
     ORDER BY LoanId DESC LIMIT 2500`
  );

  let receipts = [];
  if (loanId) {
    const [rRows] = await pool.query(
      `SELECT DISTINCT CollectionID AS RecieptNo, MIN(paDate) AS paDate, SUM(IFNULL(paid,0)) AS Paid, SUM(IFNULL(LateFee,0)) AS LateFee
       FROM loancardsummary
       WHERE loan_id = ? AND CollectionID IS NOT NULL AND CollectionID != ''
       GROUP BY CollectionID
       ORDER BY MAX(EntryDate) DESC LIMIT 200`,
      [loanId]
    );
    receipts = rRows.map((r) => ({ ...r, paDateLabel: fmtDate(r.paDate) }));
  }

  return { branches, members, appNos, centers, paymentDates, loans, receipts };
}

async function fetchCustomerBundle(memId, appNo) {
  const [mRows] = await pool.query(
    `SELECT * FROM memberdetails WHERE Member_Id = ? AND appNo = ? LIMIT 1`,
    [memId, appNo]
  );
  if (!mRows.length) throw new Error(`Application ${memId} / ${appNo} not found.`);
  const m = mRows[0];

  const [[ltRows], [pmRows], [tdRows], [pdRows]] = await Promise.all([
    m.LoanTypeNew ? pool.query('SELECT LoanType FROM tbl_loantypemaster WHERE Lid = ? LIMIT 1', [m.LoanTypeNew]) : [[]],
    m.ProductId ? pool.query('SELECT Bouncingcharge, LateFeesType, LateFee, Collectioncharge, LegalCharge, Documentationcharge FROM product_master WHERE ProductID = ? LIMIT 1', [m.ProductId]) : [[]],
    pool.query('SELECT Image_Path, ThumbSign_Path FROM tbldocuments WHERE Member_Id = ? AND AppNo = ? LIMIT 1', [memId, appNo]),
    pool.query('SELECT LoanId, Disb_Date, loan_Start_Date, Loan_Status FROM purchase_details WHERE Member_id = ? AND appNo = ? LIMIT 1', [memId, appNo]),
  ]);

  const lt = ltRows[0] || {};
  const pm = pmRows[0] || {};
  const td = tdRows[0] || {};
  const pd = pdRows[0] || {};
  Object.assign(m, {
    LoanTypeName: lt.LoanType || '',
    Bouncingcharge: pm.Bouncingcharge || 0,
    LateFeesType: pm.LateFeesType || '',
    ProductLateFee: pm.LateFee || 0,
    ProductCollCharge: pm.Collectioncharge || 0,
    ProductLegalCharge: pm.LegalCharge || 0,
    ProductDocCharge: pm.Documentationcharge || 0,
    Image_Path: td.Image_Path || '',
    ThumbSign_Path: td.ThumbSign_Path || '',
    LoanId: pd.LoanId || '',
    Disb_Date: pd.Disb_Date || null,
    loan_Start_Date: pd.loan_Start_Date || null,
    Loan_Status: pd.Loan_Status || '',
  });

  const [lcuRows] = await pool.query(
    pd.LoanId
      ? 'SELECT SUM(Total) AS TotalRepayment, COUNT(*) AS TotalInst, MAX(InsDate) AS LastInstDate, MIN(InsDate) AS FirstInstDate FROM loancarduser WHERE MemID = ? AND loan_id = ?'
      : 'SELECT SUM(Total) AS TotalRepayment, COUNT(*) AS TotalInst, MAX(InsDate) AS LastInstDate, MIN(InsDate) AS FirstInstDate FROM loancarduser WHERE MemID = ?',
    pd.LoanId ? [memId, pd.LoanId] : [memId]
  );
  const [finRows] = await pool.query('SELECT * FROM tbl_financialinstitute WHERE MemberId = ? AND AppId = ?', [memId, appNo]);
  const [bizRows] = await pool.query('SELECT * FROM tbl_businessaccount WHERE MemberId = ? AND AppId = ?', [memId, appNo]);

  const totalRepayment = new Decimal(lcuRows[0]?.TotalRepayment || m.Prod_Amo || 0);
  const deductions = new Decimal(m.procesfee || 0)
    .plus(m.insurancefee || 0)
    .plus(m.FormFee || 0)
    .plus(m.Documentcharge || 0)
    .plus(m.Legalcharge || 0)
    .plus(m.Collectioncharge || 0);
  const netDisbursal = Decimal.max(0, new Decimal(m.Prod_Amo || 0).minus(deductions));

  return {
    m,
    lcu: lcuRows[0] || {},
    finRows,
    bizRows,
    totalRepayment: totalRepayment.toFixed(2),
    repaymentWords: numberToWords(Math.round(totalRepayment.toNumber())),
    loanAmtWords: numberToWords(Math.round(Number(m.Prod_Amo || 0))),
    netDisbursal: netDisbursal.toFixed(2),
  };
}

function wrapLetterHtml(title, bodyHtml, co) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 12px; line-height: 1.5; margin: 0; padding: 18px; }
  .letter-box { max-width: 820px; margin: 0 auto; border: 1px solid #333; padding: 20px 24px; background: #fff; }
  .hdr { text-align: center; border-bottom: 2px solid #222; padding-bottom: 10px; margin-bottom: 14px; }
  .hdr h2 { margin: 0; font-size: 20px; text-transform: uppercase; letter-spacing: 0.5px; }
  .hdr p { margin: 2px 0; font-size: 11px; color: #444; }
  .doc-title { text-align: center; font-size: 15px; font-weight: bold; text-decoration: underline; margin: 10px 0 14px; text-transform: uppercase; }
  table.tbl { width: 100%; border-collapse: collapse; margin: 10px 0; }
  table.tbl th, table.tbl td { border: 1px solid #555; padding: 5px 8px; text-align: left; font-size: 11.5px; }
  table.tbl th { background: #f2f2f2; font-weight: bold; }
  .sig-row { display: flex; justify-content: space-between; margin-top: 42px; padding-top: 10px; }
  .sig-box { text-align: center; min-width: 180px; border-top: 1px solid #333; padding-top: 4px; font-size: 11px; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
<div class="letter-box">
  <div class="hdr">
    <h2>${esc(co.name)}</h2>
    <p>${esc(co.address)}</p>
    <p>Contact: ${esc(co.phone)} | Email: ${esc(co.email)} | Web: ${esc(co.website)}</p>
  </div>
  ${bodyHtml}
</div>
</body>
</html>`;
}

async function updateAgreementPlaceAndDate({ memId, appNo, placeOfAgreement, dateOfAgreement }) {
  if (!memId || !appNo) throw new Error('Member ID and App No are required.');
  await pool.query(
    'UPDATE memberdetails SET PlaceOfAgreement = ?, DateOfAgreement = ? WHERE Member_Id = ? AND appNo = ?',
    [placeOfAgreement || null, dateOfAgreement || null, memId, appNo]
  );
  return { message: 'Agreement Place & Date updated.' };
}

/**
 * Generates exact print HTML + JSON payload for any of the 12 Document Prints.
 */
async function generateDocumentPrint(type, params = {}) {
  const co = await getCompanyHeader();
  const today = getIstNowParts();
  const { memId = '', appNo = '', loanId = '', receiptNo = '', branchName = '', centerName = '', payDate = '', place = '', agreementDate = '' } = params;

  if (type === 'insu-recpt') {
    const { m, netDisbursal } = await fetchCustomerBundle(memId, appNo);
    const body = `
      <div class="doc-title">Loan Insurance / Disbursement Receipt</div>
      <table class="tbl">
        <tr><th>Member ID</th><td>${esc(m.Member_Id)}</td><th>Application No</th><td>${esc(m.appNo)}</td></tr>
        <tr><th>Member Name</th><td>${esc(m.Name)}</td><th>Branch</th><td>${esc(m.Branch)}</td></tr>
        <tr><th>Loan Type</th><td>${esc(m.LoanTypeName || m.Prod_Name)}</td><th>Date</th><td>${esc(fmtDate(m.regDate))}</td></tr>
        <tr><th>FO / Agent Code</th><td>${esc(m.Agent_Code)}</td><th>Payment Mode</th><td>NEFT/RTGS</td></tr>
      </table>
      <table class="tbl">
        <thead><tr><th>Particulars</th><th style="text-align:right">Amount (₹)</th></tr></thead>
        <tbody>
          <tr><td>Sanctioned / Product Amount</td><td style="text-align:right">${fmtMoney(m.Prod_Amo)}</td></tr>
          <tr><td>Less: Processing Fee</td><td style="text-align:right">${fmtMoney(m.procesfee)}</td></tr>
          <tr><td>Less: Insurance Fee</td><td style="text-align:right">${fmtMoney(m.insurancefee)}</td></tr>
          <tr><td>Less: Form Fee</td><td style="text-align:right">${fmtMoney(m.FormFee)}</td></tr>
          <tr><td>Less: Documentation Charge</td><td style="text-align:right">${fmtMoney(m.Documentcharge)}</td></tr>
          <tr><td>Less: Legal & Collection Charge</td><td style="text-align:right">${new Decimal(m.Legalcharge || 0).plus(m.Collectioncharge || 0).toFixed(2)}</td></tr>
          <tr><th>Net Final Disbursement Amount</th><th style="text-align:right">₹ ${netDisbursal}</th></tr>
        </tbody>
      </table>
      <div class="sig-row">
        <div class="sig-box">Borrower Signature</div>
        <div class="sig-box">Authorized Signatory (${esc(co.name)})</div>
      </div>`;
    return { title: 'Loan Receipt', html: wrapLetterHtml('Loan Receipt', body, co), pdfFilename: `LoanReceipt_${memId}_${appNo}.pdf`, data: { m, netDisbursal } };
  }

  if (type === 'recovery-recpt') {
    if (!branchName || !centerName || !payDate) throw new Error('Branch, Center and Payment Date are required.');
    const [rows] = await pool.query(
      `SELECT A.MemID, A.loan_id, B.Name, B.Prod_Name, DATE_FORMAT(A.paDate, '%d-%b-%Y') AS payment_date,
              SUM(IFNULL(A.paid, 0)) AS payment_amt, SUM(IFNULL(A.LateFee, 0)) AS LateFee,
              (SELECT m.NoOfInst FROM memberdetails m WHERE m.appNo = B.appNo LIMIT 1) AS NoOfInst
       FROM loancardsummary A
       INNER JOIN purchase_details B ON A.MemID = B.Member_id AND A.loan_id = B.LoanId
       WHERE UPPER(A.branchName) = UPPER(?) AND UPPER(A.centername) = UPPER(?) AND A.paDate = ?
       GROUP BY A.MemID, A.loan_id, B.Name, B.Prod_Name, A.paDate, B.appNo
       ORDER BY B.Name`,
      [branchName, centerName, parseFlexibleDate(payDate)?.isoDate || payDate]
    );
    const totalAmt = rows.reduce((s, r) => s.plus(r.payment_amt || 0), new Decimal(0));
    const totalLate = rows.reduce((s, r) => s.plus(r.LateFee || 0), new Decimal(0));
    const body = `
      <div class="doc-title">Center Loan Recovery Receipt</div>
      <p><strong>Branch:</strong> ${esc(branchName)} &nbsp;|&nbsp; <strong>Center:</strong> ${esc(centerName)} &nbsp;|&nbsp; <strong>Collection Date:</strong> ${esc(fmtDate(payDate))}</p>
      <table class="tbl">
        <thead><tr><th>S.No</th><th>Loan ID</th><th>Member ID</th><th>Member Name</th><th>Product</th><th>Paid Amt (₹)</th><th>Late Fee (₹)</th></tr></thead>
        <tbody>
          ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.loan_id)}</td><td>${esc(r.MemID)}</td><td>${esc(r.Name)}</td><td>${esc(r.Prod_Name)}</td><td style="text-align:right">${fmtMoney(r.payment_amt)}</td><td style="text-align:right">${fmtMoney(r.LateFee)}</td></tr>`).join('')}
          ${!rows.length ? '<tr><td colspan="7" style="text-align:center">No records found</td></tr>' : ''}
        </tbody>
        <tfoot><tr><th colspan="5" style="text-align:right">Total</th><th style="text-align:right">₹ ${totalAmt.toFixed(2)}</th><th style="text-align:right">₹ ${totalLate.toFixed(2)}</th></tr></tfoot>
      </table>
      <div class="sig-row"><div class="sig-box">Collector / FO Signature</div><div class="sig-box">Cashier / Branch Manager</div></div>`;
    return { title: 'Loan Recovery Receipt', html: wrapLetterHtml('Loan Recovery Receipt', body, co), pdfFilename: `RecoveryReceipt_${centerName}_${payDate}.pdf`, data: rows };
  }

  if (type === 'individual-receipt') {
    if (!loanId || !receiptNo) throw new Error('Loan ID and Receipt No are required.');
    const [sumRows] = await pool.query(
      `SELECT sNo, InsDate, paDate, paid, LateFee, PaymentMode, UTRNo, PaymentRemark
       FROM loancardsummary
       WHERE loan_id = ? AND CollectionID = ?
       ORDER BY sNo`,
      [loanId, String(receiptNo)]
    );
    if (!sumRows.length) throw new Error(`Receipt #${receiptNo} for ${loanId} not found.`);
    const [pdRows] = await pool.query('SELECT Member_id, appNo, Name, Branch, CenterName, Prod_Name FROM purchase_details WHERE LoanId = ? LIMIT 1', [loanId]);
    const pd = pdRows[0] || {};
    const [mRows] = pd.appNo ? await pool.query('SELECT Prod_Amo, mobile FROM memberdetails WHERE Member_Id = ? AND appNo = ? LIMIT 1', [pd.Member_id, pd.appNo]) : [[]];
    const m = mRows[0] || {};
    const rows = sumRows.map((r) => ({ ...r, ...pd, Prod_Amo: m.Prod_Amo, mobile: m.mobile }));
    const head = rows[0];
    const totalPaid = rows.reduce((s, r) => s.plus(r.paid || 0), new Decimal(0));
    const totalLate = rows.reduce((s, r) => s.plus(r.LateFee || 0), new Decimal(0));
    const grand = totalPaid.plus(totalLate);
    const body = `
      <div class="doc-title">Individual EMI Collection Receipt</div>
      <table class="tbl">
        <tr><th>Receipt No</th><td>${esc(receiptNo)}</td><th>Loan ID</th><td>${esc(loanId)}</td></tr>
        <tr><th>Member ID</th><td>${esc(head.Member_id)}</td><th>Member Name</th><td>${esc(head.Name)}</td></tr>
        <tr><th>Branch / Center</th><td>${esc(head.Branch)} / ${esc(head.CenterName)}</td><th>Payment Date</th><td>${esc(fmtDate(head.paDate))}</td></tr>
        <tr><th>Product</th><td>${esc(head.Prod_Name)}</td><th>UTR / Remark</th><td>${esc(head.UTRNo || head.PaymentRemark || '-')}</td></tr>
      </table>
      <table class="tbl">
        <thead><tr><th>Inst #</th><th>Due Date</th><th style="text-align:right">EMI Paid (₹)</th><th style="text-align:right">Late Fee (₹)</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr><td>${r.sNo}</td><td>${esc(fmtDate(r.InsDate))}</td><td style="text-align:right">${fmtMoney(r.paid)}</td><td style="text-align:right">${fmtMoney(r.LateFee)}</td></tr>`).join('')}
        </tbody>
        <tfoot>
          <tr><th colspan="2" style="text-align:right">Total Received (₹)</th><th style="text-align:right">${totalPaid.toFixed(2)}</th><th style="text-align:right">${totalLate.toFixed(2)}</th></tr>
          <tr><th colspan="2" style="text-align:right">Grand Total</th><th colspan="2" style="text-align:right">₹ ${grand.toFixed(2)} (Rupees ${esc(numberToWords(Math.round(grand.toNumber())))} only)</th></tr>
        </tfoot>
      </table>
      <div class="sig-row"><div class="sig-box">Depositor Signature</div><div class="sig-box">Authorized Receiver</div></div>`;
    return { title: `Receipt #${receiptNo}`, html: wrapLetterHtml(`Receipt #${receiptNo}`, body, co), pdfFilename: `Receipt_${loanId}_${receiptNo}.pdf`, data: rows };
  }

  if (type === 'noc') {
    if (!loanId) throw new Error('Loan ID is required for NOC.');
    const [pdRows] = await pool.query('SELECT LoanId, Member_id, appNo, Disb_Date, Loan_Status, Branch_ID, Name FROM purchase_details WHERE LoanId = ? LIMIT 1', [loanId]);
    const pd = pdRows[0];
    if (!pd) throw new Error(`Loan ${loanId} not found.`);
    const [mRows] = await pool.query(
      `SELECT Member_Id, Name, Address, Branch_ID, f_name, Prod_Amo, NomName, BankaccName, BankaccNo, BankName, BankBranch, BankIfscCode
       FROM memberdetails WHERE Member_Id = ? AND appNo = ? LIMIT 1`,
      [pd.Member_id, pd.appNo]
    );
    const r = { ...(mRows[0] || {}), LoanId: pd.LoanId, Disb_Date: pd.Disb_Date, Loan_Status: pd.Loan_Status, Name: mRows[0]?.Name || pd.Name };
    const body = `
      <div class="doc-title">NO DUES CERTIFICATE (NOC)</div>
      <p style="text-align:right"><strong>Date:</strong> ${esc(today.ddMmmYyyyDash)}</p>
      <p>To,<br/><strong>${esc(r.Name)}</strong> (Member ID: ${esc(r.Member_Id)})<br/>S/o / W/o: ${esc(r.f_name)}<br/>${esc(r.Address)}</p>
      <p style="margin-top:14px">
        This is to certify that <strong>${esc(co.name)}</strong> has received complete payment (including all principal, interest, and applicable charges) towards Loan Account No. <strong>${esc(r.LoanId)}</strong> (Sanctioned Amount: <strong>₹ ${fmtMoney(r.Prod_Amo)}</strong>) availed by you.
      </p>
      <p>No further dues or liabilities are pending against the above-mentioned loan account as on date, and our charge/lien stands released.</p>
      <table class="tbl" style="margin-top:16px">
        <tr><th>Loan Account No</th><td>${esc(r.LoanId)}</td><th>Status</th><td>${esc(r.Loan_Status)}</td></tr>
        <tr><th>Bank Name / Branch</th><td>${esc(r.BankName)} / ${esc(r.BankBranch)}</td><th>A/c No & IFSC</th><td>${esc(r.BankaccNo)} (${esc(r.BankIfscCode)})</td></tr>
      </table>
      <div class="sig-row"><div class="sig-box">Customer Acknowledgement</div><div class="sig-box">For ${esc(co.name)}<br/>Authorized Signatory</div></div>`;
    return { title: 'No Dues Certificate', html: wrapLetterHtml('No Dues Certificate', body, co), pdfFilename: `NOC_${loanId}.pdf`, data: r };
  }

  const { m, finRows, bizRows, totalRepayment, repaymentWords, loanAmtWords, netDisbursal } = await fetchCustomerBundle(memId, appNo);
  const effPlace = place || m.PlaceOfAgreement || m.Branch || '';
  const effAgrDate = fmtDate(agreementDate || m.DateOfAgreement || m.regDate || today.isoDate);

  if (type === 'schedule-charges') {
    const lateFeeStr = m.LateFeesType === 'Percent' ? `${m.ProductLateFee || 0}%` : `₹ ${m.ProductLateFee || 0}`;
    const body = `
      <div class="doc-title">Annexure A: Schedule of Fees and Charges</div>
      <p><strong>Applicant:</strong> ${esc(m.Name)} (${esc(m.Member_Id)}) &nbsp;|&nbsp; <strong>App No:</strong> ${esc(m.appNo)} &nbsp;|&nbsp; <strong>Loan Amount:</strong> ₹ ${fmtMoney(m.Prod_Amo)}</p>
      <table class="tbl">
        <thead><tr><th>Sr No.</th><th>Items</th><th>Fees / Charges</th><th>Remarks</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>Rate of Interest</td><td>${esc(m.ROI || 0)} % p.a.</td><td>${esc(m.IntrestType || 'Flat/Reducing')}</td></tr>
          <tr><td>2</td><td>Processing Fees</td><td>₹ ${fmtMoney(m.procesfee)}</td><td>Applicable processing fee + GST</td></tr>
          <tr><td>3</td><td>Documentation Charges</td><td>₹ ${fmtMoney(m.Documentcharge)}</td><td>One-time documentation charge</td></tr>
          <tr><td>4</td><td>Collection / Maintenance Charges</td><td>₹ ${fmtMoney(m.Collectioncharge)}</td><td>Per loan cycle</td></tr>
          <tr><td>5</td><td>EMI Bounce Charges (Cheque / SI / ACH / ECS)</td><td>₹ ${fmtMoney(m.Bouncingcharge || 0)} + GST</td><td>For each presentation dishonored</td></tr>
          <tr><td>6</td><td>Late Payment / Overdue Penalty</td><td>${esc(lateFeeStr)}</td><td>As per product schedule</td></tr>
        </tbody>
      </table>
      <div class="sig-row"><div class="sig-box">Borrower Signature</div><div class="sig-box">Authorized Signatory</div></div>`;
    return { title: 'Schedule of Fees & Charges', html: wrapLetterHtml('Schedule of Fees', body, co), pdfFilename: `Schedule_${memId}_${appNo}.pdf`, data: m };
  }

  if (type === 'application-form') {
    const body = `
      <div class="doc-title">Business / Microfinance Loan Application Form</div>
      <p><strong>Application No:</strong> ${esc(m.appNo)} &nbsp;|&nbsp; <strong>Member ID:</strong> ${esc(m.Member_Id)} &nbsp;|&nbsp; <strong>Date:</strong> ${esc(fmtDate(m.regDate))} &nbsp;|&nbsp; <strong>Branch:</strong> ${esc(m.Branch)}</p>
      <table class="tbl">
        <tr><th>Full Name</th><td>${esc(m.Name)}</td><th>Gender / DOB</th><td>${esc(m.gender)} / ${esc(m.Mdob)} (${esc(m.age)} yrs)</td></tr>
        <tr><th>Father / Husband Name</th><td>${esc(m.f_name)}</td><th>Mother Name</th><td>${esc(m.MotherName)}</td></tr>
        <tr><th>Aadhaar / PAN</th><td>${esc(m.AdharNo)} / ${esc(m.panno)}</td><th>Mobile / Email</th><td>${esc(m.mobile)} / ${esc(m.EmailId)}</td></tr>
        <tr><th>Present Address</th><td colspan="3">${esc(m.Presentresidencaddress)} - ${esc(m.PresentPincode)}</td></tr>
        <tr><th>Permanent Address</th><td colspan="3">${esc(m.Permanantresidencaddress)} - ${esc(m.PermanantPincode)}</td></tr>
        <tr><th>Loan Product & Amount</th><td>${esc(m.Prod_Name)} — ₹ ${fmtMoney(m.Prod_Amo)}</td><th>Tenure / Mode</th><td>${esc(m.TimePeriod)} (${esc(m.PlanMode)}) | EMI ₹ ${fmtMoney(m.DenomAmount)}</td></tr>
        <tr><th>Nominee & Relation</th><td>${esc(m.NomName)} (${esc(m.Relation)})</td><th>Guarantor</th><td>${esc(m.GuarenteerName)} (${esc(m.GuarFather || m.Guarant_Mobile || '')})</td></tr>
      </table>
      ${bizRows.length ? `<h4>Bank Accounts</h4><table class="tbl"><thead><tr><th>Holder</th><th>Bank</th><th>Branch</th><th>Account No</th></tr></thead><tbody>${bizRows.map((b) => `<tr><td>${esc(b.AccHolderName)}</td><td>${esc(b.BankName)}</td><td>${esc(b.BranchName)}</td><td>${esc(b.AccountNo)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${finRows.length ? `<h4>Existing Loans</h4><table class="tbl"><thead><tr><th>Institution</th><th>Type</th><th>Amount</th><th>Outstanding</th></tr></thead><tbody>${finRows.map((f) => `<tr><td>${esc(f.NameOfBank)}</td><td>${esc(f.TypeOfLoan)}</td><td>${fmtMoney(f.LoanAmount)}</td><td>${fmtMoney(f.OutstandingBalance)}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="sig-row"><div class="sig-box">Applicant Signature</div><div class="sig-box">Co-Applicant / Guarantor</div><div class="sig-box">Branch Officer</div></div>`;
    return { title: 'Application Form', html: wrapLetterHtml('Application Form', body, co), pdfFilename: `ApplicationForm_${memId}_${appNo}.pdf`, data: { m, bizRows, finRows } };
  }

  if (type === 'sanction-letter') {
    const body = `
      <div class="doc-title">BUSINESS LOAN SANCTION LETTER</div>
      <p style="text-align:right"><strong>Sanction Date:</strong> ${esc(fmtDate(m.FinalApproveDate || m.regDate))}</p>
      <p><strong>To:</strong> ${esc(m.Name)}<br/>${esc(m.Address || m.Presentresidencaddress)}<br/>Contact: ${esc(m.mobile)} | Application No: <strong>${esc(m.appNo)}</strong></p>
      <p>Dear Sir/Madam,<br/>Thank you for choosing <strong>${esc(co.name)}</strong>. We are pleased to inform you that your loan application has been sanctioned on the following terms:</p>
      <table class="tbl">
        <tr><th>Facility / Product Name</th><td>${esc(m.Prod_Name)} (${esc(m.LoanTypeName || '')})</td><th>Sanctioned Amount</th><td>₹ ${fmtMoney(m.Prod_Amo)}</td></tr>
        <tr><th>Interest Type & Rate</th><td>${esc(m.IntrestType)} @ ${esc(m.ROI)}% p.a.</td><th>Tenure & Frequency</th><td>${esc(m.TimePeriod)} (${esc(m.PlanMode)})</td></tr>
        <tr><th>Installment (EMI)</th><td>₹ ${fmtMoney(m.DenomAmount)}</td><th>Total Repayment</th><td>₹ ${totalRepayment}</td></tr>
        <tr><th>Processing / Doc / Coll Fee</th><td>₹ ${fmtMoney(m.procesfee)} / ₹ ${fmtMoney(m.Documentcharge)} / ₹ ${fmtMoney(m.Collectioncharge)}</td><th>Net Disbursal Amount</th><td><strong>₹ ${netDisbursal}</strong></td></tr>
      </table>
      <div class="sig-row"><div class="sig-box">Accepted By Borrower (${esc(m.Name)})</div><div class="sig-box">Authorized Signatory (${esc(co.name)})</div></div>`;
    return { title: 'Sanction Letter', html: wrapLetterHtml('Sanction Letter', body, co), pdfFilename: `SanctionLetter_${memId}_${appNo}.pdf`, data: m };
  }

  if (type === 'loan-agreement') {
    const body = `
      <div class="doc-title">PERSONAL / BUSINESS LOAN AGREEMENT</div>
      <p>THIS LOAN AGREEMENT ("Agreement") is made at <strong>${esc(effPlace)}</strong> on <strong>${esc(effAgrDate)}</strong> between <strong>${esc(co.name)}</strong> ("Lender", Regd. Office: ${esc(co.address)}) and <strong>${esc(m.Name)}</strong> (S/o ${esc(m.f_name)}, Member ID: ${esc(m.Member_Id)}, App No: ${esc(m.appNo)}) ("Borrower").</p>
      <h4>Schedule I — Loan Particulars</h4>
      <table class="tbl">
        <tr><th>Borrower Name & PAN/UID</th><td>${esc(m.Name)} (${esc(m.panno)} / ${esc(m.AdharNo)})</td><th>Guarantor</th><td>${esc(m.GuarenteerName)} (${esc(m.Guarant_Mobile || m.GurMobNo || '')})</td></tr>
        <tr><th>Sanctioned Loan Amount</th><td>₹ ${fmtMoney(m.Prod_Amo)}</td><th>Total Repayment</th><td>₹ ${totalRepayment}</td></tr>
        <tr><th>No. of Installments & Mode</th><td>${esc(m.NoOfInst)} (${esc(m.PlanMode)})</td><th>EMI Amount</th><td>₹ ${fmtMoney(m.DenomAmount)}</td></tr>
        <tr><th>Rate of Interest</th><td>${esc(m.ROI)}% p.a.</td><th>Bounce / Doc / Proc Fee</th><td>₹ ${fmtMoney(m.Bouncingcharge)} / ₹ ${fmtMoney(m.Documentcharge)} / ₹ ${fmtMoney(m.procesfee)}</td></tr>
      </table>
      <p>The Borrower agrees to repay the Loan together with interest in strict accordance with the repayment schedule and terms agreed herein.</p>
      <div class="sig-row"><div class="sig-box">Borrower Signature</div><div class="sig-box">Guarantor Signature</div><div class="sig-box">Lender (${esc(co.name)})</div></div>`;
    return { title: 'Loan Agreement Letter', html: wrapLetterHtml('Loan Agreement Letter', body, co), pdfFilename: `LoanAgreement_${memId}_${appNo}.pdf`, data: m };
  }

  if (type === 'demand-promissory') {
    const body = `
      <div class="doc-title">DEMAND PROMISSORY NOTE</div>
      <div style="display:flex;justify-content:space-between;margin:10px 0">
        <div><strong>Rs. ${totalRepayment}</strong><br/>(Rupees ${esc(repaymentWords)} only)</div>
        <div><strong>Date:</strong> ${esc(today.ddMmmYyyyDash)}</div>
      </div>
      <p style="margin-top:16px">
        ON DEMAND, I/WE, <strong>${esc(m.Name)}</strong> (Member ID: ${esc(m.Member_Id)}, App No: ${esc(m.appNo)}), promise to pay to <strong>${esc(co.name)}</strong> ("Lender") or order the sum of <strong>Rs. ${totalRepayment}</strong> (Rupees ${esc(repaymentWords)} only) together with interest from the date hereof at <strong>${esc(m.ROI || 0)}% per annum</strong> compounding and payable with ${esc(m.PlanMode || 'monthly')} rests, for value received.
      </p>
      <p>Presentment for payment and noting and protest of the note are hereby unconditionally waived.</p>
      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:30px">
        <div>Place: ..................................<br/>Address: ${esc(m.Presentresidencaddress || m.Address)}</div>
        <div style="border:1px solid #333;width:90px;height:90px;text-align:center;font-size:10px;padding:8px">Revenue Stamp<br/>of Rs. 1/-<br/>to be affixed</div>
      </div>`;
    return { title: 'Demand Promissory Note', html: wrapLetterHtml('Demand Promissory Note', body, co), pdfFilename: `DPN_${memId}_${appNo}.pdf`, data: m };
  }

  if (type === 'deed-of-guarantee') {
    const body = `
      <div class="doc-title">DEED OF GUARANTEE</div>
      <p>This DEED OF GUARANTEE is made at <strong>${esc(effPlace)}</strong> on <strong>${esc(effAgrDate)}</strong> between:</p>
      <p><strong>${esc(m.GuarenteerName || 'Guarantor')}</strong> (PAN: ${esc(m.GurPanno || '-')}, Address: ${esc(m.GurAddress || '-')}) hereinafter referred to as the <strong>"Guarantor"</strong></p>
      <p>AND <strong>${esc(co.name)}</strong>, having its registered office at ${esc(co.address)} ("Lender").</p>
      <p>WHEREAS by a Loan Agreement dated <strong>${esc(effAgrDate)}</strong>, the Lender has agreed to grant a loan facility of <strong>₹ ${fmtMoney(m.Prod_Amo)}</strong> (Rupees ${esc(loanAmtWords)} only) at <strong>${esc(m.ROI)}% p.a.</strong> to Borrower <strong>${esc(m.Name)}</strong> (App No: ${esc(m.appNo)}). The Guarantor hereby unconditionally and irrevocably guarantees due repayment of all principal, interest, and charges payable by the Borrower.</p>
      <div class="sig-row"><div class="sig-box">Guarantor (${esc(m.GuarenteerName)})</div><div class="sig-box">Witness</div><div class="sig-box">Lender (${esc(co.name)})</div></div>`;
    return { title: 'Deed of Guarantee', html: wrapLetterHtml('Deed of Guarantee', body, co), pdfFilename: `DeedOfGuarantee_${memId}_${appNo}.pdf`, data: m };
  }

  if (type === 'pdc-cheque') {
    const body = `
      <div class="doc-title">UNDERTAKING WHILE DEPOSITING POST-DATED CHEQUES</div>
      <p style="text-align:right"><strong>Date:</strong> ${esc(today.ddMmmYyyyDash)}</p>
      <p>To,<br/><strong>${esc(co.name)}</strong></p>
      <p><strong>SUBJECT: IRREVOCABLE UNDERTAKING FOR POST-DATED CHEQUES</strong></p>
      <p>Dear Sir,<br/>In terms of the Loan Agreement dated <strong>${esc(effAgrDate)}</strong> and sanction letter dated <strong>${esc(fmtDate(m.FinalApproveDate || m.regDate))}</strong> of <strong>Rs. ${fmtMoney(m.Prod_Amo)}</strong> for Borrower <strong>${esc(m.Name)}</strong> (App No: ${esc(m.appNo)}), we hereby furnish Post-Dated Cheques towards repayment of principal, interest, and charges as stated in Schedule 2.</p>
      <p>In favor of: <strong>${esc(co.name)}</strong><br/>Drawn on Bank: <strong>${esc(m.BankName || '________________')}</strong> | Branch: <strong>${esc(m.BankBranch || '________________')}</strong> | A/c No: <strong>${esc(m.BankaccNo || '________________')}</strong></p>
      <p>We undertake to maintain sufficient balance on each due date and shall not issue stop-payment instructions.</p>
      <div class="sig-row"><div class="sig-box">Borrower Signature (${esc(m.Name)})</div><div class="sig-box">Received By</div></div>`;
    return { title: 'PDC Cheque Undertaking', html: wrapLetterHtml('PDC Cheque Undertaking', body, co), pdfFilename: `PDC_Undertaking_${memId}_${appNo}.pdf`, data: m };
  }

  if (type === 'vernacular') {
    const body = `
      <div class="doc-title">VERNACULAR DECLARATION</div>
      <p style="text-align:right"><strong>Date:</strong> ${esc(today.ddMmmYyyyDash)}</p>
      <p>I, <strong>${esc(m.GuarenteerName || m.NomName || 'Declarant')}</strong> residing at ${esc(m.GurAddress || m.Address)}, do hereby solemnly affirm and declare as under:</p>
      <p>1. That Mr./Mrs./Miss <strong>${esc(m.Name)}</strong>, S/o / D/o / W/o <strong>${esc(m.f_name)}</strong> residing at ${esc(m.Address || m.Presentresidencaddress)} is known to me and signs/understands in the vernacular language.</p>
      <p>2. That the contents of the Loan Application Form, Sanction Letter, Loan Agreement, Demand Promissory Note, and all connected documents for Loan Application No. <strong>${esc(m.appNo)}</strong> (Amount: ₹ ${fmtMoney(m.Prod_Amo)}) have been read over and truly explained to the Borrower/Co-Borrower in their vernacular language, and they have affixed their signature / thumb impression after fully understanding the same.</p>
      <div class="sig-row"><div class="sig-box">Declarant Signature</div><div class="sig-box">Borrower Thumb / Sign</div><div class="sig-box">Branch Witness</div></div>`;
    return { title: 'Vernacular Declaration', html: wrapLetterHtml('Vernacular Declaration', body, co), pdfFilename: `Vernacular_${memId}_${appNo}.pdf`, data: m };
  }

  throw new Error(`Unknown document print type: ${type}`);
}

async function renderHtmlToPdfBuffer(html) {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ].filter(Boolean);
  const executablePath = candidates.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  });

  let puppeteer = null;
  try {
    puppeteer = require('puppeteer');
  } catch {
    try {
      const nativeReq = createRequire(__filename);
      puppeteer = nativeReq('puppeteer');
    } catch {
      puppeteer = null;
    }
  }

  if (puppeteer) {
    const launchOpts = {
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    };
    if (executablePath) launchOpts.executablePath = executablePath;

    const browser = await puppeteer.launch(launchOpts);
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load', timeout: 120000 });
      const isLandscape = /@page\s*\{[^}]*size\s*:\s*[^;}]*landscape/i.test(String(html || ''));
      const pdf = await page.pdf({
        format: 'A4',
        landscape: isLandscape,
        preferCSSPageSize: true,
        printBackground: true,
        margin: isLandscape
          ? { top: '7mm', bottom: '7mm', left: '7mm', right: '7mm' }
          : { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' },
        timeout: 120000,
      });
      return Buffer.from(pdf);
    } finally {
      await browser.close();
    }
  }

  // Fallback for Jest CJS VM where Puppeteer ESM package cannot be required directly
  if (!executablePath) {
    throw new Error('Puppeteer and Chrome/Edge executable are not available in this environment.');
  }
  const tmpId = `nd_pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpHtml = path.join(os.tmpdir(), `${tmpId}.html`);
  const tmpPdf = path.join(os.tmpdir(), `${tmpId}.pdf`);
  fs.writeFileSync(tmpHtml, html, 'utf8');
  try {
    await new Promise((resolve, reject) => {
      execFile(
        executablePath,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-sandbox',
          '--no-pdf-header-footer',
          `--print-to-pdf=${tmpPdf}`,
          `file:///${tmpHtml.replace(/\\/g, '/')}`,
        ],
        { timeout: 30000 },
        (err) => (err ? reject(err) : resolve())
      );
    });
    return fs.readFileSync(tmpPdf);
  } finally {
    try { fs.unlinkSync(tmpHtml); } catch {}
    try { fs.unlinkSync(tmpPdf); } catch {}
  }
}

module.exports = {
  getCompanyHeader,
  getPrintLookups,
  updateAgreementPlaceAndDate,
  generateDocumentPrint,
  renderHtmlToPdfBuffer,
};
