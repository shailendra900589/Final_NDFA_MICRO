'use strict';

const { pool } = require('../config/db');
const { getIstNowParts } = require('./dates');

const { isAdminCaller } = require('./branchScope');

function parseBackDays(value) {
  if (!['number','string'].includes(typeof value) || !/^\d+$/.test(String(value)) || Number(value) > 3650) {
    throw Object.assign(new Error('Enter a whole number of back days from 0 to 3650.'), { status: 400 });
  }
  return Number(value);
}

async function canManageBackDates(username) {
  const [rows] = await pool.query(
    'SELECT user_code FROM user_administration WHERE username = ? AND Role_Id = 1 AND update_user = 1 LIMIT 1',
    [username]
  );
  return rows.length > 0;
}

async function getUserBackDateStatus(username) {
  const [users] = await pool.query(
    'SELECT username, user_code, Role_Id, group_name, BackDays FROM user_administration WHERE username = ? LIMIT 1',
    [String(username || '')]
  );
  const user = users[0];
  const disabled = { backDays: 0, backDateBranchIds: [], backDateBranchCodes: [] };
  if (!user) return disabled;
  const unlimited = Number(user.Role_Id) === 1 && String(user.username).toLowerCase() === 'superadmin';
  let backDays;
  if (unlimited) {
    // Existing date pickers use a relative minimum. Cover the entire MySQL DATE range.
    backDays = (Date.parse(getIstNowParts(new Date()).isoDate) - Date.parse('1000-01-01')) / 86400000;
  } else {
    try { backDays = parseBackDays(user.BackDays); } catch { return disabled; }
    if (!backDays) return disabled;
  }
  const allBranches = isAdminCaller({roleId: user.Role_Id, groupName: user.group_name});
  const [bRows] = await pool.query(
    `SELECT DISTINCT TRIM(bm.Branch_ID) AS branchId, TRIM(bm.Branch_code) AS branchCode
     FROM branch_master bm
     WHERE ? = 1 OR ((? = 1 OR (bm.UserId = ? AND IFNULL(bm.UsrSeleted, 1) = 1))
       AND ((bm.UserId = ? AND bm.BackDate = 1) OR EXISTS (
         SELECT 1 FROM backdatebranches b WHERE IFNULL(b.IsEnable, 1) = 1
           AND TRIM(b.Branch_code) = TRIM(bm.Branch_code)
       )))`,
    [Number(unlimited), allBranches ? 1 : 0, user.user_code, user.user_code]
  );
  return {
    backDays,
    backDateBranchIds: bRows.map(r => r.branchId).filter(Boolean),
    backDateBranchCodes: bRows.map(r => r.branchCode).filter(Boolean),
  };
}

/**
 * Enforces .NET BackDateBranches + user_administration.BackDays rules when a user
 * performs a back-dated Recovery, Extra Amount, Disbursement, or Registration entry.
 */
async function assertBackDateAllowed({
  username,
  branchId,
  targetIso,
  todayIso = getIstNowParts(new Date()).isoDate,
  backDateEntry = false,
  rangeErrorMessage = 'The selected date is outside your allowed back-date range.',
}) {
  if (targetIso === todayIso) return;
  const target = new Date(targetIso);
  if (!Number.isFinite(target.getTime()) || target.toISOString().slice(0, 10) !== targetIso || targetIso > todayIso) {
    throw new Error('Select a valid date.');
  }

  if (targetIso !== todayIso && !backDateEntry) {
    throw new Error('Enable Back Date Entry to select a past date.');
  }

  const { backDays, backDateBranchIds } = await getUserBackDateStatus(username);
  const branchRef = String(branchId || '').trim();
  if (backDays <= 0 || !backDateBranchIds.includes(branchRef)) {
    throw new Error('Back-date entry requires an enabled branch and a positive Back Days allowance.');
  }

  const daysAgo = (Date.parse(todayIso) - Date.parse(targetIso)) / 86400000;
  if (daysAgo > backDays) {
    throw new Error(rangeErrorMessage);
  }
}

module.exports = {
  parseBackDays, canManageBackDates,
  getUserBackDateStatus,
  assertBackDateAllowed,
};
