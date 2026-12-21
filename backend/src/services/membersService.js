'use strict';

const Decimal = require('decimal.js');
const { pool, withTransaction } = require('../config/db');
const { toBool } = require('../middleware/auth');
const { getHeaderClockDash, getIstNowParts, parseFlexibleDate } = require('../utils/dates');
const { nextVoucherNo, getNextAppAndFormNo, nextMemberId, nextLoanId, extractReservedLoanId, formatReservedLoanTag } = require('../utils/series');
const { calculateLoanSummary, numberToWords } = require('../utils/loanCalc');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');
const { validateRegistrationPayload } = require('../utils/regValidation');

// Complete whitelist map of tbldocuments columns for Usp_UploadDocuments actions
const DOC_FIELD_MAP = [
  { key: 'photo', label: 'Customer Photo', pathCol: 'Image_Path', statusCol: 'ImageStatus', remarkCol: 'ImageRemark', byCol: 'ImageAprovedBy', dateCol: 'ImageAppDate' },
  { key: 'thumb', label: 'Thumb / Signature', pathCol: 'ThumbSign_Path', statusCol: 'ThumbSignStatus', remarkCol: 'ThumbSignRemark', byCol: 'ThumbSignAprovedBy', dateCol: 'ThumbSignAppDate' },
  { key: 'aadhaar', label: 'Aadhaar Front', pathCol: 'Aadhaar_Path', statusCol: 'AadhaarStatus', remarkCol: 'AadhaarRemark', byCol: 'AadhaarAprovedBy', dateCol: 'AadhaarAppDate' },
  { key: 'aadhaarBack', label: 'Aadhaar Back', pathCol: 'AadhaarB_Path', statusCol: 'AadhaarBStatus', remarkCol: 'AadhaarBRemark', byCol: 'AadhaarBAprovedBy', dateCol: 'AadhaarBAppDate' },
  { key: 'pan', label: 'PAN Card', pathCol: 'PanCard_Path', statusCol: 'PanStatus', remarkCol: 'PanRemark', byCol: 'PanAprovedBy', dateCol: 'PanAppDate' },
  { key: 'mobile', label: 'Mobile No', textCol: 'MobileNo', statusCol: 'MobStatus', remarkCol: 'MobRemark', byCol: 'MobAprovedBy', dateCol: 'MobAppDate' },
  { key: 'udyam', label: 'Udyam Cert', pathCol: 'UdyamCertPath', statusCol: 'UdyamStatus', remarkCol: 'UdyamRemark', byCol: 'UdyamAprovedBy', dateCol: 'UdyamAppDate' },
  { key: 'drivLic', label: 'Driving Licence', pathCol: 'DrivLicPath', statusCol: 'DrivStatus', remarkCol: 'DrivRemark', byCol: 'DrivAprovedBy', dateCol: 'DrivAppDate' },
  { key: 'rentAgr', label: 'Rent Agreement', pathCol: 'RentAgrPath', statusCol: 'RentStatus', remarkCol: 'RentRemark', byCol: 'RentAprovedBy', dateCol: 'RentAppDate' },
  { key: 'electricity', label: 'Electricity Bill', pathCol: 'ElectPath', statusCol: 'ElectStatus', remarkCol: 'ElectRemark', byCol: 'ElectAprovedBy', dateCol: 'ElectAppDate' },
  { key: 'reference', label: 'Reference Contact', textCol: 'RefferenceName', altTextCol: 'ReffMobNo', statusCol: 'RefStatus', remarkCol: 'RefRemark', byCol: 'RefAprovedBy', dateCol: 'RefAppDate' },
  { key: 'pdcCheque', label: 'PDC Cheque', pathCol: 'PDCChequePath', statusCol: 'PDCChequeStatus', remarkCol: 'PDCChequeRemark', byCol: 'PDCChequeAprovedBy', dateCol: 'PDCChequeAppDate' },
  { key: 'otherDoc', label: 'Other Doc', pathCol: 'OtherDocPath', statusCol: 'OtherDocStatus', remarkCol: 'OtherDocRemark', byCol: 'OtherDocAprovedBy', dateCol: 'OtherDocAppDate' },
  { key: 'cheque', label: 'Cheque Copy', pathCol: 'Cheque_Path', statusCol: 'ChequeStatus', remarkCol: 'ChequeRemark', byCol: 'ChequeAprovedBy', dateCol: 'ChequeAppDate' },
  { key: 'sanction', label: 'Sanction / Stamp File', pathCol: 'SunctionFile_Path', statusCol: 'SunctionStatus', remarkCol: 'SunctionRemark', byCol: 'SunctionAprovedBy', dateCol: 'SunctionAppDate' },
  { key: 'passbook', label: 'Bank Passbook', pathCol: 'Passbook_Path', statusCol: 'PassStatus', remarkCol: 'PassRemark', byCol: 'PassAprovedBy', dateCol: 'PassAppDate' },
  { key: 'busiVisit', label: 'Business Visit Photo', pathCol: 'BusiVisit_Path', statusCol: 'BusiVisitStatus', remarkCol: 'BusiVisitRemark', byCol: 'BusiVisitAprovedBy', dateCol: 'BusiVisitAppDate' },
  { key: 'resiVisit', label: 'Residence Visit Photo', pathCol: 'ResiVisit_Path', statusCol: 'ResiVisitStatus', remarkCol: 'ResiVisitRemark', byCol: 'ResiVisitAprovedBy', dateCol: 'ResiVisitAppDate' },
  { key: 'coAppPhoto', label: 'Co-App Photo', pathCol: 'CoAppImage_Path', statusCol: 'CoAppImageStatus', remarkCol: 'CoAppImageRemark', byCol: 'CoAppImageAprovedBy', dateCol: 'CoAppImageAppDate' },
  { key: 'coAppAadhaar', label: 'Co-App Aadhaar Front', pathCol: 'CoAppAadhaar_Path', statusCol: 'CoAppAadhaarStatus', remarkCol: 'CoAppAadhaarRemark', byCol: 'CoAppAadhaarAprovedBy', dateCol: 'CoAppAadhaarAppDate' },
  { key: 'coAppAadhaarB', label: 'Co-App Aadhaar Back', pathCol: 'CoAppAadhaarB_Path', statusCol: 'CoAppAadhaarBStatus', remarkCol: 'CoAppAadhaarBRemark', byCol: 'CoAppAadhaarBAprovedBy', dateCol: 'CoAppAadhaarBAppDate' },
  { key: 'coAppPan', label: 'Co-App PAN', pathCol: 'CoAppPanCard_Path', statusCol: 'CoAppPanStatus', remarkCol: 'CoAppPanRemark', byCol: 'CoAppPanAprovedBy', dateCol: 'CoAppPanAppDate' },
  { key: 'coAppUdyam', label: 'Co-App Udyam', pathCol: 'CoAppUdyamCertPath', statusCol: 'CoAppUdyamStatus', remarkCol: 'CoAppUdyamRemark', byCol: 'CoAppUdyamAprovedBy', dateCol: 'CoAppUdyamAppDate' },
  { key: 'coAppDriv', label: 'Co-App Driving Lic', pathCol: 'CoAppDrivLicPath', statusCol: 'CoAppDrivStatus', remarkCol: 'CoAppDrivRemark', byCol: 'CoAppDrivAprovedBy', dateCol: 'CoAppDrivAppDate' },
  { key: 'coAppRent', label: 'Co-App Rent Agr', pathCol: 'CoAppRentAgrPath', statusCol: 'CoAppRentStatus', remarkCol: 'CoAppRentRemark', byCol: 'CoAppRentAprovedBy', dateCol: 'CoAppRentAppDate' },
  { key: 'coAppElect', label: 'Co-App Electricity', pathCol: 'CoAppElectPath', statusCol: 'CoAppElectStatus', remarkCol: 'CoAppElectRemark', byCol: 'CoAppElectAprovedBy', dateCol: 'CoAppElectAppDate' },
  { key: 'coAppOther', label: 'Co-App Other Doc', pathCol: 'CoAppOtherDocPath', statusCol: 'CoAppOtherDocStatus', remarkCol: 'CoAppOtherDocRemark', byCol: 'CoAppOtherDocAprovedBy', dateCol: 'CoAppOtherDocAppDate' },
  { key: 'gurPhoto', label: 'Guarantor Photo', pathCol: 'GurPhoto_Path', statusCol: 'GurPhotoStatus', remarkCol: 'GurPhotoRemark', byCol: 'GurPhotoAprovedBy', dateCol: 'GurPhotoAppDate' },
  { key: 'gurAadhaar', label: 'Guarantor Aadhaar Front', pathCol: 'GurAdhar_Path', statusCol: 'GurAdharStatus', remarkCol: 'GurAdharRemark', byCol: 'GurAdharAprovedBy', dateCol: 'GurAdharAppDate' },
  { key: 'gurAadhaarB', label: 'Guarantor Aadhaar Back', pathCol: 'GurAadhaarB_Path', statusCol: 'GurAadhaarBStatus', remarkCol: 'GurAadhaarBRemark', byCol: 'GurAadhaarBAprovedBy', dateCol: 'GurAadhaarBAppDate' },
  { key: 'gurPan', label: 'Guarantor PAN', pathCol: 'GurPan_Path', statusCol: 'GurPanStatus', remarkCol: 'GurPanRemark', byCol: 'GurPanAprovedBy', dateCol: 'GurPanAppDate' },
  { key: 'gurMob', label: 'Guarantor Mobile', textCol: 'GurMobileNo', statusCol: 'GurMobStatus', remarkCol: 'GurMobRemark', byCol: 'GurMobAprovedBy', dateCol: 'GurMobAppDate' },
  { key: 'gurUdyam', label: 'Guarantor Udyam', pathCol: 'GurUdyamCertPath', statusCol: 'GurUdyamStatus', remarkCol: 'GurUdyamRemark', byCol: 'GurUdyamAprovedBy', dateCol: 'GurUdyamAppDate' },
  { key: 'gurDriv', label: 'Guarantor Driving Lic', pathCol: 'GurDrivLicPath', statusCol: 'GurDrivStatus', remarkCol: 'GurDrivRemark', byCol: 'GurDrivAprovedBy', dateCol: 'GurDrivAppDate' },
  { key: 'gurRent', label: 'Guarantor Rent Agr', pathCol: 'GurRentAgrPath', statusCol: 'GurRentStatus', remarkCol: 'GurRentRemark', byCol: 'GurRentAprovedBy', dateCol: 'GurRentAppDate' },
  { key: 'gurElect', label: 'Guarantor Electricity', pathCol: 'GurElect_Path', statusCol: 'GurElectStatus', remarkCol: 'GurElectRemark', byCol: 'GurElectAprovedBy', dateCol: 'GurElectAppDate' },
  { key: 'gurOther', label: 'Guarantor Other Doc', pathCol: 'GurOtherDocPath', statusCol: 'GurOtherDocStatus', remarkCol: 'GurOtherDocRemark', byCol: 'GurOtherDocAprovedBy', dateCol: 'GurOtherDocAppDate' },
  { key: 'gurCheque', label: 'Guarantor Cheque', pathCol: 'GurCheque_Path', statusCol: 'GurChequeStatus', remarkCol: 'GurChequeRemark', byCol: 'GurChequeAprovedBy', dateCol: 'GurChequeAppDate' },
  { key: 'gurStamp', label: 'Guarantor Stamp', pathCol: 'GurStamp_Path', statusCol: 'GurStampStatus', remarkCol: 'GurStampRemark', byCol: 'GurStampAprovedBy', dateCol: 'GurStampAppDate' },
  { key: 'gurBank', label: 'Guarantor Bank', pathCol: 'GurBank_Path', statusCol: 'GurBankStatus', remarkCol: 'GurBankRemark', byCol: 'GurBankAprovedBy', dateCol: 'GurBankAppDate' },
  { key: 'secuCar', label: 'Security Car', pathCol: 'SecuCar_Path', statusCol: 'SecuCarStatus', remarkCol: 'SecuCarRemark', byCol: 'SecuCarAprovedBy', dateCol: 'SecuCarAppDate' },
  { key: 'secuGold', label: 'Security Gold', pathCol: 'SecuGold_Path', statusCol: 'SecuGoldStatus', remarkCol: 'SecuGoldRemark', byCol: 'SecuGoldAprovedBy', dateCol: 'SecuGoldAppDate' },
  { key: 'secuBike', label: 'Security Bike', pathCol: 'SecuBike_Path', statusCol: 'SecuBikeStatus', remarkCol: 'SecuBikeRemark', byCol: 'SecuBikeAprovedBy', dateCol: 'SecuBikeAppDate' },
];

async function getCallerUser(username) {
  const [rows] = await pool.query('SELECT * FROM user_administration WHERE username = ? LIMIT 1', [username]);
  if (!rows.length) return { userCode: '', roleId: '', groupName: '', addRecord: false, readRecord: false, modifyRecord: false, deleteRecord: false };
  const r = rows[0];
  return {
    userCode: String(r.user_code ?? ''),
    roleId: String(r.Role_Id ?? ''),
    groupName: String(r.group_name || '').trim(),
    addRecord: toBool(r.add_record),
    readRecord: toBool(r.read_record),
    modifyRecord: toBool(r.modify_record),
    deleteRecord: toBool(r.delete_record),
  };
}

async function getScopedBranches(callerOrUsername) {
  const scope = await resolveCallerBranchScope(callerOrUsername, 'All', { defaultToFirst: false });
  return scope.branches;
}

async function getLookups(username) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const caller = scope.caller;
  const branches = scope.branches;
  const centerFilter = buildBranchInClause('Branch_ID', scope.isAdmin ? null : scope.allowedBranchIds);
  const [centers] = await pool.query(
    `SELECT Branch_ID, Center_code, Center_Name, Meettime FROM center_master WHERE 1=1${centerFilter.clause} ORDER BY Center_Name`,
    centerFilter.params
  );
  const [loanTypes] = await pool.query('SELECT Tid, Code, LoanType FROM loantype ORDER BY Tid');
  const [planTypes] = await pool.query('SELECT Lid, LoanType FROM tbl_loantypemaster ORDER BY Lid');
  const [products] = await pool.query(
    "SELECT ProductID, Prod_Name, LoanPlanType, MinLoanAmount, MaxLoanAmount, LateFeesType, LateFee, GranceDay, LoanProcessingFee, Documentationcharge, LegalCharge, CollectionCharge, IntrestMethod, InsuranceAmt, Bouncingcharge, MonitoniumMonth, MonitoniumWeek, MonitoniumDay, Intrest_Rate, IFNULL(ProductStatus,'On') AS ProductStatus FROM product_master WHERE IFNULL(ProductStatus,'On')='On' ORDER BY SNo"
  );
  const [intRates] = await pool.query('SELECT ProductID, AnnualIntrestPer, CollectionPer, TotalIntrestPer FROM tbl_loanintrestrates ORDER BY EntryId');
  const [feeRates] = await pool.query('SELECT EntryId, ProductID, LoanProcFeesPer, GSTPer, (LoanProcFeesPer + DocChargePer) AS TotalProcFeesWithGSTPer, DocChargePer FROM tbl_loanfeesrates ORDER BY EntryId');
  const [dealers] = await pool.query(
    "SELECT Pk_Id, MemName, Address, ContactNo, CONCAT(MemName, '[Mob No-', IFNULL(ContactNo,''), ']') AS Val FROM tbldealerdetails WHERE MemName IS NOT NULL AND IFNULL(ApproveStatus,'Pending')='Approved' ORDER BY MemName"
  );
  const [agents] = await pool.query("SELECT FO_ID, Name, Branch, CONCAT(FO_ID, '; ', Name) AS FO_ID_Name FROM agent_master ORDER BY Name");
  const [states] = await pool.query('SELECT StateId, statename FROM tblstatemaster ORDER BY statename');
  const [relations] = await pool.query('SELECT Relation, RelationCode FROM relation_master ORDER BY Relation');
  const [purposes] = await pool.query('SELECT Purpose FROM purpose_master ORDER BY Purpose');
  const [identities] = await pool.query('SELECT Identity_Pr FROM identity_master ORDER BY Identity_Pr');
  const [designations] = await pool.query('SELECT DesRank, Position FROM designation_master ORDER BY DesRank');
  const [bankGroups] = await pool.query(
    "SELECT group_name, group_code FROM accounts_group WHERE group_name IN ('Bank Accounts','Cash Accounts') ORDER BY group_name"
  );
  const [npciBanks] = await pool.query('SELECT BCode, BankName FROM tbl_bankmasternpci ORDER BY BankName');
  const [regFee] = await pool.query('SELECT RegFees FROM memregfee_master LIMIT 1');
  const [backDateBranches] = await pool.query('SELECT Branch_code FROM backdatebranches WHERE IFNULL(IsEnable, 1) = 1');
  const [loanProducts] = await pool.query(
    'SELECT EntryId, ProductType, ProductID, Prod_Name, MinLoanAmount, MaxLoanAmount, LessThan500LateFees, MoreThan500LateFees, LateFeesPer, GraceDay, InsuranceFees, LegalCharge, ForeCloser, IntrestMethod, IFNULL(IsActive, 1) AS IsActive FROM loanproduct_master WHERE IFNULL(IsActive, 1) = 1 ORDER BY EntryId'
  );
  const [clientTypes] = await pool.query('SELECT Id, Cienttype FROM tbl_clienttype ORDER BY Id');
  const [preRegisteredCustomers] = await pool.query(
    "SELECT DISTINCT MemberId, CONCAT(MemberId, ' : ', IFNULL(Name, '')) AS label, Name, MobileNo, EmailId, FatherName, MotherName, Address, Pincode, LoanAmount, LoanTypeId, PlanTypeId FROM tbl_customerregistration WHERE IFNULL(IsActive, 1) = 1 AND IFNULL(MemberId, '') <> '' ORDER BY Id DESC LIMIT 300"
  );
  const [guarantorMembers] = await pool.query(
    "SELECT Member_Id, CONCAT(Member_Id, ':', IFNULL(MAX(Name), '')) AS memberdetail FROM memberdetails WHERE IFNULL(Member_Id, '') <> '' GROUP BY Member_Id ORDER BY MAX(ID) DESC"
  );

  return {
    serverTime: getHeaderClockDash(new Date()),
    rights: caller,
    branches,
    centers,
    loanTypes,
    planTypes,
    products,
    loanProducts,
    intRates,
    feeRates,
    dealers,
    agents,
    states,
    relations,
    purposes,
    identities,
    designations,
    bankGroups,
    npciBanks,
    clientTypes,
    preRegisteredCustomers,
    guarantorMembers,
    backDateBranchCodes: backDateBranches.map((b) => String(b.Branch_code)),
    defaultRegFee: regFee[0]?.RegFees || '0.00',
  };
}

async function getDistrictsByState(stateId) {
  const [rows] = await pool.query('SELECT Id, DistrictName FROM tbl_district WHERE StateId = ? ORDER BY DistrictName', [String(stateId)]);
  return rows;
}

const pincodeCache = new Map();
async function getPostOfficesByPincode(pincode) {
  const pin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
  if (pin.length !== 6) return [];
  if (pincodeCache.has(pin)) return pincodeCache.get(pin);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: ctrl.signal });
    const json = await res.json();
    const list = Array.isArray(json) && json[0]?.PostOffice
      ? json[0].PostOffice.map((po) => po.Name).filter(Boolean)
      : [];
    pincodeCache.set(pin, list);
    return list;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function getAccountHeadsByGroup(groupCode, branchId = '', username = '') {
  const bid = String(branchId || '').trim();
  if (username) {
    const scope = await resolveCallerBranchScope(username, bid || 'All', { defaultToFirst: false });
    if (!scope.isAdmin) {
      if (bid && bid.toLowerCase() !== 'all') {
        if (!scope.allowedBranchIds.includes(bid)) return [];
        const [rows] = await pool.query(
          'SELECT account_code, account_name FROM accounts_head WHERE group_code = ? AND Branch_ID = ? ORDER BY account_name',
          [Number(groupCode), bid]
        );
        return rows;
      }
      const bClause = buildBranchInClause('Branch_ID', scope.allowedBranchIds);
      const [rows] = await pool.query(
        `SELECT MIN(account_code) AS account_code, account_name FROM accounts_head WHERE group_code = ?${bClause.clause} GROUP BY account_name ORDER BY account_name`,
        [Number(groupCode), ...bClause.params]
      );
      return rows;
    }
  }
  if (bid && bid.toLowerCase() !== 'all') {
    const [rows] = await pool.query(
      'SELECT account_code, account_name FROM accounts_head WHERE group_code = ? AND Branch_ID = ? ORDER BY account_name',
      [Number(groupCode), bid]
    );
    return rows;
  }
  const [rows] = await pool.query(
    'SELECT MIN(account_code) AS account_code, account_name FROM accounts_head WHERE group_code = ? GROUP BY account_name ORDER BY account_name',
    [Number(groupCode)]
  );
  return rows;
}

// ---------- 1. Customer Quick Registration (Customerregistration.aspx) ----------
async function listCustomerReg() {
  const [rows] = await pool.query(
    `SELECT a.*, b.LoanType, c.Prod_Name
     FROM tbl_customerregistration a
     LEFT JOIN tbl_loantypemaster b ON CAST(b.Lid AS CHAR) COLLATE utf8mb4_general_ci = a.LoanTypeId COLLATE utf8mb4_general_ci
     LEFT JOIN product_master c ON c.ProductID COLLATE utf8mb4_general_ci = a.PlanTypeId COLLATE utf8mb4_general_ci
     ORDER BY a.Id DESC LIMIT 200`
  );
  return rows;
}

async function saveCustomerReg(payload, username) {
  const caller = await getCallerUser(username);
  return withTransaction(async (conn) => {
    if (payload.memberId) {
      await conn.query(
        `UPDATE tbl_customerregistration
         SET LoanTypeId = ?, PlanTypeId = ?, Name = ?, MobileNo = ?, EmailId = ?, FatherName = ?, MotherName = ?, Address = ?, Pincode = ?, LoanAmount = ?
         WHERE MemberId = ?`,
        [
          payload.loanTypeId, payload.planTypeId, payload.name, payload.mobileNo, payload.emailId,
          payload.fatherName, payload.motherName, payload.address, payload.pincode,
          new Decimal(payload.loanAmount || 0).toFixed(2), payload.memberId,
        ]
      );
      return 'Record Saved Successfully !';
    }

    const [maxRows] = await conn.query('SELECT IFNULL(MAX(Id), 0) + 1 AS nextId FROM tbl_customerregistration FOR UPDATE');
    const nextId = Number(maxRows[0].nextId);
    const memberId = `Mem${nextId}`;
    const regFeeAmt = new Decimal(payload.regFees || 0).toFixed(2);

    const [ahRows] = await conn.query(
      "SELECT account_code FROM accounts_head WHERE account_name = 'Customer Registration Fee' AND Branch_ID = ? LIMIT 1",
      [String(payload.branchId || '')]
    );
    const partyCode = ahRows[0]?.account_code || 0;

    const isCash = String(payload.paymentModeName || '').toLowerCase().includes('cash');
    const voucherNo = await nextVoucherNo(conn, {
      partyCode,
      partyName: 'Customer Registration Fee',
      findIn: isCash ? 'Cash Recipt' : 'Bank Receipt',
      grandTotal: regFeeAmt,
      remark: 'Customer Registration Fee',
      branchId: payload.branchId || '',
    });

    if (isCash) {
      await conn.query(
        `INSERT INTO cash_receipt_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID)
         VALUES (?, CURDATE(), ?, 'Customer Registration Fee', 'Customer Registration Fee', ?, '1', ?, CURDATE(), ?)`,
        [voucherNo, partyCode, regFeeAmt, caller.userCode, payload.branchId || '']
      );
    } else {
      await conn.query(
        `INSERT INTO bank_receipt_voucher (voucherno, date1, bank_code, bank_name, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID)
         VALUES (?, CURDATE(), ?, ?, ?, 'Customer Registration Fee', 'Customer Registration Fee', ?, '1', ?, CURDATE(), ?)`,
        [voucherNo, Number(payload.bankCode || 0), String(payload.bankName || ''), partyCode, regFeeAmt, caller.userCode, payload.branchId || '']
      );
    }

    await conn.query(
      `INSERT INTO tbl_customerregistration
       (Id, MemberId, LoanTypeId, PlanTypeId, Name, MobileNo, EmailId, FatherName, MotherName, Address, Pincode, LoanAmount, EntryDate, IsActive, RegFees, bank_code, bank_name, VoucherNos, Branch, Branch_ID, EntryBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), 1, ?, ?, ?, ?, ?, ?, ?)`,
      [
        nextId, memberId, payload.loanTypeId, payload.planTypeId, payload.name, payload.mobileNo,
        payload.emailId, payload.fatherName, payload.motherName, payload.address, payload.pincode,
        new Decimal(payload.loanAmount || 0).toFixed(2), regFeeAmt, Number(payload.bankCode || 0),
        String(payload.bankName || ''), String(voucherNo), payload.branchName || '', payload.branchId || '', caller.userCode,
      ]
    );
    return 'Record Saved Successfully !';
  });
}

async function deleteCustomerReg(memberId) {
  await pool.query('DELETE FROM tbl_customerregistration WHERE MemberId = ?', [String(memberId)]);
  return 'Record Deleted Successfully !';
}

// ---------- 2. Form Registration (FormMemRegist.aspx) ----------
async function listFormMembers(branchId = 'All') {
  let sql = 'SELECT * FROM tblmemberform WHERE 1=1';
  const params = [];
  if (branchId && branchId !== 'All') {
    sql += ' AND Branch_Id = ?';
    params.push(String(branchId));
  }
  sql += ' ORDER BY Pk_Id DESC LIMIT 300';
  const [rows] = await pool.query(sql, params);
  const totalFee = rows.reduce((acc, r) => acc.plus(new Decimal(r.FormFee || 0)), new Decimal(0)).toFixed(2);
  return { rows, totalFee };
}

async function saveFormMember(payload) {
  if (!payload.branchId || payload.branchId === '-1') throw new Error('Please select branch ..  !');
  if (payload.pkId) {
    await pool.query(
      'UPDATE tblmemberform SET Branch_Id = ?, BranchName = ?, MemName = ?, FatherName = ?, ContactNo = ?, Address = ?, FormFee = ? WHERE Pk_Id = ?',
      [payload.branchId, payload.branchName, payload.memName, payload.fatherName, payload.contactNo, payload.address, new Decimal(payload.formFee || 0).toFixed(2), Number(payload.pkId)]
    );
    return 'Member details Update successfully';
  }
  await pool.query(
    'INSERT INTO tblmemberform (MemName, FatherName, Address, ContactNo, EntryDate, FormFee, Branch_Id, BranchName) VALUES (?, ?, ?, ?, NOW(3), ?, ?, ?)',
    [payload.memName, payload.fatherName, payload.address, payload.contactNo, new Decimal(payload.formFee || 0).toFixed(2), payload.branchId, payload.branchName]
  );
  return 'Form submitted successfully !';
}

async function deleteFormMember(pkId) {
  await pool.query('DELETE FROM tblmemberform WHERE Pk_Id = ?', [Number(pkId)]);
  return 'Deleted Successfully';
}

// ---------- 3. Full Member & Loan Registration + Edit ----------
function strClip(val, maxLen) {
  const s = String(val ?? '').trim();
  return maxLen && s.length > maxLen ? s.slice(0, maxLen) : s;
}

async function listRegistrations(username, { searchDate = '', memberId = '' } = {}) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const recentBranchClause = buildBranchInClause('m.Branch_ID', scope.isAdmin ? null : scope.allowedBranchIds);
  const conds = [`1=1${recentBranchClause.clause}`];
  const params = [...recentBranchClause.params];

  const cleanDate = String(searchDate || '').trim();
  const cleanMem = String(memberId || '').trim();

  if (cleanDate) {
    const parsed = parseFlexibleDate(cleanDate);
    if (!parsed) return [];
    conds.push('m.regDate = ?');
    params.push(parsed.isoDate);
  }
  if (cleanMem) {
    conds.push(
      `(UPPER(m.Member_Id) LIKE UPPER(?) OR m.appNo = ? OR UPPER(m.Name) LIKE UPPER(?)
        OR UPPER(IFNULL(m.RemarkNew, '')) LIKE UPPER(?)
        OR EXISTS (SELECT 1 FROM purchase_details p WHERE p.Member_id = m.Member_Id AND p.appNo = m.appNo AND UPPER(p.LoanId) LIKE UPPER(?)))`
    );
    params.push(`%${cleanMem}%`, cleanMem, `%${cleanMem}%`, `%[LOANID:%${cleanMem}%`, `%${cleanMem}%`);
  }
  if (!cleanDate && !cleanMem) {
    const todayIst = getIstNowParts(new Date()).isoDate;
    conds.push('m.regDate = ?');
    params.push(todayIst);
  }

  const sql = `SELECT m.ID, m.Member_Id,
                      COALESCE(
                        (SELECT p.LoanId FROM purchase_details p
                         WHERE p.Member_id = m.Member_Id AND p.appNo = m.appNo
                         ORDER BY p.entryid DESC LIMIT 1),
                        CASE
                          WHEN m.RemarkNew REGEXP '^\\\\[LOANID:PRD[0-9]+\\\\]' THEN SUBSTRING_INDEX(SUBSTRING(m.RemarkNew, 9), ']', 1)
                          ELSE NULL
                        END
                      ) AS LoanId,
                      m.appNo, m.FormNo,
                      m.Name, m.f_name, m.mobile, m.AdharNo, m.Branch, m.Branch_ID, m.Center_Name,
                      m.Agent_Code, m.Agent_Name, m.Prod_Name, m.Prod_Amo,
                      DATE_FORMAT(m.regDate, '%d-%m-%Y') AS regDateFmt,
                      DATE_FORMAT(m.regDate, '%d-%b-%Y') AS regDate,
                      m.mem_status, m.ApproveStatus
               FROM memberdetails m
               WHERE ${conds.join(' AND ')}
               ORDER BY m.ID DESC
               LIMIT 200`;
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function getRegistrationInit(username, { memberId = '', appNo = '' } = {}) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const lookups = await getLookups(username);
  const seq = await withTransaction(async (conn) => ({
    ...(await getNextAppAndFormNo(conn)),
    nextMemberId: await nextMemberId(conn),
    nextLoanId: await nextLoanId(conn),
  }));

  const recent = await listRegistrations(username);

  let record = null;
  let familyMembers = [];
  let yearlyIncomes = [];
  let guarantors = [];
  let coApplicants = [];
  let businessAccounts = [];
  let financialInstitutes = [];
  let documents = null;

  if (appNo || memberId) {
    let q = 'SELECT * FROM memberdetails WHERE ';
    const p = [];
    if (appNo) {
      q += 'appNo = ?';
      p.push(String(appNo));
    } else {
      q += 'Member_Id = ?';
      p.push(String(memberId));
    }
    q += ' ORDER BY ID DESC LIMIT 1';
    const [mRows] = await pool.query(q, p);
    if (mRows.length) {
      const m = mRows[0];
      const [pdLoanRows] = await pool.query(
        'SELECT LoanId FROM purchase_details WHERE appNo = ? ORDER BY entryid DESC LIMIT 1',
        [String(m.appNo || '')]
      );
      const resolvedRecordLoanId = pdLoanRows[0]?.LoanId || extractReservedLoanId(m.RemarkNew) || '';
      record = { ...m, LoanId: resolvedRecordLoanId, Photo: m.Photo ? true : false };
      const targetApp = String(m.appNo || '');
      const targetMem = String(m.Member_Id || '');
      const [
        [famRows],
        [yrRows],
        [gurRows],
        [coRows],
        [baRows],
        [fiRows],
        [docRows],
      ] = await Promise.all([
        pool.query('SELECT * FROM tbl_familymember WHERE AppId = ? ORDER BY Id', [targetApp]),
        pool.query('SELECT * FROM tbl_yearlyincome WHERE AppId = ? ORDER BY Id', [targetApp]),
        pool.query('SELECT * FROM tbl_guranterdetail WHERE AppId = ? ORDER BY Id', [targetApp]),
        pool.query('SELECT * FROM tbl_coapplicantdetail WHERE AppId = ? ORDER BY Id', [targetApp]),
        pool.query('SELECT * FROM tbl_businessaccount WHERE AppId = ? ORDER BY Id', [targetApp]),
        pool.query('SELECT * FROM tbl_financialinstitute WHERE AppId = ? ORDER BY Id', [targetApp]),
        pool.query('SELECT * FROM tbldocuments WHERE Member_Id = ? AND AppNo = ? LIMIT 1', [targetMem, targetApp]),
      ]);
      familyMembers = famRows;
      yearlyIncomes = yrRows;
      guarantors = gurRows;
      coApplicants = coRows;
      businessAccounts = baRows;
      financialInstitutes = fiRows;
      documents = docRows[0] || null;
    }
  }

  return {
    ...lookups,
    ...seq,
    recent,
    record,
    familyMembers,
    yearlyIncomes,
    guarantors,
    coApplicants,
    businessAccounts,
    financialInstitutes,
    documents,
  };
}

async function searchMemberAutocomplete(prefix, username) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const branchClause = buildBranchInClause('Branch_ID', scope.isAdmin ? null : scope.allowedBranchIds);
  const sql = `SELECT Member_Id, MAX(Name) AS Name, COALESCE(NULLIF(CAST(MAX(CASE WHEN IFNULL(appNo, '') REGEXP '^[0-9]+$' THEN CAST(appNo AS UNSIGNED) ELSE 0 END) AS CHAR), '0'), MAX(appNo)) AS appNo, MAX(mobile) AS mobile, MAX(AdharNo) AS AdharNo FROM memberdetails WHERE (Member_Id LIKE ? OR Name LIKE ? OR appNo LIKE ? OR mobile LIKE ? OR AdharNo LIKE ?)${branchClause.clause} GROUP BY Member_Id ORDER BY MAX(ID) DESC LIMIT 15`;
  const [rows] = await pool.query(sql, [`%${prefix}%`, `%${prefix}%`, `%${prefix}%`, `%${prefix}%`, `%${prefix}%`, ...branchClause.params]);
  return rows;
}

async function checkExistingMemberLoan(memberId) {
  const [mRows] = await pool.query('SELECT * FROM memberdetails WHERE Member_Id = ? ORDER BY ID DESC LIMIT 1', [String(memberId)]);
  const [activeLoans] = await pool.query(
    `SELECT pd.LoanId, pd.Prod_Name, pd.Disb_Date, pd.Loan_Status
     FROM purchase_details pd
     LEFT JOIN loancarduser lcu ON lcu.loan_id COLLATE utf8mb4_general_ci = pd.LoanId COLLATE utf8mb4_general_ci
     WHERE pd.Member_id = ?
       AND IFNULL(pd.Loan_Status, '') = 'Sanctioned'
       AND pd.LoanId NOT IN (SELECT DISTINCT loan_id FROM client_settled)
     GROUP BY pd.LoanId, pd.Prod_Name, pd.Disb_Date, pd.Loan_Status
     HAVING COUNT(CASE WHEN lcu.Status = 'Unpaid' THEN 1 END) > 0`,
    [String(memberId)]
  );
  return {
    member: mRows[0] ? { ...mRows[0], Photo: undefined } : null,
    activeLoans,
  };
}

async function checkAadhaarNumber(adharNo) {
  const clean = String(adharNo || '').trim();
  if (!clean) throw new Error('Enter Aadhaar number first.');
  const [activeRows] = await pool.query(
    `SELECT COUNT(1) AS cnt
     FROM memberdetails MD
     INNER JOIN purchase_details PD ON PD.appNo COLLATE utf8mb4_general_ci = MD.appNo COLLATE utf8mb4_general_ci
     INNER JOIN loancarduser LCU ON LCU.loan_id COLLATE utf8mb4_general_ci = PD.LoanId COLLATE utf8mb4_general_ci
     WHERE (MD.AdharNo = ? OR MD.identitty_no = ?)
       AND IFNULL(PD.Loan_Status, '') = 'Sanctioned'
       AND PD.LoanId NOT IN (SELECT DISTINCT loan_id FROM client_settled)
       AND LCU.Status = 'Unpaid'`,
    [clean, clean]
  );
  const activeCount = Number(activeRows[0]?.cnt || 0);
  const [existingMatches] = await pool.query(
    `SELECT MD.Branch, MD.Center_Name, MD.Name, MD.f_name, MD.gender, MD.Address, MD.Member_Id, MD.appNo
     FROM memberdetails MD
     WHERE MD.AdharNo = ?
       AND NOT EXISTS (
         SELECT 1 FROM purchase_details PD
         WHERE PD.appNo COLLATE utf8mb4_general_ci = MD.appNo COLLATE utf8mb4_general_ci
           AND (IFNULL(PD.Loan_Status, '') = 'Settled' OR PD.LoanId IN (SELECT DISTINCT loan_id FROM client_settled))
       )
     ORDER BY MD.ID DESC LIMIT 20`,
    [clean]
  );
  return {
    hasActiveUnpaidLoan: activeCount > 0,
    activeCount,
    existingMatches,
  };
}

async function getCustomerPrefill(queryOrId) {
  const opts = typeof queryOrId === 'object' && queryOrId !== null
    ? queryOrId
    : { id: queryOrId };
  const cleanId = String(opts.id || '').trim();
  const cleanMob = String(opts.mobile || '').replace(/\D/g, '').trim();
  const cleanAadhaar = String(opts.adharNo || '').replace(/\D/g, '').trim();

  const emptyResult = {
    source: null,
    customer: null,
    member: null,
    previousLoans: [],
    latestGuarantor: null,
    familyMembers: [],
    yearlyIncomes: [],
    guarantors: [],
    coApplicants: [],
    businessAccounts: [],
    financialInstitutes: [],
  };

  if ((!cleanId || cleanId === '0') && !cleanMob && !cleanAadhaar) {
    return emptyResult;
  }

  let memRows = [];
  let custRows = [];

  if (cleanId && cleanId !== '0') {
    [custRows] = await pool.query('SELECT * FROM tbl_customerregistration WHERE MemberId = ? LIMIT 1', [cleanId]);
    [memRows] = await pool.query(
      `SELECT *, DATE_FORMAT(Mdob, '%Y-%m-%d') AS MdobIso
       FROM memberdetails WHERE Member_Id = ? ORDER BY ID DESC LIMIT 1`,
      [cleanId]
    );
  } else if (cleanMob) {
    [memRows] = await pool.query(
      `SELECT *, DATE_FORMAT(Mdob, '%Y-%m-%d') AS MdobIso
       FROM memberdetails
       WHERE TRIM(IFNULL(mobile, '')) = ? OR TRIM(IFNULL(AltMobile, '')) = ?
       ORDER BY ID DESC LIMIT 1`,
      [cleanMob, cleanMob]
    );
    const resolvedId = memRows[0]?.Member_Id || '';
    if (resolvedId) {
      [custRows] = await pool.query('SELECT * FROM tbl_customerregistration WHERE MemberId = ? LIMIT 1', [resolvedId]);
    } else {
      [custRows] = await pool.query(
        "SELECT * FROM tbl_customerregistration WHERE TRIM(IFNULL(MobileNo, '')) = ? ORDER BY Id DESC LIMIT 1",
        [cleanMob]
      );
      if (custRows[0]?.MemberId) {
        [memRows] = await pool.query(
          `SELECT *, DATE_FORMAT(Mdob, '%Y-%m-%d') AS MdobIso
           FROM memberdetails WHERE Member_Id = ? ORDER BY ID DESC LIMIT 1`,
          [custRows[0].MemberId]
        );
      }
    }
  } else if (cleanAadhaar) {
    [memRows] = await pool.query(
      `SELECT *, DATE_FORMAT(Mdob, '%Y-%m-%d') AS MdobIso
       FROM memberdetails
       WHERE TRIM(IFNULL(AdharNo, '')) = ? OR TRIM(IFNULL(identitty_no, '')) = ?
       ORDER BY ID DESC LIMIT 1`,
      [cleanAadhaar, cleanAadhaar]
    );
    if (memRows[0]?.Member_Id) {
      [custRows] = await pool.query('SELECT * FROM tbl_customerregistration WHERE MemberId = ? LIMIT 1', [memRows[0].Member_Id]);
    }
  }

  if (!memRows.length && !custRows.length) {
    return emptyResult;
  }

  const resolvedMemberId = memRows[0]?.Member_Id || custRows[0]?.MemberId || cleanId;
  const resolvedAppNo = memRows[0]?.appNo ? String(memRows[0].appNo) : '';

  // Active Loans ONLY (never Settled/Closed loans)
  const [prevLoans] = resolvedMemberId
    ? await pool.query(
        `SELECT pd.LoanId, pd.Prod_Name, DATE_FORMAT(pd.Disb_Date, '%d-%b-%Y') AS DisbDate, pd.Loan_Status,
                IFNULL(SUM(CASE WHEN lcu.Status = 'Unpaid' THEN GREATEST(COALESCE(lcu.Total, 0) - COALESCE(lcu.paid, 0), 0) ELSE 0 END), 0) AS DueAmount,
                COUNT(CASE WHEN lcu.Status = 'Unpaid' THEN 1 END) AS UnpaidEmis
         FROM purchase_details pd
         LEFT JOIN loancarduser lcu ON lcu.loan_id COLLATE utf8mb4_general_ci = pd.LoanId COLLATE utf8mb4_general_ci
         WHERE pd.Member_id = ?
           AND IFNULL(pd.Loan_Status, '') = 'Sanctioned'
           AND pd.LoanId NOT IN (SELECT DISTINCT loan_id FROM client_settled)
         GROUP BY pd.LoanId, pd.Prod_Name, pd.Disb_Date, pd.Loan_Status
         HAVING UnpaidEmis > 0
         ORDER BY pd.Disb_Date DESC, pd.LoanId DESC`,
        [resolvedMemberId]
      )
    : [[]];

  const [gurRows] = resolvedMemberId
    ? await pool.query('SELECT * FROM tbl_guranterdetail WHERE MemberId = ? ORDER BY Id DESC LIMIT 1', [resolvedMemberId])
    : [[]];

  let familyMembers = [];
  let yearlyIncomes = [];
  let guarantors = [];
  let coApplicants = [];
  let businessAccounts = [];
  let financialInstitutes = [];

  if (resolvedAppNo) {
    const [
      [famRows],
      [yrRows],
      [appGurRows],
      [coRows],
      [baRows],
      [fiRows],
    ] = await Promise.all([
      pool.query('SELECT * FROM tbl_familymember WHERE AppId = ? ORDER BY Id', [resolvedAppNo]),
      pool.query('SELECT * FROM tbl_yearlyincome WHERE AppId = ? ORDER BY Id', [resolvedAppNo]),
      pool.query('SELECT * FROM tbl_guranterdetail WHERE AppId = ? ORDER BY Id', [resolvedAppNo]),
      pool.query('SELECT * FROM tbl_coapplicantdetail WHERE AppId = ? ORDER BY Id', [resolvedAppNo]),
      pool.query('SELECT * FROM tbl_businessaccount WHERE AppId = ? ORDER BY Id', [resolvedAppNo]),
      pool.query('SELECT * FROM tbl_financialinstitute WHERE AppId = ? ORDER BY Id', [resolvedAppNo]),
    ]);
    familyMembers = famRows;
    yearlyIncomes = yrRows;
    guarantors = appGurRows;
    coApplicants = coRows;
    businessAccounts = baRows;
    financialInstitutes = fiRows;
  }

  return {
    source: custRows.length ? 'customer_reg' : (memRows.length ? 'member' : null),
    customer: custRows[0] || null,
    member: memRows[0] ? { ...memRows[0], Photo: undefined } : null,
    previousLoans: prevLoans,
    latestGuarantor: gurRows[0] || null,
    familyMembers,
    yearlyIncomes,
    guarantors,
    coApplicants,
    businessAccounts,
    financialInstitutes,
  };
}

async function validateWallstreetKyc(type, body = {}) {
  const endpointMap = {
    aadhaar: 'http://api.wallstreetfincap.com/api/Services/api/Aadharvalidate',
    pan: 'http://api.wallstreetfincap.com/api/Services/api/PanValidate',
    cibil: 'http://api.wallstreetfincap.com/api/Services/api/GetCivilScore',
  };
  const url = endpointMap[type];
  if (!url) throw new Error('Invalid KYC verification type.');

  const payload = type === 'cibil'
    ? { name: String(body.name || ''), mobile: String(body.mobile || ''), inquiry_purpose: String(body.inquiryPurpose || body.inquiry_purpose || '00') }
    : { id_number: String(body.idNumber || body.id_number || '') };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* plain text response */ }
    return { statusCode: res.status, data, upstreamReachable: true };
  } catch (err) {
    return {
      statusCode: 503,
      upstreamReachable: false,
      message: err.name === 'AbortError' ? 'KYC provider timed out after 5s' : err.message,
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function deleteMemberRegistration(memberId, appNo) {
  return withTransaction(async (conn) => {
    const [used] = await conn.query(
      'SELECT COUNT(1) AS cnt FROM purchase_details WHERE Member_id = ? AND appNo = ?',
      [String(memberId), String(appNo)]
    );
    if (Number(used[0]?.cnt || 0) > 0) {
      return { ok: false, message: 'Record cannot be Deleted..Entry exists in secondary Record !' };
    }
    const preAppLoanId = `APP${appNo}`;
    const [liveMandates] = await conn.query(
      "SELECT COUNT(1) AS cnt FROM subcriptionreq WHERE LoanId = ? AND LOWER(IFNULL(Status, '')) = 'live'",
      [preAppLoanId]
    );
    if (Number(liveMandates[0]?.cnt || 0) > 0) {
      return { ok: false, message: 'Cannot delete application with an active LIVE AutoPay Mandate.' };
    }
    await conn.query('DELETE FROM subcriptionreq WHERE LoanId = ?', [preAppLoanId]);
    await conn.query('DELETE FROM subprenotification WHERE LoanId = ?', [preAppLoanId]);
    await conn.query('DELETE FROM memberdetails WHERE Member_Id = ? AND appNo = ?', [String(memberId), String(appNo)]);
    await conn.query('DELETE FROM tbldocuments WHERE Member_Id = ? AND AppNo = ?', [String(memberId), String(appNo)]);
    await conn.query('DELETE FROM tbl_familymember WHERE AppId = ?', [String(appNo)]);
    await conn.query('DELETE FROM tbl_yearlyincome WHERE AppId = ?', [String(appNo)]);
    await conn.query('DELETE FROM tbl_guranterdetail WHERE AppId = ?', [String(appNo)]);
    await conn.query('DELETE FROM tbl_coapplicantdetail WHERE AppId = ?', [String(appNo)]);
    await conn.query('DELETE FROM tbl_businessaccount WHERE AppId = ?', [String(appNo)]);
    await conn.query('DELETE FROM tbl_financialinstitute WHERE AppId = ?', [String(appNo)]);
    return { ok: true, message: 'Record Deleted Successfully !' };
  });
}

async function syncRegistrationChildTables(conn, { memberId, appNo, payload, istIsoDate }) {
  // Older clients may omit office names; keep previously saved values.
  const present = strClip(payload.presentPostOffice, 150) || null;
  const permanent = payload.sameAsPresent ? present : strClip(payload.permanentPostOffice, 150) || null;
  if (present || permanent) {
    await conn.query(
      'UPDATE memberdetails SET PresentPostOffice=COALESCE(?,PresentPostOffice), PermanentPostOffice=COALESCE(?,PermanentPostOffice) WHERE Member_Id=? AND appNo=?',
      [present, permanent, memberId, appNo]
    );
  }
  // 1. tbl_familymember
  if (Array.isArray(payload.familyMembers)) {
    await conn.query('DELETE FROM tbl_familymember WHERE AppId = ?', [appNo]);
    for (const f of payload.familyMembers) {
      if (!f.familyName && !f.FamilyName) continue;
      await conn.query(
        `INSERT INTO tbl_familymember
         (MemberId, FamilyName, FamilyRelation, FamilyAge, FamilyMobileNo, FamilyAddress, FamilyOccupation, AppId, Pincode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          memberId,
          strClip(f.familyName ?? f.FamilyName, 50),
          strClip(f.familyRelation ?? f.FamilyRelation, 50),
          strClip(f.familyAge ?? f.FamilyAge, 50),
          String(f.familyMobileNo ?? f.FamilyMobileNo ?? ''),
          strClip(f.familyAddress ?? f.FamilyAddress, 500),
          strClip(f.familyOccupation ?? f.FamilyOccupation, 100),
          appNo,
          strClip(f.pincode ?? f.Pincode, 6),
        ]
      );
    }
  }

  // 2. tbl_yearlyincome
  if (Array.isArray(payload.yearlyIncomes)) {
    await conn.query('DELETE FROM tbl_yearlyincome WHERE AppId = ?', [appNo]);
    for (const y of payload.yearlyIncomes) {
      if (!y.yearly && !y.Yearly && !y.grossSales && !y.GrossSales) continue;
      await conn.query(
        `INSERT INTO tbl_yearlyincome (MemberId, Yearly, GrossSales, NetSales, EntryDate, AppId)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          memberId,
          strClip(y.yearly ?? y.Yearly, 50),
          new Decimal(y.grossSales ?? y.GrossSales ?? 0).toFixed(2),
          new Decimal(y.netSales ?? y.NetSales ?? 0).toFixed(2),
          istIsoDate,
          appNo,
        ]
      );
    }
  }

  // 3. tbl_guranterdetail
  const guarList = Array.isArray(payload.guarantors) && payload.guarantors.length
    ? payload.guarantors
    : (payload.nomName || payload.guarMobile || payload.gurAadharNo
      ? [{
          guranterName: payload.nomName,
          guranterRelation: payload.relation,
          guranterDOB: payload.nomDob,
          guranterAge: payload.nomAge,
          guranterMobileNo: payload.guarMobile,
          guranterAddress: payload.guarAddress,
          guranterAdharNo: payload.gurAadharNo,
          guranterPanNo: payload.gurPanNo,
          guranterUdhyamGst: payload.gurUdhyamNo,
          guranterDrivingLicence: payload.gurDrivLicNo,
          guranterHouseTaxBill: payload.gurHouseNo,
          guranterOtherDoc: payload.gurOtherDoc,
          pincode: payload.gurPincode,
          gurantorgender: payload.gurGender,
          guranterpermanentstate: payload.gurPermanentState,
          guranterpermanentdistrict: payload.gurPermanentDistrict,
          guranterpresentaddress: payload.gurPresentAddress,
          guranterpresentstate: payload.gurPresentState,
          guranterpresentdistrict: payload.gurPresentDistrict,
          guranterpresentpincode: payload.gurPresentPincode,
          guarFather: payload.guarFather,
        }]
      : null);

  if (guarList !== null || Array.isArray(payload.guarantors)) {
    await conn.query('DELETE FROM tbl_guranterdetail WHERE AppId = ?', [appNo]);
    for (const g of (guarList || [])) {
      if (!g.guranterName && !g.GuranterName && !g.guranterMobileNo && !g.GuranterMobileNo) continue;
      await conn.query(
        `INSERT INTO tbl_guranterdetail (
           MemberId, GuranterName, GuranterRelation, GuranterDOB, GuranterAge, GuranterMobileNo,
           GuranterAddress, GuranterAdharNo, GuranterPanNo, GuranterUdhyamGst, GuranterDrivingLicence,
           GuranterHouseTaxBill, GuranterOtherDoc, AppId, Pincode, Gurantorgender,
           Guranterpermanentstate, Guranterpresentaddress, Guranterpresentstate, Guranterpresentpincode,
           Guranterpresentdistrict, Guranterpermanentdistrict, GuarFather
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          memberId,
          strClip(g.guranterName ?? g.GuranterName, 50),
          strClip(g.guranterRelation ?? g.GuranterRelation, 50),
          strClip(g.guranterDOB ?? g.GuranterDOB, 50),
          strClip(g.guranterAge ?? g.GuranterAge, 50),
          strClip(g.guranterMobileNo ?? g.GuranterMobileNo, 10),
          strClip(g.guranterAddress ?? g.GuranterAddress, 500),
          strClip(g.guranterAdharNo ?? g.GuranterAdharNo, 12),
          strClip(g.guranterPanNo ?? g.GuranterPanNo, 15),
          strClip(g.guranterUdhyamGst ?? g.GuranterUdhyamGst, 50),
          strClip(g.guranterDrivingLicence ?? g.GuranterDrivingLicence, 50),
          strClip(g.guranterHouseTaxBill ?? g.GuranterHouseTaxBill, 50),
          strClip(g.guranterOtherDoc ?? g.GuranterOtherDoc, 50),
          appNo,
          strClip(g.pincode ?? g.Pincode, 6),
          strClip(g.gurantorgender ?? g.Gurantorgender, 50),
          strClip(g.guranterpermanentstate ?? g.Guranterpermanentstate, 50),
          strClip(g.guranterpresentaddress ?? g.Guranterpresentaddress, 500),
          strClip(g.guranterpresentstate ?? g.Guranterpresentstate, 50),
          strClip(g.guranterpresentpincode ?? g.Guranterpresentpincode, 10),
          strClip(g.guranterpresentdistrict ?? g.Guranterpresentdistrict, 50),
          strClip(g.guranterpermanentdistrict ?? g.Guranterpermanentdistrict, 50),
          strClip(g.guarFather ?? g.GuarFather, 100),
        ]
      );
    }
  }

  // 4. tbl_coapplicantdetail
  const coList = Array.isArray(payload.coApplicants) && payload.coApplicants.length
    ? payload.coApplicants
    : (payload.coAppName || payload.coAppMob || payload.coAppAdharno
      ? [{
          coApplicantName: payload.coAppName || payload.guarenteerName,
          coAppRelation: payload.coAppRel,
          coAppDOB: payload.coAppDob,
          coAppAge: payload.coAppAge,
          coAppMobileNo: payload.coAppMob,
          coAppAddress: payload.coAppAddress,
          coAppAdharNo: payload.coAppAdharno,
          coAppPanNo: payload.coAppPanno,
          coAppUdhyamGst: payload.coAppUdhyam,
          drivingLicence: payload.coAppDl,
          houseTaxBill: payload.coAppHno,
          otherDoc: payload.coAppOther,
          coAppPincode: payload.coAppPincode,
          coAppFatherName: payload.coAppFatherName,
          coAppPhonenumber: payload.coAppPhone,
          coAppDistrict: payload.coAppDistrict,
          coAppState: payload.coAppState,
          coAppGender: payload.coAppGender,
        }]
      : null);

  if (coList !== null || Array.isArray(payload.coApplicants)) {
    await conn.query('DELETE FROM tbl_coapplicantdetail WHERE AppId = ?', [appNo]);
    for (const c of (coList || [])) {
      if (!c.coApplicantName && !c.CoApplicantName && !c.coAppMobileNo && !c.CoAppMobileNo) continue;
      await conn.query(
        `INSERT INTO tbl_coapplicantdetail (
           MemberId, CoApplicantName, CoAppRelation, CoAppDOB, CoAppAge, CoAppMobileNo, CoAppAddress,
           CoAppAdharNo, CoAppPanNo, CoAppUdhyamGst, DrivingLicence, HouseTaxBill, OtherDoc, AppId,
           CoAppPincode, CoAppFatherName, CoAppPhonenumber, CoAppDistrict, CoAppState, CoAppGender
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          memberId,
          strClip(c.coApplicantName ?? c.CoApplicantName, 50),
          strClip(c.coAppRelation ?? c.CoAppRelation, 50),
          strClip(c.coAppDOB ?? c.CoAppDOB, 50),
          strClip(c.coAppAge ?? c.CoAppAge, 50),
          strClip(c.coAppMobileNo ?? c.CoAppMobileNo, 10),
          strClip(c.coAppAddress ?? c.CoAppAddress, 500),
          strClip(c.coAppAdharNo ?? c.CoAppAdharNo, 12),
          strClip(c.coAppPanNo ?? c.CoAppPanNo, 15),
          strClip(c.coAppUdhyamGst ?? c.CoAppUdhyamGst, 50),
          strClip(c.drivingLicence ?? c.DrivingLicence, 50),
          strClip(c.houseTaxBill ?? c.HouseTaxBill, 50),
          strClip(c.otherDoc ?? c.OtherDoc, 50),
          appNo,
          strClip(c.coAppPincode ?? c.CoAppPincode, 6),
          strClip(c.coAppFatherName ?? c.CoAppFatherName, 50),
          strClip(c.coAppPhonenumber ?? c.CoAppPhonenumber, 13),
          strClip(c.coAppDistrict ?? c.CoAppDistrict, 50),
          strClip(c.coAppState ?? c.CoAppState, 50),
          strClip(c.coAppGender ?? c.CoAppGender, 50),
        ]
      );
    }
  }

  // 5. tbl_businessaccount
  if (Array.isArray(payload.businessAccounts)) {
    await conn.query('DELETE FROM tbl_businessaccount WHERE AppId = ?', [appNo]);
    for (const b of payload.businessAccounts) {
      if (!b.accHolderName && !b.AccHolderName && !b.accountNo && !b.AccountNo) continue;
      await conn.query(
        `INSERT INTO tbl_businessaccount
         (MemberId, AccHolderName, BankName, BranchName, AccountNo, NatureOfAccount, OperatedSince, EntryDate, AppId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          memberId,
          strClip(b.accHolderName ?? b.AccHolderName, 100),
          strClip(b.bankName ?? b.BankName, 50),
          strClip(b.branchName ?? b.BranchName, 50),
          strClip(b.accountNo ?? b.AccountNo, 50),
          strClip(b.natureOfAccount ?? b.NatureOfAccount, 100),
          strClip(b.operatedSince ?? b.OperatedSince, 100),
          istIsoDate,
          appNo,
        ]
      );
    }
  }

  // 6. tbl_financialinstitute
  if (Array.isArray(payload.financialInstitutes)) {
    await conn.query('DELETE FROM tbl_financialinstitute WHERE AppId = ?', [appNo]);
    for (const fi of payload.financialInstitutes) {
      if (!fi.nameOfBank && !fi.NameOfBank && !fi.typeOfLoan && !fi.TypeOfLoan) continue;
      await conn.query(
        `INSERT INTO tbl_financialinstitute
         (MemberId, NameOfBank, TypeOfLoan, LoanAmount, Monthlyamortization, Collateral, OutstandingBalance, EntryDate, AppId)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW(3), ?)`,
        [
          memberId,
          strClip(fi.nameOfBank ?? fi.NameOfBank, 100),
          strClip(fi.typeOfLoan ?? fi.TypeOfLoan, 50),
          new Decimal(fi.loanAmount ?? fi.LoanAmount ?? 0).toFixed(2),
          strClip(fi.monthlyamortization ?? fi.Monthlyamortization, 50),
          strClip(fi.collateral ?? fi.Collateral, 50),
          new Decimal(fi.outstandingBalance ?? fi.OutstandingBalance ?? 0).toFixed(2),
          appNo,
        ]
      );
    }
  }
}

async function syncRegistrationDocuments(conn, { memberId, appNo, mobile, gurMobile, refName, refMobile, docs = {}, username }) {
  const [exist] = await conn.query('SELECT id FROM tbldocuments WHERE Member_Id = ? AND AppNo = ? LIMIT 1', [memberId, appNo]);
  if (!exist.length) {
    await conn.query(
      `INSERT INTO tbldocuments (
         Member_Id, AppNo,
         ImageStatus, AadhaarStatus, AadhaarBStatus, PanStatus, UdyamStatus, DrivStatus, RentStatus, ElectStatus, MobStatus, RefStatus, OtherDocStatus,
         CoAppImageStatus, CoAppAadhaarStatus, CoAppAadhaarBStatus, CoAppPanStatus, CoAppUdyamStatus, CoAppDrivStatus, CoAppRentStatus, CoAppElectStatus, CoAppOtherDocStatus,
         GurPhotoStatus, GurAdharStatus, GurAadhaarBStatus, GurPanStatus, GurUdyamStatus, GurDrivStatus, GurRentStatus, GurElectStatus, GurMobStatus, GurOtherDocStatus,
         MobileNo, GurMobileNo, EntryDate, EntryBy
       ) VALUES (
         ?, ?,
         0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
         0, 0, 0, 0, 0, 0, 0, 0, 0,
         0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
         ?, ?, NOW(3), ?
       )`,
      [memberId, appNo, mobile || '', gurMobile || '', username]
    );
  }
  const sets = [];
  const params = [];
  if (mobile !== undefined) {
    sets.push('MobileNo = ?');
    params.push(String(mobile || ''));
  }
  if (gurMobile !== undefined) {
    sets.push('GurMobileNo = ?');
    params.push(String(gurMobile || ''));
  }
  if (refName !== undefined && refName !== '') {
    sets.push('RefferenceName = ?');
    params.push(String(refName));
  }
  if (refMobile !== undefined && refMobile !== '') {
    sets.push('ReffMobNo = ?');
    params.push(String(refMobile));
  }
  for (const def of DOC_FIELD_MAP) {
    if (def.pathCol && docs && docs[def.key]) {
      sets.push(`${def.pathCol} = ?`);
      params.push(String(docs[def.key]));
    }
  }
  if (sets.length) {
    params.push(memberId, appNo);
    await conn.query(`UPDATE tbldocuments SET ${sets.join(', ')} WHERE Member_Id = ? AND AppNo = ?`, params);
  }
}

async function saveMemberRegistration(payload, username) {
  validateRegistrationPayload(payload);
  const scope = await resolveCallerBranchScope(username, payload.branchId, { defaultToFirst: true });
  const caller = scope.caller;
  if (!scope.isAdmin && scope.allowedBranchIds.length && !scope.allowedBranchIds.includes(String(payload.branchId || '').trim())) {
    const err = new Error('Selected Branch is not assigned to your user account.');
    err.status = 403;
    throw err;
  }
  const ist = getIstNowParts(new Date());
  const parsedReg = parseFlexibleDate(payload.regDate)?.isoDate || ist.isoDate;
  const parsedMdob = parseFlexibleDate(payload.mDob)?.isoDate || null;

  // Resolve primary guarantor from guarantors[0] if user added via gvguranter table or flat fields
  const g0 = Array.isArray(payload.guarantors) && payload.guarantors.length ? payload.guarantors[0] : {};
  const primaryGurName = payload.nomName || g0.guranterName || g0.GuranterName || '';
  const primaryGurRel = payload.relation || g0.guranterRelation || g0.GuranterRelation || '';
  const primaryGurDob = parseFlexibleDate(payload.nomDob || g0.guranterDOB || g0.GuranterDOB)?.isoDate || null;
  const primaryGurAge = payload.nomAge || g0.guranterAge || g0.GuranterAge || null;
  const primaryGurFather = payload.guarFather || g0.guarFather || g0.GuarFather || '';
  const primaryGurMobile = payload.guarMobile || g0.guranterMobileNo || g0.GuranterMobileNo || '';
  const primaryGurAddr = payload.guarAddress || g0.guranterAddress || g0.GuranterAddress || '';
  const primaryGurAadhar = payload.gurAadharNo || g0.guranterAdharNo || g0.GuranterAdharNo || '';
  const primaryGurPan = payload.gurPanNo || g0.guranterPanNo || g0.GuranterPanNo || '';

  const c0 = Array.isArray(payload.coApplicants) && payload.coApplicants.length ? payload.coApplicants[0] : {};
  const primaryCoName = payload.coAppName || payload.guarenteerName || c0.coApplicantName || c0.CoApplicantName || '';
  const primaryCoRel = payload.coAppRel || c0.coAppRelation || c0.CoAppRelation || '';
  const primaryCoDob = parseFlexibleDate(payload.coAppDob || c0.coAppDOB || c0.CoAppDOB)?.isoDate || null;
  const primaryCoAge = payload.coAppAge || c0.coAppAge || c0.CoAppAge || null;
  const primaryCoMob = payload.coAppMob || c0.coAppMobileNo || c0.CoAppMobileNo || '';
  const primaryCoAddr = payload.coAppAddress || c0.coAppAddress || c0.CoAppAddress || '';
  const primaryCoAadhar = payload.coAppAdharno || c0.coAppAdharNo || c0.CoAppAdharNo || '';
  const primaryCoPan = payload.coAppPanno || c0.coAppPanNo || c0.CoAppPanNo || '';

  if (payload.prodName === 'Fixi Loan') {
    if (payload.productId !== 'P02' || !/^\d+(\.\d{1,2})?$/.test(String(payload.roi || '0'))) throw new Error('Invalid Fixi Loan product or annual rate.');
    const [plans] = await pool.query("SELECT ProductID FROM loanproduct_master WHERE ProductID='P02' AND UPPER(TRIM(Prod_Name)) IN ('FIXED LOAN','FIXI LOAN') AND IFNULL(IsActive,1)=1");
    if (!plans.length) throw new Error('Fixi Loan plan is unavailable.');
    if (!['Daily','Weekly','Monthly'].includes(payload.planMode)) throw new Error('Invalid Fixi Loan frequency.');
    if (Number(payload.roi)) {
      const [rates] = await pool.query("SELECT 1 FROM tbl_loanintrestrates WHERE ProductID='P02' AND TotalIntrestPer=? LIMIT 1",[payload.roi]);
      if (!rates.length) throw new Error('Select a configured Fixi Loan interest rate.');
    }
    payload = { ...payload, roi: payload.roi || '0', intrestRate: payload.roi || '0',
      tpDuration:payload.planMode, timePeriod:'0', legalcharge:0, insurancefee:0, collectPer:0,
      overrideInterest:false, roundOffAmount:0, intrestMethod:'Interest', interestDuration:'Annually' };
  }
  const effectiveTpDuration = payload.tpDuration || payload.planMode || 'Monthly';
  const summary = calculateLoanSummary({
    fixi: payload.prodName === 'Fixi Loan', loanAmount: payload.prodAmo,
    intrestMethod: payload.intrestMethod || 'Flat',
    insMode: payload.planMode || 'Monthly',
    timePeriod: payload.timePeriod || 12,
    tpDuration: effectiveTpDuration,
    rateOfInt: payload.roi || 0,
    procRate: payload.procRate || 0,
    gstRate: payload.gstRate || 0,
    docRate: payload.docRate || 0,
    insuranceAmt: payload.insurancefee || 0,
    legalCharge: payload.legalcharge || 0,
    collectionPer: payload.collectPer || 0,
    annualIntRate: payload.intrestRate !== undefined && payload.intrestRate !== '' ? payload.intrestRate : null,
    interestOverride: payload.overrideInterest ? payload.interestAmt : null,
    roundOffAmount: payload.roundOffAmount || null,
  });

  const gstAndFormFee = summary.gstAmount;

  return withTransaction(async (conn) => {
    const isEdit = Boolean(payload.isEdit && payload.appNo);
    if (isEdit) {
      const [locked] = await conn.query("SELECT Prod_Name FROM purchase_details WHERE appNo=? LIMIT 1 FOR UPDATE",[payload.appNo]);
      if (locked.length && (locked[0].Prod_Name === 'Fixi Loan' || payload.prodName === 'Fixi Loan')) throw new Error('A disbursed Fixi Loan cannot be changed through registration.');
    }
    const seq = await getNextAppAndFormNo(conn);
    const appNo = payload.appNo && isEdit ? String(payload.appNo) : seq.appNo;
    const formNo = isEdit ? Number(payload.formNo || seq.formNo) : Number(seq.formNo);

    const selectedCust = String(payload.selectedCustomerId || '').trim();
    const rawMemberId = String(payload.memberId || '').trim();
    let memberId = '';
    if (isEdit) {
      memberId = rawMemberId || await nextMemberId(conn);
    } else if (selectedCust && selectedCust !== '0') {
      const [existingCust] = await conn.query(
        'SELECT Member_Id FROM memberdetails WHERE Member_Id = ? LIMIT 1',
        [selectedCust]
      );
      memberId = existingCust.length ? String(existingCust[0].Member_Id).trim() : await nextMemberId(conn);
    } else if (selectedCust === '0') {
      memberId = await nextMemberId(conn);
    } else if (rawMemberId) {
      const [existingRaw] = await conn.query(
        'SELECT Member_Id FROM memberdetails WHERE Member_Id = ? LIMIT 1',
        [rawMemberId]
      );
      memberId = existingRaw.length ? String(existingRaw[0].Member_Id).trim() : await nextMemberId(conn);
    } else {
      memberId = await nextMemberId(conn);
    }

    if (isEdit) {
      const [[existingAppRows], [pdRows]] = await Promise.all([
        conn.query('SELECT RemarkNew FROM memberdetails WHERE appNo = ? AND Member_Id = ? LIMIT 1', [appNo, memberId]),
        conn.query('SELECT LoanId FROM purchase_details WHERE appNo = ? ORDER BY entryid DESC LIMIT 1', [appNo]),
      ]);
      const existingRemark = existingAppRows[0]?.RemarkNew || '';
      const existingLoanId = pdRows[0]?.LoanId || extractReservedLoanId(existingRemark) || '';
      await conn.query(
        `UPDATE memberdetails SET
           Branch=?, Branch_ID=?, Center_ID=?, Center_Name=?, Name=?, f_name=?, MotherName=?, gender=?, mobile=?, AltMobile=?, EmailId=?,
           AdharNo=?, panno=?, VoterId=?, CKYCNoCustomer=?, Mdob=?, age=?, PlaceOfBirth=?, Citizanship=?,
           Address=?, Presentresidencaddress=?, PresentStateCode=?, PresentDistrict=?, PresentPostOffice=IF(PresentPincode <=> ?,PresentPostOffice,NULL), PresentPincode=?,
           Permanantresidencaddress=?, PermanentStateCode=?, PermanentDistrict=?, PermanentPostOffice=IF(PermanantPincode <=> ?,PermanentPostOffice,NULL), PermanantPincode=?,
           ResidenceCode=?, EducationName=?, Meritalstatus=?, OccupationStudent=?, YearInpresentaddress=?, Noofdependchildren=?,
           MonthlyFamilyIncome=?, MonthlyFamilyExpensess=?, ClientType=?, CompanyName=?,
           Agent_Code=?, Agent_Name=?, DealerId=?, AgencyName=?, AgencyAdress=?, AgencyMobileNo=?, AgencyLoanRequired=?, AgencySanctionedAmount=?,
           GuarenteerName=?, CoAppName=?, CoAppRel=?, CoAppDob=?, CoAppAge=?, CoAppMob=?, CoAppAddress=?, CoAppAdharno=?, CoAppPanno=?,
           NomName=?, Relation=?, Nomdob=?, NomAge=?, GuarFather=?, Guarant_Mobile=?, GuarAlternateMobNo=?, GurMobNo=?, GurAddress=?, GurAdharNo=?, GurPanno=?,
           Gurdob=?, GurAge=?, GurGstDetails=?, GurMemDl=?, GurMemBillNo=?, GurOtherDocNo=?,
           NewNomneeName=?, NewNomneeRelation=?, NewNomneeAge=?, NewNomneeMobileNo=?, NewNomneeAddress=?, NewNomneePincode=?, NewNomneeAadhar=?,
           BusNameofentity=?, BusLegalStatus=?, BusTradeName=?, CKYCNo=?, BusPan=?, Busudyamgstno=?, BusGSTNO=?, BusNoOfEmployee=?,
           BusAddress=?, BusTelNo=?, BusFaxNo=?, BusYearInOperation=?, BusEmailId=?, BusNatureOfBusiness=?, BusPincode=?, BusYearOfStay=?,
           GstDetails=?, MemDl=?, MemBillNo=?, OtherDocNo=?,
           purpose=?, YearlyInc=?, identity_pr=?, identitty_no=?, ProductId=?, Prod_Name=?, LoanType=?, LoanTypeNew=?, IntrestMethod=?,
           Prod_Amo=?, PlanMode=?, ROI=?, IntrestRate=?, CollectPer=?, InterestDuration=?, TimePeriod=?, TPDuration=?, LoanPeriod=?,
           InterestAmt=?, Collectioncharge=?, NoOfInst=?, DenomAmount=?, RoundOffAmount=?, OriginalEMI=?, OriginalInterest=?, OriginalNoOfInstallments=?, OriginalTotalReturn=?,
           procesfee=?, insurancefee=?, Documentcharge=?, Legalcharge=?, FormFee=?, GSTAmount=?, DisbursmentAmt=?, ProcRate=?, GSTRate=?, DocRate=?,
           LateFeeType=?, LateFeeAmount=?, BounceRate=?, LoanStartDate=?, CollectorId=?,
           BankaccNo=?, BankaccName=?, BankName=?, BankBranch=?, BankIfscCode=?,
           mem_status = CASE WHEN IFNULL(mem_status, 'Pending') = 'Pending' THEN 'Approved' ELSE mem_status END,
           ApproveStatus = COALESCE(NULLIF(ApproveStatus, ''), 'Approved'),
           ApproveDate = COALESCE(ApproveDate, NOW(3)),
           DisbursementReqStatus = CASE WHEN IFNULL(DisbursementReqStatus, 'Pending') = 'Pending' THEN 'Approved' ELSE DisbursementReqStatus END,
           FinalApproveStatus = CASE WHEN IFNULL(FinalApproveStatus, '0') IN ('', '0') THEN '1' ELSE FinalApproveStatus END,
           FinalApproveDate = COALESCE(FinalApproveDate, NOW(3))
         WHERE appNo=? AND Member_Id=?`,
        [
          payload.branch || '', payload.branchId || '', payload.centerId || '', payload.centerName || '',
          payload.name || '', payload.fName || '', payload.motherName || '', payload.gender || 'Male',
          payload.mobile || '', payload.altMobile || '', payload.emailId || '',
          payload.adharNo || '', payload.panNo || '', payload.voterId || '', payload.ckycNoCustomer || '', parsedMdob, Number(payload.age || 0),
          payload.placeOfBirth || '', payload.citizenship || 'Indian',
          payload.address || payload.presentAddress || '', payload.presentAddress || '', payload.presentStateCode || '', payload.presentDistrict || '', payload.presentPincode || '', payload.presentPincode || '',
          payload.permanentAddress || '', payload.permanentStateCode || '', payload.permanentDistrict || '', payload.permanentPincode || '', payload.permanentPincode || '',
          payload.residenceCode || '', payload.education || '', payload.maritalStatus || '', payload.occupation || '', payload.yearsPresentAddress || '', payload.noOfDependents || '',
          new Decimal(payload.monthlyFamilyIncome || 0).toFixed(2), new Decimal(payload.monthlyFamilyExpenses || 0).toFixed(2),
          payload.clientType || 'Individual', payload.companyName || '',
          payload.agentCode || '', payload.agentName || '', payload.dealerId ? Number(payload.dealerId) : null,
          payload.agencyName || '', payload.agencyAddress || '', payload.agencyMobileNo || '',
          new Decimal(payload.agencyLoanRequired || 0).toFixed(2), new Decimal(payload.agencySanctionedAmount || 0).toFixed(2),
          primaryCoName, primaryCoName, primaryCoRel, primaryCoDob, primaryCoAge ? Number(primaryCoAge) : null, primaryCoMob, primaryCoAddr, primaryCoAadhar, primaryCoPan,
          primaryGurName, primaryGurRel, primaryGurDob, primaryGurAge ? Number(primaryGurAge) : null,
          primaryGurFather, primaryGurMobile, payload.guarAltMobile || '', primaryGurMobile, primaryGurAddr, primaryGurAadhar, primaryGurPan,
          primaryGurDob, primaryGurAge ? Number(primaryGurAge) : null, payload.gurUdhyamNo || '', payload.gurDrivLicNo || '', payload.gurHouseNo || '', payload.gurOtherDoc || '',
          payload.newNomName || '', payload.newNomRelation || '', strClip(payload.newNomAge, 3), strClip(payload.newNomMobile, 10),
          payload.newNomAddress || '', strClip(payload.newNomPincode, 6), strClip(payload.newNomAadhar, 12),
          payload.busNameEntity || '', payload.busLegalStatus || '', payload.busTradeName || '', payload.busCkycNo || '',
          payload.busPanNo || '', payload.busUdyamGstNo || '', payload.busGstNo || '', payload.busNoOfEmployee || '',
          payload.busAddress || '', payload.busTelNo || '', payload.busFaxNo || '', payload.busOperationYears || '',
          payload.busEmailId || '', payload.busNatureBusiness || '', strClip(payload.busPincode, 6), payload.busYearsStay || '',
          payload.gstDetails || '', payload.memDlNo || '', payload.memBillNo || '', payload.otherDocNo || '',
          payload.purpose || '', payload.yearlyInc || '', payload.identityPr || '', payload.identityNo || '',
          payload.productId || '', payload.prodName || '', payload.loanType || 'I', payload.loanTypeNew || '', payload.intrestMethod || 'Flat',
          new Decimal(payload.prodAmo || 0).toFixed(2), payload.planMode || 'Monthly', new Decimal(payload.roi || 0).toFixed(2),
          new Decimal(payload.intrestRate || 0).toFixed(2), new Decimal(payload.collectPer || 0).toFixed(2), payload.interestDuration || 'Annually',
          new Decimal(payload.timePeriod || 0).toFixed(2), effectiveTpDuration, summary.loanPlanPeriod,
          summary.interestAmt, summary.collectionCharge, Number(summary.noOfIns || 0), summary.denomAmount,
          new Decimal(payload.roundOffAmount || 0).toFixed(2), summary.originalEMI, summary.originalInterest, Number(summary.originalNoOfInstallments || 0), summary.originalTotalReturn,
          summary.processFee, summary.insuranceFee, summary.documentationCharge, summary.legalCharge,
          gstAndFormFee, gstAndFormFee, summary.disbursementAmt,
          new Decimal(payload.procRate || 0).toFixed(2), new Decimal(payload.gstRate || 0).toFixed(2), new Decimal(payload.docRate || 0).toFixed(2),
          payload.lateFeeType || 'Flat', new Decimal(payload.lateFeeAmt || 0).toFixed(2), new Decimal(payload.bounceRate || 0).toFixed(2),
          payload.loanStartDate || parsedReg, payload.collectorId || '',
          payload.bankAccNo || '', payload.bankAccName || '', payload.bankName || '', payload.bankBranch || '', payload.bankIfscCode || '',
          appNo, memberId,
        ]
      );
      await syncRegistrationChildTables(conn, { memberId, appNo, payload, istIsoDate: ist.isoDate });
      await syncRegistrationDocuments(conn, { memberId, appNo, mobile: payload.mobile, gurMobile: primaryGurMobile, refName: payload.ref1Name, refMobile: payload.ref1Mobile, docs: payload.docs || {}, username });
      return { memberId, appNo, loanId: existingLoanId, message: `Member details updated successfully (${memberId} / App #${appNo})!` };
    }

    const loanId = await nextLoanId(conn);
    const reservedLoanTag = formatReservedLoanTag(loanId);

    await conn.query(
      `INSERT INTO memberdetails (
         Branch, Branch_ID, Center_ID, Center_Name, Member_Id, appNo, FormNo, regDate, Name, f_name, MotherName,
         gender, mobile, AltMobile, EmailId, AdharNo, panno, VoterId, CKYCNoCustomer, Mdob, age, PlaceOfBirth, Citizanship, Address,
         Presentresidencaddress, PresentStateCode, PresentDistrict, PresentPincode,
         Permanantresidencaddress, PermanentStateCode, PermanentDistrict, PermanantPincode,
         ResidenceCode, EducationName, Meritalstatus, OccupationStudent, YearInpresentaddress, Noofdependchildren,
         MonthlyFamilyIncome, MonthlyFamilyExpensess,
         Agent_Code, Agent_Name, DealerId, AgencyName, AgencyAdress, AgencyMobileNo, AgencyLoanRequired, AgencySanctionedAmount,
         GuarenteerName, CoAppName, CoAppRel, CoAppDob, CoAppAge, CoAppMob, CoAppAddress, CoAppAdharno, CoAppPanno,
         NomName, Relation, Nomdob, NomAge, GuarFather, Guarant_Mobile, GuarAlternateMobNo, GurMobNo, GurAddress, GurAdharNo, GurPanno,
         Gurdob, GurAge, GurGstDetails, GurMemDl, GurMemBillNo, GurOtherDocNo,
         NewNomneeName, NewNomneeRelation, NewNomneeAge, NewNomneeMobileNo, NewNomneeAddress, NewNomneePincode, NewNomneeAadhar,
         BusNameofentity, BusLegalStatus, BusTradeName, CKYCNo, BusPan, Busudyamgstno, BusGSTNO, BusNoOfEmployee,
         BusAddress, BusTelNo, BusFaxNo, BusYearInOperation, BusEmailId, BusNatureOfBusiness, BusPincode, BusYearOfStay,
         GstDetails, MemDl, MemBillNo, OtherDocNo,
         purpose, YearlyInc, identity_pr, identitty_no, ProductId, Prod_Name, LoanType, LoanTypeNew, IntrestMethod,
         MinimumLoan, MaximumLoan, Prod_Amo, PlanMode, ROI, IntrestRate, CollectPer, InterestDuration, TimePeriod, TPDuration, LoanPeriod,
         InterestAmt, Collectioncharge, NoOfInst, DenomAmount, RoundOffAmount, OriginalEMI, OriginalInterest, OriginalNoOfInstallments, OriginalTotalReturn,
         procesfee, insurancefee, Documentcharge, Legalcharge, FormFee, GSTAmount, DisbursmentAmt, ProcRate, GSTRate, DocRate,
         LateFeeType, LateFeeAmount, BounceRate, LoanStartDate, CollectorId,
         BankaccNo, BankaccName, BankName, BankBranch, BankIfscCode, ClientType, CompanyName,
         mem_status, ApproveStatus, ApproveDate, UserId, EntryDate, Entrytime, DisbursementReqStatus, FinalApproveStatus, FinalApproveDate, RemarkNew
       ) VALUES (
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?,
         ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?,
         ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?,
         'Approved', 'Approved', NOW(3), ?, ?, ?, 'Approved', '1', NOW(3), ?
       )`,
      [
        payload.branch || '', payload.branchId || '', payload.centerId || '', payload.centerName || '', memberId, appNo, formNo, parsedReg,
        payload.name || '', payload.fName || '', payload.motherName || '',
        payload.gender || 'Male', payload.mobile || '', payload.altMobile || '', payload.emailId || '', payload.adharNo || '', payload.panNo || '', payload.voterId || '', payload.ckycNoCustomer || '', parsedMdob, Number(payload.age || 0),
        payload.placeOfBirth || '', payload.citizenship || 'Indian', payload.address || payload.presentAddress || '',
        payload.presentAddress || '', payload.presentStateCode || '', payload.presentDistrict || '', payload.presentPincode || '',
        payload.permanentAddress || '', payload.permanentStateCode || '', payload.permanentDistrict || '', payload.permanentPincode || '',
        payload.residenceCode || '', payload.education || '', payload.maritalStatus || '', payload.occupation || '', payload.yearsPresentAddress || '', payload.noOfDependents || '',
        new Decimal(payload.monthlyFamilyIncome || 0).toFixed(2), new Decimal(payload.monthlyFamilyExpenses || 0).toFixed(2),
        payload.agentCode || '', payload.agentName || '', payload.dealerId ? Number(payload.dealerId) : null, payload.agencyName || '', payload.agencyAddress || '', payload.agencyMobileNo || '',
        new Decimal(payload.agencyLoanRequired || 0).toFixed(2), new Decimal(payload.agencySanctionedAmount || 0).toFixed(2),
        primaryCoName, primaryCoName, primaryCoRel, primaryCoDob, primaryCoAge ? Number(primaryCoAge) : null, primaryCoMob, primaryCoAddr, primaryCoAadhar, primaryCoPan,
        primaryGurName, primaryGurRel, primaryGurDob, primaryGurAge ? Number(primaryGurAge) : null,
        primaryGurFather, primaryGurMobile, payload.guarAltMobile || '', primaryGurMobile, primaryGurAddr, primaryGurAadhar, primaryGurPan,
        primaryGurDob, primaryGurAge ? Number(primaryGurAge) : null, payload.gurUdhyamNo || '', payload.gurDrivLicNo || '', payload.gurHouseNo || '', payload.gurOtherDoc || '',
        payload.newNomName || '', payload.newNomRelation || '', strClip(payload.newNomAge, 3), strClip(payload.newNomMobile, 10),
        payload.newNomAddress || '', strClip(payload.newNomPincode, 6), strClip(payload.newNomAadhar, 12),
        payload.busNameEntity || '', payload.busLegalStatus || '', payload.busTradeName || '', payload.busCkycNo || '',
        payload.busPanNo || '', payload.busUdyamGstNo || '', payload.busGstNo || '', payload.busNoOfEmployee || '',
        payload.busAddress || '', payload.busTelNo || '', payload.busFaxNo || '', payload.busOperationYears || '',
        payload.busEmailId || '', payload.busNatureBusiness || '', strClip(payload.busPincode, 6), payload.busYearsStay || '',
        payload.gstDetails || '', payload.memDlNo || '', payload.memBillNo || '', payload.otherDocNo || '',
        payload.purpose || '', payload.yearlyInc || '', payload.identityPr || '', payload.identityNo || '',
        payload.productId || '', payload.prodName || '', payload.loanType || 'I', payload.loanTypeNew || '', payload.intrestMethod || 'Flat',
        new Decimal(payload.minLoan || 0).toFixed(2), new Decimal(payload.maxLoan || 0).toFixed(2), new Decimal(payload.prodAmo || 0).toFixed(2),
        payload.planMode || 'Monthly', new Decimal(payload.roi || 0).toFixed(2), new Decimal(payload.intrestRate || 0).toFixed(2), new Decimal(payload.collectPer || 0).toFixed(2),
        payload.interestDuration || 'Annually',
        new Decimal(payload.timePeriod || 0).toFixed(2), effectiveTpDuration, summary.loanPlanPeriod,
        summary.interestAmt, summary.collectionCharge, Number(summary.noOfIns || 0), summary.denomAmount,
        new Decimal(payload.roundOffAmount || 0).toFixed(2), summary.originalEMI, summary.originalInterest, Number(summary.originalNoOfInstallments || 0), summary.originalTotalReturn,
        summary.processFee, summary.insuranceFee, summary.documentationCharge, summary.legalCharge, gstAndFormFee, gstAndFormFee, summary.disbursementAmt,
        new Decimal(payload.procRate || 0).toFixed(2), new Decimal(payload.gstRate || 0).toFixed(2), new Decimal(payload.docRate || 0).toFixed(2),
        payload.lateFeeType || 'Flat', new Decimal(payload.lateFeeAmt || 0).toFixed(2), new Decimal(payload.bounceRate || 0).toFixed(2),
        payload.loanStartDate || parsedReg, payload.collectorId || '',
        payload.bankAccNo || '', payload.bankAccName || '', payload.bankName || '', payload.bankBranch || '', payload.bankIfscCode || '',
        payload.clientType || 'Individual', payload.companyName || '',
        caller.userCode, ist.isoDate, ist.ampmTime, reservedLoanTag,
      ]
    );

    await syncRegistrationChildTables(conn, { memberId, appNo, payload, istIsoDate: ist.isoDate });
    await syncRegistrationDocuments(conn, { memberId, appNo, mobile: payload.mobile, gurMobile: primaryGurMobile, refName: payload.ref1Name, refMobile: payload.ref1Mobile, docs: payload.docs || {}, username });

    return { memberId, appNo, loanId, message: `Record Saved Successfully! Member ID: ${memberId}, Loan ID: ${loanId}, App No: ${appNo}` };
  });
}

// ---------- 4. Bank & Vehicle Update (CustBnkVehicle_Details.aspx) ----------
async function getApprovedMembersForBankVehicle() {
  const [rows] = await pool.query(
    "SELECT DISTINCT Member_Id, CONCAT(Member_Id, ' / ', IFNULL(Name,'')) AS LoanName, appNo FROM memberdetails WHERE IFNULL(ApproveStatus,'Pending') = 'Approved' ORDER BY ID DESC LIMIT 400"
  );
  return rows;
}

async function getMemberBankVehicleDetail(appNo) {
  const [rows] = await pool.query(
    `SELECT CONCAT(IFNULL(m.Agent_Code,''), '; ', IFNULL(m.Agent_Name,'')) AS Agent, m.*, t.PDCChequePath
     FROM memberdetails m
     LEFT JOIN tbldocuments t ON t.Member_Id COLLATE utf8mb4_general_ci = m.Member_Id COLLATE utf8mb4_general_ci AND t.AppNo COLLATE utf8mb4_general_ci = m.appNo COLLATE utf8mb4_general_ci
     WHERE m.appNo = ? LIMIT 1`,
    [String(appNo)]
  );
  return rows[0] ? { ...rows[0], Photo: undefined } : null;
}

async function saveMemberBankVehicle(payload, chequePath) {
  const ex = new Decimal(payload.exshowroom || 0);
  const gst = ex.times('0.05').toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
  const rto = new Decimal(payload.rtoCharge || 0);
  const ins = new Decimal(payload.insurancePremium || 0);
  const net = ex.plus(gst).plus(rto).plus(ins);

  await withTransaction(async (conn) => {
    await conn.query(
      `UPDATE memberdetails SET
         BankName=?, BankaccName=?, BankaccNo=?, BankIfscCode=?, MICR=?, BankBranch=?,
         ChequeNo=?, ChequeUnit=?, ProductName=?, Manufacture=?, Make=?, Variant=?, YearOfManufacture=?,
         Exshowroom=?, GSTAmount=?, RTOCharge=?, InsurancePremium=?, NetAssetCost=?, Chequecopy=COALESCE(?, Chequecopy)
       WHERE appNo = ?`,
      [
        payload.bankName || '', payload.bankHolderName || '', payload.accountNo || '', payload.ifscCode || '',
        payload.micrCode || '', payload.branchAddress || '', payload.chequeNo || '', payload.chequeUnit || '',
        payload.productName || '', payload.manufacture || '', payload.make || '', payload.variant || '', payload.yearOfManufacture || '',
        ex.toFixed(2), gst.toFixed(2), rto.toFixed(2), ins.toFixed(2), net.toFixed(2), chequePath || null, String(payload.appNo),
      ]
    );
    if (chequePath) {
      await conn.query('UPDATE tbldocuments SET PDCChequePath = ? WHERE AppNo = ?', [chequePath, String(payload.appNo)]);
    }
  });
  return { gstAmount: gst.toFixed(2), netAssetCost: net.toFixed(2), message: 'Record Updated Successfully...!' };
}

// ---------- 5. Document Upload & Document Approval ----------
async function getMembersWithApps() {
  const [rows] = await pool.query(
    "SELECT DISTINCT Member_Id, CONCAT(Member_Id, ' / ', IFNULL(Name,'')) AS LoanName FROM memberdetails WHERE IFNULL(Member_Id,'') <> '' ORDER BY Member_Id DESC LIMIT 500"
  );
  return rows;
}

async function getAppsForMember(memberId) {
  const [rows] = await pool.query('SELECT appNo, Name, Branch, Prod_Amo FROM memberdetails WHERE Member_Id = ? ORDER BY ID DESC', [String(memberId)]);
  return rows;
}

async function getDocumentRecord(memberId, appNo) {
  const [mRows] = await pool.query('SELECT Name, mobile, IFNULL(Guarant_Mobile, GurMobNo) AS GurMobileNo FROM memberdetails WHERE Member_Id = ? AND appNo = ? LIMIT 1', [String(memberId), String(appNo)]);
  const [dRows] = await pool.query('SELECT * FROM tbldocuments WHERE Member_Id = ? AND AppNo = ? LIMIT 1', [String(memberId), String(appNo)]);
  return {
    member: mRows[0] || null,
    doc: dRows[0] || null,
    fields: DOC_FIELD_MAP,
  };
}

async function saveUploadedDocs({ memberId, appNo, uploadedPaths = {}, textFields = {}, username }) {
  return withTransaction(async (conn) => {
    const [exist] = await conn.query('SELECT id FROM tbldocuments WHERE Member_Id = ? AND AppNo = ? LIMIT 1', [String(memberId), String(appNo)]);
    if (!exist.length) {
      await conn.query('INSERT INTO tbldocuments (Member_Id, AppNo, EntryDate, EntryBy) VALUES (?, ?, NOW(3), ?)', [String(memberId), String(appNo), username]);
    }
    const sets = [];
    const params = [];
    for (const def of DOC_FIELD_MAP) {
      if (def.pathCol && uploadedPaths[def.key]) {
        sets.push(`${def.pathCol} = ?`);
        params.push(uploadedPaths[def.key]);
      }
      if (def.textCol && textFields[def.key] !== undefined) {
        sets.push(`${def.textCol} = ?`);
        params.push(textFields[def.key]);
      }
      if (def.altTextCol && textFields[`${def.key}Alt`] !== undefined) {
        sets.push(`${def.altTextCol} = ?`);
        params.push(textFields[`${def.key}Alt`]);
      }
    }
    if (sets.length) {
      params.push(String(memberId), String(appNo));
      await conn.query(`UPDATE tbldocuments SET ${sets.join(', ')} WHERE Member_Id = ? AND AppNo = ?`, params);
    }
    return 'Documents has been updated successfully !';
  });
}

async function actOnDocumentField({ memberId, appNo, fieldKey, action, remark = '', username }) {
  const def = DOC_FIELD_MAP.find((f) => f.key === fieldKey);
  if (!def) throw new Error('Invalid document field.');
  const statusVal = action === 'approve' ? 1 : action === 'reject' ? 2 : 3;
  await withTransaction(async (conn) => {
    const [exist] = await conn.query('SELECT id FROM tbldocuments WHERE Member_Id = ? AND AppNo = ? LIMIT 1', [String(memberId), String(appNo)]);
    if (!exist.length) {
      await conn.query('INSERT INTO tbldocuments (Member_Id, AppNo, EntryDate, EntryBy) VALUES (?, ?, NOW(3), ?)', [String(memberId), String(appNo), username]);
    }
    await conn.query(
      `UPDATE tbldocuments
       SET ${def.statusCol} = ?, ${def.remarkCol} = ?, ${def.byCol} = ?, ${def.dateCol} = NOW(3)
       WHERE Member_Id = ? AND AppNo = ?`,
      [statusVal, String(remark || ''), username, String(memberId), String(appNo)]
    );
  });
  return { statusVal, label: statusVal === 1 ? 'Approved' : statusVal === 2 ? 'Rejected' : 'Review' };
}

// ---------- 6. Approvals (CustomerApproval, MemberApprovedList, PendingApplications) ----------
async function getCustomerApprovals({ memberId = '', regDate = '' } = {}) {
  let sql = `SELECT Member_Id, appNo, FormNo, Name, f_name, mobile, AdharNo, Branch, Center_Name, Prod_Name, Prod_Amo,
                    DATE_FORMAT(regDate, '%d-%b-%Y') AS regDate,
                    CASE WHEN LoanType = 'D' THEN 'COMMERCIAL VEHICLE LOAN' ELSE 'SARAL MSME' END AS LType
             FROM memberdetails WHERE ApproveStatus IS NULL`;
  const params = [];
  if (memberId) { sql += ' AND Member_Id = ?'; params.push(String(memberId)); }
  const pd = parseFlexibleDate(regDate);
  if (pd) { sql += ' AND regDate = ?'; params.push(pd.isoDate); }
  sql += ' ORDER BY ID DESC LIMIT 300';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function decideCustomerApprovals({ items = [], decision, date, username }) {
  if (!items.length) throw new Error('Select atleast one record from list then try again');
  const ist = getIstNowParts(new Date());
  const d = parseFlexibleDate(date)?.isoDate || ist.isoDate;
  const statusStr = decision === 'approve' ? 'Approved' : 'DisApproved';
  await withTransaction(async (conn) => {
    for (const it of items) {
      await conn.query(
        'UPDATE memberdetails SET ApproveStatus = ?, ApproveBy = ?, ApproveDate = ? WHERE Member_Id = ? AND appNo = ?',
        [statusStr, username, d, String(it.memberId), String(it.appNo)]
      );
    }
  });
  return decision === 'approve' ? 'Customer Approved SuccessFully' : 'Customer Dis-Approved SuccessFully';
}

async function getMemberFinalApprovalList(branchId = '', username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: !branchId });
  const branchClause = buildBranchInClause('Branch_ID', scope.branchFilterIds);
  let sql = `SELECT Member_Id, appNo, Name, Branch, Branch_ID, Center_Name, Prod_Name, Prod_Amo, DenomAmount, NoOfInst, PlanMode,
                    Legalcharge, FormFee, Documentcharge, procesfee, insurancefee, DisbursmentAmt,
                    DATE_FORMAT(regDate, '%d-%b-%Y') AS regDate, 'SARAL MSME' AS LType
             FROM memberdetails
             WHERE ApproveStatus = 'Approved' AND IFNULL(FinalApproveStatus, '0') IN ('', '0')${branchClause.clause}
             ORDER BY ID DESC LIMIT 300`;
  const [rows] = await pool.query(sql, branchClause.params);
  return rows;
}

async function saveMemberFinalApproval(payload, username = 'superadmin') {
  const [application] = await pool.query('SELECT Prod_Name,PlanMode,ROI FROM memberdetails WHERE Member_Id=? AND appNo=? LIMIT 1',[payload.memberId,payload.appNo]);
  if (application[0]?.Prod_Name === 'Fixi Loan') {
    const planMode = application[0].PlanMode;
    const denomAmount = require('../utils/fixiLoan').fixiInstallment(payload.prodAmo,application[0].ROI,planMode).toFixed(2);
    payload = {...payload, noOfInst:0, denomAmount, interestAmt:0, legalCharge:0, insuranceFee:0, collectionCharge:0, planMode, tpDuration:planMode};
  }
  const newDisb = new Decimal(payload.disbursmentAmt || 0);
  const oldDisb = new Decimal(payload.oldDisbursmentAmt || newDisb);
  const isChanged = newDisb.equals(oldDisb) ? 0 : 1;
  await pool.query(
    `UPDATE memberdetails SET
       ApproveStatus = COALESCE(NULLIF(ApproveStatus, ''), 'Approved'),
       ApproveBy = COALESCE(NULLIF(ApproveBy, ''), ?),
       ApproveDate = COALESCE(ApproveDate, NOW(3)),
       DisbursementReqStatus='Approved', mem_status='Approved', FinalApproveStatus='1', FinalApproveDate=NOW(3),
       Prod_Amo=?, NoOfInst=?, DenomAmount=?, InterestAmt=?,
       BankaccNo=?, BankaccName=?, BankName=?, BankBranch=?, BankIfscCode=?,
       AccountType=?, AuthenticationMode=?, BankCodeApi=?, CollectorId=?, LoanStartDate=?,
       FormFee=?, GSTAmount=?, Documentcharge=?, procesfee=?, Collectioncharge=?, insurancefee=?,
       Legalcharge=?, DisbursmentAmt=?, IsChanged=?,
       TPDuration=?, PlanMode=?
     WHERE Member_Id=? AND appNo=?`,
    [
      String(username || 'superadmin'),
      new Decimal(payload.prodAmo || 0).toFixed(2), Number(payload.noOfInst || 0), new Decimal(payload.denomAmount || 0).toFixed(2), new Decimal(payload.interestAmt || 0).toFixed(2),
      payload.bankAccNo || '', payload.bankAccName || '', payload.bankName || '', payload.bankBranch || '', payload.bankIfscCode || '',
      payload.accountType || '', payload.authenticationMode || '', payload.bankCodeApi || '', payload.collectorId || '', payload.loanStartDate || '',
      new Decimal(payload.gstAmount || payload.legalCharge || 0).toFixed(2), new Decimal(payload.gstAmount || 0).toFixed(2), new Decimal(payload.documentCharge || 0).toFixed(2),
      new Decimal(payload.processFee || 0).toFixed(2), new Decimal(payload.collectionCharge ?? 0).toFixed(2), new Decimal(payload.insuranceFee ?? 0).toFixed(2),
      new Decimal(payload.legalCharge ?? 0).toFixed(2), newDisb.toFixed(2), isChanged,
      payload.planMode || 'Monthly', payload.planMode || 'Monthly', String(payload.memberId), String(payload.appNo),
    ]
  );
  return 'Customer Final Approval Saved Successfully !';
}

async function getPendingApplications({ branchId = 'All', appNo = '' } = {}, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const branchClause = buildBranchInClause('m.Branch_ID', scope.branchFilterIds);
  let sql = `SELECT m.Member_Id, m.appNo, m.Name, m.f_name, m.mobile, m.Branch, m.Center_Name, m.Prod_Name, m.Prod_Amo,
                    DATE_FORMAT(m.regDate, '%d-%b-%Y') AS regDate,
                    CASE WHEN m.LoanType='D' THEN 'COMMERCIAL VEHICLE LOAN' ELSE 'SARAL MSME' END AS LType,
                    IFNULL(t.ImageStatus,0) AS ImageStatus, IFNULL(t.AadhaarStatus,0) AS AadhaarStatus, IFNULL(t.PanStatus,0) AS PanStatus
             FROM memberdetails m
             LEFT JOIN tbldocuments t ON t.Member_Id COLLATE utf8mb4_general_ci = m.Member_Id COLLATE utf8mb4_general_ci AND t.AppNo COLLATE utf8mb4_general_ci = m.appNo COLLATE utf8mb4_general_ci
             WHERE m.mem_status = 'Pending'${branchClause.clause}`;
  const params = [...branchClause.params];
  if (appNo) { sql += ' AND m.appNo = ?'; params.push(String(appNo)); }
  sql += ' ORDER BY m.ID DESC LIMIT 300';
  const [rows] = await pool.query(sql, params);
  const [reasons] = await pool.query('SELECT Reason FROM reason_master ORDER BY Reason');
  return { rows, reasons: reasons.map((r) => r.Reason) };
}

async function decidePendingApplications({ items = [], decision, reason = '', date }) {
  if (!items.length) throw new Error('Select atleast one record from list then try again');
  const ist = getIstNowParts(new Date());
  const d = parseFlexibleDate(date)?.isoDate || ist.isoDate;
  await withTransaction(async (conn) => {
    for (const it of items) {
      if (decision === 'approve') {
        await conn.query("UPDATE memberdetails SET mem_status = 'Approved' WHERE Member_Id = ? AND appNo = ?", [String(it.memberId), String(it.appNo)]);
        await conn.query("DELETE FROM apprdisapentry WHERE Member_Id = ? AND appNo = ? AND Status1 = 'Approved'", [String(it.memberId), String(it.appNo)]);
        await conn.query("INSERT INTO apprdisapentry (Member_Id, appNo, DateEntry, Status1, DisReason) VALUES (?, ?, ?, 'Approved', NULL)", [String(it.memberId), String(it.appNo), d]);
      } else {
        await conn.query("UPDATE memberdetails SET mem_status = 'Disapproved', procesfee = 0, insurancefee = 0 WHERE Member_Id = ? AND appNo = ?", [String(it.memberId), String(it.appNo)]);
        await conn.query("DELETE FROM apprdisapentry WHERE Member_Id = ? AND appNo = ? AND Status1 = 'Disapproved'", [String(it.memberId), String(it.appNo)]);
        await conn.query("INSERT INTO apprdisapentry (Member_Id, appNo, DateEntry, Status1, DisReason) VALUES (?, ?, ?, 'Disapproved', ?)", [String(it.memberId), String(it.appNo), d, String(it.reason || reason || '')]);
      }
    }
  });
  return decision === 'approve' ? 'Forms Approved SuccessFully' : 'Forms Dis-Approved SuccessFully';
}

// ---------- 7. Dealers (dealermater.aspx) ----------
async function listDealers(search = '') {
  let sql = 'SELECT * FROM tbldealerdetails WHERE 1=1';
  const params = [];
  if (search) {
    sql += ' AND MemName LIKE ?';
    params.push(`%${search}%`);
  }
  sql += ' ORDER BY Pk_Id DESC LIMIT 200';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function saveDealer(payload, files = {}, username) {
  return withTransaction(async (conn) => {
    if (payload.pkId) {
      await conn.query(
        `UPDATE tbldealerdetails SET
           MemName=?, Address=?, ContactNo=?, FirmPanNo=?, AuthPerson=?, AuthPersonAddress=?,
           AuthMobileNo=?, AuthAltMobileNo=?, DealerGSTNumber=?, GSTYear=?, PayMode=?,
           BankAccNo=?, AccHoldName=?, BankName=?, BankBranch=?, IfscCode=?, CancelChequeNo=?,
           OwnerAadharNo=?, OwnerPanNo=?, OtherDocNo=?,
           ChequeImg=COALESCE(?, ChequeImg), OwnerAadharImg=COALESCE(?, OwnerAadharImg),
           OwnerPanImg=COALESCE(?, OwnerPanImg), OtherDocImg=COALESCE(?, OtherDocImg)
         WHERE Pk_Id = ?`,
        [
          payload.memName, payload.address, payload.contactNo, payload.firmPanNo, payload.authPerson, payload.authPersonAddress,
          payload.authMobileNo, payload.authAltMobileNo, payload.dealerGSTNumber, payload.gstYear, payload.payMode,
          payload.bankAccNo, payload.accHoldName, payload.bankName, payload.bankBranch, payload.ifscCode, payload.cancelChequeNo,
          payload.ownerAadharNo, payload.ownerPanNo, payload.otherDocNo,
          files.chequeImg || null, files.ownerAadharImg || null, files.ownerPanImg || null, files.otherDocImg || null,
          Number(payload.pkId),
        ]
      );
      return { pkId: payload.pkId, message: 'Dealer Updated Successfully!' };
    }

    const [maxRows] = await conn.query('SELECT IFNULL(MAX(Pk_Id), 0) + 1 AS nextId FROM tbldealerdetails');
    const dealerCode = `DLR${String(maxRows[0].nextId).padStart(4, '0')}`;
    const [res] = await conn.query(
      `INSERT INTO tbldealerdetails (
         DealerCode, MemName, Address, ContactNo, FirmPanNo, AuthPerson, AuthPersonAddress,
         AuthMobileNo, AuthAltMobileNo, DealerGSTNumber, GSTYear, PayMode,
         BankAccNo, AccHoldName, BankName, BankBranch, IfscCode, CancelChequeNo,
         ChequeImg, OwnerAadharNo, OwnerPanNo, OtherDocNo, OwnerAadharImg, OwnerPanImg, OtherDocImg,
         FormFee, EntryDate, EntryBy, IsActive, ApproveStatus
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), ?, 1, 'Pending')`,
      [
        dealerCode, payload.memName, payload.address, payload.contactNo, payload.firmPanNo, payload.authPerson, payload.authPersonAddress,
        payload.authMobileNo, payload.authAltMobileNo, payload.dealerGSTNumber, payload.gstYear, payload.payMode || 'NEFT',
        payload.bankAccNo, payload.accHoldName, payload.bankName, payload.bankBranch, payload.ifscCode, payload.cancelChequeNo,
        files.chequeImg || null, payload.ownerAadharNo, payload.ownerPanNo, payload.otherDocNo,
        files.ownerAadharImg || null, files.ownerPanImg || null, files.otherDocImg || null,
        new Decimal(payload.formFee || 0).toFixed(2), username,
      ]
    );
    return { pkId: res.insertId, dealerCode, message: 'Dealer Registered Successfully!' };
  });
}

async function deleteDealer(pkId) {
  await pool.query('DELETE FROM tbldealerdetails WHERE Pk_Id = ?', [Number(pkId)]);
  return 'Deleted Successfully';
}

// ---------- 8. Agent / FO Master (AgentMaster.aspx) ----------
async function listAgents({ foId = '', joinDate = '' } = {}) {
  let sql = "SELECT *, DATE_FORMAT(joinDate, '%d-%b-%Y') AS joinDateFmt FROM agent_master WHERE 1=1";
  const params = [];
  if (foId) { sql += ' AND FO_ID = ?'; params.push(String(foId)); }
  const pd = parseFlexibleDate(joinDate);
  if (pd) { sql += ' AND joinDate = ?'; params.push(pd.isoDate); }
  sql += ' ORDER BY EntryDate DESC, FO_ID DESC LIMIT 200';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function saveAgent(payload, username) {
  const caller = await getCallerUser(username);
  const ist = getIstNowParts(new Date());
  const joinIso = parseFlexibleDate(payload.joinDate)?.isoDate || ist.isoDate;
  const dobIso = parseFlexibleDate(payload.dob)?.isoDate || null;

  return withTransaction(async (conn) => {
    const [rankRows] = await conn.query('SELECT DesRank FROM designation_master WHERE Position = ? LIMIT 1', [String(payload.position || '')]);
    const desiRank = rankRows[0]?.DesRank || 1;
    const isCollectorRank = String(desiRank) === '14' || String(payload.position || '').toUpperCase().includes('COLLECTOR');
    const grp = isCollectorRank ? 'Collector' : 'Agent';

    let foId = String(payload.foId || '').trim();
    if (!foId) {
      const [maxRows] = await conn.query(
        "SELECT IFNULL(MAX(CAST(SUBSTRING(FO_ID, 5) AS UNSIGNED)), 0) + 1 AS nextNum FROM agent_master WHERE FO_ID REGEXP '^AMNL[0-9]+$' FOR UPDATE"
      );
      foId = `AMNL${String(maxRows[0].nextNum).padStart(4, '0')}`;
      const psw = String(Math.floor(100000 + Math.random() * 899999));

      await conn.query(
        `INSERT INTO agent_master (
           Branch, position, DesiRank, FO_ID, Name, MobileNo, IntroId, address, joinDate,
           BankaccNo, BankaccName, BankName, BankBranch, BankIfscCode, UserId, EntryDate, Entrytime,
           DOB, Email, FatherName, Nationality, panno, aadharno, RefMobileNo, Psw, IsApproved
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURDATE(), ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          payload.branch, payload.position, desiRank, foId, payload.name,
          payload.mobileNo ? Number(payload.mobileNo) : null, payload.introId || '09999999', payload.address || '', joinIso,
          payload.bankaccNo || '', payload.bankaccName || '', payload.bankName || '', payload.bankBranch || '', payload.bankIfscCode || '',
          caller.userCode, ist.ampmTime, dobIso, payload.email || '', payload.fatherName || '', payload.nationality || 'Indian',
          payload.panno || '', payload.aadharno || '', payload.refMobileNo || '', psw,
        ]
      );
      const [maxUc] = await conn.query('SELECT IFNULL(MAX(user_code), 0) + 1 AS nc FROM user_administration FOR UPDATE');
      await conn.query(
        'INSERT INTO user_administration (user_code, username, pass, group_name) VALUES (?, ?, ?, ?)',
        [maxUc[0].nc, foId, psw, grp]
      );
      return { foId, message: 'Record Saved Successfully !' };
    }

    await conn.query(
      `UPDATE agent_master SET
         Branch=?, position=?, DesiRank=?, Name=?, MobileNo=?, IntroId=?, address=?, joinDate=?,
         BankaccNo=?, BankaccName=?, BankName=?, BankBranch=?, BankIfscCode=?,
         DOB=?, Email=?, FatherName=?, Nationality=?, panno=?, aadharno=?, RefMobileNo=?
       WHERE FO_ID = ?`,
      [
        payload.branch, payload.position, desiRank, payload.name,
        payload.mobileNo ? Number(payload.mobileNo) : null, payload.introId || '09999999', payload.address || '', joinIso,
        payload.bankaccNo || '', payload.bankaccName || '', payload.bankName || '', payload.bankBranch || '', payload.bankIfscCode || '',
        dobIso, payload.email || '', payload.fatherName || '', payload.nationality || 'Indian',
        payload.panno || '', payload.aadharno || '', payload.refMobileNo || '', foId,
      ]
    );
    await conn.query('UPDATE user_administration SET group_name = ? WHERE username = ?', [grp, foId]);
    return { foId, message: 'Record Saved Successfully !' };
  });
}

async function deleteAgent(foId) {
  const [used] = await pool.query('SELECT COUNT(1) AS cnt FROM memberdetails WHERE Agent_Code = ?', [String(foId)]);
  if (Number(used[0].cnt) > 0) {
    return { ok: false, message: 'Record cannot be Deleted..Entry exists in secondary Record !' };
  }
  await pool.query('DELETE FROM agent_master WHERE FO_ID = ?', [String(foId)]);
  return { ok: true, message: 'Record Deleted Successfully !' };
}

// ---------- 9. Collector Registration & Approval ----------
async function listCollectors({ collectorId = '', branchId = '' } = {}) {
  let sql = `SELECT c.*, u.pass
             FROM tblcollectorregistration c
             LEFT JOIN user_administration u ON u.username COLLATE utf8mb4_general_ci = c.CollectorId COLLATE utf8mb4_general_ci
             WHERE 1=1`;
  const params = [];
  if (collectorId) { sql += ' AND c.CollectorId = ?'; params.push(String(collectorId)); }
  if (branchId && branchId !== 'All') { sql += ' AND c.BranchID = ?'; params.push(String(branchId)); }
  sql += ' ORDER BY c.Id DESC LIMIT 200';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function getNextCollectorId() {
  const [rows] = await pool.query('SELECT IFNULL(MAX(Id), 0) + 1 AS nextNum FROM tblcollectorregistration');
  return `COL${String(rows[0].nextNum).padStart(4, '0')}`;
}

async function saveCollector(payload) {
  const ist = getIstNowParts(new Date());
  const regIso = parseFlexibleDate(payload.regDate)?.isoDate || ist.isoDate;
  const dobIso = parseFlexibleDate(payload.dob)?.isoDate || null;

  return withTransaction(async (conn) => {
    const colId = String(payload.collectorId || '').trim() || (await getNextCollectorId());
    const [exist] = await conn.query('SELECT Id FROM tblcollectorregistration WHERE CollectorId = ? LIMIT 1', [colId]);
    if (exist.length) {
      await conn.query(
        `UPDATE tblcollectorregistration SET
           Name=?, MobileNo=?, RegistrationDate=?, Email_Id=?, DOB=?, FatherName=?, Address=?, City=?, State=?, PinCode=?, BranchID=?, Branch=?, Designation=?
         WHERE CollectorId=?`,
        [
          payload.name, payload.mobileNo, regIso, payload.email || '', dobIso, payload.fatherName || '',
          payload.address || '', payload.city || '', payload.state || '', payload.pinCode || '',
          payload.branchId || '', payload.branchName || '', payload.designation || 'Collector', colId,
        ]
      );
      return 'Collector Successfully Updated !!!';
    }

    const psw = String(Math.floor(100000 + Math.random() * 899999));
    await conn.query(
      `INSERT INTO tblcollectorregistration
       (CollectorId, Name, MobileNo, RegistrationDate, Email_Id, DOB, FatherName, Address, City, State, PinCode, BranchID, Branch, Designation, EntryDate, CollectorStatus, AddedType)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), 'Pending', 'Web')`,
      [
        colId, payload.name, payload.mobileNo, regIso, payload.email || '', dobIso, payload.fatherName || '',
        payload.address || '', payload.city || '', payload.state || '', payload.pinCode || '',
        payload.branchId || '', payload.branchName || '', payload.designation || 'Collector',
      ]
    );
    const [maxUc] = await conn.query('SELECT IFNULL(MAX(user_code), 0) + 1 AS nc FROM user_administration FOR UPDATE');
    await conn.query("INSERT INTO user_administration (user_code, username, pass, group_name) VALUES (?, ?, ?, 'Collector')", [maxUc[0].nc, colId, psw]);
    return 'Collector Successfully Added !!!';
  });
}

async function deleteCollector(collectorId) {
  await pool.query('DELETE FROM tblcollectorregistration WHERE CollectorId = ?', [String(collectorId)]);
  return 'Record Deleted Successfully !';
}

async function listPendingCollectors(branchId = 'All') {
  let sql = "SELECT * FROM tblcollectorregistration WHERE IFNULL(CollectorStatus, 'Pending') = 'Pending'";
  const params = [];
  if (branchId && branchId !== 'All') {
    sql += ' AND BranchID = ?';
    params.push(String(branchId));
  }
  sql += ' ORDER BY Id DESC';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function decidePendingCollectors({ collectorIds = [], decision }) {
  if (!collectorIds.length) throw new Error('Select at least one collector.');
  const statusStr = decision === 'approve' ? 'Approved' : 'Rejected';
  const placeholders = collectorIds.map(() => '?').join(',');
  await pool.query(`UPDATE tblcollectorregistration SET CollectorStatus = ? WHERE CollectorId IN (${placeholders})`, [statusStr, ...collectorIds]);
  return decision === 'approve' ? 'All selected Collectors has been Approved successfully..!!' : 'All selected Collectors has been Rejected successfully..!!';
}

module.exports = {
  DOC_FIELD_MAP,
  getCallerUser,
  getScopedBranches,
  getLookups,
  getDistrictsByState,
  getPostOfficesByPincode,
  getAccountHeadsByGroup,
  listCustomerReg, saveCustomerReg, deleteCustomerReg,
  listFormMembers, saveFormMember, deleteFormMember,
  getRegistrationInit, listRegistrations, searchMemberAutocomplete, checkExistingMemberLoan,
  checkAadhaarNumber, getCustomerPrefill, validateWallstreetKyc,
  saveMemberRegistration, deleteMemberRegistration,
  getApprovedMembersForBankVehicle, getMemberBankVehicleDetail, saveMemberBankVehicle,
  getMembersWithApps, getAppsForMember, getDocumentRecord, saveUploadedDocs, actOnDocumentField,
  getCustomerApprovals, decideCustomerApprovals,
  getMemberFinalApprovalList, saveMemberFinalApproval,
  getPendingApplications, decidePendingApplications,
  listDealers, saveDealer, deleteDealer,
  listAgents, saveAgent, deleteAgent,
  listCollectors, getNextCollectorId, saveCollector, deleteCollector,
  listPendingCollectors, decidePendingCollectors,
};
