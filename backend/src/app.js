'use strict';

require('./config/env');
const express = require('express');
const { createSessionMiddleware } = require('./config/session');
const authRoutes = require('./routes/authRoutes');
const shellRoutes = require('./routes/shellRoutes');
const userRoutes = require('./routes/userRoutes');
const permissionRoutes = require('./routes/permissionRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const mastersRoutes = require('./routes/mastersRoutes');
const membersRoutes = require('./routes/membersRoutes');
const disbursementRoutes = require('./routes/disbursementRoutes');
const recoveryRoutes = require('./routes/recoveryRoutes');
const accountingRoutes = require('./routes/accountingRoutes');
const hrmRoutes = require('./routes/hrmRoutes');
const mandateRoutes = require('./routes/mandateRoutes');
const reportsRoutes = require('./routes/reportsRoutes');
const mandateService = require('./services/mandateService');
const { pool } = require('./config/db');
const { registerStaticUploadFallbacks } = require('./utils/uploads');

function createApp(options = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.set('etag', false);

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  const sessionMw = options.sessionMiddleware || createSessionMiddleware();
  app.locals.sessionStore = sessionMw.sessionStore || null;
  app.use(sessionMw);

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      service: 'nirmaldhara-backend',
      tz: process.env.TZ,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/shell', shellRoutes);
  app.use('/api', require('./middleware/menuAccess').enforceMenu);
  app.use('/api/users', userRoutes);
  app.use('/api/permissions', permissionRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/masters', mastersRoutes);
  app.use('/api/members', membersRoutes);
  app.use('/api/disbursement', disbursementRoutes);
  app.use('/api/recovery', recoveryRoutes);
  app.use('/api/accounting', accountingRoutes);
  app.use('/api/hrm', hrmRoutes);
  app.use('/api/mandates', mandateRoutes);
  app.use('/api/reports', reportsRoutes);

  // External legacy callbacks & webhooks (exact original URLs & responses)
  app.all('/CallBackSubscriptionWebhook.aspx', async (req, res) => {
    if (req.method !== 'POST') return res.status(200).json({ status: 'ok', message: 'Webhook endpoint ready' });
    try {
      const payload = typeof req.body === 'object' ? JSON.stringify(req.body) : String(req.body || '');
      const result = await mandateService.handleSetuWebhook(payload);
      return res.status(200).json(result);
    } catch (err) {
      return res.status(200).json({ status: 'ok', message: err.message });
    }
  });

  app.all('/Paymentredirect.aspx', async (req, res) => {
    try {
      const result = await mandateService.handlePaymentRedirect(req.query || {});
      req.session.Nach_ID = result.nachId;
      req.session.Status = result.status;
      req.session.description = result.description;
      req.session.merchantTrxnRefId = result.merchantTrxnRefId;
      const msg = result.status === 'Success' ? '' : `alert(${JSON.stringify(result.description || result.status)});`;
      return res.type('html').send(
        `<!doctype html><html><body><script>${msg}try{if(window.opener){window.opener.location.href=window.opener.location.href;}}catch(e){}try{window.close();}catch(e){}</script><p>Payment redirect processed (${result.status}). You may close this window.</p></body></html>`
      );
    } catch (err) {
      return res.status(200).type('html').send(`<script>alert(${JSON.stringify(err.message)});window.close();</script>`);
    }
  });

  app.all('/Paymentcallback.aspx', (_req, res) => {
    res.status(200).send('');
  });

  app.post('/WebService.asmx/CallbackMandateexecute', (_req, res) => {
    res.status(200).json({ response_code: 'CB_S00000' });
  });

  registerStaticUploadFallbacks(app);

  // StudentImageHandler.ashx binary photo parity
  app.get('/StudentImageHandler.ashx', async (req, res) => {
    try {
      const appNo = String(req.query.ImID || '').trim();
      if (!appNo) return res.status(404).end();
      const [rows] = await pool.query('SELECT Photo, ImageType FROM memberdetails WHERE appNo = ? LIMIT 1', [appNo]);
      if (rows[0]?.Photo) {
        res.setHeader('Content-Type', rows[0].ImageType || 'image/jpeg');
        return res.send(rows[0].Photo);
      }
      return res.redirect('/img/default.png');
    } catch {
      return res.status(404).end();
    }
  });

  app.use((err, req, res, _next) => {
    // Preserve clean JSON error response
    const status = err.status || 500;
    res.status(status).json({
      ok: false,
      message: err.message || 'Internal Server Error',
    });
  });

  return app;
}

module.exports = { createApp };
