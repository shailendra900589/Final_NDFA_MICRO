'use strict';

const express = require('express');
const env = require('../config/env');
const { requireAuth } = require('../middleware/auth');
const authService = require('../services/authService');
const { getMenuForUser } = require('../services/menuService');
const { getHeaderClockDash, getDashboardClockUpper } = require('../utils/dates');

const router = express.Router();

router.get('/company', async (req, res, next) => {
  try {
    const company = await authService.getCompanyDetails();
    res.json({ ok: true, company });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const { username, password, btnClickedId } = req.body || {};
    const result = await authService.authenticateUser({
      username,
      password,
      btnClickedId,
    });

    if (!result.ok) {
      return res.status(401).json({ ok: false, message: result.message });
    }

    if (result.sessionData.role_id === '2') {
      const { resolveCallerBranchScope } = require('../utils/branchScope');
      const scope = await resolveCallerBranchScope(result.sessionData.username, 'All');
      const assigned = [...new Set(scope.allowedBranchIds)];
      // Prefer the home branch only while it remains assigned.
      const homes = new Map([['310:NDMFCC', '001'], ['309:NDMFDEO', '004'], ['380:NDMFSON', '009'], ['526:HEADOFFICE', '0010'], ['2014:NDPTWL', '0014']]);
      const key = result.sessionData.UserCode + ':' + result.sessionData.username.trim().toUpperCase();
      const selected = assigned.includes(homes.get(key)) ? homes.get(key) : assigned[0];
      if (!selected || !assigned.includes(selected)) {
        return res.status(403).json({ok:false,message:'Ask your administrator to configure your home branch.'});
      }
      result.sessionData.loginBranchId = selected;
    }
    req.session.regenerate((regenErr) => {
      if (regenErr) return next(regenErr);
      Object.assign(req.session, result.sessionData);
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        return res.json({
          ok: true,
          user: result.user,
          redirectTo: result.redirectTo,
          sessionTimeoutMinutes: env.session.maxAgeMinutes,
        });
      });
    });
  } catch (err) {
    next(err);
  }
});

router.post('/superlogin', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    const result = await authService.authenticateSuperadmin({
      username,
      password,
    });

    if (!result.ok) {
      return res.status(401).json({ ok: false, message: result.message });
    }

    req.session.regenerate((regenErr) => {
      if (regenErr) return next(regenErr);
      Object.assign(req.session, result.sessionData);
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        return res.json({
          ok: true,
          user: result.user,
          redirectTo: result.redirectTo,
          sessionTimeoutMinutes: env.session.maxAgeMinutes,
        });
      });
    });
  } catch (err) {
    next(err);
  }
});

function handleLogout(req, res, next) {
  if (!req.session) {
    res.clearCookie('nirmaldhara.sid');
    return res.json({ ok: true, redirectTo: '/login' });
  }
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('nirmaldhara.sid');
    return res.json({ ok: true, redirectTo: '/login' });
  });
}

router.post('/logout', handleLogout);
router.get('/logout', handleLogout);

router.get('/session', async (req, res, next) => {
  try {
    const [company, user] = await Promise.all([
      authService.getCompanyDetails(),
      req.session?.username ? authService.getUserByUsername(req.session.username) : null,
    ]);
    if (!req.session || !req.session.username) {
      return res.json({
        ok: true,
        authenticated: false,
        company,
      });
    }
    if (!user) {
      return res.json({
        ok: true,
        authenticated: false,
        company,
      });
    }
    let navigation = {};
    if (req.query.includeMenu === 'true') {
      navigation = {
        menu: await getMenuForUser(user.roleId, user.username),
        serverTimeDashboard: getDashboardClockUpper(),
      };
    }
    return res.json({
      ok: true,
      authenticated: true,
      ...navigation,
      user,
      session: {
        UserCode: req.session.UserCode,
        username: req.session.username,
        GroupName: req.session.GroupName,
        companyid: req.session.companyid,
        role_id: req.session.role_id,
        DAgentID: req.session.DAgentID,
        userid: req.session.userid,
      },
      company,
      serverTime: getHeaderClockDash(),
      sessionTimeoutMinutes: env.session.maxAgeMinutes,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await authService.getUserByUsername(req.session.username);
    if (!user) {
      return res.status(401).json({ ok: false, message: 'User record not found' });
    }
    const company = await authService.getCompanyDetails();
    return res.json({
      ok: true,
      user,
      session: {
        UserCode: req.session.UserCode,
        username: req.session.username,
        GroupName: req.session.GroupName,
        companyid: req.session.companyid,
        role_id: req.session.role_id,
        DAgentID: req.session.DAgentID,
        userid: req.session.userid,
      },
      company,
      serverTime: getHeaderClockDash(),
      sessionTimeoutMinutes: env.session.maxAgeMinutes,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { oldPassword, newPassword, confirmPassword } = req.body || {};
    const result = await authService.changePassword({
      username: req.session.username,
      oldPassword,
      newPassword,
      confirmPassword,
    });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
