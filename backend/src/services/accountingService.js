'use strict';

const Decimal = require('decimal.js');
const { pool, withTransaction } = require('../config/db');
const { getIstNowParts, parseFlexibleDate, getHeaderClockDash } = require('../utils/dates');
const { nextVoucherNo } = require('../utils/series');
const { getCallerUser, getScopedBranches } = require('./membersService');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');

const DASHBOARD_BANK_CODES = [140, 171, 227];

async function assertDashboardBankAdmin(username) {
  const caller = await getCallerUser(username);
  if (String(caller?.roleId) !== '1') {
    throw Object.assign(new Error('Bank Update requires a Superadmin account.'), { status: 403 });
  }
}

async function listDashboardBanks(username) {
  await assertDashboardBankAdmin(username);
  const [rows] = await pool.query(
    `SELECT account_code AS accountCode,
            MIN(TRIM(SUBSTRING_INDEX(account_name, ' (', 1))) AS accountName
     FROM accounts_head WHERE account_code IN (?) GROUP BY account_code ORDER BY accountName`,
    [DASHBOARD_BANK_CODES]
  );
  return rows;
}

async function updateDashboardBank(username, accountCode, { name, expectedName }) {
  await assertDashboardBankAdmin(username);
  const code = Number(accountCode);
  const nextName = String(name ?? '').trim();
  if (!DASHBOARD_BANK_CODES.includes(code) || !nextName || nextName.length > 80 || /[()\x00-\x1f]/.test(nextName)) {
    throw new Error('Enter a bank name of up to 80 characters, without account details or parentheses.');
  }
  await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT entryid, account_name FROM accounts_head WHERE account_code = ? ORDER BY entryid FOR UPDATE',
      [code]
    );
    if (!rows.length) throw Object.assign(new Error('Bank account was not found.'), { status: 404 });
    const currentNames = await conn.query(
      "SELECT MIN(TRIM(SUBSTRING_INDEX(account_name, ' (', 1))) AS name FROM accounts_head WHERE account_code = ?",
      [code]
    );
    if (currentNames[0][0].name !== expectedName) {
      throw Object.assign(new Error('The bank name changed. Reload Bank Update before saving.'), { status: 409 });
    }
    for (const row of rows) {
      const label = String(row.account_name || '');
      const suffixIndex = label.indexOf(' (');
      const suffix = suffixIndex < 0 ? '' : label.slice(suffixIndex);
      await conn.query('UPDATE accounts_head SET account_name = ? WHERE entryid = ?', [nextName + suffix, row.entryid]);
    }
  });
}

async function getAccountingInit(username) {
  const scope = await resolveCallerBranchScope(username, 'All', { defaultToFirst: false });
  const caller = scope.caller;
  const branches = scope.branches;
  const [groups] = await pool.query('SELECT group_code, group_name, close_to, personal_acount FROM accounts_group ORDER BY group_name');
  const [hoBanks] = await pool.query(
    "SELECT DISTINCT account_code, account_name FROM accounts_head WHERE account_code IN (171, 140, 227) OR group_code = 2 ORDER BY account_name"
  );
  const [cashiers] = await pool.query(
    "SELECT user_code, CONCAT(user_code, ' / ', username) AS label, username FROM user_administration ORDER BY username LIMIT 300"
  );
  return {
    serverTime: getHeaderClockDash(new Date()),
    branches,
    groups,
    hoBanks,
    cashiers,
    isAdmin: scope.isAdmin,
    userCode: caller.userCode,
  };
}

// ---------- 1. Account Group CRUD ----------
async function listAccountGroups() {
  const [rows] = await pool.query('SELECT * FROM accounts_group ORDER BY group_code ASC');
  return rows;
}

async function saveAccountGroup(payload, username) {
  const caller = await getCallerUser(username);
  if (!payload.groupName?.trim()) throw new Error('Group name is required.');
  return withTransaction(async (conn) => {
    if (payload.isEdit && payload.groupCode) {
      await conn.query(
        'UPDATE accounts_group SET group_name = ?, personal_acount = ?, close_to = ? WHERE group_code = ?',
        [payload.groupName.trim(), payload.personalAccount ? 1 : 0, payload.closeTo || 'Balance Sheet', Number(payload.groupCode)]
      );
      return { groupCode: Number(payload.groupCode), message: 'Group Updated Successfully !' };
    }
    const [dup] = await conn.query('SELECT COUNT(1) AS cnt FROM accounts_group WHERE group_name = ?', [payload.groupName.trim()]);
    if (Number(dup[0].cnt) > 0) throw new Error('Group Code and Name Already Exist !');

    const [maxRows] = await conn.query('SELECT IFNULL(MAX(group_code), 0) + 1 AS nxt FROM accounts_group FOR UPDATE');
    const code = Number(payload.groupCode || maxRows[0].nxt);
    await conn.query(
      "INSERT INTO accounts_group (group_code, group_name, personal_acount, close_to, comapanyid, userid, entrydate) VALUES (?, ?, ?, ?, '1', ?, CURDATE())",
      [code, payload.groupName.trim(), payload.personalAccount ? 1 : 0, payload.closeTo || 'Balance Sheet', caller.userCode]
    );
    return { groupCode: code, message: 'Group Saved Successfully !' };
  });
}

async function deleteAccountGroup(groupCode) {
  const [used] = await pool.query('SELECT COUNT(1) AS cnt FROM accounts_head WHERE group_code = ?', [Number(groupCode)]);
  if (Number(used[0].cnt) > 0) throw new Error('Cannot delete group: Account Heads exist under this group.');
  await pool.query('DELETE FROM accounts_group WHERE group_code = ?', [Number(groupCode)]);
  return 'Group Deleted Successfully !';
}

// ---------- 2. Account Head CRUD ----------
const BRANCH_SCOPED_GROUP_CODES = new Set([2, 7, 12]);

function isBranchScopedGroup(groupCode, groupName = '') {
  if (BRANCH_SCOPED_GROUP_CODES.has(Number(groupCode))) return true;
  return /^(cash|bank)(\s+accounts?)?$/i.test(String(groupName || '').trim());
}

function pickCanonicalSharedRow(rows) {
  return [...rows].sort((a, b) => {
    const aAll = String(a.Branch_ID || '').trim().toLowerCase() === 'all' ? 0 : 1;
    const bAll = String(b.Branch_ID || '').trim().toLowerCase() === 'all' ? 0 : 1;
    if (aAll !== bAll) return aAll - bAll;

    const aActive = Number(a.IsActive) === 1 ? 0 : 1;
    const bActive = Number(b.IsActive) === 1 ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;

    const aNonZero = Number(a.opening_amt || 0) !== 0 ? 0 : 1;
    const bNonZero = Number(b.opening_amt || 0) !== 0 ? 0 : 1;
    if (aNonZero !== bNonZero) return aNonZero - bNonZero;

    const aHo = String(a.Branch_ID || '') === '0010' ? 0 : (String(a.Branch_ID || '') === '001' ? 1 : 2);
    const bHo = String(b.Branch_ID || '') === '0010' ? 0 : (String(b.Branch_ID || '') === '001' ? 1 : 2);
    if (aHo !== bHo) return aHo - bHo;

    return Number(a.entryid || 0) - Number(b.entryid || 0);
  })[0];
}

function consolidateSharedAccountHeads(rows, groupNameByCode) {
  const branchScoped = [];
  const sharedByCode = new Map();

  for (const r of rows) {
    const gCode = Number(r.group_code);
    const gName = r.group_name || groupNameByCode.get(gCode) || '';
    if (isBranchScopedGroup(gCode, gName)) {
      branchScoped.push(r);
      continue;
    }
    const codeKey = `${gCode}::${r.account_code}`;
    if (!sharedByCode.has(codeKey)) sharedByCode.set(codeKey, []);
    sharedByCode.get(codeKey).push(r);
  }

  // Merge same-name legacy system heads within the same non-Cash/non-Bank group (e.g., per-branch codes)
  const sharedByName = new Map();
  for (const bucket of sharedByCode.values()) {
    const canonical = pickCanonicalSharedRow(bucket);
    const gCode = Number(canonical.group_code);
    const normName = String(canonical.account_name || '').trim().toLowerCase();
    const nameKey = `${gCode}::${normName}`;
    if (!sharedByName.has(nameKey)) sharedByName.set(nameKey, []);
    sharedByName.get(nameKey).push(...bucket);
  }

  const sharedConsolidated = [];
  for (const bucket of sharedByName.values()) {
    const canonical = pickCanonicalSharedRow(bucket);
    const gCode = Number(canonical.group_code);
    const distinctBranches = new Set(bucket.map((x) => String(x.Branch_ID || '').trim()).filter(Boolean));
    sharedConsolidated.push({
      ...canonical,
      group_name: canonical.group_name || groupNameByCode.get(gCode) || '',
      Branch_ID: 'All',
      Branch: 'All Branch',
      BranchName: 'All Branch',
      isAllBranch: true,
      mergedCount: bucket.length,
      branchCount: distinctBranches.size,
    });
  }

  return [...branchScoped, ...sharedConsolidated].sort(
    (a, b) => Number(b.account_code || 0) - Number(a.account_code || 0) || Number(a.entryid || 0) - Number(b.entryid || 0)
  );
}

async function listAccountHeads({ branchId = '', groupCode = '', raw = '' } = {}, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const isRaw = String(raw || '') === '1';

  if (isRaw) {
    const branchClause = buildBranchInClause('h.Branch_ID', scope.branchFilterIds);
    let sql = `SELECT h.*, b.Branch AS BranchName
               FROM accounts_head h
               LEFT JOIN (SELECT DISTINCT Branch_ID, UPPER(Branch) AS Branch FROM branch_master) b
                 ON b.Branch_ID COLLATE utf8mb4_general_ci = h.Branch_ID COLLATE utf8mb4_general_ci
               WHERE 1=1${branchClause.clause}`;
    const params = [...branchClause.params];
    if (groupCode && groupCode !== 'All') { sql += ' AND h.group_code = ?'; params.push(Number(groupCode)); }
    sql += ' ORDER BY h.account_code DESC LIMIT 5000';
    const [rows] = await pool.query(sql, params);
    return rows;
  }

  const [groupRows] = await pool.query('SELECT group_code, group_name FROM accounts_group');
  const groupNameByCode = new Map(groupRows.map((g) => [Number(g.group_code), g.group_name || '']));
  const scopedGroupCodes = groupRows
    .filter((g) => isBranchScopedGroup(g.group_code, g.group_name))
    .map((g) => Number(g.group_code));
  const branchScopedCodes = [...new Set([...BRANCH_SCOPED_GROUP_CODES, ...scopedGroupCodes])];

  let sql = `SELECT h.*, b.Branch AS BranchName
             FROM accounts_head h
             LEFT JOIN (SELECT DISTINCT Branch_ID, UPPER(Branch) AS Branch FROM branch_master) b
               ON b.Branch_ID COLLATE utf8mb4_general_ci = h.Branch_ID COLLATE utf8mb4_general_ci
             WHERE 1=1`;
  const params = [];

  if (scope.branchFilterIds && scope.branchFilterIds.length) {
    const branchPlaceholders = scope.branchFilterIds.map(() => '?').join(',');
    const groupPlaceholders = branchScopedCodes.map(() => '?').join(',');
    sql += ` AND (h.Branch_ID IN (${branchPlaceholders}) OR h.group_code NOT IN (${groupPlaceholders}))`;
    params.push(...scope.branchFilterIds.map(String), ...branchScopedCodes);
  }
  if (groupCode && groupCode !== 'All') {
    sql += ' AND h.group_code = ?';
    params.push(Number(groupCode));
  }
  sql += ' ORDER BY h.account_code DESC LIMIT 5000';
  const [rows] = await pool.query(sql, params);
  return consolidateSharedAccountHeads(rows, groupNameByCode);
}

function normalBalance(value) {
  const side = String(value).trim().toLowerCase();
  if (side === 'credit' || side === 'cr') return 'Credit';
  if (side === 'debit' || side === 'dr') return 'Debit';
  throw new Error('Select Credit or Debit for Normal Balance.');
}

async function saveAccountHead(payload, username) {
  const caller = await getCallerUser(username);
  const cleanName = String(payload.accountName || '').trim();
  if (!cleanName) throw new Error('Account Name is required.');
  if (!payload.groupCode) throw new Error('Account Group is required.');

  return withTransaction(async (conn) => {
    const active = payload.active === undefined || payload.active === '' ? null : Number(payload.active);
    if (active !== null && ![0, 1].includes(active)) throw new Error('Invalid status.');
    const targetGroupCode = Number(payload.groupCode);
    const [gRows] = await conn.query('SELECT group_name FROM accounts_group WHERE group_code = ? LIMIT 1', [targetGroupCode]);
    const groupName = gRows[0]?.group_name || payload.groupName || '';
    const targetIsBranchScoped = isBranchScopedGroup(targetGroupCode, groupName);
    const opAmtDec = new Decimal(payload.openingAmt || 0);
    const opAmt = opAmtDec.toFixed(2);
    const creditDays = Number(payload.creditDays || 0);
    const creditLimit = new Decimal(payload.creditLimit || 0).toFixed(2);

    if (payload.entryId) {
      const [[head]] = await conn.query(
        'SELECT entryid, account_code, account_name, group_code, group_name, Branch_ID, Branch, opening_amt, opening_type FROM accounts_head WHERE entryid = ? FOR UPDATE',
        [Number(payload.entryId)]
      );
      if (!head) throw Object.assign(new Error('Account head not found.'), { status: 404 });
      const existingIsBranchScoped = isBranchScopedGroup(head.group_code, head.group_name);

      if (existingIsBranchScoped) {
        if (Number(head.group_code) === 2) {
          if (String(payload.branchId) !== String(head.Branch_ID) || targetGroupCode !== 2) {
            throw new Error('An existing bank account cannot change branch or group. Select its original branch and bank group.');
          }
          payload = { ...payload, branchName: head.Branch };
        } else if (!payload.branchId || String(payload.branchId) === 'All') {
          throw new Error('Select one branch before saving Cash or Bank Account Head.');
        }
        await conn.query(
          `UPDATE accounts_head SET
             IsActive=COALESCE(?,IsActive), account_name=?, group_code=?, group_name=?, short_name=?, credit_days=?, credit_limit=?,
             opening_amt=?, opening_type=?, address=?, city=?, mobile=?, email=?, pan=?, Branch_ID=?, Branch=?
           WHERE entryid = ?`,
          [
            active, cleanName, targetGroupCode, groupName, payload.shortName || '',
            creditDays, creditLimit,
            opAmt, normalBalance(payload.openingType ?? head.opening_type), payload.address || '', payload.city || '',
            payload.mobile || '', payload.email || '', payload.pan || '',
            payload.branchId || '', payload.branchName || '', Number(head.entryid),
          ]
        );
        return { message: 'Account Head Updated Successfully !' };
      }

      if (targetIsBranchScoped) {
        throw new Error('Shared (All Branch) Account Heads cannot be moved into a Cash or Bank group.');
      }

      const [matchedRows] = await conn.query(
        `SELECT entryid, opening_amt FROM accounts_head
         WHERE group_code = ? AND (account_code = ? OR LOWER(TRIM(account_name)) = LOWER(TRIM(?)))
         FOR UPDATE`,
        [Number(head.group_code), Number(head.account_code), String(head.account_name || '')]
      );
      const ownIds = matchedRows.map((r) => Number(r.entryid));
      const [dupRows] = await conn.query(
        `SELECT entryid FROM accounts_head
         WHERE group_code = ? AND LOWER(TRIM(account_name)) = LOWER(TRIM(?)) AND entryid NOT IN (?)
         LIMIT 1`,
        [targetGroupCode, cleanName, ownIds]
      );
      if (dupRows.length) {
        throw Object.assign(
          new Error(`Account Head "${cleanName}" already exists under ${groupName} (All Branch).`),
          { status: 409 }
        );
      }

      // Update existing row(s) in place without creating new branch rows or breaking legacy Branch_ID refs.
      const nextNormalBal = normalBalance(payload.openingType ?? head.opening_type);
      await conn.query(
        `UPDATE accounts_head SET
           IsActive=COALESCE(?,IsActive), account_name=?, group_code=?, group_name=?, short_name=?, credit_days=?, credit_limit=?,
           opening_type=?, address=?, city=?, mobile=?, email=?, pan=?
         WHERE entryid IN (?)`,
        [
          active, cleanName, targetGroupCode, groupName, payload.shortName || '',
          creditDays, creditLimit,
          nextNormalBal, payload.address || '', payload.city || '',
          payload.mobile || '', payload.email || '', payload.pan || '',
          ownIds,
        ]
      );
      // Only update opening_amt on the edited canonical row to avoid multiplying balances across legacy branch copies.
      if (!opAmtDec.eq(new Decimal(head.opening_amt || 0))) {
        await conn.query('UPDATE accounts_head SET opening_amt=? WHERE entryid=?', [opAmt, Number(head.entryid)]);
      }
      return { message: 'Account Head Updated Successfully (All Branch) !' };
    }

    if (targetIsBranchScoped) {
      if (!payload.branchId || String(payload.branchId) === 'All') {
        throw new Error('Select one branch before saving Cash or Bank Account Head.');
      }
    } else {
      const [dupRows] = await conn.query(
        `SELECT entryid, account_code FROM accounts_head
         WHERE group_code = ? AND LOWER(TRIM(account_name)) = LOWER(TRIM(?))
         LIMIT 1 FOR UPDATE`,
        [targetGroupCode, cleanName]
      );
      if (dupRows.length) {
        throw Object.assign(
          new Error(`Account Head "${cleanName}" already exists under ${groupName} (All Branch). Edit the existing head instead of creating a duplicate.`),
          { status: 409 }
        );
      }
    }

    const saveBranchId = targetIsBranchScoped ? String(payload.branchId || '') : 'All';
    const saveBranchName = targetIsBranchScoped ? String(payload.branchName || '') : 'All Branch';
    const [maxRows] = await conn.query('SELECT IFNULL(MAX(account_code), 0) + 1 AS nxt FROM accounts_head FOR UPDATE');
    const actCode = Number(maxRows[0].nxt);
    await conn.query(
      `INSERT INTO accounts_head (
         account_code, account_name, group_code, group_name, short_name, credit_days, credit_limit,
         opening_amt, opening_type, address, city, mobile, email, pan,
         comapanyid, userid, entrydate, Branch_ID, Branch, IsActive
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?, ?, ?)`,
      [
        actCode, cleanName, targetGroupCode, groupName, payload.shortName || '',
        creditDays, creditLimit,
        opAmt, normalBalance(payload.openingType ?? 'Credit'), payload.address || '', payload.city || '',
        payload.mobile || '', payload.email || '', payload.pan || '',
        caller.userCode, saveBranchId, saveBranchName, active ?? 1,
      ]
    );
    return {
      accountCode: actCode,
      message: targetIsBranchScoped
        ? 'Account Head Saved Successfully !'
        : 'Account Head Saved Successfully (All Branch) !',
    };
  });
}

async function deleteAccountHead(entryId) {
  return withTransaction(async (conn) => {
    const [[head]] = await conn.query(
      'SELECT entryid, account_code, account_name, group_code, group_name FROM accounts_head WHERE entryid = ? FOR UPDATE',
      [Number(entryId)]
    );
    if (!head) throw Object.assign(new Error('Account head not found.'), { status: 404 });
    if (isBranchScopedGroup(head.group_code, head.group_name)) {
      await conn.query('DELETE FROM accounts_head WHERE entryid = ?', [Number(head.entryid)]);
      return 'Account Head Deleted Successfully !';
    }
    const [matchedRows] = await conn.query(
      `SELECT entryid, account_code FROM accounts_head
       WHERE group_code = ? AND (account_code = ? OR LOWER(TRIM(account_name)) = LOWER(TRIM(?)))
       FOR UPDATE`,
      [Number(head.group_code), Number(head.account_code), String(head.account_name || '')]
    );
    const codes = [...new Set(matchedRows.map((r) => Number(r.account_code)).filter(Boolean))];
    const codeStrings = codes.map(String);
    if (codes.length) {
      const checks = await Promise.all([
        conn.query('SELECT 1 FROM cash_receipt_voucher WHERE account_code IN (?) LIMIT 1', [codes]),
        conn.query('SELECT 1 FROM cash_payment_voucher WHERE account_code IN (?) LIMIT 1', [codes]),
        conn.query('SELECT 1 FROM bank_receipt_voucher WHERE account_code IN (?) LIMIT 1', [codeStrings]),
        conn.query('SELECT 1 FROM bank_payment_voucher WHERE account_code IN (?) LIMIT 1', [codes]),
        conn.query('SELECT 1 FROM journal_voucher WHERE account_Code IN (?) LIMIT 1', [codes]),
        conn.query('SELECT 1 FROM contra_voucher WHERE account_Code IN (?) LIMIT 1', [codes]),
      ]);
      if (checks.some(([rows]) => rows.length > 0)) {
        throw Object.assign(
          new Error('Cannot delete Account Head: vouchers exist under this head. Set it Inactive instead.'),
          { status: 409 }
        );
      }
    }
    await conn.query('DELETE FROM accounts_head WHERE entryid IN (?)', [matchedRows.map((r) => Number(r.entryid))]);
    return 'Account Head Deleted Successfully !';
  });
}

// ---------- 3. Account Closing Balance Helper (for Cash/Bank/Contra Checks) ----------
async function getAccountClosingBalance(branchId, accountCode, conn = pool) {
  const [ahRows] = await conn.query(
    'SELECT account_code, account_name, group_code, IFNULL(opening_amt, 0) AS opening_amt, opening_type FROM accounts_head WHERE account_code = ? AND Branch_ID = ? LIMIT 1',
    [Number(accountCode), String(branchId)]
  );
  if (!ahRows.length) return { balance: '0.00', drCr: 'Dr' };
  const h = ahRows[0];
  let dr = String(h.opening_type || 'Debit').toLowerCase() === 'debit' ? new Decimal(h.opening_amt || 0) : new Decimal(0);
  let cr = String(h.opening_type || 'Debit').toLowerCase() === 'credit' ? new Decimal(h.opening_amt || 0) : new Decimal(0);

  if (Number(h.group_code) === 7) {
    // Cash Account: Dr cash_receipt_voucher, Cr cash_payment_voucher
    const [crSum] = await conn.query('SELECT IFNULL(SUM(amount), 0) AS s FROM cash_receipt_voucher WHERE BranchID = ?', [String(branchId)]);
    const [cpSum] = await conn.query('SELECT IFNULL(SUM(amount), 0) AS s FROM cash_payment_voucher WHERE BranchID = ?', [String(branchId)]);
    dr = dr.plus(crSum[0].s || 0);
    cr = cr.plus(cpSum[0].s || 0);
  } else if (Number(h.group_code) === 2 || Number(h.group_code) === 12) {
    // Bank Account: Dr bank_receipt_voucher, Cr bank_payment_voucher
    const [brSum] = await conn.query('SELECT IFNULL(SUM(amount), 0) AS s FROM bank_receipt_voucher WHERE bank_code = ? AND BranchID = ?', [Number(accountCode), String(branchId)]);
    const [bpSum] = await conn.query('SELECT IFNULL(SUM(amount), 0) AS s FROM bank_payment_voucher WHERE bank_code = ? AND BranchID = ?', [Number(accountCode), String(branchId)]);
    dr = dr.plus(brSum[0].s || 0);
    cr = cr.plus(bpSum[0].s || 0);
  } else {
    const [crv] = await conn.query('SELECT IFNULL(SUM(amount), 0) AS s FROM cash_receipt_voucher WHERE account_code = ? AND BranchID = ?', [Number(accountCode), String(branchId)]);
    const [cpv] = await conn.query('SELECT IFNULL(SUM(amount), 0) AS s FROM cash_payment_voucher WHERE account_code = ? AND BranchID = ?', [Number(accountCode), String(branchId)]);
    const [brv] = await conn.query('SELECT IFNULL(SUM(amount), 0) AS s FROM bank_receipt_voucher WHERE account_code = ? AND BranchID = ?', [String(accountCode), String(branchId)]);
    const [bpv] = await conn.query('SELECT IFNULL(SUM(amount), 0) AS s FROM bank_payment_voucher WHERE account_code = ? AND BranchID = ?', [Number(accountCode), String(branchId)]);
    dr = dr.plus(cpv[0].s || 0).plus(bpv[0].s || 0);
    cr = cr.plus(crv[0].s || 0).plus(brv[0].s || 0);
  }

  const [jvSum] = await conn.query(
    'SELECT IFNULL(SUM(debit_amount), 0) AS d, IFNULL(SUM(credit_amount), 0) AS c FROM journal_voucher WHERE account_Code = ? AND Branch_ID = ?',
    [Number(accountCode), String(branchId)]
  );
  const [cvSum] = await conn.query(
    'SELECT IFNULL(SUM(debit_amount), 0) AS d, IFNULL(SUM(credit_amount), 0) AS c FROM contra_voucher WHERE account_Code = ? AND Branch_ID = ?',
    [Number(accountCode), String(branchId)]
  );
  dr = dr.plus(jvSum[0].d || 0).plus(cvSum[0].d || 0);
  cr = cr.plus(jvSum[0].c || 0).plus(cvSum[0].c || 0);

  const net = dr.minus(cr);
  return {
    balance: net.toFixed(2),
    absBalance: net.abs().toFixed(2),
    drCr: net.gte(0) ? 'Dr' : 'Cr',
  };
}

// ---------- 4. Voucher CRUD (Cash Receipt/Payment, Bank Receipt/Payment, Journal, Contra) ----------
async function getBranchAccountsForVouchers(branchId, includeCashBank = false) {
  if (!branchId) return { parties: [], banks: [] };
  const [banks] = await pool.query(
    'SELECT account_code, account_name, group_code FROM accounts_head WHERE group_code IN (2, 7, 12) AND Branch_ID = ? ORDER BY account_name',
    [String(branchId)]
  );
  let partySql = includeCashBank
    ? 'SELECT account_code, account_name, group_code FROM accounts_head WHERE Branch_ID = ? ORDER BY account_name'
    : "SELECT account_code, account_name, group_code FROM accounts_head WHERE Branch_ID = ? AND account_name NOT IN ('Loan Expenses','Cash','Emi Collection','Customer Registration Fee','Loan Charges') ORDER BY account_name";
  const [parties] = await pool.query(partySql, [String(branchId)]);
  return { parties, banks };
}

async function listVouchersByType(type, branchId = '', dateIso = '', username = 'superadmin') {
  const d = parseFlexibleDate(dateIso)?.isoDate || getIstNowParts(new Date()).isoDate;
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const bClause = buildBranchInClause('BranchID', scope.branchFilterIds);
  const bClause2 = buildBranchInClause('Branch_ID', scope.branchFilterIds);
  const cClause = buildBranchInClause('c.Branch_ID', scope.branchFilterIds);

  if (type === 'cash-receipt') {
    const [rows] = await pool.query(`SELECT * FROM cash_receipt_voucher WHERE date1 = ?${bClause.clause} ORDER BY entryid DESC LIMIT 5000`, [d, ...bClause.params]);
    return rows;
  }
  if (type === 'cash-payment') {
    const [rows] = await pool.query(`SELECT * FROM cash_payment_voucher WHERE date1 = ?${bClause.clause} ORDER BY entryid DESC LIMIT 5000`, [d, ...bClause.params]);
    return rows;
  }
  if (type === 'bank-receipt') {
    const [rows] = await pool.query(`SELECT * FROM bank_receipt_voucher WHERE date1 = ?${bClause.clause} ORDER BY entryid DESC LIMIT 5000`, [d, ...bClause.params]);
    return rows;
  }
  if (type === 'bank-payment') {
    const [rows] = await pool.query(`SELECT * FROM bank_payment_voucher WHERE date1 = ?${bClause.clause} ORDER BY entryid DESC LIMIT 5000`, [d, ...bClause.params]);
    return rows;
  }
  if (type === 'journal') {
    const [rows] = await pool.query(`SELECT * FROM journal_voucher WHERE date1 = ?${bClause2.clause} ORDER BY entryid DESC LIMIT 5000`, [d, ...bClause2.params]);
    return rows;
  }
  if (type === 'contra' || type === 'branch-login') {
    const statusFilter = type === 'branch-login' ? " AND Status = 'Branch'" : '';
    const [rows] = await pool.query(
      `SELECT c.Contraid, c.voucherno, DATE_FORMAT(c.date1, '%d-%b-%Y') AS dateFmt, c.narration,
              c.account_Code AS crCode, c.acount AS crAccount, c.credit_amount, c.Branch_ID AS crBranch,
              cc.account_Code AS drCode, cc.acount AS drAccount, cc.debit_amount, cc.Branch_ID AS drBranch,
              IFNULL(c.ApproveStatus, 'Approved') AS status
       FROM contra_voucher c
       LEFT JOIN contra_voucher cc ON cc.voucherno = c.voucherno AND cc.DrCr = 'Dr'
       WHERE c.DrCr = 'Cr' AND c.date1 = ?${statusFilter}${cClause.clause}
       ORDER BY c.entryid DESC LIMIT 5000`,
      [d, ...cClause.params]
    );
    return rows;
  }
  return [];
}

async function saveSingleVoucher(type, payload, username) {
  const caller = await getCallerUser(username);
  const dIso = parseFlexibleDate(payload.date)?.isoDate || getIstNowParts(new Date()).isoDate;
  const amt = new Decimal(payload.amount || 0);
  if (amt.lte(0)) throw new Error('Amount must be greater than zero.');

  return withTransaction(conn => insertVoucher(conn, type, payload, caller, dIso, amt));
}

async function insertVoucher(conn, type, payload, caller, dIso, amt) {
    const findInMap = {
      'cash-receipt': 'Cash Recipt',
      'cash-payment': 'Cash Payment',
      'bank-receipt': 'Bank Receipt',
      'bank-payment': 'Bank Payment',
    };
    const vNo = await nextVoucherNo(conn, {
      partyCode: payload.accountCode,
      partyName: payload.accountName || '',
      findIn: findInMap[type] || type,
      grandTotal: amt.toFixed(2),
      remark: payload.narration || '',
      branchId: payload.branchId || '',
      dateIso: dIso,
    });

    if (type === 'cash-receipt') {
      await conn.query(
        "INSERT INTO cash_receipt_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID) VALUES (?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?)",
        [vNo, dIso, Number(payload.accountCode), payload.accountName, payload.narration || '', amt.toFixed(2), caller.userCode, payload.branchId]
      );
    } else if (type === 'cash-payment') {
      await conn.query(
        "INSERT INTO cash_payment_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, BranchID) VALUES (?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?)",
        [vNo, dIso, Number(payload.accountCode), payload.accountName, payload.narration || '', amt.toFixed(2), caller.userCode, payload.branchId]
      );
    } else if (type === 'bank-receipt') {
      const chqDt = parseFlexibleDate(payload.chequeDate)?.isoDate || null;
      await conn.query(
        "INSERT INTO bank_receipt_voucher (voucherno, date1, bank_code, bank_name, account_code, account_name, narration, chequeno, chequedate, amount, comapanyid, userid, entrydate, BranchID) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?)",
        [vNo, dIso, Number(payload.bankCode || 0), payload.bankName || '', String(payload.accountCode), payload.accountName, payload.narration || '', payload.chequeNo || '', chqDt, amt.toFixed(2), caller.userCode, payload.branchId]
      );
    } else if (type === 'bank-payment') {
      const chqDt = parseFlexibleDate(payload.chequeDate)?.isoDate || null;
      await conn.query(
        "INSERT INTO bank_payment_voucher (voucherno, date1, bank_code, bank_name, account_code, account_name, narration, chequeno, chequedate, amount, comapanyid, userid, entrydate, BranchID) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?)",
        [vNo, dIso, Number(payload.bankCode || 0), payload.bankName || '', Number(payload.accountCode), payload.accountName, payload.narration || '', payload.chequeNo || '', chqDt, amt.toFixed(2), caller.userCode, payload.branchId]
      );
    }
    return { voucherNo: vNo, message: `Voucher #${vNo} Saved Successfully !` };

}

async function paymentRegister(username, receipt = false) {
  const { allowedBranchIds: ids, branches } = await resolveCallerBranchScope(username, 'All');
  const today = getIstNowParts(new Date()).isoDate;
  const start = (Number(today.slice(0,4)) - (today.slice(5,7) < '04' ? 1 : 0)) + '-04-01';
  const rows = [];
  if (ids.length) for (const mode of ['cash','bank']) {
    const [items] = await pool.query(
      `SELECT voucherno AS voucher, DATE_FORMAT(date1,'%Y-%m-%d') AS day, BranchID AS branch,
       account_name AS ledger, narration, amount, userid AS creator,
       ${mode === 'bank' ? 'chequeno' : "''"} AS ref FROM ${mode}_${receipt ? 'receipt' : 'payment'}_voucher
       WHERE date1 BETWEEN ? AND ? AND BranchID IN (?)`, [start,today,ids]);
    for (const item of items) rows.push({...item, mode});
  }
  return { today, start, branches, rows };
}

async function postPayments(p, username, receipt = false) {
  const caller = await getCallerUser(username);
  const { allowedBranchIds } = await resolveCallerBranchScope(username, 'All');
  if (!allowedBranchIds.includes(p.branchId)) throw new Error('Invalid branch.');
  if (!['cash','bank'].includes(p.mode) || !Array.isArray(p.lines) || !p.lines.length || p.lines.length > 25)
    throw new Error('Invalid payment lines.');
  const today = getIstNowParts(new Date()).isoDate;
  if (!p.date || parseFlexibleDate(p.date)?.isoDate !== p.date || p.date > today)
    throw new Error('Invalid payment date.');
  const clean = x => String(x || '').replace(/[|\r\n]/g,' ').trim();
  if (!clean(p.payee) || (p.mobile && !/^\d{10}$/.test(p.mobile)) || clean(p.ref).length > 50)
    throw new Error('Check payee, mobile and reference.');
  const { parties, banks } = await getBranchAccountsForVouchers(p.branchId);
  const bank = banks.find(b => String(b.account_code) === p.bankCode && (Number(b.group_code) === 7) === (p.mode === 'cash'));
  if (!bank) throw new Error('Select a valid payment account.');
  let total = new Decimal(0);
  const files = require("./paymentDocuments").decode(p.attachments);
  const entries = p.lines.map(line => {
    const head = parties.find(a => String(a.account_code) === line.code && ![2,7,12].includes(Number(a.group_code)));
    const base = new Decimal(line.amount), tax = new Decimal(line.tax || 0);
    if (!head || !base.isFinite() || !tax.isFinite() || base.lte(0) || tax.lt(0) || base.dp()>2 || tax.dp()>2)
      throw new Error('Check ledger and amounts.');
    const amt = base.plus(tax);
    total = total.plus(amt);
    const narration = [receipt ? 'RV' : 'PV',p.payee,p.kind,p.category,p.mobile,p.ref,p.note,line.description,(receipt ? 'Penalty ' : 'Tax ')+tax.toFixed(2)].map(clean).join('|');
    if (narration.length > 150) throw new Error('Shorten payee, reference or narration to fit the ledger limit of 150 characters.');
    return { amt, payload: { branchId:p.branchId, bankCode:p.bankCode, bankName:bank.account_name,
      accountCode:line.code, accountName:head.account_name, chequeNo:clean(p.ref), narration } };
  });
  return withTransaction(async conn => {
    await conn.query('SELECT account_code FROM accounts_head WHERE Branch_ID=? AND account_code=? FOR UPDATE',[p.branchId,p.bankCode]);
    if (!receipt) {
    const balance = await getAccountClosingBalance(p.branchId,p.bankCode,conn);
    if (total.gt(balance.balance)) throw new Error('Insufficient balance.');
    }
    const numbers = [];
    for (const {amt,payload} of entries)
      numbers.push((await insertVoucher(conn,p.mode+(receipt ? '-receipt' : '-payment'),payload,caller,p.date,amt)).voucherNo);
    for (const file of files) {
      const table = receipt ? 'receipt_voucher_files' : 'payment_voucher_files';
      await conn.query('INSERT INTO '+table+' (branch_id,payment_mode,vouchers,filename,content) VALUES (?,?,?,?,?)',
        [p.branchId,p.mode,JSON.stringify(numbers),file.name,file.bytes]);
    }
    return numbers;
  });
}

async function saveJournalVoucher(payload, username) {
  const caller = await getCallerUser(username);
  const dIso = parseFlexibleDate(payload.date)?.isoDate || getIstNowParts(new Date()).isoDate;
  const drAmt = new Decimal(payload.debitAmount || 0);
  const crAmt = new Decimal(payload.creditAmount || 0);
  if (drAmt.lte(0) || !drAmt.eq(crAmt)) throw new Error('Credit and Debit Amount Should be Same !');

  return withTransaction(async (conn) => {
    const vNo = await nextVoucherNo(conn, {
      partyCode: payload.drAccountCode,
      partyName: payload.drAccountName,
      findIn: 'Journal Voucher',
      grandTotal: drAmt.toFixed(2),
      remark: payload.drNarration || '',
      branchId: payload.branchId || '',
      dateIso: dIso,
    });
    const [maxJ] = await conn.query('SELECT IFNULL(MAX(jounralid), 0) + 1 AS j FROM journal_voucher FOR UPDATE');
    const jId = Number(maxJ[0].j);

    await conn.query(
      "INSERT INTO journal_voucher (voucherno, jounralid, date1, account_Code, acount, narration, debit_amount, credit_amount, DrCr, comapanyid, userid, entrydate, FromAccount, Branch_ID) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'Dr', '1', ?, CURDATE(), ?, ?)",
      [vNo, jId, dIso, Number(payload.drAccountCode), payload.drAccountName, payload.drNarration || '', drAmt.toFixed(2), caller.userCode, payload.crAccountName, payload.branchId]
    );
    await conn.query(
      "INSERT INTO journal_voucher (voucherno, jounralid, date1, account_Code, acount, narration, debit_amount, credit_amount, DrCr, comapanyid, userid, entrydate, FromAccount, Branch_ID) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'Cr', '1', ?, CURDATE(), ?, ?)",
      [vNo, jId, dIso, Number(payload.crAccountCode), payload.crAccountName, payload.crNarration || payload.drNarration || '', crAmt.toFixed(2), caller.userCode, payload.drAccountName, payload.branchId]
    );
    return { voucherNo: vNo, message: 'Record Saved Successfully !' };
  });
}

async function saveContraVoucher(payload, username) {
  const caller = await getCallerUser(username);
  const dIso = parseFlexibleDate(payload.date)?.isoDate || getIstNowParts(new Date()).isoDate;
  const amt = new Decimal(payload.amount || 0);
  if (amt.lte(0)) throw new Error('Amount must be greater than zero.');

  const isBranchContraRequest = Boolean(payload.isBranchContra);
  const fromBranch = payload.crBranchId || payload.branchId;
  const toBranch = payload.drBranchId || payload.branchId;

  return withTransaction(async (conn) => {
    const vNo = await nextVoucherNo(conn, {
      partyCode: payload.crAccountCode,
      partyName: payload.crAccountName,
      findIn: isBranchContraRequest ? 'Branch Contra' : 'Contra Voucher',
      grandTotal: amt.toFixed(2),
      remark: payload.narration || '',
      branchId: fromBranch || '',
      dateIso: dIso,
    });

    if (isBranchContraRequest) {
      const [maxC] = await conn.query('SELECT IFNULL(MAX(Contraid), 0) + 1 AS c FROM branchcontra_voucher FOR UPDATE');
      const cId = Number(maxC[0].c);
      await conn.query(
        "INSERT INTO branchcontra_voucher (voucherno, Contraid, date1, account_Code, acount, narration, debit_amount, credit_amount, DrCr, comapanyid, userid, entrydate, FromAccount, Branch_ID, ApproveStatus, Status) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'Dr', '1', ?, CURDATE(), ?, ?, 'Pending', 'Branch')",
        [vNo, cId, dIso, Number(payload.drAccountCode), payload.drAccountName, payload.narration || '', amt.toFixed(2), caller.userCode, payload.crAccountName, toBranch]
      );
      await conn.query(
        "INSERT INTO branchcontra_voucher (voucherno, Contraid, date1, account_Code, acount, narration, debit_amount, credit_amount, DrCr, comapanyid, userid, entrydate, FromAccount, Branch_ID, ApproveStatus, Status) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'Cr', '1', ?, CURDATE(), ?, ?, 'Pending', 'Branch')",
        [vNo, cId, dIso, Number(payload.crAccountCode), payload.crAccountName, payload.narration || '', amt.toFixed(2), caller.userCode, payload.drAccountName, fromBranch]
      );
      return { voucherNo: vNo, message: 'Branch Fund Transfer Request Submitted !' };
    }

    const [maxC] = await conn.query('SELECT IFNULL(MAX(Contraid), 0) + 1 AS c FROM contra_voucher FOR UPDATE');
    const cId = Number(maxC[0].c);
    const statusTag = payload.isBranchLogin ? 'Branch' : null;
    await conn.query(
      "INSERT INTO contra_voucher (voucherno, Contraid, date1, account_Code, acount, narration, debit_amount, credit_amount, DrCr, comapanyid, userid, entrydate, FromAccount, Branch_ID, Status) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'Dr', '1', ?, CURDATE(), ?, ?, ?)",
      [vNo, cId, dIso, Number(payload.drAccountCode), payload.drAccountName, payload.narration || '', amt.toFixed(2), caller.userCode, payload.crAccountName, toBranch, statusTag]
    );
    await conn.query(
      "INSERT INTO contra_voucher (voucherno, Contraid, date1, account_Code, acount, narration, debit_amount, credit_amount, DrCr, comapanyid, userid, entrydate, FromAccount, Branch_ID, Status) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'Cr', '1', ?, CURDATE(), ?, ?, ?)",
      [vNo, cId, dIso, Number(payload.crAccountCode), payload.crAccountName, payload.narration || '', amt.toFixed(2), caller.userCode, payload.drAccountName, fromBranch, statusTag]
    );
    return { voucherNo: vNo, message: 'Record Saved Successfully !' };
  });
}

async function listPendingBranchContra() {
  const [rows] = await pool.query(
    `SELECT c.Contraid, c.voucherno, DATE_FORMAT(c.date1, '%d-%b-%Y') AS dateFmt, c.date1,
            c.narration, c.account_Code AS crCode, c.acount AS crAccount, c.credit_amount, c.Branch_ID AS crBranchId,
            cc.account_Code AS drCode, cc.acount AS drAccount, cc.debit_amount, cc.Branch_ID AS drBranchId,
            IFNULL(c.ApproveStatus, 'Pending') AS status
     FROM branchcontra_voucher c
     LEFT JOIN branchcontra_voucher cc ON cc.voucherno = c.voucherno AND cc.DrCr = 'Dr'
     WHERE c.DrCr = 'Cr' AND IFNULL(c.ApproveStatus, 'Pending') IN ('Pending', 'Reject')
     ORDER BY c.entryid DESC LIMIT 5000`
  );
  return rows;
}

async function decideBranchContra({ contraId, action }, username) {
  return withTransaction(async (conn) => {
    if (action === 'reject') {
      await conn.query("UPDATE branchcontra_voucher SET ApproveStatus = 'Reject', ApproveDate = NOW(3) WHERE Contraid = ?", [Number(contraId)]);
      return 'Transfer Rejected!';
    }
    const [rows] = await conn.query('SELECT * FROM branchcontra_voucher WHERE Contraid = ?', [Number(contraId)]);
    if (!rows.length) throw new Error('Branch contra entry not found.');
    const [maxC] = await conn.query('SELECT IFNULL(MAX(Contraid), 0) + 1 AS c FROM contra_voucher FOR UPDATE');
    const cId = Number(maxC[0].c);
    for (const r of rows) {
      await conn.query(
        "INSERT INTO contra_voucher (voucherno, Contraid, date1, account_Code, acount, narration, debit_amount, credit_amount, DrCr, comapanyid, userid, entrydate, FromAccount, Branch_ID, Status, ApproveStatus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, CURDATE(), ?, ?, 'Branch', 'Approved')",
        [r.voucherno, cId, r.date1, r.account_Code, r.acount, r.narration, r.debit_amount, r.credit_amount, r.DrCr, username, r.FromAccount, r.Branch_ID]
      );
    }
    await conn.query("UPDATE branchcontra_voucher SET ApproveStatus = 'Approved', ApproveDate = NOW(3) WHERE Contraid = ?", [Number(contraId)]);
    return 'Approved & Posted to Contra Voucher!';
  });
}

async function deleteSingleVoucher(type, entryId) {
  const tableMap = {
    'cash-receipt': 'cash_receipt_voucher',
    'cash-payment': 'cash_payment_voucher',
    'bank-receipt': 'bank_receipt_voucher',
    'bank-payment': 'bank_payment_voucher',
    journal: 'journal_voucher',
    contra: 'contra_voucher',
  };
  const tbl = tableMap[type];
  if (!tbl) throw new Error('Invalid voucher type.');
  if (type === 'journal' || type === 'contra') {
    const idCol = type === 'journal' ? 'jounralid' : 'Contraid';
    await pool.query(`DELETE FROM ${tbl} WHERE ${idCol} = ?`, [Number(entryId)]);
  } else {
    await pool.query(`DELETE FROM ${tbl} WHERE entryid = ?`, [Number(entryId)]);
  }
  return 'Voucher Deleted Successfully !';
}

// ---------- 5. New Ledger Approval (NewLedgerApproval.aspx) ----------
async function listPendingBranchLedgers({ branchId = 'All' } = {}, username = 'superadmin') {
  const scope = await resolveCallerBranchScope(username, branchId, { defaultToFirst: false });
  const bClause = buildBranchInClause('b.BranchID', scope.branchFilterIds);
  let sql = `SELECT b.entryid, b.voucherno, DATE_FORMAT(b.date1, '%d-%b-%Y') AS dateFmt, b.date1,
                    b.LoanId, b.BranchID, b.account_code, b.account_name, b.bank_code, b.bank_name,
                    b.narration, b.amount, b.Status, p.Member_id, p.Name AS MemberName
             FROM branchbank_receipt_voucher b
             LEFT JOIN purchase_details p ON p.LoanId COLLATE utf8mb4_general_ci = b.LoanId COLLATE utf8mb4_general_ci
             WHERE IFNULL(b.Status, 'Pending') = 'Pending'${bClause.clause}
             ORDER BY b.entryid DESC LIMIT 10000`;
  const [rows] = await pool.query(sql, bClause.params);
  return rows;
}

async function approveBranchLedgers({ items = [], bankCode }, username) {
  if (!items.length) throw new Error('Select atleast one record from list then try again');
  if (!bankCode || String(bankCode) === '0') throw new Error('select Bank Account');
  const caller = await getCallerUser(username);

  return withTransaction(async (conn) => {
    const [bRows] = await conn.query('SELECT account_code, account_name FROM accounts_head WHERE account_code = ? LIMIT 1', [Number(bankCode)]);
    const bCode = bRows[0]?.account_code || Number(bankCode);
    const bName = bRows[0]?.account_name || '';

    for (const it of items) {
      await conn.query(
        "UPDATE branchbank_receipt_voucher SET Status = 'Approved', ApproveBank = ?, ApproveBankName = ? WHERE entryid = ?",
        [bCode, bName, Number(it.entryid)]
      );
      const [brExist] = await conn.query('SELECT entryid FROM bank_receipt_voucher WHERE voucherno = ? LIMIT 1', [Number(it.voucherno || 0)]);
      if (brExist.length) {
        await conn.query('UPDATE bank_receipt_voucher SET bank_code = ?, bank_name = ? WHERE voucherno = ?', [bCode, bName, Number(it.voucherno)]);
      }
    }
    return `Ledger Approved successfully! (${items.length} record(s), By User #${caller.userCode})`;
  });
}

module.exports = { paymentRegister, postPayments,
  listDashboardBanks,
  updateDashboardBank,
  getAccountingInit,
  listAccountGroups,
  saveAccountGroup,
  deleteAccountGroup,
  listAccountHeads,
  saveAccountHead,
  deleteAccountHead,
  getAccountClosingBalance,
  getBranchAccountsForVouchers,
  listVouchersByType,
  saveSingleVoucher,
  saveJournalVoucher,
  saveContraVoucher,
  listPendingBranchContra,
  decideBranchContra,
  deleteSingleVoucher,
  listPendingBranchLedgers,
  approveBranchLedgers,
};
