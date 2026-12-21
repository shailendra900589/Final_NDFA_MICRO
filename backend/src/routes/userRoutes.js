'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const authService = require('../services/authService');
const userAdminService = require('../services/userAdminService');
const { getHeaderClockDash } = require('../utils/dates');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const caller = await authService.getUserByUsername(req.session.username);
    const filterUsername = req.query.username ? String(req.query.username) : null;
    const users = caller && caller.readRecord
      ? await userAdminService.listUsers(filterUsername)
      : [];

    return res.json({
      ok: true,
      callerRights: caller,
      groups: userAdminService.USER_GROUPS,
      users,
      serverTime: getHeaderClockDash(),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/search', async (req, res, next) => {
  try {
    const prefix = String(req.query.prefix || '');
    const results = await userAdminService.searchUsernames(prefix);
    return res.json({ ok: true, usernames: results });
  } catch (err) {
    next(err);
  }
});

router.get('/:userCode', async (req, res, next) => {
  try {
    const user = await userAdminService.getUserForEdit(req.params.userCode);
    if (!user) {
      return res.status(404).json({ ok: false, message: 'User not found' });
    }
    return res.json({ ok: true, user });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const caller = await authService.getUserByUsername(req.session.username);
    if (!caller || !caller.addRecord) {
      return res.status(403).json({ ok: false, message: 'Add record permission denied' });
    }
    const { username, password, roleId } = req.body || {};
    if (!username || !password || !roleId || roleId === 'Select') {
      return res.status(400).json({ ok: false, message: 'Username, Password and Group are required' });
    }
    const result = await userAdminService.createUser(req.body, req.session.username);
    return res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.put('/:oldUsername', async (req, res, next) => {
  try {
    const caller = await authService.getUserByUsername(req.session.username);
    if (!caller || !caller.modifyRecord) {
      return res.status(403).json({ ok: false, message: 'Modify record permission denied' });
    }
    const { username, password, roleId } = req.body || {};
    if (!username || !password || !roleId || roleId === 'Select') {
      return res.status(400).json({ ok: false, message: 'Username, Password and Group are required' });
    }
    const result = await userAdminService.updateUser(
      req.params.oldUsername,
      req.body,
      req.session.username
    );
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

router.delete('/:userCode', async (req, res, next) => {
  try {
    const caller = await authService.getUserByUsername(req.session.username);
    if (!caller || !caller.deleteRecord) {
      return res.status(403).json({ ok: false, message: 'Delete record permission denied' });
    }
    const result = await userAdminService.deleteUser(req.params.userCode, req.session.username);
    if (!result.ok) {
      return res.status(result.status || 400).json(result);
    }
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
