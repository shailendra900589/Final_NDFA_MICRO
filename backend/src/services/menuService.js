'use strict';

const { pool } = require('../config/db');

// Removed legacy manual approval screens: Loan Registration flows directly into Disbursement.
// Match the links offered in Assign Permission. Retired grants stay inert.
const retiredIds = new Set([17,23,1091,1111,2131,10,11,50,54,58,1066,3,1113,1112,13,14,1104,2121,1120,59,63,64,65,1065,41,48,49,1088,1089]);
function assignable(menuId,urlId) {
  return Number(menuId) !== 9 && !retiredIds.has(Number(urlId));
}
const HIDDEN_MENU_URLS = new Set([
  'documentuploadapproval.aspx',
  'memberapprovedlist.aspx',
]);

/**
 * Reconstructs MasterPage.cs / Report.cs navigation queries (USP_S_GET_MainMENU + USP_S_GET_SUB_MENUNew)
 * directly from menu_master, url_master, and admin_role_url_details.
 */
async function getMenuForUser(roleId, userid) {
  const rId = String(roleId ?? '').trim();
  const uId = String(userid ?? '').trim();
  if (!rId || !uId) {
    return [];
  }

  const isAdminRole = rId === '1';
  const mainStatusCol = isAdminRole ? 'm.AStatus' : 'm.UStatus';
  const subStatusCol = isAdminRole ? 'u.AStatus' : 'u.UStatus';

  const [mainRows] = await pool.query(
    `SELECT DISTINCT m.M_ID, TRIM(m.Menu) AS Menu, TRIM(IFNULL(m.URL, '#')) AS URL
     FROM menu_master m
     INNER JOIN admin_role_url_details a ON a.MainUrl_Id = m.M_ID
     WHERE a.Role_Id = ? AND a.Userid = ? AND a.Status = 'Y' AND ${mainStatusCol} = 1
     ORDER BY m.M_ID`,
    [Number(rId), uId]
  );

  if (!mainRows.length) {
    return [];
  }

  const menuIds = mainRows.map((m) => m.M_ID);
  const placeholders = menuIds.map(() => '?').join(',');

  const [subRows] = await pool.query(
    `SELECT DISTINCT u.Url_ID, u.M_ID, TRIM(u.Url) AS Url, TRIM(u.Url_Name) AS Url_Name, IFNULL(u.sequence, 0) AS sequence
     FROM url_master u
     INNER JOIN admin_role_url_details a ON a.URL_ID = u.Url_ID
     WHERE a.Role_Id = ? AND a.Userid = ? AND a.Status = 'Y'
       AND u.M_ID IN (${placeholders}) AND ${subStatusCol} = 1
     ORDER BY u.M_ID, IFNULL(u.sequence, 0), u.Url_ID`,
    [Number(rId), uId, ...menuIds]
  );

  const byMenu = new Map();
  for (const sub of subRows) {
    const normUrl = String(sub.Url || '').trim().toLowerCase();
    if ((uId.toLowerCase() !== 'superadmin' && !assignable(sub.M_ID, sub.Url_ID)) || HIDDEN_MENU_URLS.has(normUrl)) continue;
    if (!byMenu.has(sub.M_ID)) {
      byMenu.set(sub.M_ID, []);
    }
    byMenu.get(sub.M_ID).push({
      urlId: sub.Url_ID,
      url: sub.Url,
      urlName: sub.Url_Name,
      sequence: Number(sub.sequence || 0),
    });
  }

  return mainRows
    .map((m) => ({
      mId: m.M_ID,
      menu: m.Menu,
      url: m.URL,
      children: byMenu.get(m.M_ID) || [],
    }))
    .filter((item) => {
      const hasUrl = item.url && item.url !== '#';
      return hasUrl || item.children.length > 0;
    });
}

module.exports = {
  getMenuForUser,
  assignable, HIDDEN_MENU_URLS,
};
