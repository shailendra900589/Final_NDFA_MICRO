'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const printSvc = require('../services/printLettersService');
const repSvc = require('../services/reportsService');

const router = express.Router();
router.use(requireAuth);

/* ==================== Document Prints (12 Letters/Receipts) ==================== */
router.get('/prints/lookups', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await printSvc.getPrintLookups(req.session.username, req.query)) });
  } catch (err) { next(err); }
});

router.post('/prints/agreement-meta', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await printSvc.updateAgreementPlaceAndDate(req.body || {})) });
  } catch (err) { next(err); }
});

router.get('/prints/:type', async (req, res, next) => {
  try {
    if (req.params.type === 'application-form' && req.query.preview === '1') {
      res.set('Cache-Control','no-store');
      return res.json(await require('../services/applicationForm')(req.session.username,req.query.id));
    }
    const out = await printSvc.generateDocumentPrint(req.params.type, req.query);
    res.json({ ok: true, ...out });
  } catch (err) { next(err); }
});

router.get('/prints/:type/pdf', async (req, res, next) => {
  try {
    const out = await printSvc.generateDocumentPrint(req.params.type, req.query);
    const pdfBuf = await printSvc.renderHtmlToPdfBuffer(out.html);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${out.pdfFilename || 'document.pdf'}"`);
    res.send(pdfBuf);
  } catch (err) { next(err); }
});

/* ==================== Reports & Exports (23 Reports + Excel + CDS) ==================== */
router.get('/filters', async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await repSvc.getReportFilters(req.session.username, req.query)) });
  } catch (err) { next(err); }
});

router.get('/data/:key', async (req, res, next) => {
  try {
    const result = await repSvc.runReport(req.params.key, req.query, req.session.username);
    res.json({ ok: true, ...result });
  } catch (err) { next(err); }
});

async function sendExcel(key, req, res, next) {
  try {
    const result = await repSvc.runReport(key, req.query, req.session.username);
    const buf = await repSvc.exportReportToExcel(result);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${key}.xlsx"`);
    res.send(Buffer.from(buf));
  } catch (err) { next(err); }
}

async function sendDoc(key, req, res, next) {
  try {
    const result = await repSvc.runReport(key, req.query, req.session.username);
    const html = repSvc.exportReportToDocHtml(result);
    res.setHeader('Content-Type', 'application/vnd.ms-word; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${key}.doc"`);
    res.send(html);
  } catch (err) { next(err); }
}

async function sendPdf(key, req, res, next) {
  try {
    const result = await repSvc.runReport(key, req.query, req.session.username);
    const html = repSvc.exportReportToDocHtml(result);
    const pdfBuf = await printSvc.renderHtmlToPdfBuffer(html);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${key}.pdf"`);
    res.send(pdfBuf);
  } catch (err) { next(err); }
}

async function sendCds(key, req, res, next) {
  try {
    const result = await repSvc.runReport(key, req.query, req.session.username);
    const { filename, content } = repSvc.buildCdsExportBuffer(result);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  } catch (err) { next(err); }
}

router.get('/data/:key/export-excel', (req, res, next) => sendExcel(req.params.key, req, res, next));
router.get('/export-excel/:key', (req, res, next) => sendExcel(req.params.key, req, res, next));

router.get('/data/:key/export-doc', (req, res, next) => sendDoc(req.params.key, req, res, next));
router.get('/export-doc/:key', (req, res, next) => sendDoc(req.params.key, req, res, next));

router.get('/data/:key/print-pdf', (req, res, next) => sendPdf(req.params.key, req, res, next));
router.get('/print-pdf/:key', (req, res, next) => sendPdf(req.params.key, req, res, next));
router.get('/loan-card/pdf', (req, res, next) => sendPdf('loan-card', req, res, next));

router.get('/data/:key/export-cds', (req, res, next) => sendCds(req.params.key, req, res, next));
router.get('/export-cds/:key', (req, res, next) => sendCds(req.params.key, req, res, next));

module.exports = router;
