'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const permissionService = require('../services/permissionService');
const { getHeaderClockDash } = require('../utils/dates');

const router = express.Router();
router.use(requireAuth);

router.get('/roles', async (req, res, next) => {
  try {
    const roles = await permissionService.getRoles();
    return res.json({ ok: true, roles, serverTime: getHeaderClockDash() });
  } catch (err) {
    next(err);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    const roleId = req.query.roleId;
    if (!roleId || roleId === 'Select') {
      return res.json({ ok: true, users: [] });
    }
    const users = await permissionService.getUsersByRole(roleId);
    return res.json({ ok: true, users });
  } catch (err) {
    next(err);
  }
});

router.get('/tree', async (req, res, next) => {
  try {
    const roleId = req.query.roleId || '2';
    const userid = req.query.userid || '';
    const tree = await permissionService.getPermissionTree(roleId, userid);
    return res.json({ ok: true, tree });
  } catch (err) {
    next(err);
  }
});

router.post('/save', async (req, res, next) => {
  try {
    const { roleId, userid, mainMenuIds, subUrlIds } = req.body || {};
    const result = await permissionService.savePermissions(roleId, userid, {
      mainMenuIds,
      subUrlIds,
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
