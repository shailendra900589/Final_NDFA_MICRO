'use strict';

const { pool, withTransaction } = require('../config/db');
const { assignable, HIDDEN_MENU_URLS } = require('./menuService');

/**
 * Mirrors Newmanage_operator.cs bindrole()
 */
async function getRoles() {
  const [rows] = await pool.query(
    `SELECT DISTINCT TRIM(group_name) AS groupName, Role_Id AS roleId
     FROM user_administration
     WHERE Role_Id IS NOT NULL AND IFNULL(TRIM(group_name), '') <> ''
     ORDER BY group_name`
  );
  return rows.map((r) => ({
    groupName: r.groupName,
    roleId: String(r.roleId),
  }));
}

/**
 * Mirrors Newmanage_operator.cs BindUser()
 */
async function getUsersByRole(roleId) {
  const [rows] = await pool.query(
    'SELECT username FROM user_administration WHERE Role_Id = ? ORDER BY username',
    [Number(roleId)]
  );
  return rows.map((r) => r.username);
}

/**
 * Mirrors Newmanage_operator.cs bindMenuAndSubmenu() + PopulateTreeView()
 */
async function getPermissionTree(roleId, userid) {
  const rId = String(roleId ?? '').trim();
  const uId = String(userid ?? '').trim();
  const isAdmin = rId === '1';
  const mainCond = isAdmin ? 'AStatus = 1' : 'UStatus = 1';
  const subCond = isAdmin ? 'AStatus = 1' : 'UStatus = 1';

  const [mainMenus] = await pool.query(
    `SELECT M_ID, TRIM(Menu) AS Menu FROM menu_master WHERE ${mainCond} ORDER BY M_ID`
  );
  const [allSubUrls] = await pool.query(
    `SELECT Url_ID, M_ID, TRIM(Url_Name) AS Url_Name, TRIM(Url) AS Url
     FROM url_master
     WHERE ${subCond}
     ORDER BY M_ID, IFNULL(sequence, 0), Url_ID`
  );

  let checkedMain = new Set();
  let checkedSub = new Set();
  if (rId && uId) {
    const [permRows] = await pool.query(
      `SELECT URL_ID, MainUrl_Id
       FROM admin_role_url_details
       WHERE UPPER(IFNULL(Status, '')) = 'Y' AND Role_Id = ? AND Userid = ?`,
      [Number(rId), uId]
    );
    for (const p of permRows) {
      if (p.MainUrl_Id !== null && p.MainUrl_Id !== undefined) {
        checkedMain.add(Number(p.MainUrl_Id));
      }
      if (p.URL_ID !== null && p.URL_ID !== undefined) {
        checkedSub.add(Number(p.URL_ID));
      }
    }
  }

  const childrenByMenu = new Map();
  for (const s of allSubUrls) {
    if (!assignable(s.M_ID,s.Url_ID)) continue;
    if (HIDDEN_MENU_URLS.has(String(s.Url || '').trim().toLowerCase())) continue;
    if (!childrenByMenu.has(s.M_ID)) {
      childrenByMenu.set(s.M_ID, []);
    }
    childrenByMenu.get(s.M_ID).push({
      urlId: Number(s.Url_ID),
      menu: s.Url_Name,
      url: s.Url,
      checked: checkedSub.has(Number(s.Url_ID)),
    });
  }

  return mainMenus.filter(m => assignable(m.M_ID)).map((m) => ({
    mId: Number(m.M_ID),
    menu: m.Menu,
    checked: checkedMain.has(Number(m.M_ID)),
    children: childrenByMenu.get(Number(m.M_ID)) || [],
  }));
}

/**
 * Mirrors Newmanage_operator.cs Button1_Click() + ConnectionClass InsertUpdateMenuRights / InsertUpdateMainMenuRights
 * Replaces USP_I_ROLE_RIGHT and USP_I_MainROLE_RIGHT inside a transaction.
 */
async function savePermissions(roleId, userid, { mainMenuIds = [], subUrlIds = [] }) {
  const rId = Number(roleId);
  const uId = String(userid || '').trim();
  if (!rId || !uId) {
    return { ok: false, message: 'Role and User are required' };
  }

  const uniqueMain = [...new Set(mainMenuIds.map(Number).filter((x) => !Number.isNaN(x)))];
  const uniqueSub = [...new Set(subUrlIds.map(Number).filter((x) => !Number.isNaN(x)))];

  const [target] = await pool.query('SELECT 1 FROM user_administration WHERE username=? AND Role_Id=?',[uId,rId]);
  if (!target.length) return {ok:false,message:'User and role do not match.'};
  const tree = await getPermissionTree(rId, '');
  const valid = new Set(tree.filter(n=>uniqueMain.includes(n.mId)).flatMap(n=>n.children.map(c=>c.urlId)));
  if (uniqueMain.some(id=>!tree.some(n=>n.mId===id)) || uniqueSub.some(id=>!valid.has(id))) {
    return {ok:false,message:'Invalid permission selection. Reload permissions and try again.'};
  }
  await withTransaction(async (conn) => {
    if (rId === 1 && uId.toLowerCase() === 'superadmin') {
      // Preserve system-only grants which are not part of the assignment editor.
      const [existing] = await conn.query("SELECT MainUrl_Id,URL_ID FROM admin_role_url_details WHERE Role_Id=? AND Userid=? AND Status='Y' FOR UPDATE",[rId,uId]);
      const visible = new Set(tree.flatMap(m=>m.children.map(c=>c.urlId)));
      for (const row of existing) {
        if (row.MainUrl_Id && !tree.some(n=>n.mId===Number(row.MainUrl_Id)) && !uniqueMain.includes(Number(row.MainUrl_Id))) uniqueMain.push(Number(row.MainUrl_Id));
        if (row.URL_ID && !visible.has(Number(row.URL_ID)) && !uniqueSub.includes(Number(row.URL_ID))) uniqueSub.push(Number(row.URL_ID));
      }
    }
    await conn.query(
      'DELETE FROM admin_role_url_details WHERE Role_Id = ? AND Userid = ?',
      [rId, uId]
    );

    for (const mId of uniqueMain) {
      await conn.query(
        "INSERT INTO admin_role_url_details (Role_Id, URL_ID, Status, MainUrl_Id, Userid) VALUES (?, NULL, 'Y', ?, ?)",
        [rId, mId, uId]
      );
    }

    for (const uIdItem of uniqueSub) {
      await conn.query(
        "INSERT INTO admin_role_url_details (Role_Id, URL_ID, Status, MainUrl_Id, Userid) VALUES (?, ?, 'Y', NULL, ?)",
        [rId, uIdItem, uId]
      );
    }
  });

  return { ok: true, message: 'Permission updated successfully.....' };
}

module.exports = {
  getRoles,
  getUsersByRole,
  getPermissionTree,
  savePermissions,
};
