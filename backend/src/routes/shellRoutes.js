'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const menuService = require('../services/menuService');
const authService = require('../services/authService');
const { getHeaderClockDash, getDashboardClockUpper } = require('../utils/dates');

const router = express.Router();

router.get('/menu', requireAuth, async (req, res, next) => {
  try {
    const roleId = req.session.role_id;
    const userid = req.session.DAgentID || req.session.username;
    const [menu, company, user] = await Promise.all([
      menuService.getMenuForUser(roleId, userid),
      authService.getCompanyDetails(),
      authService.getUserByUsername(req.session.username),
    ]);
    return res.json({
      ok: true,
      menu,
      company,
      username: req.session.username,
      groupName: req.session.GroupName,
      roleId: String(roleId || ''),
      user,
      serverTimeDash: getHeaderClockDash(),
      serverTimeDashboard: getDashboardClockUpper(),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
