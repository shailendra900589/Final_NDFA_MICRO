'use strict';
const { parseBackDays, canManageBackDates } = require('../utils/backDatePermission');

const { pool, withTransaction } = require('../config/db');
const { toBool } = require('../middleware/auth');
const { computeBackAccessDateTime } = require('../utils/dates');

// Exact ddlgroup items from UserAdministration.aspx lines 103-110
const USER_GROUPS = [
  { value: '', label: '-- Select --' },
  { value: '1', label: 'Administrator' },
  { value: '2', label: 'User' },
  { value: '3', label: 'Branch' },
  { value: '4', label: 'Director' },
  { value: '5', label: 'Security Officer' },
  { value: '6', label: 'Call Entry' },
];

function serializeUserRow(row) {
  return {
    userCode: String(row.user_code),
    username: row.username || '',
    password: row.pass || '',
    groupName: row.group_name || '',
    roleId: row.Role_Id !== null && row.Role_Id !== undefined ? String(row.Role_Id) : '',
    backDays: row.BackDays !== null && row.BackDays !== undefined ? String(row.BackDays) : '0',
    backAccessDate: row.BackAccessDate || null,
    readRecord: toBool(row.read_record),
    addRecord: toBool(row.add_record),
    modifyRecord: toBool(row.modify_record),
    deleteRecord: toBool(row.delete_record),
    removeUser: toBool(row.remove_user),
    updateUser: toBool(row.update_user),
    createUser: toBool(row.create_user),
    viewUser: toBool(row.view_user),
    loginDatetime: row.LoginDatetime || null,
  };
}

async function listUsers(filterUsername = null) {
  let sql = "SELECT * FROM user_administration WHERE IFNULL(group_name, '') NOT IN ('Customer', 'Collector') ORDER BY user_code";
  const params = [];
  if (filterUsername) {
    sql = 'SELECT * FROM user_administration WHERE username = ? ORDER BY user_code';
    params.push(filterUsername);
  }
  const [rows] = await pool.query(sql, params);
  return rows.map(serializeUserRow);
}

async function searchUsernames(prefix) {
  const [rows] = await pool.query(
    'SELECT username FROM user_administration WHERE username LIKE ? LIMIT 10',
    [`${String(prefix || '')}%`]
  );
  return rows.map((r) => r.username);
}

async function getUserForEdit(userCode) {
  const [rows] = await pool.query(
    'SELECT * FROM user_administration WHERE user_code = ? LIMIT 1',
    [userCode]
  );
  if (!rows.length) {
    return null;
  }
  const user = serializeUserRow(rows[0]);
  const [loanTypes] = await pool.query(
    'SELECT LoanType FROM loantypeuser WHERE UserName = ?',
    [user.username]
  );
  const ltSet = new Set(loanTypes.map((r) => String(r.LoanType || '').toUpperCase()));
  return {
    ...user,
    loanTypeSaral: ltSet.has('I'),
    loanTypeCv: ltSet.has('D'),
  };
}

async function createUser(payload, entryBy) {
  const days = parseBackDays(payload.backDays ?? 0);
  if (days && !await canManageBackDates(entryBy)) throw new Error('Back date permission denied.');
  const groupObj = USER_GROUPS.find((g) => g.value === String(payload.roleId || ''));
  const groupName = payload.groupName || (groupObj ? groupObj.label : '');
  const roleId = Number(payload.roleId || 0);

  return withTransaction(async (conn) => {
    const [maxRows] = await conn.query(
      'SELECT IFNULL(MAX(user_code) + 1, 1) AS nextCode FROM user_administration FOR UPDATE'
    );
    const nextCode = maxRows[0].nextCode;

    await conn.query(
      `INSERT INTO user_administration
        (user_code, username, pass, group_name, read_record, add_record, modify_record, delete_record, remove_user, update_user, create_user, view_user, Role_Id, BackDays, BackAccessDate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        nextCode,
        payload.username,
        payload.password,
        groupName,
        payload.readRecord ? 1 : 0,
        payload.addRecord ? 1 : 0,
        payload.modifyRecord ? 1 : 0,
        payload.deleteRecord ? 1 : 0,
        payload.removeUser ? 1 : 0,
        payload.updateUser ? 1 : 0,
        payload.createUser ? 1 : 0,
        payload.viewUser ? 1 : 0,
        roleId, days, days ? computeBackAccessDateTime(days) : null,
      ]
    );

    if (payload.loanTypeSaral) {
      await conn.query(
        "INSERT INTO loantypeuser (UserName, LoanType, EntryDate, EntryBy) VALUES (?, 'I', NOW(), ?)",
        [payload.username, entryBy]
      );
    }
    if (payload.loanTypeCv) {
      await conn.query(
        "INSERT INTO loantypeuser (UserName, LoanType, EntryDate, EntryBy) VALUES (?, 'D', NOW(), ?)",
        [payload.username, entryBy]
      );
    }

    return { ok: true, userCode: String(nextCode), message: 'Record Saved Successfully !' };
  });
}

async function updateUser(oldUsername, payload, entryBy) {
  const groupObj = USER_GROUPS.find((g) => g.value === String(payload.roleId || ''));
  const groupName = payload.groupName || (groupObj ? groupObj.label : '');
  const roleId = Number(payload.roleId || 0);
  const targetUser = payload.username;
  const editDays = payload.backDays !== undefined && await canManageBackDates(entryBy);

  return withTransaction(async (conn) => {
    if (!editDays) {
      await conn.query(
        `UPDATE user_administration
         SET username = ?, pass = ?, group_name = ?, read_record = ?, add_record = ?,
             modify_record = ?, delete_record = ?, remove_user = ?, update_user = ?,
             create_user = ?, view_user = ?, Role_Id = ?
         WHERE username = ?`,
        [
          targetUser,
          payload.password,
          groupName,
          payload.readRecord ? 1 : 0,
          payload.addRecord ? 1 : 0,
          payload.modifyRecord ? 1 : 0,
          payload.deleteRecord ? 1 : 0,
          payload.removeUser ? 1 : 0,
          payload.updateUser ? 1 : 0,
          payload.createUser ? 1 : 0,
          payload.viewUser ? 1 : 0,
          roleId,
          oldUsername,
        ]
      );
    } else {
      const backDaysNum = parseBackDays(payload.backDays);
      const backAccessDate = backDaysNum ? computeBackAccessDateTime(backDaysNum) : null;
      await conn.query(
        `UPDATE user_administration
         SET username = ?, pass = ?, group_name = ?, read_record = ?, add_record = ?,
             modify_record = ?, delete_record = ?, remove_user = ?, update_user = ?,
             create_user = ?, view_user = ?, Role_Id = ?, BackAccessDate = ?, BackDays = ?
         WHERE username = ?`,
        [
          targetUser,
          payload.password,
          groupName,
          payload.readRecord ? 1 : 0,
          payload.addRecord ? 1 : 0,
          payload.modifyRecord ? 1 : 0,
          payload.deleteRecord ? 1 : 0,
          payload.removeUser ? 1 : 0,
          payload.updateUser ? 1 : 0,
          payload.createUser ? 1 : 0,
          payload.viewUser ? 1 : 0,
          roleId,
          backAccessDate,
          backDaysNum,
          oldUsername,
        ]
      );
    }

    await conn.query(
      `INSERT INTO loantypeuserhistory (Tid, UserName, LoanType, EntryDate, EntryBy, Updatedate, UpdatedBy)
       SELECT Tid, UserName, LoanType, EntryDate, EntryBy, NOW(), ? FROM loantypeuser WHERE UserName = ?`,
      [entryBy, targetUser]
    );
    await conn.query('DELETE FROM loantypeuser WHERE UserName = ?', [targetUser]);

    if (payload.loanTypeSaral) {
      await conn.query(
        "INSERT INTO loantypeuser (UserName, LoanType, EntryDate, EntryBy) VALUES (?, 'I', NOW(), ?)",
        [targetUser, entryBy]
      );
    }
    if (payload.loanTypeCv) {
      await conn.query(
        "INSERT INTO loantypeuser (UserName, LoanType, EntryDate, EntryBy) VALUES (?, 'D', NOW(), ?)",
        [targetUser, entryBy]
      );
    }

    return { ok: true, message: 'Record Updated Successfully !' };
  });
}

async function deleteUser(userCode, entryBy) {
  return withTransaction(async (conn) => {
    const [uRows] = await conn.query(
      'SELECT user_code, username FROM user_administration WHERE user_code = ? LIMIT 1',
      [userCode]
    );
    if (!uRows.length) {
      return { ok: false, status: 404, message: 'User not found' };
    }
    const targetUsername = uRows[0].username;

    const [cardRows] = await conn.query(
      'SELECT COUNT(1) AS cnt FROM loancarduser WHERE userId = ?',
      [targetUsername]
    );
    if (Number(cardRows[0].cnt) > 0) {
      return {
        ok: false,
        status: 409,
        message: 'Record cannot be Deleted..Entry exists in secondary Record !',
      };
    }

    await conn.query(
      'DELETE FROM user_administration WHERE user_code = ? AND username = ?',
      [userCode, targetUsername]
    );
    await conn.query(
      `INSERT INTO loantypeuserhistory (Tid, UserName, LoanType, EntryDate, EntryBy, Updatedate, UpdatedBy)
       SELECT Tid, UserName, LoanType, EntryDate, EntryBy, NOW(), ? FROM loantypeuser WHERE UserName = ?`,
      [entryBy, targetUsername]
    );
    await conn.query('DELETE FROM loantypeuser WHERE UserName = ?', [targetUsername]);

    return { ok: true, message: 'Record Deleted Successfully !' };
  });
}

module.exports = {
  USER_GROUPS,
  listUsers,
  searchUsernames,
  getUserForEdit,
  createUser,
  updateUser,
  deleteUser,
};
