'use strict';

const Decimal = require('decimal.js');
const { pool, withTransaction } = require('../config/db');
const { getHeaderClockDash, getIstNowParts, parseFlexibleDate } = require('../utils/dates');
const { nextLoanId, previewNextLoanId, extractReservedLoanId, nextVoucherNo } = require('../utils/series');
const { generateLoanCardRows } = require('../utils/loanCalc');
const { DOC_FIELD_MAP, getLookups, getCallerUser } = require('./membersService');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');
const { getAccountClosingBalance } = require('./accountingService');
const { getUserBackDateStatus, assertBackDateAllowed } = require('../utils/backDatePermission');

async function getDisbursementQueue(username, { branchId = '', mode = 'disburse', stage = 'approved', single = false } = {}) {
  const defaultToFirst = Boolean(single);
  const effectiveReqBranch = String(branchId || '').trim() || (defaultToFirst ? '' : 'All');
  const scope = await resolveCallerBranchScope(username, effectiveReqBranch, { defaultToFirst });
  const branches = scope.branches;
  const activeBranch = scope.effectiveBranchId;
  const normalizedStage = mode === 'request'
    ? 'approved'
    : (['pending', 'all', 'approved'].includes(String(stage || '').toLowerCase()) ? String(stage).toLowerCase() : 'approved');

  let statusWhere = "WHERE IFNULL(mem_status, 'Pending') IN ('Approved', 'Pending') AND IFNULL(DisbursementReqStatus, 'Pending') <> 'Disapproved'";
  if (mode === 'request') {
    statusWhere = "WHERE IFNULL(mem_status, 'Pending') IN ('Approved', 'Pending') AND IFNULL(DisbursementReqStatus, 'Pending') = 'Request'";
  } else if (normalizedStage === 'pending') {
    statusWhere = "WHERE IFNULL(mem_status, 'Pending') = 'Pending' AND IFNULL(DisbursementReqStatus, 'Pending') <> 'Disapproved'";
  }

  const branchClause = buildBranchInClause('Branch_ID', scope.branchFilterIds);

  let sql = `SELECT Member_Id, appNo, Name, Branch, Branch_ID, Center_Name, Center_ID, Agent_Code, Agent_Name,
                    Prod_Name, ProductId, Prod_Amo, DisbursmentAmt, NoOfInst, DenomAmount, InterestAmt, Collectioncharge,
                    PlanMode, ROI, IntrestMethod, LoanPeriod, CollectorId,
                    Legalcharge, FormFee, GSTAmount, insurancefee, Documentcharge, procesfee, RoundOffAmount,
                    (IFNULL(Legalcharge,0) + IFNULL(FormFee,0) + IFNULL(Collectioncharge,0) + IFNULL(insurancefee,0) + IFNULL(Documentcharge,0) + IFNULL(procesfee,0)) AS cashcharges,
                    BankaccNo, BankaccName, BankName, BankBranch, BankIfscCode, AccountType, AuthenticationMode, BankCodeApi,
                    mem_status, ApproveStatus, IFNULL(FinalApproveStatus, '0') AS FinalApproveStatus, DisbursementReqStatus,
                    DATE_FORMAT(regDate, '%d-%b-%Y') AS regDate, 'SARAL MSME' AS LType
             FROM memberdetails
             ${statusWhere}
               AND appNo NOT IN (SELECT DISTINCT appNo FROM purchase_details WHERE IFNULL(appNo, '') <> '')${branchClause.clause}
             ORDER BY ID DESC LIMIT 300`;
  const [rows] = await pool.query(sql, branchClause.params);

  const reqApproveFilter = mode === 'request'
    ? "AND IFNULL(DisbursementReqStatus, 'Pending') = 'Request'"
    : "AND IFNULL(DisbursementReqStatus, 'Pending') IN ('Approved', 'Request', 'Pending')";
  const [[countRows], [reasonsRows]] = await Promise.all([
    pool.query(
      `SELECT
         SUM(CASE WHEN mem_status = 'Approved' ${reqApproveFilter} THEN 1 ELSE 0 END) AS approvedCount,
         SUM(CASE WHEN IFNULL(mem_status, 'Pending') = 'Pending' AND IFNULL(DisbursementReqStatus, 'Pending') <> 'Disapproved' THEN 1 ELSE 0 END) AS pendingCount
       FROM memberdetails
       WHERE appNo NOT IN (SELECT DISTINCT appNo FROM purchase_details WHERE IFNULL(appNo, '') <> '')${branchClause.clause}`,
      branchClause.params
    ),
    pool.query('SELECT Reason FROM reason_master ORDER BY Reason'),
  ]);

  const lookups = await getLookups(username);
  return {
    serverTime: getHeaderClockDash(new Date()),
    branches,
    selectedBranchId: activeBranch,
    isAdmin: scope.isAdmin,
    stage: normalizedStage,
    counts: {
      approved: Number(countRows[0]?.approvedCount || 0),
      pending: Number(countRows[0]?.pendingCount || 0),
    },
    rows,
    reasons: reasonsRows.map((x) => x.Reason),
    collectors: lookups.agents,
    bankGroups: lookups.bankGroups,
    npciBanks: lookups.npciBanks,
    products: lookups.products,
    backDatePermission: await getUserBackDateStatus(username),
  };
}

async function getMemberForDisbursement(appNo, username) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const [rows] = await pool.query(
    `SELECT ROUND(DenomAmount, 3) AS deno,
            (IFNULL(Legalcharge,0) + IFNULL(FormFee,0) + IFNULL(Collectioncharge,0) + IFNULL(insurancefee,0) + IFNULL(Documentcharge,0) + IFNULL(procesfee,0)) AS cashcharges,
            CASE WHEN IFNULL(CollectorId, '') = '' THEN Agent_Code ELSE CollectorId END AS Collector,
            m.*
     FROM memberdetails m
     WHERE m.appNo = ? LIMIT 1`,
    [String(appNo)]
  );
  if (!rows.length) return null;
  const r = rows[0];
  if (!scope.isAdmin && !scope.allowedBranchIds.includes(String(r.Branch_ID || '').trim())) {
    const err = new Error('Application belongs to another branch.');
    err.status = 403;
    throw err;
  }

  const [[docRows], [guarRows], [prevLoans], [prodMasterRows]] = await Promise.all([
    pool.query('SELECT * FROM tbldocuments WHERE Member_Id = ? AND AppNo = ? LIMIT 1', [String(r.Member_Id || ''), String(r.appNo)]),
    pool.query('SELECT * FROM tbl_guranterdetail WHERE AppId = ? ORDER BY Id ASC', [String(r.appNo)]),
    pool.query(
      `SELECT branchName AS BranchName, loan_id, Prod_Amo,
              SUM(CASE WHEN InsDate <= CURDATE() THEN Total ELSE 0 END) AS DueTillToday,
              SUM(Total) AS TotalDue
       FROM loancarduser
       WHERE MemID = ? AND Status = 'Unpaid'
       GROUP BY branchName, loan_id, Prod_Amo`,
      [String(r.Member_Id || '')]
    ),
    pool.query(
      `SELECT ProductID, Prod_Name, IntrestMethod, LessThan500LateFees, MoreThan500LateFees, LateFeesPer
       FROM loanproduct_master
       WHERE ProductID = ? OR UPPER(Prod_Name) = UPPER(?)
       ORDER BY IsActive DESC, EntryId ASC LIMIT 1`,
      [String(r.ProductId || ''), String(r.Prod_Name || '')]
    ),
  ]);
  const reservedLoanId = extractReservedLoanId(r.RemarkNew);
  let nextLoanIdPreview = '';
  if (reservedLoanId) {
    const [usedRows] = await pool.query('SELECT LoanId FROM purchase_details WHERE LoanId = ? LIMIT 1', [reservedLoanId]);
    nextLoanIdPreview = usedRows.length ? await previewNextLoanId(pool) : reservedLoanId;
  } else {
    nextLoanIdPreview = await previewNextLoanId(pool);
  }
  const docRow = docRows[0] || {};
  const coreKeys = new Set(['photo', 'aadhaar', 'aadhaarBack', 'pan', 'passbook', 'gurPhoto', 'gurAadhaar']);
  const docFields = DOC_FIELD_MAP
    .map((f) => {
      const val = f.pathCol ? (docRow[f.pathCol] || '') : (docRow[f.textCol] || '');
      const altVal = f.altTextCol ? (docRow[f.altTextCol] || '') : '';
      return {
        key: f.key,
        label: f.label,
        isFile: Boolean(f.pathCol),
        value: val,
        altValue: altVal,
        status: Number(docRow[f.statusCol] || 0),
        remark: docRow[f.remarkCol] || '',
        approvedBy: docRow[f.byCol] || '',
        approvedDate: docRow[f.dateCol] || null,
      };
    })
    .filter((item) => item.value || item.status > 0 || coreKeys.has(item.key));

  const backDateStatus = await getUserBackDateStatus(username);

  return {
    ...r,
    Photo: undefined,
    nextLoanId: nextLoanIdPreview,
    previousLoans: prevLoans || [],
    productMaster: prodMasterRows[0] || null,
    documents: docRow,
    docFields,
    guarantors: guarRows,
    backDatePermission: backDateStatus,
  };
}

async function submitDisbursement(payload, username) {
  const scope = await resolveCallerBranchScope(username, 'All');
  const caller = await getCallerUser(username);
  const ist = getIstNowParts(new Date());
  const disbIso = parseFlexibleDate(payload.disbDate)?.isoDate || ist.isoDate;
  const startIso = parseFlexibleDate(payload.loanStartDate || payload.emiLoanStartDate)?.isoDate || disbIso;

  return withTransaction(async (conn) => {
    const [mRows] = await conn.query('SELECT * FROM memberdetails WHERE Member_Id = ? AND appNo = ? LIMIT 1', [String(payload.memberId), String(payload.appNo)]);
    if (!mRows.length) throw new Error('Application not found.');
    const m = mRows[0];
    if (!scope.isAdmin && !scope.allowedBranchIds.includes(String(m.Branch_ID || '').trim())) {
      throw Object.assign(new Error('Branch access denied.'), { status: 403 });
    }
    await assertBackDateAllowed({
      username,
      caller,
      branchId: m.Branch_ID,
      targetIso: disbIso,
      todayIso: ist.isoDate,
      backDateEntry: payload.backDateEntry !== undefined ? Boolean(payload.backDateEntry) : (disbIso !== ist.isoDate),
      rangeErrorMessage: 'The disbursement date is outside your allowed back-date range.',
    });
    const memSt = String(m.mem_status || '').trim().toUpperCase();
    const disbReqSt = String(m.DisbursementReqStatus || '').trim().toUpperCase();
    if (memSt === 'DISAPPROVED' || disbReqSt === 'DISAPPROVED') {
      throw new Error('Disapproved application cannot be disbursed.');
    }
    if (memSt === 'SANCTIONED') {
      throw new Error('Application is already sanctioned/disbursed.');
    }
    const [alreadyDisb] = await conn.query('SELECT LoanId FROM purchase_details WHERE appNo = ? LIMIT 1', [String(m.appNo)]);
    if (alreadyDisb.length) {
      throw new Error(`Application already disbursed (Loan ${alreadyDisb[0].LoanId}).`);
    }

    const reservedLoanId = extractReservedLoanId(m.RemarkNew);
    let loanId = '';
    if (reservedLoanId) {
      const [collision] = await conn.query('SELECT LoanId FROM purchase_details WHERE LoanId = ? LIMIT 1 FOR UPDATE', [reservedLoanId]);
      loanId = collision.length ? await nextLoanId(conn) : reservedLoanId;
    } else {
      loanId = await nextLoanId(conn);
    }
    const fixi = m.Prod_Name === 'Fixi Loan' && m.ProductId === 'P02';
    if (fixi) {
      if (!new Decimal(payload.prodAmo || m.Prod_Amo).eq(m.Prod_Amo) || !new Decimal(payload.disbursmentAmt || m.DisbursmentAmt).eq(m.DisbursmentAmt)) throw new Error('Fixi Loan amounts must match registration.');
      payload = { ...payload, prodName:m.Prod_Name, productId:m.ProductId, planMode:m.PlanMode, feesOverridden:false, roundOffAmount:0 };
    } else if (payload.prodName === 'Fixi Loan') throw new Error('Invalid product change.');
    const prodId = String(payload.productId || m.ProductId || '');
    const prodName = String(payload.prodName || m.Prod_Name || '');
    const intMethod = String(payload.intrestMethod || m.IntrestMethod || 'Flat');
    const planMode = String(payload.planMode || m.PlanMode || 'Monthly');
    const prodAmo = new Decimal(payload.prodAmo || m.Prod_Amo || 0);
    const interestAmt = new Decimal(payload.interestAmt || m.InterestAmt || 0);
    const denomAmt = new Decimal(payload.denomAmount || m.DenomAmount || 0);
    const disbAmt = new Decimal(payload.disbursmentAmt || m.DisbursmentAmt || 0);
    const noOfIns = fixi ? 0 : Number(payload.noOfIns || m.NoOfInst || 1);
    const roi = new Decimal(payload.rateOfInt || m.ROI || 0);

    await conn.query(
      `INSERT INTO purchase_details (
         Branch, CenterName, Member_id, appNo, LoanId, Name, Agent_Code, Agent_Name,
         Prod_Name, Disb_Date, loan_Start_Date, Loan_Status, UserId, EntryDate, Entrytime,
         ProductID, Branch_ID, Center_ID, PlanMode, CollectorId, PaymentMode, AccountHeadCode, AccountGroupCode, UTRDetails
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sanctioned', ?, CURDATE(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        m.Branch, m.Center_Name || '', m.Member_Id, m.appNo, loanId, m.Name || '', m.Agent_Code || '', m.Agent_Name || '',
        prodName, disbIso, startIso, caller.userCode, ist.ampmTime,
        prodId, m.Branch_ID || '', m.Center_ID || '', planMode,
        String(payload.collectorId || m.CollectorId || m.Agent_Code || ''),
        String(payload.paymentModeName || 'Cash Accounts'),
        String(payload.accountHeadCode || '0'),
        String(payload.accountGroupCode || '7'),
        String(payload.utrDetails || ''),
      ]
    );

    await conn.query("UPDATE memberdetails SET mem_status = 'Sanctioned' WHERE Member_Id = ? AND appNo = ?", [m.Member_Id, m.appNo]);

    // Link any pre-disbursement Step 6 AutoPay Mandate & Pre-Debit Notifications (APP<appNo> or reserved LoanId on collision) to the permanent LoanId
    const preAppLoanId = `APP${m.appNo}`;
    const legacyPreIds = [preAppLoanId];
    if (reservedLoanId && reservedLoanId !== loanId) legacyPreIds.push(reservedLoanId);
    for (const preId of legacyPreIds) {
      await conn.query('UPDATE subcriptionreq SET LoanId = ? WHERE LoanId = ?', [loanId, preId]);
      await conn.query('UPDATE subprenotification SET LoanId = ? WHERE LoanId = ?', [loanId, preId]);
      await conn.query('UPDATE subsexecution SET LoanId = ? WHERE LoanId = ?', [loanId, preId]);
      await conn.query('UPDATE subcriptionrevoke SET loan_id = ? WHERE loan_id = ?', [loanId, preId]);
    }

    // Apply fee / bounce / round-off / product / frequency overrides from PlanPurchaseNew (if any changed before Disburse)
    if (payload.feesOverridden || Number(payload.roundOffAmount || 0) > 0) {
      await conn.query(
        `UPDATE memberdetails SET
           procesfee = ?, Documentcharge = ?, GSTAmount = ?, FormFee = ?, Collectioncharge = ?,
           BounceRate = ?, LateFeeAmount = ?, LateFeeType = ?,
           RoundOffAmount = ?, DisbursmentAmt = ?, Prod_Amo = ?, NoOfInst = ?,
           DenomAmount = ?, InterestAmt = ?, PlanMode = ?, TPDuration = ?, IsChanged = 1
         WHERE Member_Id = ? AND appNo = ?`,
        [
          new Decimal(payload.procFees ?? m.procesfee ?? 0).toFixed(2),
          new Decimal(payload.docCharge ?? m.Documentcharge ?? 0).toFixed(2),
          new Decimal(payload.gstAmount ?? m.GSTAmount ?? 0).toFixed(2),
          new Decimal(payload.gstAmount ?? m.FormFee ?? 0).toFixed(2),
          new Decimal(payload.collectionCharge ?? m.Collectioncharge ?? 0).toFixed(2),
          new Decimal(payload.bounceCharge ?? m.BounceRate ?? 0).toFixed(2),
          new Decimal(payload.bounceCharge ?? m.LateFeeAmount ?? 0).toFixed(2),
          String(payload.bounceType || m.LateFeeType || 'Flat'),
          new Decimal(payload.roundOffAmount || m.RoundOffAmount || 0).toFixed(2),
          disbAmt.toFixed(2),
          prodAmo.toFixed(2),
          noOfIns,
          denomAmt.toFixed(2),
          interestAmt.toFixed(2),
          planMode,
          planMode,
          m.Member_Id,
          m.appNo,
        ]
      );
    }

    const scheduleRows = fixi ? [] : generateLoanCardRows({
      prodAmo: prodAmo.toNumber(),
      interestAmt: interestAmt.toNumber(),
      collectionCharge: Number(payload.collectionCharge || m.Collectioncharge || 0),
      interestCharge: Number(payload.interestCharge || 0),
      denomAmount: denomAmt.toNumber(),
      rateOfInt: roi.toNumber(),
      noOfIns,
      insMode: planMode,
      intrestMethod: intMethod,
      loanStartDateIso: startIso,
    });

    for (const s of scheduleRows) {
      await conn.query(
        `INSERT INTO loancarduser (
           sNo, MemID, MemName, loan_id, Prod_Name, Prod_Amo, Princepal, Interest, Total,
           InsDate, Status, branchName, centername, Agent_code, Agent_Name, ProductID,
           Branch_ID, Center_ID, PlanMode, CollectionCharge, IntrestCharge, PricipalBegining, PricipalOutstanding
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          s.sNo, m.Member_Id, m.Name || '', loanId, prodName, prodAmo.toFixed(2), s.princepal, s.interest, s.total,
          s.insDate, m.Branch, m.Center_Name || '', m.Agent_Code || '', m.Agent_Name || '', prodId,
          m.Branch_ID || '', m.Center_ID || '', planMode, s.collectionCharge, s.intrestCharge, s.pricipalBegining, s.pricipalOutstanding,
        ]
      );
    }

    // Accounting disbursement voucher (Loan Expenses)
    const [expHead] = await conn.query(
      "SELECT account_code FROM accounts_head WHERE account_name = 'Loan Expenses' AND Branch_ID = ? LIMIT 1",
      [String(m.Branch_ID || '')]
    );
    const expCode = expHead[0]?.account_code || 0;
    const isCash = String(payload.paymentModeName || '').toLowerCase().includes('cash') || Number(payload.accountGroupCode) === 7;
    const voucherNo = await nextVoucherNo(conn, {
      partyCode: expCode,
      partyName: 'Loan Expenses',
      findIn: isCash ? 'Cash Payment' : 'Bank Payment',
      grandTotal: disbAmt.toFixed(2),
      remark: `Loan Disbursment ${loanId}`,
      branchId: m.Branch_ID || '',
    });

    if (isCash) {
      await conn.query(
        `INSERT INTO cash_payment_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID)
         VALUES (?, ?, ?, 'Loan Expenses', 'Loan Disbursment', ?, '1', ?, CURDATE(), ?)`,
        [voucherNo, disbIso, expCode, disbAmt.toFixed(2), caller.userCode, m.Branch_ID || '']
      );
    } else {
      await conn.query(
        `INSERT INTO bank_payment_voucher (voucherno, date1, bank_code, bank_name, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID)
         VALUES (?, ?, ?, ?, ?, 'Loan Expenses', 'Loan Disbursment', ?, '1', ?, CURDATE(), ?)`,
        [voucherNo, disbIso, Number(payload.accountHeadCode || 0), String(payload.accountHeadName || ''), expCode, disbAmt.toFixed(2), caller.userCode, m.Branch_ID || '']
      );
    }

    await conn.query('UPDATE purchase_details SET VoucherNos = ? WHERE LoanId = ?', [String(voucherNo), loanId]);

    return { loanId, voucherNo, scheduleCount: scheduleRows.length, message: `Record Saved Successfully. Loan id - ${loanId}` };
  });
}

async function sendDisbursementRequest({ memberId, appNo }, username) {
  const scope = await resolveCallerBranchScope(username, 'All');
  const branch = buildBranchInClause('Branch_ID', scope.branchFilterIds);
  await pool.query("UPDATE memberdetails SET DisbursementReqStatus = 'Request' WHERE Member_Id = ? AND appNo = ?" + branch.clause, [String(memberId), String(appNo), ...branch.params]);
  return 'Request Send Successfully.';
}

async function getDisbursementAccountBalance(branchId, accountCode, username) {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const targetBranch = !scope.isAdmin && !scope.allowedBranchIds.includes(String(branchId || ''))
    ? scope.allowedBranchIds[0]
    : String(branchId || '');
  if (!targetBranch || !accountCode || accountCode === '0') {
    return { balance: '0.00', absBalance: '0.00', drCr: 'Dr' };
  }
  return getAccountClosingBalance(targetBranch, accountCode);
}

module.exports = {
  getDisbursementQueue,
  getMemberForDisbursement,
  submitDisbursement,
  sendDisbursementRequest,
  getDisbursementAccountBalance,
};
