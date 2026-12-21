'use strict';
const { parseBackDays } = require('../utils/backDatePermission');

const Decimal = require('decimal.js');
const { pool, withTransaction } = require('../config/db');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');
const { toBool } = require('../middleware/auth');
const { getHeaderClockDash, computeBackAccessDateTime } = require('../utils/dates');
const { nextAccountCode, getNextBranchCodeAndId, getNextCenterCode } = require('../utils/series');

async function getCallerRights(username) {
  const [rows] = await pool.query(
    'SELECT Role_Id, user_code, add_record, read_record, modify_record, delete_record FROM user_administration WHERE username = ? LIMIT 1',
    [username]
  );
  if (!rows.length) {
    return { roleId: '', userCode: '', addRecord: false, readRecord: false, modifyRecord: false, deleteRecord: false };
  }
  const r = rows[0];
  return {
    roleId: String(r.Role_Id ?? ''),
    userCode: String(r.user_code ?? ''),
    addRecord: toBool(r.add_record),
    readRecord: toBool(r.read_record),
    modifyRecord: toBool(r.modify_record),
    deleteRecord: toBool(r.delete_record),
  };
}

function getTimeHeaders() {
  return {
    serverTime: getHeaderClockDash(new Date()),
  };
}

// ---------- 1. Company Profile (CompanyDet.aspx) ----------
async function getCompanyData(username) {
  const rights = await getCallerRights(username);
  const rows = rights.readRecord
    ? (await pool.query('SELECT Name, Address, Webcontact FROM company_details ORDER BY Name'))[0]
    : [];
  const [addCompanyRows] = await pool.query(
    'SELECT company_id, company_name, Sub_name, Address, City, State, Pin, emailId, Website, ContactNo1 FROM add_company LIMIT 5'
  );
  return { ...getTimeHeaders(), rights, rows, addCompanyRows };
}

async function saveCompany({ name, address, webcontact }) {
  const nm = String(name || '').trim();
  if (!nm) throw new Error('Company Name is required.');
  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM company_details');
    await conn.query(
      'INSERT INTO company_details (Name, Address, Webcontact) VALUES (?, ?, ?)',
      [nm, String(address || ''), String(webcontact || '')]
    );
  });
  return 'Record Saved Successfully !';
}

async function deleteCompany() {
  await pool.query('DELETE FROM company_details');
  return 'Record Deleted Successfully !';
}

// ---------- 2. Branch Master (AddBranch.aspx) ----------
async function getBranchesData(username) {
  const rights = await getCallerRights(username);
  const [users] = await pool.query(
    `SELECT user_code, username, CONCAT(CAST(user_code AS CHAR), '; ', IFNULL(username, '')) AS userss
     FROM user_administration
     WHERE IFNULL(group_name, '') <> 'Customer' AND IFNULL(username, '') <> ''
     ORDER BY group_name, user_code`
  );
  const rows = rights.readRecord
    ? (await pool.query(
        `SELECT DISTINCT CAST(Branch_code AS UNSIGNED) AS Branch_code, Branch, MIN(Address) AS Address, MIN(Branch_ID) AS Branch_ID
         FROM branch_master
         GROUP BY Branch_code, Branch
         ORDER BY CAST(Branch_code AS UNSIGNED) ASC`
      ))[0]
    : [];
  const nextIds = await withTransaction(async (conn) => getNextBranchCodeAndId(conn));
  return { ...getTimeHeaders(), rights, users, rows, nextBranchCode: nextIds.branchCode, nextBranchId: nextIds.branchId };
}

async function getBranchDetail(branchCode) {
  const [rows] = await pool.query(
    'SELECT Branch_code, Branch, Address, UserId, UsrSeleted, Branch_ID FROM branch_master WHERE Branch_code = ?',
    [String(branchCode)]
  );
  if (!rows.length) return null;
  return {
    branchCode: String(rows[0].Branch_code),
    branchName: rows[0].Branch,
    address: rows[0].Address || '',
    branchId: rows[0].Branch_ID || '',
    selectedUserIds: rows.filter((r) => Number(r.UsrSeleted) === 1).map((r) => String(r.UserId)),
  };
}

async function saveBranch({ branchCode, branchName, address, selectedUserIds = [], isEdit = false, oldBranchName = '', existingBranchId = '' }) {
  const name = String(branchName || '').trim();
  const addr = String(address || '').trim();
  if (!name || !addr) throw new Error('Branch Name and Address are required.');

  return withTransaction(async (conn) => {
    let bCode = String(branchCode || '').trim();
    let bId = String(existingBranchId || '').trim();

    if (isEdit && bCode) {
      const [existing] = await conn.query('SELECT Branch, Branch_ID, UserId, BackDate, FixDate, CheckDays FROM branch_master WHERE Branch_code = ?', [bCode]);
      const prevName = oldBranchName || (existing[0] ? existing[0].Branch : '');
      bId = bId || (existing[0] ? existing[0].Branch_ID : `00${bCode}`);
      const backDateByUser = new Map(existing.map((r) => [String(r.UserId), r]));

      await conn.query('DELETE FROM branch_master WHERE Branch_code = ?', [bCode]);

      const cleanUsers = (selectedUserIds || []).filter((u) => String(u || '').trim() !== '');
      if (cleanUsers.length === 0) {
        await conn.query(
          'INSERT INTO branch_master (Branch_code, Branch, Address, UserId, UsrSeleted, Branch_ID) VALUES (?, ?, ?, ?, ?, ?)',
          [bCode, name, addr, '0', 0, bId]
        );
      } else {
        for (const uid of cleanUsers) {
          const prev = backDateByUser.get(String(uid));
          await conn.query(
            'INSERT INTO branch_master (Branch_code, Branch, Address, UserId, UsrSeleted, Branch_ID, BackDate, FixDate, CheckDays) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [bCode, name, addr, String(uid), 1, bId, prev?.BackDate ?? null, prev?.FixDate ?? null, prev?.CheckDays ?? null]
          );
        }
      }

      if (prevName && prevName !== name) {
        await conn.query('UPDATE agent_master SET Branch = ? WHERE Branch = ?', [name, prevName]);
        await conn.query('UPDATE center_master SET Branch = ? WHERE Branch = ?', [name, prevName]);
        await conn.query('UPDATE client_settled SET branch = ? WHERE branch = ?', [name, prevName]);
        await conn.query('UPDATE loancarduser SET branchName = ? WHERE branchName = ?', [name, prevName]);
        await conn.query('UPDATE memberdetails SET Branch = ? WHERE Branch = ?', [name, prevName]);
        await conn.query('UPDATE payment_det SET Branch = ? WHERE Branch = ?', [name, prevName]);
        await conn.query('UPDATE purchase_details SET Branch = ? WHERE Branch = ?', [name, prevName]);
        if (bId) {
          await conn.query('UPDATE accounts_head SET Branch = ? WHERE Branch_ID = ?', [name, bId]);
        }
      }
      return { branchCode: bCode, message: `Record Saved Successfully and branch Code is ${bCode}!` };
    }

    // Create new branch + default center + 5 default Accounts_Head ledgers
    const nextIds = await getNextBranchCodeAndId(conn);
    bCode = nextIds.branchCode;
    bId = nextIds.branchId;
    const centerCode = await getNextCenterCode(conn, bId);

    const cleanUsers = (selectedUserIds || []).filter((u) => String(u || '').trim() !== '');
    if (cleanUsers.length === 0) {
      await conn.query(
        'INSERT INTO branch_master (Branch_code, Branch, Address, UserId, UsrSeleted, Branch_ID) VALUES (?, ?, ?, ?, ?, ?)',
        [bCode, name, addr, '0', 0, bId]
      );
    } else {
      for (const uid of cleanUsers) {
        await conn.query(
          'INSERT INTO branch_master (Branch_code, Branch, Address, UserId, UsrSeleted, Branch_ID) VALUES (?, ?, ?, ?, ?, ?)',
          [bCode, name, addr, String(uid), 1, bId]
        );
      }
    }

    await conn.query(
      `INSERT INTO center_master (Branch_ID, Branch, Center_code, Center_Name, Address, Meettime, CenterOff)
       VALUES (?, ?, ?, ?, ?, '', '09999999')`,
      [bId, name, centerCode, `Center_${name}`, addr]
    );

    const defaultHeads = [
      { accountName: 'Loan Expenses', groupCode: 1, groupName: 'Indirect Expense' },
      { accountName: 'Cash', groupCode: 7, groupName: 'Cash Accounts' },
      { accountName: 'Emi Collection', groupCode: 6, groupName: 'Indirect Income' },
      { accountName: 'Customer Registration Fee', groupCode: 6, groupName: 'Indirect Income' },
      { accountName: 'Loan Charges', groupCode: 6, groupName: 'Indirect Income' },
    ];
    for (const h of defaultHeads) {
      const acCode = await nextAccountCode(conn, '1');
      await conn.query(
        `INSERT INTO accounts_head (
           account_code, account_name, group_code, group_name, refer_code, refer_name, short_name,
           credit_days, credit_limit, local, central, tin, pan, opening_amt, opening_type,
           name, area, address, city, pin, gender, occupation, spouse, children, dob, age, anniversery,
           phone, mail, otherinfo, office_phn, mobile, std_no, isd_no, fax, email, web, others,
           comapanyid, userid, entrydate, Form_C, Form_D, Form_E1C, Branch_ID, Branch, IsActive
         ) VALUES (
           ?, ?, ?, ?, 0, '', '', 0, 0, '', '', '', '', 0, 'Debit',
           '', '', '', '', 0, 'Select', 'Select', '', '', '1900-01-01', 0, '1900-01-01',
           '', '', '', '', '', '', '', '', '', '', '',
           '1', '', DATE_SUB(CURDATE(), INTERVAL 1 DAY), 0, 0, 0, ?, ?, 1
         )`,
        [acCode, h.accountName, h.groupCode, h.groupName, bId, name]
      );
    }

    return { branchCode: bCode, message: `Record Saved Successfully and branch Code is ${bCode}!` };
  });
}

async function deleteBranch(branchCode) {
  await withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT Branch FROM branch_master WHERE Branch_code = ? LIMIT 1', [String(branchCode)]);
    const branchName = rows[0]?.Branch || '';
    await conn.query('DELETE FROM branch_master WHERE Branch_code = ?', [String(branchCode)]);
    if (branchName) {
      await conn.query('DELETE FROM center_master WHERE Branch = ?', [branchName]);
    }
  });
  return 'Record Deleted Successfully !';
}

// ---------- 3. Center Master (AddCenter.aspx) ----------
async function getCentersData(username, branchId = '') {
  const rights = await getCallerRights(username);
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: true });
  const branches = scope.branches;
  const activeBranchId = scope.effectiveBranchId && scope.effectiveBranchId !== 'All'
    ? scope.effectiveBranchId
    : (branches[0]?.Branch_ID || '');
  let nextCenterCode = '';
  let collectors = [];
  if (activeBranchId) {
    nextCenterCode = await withTransaction((conn) => getNextCenterCode(conn, activeBranchId));
    const [bRow] = await pool.query('SELECT DISTINCT Branch FROM branch_master WHERE Branch_ID = ? LIMIT 1', [activeBranchId]);
    const bName = bRow[0]?.Branch || '';
    const [foRows] = await pool.query(
      `SELECT FO_ID, CONCAT(FO_ID, '; ', Name) AS FO_ID_Name
       FROM agent_master
       WHERE Branch IN ('All', ?)
       ORDER BY Name`,
      [bName]
    );
    collectors = foRows;
  }

  const centerClause = buildBranchInClause('Branch_ID', scope.isAdmin ? null : scope.allowedBranchIds);
  const rows = rights.readRecord
    ? (await pool.query(
        `SELECT Branch_ID, Branch, Center_code, Center_Name, Address, Meettime, CenterOff, CenterType
         FROM center_master WHERE 1=1${centerClause.clause} ORDER BY Branch, Center_code`,
        centerClause.params
      ))[0]
    : [];

  return { ...getTimeHeaders(), rights, branches, isAdmin: scope.isAdmin, selectedBranchId: activeBranchId, nextCenterCode, collectors, rows };
}

async function saveCenter({ branchId, centerCode, centerName, address, meettime, centerOff, centerType, isEdit = false }) {
  const bId = String(branchId || '').trim();
  const cName = String(centerName || '').trim();
  if (!bId || !cName) throw new Error('Branch and Center Name are required.');

  return withTransaction(async (conn) => {
    const [bRows] = await conn.query('SELECT DISTINCT Branch FROM branch_master WHERE Branch_ID = ? LIMIT 1', [bId]);
    const bName = bRows[0]?.Branch || '';
    const cCode = isEdit && centerCode ? String(centerCode).trim() : await getNextCenterCode(conn, bId);

    const [exist] = await conn.query('SELECT COUNT(1) AS cnt FROM center_master WHERE Center_code = ? AND Branch_ID = ?', [cCode, bId]);
    if (Number(exist[0].cnt) > 0) {
      await conn.query('DELETE FROM center_master WHERE Center_code = ? AND Branch_ID = ?', [cCode, bId]);
    }

    await conn.query(
      `INSERT INTO center_master (Branch_ID, Branch, Center_code, Center_Name, Address, Meettime, CenterOff, CenterType)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [bId, bName, cCode, cName, String(address || ''), String(meettime || ''), String(centerOff || ''), String(centerType || '')]
    );
    return { centerCode: cCode, message: `Record Saved Successfully and Center Code is ${cCode}` };
  });
}

async function deleteCenter(branchId, centerCode) {
  const [cRows] = await pool.query('SELECT Center_Name FROM center_master WHERE Center_code = ? AND Branch_ID = ? LIMIT 1', [String(centerCode), String(branchId)]);
  const cName = cRows[0]?.Center_Name || '';
  if (cName) {
    const [used] = await pool.query('SELECT COUNT(1) AS cnt FROM memberdetails WHERE Center_Name = ?', [cName]);
    if (Number(used[0].cnt) > 0) {
      return { ok: false, message: 'Record cannot be Deleted..Entry exists in secondary Record !' };
    }
  }
  await pool.query('DELETE FROM center_master WHERE Center_code = ? AND Branch_ID = ?', [String(centerCode), String(branchId)]);
  return { ok: true, message: 'Record Deleted Successfully !' };
}

// ---------- 4. Designation Master (AddDesignation.aspx) ----------
async function getDesignationsData(username) {
  const rights = await getCallerRights(username);
  const rows = rights.readRecord
    ? (await pool.query('SELECT DesRank, Position FROM designation_master ORDER BY DesRank ASC'))[0]
    : [];
  return { ...getTimeHeaders(), rights, rows };
}

async function saveDesignation({ desRank, position, oldPosition = '' }) {
  const rank = Number(desRank);
  const pos = String(position || '').trim();
  if (!Number.isFinite(rank) || !pos) throw new Error('Rank and Designation Name are required.');

  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM designation_master WHERE DesRank = ?', [rank]);
    await conn.query('INSERT INTO designation_master (DesRank, Position) VALUES (?, ?)', [rank, pos]);
    if (oldPosition) {
      await conn.query('UPDATE agent_master SET position = ?, DesiRank = ? WHERE position = ?', [pos, rank, oldPosition]);
    }
  });
  return 'Record Saved Successfully !';
}

async function deleteDesignation(desRank) {
  const rank = Number(desRank);
  const [used] = await pool.query('SELECT COUNT(1) AS cnt FROM agent_master WHERE DesiRank = ?', [rank]);
  if (Number(used[0].cnt) > 0) {
    return { ok: false, message: 'Record cannot be Deleted..Entry exists in secondary Record !' };
  }
  await pool.query('DELETE FROM designation_master WHERE DesRank = ?', [rank]);
  return { ok: true, message: 'Record Deleted Successfully !' };
}

// ---------- 5. Loan Type Master (AddLoanType.aspx, reconstructing Sp_LoanTypeDetails) ----------
async function getLoanTypesData(username) {
  const rights = await getCallerRights(username);
  const rows = rights.readRecord
    ? (await pool.query('SELECT Lid AS Tid, Lid, LoanType, LoanCode FROM tbl_loantypemaster ORDER BY Lid'))[0]
    : [];
  return { ...getTimeHeaders(), rights, rows };
}

async function saveLoanType({ tid, loanType, loanCode = '' }) {
  const name = String(loanType || '').trim();
  if (!name) throw new Error('Loan Type is required.');
  if (tid) {
    await pool.query('UPDATE tbl_loantypemaster SET LoanType = ?, LoanCode = ? WHERE Lid = ?', [name, loanCode || null, Number(tid)]);
    return 'Record Updated Successfully !';
  }
  const [dup] = await pool.query('SELECT COUNT(1) AS cnt FROM tbl_loantypemaster WHERE UPPER(LoanType) = UPPER(?)', [name]);
  if (Number(dup[0].cnt) > 0) {
    throw new Error('Loan Type already exists !');
  }
  await pool.query('INSERT INTO tbl_loantypemaster (LoanType, LoanCode) VALUES (?, ?)', [name, loanCode || null]);
  return 'Record Saved Successfully !';
}

async function deleteLoanType(tid) {
  const lid = Number(tid);
  const [u1] = await pool.query('SELECT COUNT(1) AS cnt FROM loanproduct_master WHERE ProductType = ?', [String(lid)]);
  const [u2] = await pool.query('SELECT COUNT(1) AS cnt FROM product_master WHERE LoanPlanType = ?', [String(lid)]);
  if (Number(u1[0].cnt) > 0 || Number(u2[0].cnt) > 0) {
    return { ok: false, message: 'Record cannot be Deleted..Entry exists in secondary Record !' };
  }
  await pool.query('DELETE FROM tbl_loantypemaster WHERE Lid = ?', [lid]);
  return { ok: true, message: 'Record Deleted Successfully !' };
}

// ---------- 6. Loan Plan Master (LoanPlanMaster.aspx, reconstructing sp_AddLoanPlan) ----------
async function getLoanPlanMasterData(username) {
  const rights = await getCallerRights(username);
  const [loanTypes] = await pool.query('SELECT Lid, LoanType FROM tbl_loantypemaster ORDER BY Lid');
  const rows = rights.readRecord
    ? (await pool.query(
        `SELECT lp.*, COALESCE(lt.LoanType, lp.ProductType) AS LoanType
         FROM loanproduct_master lp
         LEFT JOIN tbl_loantypemaster lt ON CAST(lt.Lid AS CHAR) COLLATE utf8mb4_general_ci = lp.ProductType COLLATE utf8mb4_general_ci
         WHERE lp.IsActive = 1
         ORDER BY lp.EntryId`
      ))[0]
    : [];
  return { ...getTimeHeaders(), rights, loanTypes, rows };
}

async function getLoanPlanRates(productId, username) {
  if (!(await getCallerRights(username)).readRecord) throw new Error('Read access required');
  const [interestRates] = await pool.query('SELECT * FROM tbl_loanintrestrates WHERE ProductID = ? ORDER BY EntryId', [String(productId)]);
  const [feeRates] = await pool.query('SELECT * FROM tbl_loanfeesrates WHERE ProductID = ? ORDER BY EntryId', [String(productId)]);
  return { interestRates, feeRates };
}

async function archiveLoanPlan(id, username) {
  if (!(await getCallerRights(username)).deleteRecord) throw new Error('Delete access required');
  const [result] = await pool.query('UPDATE loanproduct_master SET IsActive=0 WHERE ProductID=? AND IsActive=1', [String(id)]);
  if (!result.affectedRows) throw new Error('Plan no longer active');
}

async function saveLoanPlanMaster(payload, username) {
  const editId = String(payload.productId || '');
  const access = await getCallerRights(username);
  if (!(editId ? access.modifyRecord : access.addRecord)) throw new Error('Plan save access required');
  const valid = (n,scale=2) => {
    if (!/^\d+(?:\.\d+)?$/.test(String(n)) || new Decimal(n).decimalPlaces()>scale) throw new Error('Invalid amount or rate');
  };
  const {
    productType,
    prodName,
    minLoanAmount = 0,
    maxLoanAmount = 0,
    lateFeesPer = 0,
    lessThan500LateFees = 0,
    moreThan500LateFees = 0,
    graceDay = 0,
    insuranceFees = 0,
    legalCharge = 0,
    foreCloser = 0,
    intrestMethod = 'Flat',
    interestRows = [],
    feeRows = [],
  } = payload;

  if (!Array.isArray(interestRows) || !Array.isArray(feeRows)) throw new Error('Invalid rates');
  for (const n of [maxLoanAmount, minLoanAmount, lateFeesPer,lessThan500LateFees,moreThan500LateFees,legalCharge,insuranceFees,foreCloser]) valid(n);
  valid(graceDay,0);
  if (+maxLoanAmount<=0 || +minLoanAmount>+maxLoanAmount || !['Flat','Reducing','Interest'].includes(intrestMethod)) throw new Error('Check amount and interest method');
  for (const r of interestRows) { valid(r.annualIntrestPer); valid(r.collectionPer); }
  for (const r of feeRows) { valid(r.loanProcFeesPer,5); valid(r.docChargePer,5); valid(r.gstPer,5); }
  if (!interestRows.length) throw new Error('Please add at least one Interest Rate row.');
  if (!feeRows.length) throw new Error('Please add at least one Processing Fee row.');
  if (!productType || !prodName) throw new Error('Product Type and Plan Name are required.');

  return withTransaction(async (conn) => {
    const [types] = await conn.query('SELECT LoanType FROM tbl_loantypemaster WHERE Lid=? FOR UPDATE',[String(productType)]);
    if (!types.length) throw new Error('Unknown loan type');
    let productId = editId;
    const values=[maxLoanAmount,lessThan500LateFees,moreThan500LateFees,lateFeesPer,graceDay,legalCharge,foreCloser,intrestMethod];
    if (editId) {
      const [plans]=await conn.query('SELECT * FROM loanproduct_master WHERE ProductID=? AND IsActive=1 FOR UPDATE',[editId]);
      if (plans.length!==1 || String(plans[0].ProductType)!==String(productType) || plans[0].Prod_Name!==prodName || +plans[0].MinLoanAmount>+maxLoanAmount) throw new Error('Invalid or inactive plan');
      await conn.query('UPDATE loanproduct_master SET MaxLoanAmount=?,LessThan500LateFees=?,MoreThan500LateFees=?,LateFeesPer=?,GraceDay=?,LegalCharge=?,ForeCloser=?,IntrestMethod=? WHERE ProductID=?',[...values,editId]);
    } else {
      if(types[0].LoanType!==prodName) throw new Error('Select a valid loan type');
      const [existing]=await conn.query('SELECT EntryId FROM loanproduct_master WHERE ProductType=? AND IsActive=1 FOR UPDATE',[String(productType)]);
      if(existing.length) throw new Error('Plan already exists. Use Edit.');
      const [next]=await conn.query('SELECT IFNULL(MAX(EntryId),0)+1 nextId FROM loanproduct_master FOR UPDATE');
      productId='P0'+next[0].nextId;
      await conn.query('INSERT INTO loanproduct_master (ProductType,ProductID,Prod_Name,MinLoanAmount,InsuranceFees,MaxLoanAmount,LessThan500LateFees,MoreThan500LateFees,LateFeesPer,GraceDay,LegalCharge,ForeCloser,IntrestMethod,EntryDate,EntryBy,IsActive) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(3),?,1)',[productType,productId,prodName,minLoanAmount,insuranceFees,...values,username]);
    }
    // Keep unchanged rate IDs and creation metadata intact.
    for (const [table,rows,original,keys] of [
      ['tbl_loanintrestrates',interestRows,payload.interestIds,['annualIntrestPer','collectionPer']],
      ['tbl_loanfeesrates',feeRows,payload.feeIds,['loanProcFeesPer','docChargePer','gstPer']]
    ]) {
      const [saved]=await conn.query(`SELECT * FROM ${table} WHERE ProductID=? ORDER BY EntryId FOR UPDATE`,[productId]);
      if (JSON.stringify(saved.map(r=>String(r.EntryId)))!==JSON.stringify(original||[])) throw new Error('Rates changed. Reload the plan.');
      const keep = new Set();
      for(const row of rows){
        if(!row.id) continue;
        const old=saved.find(r=>String(r.EntryId)===row.id);
        if(!old || keep.has(row.id) || keys.some(k=>+row[k]!==+old[k === 'gstPer' ? 'GSTPer' : k[0].toUpperCase()+k.slice(1)])) throw new Error('Invalid saved rate');
        keep.add(row.id);
      }
      for(const old of saved) if(!keep.has(String(old.EntryId))) await conn.query(`DELETE FROM ${table} WHERE ProductID=? AND EntryId=?`,[productId,old.EntryId]);
    }
    for (const ir of interestRows) {
      if(ir.id) continue;
      const ann = new Decimal(ir.annualIntrestPer || 0);
      const coll = new Decimal(ir.collectionPer || 0);
      const totalRoi = ann.plus(coll);
      await conn.query(
        `INSERT INTO tbl_loanintrestrates (ProductID, Prod_Name, AnnualIntrestPer, CollectionPer, TotalIntrestPer, EntryDate, EntryBy)
         VALUES (?, ?, ?, ?, ?, NOW(3), ?)`,
        [productId, String(prodName).trim(), ann.toFixed(2), coll.toFixed(2), totalRoi.toFixed(2), username]
      );
    }

    for (const fr of feeRows) {
      if(fr.id) continue;
      const pf = new Decimal(fr.loanProcFeesPer || 0);
      const dc = new Decimal(fr.docChargePer || 0);
      const gst = new Decimal(fr.gstPer || 0);
      // GST is included in the document charge.
      const totalPf = pf.plus(dc);
      await conn.query(
        `INSERT INTO tbl_loanfeesrates (ProductID, Prod_Name, LoanProcFeesPer, GSTPer, TotalProcFeesWithGSTPer, DocChargePer, EntryDate, EntryBy)
         VALUES (?, ?, ?, ?, ?, ?, NOW(3), ?)`,
        [productId, String(prodName).trim(), pf.toFixed(5), gst.toFixed(5), totalPf.toFixed(5), dc.toFixed(5), username]
      );
    }

    return { productId, message: 'Record Update Successfully !' };
  });
}

// ---------- 7. Add Plan Charge (AddPlanLoan.aspx, reconstructing proc_getplandetail) ----------
async function getPlanChargesData(username) {
  const rights = await getCallerRights(username);
  const [loanTypes] = await pool.query('SELECT Lid, LoanType FROM tbl_loantypemaster ORDER BY Lid');
  const rows = rights.readRecord
    ? (await pool.query(
        `SELECT pm.*, COALESCE(lt.LoanType, lm.LoanType, pm.LoanPlanType) AS LoanType,
                IFNULL(pm.ProductStatus, 'On') AS Statusofproduct
         FROM product_master pm
         LEFT JOIN tbl_loantypemaster lt ON CAST(lt.Lid AS CHAR) COLLATE utf8mb4_general_ci = pm.LoanPlanType COLLATE utf8mb4_general_ci
         LEFT JOIN loantypemaster lm ON CAST(lm.Tid AS CHAR) COLLATE utf8mb4_general_ci = pm.LoanPlanType COLLATE utf8mb4_general_ci
         ORDER BY pm.SNo DESC`
      ))[0]
    : [];
  return { ...getTimeHeaders(), rights, loanTypes, rows };
}

async function savePlanCharge(payload, username) {
  const p = payload;
  return withTransaction(async (conn) => {
    if (p.productId) {
      await conn.query(
        `UPDATE product_master SET
           Prod_Name = ?, Intrest_Rate = ?, LoanPlanType = ?, MinLoanAmount = ?, MaxLoanAmount = ?,
           MinAge = ?, GranceDay = ?, processfeetype = ?, LoanProcessingFee = ?, LoanSecurityPer = ?,
           LLPDaysPer = ?, LLPWeekPer = ?, LLPMonthPer = ?, LoanProcessingPer = ?, CBCAmount = ?,
           ForeCloser = ?, LateFeesType = ?, LateFee = ?, Documentchargetype = ?, Documentationcharge = ?,
           LegalCharge = ?, CollectionCharge = ?, Collectionchargetype = ?, IntrestMethod = ?, InsuranceAmt = ?,
           Bouncingcharge = ?, Bouncingchargetype = ?, GSTcharge = ?, GSTtype = ?,
           MonitoniumMonth = ?, MonitoniumWeek = ?, MonitoniumDay = ?
         WHERE ProductID = ?`,
        [
          p.prodName, p.annualIntRate || 0, p.loanPlanType, p.minLoanAmount || 0, p.maxLoanAmount || 0,
          p.minAge || 30, p.graceDay || 0, p.processFeeType || '', p.loanProcessingFee || 0, p.loanSecurityPer || 0,
          p.llpDaysPer || 0, p.llpWeekPer || 0, p.llpMonthPer || 0, p.loanProcessingPer || 0, p.cbcAmount || 0,
          p.foreCloser || 0, p.lateFeesType || '', p.lateFee || 0, p.documentChargeType || '', p.documentationCharge || 0,
          p.legalCharge || 0, p.collectionCharge || 0, p.collectionChargeType || '', p.intrestMethod || 'Flat', p.insuranceAmt || 0,
          p.bouncingCharge || 0, p.bouncingChargeType || '', p.gstCharge || 0, p.gstType || '',
          Number(p.monitoniumMonth || 0), Number(p.monitoniumWeek || 0), Number(p.monitoniumDay || 0),
          p.productId,
        ]
      );
      return 'Record Update Successfully !';
    }

    const [maxRows] = await conn.query('SELECT IFNULL(MAX(SNo), 0) + 1 AS nextNo FROM product_master FOR UPDATE');
    const prodId = `P0${maxRows[0].nextNo}`;
    await conn.query(
      `INSERT INTO product_master (
         ProductID, Prod_Name, Intrest_Rate, LoanPlanType, MinLoanAmount, MaxLoanAmount,
         MinAge, GranceDay, LoanProcessingFee, LoanSecurityPer, LLPDaysPer, LLPWeekPer, LLPMonthPer,
         LoanProcessingPer, CBCAmount, ForeCloser, EntryDate, EntryBy, LateFeesType, LateFee,
         Documentchargetype, Documentationcharge, LegalCharge, CollectionCharge, IntrestMethod, InsuranceAmt,
         Bouncingcharge, Bouncingchargetype, GSTcharge, GSTtype, MonitoniumMonth, MonitoniumWeek, MonitoniumDay,
         processfeetype, Collectionchargetype, ProductStatus
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'On')`,
      [
        prodId, p.prodName, p.annualIntRate || 0, p.loanPlanType, p.minLoanAmount || 0, p.maxLoanAmount || 0,
        p.minAge || 30, p.graceDay || 0, p.loanProcessingFee || 0, p.loanSecurityPer || 0, p.llpDaysPer || 0, p.llpWeekPer || 0, p.llpMonthPer || 0,
        p.loanProcessingPer || 0, p.cbcAmount || 0, p.foreCloser || 0, username, p.lateFeesType || '', p.lateFee || 0,
        p.documentChargeType || '', p.documentationCharge || 0, p.legalCharge || 0, p.collectionCharge || 0, p.intrestMethod || 'Flat', p.insuranceAmt || 0,
        p.bouncingCharge || 0, p.bouncingChargeType || '', p.gstCharge || 0, p.gstType || '', Number(p.monitoniumMonth || 0), Number(p.monitoniumWeek || 0), Number(p.monitoniumDay || 0),
        p.processFeeType || '', p.collectionChargeType || '',
      ]
    );
    return 'Record Saved Successfully !';
  });
}

async function togglePlanStatus(productId, status) {
  const nextStatus = status === 'On' ? 'On' : 'Off';
  await pool.query('UPDATE product_master SET ProductStatus = ? WHERE ProductID = ?', [nextStatus, String(productId)]);
  return 'Record Updated Successfully !';
}

function calculatePlanLoanEmi({ loanAmount, interestRate, tenure, duration = 'Annually', insMode }) {
  if (insMode === 'Fortnight' && duration === 'Monthly') {
    throw new Error('Fortnight Calculate with Yearly Time Period Duration!');
  }
  const amt = new Decimal(loanAmount || 0);
  const rate = new Decimal(interestRate || 0);
  const ten = new Decimal(tenure || 0);
  const modeLower = String(insMode || '').toLowerCase();

  let numIns = 0;
  let intAmt = new Decimal(0);
  if (modeLower === 'weekly') {
    numIns = duration === 'Annually'
      ? ten.toNumber() * 52
      : Math.round(ten.toNumber() * 4.33);
    intAmt = amt.times(rate).div(100).div(52).times(numIns);
  } else if (modeLower === 'semi-monthly') {
    numIns = duration === 'Annually' ? ten.toNumber() * 24 : ten.toNumber() * 2;
    intAmt = amt.times(rate).div(100).div(24).times(numIns);
  } else if (modeLower === 'monthly') {
    numIns = duration === 'Annually' ? ten.toNumber() * 12 : ten.toNumber();
    intAmt = amt.times(rate).div(100).div(12).times(numIns);
  } else if (modeLower === 'daily') {
    numIns = duration === 'Annually' ? ten.toNumber() * 360 : ten.toNumber() * 30;
    intAmt = amt.times(rate).div(100).div(360).times(numIns);
  } else if (modeLower === 'biweekly') {
    numIns = duration === 'Annually' ? ten.toNumber() * 30 : ten.toNumber() * 2;
    intAmt = amt.times(rate).div(100).div(30).times(numIns);
  }

  const totalRepayment = intAmt.plus(amt);
  const divisor = numIns === 0 ? 1 : numIns;
  const emiAmount = totalRepayment.div(divisor).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);

  return {
    interestAmount: intAmt.toFixed(2),
    totalRepayment: totalRepayment.toFixed(2),
    noOfInstallments: String(numIns),
    emiAmount: emiAmount.toFixed(0),
  };
}

// ---------- 8. Reducing EMI Plan & Schedule (AddPlan.aspx / Addplanloanemi) ----------
function calculateAmortizationSchedule({ planAmount, roi, perYearPayments }) {
  const principal = new Decimal(planAmount || 0);
  const rate = new Decimal(roi || 0);
  const periods = Number(perYearPayments || 0);
  if (periods <= 0 || principal.lte(0)) {
    return [];
  }
  const denom = new Decimal(periods * 100);
  const periodicRate = rate.div(denom);
  // Matches AddPlan.cs L418-423 AwayFromZero
  const factor = Decimal.pow(periodicRate.plus(1), periods);
  const oneMinusInv = new Decimal(1).minus(new Decimal(1).div(factor));
  let emi = principal.times(periodicRate).div(oneMinusInv).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  let bal = principal;
  const rows = [];
  for (let i = 1; i <= periods; i += 1) {
    let schPay = emi;
    let interest;
    let prin;
    if (schPay.lte(bal)) {
      interest = bal.times(rate).div(100).div(periods).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      prin = schPay.minus(interest);
      bal = bal.minus(prin).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    } else {
      schPay = bal;
      interest = bal.times(rate).div(100).div(periods).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      prin = schPay.minus(interest);
      bal = new Decimal(0);
    }
    rows.push({
      sNo: i,
      schPay: schPay.toFixed(2),
      principal: prin.toFixed(2),
      interest: interest.toFixed(2),
      total: prin.plus(interest).toFixed(2),
      endBal: bal.toFixed(2),
    });
  }
  return rows;
}

async function saveEmiPlan({ planName, planAmount, roi, perYearPayments, insMode, schedule }) {
  if (!schedule || !schedule.length) throw new Error('No Installments Found!');
  return withTransaction(async (conn) => {
    const [dup] = await conn.query('SELECT COUNT(1) AS cnt FROM product_master WHERE Prod_Amo = ? AND Prod_Name = ?', [planAmount, planName]);
    if (Number(dup[0].cnt) > 0) throw new Error('This plan is Already exist !');
    const [maxRows] = await conn.query('SELECT IFNULL(MAX(SNo), 0) + 1 AS nextNo FROM product_master FOR UPDATE');
    const prodId = `P0${maxRows[0].nextNo}`;
    const instAmt = schedule[0].total;
    await conn.query(
      `INSERT INTO product_master (ProductID, Prod_Name, Prod_Amo, Inst_Amo, no_of_ins, ins_mode, Intrest_Rate, ProductStatus)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'On')`,
      [prodId, planName, planAmount, instAmt, Number(perYearPayments), insMode, roi]
    );
    for (const r of schedule) {
      await conn.query(
        'INSERT INTO loancard (sNo, Prod_Name, Princepal, Interest, Total, Prod_Amo) VALUES (?, ?, ?, ?, ?, ?)',
        [Number(r.sNo), planName, r.principal, r.interest, r.total, planAmount]
      );
    }
    return 'Record Saved Successfully !';
  });
}

// ---------- 9. Fees Master (FeesMaster.aspx) ----------
async function getFeesData(username) {
  const rights = await getCallerRights(username);
  const [regFees] = await pool.query('SELECT RegFees FROM memregfee_master');
  const [agentFees] = await pool.query('SELECT AgentFees FROM agentfee_master');
  const [shareFees] = await pool.query('SELECT ShareFees, Inclusive FROM sharefee_master');
  return { ...getTimeHeaders(), rights, regFees, agentFees, shareFees };
}

async function saveFee(kind, value, inclusive = false) {
  const amt = new Decimal(value || 0).toFixed(2);
  await withTransaction(async (conn) => {
    if (kind === 'reg') {
      await conn.query('DELETE FROM memregfee_master');
      await conn.query('INSERT INTO memregfee_master (RegFees) VALUES (?)', [amt]);
    } else if (kind === 'agent') {
      await conn.query('DELETE FROM agentfee_master');
      await conn.query('INSERT INTO agentfee_master (AgentFees) VALUES (?)', [amt]);
    } else if (kind === 'share') {
      await conn.query('DELETE FROM sharefee_master');
      await conn.query('INSERT INTO sharefee_master (ShareFees, Inclusive) VALUES (?, ?)', [amt, inclusive ? 1 : 0]);
    }
  });
  return 'Record Saved Successfully !';
}

async function deleteFee(kind, value) {
  const amt = new Decimal(value || 0).toFixed(2);
  if (kind === 'reg') {
    const [u] = await pool.query('SELECT COUNT(1) AS cnt FROM memberdetails WHERE RegFees = ?', [amt]);
    if (Number(u[0].cnt) > 0) return { ok: false, message: 'Record Exist Against another table..Cannot be deleted !' };
    await pool.query('DELETE FROM memregfee_master WHERE RegFees = ?', [amt]);
  } else if (kind === 'agent') {
    const [u] = await pool.query('SELECT COUNT(1) AS cnt FROM agent_master WHERE AgentFees = ?', [amt]).catch(() => [[{ cnt: 0 }]]);
    if (Number(u[0].cnt) > 0) return { ok: false, message: 'Record Exist Against another table..Cannot be deleted !' };
    await pool.query('DELETE FROM agentfee_master WHERE AgentFees = ?', [amt]);
  } else if (kind === 'share') {
    const [u] = await pool.query('SELECT COUNT(1) AS cnt FROM memberdetails WHERE ShareFees = ?', [amt]);
    if (Number(u[0].cnt) > 0) return { ok: false, message: 'Record Exist Against another table..Cannot be deleted !' };
    await pool.query('DELETE FROM sharefee_master WHERE ShareFees = ?', [amt]);
  }
  return { ok: true, message: 'Record Deleted Successfully !' };
}

// ---------- 10. Other Master (OtherMaster.aspx) ----------
async function getOthersData(username) {
  const rights = await getCallerRights(username);
  const [purposes] = await pool.query('SELECT Purpose FROM purpose_master ORDER BY Purpose');
  const [reasons] = await pool.query('SELECT Reason FROM reason_master ORDER BY Reason');
  const [identities] = await pool.query('SELECT Identity_Pr FROM identity_master ORDER BY Identity_Pr');
  const [relations] = await pool.query('SELECT Relation, RelationCode FROM relation_master ORDER BY Relation');
  return { ...getTimeHeaders(), rights, purposes, reasons, identities, relations };
}

async function saveOther(kind, value) {
  const v = String(value || '').trim();
  if (!v) throw new Error('Value is required.');
  await withTransaction(async (conn) => {
    if (kind === 'purpose') {
      await conn.query('DELETE FROM purpose_master WHERE Purpose = ?', [v]);
      await conn.query('INSERT INTO purpose_master (Purpose) VALUES (?)', [v]);
    } else if (kind === 'reason') {
      await conn.query('DELETE FROM reason_master WHERE Reason = ?', [v]);
      await conn.query('INSERT INTO reason_master (Reason) VALUES (?)', [v]);
    } else if (kind === 'identity') {
      await conn.query('DELETE FROM identity_master WHERE Identity_Pr = ?', [v]);
      await conn.query('INSERT INTO identity_master (Identity_Pr) VALUES (?)', [v]);
    } else if (kind === 'relation') {
      await conn.query('DELETE FROM relation_master WHERE Relation = ?', [v]);
      await conn.query('INSERT INTO relation_master (Relation) VALUES (?)', [v]);
    }
  });
  return 'Record Saved Successfully !';
}

async function deleteOther(kind, value) {
  const v = String(value || '').trim();
  if (kind === 'purpose') {
    const [u] = await pool.query('SELECT COUNT(1) AS cnt FROM memberdetails WHERE purpose = ?', [v]);
    if (Number(u[0].cnt) > 0) return { ok: false, message: 'Record Exist Against another table..Cannot be deleted !' };
    await pool.query('DELETE FROM purpose_master WHERE Purpose = ?', [v]);
  } else if (kind === 'reason') {
    const [u] = await pool.query('SELECT COUNT(1) AS cnt FROM apprdisapentry WHERE DisReason = ?', [v]).catch(() => [[{ cnt: 0 }]]);
    if (Number(u[0].cnt) > 0) return { ok: false, message: 'Record Exist Against another table..Cannot be deleted !' };
    await pool.query('DELETE FROM reason_master WHERE Reason = ?', [v]);
  } else if (kind === 'identity') {
    const [u] = await pool.query('SELECT COUNT(1) AS cnt FROM memberdetails WHERE identity_pr = ?', [v]);
    if (Number(u[0].cnt) > 0) return { ok: false, message: 'Record Exist Against another table..Cannot be deleted !' };
    await pool.query('DELETE FROM identity_master WHERE Identity_Pr = ?', [v]);
  } else if (kind === 'relation') {
    const [u] = await pool.query('SELECT COUNT(1) AS cnt FROM memberdetails WHERE Relation = ?', [v]);
    if (Number(u[0].cnt) > 0) return { ok: false, message: 'Record Exist Against another table..Cannot be deleted !' };
    await pool.query('DELETE FROM relation_master WHERE Relation = ?', [v]);
  }
  return { ok: true, message: 'Record Deleted Successfully !' };
}

// ---------- 11. Software Timings (AddSoftTiming.aspx) ----------
async function getSoftTimingData(username) {
  const rights = await getCallerRights(username);
  const [rows] = await pool.query('SELECT timeIn, TimeOut, ActiveTime FROM softwaretiming LIMIT 1');
  const current = rows[0] ? { timeIn: rows[0].timeIn || '09', timeOut: rows[0].TimeOut || '19', activeTime: Number(rows[0].ActiveTime) === 1 } : { timeIn: '09', timeOut: '19', activeTime: false };
  return { ...getTimeHeaders(), rights, current };
}

async function saveSoftTiming({ timeIn, timeOut, activeTime }) {
  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM softwaretiming');
    await conn.query('INSERT INTO softwaretiming (timeIn, TimeOut, ActiveTime) VALUES (?, ?, ?)', [String(timeIn || '09'), String(timeOut || '19'), activeTime ? 1 : 0]);
  });
  return 'Record Saved Successfully';
}

// ---------- 12. Back Date Entries (BackDateEntries.aspx & BackDateEntriesNew.aspx) ----------
function makeHttpError(message, status) {
  return Object.assign(new Error(message), { status });
}

function assertBackDateTarget(code, name = '') {
  if (Number(code) === 1 || String(name).trim().toLowerCase() === 'superadmin') {
    throw makeHttpError('Super Admin back-date access is automatic and cannot be edited.', 403);
  }
}

async function getBackDateData(username) {
  const rights = await getCallerRights(username);
  const [[users], [branches], [rows]] = await Promise.all([
    pool.query(
      `SELECT u.user_code,
              TRIM(u.username) AS username,
              IFNULL(u.group_name, '') AS group_name,
              IFNULL(u.Role_Id, 0) AS Role_Id,
              IFNULL(u.BackDays, 0) AS BackDays,
              DATE_FORMAT(u.BackAccessDate, '%d-%b-%Y %h:%i %p') AS BackAccessDate,
              GROUP_CONCAT(DISTINCT TRIM(bm.Branch) ORDER BY TRIM(bm.Branch) SEPARATOR ', ') AS AssignedBranches
       FROM user_administration u
       LEFT JOIN branch_master bm ON bm.UserId = u.user_code
       WHERE IFNULL(u.group_name, '') != 'Customer'
         AND IFNULL(TRIM(u.username), '') != '' AND u.user_code <> '1' AND LOWER(TRIM(u.username)) <> 'superadmin'
       GROUP BY u.user_code, u.username, u.group_name, u.Role_Id, u.BackDays, u.BackAccessDate
       ORDER BY CAST(u.user_code AS UNSIGNED), u.username`
    ),
    pool.query(
      `SELECT TRIM(bm.Branch_code) AS Branch_code,
              MAX(TRIM(bm.Branch)) AS Branch,
              MAX(TRIM(bm.Branch_ID)) AS Branch_ID,
              MAX(CASE WHEN bb.Branch_code IS NOT NULL AND IFNULL(bb.IsEnable, 1) = 1 THEN 1 ELSE 0 END) AS IsEnable
       FROM branch_master bm
       LEFT JOIN backdatebranches bb ON TRIM(bb.Branch_code) = TRIM(bm.Branch_code)
       GROUP BY TRIM(bm.Branch_code)
       ORDER BY CAST(TRIM(bm.Branch_code) AS UNSIGNED)`
    ),
    pool.query(
      `SELECT a.Branch_code, a.UserId, a.Branch,
              (SELECT username FROM user_administration u WHERE u.user_code = a.UserId LIMIT 1) AS username,
              a.BackDate,
              DATE_FORMAT(a.FixDate, '%d-%b-%Y') AS FixDate,
              a.CheckDays
       FROM branch_master a
       WHERE a.UserId != '1'
       ORDER BY CAST(a.Branch_code AS UNSIGNED), a.UserId`
    ),
  ]);
  return { ...getTimeHeaders(), rights, users, branches, rows };
}

async function saveUserBackDatePermission({ userCode, username, backDays }) {
  const rawCode = String(userCode || '').trim();
  const rawName = String(username || '').trim();
  if (!rawCode && !rawName) {
    throw makeHttpError('Please select a user!', 400);
  }
  const daysNum = parseBackDays(backDays);
  const [uRows] = await pool.query(
    rawCode
      ? 'SELECT user_code, username FROM user_administration WHERE user_code = ? LIMIT 1'
      : 'SELECT user_code, username FROM user_administration WHERE username = ? LIMIT 1',
    [rawCode || rawName]
  );
  if (!uRows.length) {
    throw makeHttpError('User not found.', 404);
  }
  const target = uRows[0];
  assertBackDateTarget(target.user_code, target.username);
  const accessDate = daysNum > 0 ? computeBackAccessDateTime(daysNum) : null;
  await withTransaction(async (conn) => {
    await conn.query(
      'UPDATE user_administration SET BackDays = ?, BackAccessDate = ? WHERE user_code = ?',
      [daysNum, accessDate, String(target.user_code)]
    );
    await conn.query(
      'UPDATE branch_master SET BackDate = ?, CheckDays = ? WHERE UserId = ?',
      [daysNum > 0 ? 1 : 0, daysNum, String(target.user_code)]
    );
  });
  return daysNum > 0
    ? `User "${target.username}" Back Days Eligible updated to ${daysNum} day${daysNum === 1 ? '' : 's'}.`
    : `Back Date Disabled Successfully for "${target.username}"!`;
}

async function removeUserBackDatePermission({ userCode }) {
  const rawCode = String(userCode || '').trim();
  if (!rawCode) {
    throw makeHttpError('User code is required.', 400);
  }
  const [uRows] = await pool.query(
    'SELECT user_code, username, IFNULL(BackDays, 0) AS BackDays FROM user_administration WHERE user_code = ? LIMIT 1',
    [rawCode]
  );
  if (!uRows.length) {
    throw makeHttpError('User not found.', 404);
  }
  const target = uRows[0];
  assertBackDateTarget(target.user_code, target.username);
  if (Number(target.BackDays || 0) <= 0) {
    return 'Back Date already Disabled !!!!';
  }
  await withTransaction(async (conn) => {
    await conn.query(
      'UPDATE user_administration SET BackDays = 0, BackAccessDate = NULL WHERE user_code = ?',
      [rawCode]
    );
    await conn.query(
      'UPDATE branch_master SET BackDate = 0, FixDate = NULL, CheckDays = 0 WHERE UserId = ?',
      [rawCode]
    );
  });
  return 'Back Date Disabled Successfully!!!!';
}

async function saveBackDateBranches({ branchCodes = [] }) {
  const cleanCodes = Array.from(new Set((Array.isArray(branchCodes) ? branchCodes : []).map((c) => String(c || '').trim()).filter(Boolean)));
  await withTransaction(async (conn) => {
    const [allBranches] = await conn.query(
      'SELECT DISTINCT TRIM(Branch_code) AS Branch_code, MAX(TRIM(Branch_ID)) AS Branch_ID FROM branch_master GROUP BY TRIM(Branch_code)'
    );
    const idByCode = new Map(allBranches.map((b) => [String(b.Branch_code), b.Branch_ID || null]));
    await conn.query('DELETE FROM backdatebranches');
    for (const code of cleanCodes) {
      if (!idByCode.has(code)) continue;
      await conn.query(
        'INSERT INTO backdatebranches (Branch_code, IsEnable, Branch_ID) VALUES (?, 1, ?)',
        [code, idByCode.get(code)]
      );
    }
  });
  return 'Record Saved Successfully';
}

async function enableBackDate({ items = [], fixDate, checkDays }) {
  await withTransaction(async (conn) => {
    const fd = fixDate || null;
    const days = checkDays !== '' && checkDays !== null && checkDays !== undefined ? parseBackDays(checkDays) : null;
    const touchedUsers = new Set();
    for (const item of items) {
      assertBackDateTarget(item.userId);
      await conn.query(
        'UPDATE branch_master SET BackDate = 1, FixDate = ?, CheckDays = ? WHERE UserId = ? AND Branch_code = ?',
        [fd, days, String(item.userId), String(item.branchCode)]
      );
      touchedUsers.add(String(item.userId));
    }
    if (days !== null && Number.isFinite(days) && days >= 0) {
      const accessDate = days > 0 ? computeBackAccessDateTime(days) : null;
      for (const uid of touchedUsers) {
        await conn.query(
          'UPDATE user_administration SET BackDays = ?, BackAccessDate = ? WHERE user_code = ?',
          [days, accessDate, uid]
        );
      }
    }
  });
  return "User's Back Date enabled Successfully!!!!";
}

async function disableBackDate({ userId, branchCode }) {
  assertBackDateTarget(userId);
  const uid = String(userId);
  const [cur] = await pool.query('SELECT BackDate FROM branch_master WHERE UserId = ? AND Branch_code = ? LIMIT 1', [uid, String(branchCode)]);
  if (!cur.length || Number(cur[0].BackDate || 0) === 0) {
    return 'Back Date already Disabled !!!!';
  }
  await withTransaction(async (conn) => {
    await conn.query('UPDATE branch_master SET BackDate = 0, FixDate = NULL, CheckDays = 0 WHERE UserId = ? AND Branch_code = ?', [uid, String(branchCode)]);
    const [remaining] = await conn.query('SELECT COUNT(1) AS cnt, MAX(IFNULL(CheckDays, 0)) AS maxDays FROM branch_master WHERE UserId = ? AND IFNULL(BackDate, 0) = 1', [uid]);
    if (Number(remaining[0]?.cnt || 0) === 0) {
      await conn.query('UPDATE user_administration SET BackDays = 0, BackAccessDate = NULL WHERE user_code = ?', [uid]);
    }
  });
  return 'Back Date Disabled Successfully!!!!';
}

// ---------- 13. Allot Loan To Collector (AllotLoanToCollector.aspx, reconstructing Usp_AllotLoanId) ----------
async function getAllotCollectorInit(username) {
  const rights = await getCallerRights(username);
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const branches = scope.isAdmin ? [{ Branch: 'All', Branch_ID: 'All' }, ...scope.branches] : scope.branches;
  return { ...getTimeHeaders(), rights, isAdmin: scope.isAdmin, branches };
}

async function getLoansByBranchForAllot(branchId, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const branchClause = buildBranchInClause('Branch_ID', scope.branchFilterIds);
  const sql = `SELECT LoanId, Member_id, Name, Branch, DATE_FORMAT(Disb_Date, '%d-%b-%Y') AS Disb_Date, CollectorId
               FROM purchase_details
               WHERE Loan_Status = 'Sanctioned'${branchClause.clause}
               ORDER BY entryid DESC LIMIT 500`;
  const [rows] = await pool.query(sql, branchClause.params);
  return rows;
}

async function lookupCollector(collectorId) {
  const id = String(collectorId || '').trim();
  const [cRows] = await pool.query('SELECT Name FROM tblcollectorregistration WHERE CollectorId = ? LIMIT 1', [id]);
  if (cRows.length) return { found: true, name: cRows[0].Name };
  const [aRows] = await pool.query('SELECT Name FROM agent_master WHERE FO_ID = ? LIMIT 1', [id]);
  if (aRows.length) return { found: true, name: aRows[0].Name };
  return { found: false, message: 'Collector id does not exist..' };
}

async function saveAllotCollector({ collectorId, loanIds = [] }) {
  const col = String(collectorId || '').trim();
  if (!col || !loanIds.length) throw new Error('Collector ID and at least one Loan ID are required.');
  await withTransaction(async (conn) => {
    const placeholders = loanIds.map(() => '?').join(',');
    await conn.query(`UPDATE purchase_details SET CollectorId = ? WHERE LoanId IN (${placeholders})`, [col, ...loanIds]);
    await conn.query(
      `UPDATE loancarduser SET CollectorID = ? WHERE loan_id IN (${placeholders}) AND IFNULL(Status, '') <> 'Paid'`,
      [col, ...loanIds]
    );
  });
  return 'All selected LoanId has been allotted successfully..!!';
}

// ---------- 14. SMS & Email Settings (smsNemailSettings.aspx) ----------
const SMS_EMAIL_OPTIONS = [
  'NEW MEMBER',
  'NEW EMPLOYEE',
  'APPROVE FORM',
  'DISAPPROVE FORM',
  'DISBURSEMENT',
  'RECOVERY',
  'SETTLEMENT',
];

async function getSmsEmailSettingsData(username) {
  const rights = await getCallerRights(username);
  const [smsSettings] = await pool.query('SELECT Sms_Config_Name, IsEnable FROM smssettings');
  const [smsApi] = await pool.query('SELECT * FROM smsapidetails LIMIT 1');
  const [emailSettings] = await pool.query('SELECT Email_Config_Name, IsEnable FROM emailsettings');
  const [emails] = await pool.query('SELECT emailId FROM emaildetails');
  return {
    ...getTimeHeaders(),
    rights,
    options: SMS_EMAIL_OPTIONS,
    smsEnabledList: smsSettings.filter((r) => Number(r.IsEnable) === 1).map((r) => r.Sms_Config_Name),
    smsApi: smsApi[0] || { username: '', password: '', senderId: '', domianname: '', priority: '', stype: '' },
    emailEnabledList: emailSettings.filter((r) => Number(r.IsEnable) === 1).map((r) => r.Email_Config_Name),
    emails: emails.length ? emails.map((r) => r.emailId || '') : ['', '', '', '', ''],
  };
}

async function saveSmsSettings({ enabledList = [], username, password, senderId, domianname, priority, stype }) {
  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM smssettings');
    for (const name of enabledList) {
      await conn.query('INSERT INTO smssettings (Sms_Config_Name, IsEnable) VALUES (?, 1)', [String(name)]);
    }
    if (username && password && senderId) {
      await conn.query('DELETE FROM smsapidetails');
      await conn.query(
        'INSERT INTO smsapidetails (username, password, senderId, domianname, priority, stype) VALUES (?, ?, ?, ?, ?, ?)',
        [String(username), String(password), String(senderId).slice(0, 6), String(domianname || ''), String(priority || ''), String(stype || '')]
      );
    }
  });
  return 'Record Saved Successfully';
}

async function saveEmailSettings({ enabledList = [], emails = [] }) {
  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM emailsettings');
    await conn.query('DELETE FROM emaildetails');
    for (const name of enabledList) {
      await conn.query('INSERT INTO emailsettings (Email_Config_Name, IsEnable) VALUES (?, 1)', [String(name)]);
    }
    for (const em of emails) {
      await conn.query('INSERT INTO emaildetails (emailId) VALUES (?)', [String(em || '')]);
    }
  });
  return 'Record Saved Successfully';
}

module.exports = {
  getCompanyData, saveCompany, deleteCompany,
  getBranchesData, getBranchDetail, saveBranch, deleteBranch,
  getCentersData, saveCenter, deleteCenter,
  getDesignationsData, saveDesignation, deleteDesignation,
  getLoanTypesData, saveLoanType, deleteLoanType,
  getLoanPlanMasterData, getLoanPlanRates, archiveLoanPlan, saveLoanPlanMaster,
  getPlanChargesData, savePlanCharge, togglePlanStatus, calculatePlanLoanEmi,
  calculateAmortizationSchedule, saveEmiPlan,
  getFeesData, saveFee, deleteFee,
  getOthersData, saveOther, deleteOther,
  getSoftTimingData, saveSoftTiming,
  getBackDateData, enableBackDate, disableBackDate,
  saveUserBackDatePermission, removeUserBackDatePermission, saveBackDateBranches,
  getAllotCollectorInit, getLoansByBranchForAllot, lookupCollector, saveAllotCollector,
  getSmsEmailSettingsData, saveSmsSettings, saveEmailSettings,
};
