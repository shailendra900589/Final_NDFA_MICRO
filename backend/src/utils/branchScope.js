'use strict';

const { pool } = require('../config/db');

const ADMIN_GROUP_SET = new Set(['Administrator', 'Auditor', 'SuperAdministrator', 'Director']);

function isAdminCaller(caller) {
  if (!caller) return false;
  if (String(caller.roleId || '') === '1') return true;
  return ADMIN_GROUP_SET.has(String(caller.groupName || '').trim());
}

async function resolveCallerBranchScope(callerOrUsername, requestedBranchId = '', options = {}) {
  const { defaultToFirst = true } = options;
  let caller = callerOrUsername;
  if (typeof callerOrUsername === 'string') {
    const [uRows] = await pool.query(
      'SELECT user_code, username, group_name, Role_Id FROM user_administration WHERE username = ? LIMIT 1',
      [callerOrUsername]
    );
    if (!uRows.length) throw Object.assign(new Error('Unknown account.'), { status: 403 });
    const r = uRows[0];
    caller = {
      userCode: r.user_code !== undefined && r.user_code !== null ? String(r.user_code) : '',
      username: r.username || callerOrUsername,
      groupName: String(r.group_name || '').trim(),
      roleId: r.Role_Id !== undefined && r.Role_Id !== null ? String(r.Role_Id) : '',
    };
  }

  const isAdmin = isAdminCaller(caller);
  const [branches] = isAdmin
    ? await pool.query('SELECT DISTINCT Branch_ID, UPPER(Branch) AS Branch FROM branch_master ORDER BY Branch')
    : await pool.query(
        'SELECT DISTINCT Branch_ID, UPPER(Branch) AS Branch FROM branch_master WHERE UserId = ? AND IFNULL(UsrSeleted, 1) = 1 ORDER BY Branch',
        [caller.userCode]
      );

  const allowedBranchIds = branches.map((b) => String(b.Branch_ID));
  const reqRaw = String(requestedBranchId || '').trim();
  const wantsSpecific = Boolean(reqRaw && reqRaw !== 'All' && reqRaw !== 'Select');

  let effectiveBranchId = '';
  let branchFilterIds = null;

  if (isAdmin) {
    if (wantsSpecific) {
      effectiveBranchId = reqRaw;
      branchFilterIds = [reqRaw];
    } else if (reqRaw === 'All' || !defaultToFirst) {
      effectiveBranchId = 'All';
      branchFilterIds = null;
    } else {
      effectiveBranchId = allowedBranchIds[0] || '';
      branchFilterIds = effectiveBranchId ? [effectiveBranchId] : null;
    }
  } else {
    // Non-Admin branch users can NEVER bypass branch scope with 'All' or foreign branchId
    if (wantsSpecific && allowedBranchIds.includes(reqRaw)) {
      effectiveBranchId = reqRaw;
      branchFilterIds = [reqRaw];
    } else if (reqRaw === 'All') {
      effectiveBranchId = allowedBranchIds[0] || '';
      branchFilterIds = allowedBranchIds.length ? allowedBranchIds : ['__NONE__'];
    } else if (defaultToFirst) {
      effectiveBranchId = allowedBranchIds[0] || '';
      branchFilterIds = effectiveBranchId ? [effectiveBranchId] : ['__NONE__'];
    } else {
      effectiveBranchId = allowedBranchIds[0] || '';
      branchFilterIds = allowedBranchIds.length ? allowedBranchIds : ['__NONE__'];
    }
  }

  return {
    caller,
    isAdmin,
    branches,
    allowedBranchIds,
    effectiveBranchId,
    branchFilterIds,
  };
}

/**
 * Helper to build a parameterized `col IN (?, ...)` SQL clause from resolved branchFilterIds.
 */
function buildBranchInClause(colSql, branchFilterIds) {
  if (!branchFilterIds) return { clause: '', params: [] };
  const list = branchFilterIds.length ? branchFilterIds : ['__NONE__'];
  return {
    clause: ` AND ${colSql} IN (${list.map(() => '?').join(',')})`,
    params: list.map((x) => String(x)),
  };
}

module.exports = {
  isAdminCaller,
  resolveCallerBranchScope,
  buildBranchInClause,
};
