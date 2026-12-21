'use strict';

const { pool } = require('../config/db');
const { toBool } = require('../middleware/auth');

async function getCompanyDetails() {
  const [rows] = await pool.query('SELECT Name, Address, Webcontact FROM company_details LIMIT 1');
  if (!rows.length) {
    return { name: '', address: '', webcontact: '' };
  }
  const row = rows[0];
  return {
    name: row.Name || '',
    address: row.Address || '',
    webcontact: row.Webcontact || '',
  };
}

/**
 * Exact post-login redirect logic from App_Web_2jr1xwnm/login.cs lines 115-142.
 */
function resolvePostLoginRoute(groupName, btnClickedId) {
  const g = String(groupName || '');
  const upper = g.toUpperCase();
  if (upper === 'USER' && btnClickedId !== 'btnAccounting') {
    return '/dashboard';
  }
  if (upper === 'AUDITOR') {
    return '/dashboard';
  }
  if (btnClickedId === 'btnAccounting') {
    return '/accounting/dashboard';
  }
  if (upper === 'BRANCH') {
    return '/reports';
  }
  if (g === 'Call Enrty' || g === 'Security Officer') {
    return '/calling-entry';
  }
  if (g === 'SuperAdministrator') {
    return '/dashboard-new';
  }
  return '/dashboard';
}

function mapUserRights(row) {
  return {
    userCode: String(row.user_code),
    username: row.username || '',
    groupName: String(row.group_name || '').trim(),
    roleId: row.Role_Id !== null && row.Role_Id !== undefined ? String(row.Role_Id) : '',
    companyId: String(row.company_id || '').trim(),
    readRecord: toBool(row.read_record),
    addRecord: toBool(row.add_record),
    modifyRecord: toBool(row.modify_record),
    deleteRecord: toBool(row.delete_record),
    removeUser: toBool(row.remove_user),
    updateUser: toBool(row.update_user),
    createUser: toBool(row.create_user),
    viewUser: toBool(row.view_user),
    backDays: row.BackDays !== null && row.BackDays !== undefined ? Number(row.BackDays) : 0,
    backAccessDate: row.BackAccessDate || null,
  };
}

function buildSessionData(row, enteredUsername) {
  return {
    UserCode: String(row.user_code),
    username: row.username || '',
    GroupName: String(row.group_name || '').trim(),
    companyid: String(row.company_id || '').trim(),
    role_id: row.Role_Id !== null && row.Role_Id !== undefined ? String(row.Role_Id) : '',
    DAgentID: enteredUsername,
    userid: enteredUsername,
  };
}

async function authenticateUser({ username, password, btnClickedId = 'Button1' }) {
  const uname = String(username || '');
  const pass = String(password || '');

  const [rows] = await pool.query(
    'SELECT * FROM user_administration WHERE username = ? LIMIT 1',
    [uname]
  );

  if (!rows.length) {
    return { ok: false, message: 'Invalid User Name or Password!!!' };
  }

  const row = rows[0];
  const storedPass = row.pass !== null && row.pass !== undefined ? String(row.pass) : '';

  // Exact C# comparison: txtpass.Text != "" && txtpass.Text == pwd
  if (pass === '' || pass !== storedPass) {
    return { ok: false, message: 'Invalid User Name or Password!!!' };
  }

  await pool.query(
    'UPDATE user_administration SET LoginDatetime = NOW() WHERE username = ? AND user_code = ?',
    [row.username, row.user_code]
  );

  const sessionData = buildSessionData(row, uname);
  const redirectTo = resolvePostLoginRoute(row.group_name, btnClickedId);

  return {
    ok: true,
    sessionData,
    user: mapUserRights(row),
    redirectTo,
  };
}

async function authenticateSuperadmin({ username, password }) {
  const uname = String(username || '');
  const pass = String(password || '');

  const [rows] = await pool.query(
    "SELECT * FROM user_administration WHERE username = ? AND group_name = 'SuperAdministrator' LIMIT 1",
    [uname]
  );

  if (!rows.length) {
    return { ok: false, message: 'Invalid User Name or Password!!!' };
  }

  const row = rows[0];
  const storedPass = row.pass !== null && row.pass !== undefined ? String(row.pass) : '';

  if (pass === '' || pass !== storedPass) {
    return { ok: false, message: 'Invalid User Name or Password!!!' };
  }

  await pool.query(
    'UPDATE user_administration SET LoginDatetime = NOW() WHERE username = ? AND user_code = ?',
    [row.username, row.user_code]
  );

  return {
    ok: true,
    sessionData: buildSessionData(row, uname),
    user: mapUserRights(row),
    redirectTo: '/dashboard-new',
  };
}

async function getUserByUsername(username) {
  const [rows] = await pool.query(
    'SELECT * FROM user_administration WHERE username = ? LIMIT 1',
    [username]
  );
  if (!rows.length) return null;
  return mapUserRights(rows[0]);
}

async function changePassword({ username, oldPassword, newPassword, confirmPassword }) {
  const oldP = String(oldPassword || '');
  const newP = String(newPassword || '');
  const confP = String(confirmPassword || '');

  if (confP !== newP) {
    return {
      ok: false,
      field: 'confirmPassword',
      message: 'Confirm Password Does not Matched, Please check !',
    };
  }

  const [rows] = await pool.query(
    'SELECT * FROM user_administration WHERE username = ? LIMIT 1',
    [username]
  );

  if (!rows.length || String(rows[0].pass ?? '') !== oldP) {
    return {
      ok: false,
      field: 'oldPassword',
      message: 'Old Password is Incorrect, Please check !',
    };
  }

  await pool.query(
    'UPDATE user_administration SET pass = ? WHERE username = ? AND pass = ?',
    [newP, username, oldP]
  );

  return {
    ok: true,
    message: 'Password Changed Successfully !',
  };
}

module.exports = {
  getCompanyDetails,
  resolvePostLoginRoute,
  authenticateUser,
  authenticateSuperadmin,
  getUserByUsername,
  changePassword,
};
