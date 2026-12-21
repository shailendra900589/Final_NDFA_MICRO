'use strict';

const fs = require('fs');
const path = require('path');
const Decimal = require('decimal.js');
const { pool } = require('../config/db');
const { getSetuRuntimeConfig, assertSetuCallAllowed, simulateSetuResponse } = require('../config/setu');
const { getCallerUser, getScopedBranches } = require('./membersService');
const { resolveCallerBranchScope, buildBranchInClause } = require('../utils/branchScope');
const { submitRecovery } = require('./recoveryService');
const { getIstNowParts, parseFlexibleDate } = require('../utils/dates');
const { formatReservedLoanTag } = require('../utils/series');

function todayIsoIST() {
  return getIstNowParts().isoDate;
}

/**
 * Safely clamp text values to exact MySQL VARCHAR column widths (without altering schema)
 * so verbose Setu / NPCI payloads never trigger ER_DATA_TOO_LONG batch crashes.
 */
function fitCol(val, maxLen) {
  if (val === undefined || val === null) return '';
  const s = String(val).trim();
  return maxLen && s.length > maxLen ? s.slice(0, maxLen) : s;
}

/**
 * Extract the most specific human-readable NPCI / Setu execution reason (e.g. "INSUFFICIENT FUNDS... (Z9/U30)")
 * instead of showing generic "DEBIT HAS BEEN FAILED" when detailed NpciRespDesc / Description exists.
 */
function formatExecReason(src, statusOverride) {
  if (!src) return '';
  const st = String(statusOverride || src.status || src.Status || '').toLowerCase();
  const r = src.reason || src.Reason || src;
  const respCode = String(r.npciRespCode || r.NpciRespCode || '').trim();
  const errCode = String(r.npciErrCode || r.NpciErrCode || '').trim();
  const respDesc = String(r.npciRespDesc || r.NpciRespDesc || '').trim();
  const desc = String(r.desc || r.Desc || r.Description || '').trim();
  const errDesc = String(r.npciErrDesc || r.NpciErrDesc || '').trim();
  const setuDesc = String(r.setuDescription || r.SetuDescription || '').trim();
  const code = String(r.code || r.Code || '').trim();

  if (st === 'success') {
    return respDesc || desc || errDesc || 'SUCCESS';
  }

  const isGeneric = (txt) => {
    const u = String(txt || '').trim().toUpperCase();
    return (
      !u ||
      u === 'SUCCESS' ||
      u === 'DEBIT HAS BEEN FAILED' ||
      u === 'MANDATE EXECUTION HAS FAILED' ||
      u === "THE CUSTOMER'S DEBIT ATTEMPT FAILED."
    );
  };

  let primary = '';
  if (!isGeneric(desc) && (!respDesc || desc.length >= respDesc.length)) primary = desc;
  else if (!isGeneric(respDesc)) primary = respDesc;
  else if (!isGeneric(desc)) primary = desc;
  else if (!isGeneric(errDesc)) primary = errDesc;
  else if (!isGeneric(setuDesc)) primary = setuDesc;
  else primary = respDesc || desc || errDesc || setuDesc || code;

  const codeTag = [respCode, errCode].filter((c, i, arr) => c && arr.indexOf(c) === i).join('/');
  if (!primary) return codeTag ? `[${codeTag}]` : '';
  return codeTag ? `${primary} (${codeTag})` : primary;
}

function formatDateDDMMMYYYY(isoStr) {
  if (!isoStr) return '';
  const p = parseFlexibleDate(isoStr);
  if (p?.ddMmmYyyySlash) return p.ddMmmYyyySlash.replace(/\//g, '-');
  return String(isoStr);
}

/**
 * Central Setu gateway wrapper.
 * Routes all Setu HTTP calls through `config/setu.js` so `SETU_MODE=test` uses the
 * safe local simulator (zero real UPI/bank traffic) and `SETU_MODE=live` requires
 * explicit `SETU_ALLOW_LIVE=true` + env credentials.
 */
async function callSetuApi(action, { method = 'GET', urlSuffix = '', body = null, accessToken = '', simContext = {} } = {}) {
  const cfg = getSetuRuntimeConfig();
  assertSetuCallAllowed(cfg);

  if (cfg.mode === 'test') {
    return simulateSetuResponse(action, { ...simContext, body });
  }

  const targetUrl = action === 'login' ? cfg.loginUrl : `${cfg.baseUrl}${urlSuffix}`;
  const headers = action === 'login'
    ? { 'Content-Type': 'application/json', client: 'bridge' }
    : {
        Authorization: `Bearer ${accessToken}`,
        merchantId: cfg.merchantId,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      };

  const options = { method, headers };
  if (body) options.body = JSON.stringify(body);
  return fetchJsonWithTimeout(targetUrl, options);
}

function formatDdMmYyyyToDisplay(val, fallback = '') {
  const s = String(val || '').trim();
  if (/^\d{8}$/.test(s)) {
    const dd = s.slice(0, 2);
    const mm = s.slice(2, 4);
    const yyyy = s.slice(4, 8);
    return formatDateDDMMMYYYY(`${yyyy}-${mm}-${dd}`);
  }
  return s || fallback;
}

function extractIsoDateFromTimestamp(createdAtVal, entryDateVal) {
  const ca = String(createdAtVal || '').trim();
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(ca)) {
    const dt = new Date(ca);
    if (!Number.isNaN(dt.getTime())) return getIstNowParts(dt).isoDate;
  }
  const isoM = /^(\d{4}-\d{2}-\d{2})/.exec(ca);
  if (isoM) return isoM[1];
  const dmyM = /^(\d{1,2}[-/]\d{1,2}[-/]\d{4})/.exec(ca);
  if (dmyM) {
    const p = parseFlexibleDate(dmyM[1]);
    if (p) return p.isoDate;
  }
  if (entryDateVal) {
    try {
      const dt = entryDateVal instanceof Date ? entryDateVal : new Date(entryDateVal);
      if (!Number.isNaN(dt.getTime())) return getIstNowParts(dt).isoDate;
    } catch { /* ignore */ }
  }
  return '';
}

function toIstDatetimeSql(val) {
  const s = String(val || '').trim();
  if (!s) return null;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return null;
  const parts = {};
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  for (const part of fmt.formatToParts(dt)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hh = parts.hour === '24' ? '00' : parts.hour;
  const ms = String(dt.getMilliseconds()).padStart(3, '0');
  return `${parts.year}-${parts.month}-${parts.day} ${hh}:${parts.minute}:${parts.second}.${ms}`;
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days || 0)));
  return dt.toISOString().slice(0, 10);
}

function toDdMmYyyy(val) {
  if (!val) return '';
  const str = String(val).trim();
  if (/^\d{8}$/.test(str)) return str;
  const parsed = parseFlexibleDate(str);
  if (parsed) {
    const [y, m, d] = parsed.isoDate.split('-');
    return `${d}${m}${y}`;
  }
  return str.replace(/[-/]/g, '');
}

function makeHttpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function ddMmYyyyToIso(val) {
  const ddmm = toDdMmYyyy(val);
  const m = /^(\d{2})(\d{2})(\d{4})$/.exec(ddmm);
  if (!m) return '';
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

const SETU_EXEC_MIN_NOTICE_MS = 24 * 60 * 60 * 1000;

function normalizeExecDateInfo(rawVal) {
  const raw = String(rawVal || '').trim();
  if (!raw) return { isoDate: '', displayDate: '' };
  if (/^\d{8}$/.test(raw)) {
    const isoDate = ddMmYyyyToIso(raw);
    return { isoDate, displayDate: isoDate ? formatDateDDMMMYYYY(isoDate) : raw };
  }
  const isoDate = parseFlexibleDate(raw)?.isoDate || '';
  return { isoDate, displayDate: isoDate ? formatDateDDMMMYYYY(isoDate) : raw };
}

function getNotifCreatedAtMs(createdAtVal, entryDateVal) {
  const ca = String(createdAtVal || '').trim();
  if (ca) {
    if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(ca)) {
      const ms = Date.parse(ca);
      if (Number.isFinite(ms)) return ms;
    }
    const bareSql = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/.exec(ca);
    if (bareSql) {
      const ms = Date.parse(`${bareSql[1]}T${bareSql[2]}+05:30`);
      if (Number.isFinite(ms)) return ms;
    }
    const parsedCa = parseFlexibleDate(ca);
    if (parsedCa) {
      const ms = Date.parse(`${parsedCa.isoDate}T00:00:00+05:30`);
      if (Number.isFinite(ms)) return ms;
    }
  }
  if (entryDateVal) {
    const es = String(entryDateVal).trim();
    const bareSql = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/.exec(es);
    if (bareSql) {
      const ms = Date.parse(`${bareSql[1]}T${bareSql[2]}+05:30`);
      if (Number.isFinite(ms)) return ms;
    }
    if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(es)) {
      const ms = Date.parse(es);
      if (Number.isFinite(ms)) return ms;
    }
    const dt = entryDateVal instanceof Date ? entryDateVal : new Date(es);
    if (!Number.isNaN(dt.getTime())) return dt.getTime();
  }
  return 0;
}

function formatIstDateTime(epochMs) {
  if (!Number.isFinite(Number(epochMs)) || Number(epochMs) <= 0) return '';
  const dt = new Date(Number(epochMs));
  const parts = {};
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  for (const part of fmt.formatToParts(dt)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hh = parts.hour === '24' ? '00' : (parts.hour || '00');
  return `${parts.day || ''}-${parts.month || ''} ${hh}:${parts.minute || '00'} IST`.trim();
}

function extractSetuErrorMessage(apiRes, fallback = 'Setu API request failed.') {
  const data = apiRes?.data;
  const statusTag = apiRes?.status ? `Setu Error (HTTP ${apiRes.status}): ` : '';
  if (!data) return `${statusTag}${fallback}`;
  if (typeof data === 'string') return `${statusTag}${data}`;
  const detail = data.detail || data.message || data.error_description || data.error || data.title || data.reason?.desc || data.reason?.code;
  if (detail) return `${statusTag}${String(detail)}`;
  try {
    return `${statusTag}${JSON.stringify(data)}`;
  } catch {
    return `${statusTag}${fallback}`;
  }
}

const TERMINAL_MANDATE_STATUSES = new Set(['completed', 'revoked', 'failed', 'expired']);
const ACTIVE_MANDATE_STATUSES = new Set(['live', 'pending', 'initiated', 'paused']);

function computeMemberLoanEndDdMmYyyy(loanStartRaw, timePeriod, tpDuration, planMode) {
  const startIso = parseFlexibleDate(loanStartRaw)?.isoDate || todayIsoIST();
  const base = new Date(`${startIso}T00:00:00Z`);
  const periods = Math.max(1, Math.round(Number(timePeriod || 1)));
  const unit = String(tpDuration || planMode || 'Monthly').trim().toLowerCase();
  let endDt;
  if (unit === 'daily') {
    endDt = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + periods));
  } else if (unit === 'weekly') {
    endDt = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + (periods * 7)));
  } else if (unit === 'annually') {
    const day = base.getUTCDate();
    endDt = new Date(Date.UTC(base.getUTCFullYear() + periods, base.getUTCMonth(), day));
    if (endDt.getUTCDate() < day) endDt.setUTCDate(0);
  } else {
    const day = base.getUTCDate();
    endDt = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + periods, day));
    if (endDt.getUTCDate() < day) endDt.setUTCDate(0);
  }
  const todayIso = todayIsoIST();
  const endIso = endDt.toISOString().slice(0, 10);
  return toDdMmYyyy(endIso >= todayIso ? endIso : todayIso);
}

async function loadScopedLoanForSubscription(loanId, requestedBranchId, username) {
  const scope = username ? await resolveCallerBranchScope(username, requestedBranchId, { defaultToFirst: false }) : null;
  const appMatch = /^APP(.+)$/i.exec(String(loanId || '').trim());
  const appNoPart = appMatch ? String(appMatch[1]).trim() : '';
  const whereClause = appNoPart
    ? '(p.LoanId COLLATE utf8mb4_general_ci = ? COLLATE utf8mb4_general_ci OR p.appNo COLLATE utf8mb4_general_ci = ? COLLATE utf8mb4_general_ci)'
    : 'p.LoanId COLLATE utf8mb4_general_ci = ? COLLATE utf8mb4_general_ci';
  const qParams = appNoPart ? [loanId, appNoPart] : [loanId];
  const [loanRows] = await pool.query(
    `SELECT COALESCE(NULLIF(TRIM(m.PlanMode), ''), NULLIF(TRIM(p.PlanMode), ''), '') AS Mode,
            COALESCE(m.DenomAmount, 0) AS DenomAmount,
            UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), ''))) AS Name,
            IFNULL(m.mobile, '') AS mobile,
            p.LoanId, p.Member_id, p.appNo, p.Branch_ID,
            (SELECT DATE_FORMAT(MAX(InsDate), '%d%m%Y') FROM loancarduser WHERE loan_id COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci) AS EndDate,
            (SELECT DATE_FORMAT(MIN(InsDate), '%d%m%Y') FROM loancarduser WHERE loan_id COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci AND Status = 'Unpaid') AS FirstUnpaidStartDate,
            (SELECT DATE_FORMAT(MIN(InsDate), '%d-%b-%Y') FROM loancarduser WHERE loan_id COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci AND Status = 'Unpaid') AS NextDueDisplay,
            (SELECT COUNT(*) FROM loancarduser WHERE loan_id COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci AND Status = 'Unpaid') AS UnpaidCount
     FROM purchase_details p
     LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                               AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
     WHERE ${whereClause}
     ORDER BY p.LoanId DESC
     LIMIT 1`,
    qParams
  );
  let loanRow = loanRows[0] || null;
  const cleanLoanId = String(loanId || '').trim();
  const isReservedPrd = !appNoPart && /^PRD[0-9]+$/i.test(cleanLoanId);
  if (!loanRow && (appNoPart || isReservedPrd)) {
    const [mRows] = appNoPart
      ? await pool.query(
          'SELECT * FROM memberdetails WHERE appNo COLLATE utf8mb4_general_ci = ? COLLATE utf8mb4_general_ci ORDER BY ID DESC LIMIT 1',
          [appNoPart]
        )
      : await pool.query(
          'SELECT * FROM memberdetails WHERE RemarkNew LIKE ? ORDER BY ID DESC LIMIT 1',
          [`${formatReservedLoanTag(cleanLoanId)}%`]
        );
    if (mRows.length) {
      const m = mRows[0];
      const startIso = parseFlexibleDate(m.LoanStartDate)?.isoDate || todayIsoIST();
      loanRow = {
        Mode: m.PlanMode || '',
        DenomAmount: m.DenomAmount || 0,
        Name: String(m.Name || '').trim().toUpperCase(),
        mobile: m.mobile || '',
        LoanId: appNoPart ? `APP${m.appNo}` : cleanLoanId.toUpperCase(),
        Member_id: m.Member_Id || '',
        appNo: m.appNo || '',
        Branch_ID: m.Branch_ID || '',
        EndDate: computeMemberLoanEndDdMmYyyy(m.LoanStartDate, m.TimePeriod, m.TPDuration, m.PlanMode),
        FirstUnpaidStartDate: toDdMmYyyy(startIso),
        NextDueDisplay: formatDateDDMMMYYYY(startIso),
        UnpaidCount: Number(m.NoOfInst || m.TimePeriod || 0),
        IsPreDisbursement: true,
      };
    }
  }
  if (!loanRow) return { scope, loanRow: null };
  if (scope && !scope.isAdmin && scope.branchFilterIds?.length && !scope.branchFilterIds.includes(String(loanRow.Branch_ID || ''))) {
    throw makeHttpError('Access denied: loan belongs to another branch.', 403);
  }
  loanRow.StartDate = toDdMmYyyy(todayIsoIST());
  return { scope, loanRow };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    const text = await resp.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { ok: resp.ok, status: resp.status, data, raw: text };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Persistent server-side Setu sequence-floor map (`LoanId -> { usedSeq, updatedAt, source }`).
 * Records `invalid-sequence-number` ("already succeeded: XX") responses from Setu without
 * modifying database schemas or inserting synthetic rows into `subprenotification`.
 */
let cachedSetuToken = { key: '', token: '', expiresAtMs: 0 };

function resolveSeqFloorFilePath() {
  if (process.env.SETU_SEQ_FLOOR_FILE) {
    return path.resolve(String(process.env.SETU_SEQ_FLOOR_FILE));
  }
  return path.resolve(__dirname, '../../data/setu_seq_floor.json');
}

function loadSetuSeqFloorMap() {
  const map = new Map();
  try {
    const filePath = resolveSeqFloorFilePath();
    if (!fs.existsSync(filePath)) return map;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw || '{}');
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        const usedSeq = Number(v?.usedSeq ?? (typeof v === 'number' ? v : 0));
        const usedExecSeq = Number(v?.usedExecSeq || 0);
        if (k && ((Number.isInteger(usedSeq) && usedSeq > 0) || (Number.isInteger(usedExecSeq) && usedExecSeq > 0))) {
          map.set(String(k).trim().toUpperCase(), {
            mandateId: String(v?.mandateId || '').trim(),
            usedSeq: Number.isInteger(usedSeq) && usedSeq > 0 ? usedSeq : 0,
            usedExecSeq: Number.isInteger(usedExecSeq) && usedExecSeq > 0 ? usedExecSeq : 0,
            updatedAt: v?.updatedAt || null,
            source: v?.source || 'setu',
          });
        }
      }
    }
  } catch { /* ignore corrupt/missing cache file */ }
  return map;
}

function getSetuFloorField(loanId, field, mandateId = '') {
  const lk = String(loanId || '').trim().toUpperCase();
  if (!lk) return 0;
  const entry = loadSetuSeqFloorMap().get(lk);
  if (!entry) return 0;
  const targetMandate = String(mandateId || '').trim().toUpperCase();
  const entryMandate = String(entry.mandateId || '').trim().toUpperCase();
  if (targetMandate && entryMandate && targetMandate !== entryMandate) return 0;
  return Number(entry[field] || 0);
}

function getSetuSeqFloor(loanId, mandateId = '') {
  return getSetuFloorField(loanId, 'usedSeq', mandateId);
}

function getSetuExecFloor(loanId, mandateId = '') {
  return getSetuFloorField(loanId, 'usedExecSeq', mandateId);
}

function updateSetuFloorFile(loanId, { mandateId = '', usedSeq = 0, usedExecSeq = 0, source = 'setu_400' } = {}) {
  const lk = String(loanId || '').trim().toUpperCase();
  const nNum = Number(usedSeq || 0);
  const eNum = Number(usedExecSeq || 0);
  if (!lk || ((!Number.isInteger(nNum) || nNum <= 0) && (!Number.isInteger(eNum) || eNum <= 0))) return false;
  try {
    const filePath = resolveSeqFloorFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    let obj = {};
    if (fs.existsSync(filePath)) {
      try {
        obj = JSON.parse(fs.readFileSync(filePath, 'utf8') || '{}') || {};
      } catch {
        obj = {};
      }
    }
    const existing = (obj[lk] && typeof obj[lk] === 'object') ? obj[lk] : { usedSeq: Number(obj[lk] || 0) };
    const normMandate = String(mandateId || '').trim();
    const existingMandate = String(existing.mandateId || '').trim();
    const mandateReplaced = Boolean(normMandate && existingMandate && normMandate.toUpperCase() !== existingMandate.toUpperCase());
    const prevNotif = mandateReplaced ? 0 : Number(existing.usedSeq || 0);
    const prevExec = mandateReplaced ? 0 : Number(existing.usedExecSeq || 0);
    const nextNotif = (Number.isInteger(nNum) && nNum > prevNotif) ? nNum : prevNotif;
    const nextExec = (Number.isInteger(eNum) && eNum > prevExec) ? eNum : prevExec;
    const finalMandate = normMandate || existingMandate;
    if (mandateReplaced || nextNotif > prevNotif || nextExec > prevExec || (normMandate && !existingMandate)) {
      obj[lk] = {
        ...(mandateReplaced ? {} : existing),
        ...(finalMandate ? { mandateId: finalMandate } : {}),
        usedSeq: nextNotif,
        ...(nextExec > 0 ? { usedExecSeq: nextExec } : {}),
        updatedAt: new Date().toISOString(),
        source,
      };
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmpPath, filePath);
      return true;
    }
  } catch { /* non-fatal */ }
  return false;
}

function recordSetuUsedSeq(loanId, usedSeq, source = 'setu_400', mandateId = '') {
  return updateSetuFloorFile(loanId, { mandateId, usedSeq, source });
}

function recordSetuUsedExecSeq(loanId, usedExecSeq, source = 'setu_exec_400', mandateId = '') {
  return updateSetuFloorFile(loanId, { mandateId, usedExecSeq, source });
}

/**
 * Authenticates with Setu OAuth and logs/persists bearer token in `accesstoken`
 * matching SubscriptionRequestResponse @Action = 1.
 */
async function setuClientLogin({ useCache = false } = {}) {
  const cfg = getSetuRuntimeConfig();
  const cacheKey = `${cfg.mode}|${cfg.clientId}|${cfg.merchantId}`;
  if (useCache && cachedSetuToken.key === cacheKey && cachedSetuToken.token && Date.now() < cachedSetuToken.expiresAtMs) {
    return cachedSetuToken.token;
  }
  const res = await callSetuApi('login', {
    method: 'POST',
    body: {
      clientID: cfg.clientId,
      secret: cfg.secret,
      grant_type: 'client_credentials',
    },
  });
  if (!res.ok || !res.data?.access_token) {
    throw new Error(`Setu login failed (${res.status}): ${res.raw || JSON.stringify(res.data)}`);
  }
  const token = res.data;
  const expiresInSec = Math.max(60, Number(token.expires_in || 3600));
  const ttlMs = Math.min(180000, Math.max(30000, (expiresInSec - 60) * 1000));
  cachedSetuToken = {
    key: cacheKey,
    token: token.access_token,
    expiresAtMs: Date.now() + ttlMs,
  };
  const loggedSecret = cfg.mode === 'test' ? 'TEST_REDACTED' : cfg.secret;
  await pool.query(
    `INSERT INTO accesstoken (Client_ID, Secret, Grant_Type, entrydate, expires_in, token_type, Access_Token, comapany, Header, UpdateDate, merchantId)
     VALUES (?, ?, 'client_credentials', CURDATE(), ?, ?, ?, 'NIRMALDHARA MICRO FOUNDATION', 'Bearer ', CURDATE(), ?)`,
    [cfg.clientId, loggedSecret, Number(token.expires_in || 0), token.token_type || 'Bearer', token.access_token, cfg.merchantId]
  );
  return token.access_token;
}

async function getBankHeads(branchId) {
  const [rows] = await pool.query(
    `SELECT account_code, account_name FROM accounts_head
     WHERE group_code = 2 AND Branch_Id = ?
     ORDER BY account_name`,
    [String(branchId || '001')]
  );
  if (rows.length) return rows;
  const [fallback] = await pool.query(
    `SELECT account_code, account_name FROM accounts_head WHERE group_code = 2 AND Branch_Id = '001' ORDER BY account_name`
  );
  return fallback;
}

async function getSubscriptionInit(username, requestedBranchId) {
  const scope = await resolveCallerBranchScope(username, requestedBranchId, { defaultToFirst: true });
  const caller = scope.caller;
  const branches = scope.branches;
  const branchId = scope.effectiveBranchId && scope.effectiveBranchId !== 'All'
    ? scope.effectiveBranchId
    : (branches[0]?.Branch_ID || '');
  const [loans] = branchId
    ? await pool.query(
        `SELECT DISTINCT p.LoanId,
                CONCAT(p.LoanId, ' / ', p.Member_id, ' / ', UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), '')))) AS LoanName,
                p.Branch_ID, p.Member_id,
                UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), ''))) AS Name,
                IFNULL(sr.LatestMandateStatus, '') AS LatestMandateStatus,
                sr.LatestSubscriptionId,
                CASE WHEN LOWER(IFNULL(sr.LatestMandateStatus, '')) IN ('live', 'pending', 'initiated', 'paused') THEN 1 ELSE 0 END AS HasActiveMandate
         FROM purchase_details p
         LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                                   AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
         LEFT JOIN (
           SELECT sr1.LoanId, sr1.Status AS LatestMandateStatus, sr1.subscription_id AS LatestSubscriptionId
           FROM subcriptionreq sr1
           INNER JOIN (
             SELECT LoanId, MAX(Id) AS MaxId
             FROM subcriptionreq
             GROUP BY LoanId
           ) sr2 ON sr1.Id = sr2.MaxId
         ) sr ON sr.LoanId COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci
         WHERE p.Branch_ID = ? AND IFNULL(p.Loan_Status, '') != 'Settled'
         ORDER BY p.LoanId DESC LIMIT 10000`,
        [branchId]
      )
    : [[]];
  const [installmentModes] = await pool.query(`SELECT DISTINCT PlanMode FROM memberdetails WHERE PlanMode IS NOT NULL AND PlanMode != ''`);
  const bankHeads = await getBankHeads(branchId || '001');
  const [defBankRows] = await pool.query('SELECT BankId FROM subcriptionreq WHERE BankId IS NOT NULL ORDER BY Id DESC LIMIT 1');
  const preferredBankId = defBankRows[0]?.BankId ? String(defBankRows[0].BankId) : '140';
  const hasPreferred = bankHeads.some((b) => String(b.account_code) === preferredBankId);
  const defaultBankAccountCode = hasPreferred
    ? preferredBankId
    : (bankHeads.find((b) => String(b.account_code) === '140')?.account_code
      ? '140'
      : String(bankHeads[0]?.account_code || '140'));
  const setuCfg = getSetuRuntimeConfig();
  const todayIso = todayIsoIST();
  return {
    caller,
    branches,
    selectedBranchId: branchId,
    loans,
    installmentModes: installmentModes.map((r) => r.PlanMode),
    bankHeads,
    defaultBankAccountCode,
    setuMode: setuCfg.mode,
    isLiveProduction: setuCfg.mode === 'live' && setuCfg.allowLive,
    todayIso,
    todayDdMmYyyy: toDdMmYyyy(todayIso),
    tomorrowDisplay: formatDateDDMMMYYYY(addDaysIso(todayIso, 1)),
  };
}

async function getSubscriptionLoanDetails(branchId, loanId, username) {
  if (!loanId) throw makeHttpError('LoanId is required', 400);
  const { loanRow } = await loadScopedLoanForSubscription(loanId, branchId, username);
  const resolvedLoanId = String(loanRow?.LoanId || loanId);
  const loanInfo = (!loanRow || (branchId && branchId !== 'All' && String(loanRow.Branch_ID || '') !== String(branchId)))
    ? null
    : loanRow;

  const [subRows] = await pool.query(
    `SELECT * FROM subcriptionreq WHERE LoanId = ? AND IFNULL(Status, '') != 'completed' ORDER BY Id DESC LIMIT 1`,
    [resolvedLoanId]
  );
  const subscription = subRows[0] || null;
  const subStatus = String(subscription?.Status || '').toLowerCase();
  const canCreateMandate = !subscription || TERMINAL_MANDATE_STATUSES.has(subStatus);
  const canDeleteMandate = Boolean(subscription && subStatus !== 'live');

  const [notifRows] = await pool.query(
    `SELECT * FROM subprenotification WHERE LoanId = ? ORDER BY entryDate DESC, EntryId DESC LIMIT 5`,
    [resolvedLoanId]
  );
  const [pendingNotifRows] = await pool.query(
    `SELECT * FROM subprenotification WHERE LoanId = ? AND status = 'success' AND LOWER(IFNULL(ExecutionStatus, 'Pending')) = 'pending' ORDER BY EntryId DESC LIMIT 25`,
    [resolvedLoanId]
  );
  const todayIso = todayIsoIST();
  let pendingExecutionNotification = null;
  let upcomingExecutionNotification = null;
  for (const row of pendingNotifRows) {
    const { isoDate, displayDate } = normalizeExecDateInfo(row.executionDate);
    const isFuture = Boolean(isoDate && isoDate > todayIso);
    const enrichedRow = {
      ...row,
      rawExecIso: isoDate,
      executionDateDisplay: displayDate,
      isFutureExecDate: isFuture,
    };
    if (!isFuture && !pendingExecutionNotification) {
      pendingExecutionNotification = enrichedRow;
    } else if (isFuture && !upcomingExecutionNotification) {
      upcomingExecutionNotification = enrichedRow;
    }
  }
  const [execRows] = await pool.query(
    `SELECT * FROM subsexecution WHERE LoanId = ? ORDER BY entryDate DESC, EntryId DESC LIMIT 5`,
    [resolvedLoanId]
  );
  const [[curMandateSeqRow]] = subscription?.subscription_id
    ? await pool.query(
        'SELECT MAX(CAST(sequenceNumber AS UNSIGNED)) AS maxSeq FROM subprenotification WHERE LoanId = ? AND mandateId = ?',
        [resolvedLoanId, subscription.subscription_id]
      )
    : [[{ maxSeq: 0 }]];
  const curMandateMaxSeq = Number(curMandateSeqRow?.maxSeq || 0);
  const setuCfg = getSetuRuntimeConfig();
  const nextSequenceNumber = Math.max(curMandateMaxSeq, 1) + 1;

  return {
    subscription,
    canCreateMandate,
    canDeleteMandate,
    loanInfo,
    resolvedLoanId,
    latestNotification: notifRows[0] || null,
    notifications: notifRows,
    pendingExecutionNotification,
    upcomingExecutionNotification,
    executions: execRows,
    nextSequenceNumber,
    todayIso,
    todayDdMmYyyy: toDdMmYyyy(todayIso),
    tomorrowDisplay: formatDateDDMMMYYYY(addDaysIso(todayIso, 1)),
    setuMode: setuCfg.mode,
    isLiveProduction: setuCfg.mode === 'live' && setuCfg.allowLive,
  };
}

async function createMandateSubscription({ branchId, loanId, maxEmiAmount, startDate, endDate, installmentMode, bankAccountCode, username }) {
  if (!loanId) throw makeHttpError('LoanId is required', 400);
  const cfg = getSetuRuntimeConfig();
  const { loanRow } = await loadScopedLoanForSubscription(loanId, branchId, username);
  if (!loanRow) throw makeHttpError(`Loan ${loanId} not found.`, 404);
  const resolvedLoanId = String(loanRow.LoanId || loanId);

  const [existing] = await pool.query(
    `SELECT subscription_id, Status FROM subcriptionreq WHERE LoanId = ? AND IFNULL(Status, '') != 'completed' ORDER BY Id DESC LIMIT 1`,
    [resolvedLoanId]
  );
  if (existing.length && existing[0].subscription_id) {
    const existingStatus = String(existing[0].Status || '').toLowerCase();
    if (!TERMINAL_MANDATE_STATUSES.has(existingStatus)) {
      throw makeHttpError('A subscription already exists for this Loan ID. Please update status, revoke, or delete the non-live subscription before creating a new one.', 400);
    }
  }

  const modeInput = String(installmentMode || '').trim().toLowerCase();
  let freq = String(loanRow.Mode || '').toLowerCase();
  let autoFlag = false;
  let recVal = 0;
  if (!modeInput || modeInput === 'selected' || modeInput === 'as selected frequency' || modeInput === 'auto') {
    if (freq === 'daily') { freq = 'daily'; autoFlag = true; recVal = 0; }
    else if (freq === 'monthly') { freq = 'monthly'; autoFlag = true; recVal = 1; }
    else if (freq === 'weekly') { freq = 'weekly'; autoFlag = true; recVal = 1; }
    else { freq = 'as presented'; }
  } else if (modeInput === 'daily') {
    freq = 'daily'; autoFlag = true; recVal = 0;
  } else if (modeInput === 'weekly') {
    freq = 'weekly'; autoFlag = true; recVal = 1;
  } else if (modeInput === 'monthly') {
    freq = 'monthly'; autoFlag = true; recVal = 1;
  } else {
    freq = 'as presented';
  }

  const denomRupees = new Decimal(loanRow.DenomAmount || 0);
  let maxRupees;
  try {
    maxRupees = freq !== 'as presented' && denomRupees.gt(0)
      ? denomRupees
      : new Decimal(maxEmiAmount || loanRow.DenomAmount || 0);
  } catch {
    throw makeHttpError('Max EMI Amount must be a valid number.', 400);
  }
  if (!maxRupees.isFinite() || maxRupees.lte(0)) {
    throw makeHttpError('Max EMI Amount must be greater than 0.', 400);
  }

  const todayIso = todayIsoIST();
  const todayDd = toDdMmYyyy(todayIso);
  const startDd = startDate ? toDdMmYyyy(startDate) : todayDd;
  const startIso = ddMmYyyyToIso(startDd);
  if (!startIso) {
    throw makeHttpError('Invalid Start Date. Use ddMMyyyy format (e.g. 12122026).', 400);
  }
  if (startIso < todayIso) {
    throw makeHttpError(`Start Date (${startDd}) cannot be in the past. Setu requires today's date (${todayDd}) or later.`, 400);
  }

  const endDd = toDdMmYyyy(endDate || loanRow.EndDate || '');
  const endIso = ddMmYyyyToIso(endDd);
  if (!endIso) {
    throw makeHttpError('Valid End Date (ddMMyyyy) is required (e.g. 04042027).', 400);
  }
  if (endIso < startIso) {
    throw makeHttpError(`End Date (${endDd}) cannot be earlier than Start Date (${startDd}).`, 400);
  }

  const conn = await pool.getConnection();
  let subSeq;
  try {
    await conn.beginTransaction();
    const [subRows] = await conn.query('SELECT ID FROM sub LIMIT 1 FOR UPDATE');
    subSeq = Number(subRows[0]?.ID || 100001);
    await conn.query('UPDATE sub SET ID = ID + 1');
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  const baseAmountRupees = freq === 'as presented' || denomRupees.lte(0) ? maxRupees : denomRupees;
  const merchantReferenceId = `SUBS${subSeq}`;
  const reqBody = {
    amount: baseAmountRupees.times(100).toDecimalPlaces(0).toNumber(),
    ...(freq !== 'as presented' ? { maxAmountLimit: maxRupees.times(100).toDecimalPlaces(0).toNumber() } : {}),
    amountRule: 'max',
    autoExecute: autoFlag,
    autoPreNotify: autoFlag,
    autoRefundFirstExecutionAmount: true,
    creationMode: 'intent',
    currency: 'INR',
    customerRevocable: false,
    startDate: startDd,
    endDate: endDd,
    expireAfter: 6000,
    firstExecutionAmount: 100,
    frequency: freq,
    initiationMode: '04',
    merchantVpa: cfg.merchantVpa,
    purpose: '14',
    recurrenceRule: 'on',
    recurrenceValue: recVal,
    merchantReferenceId,
    shareToPayee: true,
    transactionNote: freq === 'as presented' ? 'Transaction note' : 'Transaction Emi Update',
    showFirstExecutionAmountToPayer: true,
  };

  const accessToken = await setuClientLogin();
  const apiRes = await callSetuApi('create_mandate', {
    method: 'POST',
    accessToken,
    body: reqBody,
  });

  if (!apiRes.ok || !apiRes.data?.id) {
    throw makeHttpError(
      extractSetuErrorMessage(apiRes, 'Failed to create subscription on Setu.'),
      apiRes.status >= 400 && apiRes.status < 500 ? 400 : 502
    );
  }
  const s = apiRes.data;
  let resolvedBankCode = bankAccountCode ? Number(bankAccountCode) : null;
  if (!resolvedBankCode) {
    const heads = await getBankHeads(loanRow.Branch_ID || branchId || '001');
    const pref = heads.find((h) => String(h.account_code) === '140') || heads[0];
    if (pref?.account_code) resolvedBankCode = Number(pref.account_code);
  }
  await pool.query(
    `INSERT INTO subcriptionreq (
       LoanId, PaymentDate, subscription_id, amount, amountRule, allowMultipleDebit, autoExecute, autoPreNotify,
       autoRefundFirstExecutionAmount, blockFunds, creationMode, currency, customerRevocable, customerVpa,
       endDate, expireAfter, firstExecutionAmount, frequency, initiationMode, merchantVpa, purpose,
       recurrenceRule, recurrenceValue, referenceId, UnreferenceId, shareToPayee, showFirstExecutionAmountToPayer,
       startDate, transactionNote, BankId, Branch_Id, shortCode, shortLink, Status
     ) VALUES (?, CURDATE(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      resolvedLoanId, s.id, s.amount || reqBody.amount, s.amountRule || 'max',
      s.allowMultipleDebit ? 1 : 0, s.autoExecute ? 1 : 0, s.autoPreNotify ? 1 : 0,
      s.autoRefundFirstExecutionAmount ? 1 : 0, s.blockFunds ? 1 : 0, s.creationMode || 'intent',
      s.currency || 'INR', s.customerRevocable ? 1 : 0, s.customerVpa || '',
      s.endDate || reqBody.endDate, s.expireAfter || 6000, s.firstExecutionAmount || 100,
      s.frequency || freq, s.initiationMode || '04', s.merchantVpa || cfg.merchantVpa,
      s.purpose || '14', s.recurrenceRule || 'on', s.recurrenceValue ?? recVal,
      s.referenceId || '', merchantReferenceId, s.shareToPayee ? 1 : 0,
      s.showFirstExecutionAmountToPayer ? 1 : 0, s.startDate || reqBody.startDate,
      s.transactionNote || reqBody.transactionNote, resolvedBankCode,
      loanRow.Branch_ID || branchId, s.shortCode || '', s.shortLink || '', s.status || 'initiated',
    ]
  );

  return {
    message: 'subscription Generated Successfully',
    loanId: resolvedLoanId,
    subscriptionId: s.id,
    shortLink: s.shortLink || '',
    shortCode: s.shortCode || '',
    status: s.status || 'initiated',
    frequency: s.frequency || freq,
    merchantReferenceId,
    startDate: s.startDate || reqBody.startDate,
    endDate: s.endDate || reqBody.endDate,
    setuMode: cfg.mode,
  };
}

async function syncMandateStatus({ loanId, subscriptionId, simulateStatus, username }) {
  const [rows] = subscriptionId
    ? await pool.query('SELECT * FROM subcriptionreq WHERE subscription_id = ? ORDER BY Id DESC LIMIT 1', [subscriptionId])
    : await pool.query('SELECT * FROM subcriptionreq WHERE LoanId = ? ORDER BY Id DESC LIMIT 1', [loanId]);
  const existingSub = rows[0];
  const subId = subscriptionId || existingSub?.subscription_id;
  if (!subId) throw makeHttpError('No subscription found for this loan.', 404);
  if (username && (existingSub?.LoanId || loanId)) {
    await loadScopedLoanForSubscription(existingSub?.LoanId || loanId, '', username);
  }

  const accessToken = await setuClientLogin();
  const apiRes = await callSetuApi('get_mandate', {
    method: 'GET',
    urlSuffix: `/${encodeURIComponent(subId)}`,
    accessToken,
    simContext: { subscriptionId: subId, existingSubscription: existingSub, desiredStatus: simulateStatus },
  });
  if (!apiRes.ok) {
    throw makeHttpError(extractSetuErrorMessage(apiRes, 'Failed to sync mandate status.'), apiRes.status >= 400 && apiRes.status < 500 ? 400 : 502);
  }
  const sub = apiRes.data;
  await pool.query(
    `UPDATE subcriptionreq SET Status = ?, txnId = IFNULL(?, txnId), umn = IFNULL(?, umn), Update_Date = NOW(3)
     WHERE subscription_id = ? ${loanId ? 'AND LoanId = ?' : ''}`,
    loanId
      ? [fitCol(sub.status || 'pending', 100), sub.txnId ? fitCol(sub.txnId, 250) : null, sub.umn ? fitCol(sub.umn, 250) : null, subId, loanId]
      : [fitCol(sub.status || 'pending', 100), sub.txnId ? fitCol(sub.txnId, 250) : null, sub.umn ? fitCol(sub.umn, 250) : null, subId]
  );
  return {
    status: sub.status,
    subscriptionId: subId,
    umn: sub.umn || '',
    txnId: sub.txnId || '',
    message: sub.status === 'pending' ? 'subscription Payment Status Currently Pending' : 'subscription Payment Status update Successfully',
  };
}

async function deleteMandate({ loanId, subscriptionId, username }) {
  const [rows] = await pool.query(
    `SELECT * FROM subcriptionreq WHERE LoanId = ? ${subscriptionId ? 'AND subscription_id = ?' : ''} ORDER BY Id DESC LIMIT 1`,
    subscriptionId ? [loanId, subscriptionId] : [loanId]
  );
  const sub = rows[0];
  if (!sub) throw makeHttpError('Mandate not found.', 404);
  if (username && (sub.LoanId || loanId)) {
    await loadScopedLoanForSubscription(sub.LoanId || loanId, '', username);
  }
  if (String(sub.Status || '').toLowerCase() === 'live') {
    throw makeHttpError('Mandates Can not be deleted ', 400);
  }
  await pool.query('DELETE FROM subcriptionreq WHERE Id = ?', [sub.Id]);
  return { message: 'Mandates deleted Successfully' };
}

async function revokeMandate({ loanId, username }) {
  const cfg = getSetuRuntimeConfig();
  const [rows] = await pool.query('SELECT * FROM subcriptionreq WHERE LoanId = ? ORDER BY Id DESC LIMIT 1', [loanId]);
  const sub = rows[0];
  if (!sub || !sub.subscription_id) throw makeHttpError('Subscription not found for this loan.', 404);
  if (username && (sub.LoanId || loanId)) {
    await loadScopedLoanForSubscription(sub.LoanId || loanId, '', username);
  }

  const accessToken = await setuClientLogin();
  const apiRes = await callSetuApi('revoke_mandate', {
    method: 'PUT',
    urlSuffix: `/${encodeURIComponent(sub.subscription_id)}/revoke`,
    accessToken,
    body: { expireAfter: 120, merchantReferenceId: sub.UnreferenceId || '' },
    simContext: { subscriptionId: sub.subscription_id, existingSubscription: sub },
  });
  if (!apiRes.ok) {
    throw makeHttpError(extractSetuErrorMessage(apiRes, 'Failed to revoke mandate.'), apiRes.status >= 400 && apiRes.status < 500 ? 400 : 502);
  }
  const rv = apiRes.data;
  await pool.query(
    `INSERT INTO subcriptionrevoke (mandate_id, merchant_id, reference_id, status, api_id, loan_id, txnId, umn, mode)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [rv.mandateId || sub.subscription_id, rv.merchantId || cfg.merchantId, rv.referenceId || sub.UnreferenceId, rv.status || 'revoked', rv.id || '', loanId, rv.txnId || '', rv.umn || '', rv.mode || '']
  );
  await pool.query('UPDATE subcriptionreq SET Status = ?, Update_Date = NOW(3) WHERE Id = ?', [rv.status || 'revoked', sub.Id]);
  return { message: 'Mandate revoked successfully Note: update status after 5 minutes..', status: rv.status };
}

const MIN_SETU_NOTICE_MS = 48 * 60 * 60 * 1000;

async function getPredebitFilters(username, requestedBranchId) {
  const scope = await resolveCallerBranchScope(username, requestedBranchId, { defaultToFirst: false });
  const caller = scope.caller;
  const branches = scope.branches;
  const branchId = scope.isAdmin
    ? (requestedBranchId || 'All')
    : (scope.effectiveBranchId || branches[0]?.Branch_ID || '');
  const loanBranchClause = buildBranchInClause('p.Branch_ID', scope.branchFilterIds);
  const [loans] = await pool.query(
    `SELECT DISTINCT p.LoanId,
            CONCAT(p.LoanId, ' / ', p.Member_id, ' / ', UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), '')))) AS LoanName
     FROM purchase_details p
     INNER JOIN (SELECT DISTINCT LoanId FROM subcriptionreq WHERE LOWER(IFNULL(Status, '')) = 'live') sr ON sr.LoanId COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci
     LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                               AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
     WHERE IFNULL(p.Loan_Status, '') != 'Settled'${loanBranchClause.clause}
     ORDER BY p.LoanId DESC LIMIT 10000`,
    loanBranchClause.params
  );
  const [[planRows], [subFreqRows]] = await Promise.all([
    pool.query("SELECT DISTINCT PlanMode AS m FROM memberdetails WHERE PlanMode IS NOT NULL AND TRIM(PlanMode) != ''"),
    pool.query("SELECT DISTINCT frequency AS m FROM subcriptionreq WHERE frequency IS NOT NULL AND TRIM(frequency) != ''"),
  ]);
  const freqSet = new Set(['Daily', 'Weekly', 'Monthly', 'as presented']);
  [...planRows, ...subFreqRows].forEach((r) => { if (r.m) freqSet.add(String(r.m).trim()); });
  const bankHeads = await getBankHeads(branchId && branchId !== 'All' ? branchId : '001');
  const [defBankRows] = await pool.query('SELECT BankId FROM subcriptionreq WHERE BankId IS NOT NULL ORDER BY Id DESC LIMIT 1');
  const defaultBankAccountCode = String(defBankRows[0]?.BankId || bankHeads[0]?.account_code || '140');
  const setuCfg = getSetuRuntimeConfig();
  const todayIso = todayIsoIST();
  const tomorrowIso = addDaysIso(todayIso, 1);
  return {
    caller,
    branches,
    selectedBranchId: branchId,
    loans,
    frequencies: ['All', ...Array.from(freqSet)],
    bankHeads,
    defaultBankAccountCode,
    setuMode: setuCfg.mode,
    isLiveProduction: setuCfg.mode === 'live' && setuCfg.allowLive,
    todayIso,
    tomorrowIso,
    tomorrowDisplay: formatDateDDMMMYYYY(tomorrowIso),
    earliestNotificationDate: tomorrowIso,
  };
}

/**
 * Reconstructs `GetLoansubscriptionData` @Action 1 (notify), 2 (execute), 3 (retry).
 */
async function enrichDueDatesAndSeq(loanIds, includeNotifStats = false) {
  const uniqueIds = [...new Set(loanIds.filter(Boolean))];
  const dueMap = new Map();
  const dueMetaMap = new Map();
  const notifMap = new Map();
  const mandateSeqMap = new Map();
  if (!uniqueIds.length) return { dueMap, dueMetaMap, notifMap, mandateSeqMap };

  const todayIso = todayIsoIST();
  const placeholders = uniqueIds.map(() => '?').join(',');
  const [dueRows] = await pool.query(
    `SELECT loan_id,
            DATE_FORMAT(MIN(InsDate), '%d-%b-%Y') AS duedate,
            DATE_FORMAT(MIN(InsDate), '%Y-%m-%d') AS minDueIso,
            DATE_FORMAT(MIN(CASE WHEN InsDate >= ? THEN InsDate END), '%Y-%m-%d') AS nextDueIso
     FROM loancarduser
     WHERE Status = 'Unpaid' AND loan_id IN (${placeholders})
     GROUP BY loan_id`,
    [todayIso, ...uniqueIds]
  );
  dueRows.forEach((r) => {
    const k = String(r.loan_id).toUpperCase();
    dueMap.set(k, r.duedate);
    dueMetaMap.set(k, {
      minDueIso: r.minDueIso || '',
      nextDueIso: r.nextDueIso || '',
      nextDueDisplay: r.nextDueIso ? formatDateDDMMMYYYY(r.nextDueIso) : '',
    });
  });

  if (includeNotifStats) {
    const [[maxSeqRows], [latestRows], [recentRows]] = await Promise.all([
      pool.query(
        `SELECT LoanId, mandateId, MAX(CAST(sequenceNumber AS UNSIGNED)) AS maxSeq
         FROM subprenotification
         WHERE LoanId IN (${placeholders})
         GROUP BY LoanId, mandateId`,
        uniqueIds
      ),
      pool.query(
        `SELECT n.EntryId, n.LoanId, n.id, n.sequenceNumber, n.status, n.executionDate, n.createdAt, n.entryDate, n.Remark, n.ExecutionStatus
         FROM (
           SELECT sn.*, ROW_NUMBER() OVER (
             PARTITION BY sn.LoanId ORDER BY sn.entryDate DESC, sn.EntryId DESC
           ) AS rowNumber
           FROM subprenotification sn
           WHERE sn.LoanId IN (${placeholders})
         ) n WHERE n.rowNumber = 1`,
        uniqueIds
      ),
      pool.query(
        `SELECT LoanId, createdAt, entryDate
         FROM subprenotification
         ORDER BY EntryId DESC
         LIMIT 5000`
      ),
    ]);

    const maxSeqMap = new Map();
    for (const r of maxSeqRows) {
      const loanKey = String(r.LoanId || '').toUpperCase();
      const maxSeq = Number(r.maxSeq || 0);
      maxSeqMap.set(loanKey, Math.max(maxSeqMap.get(loanKey) || 0, maxSeq));
      if (r.mandateId) mandateSeqMap.set(String(r.mandateId).toUpperCase(), maxSeq);
    }

    const todayCountMap = new Map();
    for (const r of recentRows) {
      if (extractIsoDateFromTimestamp(r.createdAt, r.entryDate) === todayIso) {
        const k = String(r.LoanId || '').toUpperCase();
        todayCountMap.set(k, (todayCountMap.get(k) || 0) + 1);
      }
    }

    latestRows.forEach((r) => {
      const k = String(r.LoanId || '').toUpperCase();
      const latestSeq = Number(r.sequenceNumber || 0);
      const maxSeq = maxSeqMap.get(k) || 0;
      notifMap.set(k, {
        lastEntryId: r.EntryId,
        lastNotifId: r.id || '',
        lastSeq: latestSeq,
        nextSeq: Math.max(latestSeq, maxSeq) + 1,
        lastNotifStatus: r.status || '',
        lastExecDate: r.executionDate || '',
        lastExecDateDisplay: formatDdMmYyyyToDisplay(r.executionDate),
        lastCreatedAt: r.createdAt || '',
        lastSentIso: extractIsoDateFromTimestamp(r.createdAt, r.entryDate),
        lastRemark: r.Remark || '',
        todayCount: todayCountMap.get(k) || 0,
      });
    });
  }
  return { dueMap, dueMetaMap, notifMap, mandateSeqMap };
}

async function listPredebitItems(mode, {
  branchId,
  loanId,
  frequency,
  limit = 1000,
  uniquePerLoan = false,
  includeInitiated = false,
  includeTodayProcessed = false,
  includeEntryIds = '',
  notifStatus = 'All',
  execStatus = 'All',
  sentDate = '',
  execDate = '',
  dueFilter = 'All',
} = {}, username = '') {
  const scope = username ? await resolveCallerBranchScope(username, branchId, { defaultToFirst: false }) : null;
  const scopedBranchClause = scope ? buildBranchInClause('p.Branch_ID', scope.branchFilterIds) : null;
  const todayIso = todayIsoIST();
  const tomorrowIso = addDaysIso(todayIso, 1);
  const tomorrowDisplay = formatDateDDMMMYYYY(tomorrowIso);
  const parsedExecDate = parseFlexibleDate(execDate);
  const effectiveNotifDateDisplay = parsedExecDate
    ? formatDateDDMMMYYYY(parsedExecDate.isoDate)
    : tomorrowDisplay;
  const branchParam = branchId && branchId !== 'All' ? branchId : null;
  const loanParam = loanId && loanId !== 'All' ? loanId : null;
  const freqParam = frequency && frequency !== 'All' ? frequency : null;
  const isAll = String(limit).toLowerCase() === 'all';
  const maxLimit = isAll ? 5000 : Math.min(5000, Math.max(20, Number(limit) || 1000));

  if (mode === 'notify') {
    const conds = ["s.Status = 'live'", "IFNULL(p.Loan_Status, '') != 'Settled'"];
    const params = [];
    if (scopedBranchClause) {
      if (scopedBranchClause.clause) {
        conds.push(scopedBranchClause.clause.replace(/^ AND /, ''));
        params.push(...scopedBranchClause.params);
      }
    } else if (branchParam) { conds.push('p.Branch_ID = ?'); params.push(branchParam); }
    if (loanParam) { conds.push('p.LoanId = ?'); params.push(loanParam); }
    if (freqParam) { conds.push("LOWER(COALESCE(NULLIF(TRIM(m.PlanMode COLLATE utf8mb4_general_ci), ''), s.frequency COLLATE utf8mb4_general_ci)) = LOWER(? COLLATE utf8mb4_general_ci)"); params.push(freqParam); }

    const stFilter = String(notifStatus || 'All').trim().toLowerCase();
    const dFilter = String(dueFilter || 'All').trim().toLowerCase();
    const sentDateTrim = String(sentDate || '').trim();
    const targetSentIso = sentDateTrim.toLowerCase() === 'today'
      ? todayIso
      : (sentDateTrim && sentDateTrim.toLowerCase() !== 'all' ? (parseFlexibleDate(sentDateTrim)?.isoDate || sentDateTrim) : '');
    const needFullScanForFilter = (stFilter && stFilter !== 'all') || (dFilter && dFilter !== 'all') || Boolean(targetSentIso);
    if (!needFullScanForFilter) params.push(maxLimit);

    const [rows] = await pool.query(
      `SELECT UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), ''))) AS name,
              p.Member_id, p.Branch_ID, p.LoanId, s.subscription_id, s.UnreferenceId, s.umn, s.Status AS MandateStatus,
              s.endDate,
              COALESCE(NULLIF(m.DenomAmount, 0), ROUND(IFNULL(s.amount, 0) / 100, 2)) AS EmiAmount,
              COALESCE(NULLIF(TRIM(m.PlanMode COLLATE utf8mb4_general_ci), ''), s.frequency COLLATE utf8mb4_general_ci) AS frequency
       FROM subcriptionreq s
       INNER JOIN purchase_details p ON p.LoanId COLLATE utf8mb4_general_ci = s.LoanId COLLATE utf8mb4_general_ci
       LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                                 AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
       WHERE ${conds.join(' AND ')}
       ORDER BY s.Id DESC
       ${needFullScanForFilter ? '' : 'LIMIT ?'}`,
      params
    );

    const { dueMap, dueMetaMap, notifMap, mandateSeqMap } = await enrichDueDatesAndSeq(rows.map((r) => r.LoanId), true);
    const targetExecIso = parsedExecDate?.isoDate || tomorrowIso;
    const parseMandateDateIso = (raw) => {
      const str = String(raw || '').trim();
      if (!str) return '';
      if (/^\d{8}$/.test(str)) return `${str.slice(4, 8)}-${str.slice(2, 4)}-${str.slice(0, 2)}`;
      const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
      const dmy = str.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
      if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
      return '';
    };
    let mapped = rows.map((r) => {
      const k = String(r.LoanId || '').toUpperCase();
      const ns = notifMap.get(k);
      const dm = dueMetaMap.get(k);
      const minDueIso = dm?.minDueIso || '';
      const endIso = parseMandateDateIso(r.endDate);
      const todayCount = ns?.todayCount || 0;

      // Match .NET PredebitNotification due-date rules:
      // 1. Expired mandates (endDate < target execution date) must be surfaced & skipped on Select All (NPCI rejects after endDate).
      // 2. Future unpaid due date (> tomorrow) defaults to its exact Due Date (e.g. 29-Dec-2026 for Monthly),
      //    and stays marked not-due-yet until 1 day before Due Date.
      // 3. Overdue / Due Today uses tomorrow (or selected execution date >= tomorrow) since NPCI rejects past executionDate.
      let dueBucket = 'overdue';
      let readyForNotify = true;
      let rowNotifDate = effectiveNotifDateDisplay;
      if (!minDueIso) {
        dueBucket = 'no_unpaid';
        readyForNotify = false;
      } else if (endIso && targetExecIso > endIso) {
        dueBucket = 'expired';
        readyForNotify = false;
      } else if (minDueIso > targetExecIso) {
        dueBucket = 'future';
        readyForNotify = false;
        rowNotifDate = (parsedExecDate && parsedExecDate.isoDate >= minDueIso)
          ? effectiveNotifDateDisplay
          : formatDateDDMMMYYYY(minDueIso);
      } else if (minDueIso === tomorrowIso) {
        dueBucket = 'due_tomorrow';
        readyForNotify = true;
        rowNotifDate = (parsedExecDate && parsedExecDate.isoDate >= minDueIso)
          ? effectiveNotifDateDisplay
          : formatDateDDMMMYYYY(minDueIso);
      } else if (minDueIso === todayIso) {
        dueBucket = 'due_today';
        readyForNotify = true;
      }

      return {
        name: r.name,
        Member_id: r.Member_id || '',
        Branch_ID: r.Branch_ID,
        LoanId: r.LoanId,
        subscription_id: r.subscription_id,
        MandateStatus: r.MandateStatus || 'live',
        EmiAmount: new Decimal(r.EmiAmount || 0).toFixed(2),
        UnreferenceId: r.UnreferenceId || '',
        sequenceNumber: Math.max(mandateSeqMap.get(String(r.subscription_id || '').toUpperCase()) || 0, 1) + 1,
        umn: r.umn || '',
        frequency: r.frequency || '',
        duedate: dueMap.get(k) || '',
        minDueIso,
        endIso,
        endDateDisplay: endIso ? formatDateDDMMMYYYY(endIso) : '',
        mandateExpired: dueBucket === 'expired',
        nextDueDate: dm?.nextDueDisplay || '',
        dueBucket,
        readyForNotify,
        NotificationDate: rowNotifDate,
        lastNotifEntryId: ns?.lastEntryId || null,
        lastNotifId: ns?.lastNotifId || '',
        lastNotifSeq: ns?.lastSeq || 0,
        lastNotifStatus: ns?.lastNotifStatus || '',
        lastNotifExecDate: ns?.lastExecDateDisplay || '',
        lastNotifSentAt: ns?.lastCreatedAt || '',
        lastNotifSentIso: ns?.lastSentIso || '',
        lastNotifRemark: ns?.lastRemark || '',
        sentToday: todayCount > 0,
        todayNotifCount: todayCount,
        ExecutionStatus: 'pending',
      };
    });

    if (targetSentIso) {
      mapped = mapped.filter((r) => r.lastNotifSentIso === targetSentIso);
    }
    if (dFilter && dFilter !== 'all') {
      mapped = mapped.filter((r) => {
        if (dFilter === 'due_ready') return r.readyForNotify;
        if (dFilter === 'exact_due') return r.minDueIso === targetExecIso;
        if (dFilter === 'overdue') return r.dueBucket === 'overdue' || r.dueBucket === 'due_today';
        if (dFilter === 'future') return r.dueBucket === 'future';
        if (dFilter === 'expired') return r.dueBucket === 'expired';
        return true;
      });
    }
    if (stFilter && stFilter !== 'all') {
      mapped = mapped.filter((r) => {
        const st = String(r.lastNotifStatus || '').toLowerCase();
        if (stFilter === 'sent_today') return r.sentToday;
        if (stFilter === 'success') return st === 'success';
        if (stFilter === 'failed') return st === 'failed';
        if (stFilter === 'pending') return st === 'pending';
        if (stFilter === 'others') return st !== 'success' && st !== 'failed';
        return true;
      });
    }
    const isLive = getSetuRuntimeConfig().mode === 'live';
    const seqFloorMap = loadSetuSeqFloorMap();
    mapped = mapped.map((r) => {
      const lk = String(r.LoanId || '').toUpperCase();
      const subKey = String(r.subscription_id || '').toUpperCase();
      const floorEntry = seqFloorMap.get(lk);
      const entryMandate = String(floorEntry?.mandateId || '').toUpperCase();
      const floorMatchesMandate = !entryMandate || !subKey || entryMandate === subKey;
      const floorSeq = floorMatchesMandate ? Number(floorEntry?.usedSeq || 0) : 0;
      const curNext = Number(r.sequenceNumber || 2);
      // Sequence 1 is consumed by Setu mandate authorization; only floors >= 2 indicate unsynced Setu notifications.
      if (isLive && floorSeq >= Math.max(curNext, 2)) {
        return { ...r, sequenceReconciliationRequired: true, setuUsedSequence: floorSeq };
      }
      if (floorSeq >= curNext && !r.sentToday) {
        return {
          ...r,
          sequenceNumber: floorSeq + 1,
          seqAdjustedFromSetu: floorSeq,
          seqAdjustedAt: floorEntry?.updatedAt || null,
        };
      }
      return { ...r, seqAdjustedFromSetu: null };
    });
    return mapped.slice(0, maxLimit);
  }

  const wantInitiated = String(includeInitiated) === 'true';
  const wantToday = String(includeTodayProcessed) === 'true';
  const entryIdList = String(includeEntryIds || '')
    .split(',')
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 500);

  // Always resolve unsettled loans with ACTIVE LIVE mandates BEFORE querying subprenotification
  // so settled loans or completed/revoked mandates (e.g. COMPLETED mandates from past months)
  // never pollute Predebit Execution / Retry grids (matching GetLoansubscriptionData).
  // When keeping today's processed or session-tracked rows visible, defer Loan_Status != 'Settled'
  // to the base pending/initiated filter so an auto-settled final EMI remains visible today.
  const lc = ["LOWER(IFNULL(s.Status, '')) = 'live'"];
  if (!wantToday && !entryIdList.length) {
    lc.push("IFNULL(p.Loan_Status, '') != 'Settled'");
  }
  const lp = [];
  if (scopedBranchClause) {
    if (scopedBranchClause.clause) {
      lc.push(scopedBranchClause.clause.replace(/^ AND /, ''));
      lp.push(...scopedBranchClause.params);
    }
  } else if (branchParam) { lc.push('p.Branch_ID = ?'); lp.push(branchParam); }
  if (loanParam) { lc.push('p.LoanId = ?'); lp.push(loanParam); }
  if (freqParam) { lc.push("LOWER(COALESCE(NULLIF(TRIM(m.PlanMode COLLATE utf8mb4_general_ci), ''), p.PlanMode COLLATE utf8mb4_general_ci)) = LOWER(? COLLATE utf8mb4_general_ci)"); lp.push(freqParam); }

  const [liveRows] = await pool.query(
    `SELECT s.LoanId, s.subscription_id, s.UnreferenceId, s.frequency AS subFreq, s.Status AS MandateStatus, s.endDate AS mandateEndDate,
            p.Member_id,
            UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), ''))) AS FullName,
            p.Branch_ID, p.Loan_Status,
            COALESCE(NULLIF(m.PlanMode COLLATE utf8mb4_general_ci, ''), p.PlanMode COLLATE utf8mb4_general_ci, '') AS frequency
     FROM subcriptionreq s
     INNER JOIN purchase_details p ON p.LoanId COLLATE utf8mb4_general_ci = s.LoanId COLLATE utf8mb4_general_ci
     LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                               AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
     WHERE ${lc.join(' AND ')}
     ORDER BY s.Id DESC`,
    lp
  );
  if (!liveRows.length) return [];

  const pdMap = new Map();
  const subById = new Map();
  const subByLoan = new Map();
  liveRows.forEach((r) => {
    const k = String(r.LoanId).toUpperCase();
    if (!pdMap.has(k)) pdMap.set(k, r);
    if (!subByLoan.has(k)) subByLoan.set(k, r);
    if (r.subscription_id && !subById.has(r.subscription_id)) subById.set(r.subscription_id, r);
  });
  const eligibleLoanIds = [...new Set(liveRows.map((p) => p.LoanId))];
  const unsettledLoanIds = [...new Set(liveRows.filter((p) => String(p.Loan_Status || '').toLowerCase() !== 'settled').map((p) => p.LoanId))];

  const mandateIdsForExec = [...subById.keys()].filter(Boolean);
  const maxExecSeqMap = new Map();
  if (mandateIdsForExec.length) {
    const [execSeqRows] = await pool.query(
      `SELECT mandateId, MAX(CAST(sequenceNumber AS UNSIGNED)) AS maxSeq
       FROM subsexecution
       WHERE mandateId IN (${mandateIdsForExec.map(() => '?').join(',')})
       GROUP BY mandateId`,
      mandateIdsForExec
    );
    execSeqRows.forEach((er) => {
      maxExecSeqMap.set(String(er.mandateId || ''), Number(er.maxSeq || 0));
    });
  }
  const setuFloorMap = loadSetuSeqFloorMap();

  const execStatusFilter = String(execStatus || 'All').trim().toLowerCase();
  const executionDateParams = parsedExecDate
    ? [toDdMmYyyy(parsedExecDate.isoDate), parsedExecDate.isoDate]
    : [];
  const executionDateCondition = executionDateParams.length ? 'AND n.executionDate IN (?, ?)' : '';
  const completedHistory = execStatusFilter === 'success';
  const executionLoanIds = completedHistory ? eligibleLoanIds : unsettledLoanIds;
  const targetStatusFilter = completedHistory
    ? "LOWER(n.ExecutionStatus) = 'success'"
    : mode === 'retry'
    ? (wantInitiated
        ? `LOWER(IFNULL(n.ExecutionStatus, 'pending')) IN ('failed', 'initiated')`
        : `LOWER(IFNULL(n.ExecutionStatus, 'pending')) = 'failed'`)
    : wantInitiated
    ? `LOWER(IFNULL(n.ExecutionStatus, 'pending')) IN ('pending', 'initiated')`
    : `LOWER(IFNULL(n.ExecutionStatus, 'pending')) = 'pending'`;

  const wantUnique = String(uniquePerLoan) === 'true';
  // Fetch full candidate window when filtering execution queue up to today, deduplicating, or filtering by status
  const sqlLimit = (wantUnique || mode === 'execute' || (execStatusFilter && execStatusFilter !== 'all'))
    ? 25000
    : Math.min(25000, maxLimit * 3);

  const todayPrefix = todayIsoIST();
  const [yy, mm, dd] = todayPrefix.split('-');
  const todaySlash = `${dd}/${mm}/${yy}`;
  const todayDash = `${dd}-${mm}-${yy}`;
  const eligibleSet = new Set(eligibleLoanIds.map((l) => String(l).toUpperCase()));
  const entryIdSet = new Set(entryIdList);
  const todayBySeq = new Set();
  const todayByRef = new Set();
  const todayLoanIds = [];

  if (wantToday) {
    // Primary-key backward scan (~3 ms) replaces slow 145k x 147k correlated EXISTS subquery
    const [recentExecs] = await pool.query(
      `SELECT LoanId, sequenceNumber, referenceId, createdAt
       FROM subsexecution
       ORDER BY EntryId DESC
       LIMIT 5000`
    );
    const seenTodayLoans = new Set();
    for (const sx of recentExecs) {
      const ca = String(sx.createdAt || '');
      if (!ca.startsWith(todayPrefix) && !ca.startsWith(todaySlash) && !ca.startsWith(todayDash)) continue;
      const lk = String(sx.LoanId || '').toUpperCase();
      if (!lk || !eligibleSet.has(lk)) continue;
      if (sx.sequenceNumber) todayBySeq.add(`${lk}|${sx.sequenceNumber}`);
      if (sx.referenceId) todayByRef.add(`${lk}|${sx.referenceId}`);
      if (!seenTodayLoans.has(lk)) {
        seenTodayLoans.add(lk);
        todayLoanIds.push(sx.LoanId);
      }
    }
  }

  const basePromise = executionLoanIds.length
    ? pool.query(
        `SELECT n.EntryId, n.LoanId, n.mandateId AS subscription_id, n.id, n.referenceId, n.sequenceNumber,
                n.umn, n.amount, n.executionDate, n.createdAt, n.status, IFNULL(n.ExecutionStatus, 'pending') AS ExecutionStatus
         FROM subprenotification n
         WHERE n.status = 'success'
           AND ${targetStatusFilter}
           ${executionDateCondition}
           AND n.LoanId IN (${executionLoanIds.map(() => '?').join(',')})
         ORDER BY n.EntryId DESC
         LIMIT ?`,
        [...executionDateParams, ...executionLoanIds, sqlLimit]
      ).then(([rows]) => rows)
    : Promise.resolve([]);

  let extraPromise = Promise.resolve([]);
  if (entryIdList.length || todayLoanIds.length) {
    const eConds = [];
    const eParams = [];
    if (entryIdList.length) {
      eConds.push(`n.EntryId IN (${entryIdList.map(() => '?').join(',')})`);
      eParams.push(...entryIdList);
    }
    if (todayLoanIds.length) {
      eConds.push(`n.LoanId IN (${todayLoanIds.map(() => '?').join(',')})`);
      eParams.push(...todayLoanIds);
    }
    extraPromise = pool.query(
      `SELECT n.EntryId, n.LoanId, n.mandateId AS subscription_id, n.id, n.referenceId, n.sequenceNumber,
              n.umn, n.amount, n.executionDate, n.createdAt, n.status, IFNULL(n.ExecutionStatus, 'pending') AS ExecutionStatus
       FROM subprenotification n
       WHERE n.status = 'success'
         ${executionDateCondition}
         AND (${eConds.join(' OR ')})
       ORDER BY n.EntryId DESC
       LIMIT 25000`,
      [...executionDateParams, ...eParams]
    ).then(([rows]) =>
      rows.filter((r) => {
        if (entryIdSet.has(Number(r.EntryId))) return true;
        const lk = String(r.LoanId || '').toUpperCase();
        if (!eligibleSet.has(lk)) return false;
        return todayBySeq.has(`${lk}|${r.sequenceNumber || ''}`) || (r.id && todayByRef.has(`${lk}|${r.id}`));
      })
    );
  }

  const [baseRows, extraRows] = await Promise.all([basePromise, extraPromise]);
  const mergedMap = new Map();
  for (const r of [...extraRows, ...baseRows]) {
    if (!mergedMap.has(r.EntryId)) mergedMap.set(r.EntryId, r);
  }
  const rawNotifs = Array.from(mergedMap.values()).sort((a, b) => Number(b.EntryId) - Number(a.EntryId));
  if (!rawNotifs.length) return [];

  // Keep only notifications belonging to the loan's active LIVE subscription_id
  const liveNotifs = rawNotifs.filter((r) => {
    const activeSub = subByLoan.get(String(r.LoanId || '').toUpperCase());
    if (!activeSub) return false;
    return !r.subscription_id || r.subscription_id === activeSub.subscription_id || subById.has(r.subscription_id);
  });

  const nowMs = Date.now();
  const isLive = getSetuRuntimeConfig().mode === 'live';

  let candidateNotifs = liveNotifs.map((r) => {
    const lk = String(r.LoanId || '').toUpperCase();
    const sub = subById.get(r.subscription_id) || subByLoan.get(lk) || {};
    const execMeta = normalizeExecDateInfo(r.executionDate);
    const sentIso = extractIsoDateFromTimestamp(r.createdAt, r.entryDate);
    const createdMs = getNotifCreatedAtMs(r.createdAt, r.entryDate);
    const readyAtMs = createdMs ? (createdMs + SETU_EXEC_MIN_NOTICE_MS) : 0;
    const mandateEndIso = normalizeExecDateInfo(sub.mandateEndDate).isoDate;
    const effectiveExecFloor = Math.max(
      Number(maxExecSeqMap.get(String(r.subscription_id || '')) || 0),
      Number(setuFloorMap.get(lk)?.usedExecSeq || 0)
    );
    const seqNum = Number(r.sequenceNumber || 0);
    const isExpiredMandate = Boolean(mandateEndIso && mandateEndIso < todayPrefix);
    const isSuperseded = Boolean(effectiveExecFloor > 0 && seqNum > 0 && seqNum < effectiveExecFloor);
    const isFutureExecDate = Boolean(execMeta.isoDate && execMeta.isoDate > todayPrefix);
    const isWaiting24h = Boolean(isLive && !isFutureExecDate && (!createdMs || nowMs < readyAtMs));
    const execDueReady = !isFutureExecDate && !isWaiting24h && !isExpiredMandate && !isSuperseded;
    return {
      ...r,
      _rawExecIso: execMeta.isoDate,
      _notifDisplay: execMeta.displayDate,
      _sentIso: sentIso,
      _createdMs: createdMs,
      _readyAtMs: readyAtMs,
      _readyAtDisplay: readyAtMs ? formatIstDateTime(readyAtMs) : '',
      _isFutureExecDate: isFutureExecDate,
      _isWaiting24h: isWaiting24h,
      _isExpiredMandate: isExpiredMandate,
      _isSuperseded: isSuperseded,
      _execDueReady: execDueReady,
    };
  });
  if (mode === 'execute' && !parsedExecDate) {
    // Match .NET PredebitExecution (@Action = 2): show notifications due today or on previous days;
    // notifications sent today for tomorrow stay hidden from execution until tomorrow arrives.
    candidateNotifs = candidateNotifs.filter((r) =>
      r._rawExecIso ? r._rawExecIso <= todayPrefix : Boolean(r._sentIso && r._sentIso < todayPrefix)
    );
  }
  if (mode === 'execute' && !completedHistory) {
    // Exclude permanently dead superseded rows (seq < maxExecInDb) and expired mandates unless
    // explicitly kept via today's processed tracking or EntryId pinning.
    candidateNotifs = candidateNotifs.filter((r) => {
      const es = String(r.ExecutionStatus || 'pending').toLowerCase();
      if (es === 'success') return true;
      if (entryIdSet.has(Number(r.EntryId))) return true;
      const lk = String(r.LoanId || '').toUpperCase();
      const processedToday = todayBySeq.has(`${lk}|${r.sequenceNumber || ''}`) || (r.id && todayByRef.has(`${lk}|${r.id}`));
      if (processedToday) return true;
      return !r._isSuperseded && !r._isExpiredMandate;
    });
  }
  if (execStatusFilter && execStatusFilter !== 'all') {
    candidateNotifs = candidateNotifs.filter((r) => {
      const es = String(r.ExecutionStatus || 'pending').toLowerCase();
      if (execStatusFilter === 'pending_or_initiated') return es === 'pending' || es === 'initiated';
      return es === execStatusFilter;
    });
  }
  if (mode === 'execute' && !completedHistory) {
    candidateNotifs.sort((a, b) => {
      if (a._execDueReady !== b._execDueReady) return a._execDueReady ? -1 : 1;
      const aDt = a._rawExecIso || '';
      const bDt = b._rawExecIso || '';
      if (aDt !== bDt) return aDt.localeCompare(bDt);
      const aSeq = Number(a.sequenceNumber || 0);
      const bSeq = Number(b.sequenceNumber || 0);
      if (aSeq !== bSeq) return aSeq - bSeq;
      return Number(a.EntryId) - Number(b.EntryId);
    });
  } else if (mode === 'execute' && parsedExecDate) {
    candidateNotifs.sort((a, b) => Number(a.sequenceNumber || 0) - Number(b.sequenceNumber || 0) || Number(a.EntryId) - Number(b.EntryId));
  }

  let selectedNotifs = [];
  if (wantUnique) {
    const seenLoans = new Set();
    for (const r of candidateNotifs) {
      const k = String(r.LoanId || '').toUpperCase();
      if (seenLoans.has(k)) continue;
      seenLoans.add(k);
      selectedNotifs.push(r);
      if (selectedNotifs.length >= maxLimit) break;
    }
  } else {
    selectedNotifs = candidateNotifs.slice(0, maxLimit);
  }

  const { dueMap } = await enrichDueDatesAndSeq(selectedNotifs.map((r) => r.LoanId), false);
  const execLookupMap = new Map();
  const executionKeys = selectedNotifs
    .filter((row) => row.LoanId && row.subscription_id && row.sequenceNumber)
    .map((row) => [row.LoanId, row.subscription_id, String(row.sequenceNumber)]);
  if (executionKeys.length) {
    const [execHist] = await pool.query(
      `SELECT EntryId, LoanId, mandateId, sequenceNumber, referenceId, id, status, createdAt,
              Code, Description, NpciErrCode, NpciErrDesc, NpciRespCode, NpciRespDesc, SetuDescription, SuggestedAction
       FROM subsexecution
       WHERE (LoanId, mandateId, sequenceNumber) IN (?)
       ORDER BY EntryId DESC`,
      [executionKeys]
    );
    for (const ex of execHist) {
      const kSeq = `${ex.LoanId}|${ex.mandateId || ''}|seq:${ex.sequenceNumber || ''}`;
      if (!execLookupMap.has(kSeq)) execLookupMap.set(kSeq, ex);
    }
  }
  return selectedNotifs.map((r) => {
    const k = String(r.LoanId || '').toUpperCase();
    const pd = pdMap.get(k) || {};
    const sub = subById.get(r.subscription_id) || subByLoan.get(k) || {};
    const lastExec = execLookupMap.get(`${r.LoanId}|${r.subscription_id || ''}|seq:${r.sequenceNumber || ''}`) || null;
    const rawExecIso = r._rawExecIso || '';
    const notifDisplay = r._notifDisplay || '';
    const isFutureExecDate = Boolean(r._isFutureExecDate);
    const execDueReady = Boolean(r._execDueReady);
    return {
      EntryId: r.EntryId,
      name: pd.FullName || '',
      Member_id: pd.Member_id || '',
      Branch_ID: pd.Branch_ID || '',
      LoanId: r.LoanId,
      subscription_id: r.subscription_id,
      MandateStatus: sub.MandateStatus || 'live',
      EmiAmount: new Decimal(r.amount || 0).div(100).toFixed(2),
      UnreferenceId: r.referenceId || sub.UnreferenceId || '',
      sequenceNumber: Number(r.sequenceNumber || 1),
      umn: r.umn || '',
      frequency: pd.frequency || sub.subFreq || '',
      duedate: dueMap.get(k) || '',
      ExecutionStatus: r.ExecutionStatus,
      NotificationDate: notifDisplay || tomorrowDisplay,
      notifStatus: r.status,
      createdAt: r.createdAt || r.entryDate || '',
      rawExecutionDate: r.executionDate,
      rawExecIso,
      isFutureExecDate,
      isWaiting24h: Boolean(r._isWaiting24h),
      readyAtDisplay: r._readyAtDisplay || '',
      isExpiredMandate: Boolean(r._isExpiredMandate),
      isSuperseded: Boolean(r._isSuperseded),
      execDueReady,
      noticeWindowPossible: !isFutureExecDate && !r._isWaiting24h,
      lastExecId: lastExec?.id || '',
      lastExecStatus: lastExec?.status || '',
      lastExecAt: lastExec?.createdAt || '',
      lastExecDesc: formatExecReason(lastExec),
    };
  });
}

/**
 * Extract a concise error message from a Setu HTTP error response payload.
 */
function formatSetuError(status, data) {
  if (typeof data === 'string') return `Setu Error (${status}): ${data}`;
  const msg = data?.reason?.desc || data?.detail || data?.message || data?.error || JSON.stringify(data);
  return `Setu Error (${status}): ${msg}`;
}

/**
 * Extract structured Setu error code, concise detail, and used sequence number (for invalid-sequence-number).
 */
function parseSetuErrorMeta(status, data) {
  const errorCode = fitCol(data?.code || data?.reason?.code || '', 100);
  const detail = String(
    data?.reason?.desc || data?.detail || data?.message || data?.error || (typeof data === 'string' ? data : '')
  ).trim();
  let alreadyUsedSeq = null;
  if (
    errorCode === 'invalid-sequence-number' ||
    /(already\s*succeeded|last\s*mandate\s*pre\s*debit\s*notification|last\s*mandate\s*execution|already\s*in\s*progress\s*for\s*sequence\s*number|sequence\s*number\s*must\s*be)/i.test(detail)
  ) {
    const m = /(?:already\s*succeeded|last\s*mandate\s*pre\s*debit\s*notification|last\s*mandate\s*execution|already\s*in\s*progress\s*for\s*sequence\s*number)\s*:?\s*(\d+)/i.exec(detail);
    if (m) {
      alreadyUsedSeq = Number(m[1]);
    } else {
      const mustMatch = /sequence\s*number\s*must\s*be\s*:?\s*(\d+)/i.exec(detail);
      if (mustMatch && Number(mustMatch[1]) > 0) {
        alreadyUsedSeq = Number(mustMatch[1]) - 1;
      }
    }
  }
  return { errorCode, detail, alreadyUsedSeq, httpStatus: status };
}

/**
 * Run async tasks with bounded concurrency while preserving input order.
 */
async function mapWithConcurrency(items, concurrency, worker) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  let nextIdx = 0;
  const workerCount = Math.min(Math.max(1, concurrency || 5), Math.max(1, list.length));
  async function runner() {
    while (nextIdx < list.length) {
      const idx = nextIdx++;
      results[idx] = await worker(list[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: workerCount }, () => runner()));
  return results;
}

const sendsInProgress = new Set();

async function sendPredebitNotificationBatch(items = [], { autoSync, waitMs = 1200, autoAdvanceStaleSeq } = {}) {
  if (!Array.isArray(items) || !items.length) throw new Error('Select atleast one record from list then try again');
  const cfg = getSetuRuntimeConfig();
  const accessToken = await setuClientLogin({ useCache: true });

  const results = await mapWithConcurrency(items, 5, async (item) => {
    const loanId = String(item.loanId || item.LoanId || '').trim();
    if (!loanId) return null;
    const sendKey = loanId.toUpperCase();
    if (sendsInProgress.has(sendKey)) {
      return { loanId, ok: false, message: 'A notification request is already in progress for this loan.' };
    }
    sendsInProgress.add(sendKey);
    try {
      const [subRows] = await pool.query('SELECT * FROM subcriptionreq WHERE LoanId = ? ORDER BY Id DESC LIMIT 1', [loanId]);
      const sub = subRows[0];
      if (!sub) return { loanId, mandateId: item.subscriptionId || '', ok: false, message: 'No mandate found' };

      const [lastNotif] = await pool.query(
        'SELECT * FROM subprenotification WHERE LoanId = ? ORDER BY entryDate DESC, EntryId DESC LIMIT 5',
        [loanId]
      );
      const latestStatus = String(lastNotif[0]?.status || '').toLowerCase();
      if (['pending', 'initiated'].includes(latestStatus) && lastNotif[0]?.ExecutionStatus !== 'historical') {
        return {
          loanId,
          mandateId: sub.subscription_id || '',
          entryId: lastNotif[0].EntryId,
          sequenceNumber: Number(lastNotif[0].sequenceNumber || 0),
          ok: false,
          message: 'Please Update Pre debit Notification by click on Get Notification status button',
        };
      }

      const paise = new Decimal(item.amount || item.EmiAmount || 0).times(100).toDecimalPlaces(0).toNumber();
      if (paise <= 0) return { loanId, mandateId: sub.subscription_id || '', ok: false, message: 'Pre-debit amount must be greater than 0' };

      const [[dueInfo]] = await pool.query(
        `SELECT DATE_FORMAT(MIN(l.InsDate), '%Y-%m-%d') AS minDueIso,
                IFNULL(MAX(NULLIF(TRIM(m.PlanMode), '')), MAX(p.PlanMode)) AS freq
         FROM purchase_details p
         LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                                   AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
         LEFT JOIN loancarduser l ON l.loan_id COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci AND l.Status = 'Unpaid'
         WHERE p.LoanId = ?`,
        [loanId]
      );
      const todayIso = todayIsoIST();
      const tomorrowIso = addDaysIso(todayIso, 1);
      const minDueIso = dueInfo?.minDueIso || '';
      const rawExecInfo = normalizeExecDateInfo(item.paidDate || item.NotificationDate);
      const rawPaidParsed = rawExecInfo?.isoDate ? rawExecInfo : null;
      const appMatch = /^APP(.+)$/i.exec(loanId);
      const isPrdId = /^PRD[0-9]+$/i.test(String(loanId || '').trim());
      let isPreDisbApp = false;
      if (!minDueIso && appMatch) {
        const [mAppRows] = await pool.query('SELECT appNo FROM memberdetails WHERE appNo COLLATE utf8mb4_general_ci = ? COLLATE utf8mb4_general_ci LIMIT 1', [appMatch[1]]);
        isPreDisbApp = mAppRows.length > 0;
      } else if (!minDueIso && isPrdId) {
        const [mPrdRows] = await pool.query('SELECT appNo FROM memberdetails WHERE RemarkNew LIKE ? LIMIT 1', [`${formatReservedLoanTag(loanId)}%`]);
        isPreDisbApp = mPrdRows.length > 0;
      }
      const hasNotifSentToday = lastNotif.some(
        (n) => extractIsoDateFromTimestamp(n.createdAt, n.entryDate) === todayIso
      );
      const [[history]] = await pool.query(
        'SELECT MAX(CAST(sequenceNumber AS UNSIGNED)) AS maxSeq FROM subprenotification WHERE LoanId = ? AND mandateId = ?',
        [loanId, sub.subscription_id]
      );
      const dbMaxSeq = Number(history.maxSeq || 0);
      // Setu mandates consume sequence 1 on activation; pre-debit notifications always start at >= 2.
      const baselineDbSeq = Math.max(dbMaxSeq, 1);
      const floorSeq = getSetuSeqFloor(loanId, sub.subscription_id);
      const minStartSeq = baselineDbSeq + 1;
      const requestedRawSeq = Number(item.sequenceNumber || 0);
      let targetSeq = item.allowLowerSeq && requestedRawSeq >= 2
        ? requestedRawSeq
        : Math.max(requestedRawSeq || minStartSeq, minStartSeq);
      if (cfg.mode === 'live') {
        // Only require external notification sync when Setu reports an unsynced notification seq >= 2.
        if (floorSeq > baselineDbSeq && requestedRawSeq <= floorSeq) {
          return { loanId, mandateId: sub.subscription_id, ok: false, sequenceNumber: targetSeq,
            errorCode: 'notification-reconciliation-required',
            message: 'Sync the original Setu notification ID before sending another sequence.' };
        }
      } else if (!item.allowLowerSeq && !hasNotifSentToday && floorSeq >= targetSeq) {
        targetSeq = floorSeq + 1;
      }

      const earliestDate = tomorrowIso;
      const execIso = rawPaidParsed?.isoDate || (minDueIso && minDueIso > earliestDate ? minDueIso : earliestDate);
      if (cfg.mode !== 'test' && execIso < tomorrowIso) {
        return { loanId, mandateId: sub.subscription_id, ok: false, sequenceNumber: targetSeq,
          message: 'The requested debit date has passed the notification cutoff. Review the installment schedule.' };
      }

      if (cfg.mode === 'live' && !minDueIso && !isPreDisbApp) {
        return { loanId, mandateId: sub.subscription_id, ok: false, sequenceNumber: targetSeq,
          message: 'No unpaid installment is available for this mandate.' };
      }
      // Guard future-due loans (especially Monthly due e.g. 29-Dec-2026) from notifying for an earlier date
      if (minDueIso && execIso < minDueIso) {
        return {
          loanId,
          mandateId: sub.subscription_id || '',
          sequenceNumber: targetSeq,
          ok: false,
          message: `Installment is due on ${formatDateDDMMMYYYY(minDueIso)} (${dueInfo?.freq || 'Loan'}) â€” notification cannot be sent for earlier date ${formatDateDDMMMYYYY(execIso)}. Send 1 day before due date (${formatDateDDMMMYYYY(addDaysIso(minDueIso, -1))}) for ${formatDateDDMMMYYYY(minDueIso)}.`,
        };
      }

      const targetExecDdMmYyyy = toDdMmYyyy(execIso) || toDdMmYyyy(tomorrowIso);
      if (cfg.mode === 'live') {
        const [existing] = await pool.query(
          `SELECT EntryId, sequenceNumber FROM subprenotification
           WHERE mandateId = ? AND executionDate IN (?, ?)
             AND LOWER(TRIM(status)) IN ('success', 'pending', 'initiated')
           LIMIT 1`,
          [sub.subscription_id, targetExecDdMmYyyy, execIso]
        );
        if (existing.length) {
          return { loanId, mandateId: sub.subscription_id, ok: false, entryId: existing[0].EntryId,
            sequenceNumber: existing[0].sequenceNumber,
            message: 'A notification already exists for this debit date. Use Get Notification Status.' };
        }
      }
      let reqObj = {
        umn: sub.umn || '',
        referenceId: lastNotif[0]?.id || sub.UnreferenceId || '',
        amount: paise,
        executionDate: targetExecDdMmYyyy,
        sequenceNumber: targetSeq,
      };

      const urlSuffix = `/${encodeURIComponent(sub.subscription_id)}/notify`;
      let apiRes = await callSetuApi('notify', {
        method: 'POST',
        urlSuffix,
        accessToken,
        body: reqObj,
        simContext: { subscriptionId: sub.subscription_id, body: reqObj },
      });

      let debugIo = {
        requestUrl: `${cfg.baseUrl}${urlSuffix}`,
        requestPayload: reqObj,
        httpStatus: apiRes.status,
        responsePayload: apiRes.data,
      };

      let retriedFromSeq = null;
      if (!apiRes.ok || !apiRes.data?.id) {
        const meta = parseSetuErrorMeta(apiRes.status, apiRes.data);
        const usedSeq = meta.alreadyUsedSeq ?? (meta.errorCode === 'invalid-sequence-number' ? reqObj.sequenceNumber : null);
        if (meta.errorCode === 'invalid-sequence-number' && usedSeq) {
          if (cfg.mode === 'live' || autoAdvanceStaleSeq === true) {
            recordSetuUsedSeq(loanId, usedSeq, 'setu_notify_400', sub.subscription_id);
          }
          const alreadyHasSameExecSuccess = lastNotif.some(
            (n) =>
              String(n.executionDate || '').trim() === reqObj.executionDate &&
              String(n.status || '').toLowerCase() === 'success'
          );
          const allowAutoBump =
            cfg.mode !== 'live' && autoAdvanceStaleSeq === true &&
            !item.disableAutoAdvanceSeq &&
            usedSeq >= reqObj.sequenceNumber &&
            !hasNotifSentToday &&
            !alreadyHasSameExecSuccess;
          if (allowAutoBump) {
            retriedFromSeq = reqObj.sequenceNumber;
            await new Promise((resolve) => setTimeout(resolve, 120));
            reqObj = { ...reqObj, sequenceNumber: Number(usedSeq) + 1 };
            apiRes = await callSetuApi('notify', {
              method: 'POST',
              urlSuffix,
              accessToken,
              body: reqObj,
              simContext: { subscriptionId: sub.subscription_id, body: reqObj, retried: true },
            });
            debugIo = {
              requestUrl: `${cfg.baseUrl}${urlSuffix}`,
              requestPayload: reqObj,
              httpStatus: apiRes.status,
              responsePayload: apiRes.data,
            };
          }
        }
      }

      if (!apiRes.ok || !apiRes.data?.id) {
        const meta = parseSetuErrorMeta(apiRes.status, apiRes.data);
        const usedSeq = meta.alreadyUsedSeq ?? (meta.errorCode === 'invalid-sequence-number' ? reqObj.sequenceNumber : null);
        if (cfg.mode !== 'test') {
          console.error(
            `[SetuNotifyError] loanId=${loanId} seq=${reqObj.sequenceNumber} http=${apiRes.status} code=${meta.errorCode || 'ERR'} detail=${fitCol(meta.detail, 200)}`
          );
        }
        return {
          loanId,
          mandateId: sub.subscription_id || item.subscriptionId || '',
          ok: false,
          sequenceNumber: reqObj.sequenceNumber,
          retriedFromSeq,
          errorCode: meta.errorCode,
          alreadyUsedSeq: usedSeq,
          suggestedNextSeq: cfg.mode !== 'live' && usedSeq ? Number(usedSeq) + 1 : null,
          message: formatSetuError(apiRes.status, apiRes.data),
          ...debugIo,
        };
      }

      const resData = apiRes.data;
      const finalSeq = Number(resData.sequenceNumber || reqObj.sequenceNumber || 0);
      if (cfg.mode === 'live' && finalSeq > 0) {
        recordSetuUsedSeq(loanId, finalSeq, retriedFromSeq ? 'setu_retry_ok' : 'setu_notify_ok', resData.mandateId || sub.subscription_id);
      }
      const [ins] = await pool.query(
        `INSERT INTO subprenotification (amount, createdAt, executionDate, id, mandateId, merchantId, referenceId, sequenceNumber, status, txnId, umn, LoanId, ExecutionStatus)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          Number(resData.amount || reqObj.amount || 0),
          fitCol(resData.createdAt || new Date().toISOString(), 150),
          fitCol(resData.executionDate || reqObj.executionDate, 150),
          fitCol(resData.id, 150),
          fitCol(resData.mandateId || sub.subscription_id, 150),
          fitCol(cfg.merchantId, 150),
          fitCol(resData.referenceId || reqObj.referenceId, 150),
          fitCol(resData.sequenceNumber || reqObj.sequenceNumber, 150),
          fitCol(resData.status || 'pending', 150),
          fitCol(resData.txnId || '', 150),
          fitCol(resData.umn || reqObj.umn, 150),
          fitCol(loanId, 200),
        ]
      );
      return {
        loanId,
        mandateId: resData.mandateId || sub.subscription_id || '',
        ok: true,
        entryId: ins.insertId,
        id: resData.id,
        txnId: resData.txnId || '',
        status: resData.status,
        sequenceNumber: reqObj.sequenceNumber,
        retriedFromSeq,
        executionDate: resData.executionDate || reqObj.executionDate,
        ...debugIo,
      };
    } catch (err) {
      return { loanId, ok: false, message: err.message };
    } finally {
      sendsInProgress.delete(sendKey);
    }
  });

  const cleanResults = results.filter(Boolean);
  const shouldAutoSync = autoSync !== undefined ? Boolean(autoSync) : cfg.mode === 'live';
  if (shouldAutoSync) {
    const pendingItems = cleanResults.filter(
      (r) => r.ok && r.entryId && ['pending', 'initiated'].includes(String(r.status || '').toLowerCase())
    );
    if (pendingItems.length > 0 && pendingItems.length <= 100) {
      try {
        if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
        const synced = await refreshPredebitNotificationStatus(
          pendingItems.map((r) => ({
            loanId: r.loanId,
            entryId: r.entryId,
            sequenceNumber: r.sequenceNumber,
          }))
        );
        const byEntryId = new Map((synced?.results || []).filter((x) => x.entryId).map((x) => [Number(x.entryId), x]));
        for (const r of cleanResults) {
          const s = byEntryId.get(Number(r.entryId));
          if (s?.ok && s.status) {
            r.initialStatus = r.status;
            r.status = s.status;
            if (s.reasonDesc) r.reasonDesc = s.reasonDesc;
          }
        }
      } catch (_) {
        // Non-fatal: Current Mandates Report and Get Notification Status will retry pending rows
      }
    }
  }

  const okCount = cleanResults.filter((r) => r.ok).length;
  const failCount = cleanResults.length - okCount;
  const duplicateSeqCount = cleanResults.filter(
    (r) => !r.ok && (r.errorCode === 'invalid-sequence-number' || /already\s*succeeded/i.test(r.message || ''))
  ).length;
  const message = okCount === 0
    ? (cleanResults[0]?.message || 'Pre-debit notification failed')
    : failCount > 0
    ? 'Some pre-debit requests were accepted by Setu'
    : 'Pre-debit requests accepted by Setu';

  return {
    message,
    summary: {
      total: cleanResults.length,
      succeeded: okCount,
      failed: failCount,
      duplicateSeqCount,
    },
    results: cleanResults,
    setuMode: cfg.mode,
  };
}

async function refreshPredebitNotificationStatus(items = [], { simulateStatus, forceRefresh = false } = {}) {
  if (!Array.isArray(items) || !items.length) throw new Error('Select atleast one record from list then try again');
  const cfg = getSetuRuntimeConfig();
  const accessToken = await setuClientLogin({ useCache: true });
  const skipFinalInBulk = cfg.mode === 'live' && !forceRefresh && items.length > 20;

  const results = await mapWithConcurrency(items, 8, async (item) => {
    const loanId = String(item.loanId || item.LoanId || '').trim();
    try {
      const entryId = item.lastNotifEntryId || item.entryId || item.EntryId;
      const explicitSeq = item.lastNotifSeq || (entryId ? item.sequenceNumber : null);
      const [notifRows] = entryId
        ? await pool.query('SELECT * FROM subprenotification WHERE EntryId = ? LIMIT 1', [entryId])
        : explicitSeq
        ? await pool.query('SELECT * FROM subprenotification WHERE LoanId = ? AND sequenceNumber = ? ORDER BY EntryId DESC LIMIT 1', [loanId, String(explicitSeq)])
        : await pool.query('SELECT * FROM subprenotification WHERE LoanId = ? ORDER BY entryDate DESC, EntryId DESC LIMIT 1', [loanId]);

      const notif = notifRows[0];
      if (!notif) return { loanId, mandateId: item.subscriptionId || item.subscription_id || '', ok: false, message: 'No notification record found' };

      const curStatus = String(notif.status || '').trim().toLowerCase();
      if (skipFinalInBulk && (curStatus === 'success' || curStatus === 'failed')) {
        return {
          loanId,
          mandateId: notif.mandateId || '',
          ok: true,
          entryId: notif.EntryId,
          id: notif.id,
          txnId: notif.txnId || '',
          status: curStatus,
          sequenceNumber: Number(notif.sequenceNumber || 0),
          executionDate: notif.executionDate || '',
          reasonDesc: notif.Remark || curStatus.toUpperCase(),
          alreadyFinal: true,
        };
      }

      const urlSuffix = `/${encodeURIComponent(notif.mandateId)}/notify/${encodeURIComponent(notif.id)}`;
      const apiRes = await callSetuApi('get_notify_status', {
        method: 'GET',
        urlSuffix,
        accessToken,
        simContext: { notification: notif, desiredStatus: cfg.mode !== 'live' ? (item.simulateStatus || simulateStatus) : undefined },
      });
      const debugIo = {
        requestUrl: `${cfg.baseUrl}${urlSuffix}`,
        requestPayload: null,
        httpStatus: apiRes.status,
        responsePayload: apiRes.data,
      };
      if (!apiRes.ok) {
        return { loanId, mandateId: notif.mandateId || '', ok: false, entryId: notif.EntryId, id: notif.id, sequenceNumber: notif.sequenceNumber, message: formatSetuError(apiRes.status, apiRes.data), ...debugIo };
      }
      const resData = apiRes.data;
      const newStatus = fitCol(resData.status || notif.status, 150);
      const txnId = fitCol(resData.txnId || notif.txnId || '', 150);
      const reasonDesc = formatExecReason(resData, newStatus);
      const nextRemark = reasonDesc || (notif.Remark && notif.Remark !== 'Status Update' ? notif.Remark : 'Status Update');
      await pool.query(
        `UPDATE subprenotification SET status = ?, Remark = ?, txnId = ?
         WHERE EntryId = ? AND status <=> ?`,
        [newStatus, fitCol(nextRemark, 450), txnId, notif.EntryId, notif.status]
      );
      return {
        loanId,
        mandateId: notif.mandateId || '',
        ok: true,
        entryId: notif.EntryId,
        id: notif.id,
        txnId,
        status: newStatus,
        sequenceNumber: Number(notif.sequenceNumber || 0),
        executionDate: notif.executionDate || '',
        reasonDesc,
        ...debugIo,
      };
    } catch (err) {
      return { loanId, mandateId: item.subscriptionId || item.subscription_id || '', ok: false, message: err.message };
    }
  });

  const okCount = results.filter((r) => r.ok).length;
  const message = okCount === 0
    ? (results[0]?.message || 'Notification status update failed')
    : 'Status Update SuccessFully';

  return { message, results, setuMode: cfg.mode };
}

function parseNotificationLookupInputs({ items = [], rawText = '' } = {}, subBySubId = new Map(), subByLoanId = new Map()) {
  const parsed = [];
  const seen = new Set();
  const addEntry = (rawMandate, rawNotif, rawLoan) => {
    const notificationId = String(rawNotif || '').trim();
    const loanId = String(rawLoan || '').trim();
    let mandateId = String(rawMandate || '').trim();
    if (!mandateId && loanId) {
      mandateId = subByLoanId.get(loanId.toUpperCase())?.subscription_id || '';
    }
    if (!notificationId && !mandateId) return;
    const key = `${mandateId.toUpperCase()}|${notificationId.toUpperCase()}|${loanId.toUpperCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    parsed.push({ mandateId, notificationId, loanId });
  };

  if (Array.isArray(items) && items.length) {
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      addEntry(
        it.mandateId || it.MandateId || it.subscriptionId || it.subscription_id || '',
        it.notificationId || it.NotificationId || it.id || it.notifId || '',
        it.loanId || it.LoanId || ''
      );
    }
  }

  if (rawText && String(rawText).trim()) {
    const lines = String(rawText).split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const braceIdx = line.indexOf('{');
      if (braceIdx !== -1 && line.endsWith('}')) {
        try {
          const obj = JSON.parse(line.slice(braceIdx));
          const op = String(obj.operation || obj.eventType || '').toLowerCase();
          if (op && !op.includes('notify')) continue;
          if (obj.id && obj.mandateId) {
            addEntry(obj.mandateId, obj.id, obj.loanId || '');
            continue;
          }
        } catch { /* fall back to token parser */ }
      }
      const ulids = line.match(/\b01[0-9A-Z]{24}\b/gi) || [];
      const loanMatch = line.match(/\bPRD\d+\b/i);
      const loanId = loanMatch ? loanMatch[0].toUpperCase() : '';
      if (!ulids.length) continue;
      if (ulids.length === 1) {
        const u = ulids[0].toUpperCase();
        const resolvedSub = loanId ? (subByLoanId.get(loanId)?.subscription_id || '') : '';
        if (subBySubId.has(u) && !resolvedSub) continue; // mandate-only line with no notificationId
        addEntry(resolvedSub, u, loanId);
      } else {
        const u0 = ulids[0].toUpperCase();
        const u1 = ulids[1].toUpperCase();
        if (subBySubId.has(u1) && !subBySubId.has(u0)) {
          addEntry(u1, u0, loanId);
        } else {
          addEntry(u0, u1, loanId);
        }
      }
    }
  }
  return parsed.slice(0, 1000);
}

/**
 * Fetch exact notification status/details from Setu (`GET /mandates/{mandateId}/notify/{notificationId}`)
 * and upsert into `subprenotification` using Setu's `createdAt` (+05:30 IST) so records sent via `.NET`
 * or missed webhooks sync accurately onto Current Mandates Report.
 */
async function syncNotificationsByIds({ items = [], rawText = '', simulateStatus } = {}) {
  const [subRows] = await pool.query(
    'SELECT LoanId, subscription_id, umn FROM subcriptionreq ORDER BY Id DESC'
  );
  const subBySubId = new Map();
  const subByLoanId = new Map();
  for (const s of subRows) {
    if (s.subscription_id) {
      const k = String(s.subscription_id).trim().toUpperCase();
      if (!subBySubId.has(k)) subBySubId.set(k, s);
    }
    if (s.LoanId) {
      const k = String(s.LoanId).trim().toUpperCase();
      if (!subByLoanId.has(k)) subByLoanId.set(k, s);
    }
  }

  const entries = parseNotificationLookupInputs({ items, rawText }, subBySubId, subByLoanId);
  if (!entries.length) {
    throw new Error('Provide at least one Mandate ID + Notification ID (or paste Setu CSV / webhook log lines)');
  }

  const cfg = getSetuRuntimeConfig();
  const accessToken = await setuClientLogin();

  const fetched = await mapWithConcurrency(entries, 5, async (entry) => {
    const mandateId = String(entry.mandateId || '').trim();
    const notificationId = String(entry.notificationId || '').trim();
    const loanHint = String(entry.loanId || '').trim();
    if (!mandateId || !notificationId) {
      return {
        result: {
          loanId: loanHint || subBySubId.get(mandateId.toUpperCase())?.LoanId || '',
          mandateId,
          notificationId,
          ok: false,
          message: !notificationId
            ? 'Notification ID is required'
            : 'Mandate ID (or matching Loan ID) is required alongside Notification ID for Setu GET /notify/{id}',
        },
      };
    }

    try {
      const urlSuffix = `/${encodeURIComponent(mandateId)}/notify/${encodeURIComponent(notificationId)}`;
      const knownSub = subBySubId.get(mandateId.toUpperCase());
      const resolvedLoan = loanHint || knownSub?.LoanId || '';
      const apiRes = await callSetuApi('get_notify_status', {
        method: 'GET',
        urlSuffix,
        accessToken,
        simContext: {
          notification: {
            id: notificationId,
            mandateId,
            sequenceNumber: '1',
            txnId: `SIM-${notificationId.slice(-8)}`,
            umn: knownSub?.umn || '',
          },
          desiredStatus: cfg.mode !== 'live' ? (simulateStatus || 'success') : undefined,
        },
      });
      if (!apiRes.ok) {
        return {
          result: {
            loanId: resolvedLoan,
            mandateId,
            notificationId,
            ok: false,
            httpStatus: apiRes.status,
            message: formatSetuError(apiRes.status, apiRes.data),
          },
        };
      }
      return {
        pendingWrite: {
          mandateId,
          notificationId,
          resolvedLoan,
          resData: apiRes.data || {},
        },
      };
    } catch (err) {
      return {
        result: {
          loanId: loanHint || subBySubId.get(mandateId.toUpperCase())?.LoanId || '',
          mandateId,
          notificationId,
          ok: false,
          message: err.message,
        },
      };
    }
  });

  const results = [];
  let inserted = 0;
  let updated = 0;
  for (const item of fetched) {
    if (item.result) {
      results.push(item.result);
      continue;
    }
    const { mandateId, notificationId, resolvedLoan, resData } = item.pendingWrite;
    const finalMandateId = fitCol(resData.mandateId || mandateId, 150);
    const subMatch = subBySubId.get(finalMandateId.toUpperCase());
    const finalLoanId = fitCol(resolvedLoan || subMatch?.LoanId || '', 200);
    const finalStatus = fitCol(resData.status || 'pending', 150);
    const seqStr = fitCol(resData.sequenceNumber ?? resData.seqNum ?? '', 150);
    const execDtStr = fitCol(resData.executionDate || '', 150);
    const createdAtStr = fitCol(resData.createdAt || new Date().toISOString(), 150);
    const entryDtSql = toIstDatetimeSql(resData.createdAt) || toIstDatetimeSql(new Date().toISOString());
    const reasonDesc = formatExecReason(resData, finalStatus);
    const remarkText = fitCol(reasonDesc || (finalStatus.toLowerCase() === 'failed' ? 'Notification Failed' : 'SUCCESS'), 450);

    try {
      const [existing] = await pool.query('SELECT EntryId, status FROM subprenotification WHERE id = ? LIMIT 1', [notificationId]);
      if (existing.length) {
        await pool.query(
          `UPDATE subprenotification
           SET status = ?,
               Remark = ?,
               sequenceNumber = COALESCE(NULLIF(sequenceNumber, ''), ?),
               executionDate = COALESCE(NULLIF(executionDate, ''), ?),
               LoanId = COALESCE(NULLIF(LoanId, ''), ?)
           WHERE EntryId = ?`,
          [finalStatus, remarkText, seqStr, execDtStr, finalLoanId, existing[0].EntryId]
        );
        updated += 1;
        results.push({
          loanId: finalLoanId,
          mandateId: finalMandateId,
          notificationId,
          entryId: existing[0].EntryId,
          sequenceNumber: Number(seqStr || 0),
          status: finalStatus,
          executionDate: execDtStr,
          action: 'updated',
          ok: true,
        });
      } else {
        const [ins] = await pool.query(
          `INSERT INTO subprenotification
            (amount, createdAt, entryDate, executionDate, id, mandateId, merchantId, referenceId, sequenceNumber, status, txnId, umn, LoanId, Remark, ExecutionStatus)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
          [
            Number(resData.amount || 0),
            createdAtStr,
            entryDtSql,
            execDtStr,
            fitCol(resData.id || notificationId, 150),
            finalMandateId,
            fitCol(resData.merchantId || cfg.merchantId, 150),
            fitCol(resData.referenceId || '', 150),
            seqStr,
            finalStatus,
            fitCol(resData.txnId || '', 150),
            fitCol(resData.umn || subMatch?.umn || '', 150),
            finalLoanId,
            remarkText,
          ]
        );
        inserted += 1;
        results.push({
          loanId: finalLoanId,
          mandateId: finalMandateId,
          notificationId,
          entryId: ins.insertId,
          sequenceNumber: Number(seqStr || 0),
          status: finalStatus,
          executionDate: execDtStr,
          action: 'inserted',
          ok: true,
        });
      }
    } catch (dbErr) {
      results.push({
        loanId: finalLoanId,
        mandateId: finalMandateId,
        notificationId,
        ok: false,
        message: dbErr.message,
      });
    }
  }

  const okCount = inserted + updated;
  const failCount = results.length - okCount;
  const message = okCount === 0
    ? (results[0]?.message || 'Failed to fetch notifications from Setu')
    : `Fetched ${okCount} notification(s) from Setu (Inserted: ${inserted}, Updated: ${updated}${failCount ? `, Failed: ${failCount}` : ''})`;

  return {
    message,
    summary: { total: results.length, inserted, updated, failed: failCount },
    results,
    setuMode: cfg.mode,
  };
}

async function listPredebitNotificationsLog({
  branchId = 'All',
  loanId = 'All',
  frequency = 'All',
  sentDate = '',
  execDate = '',
  notifStatus = 'All',
  limit = 1000,
} = {}, username = '') {
  const scope = username ? await resolveCallerBranchScope(username, branchId, { defaultToFirst: false }) : null;
  const dateTrim = String(sentDate || '').trim();
  const isAllDates = dateTrim.toLowerCase() === 'all';
  const targetIso = isAllDates
    ? ''
    : (dateTrim ? (parseFlexibleDate(dateTrim)?.isoDate || dateTrim) : todayIsoIST());
  const maxLimit = String(limit).toLowerCase() === 'all' ? 5000 : Math.min(5000, Math.max(20, Number(limit) || 1000));

  const scheduledIso = parseFlexibleDate(execDate)?.isoDate;
  const dateParams = scheduledIso ? [toDdMmYyyy(scheduledIso), scheduledIso] : [];
  const scheduleFilter = scheduledIso ? 'WHERE executionDate IN (?, ?)' : '';
  const [recentNotifs] = await pool.query(
    `SELECT EntryId, LoanId, mandateId, id, referenceId, sequenceNumber, status, executionDate, amount,
            txnId, umn, createdAt, entryDate, Remark, IFNULL(ExecutionStatus, 'pending') AS ExecutionStatus
     FROM subprenotification
     ${scheduleFilter}
     ORDER BY EntryId DESC
     LIMIT 10000`,
    dateParams
  );

  let dateFiltered = targetIso
    ? recentNotifs.filter((r) => extractIsoDateFromTimestamp(r.createdAt, r.entryDate) === targetIso)
    : recentNotifs;

  if (!dateFiltered.length) {
    return {
      sentDate: targetIso || 'All',
      summary: { total: 0, success: 0, failed: 0, pending: 0, others: 0 },
      items: [],
    };
  }

  const loanIds = [...new Set(dateFiltered.map((r) => r.LoanId).filter(Boolean))];
  const lPlace = loanIds.map(() => '?').join(',');
  const [[metaRows], { dueMap }] = await Promise.all([
    pool.query(
      `SELECT p.LoanId, p.Member_id, p.Branch_ID,
              UPPER(TRIM(COALESCE(NULLIF(TRIM(m.Name), ''), TRIM(p.Name), ''))) AS FullName,
              COALESCE(NULLIF(m.PlanMode, ''), s.frequency, p.PlanMode, '') AS frequency,
              s.subscription_id, s.Status AS MandateStatus, s.UnreferenceId
       FROM purchase_details p
       LEFT JOIN memberdetails m ON m.Member_Id COLLATE utf8mb4_general_ci = p.Member_id COLLATE utf8mb4_general_ci
                                 AND m.appNo COLLATE utf8mb4_general_ci = p.appNo COLLATE utf8mb4_general_ci
       LEFT JOIN subcriptionreq s ON s.LoanId COLLATE utf8mb4_general_ci = p.LoanId COLLATE utf8mb4_general_ci
       WHERE p.LoanId IN (${lPlace})
       ORDER BY s.Id DESC`,
      loanIds
    ),
    enrichDueDatesAndSeq(loanIds, false),
  ]);

  const metaMap = new Map();
  for (const m of metaRows) {
    const k = String(m.LoanId || '').toUpperCase();
    if (!metaMap.has(k)) metaMap.set(k, m);
  }

  const branchParam = branchId && branchId !== 'All' ? branchId : null;
  const loanParam = loanId && loanId !== 'All' ? loanId : null;
  const freqParam = frequency && frequency !== 'All' ? frequency.toLowerCase() : null;

  let enriched = dateFiltered.map((r) => {
    const k = String(r.LoanId || '').toUpperCase();
    const meta = metaMap.get(k) || {};
    const execDisp = formatDdMmYyyyToDisplay(r.executionDate);
    return {
      EntryId: r.EntryId,
      name: meta.FullName || '',
      Member_id: meta.Member_id || '',
      Branch_ID: meta.Branch_ID || '',
      LoanId: r.LoanId,
      subscription_id: r.mandateId || meta.subscription_id || '',
      MandateStatus: meta.MandateStatus || 'live',
      EmiAmount: new Decimal(r.amount || 0).div(100).toFixed(2),
      UnreferenceId: r.referenceId || meta.UnreferenceId || '',
      notifId: r.id || '',
      lastNotifEntryId: r.EntryId,
      lastNotifId: r.id || '',
      lastNotifSeq: Number(r.sequenceNumber || 0),
      sequenceNumber: Number(r.sequenceNumber || 0),
      lastNotifStatus: r.status || 'pending',
      status: r.status || 'pending',
      umn: r.umn || '',
      frequency: meta.frequency || '',
      duedate: dueMap.get(k) || '',
      NotificationDate: execDisp,
      lastNotifExecDate: execDisp,
      rawExecutionDate: r.executionDate || '',
      lastNotifSentAt: r.createdAt || '',
      lastNotifSentIso: extractIsoDateFromTimestamp(r.createdAt, r.entryDate),
      lastNotifRemark: r.Remark || '',
      ExecutionStatus: r.ExecutionStatus || 'pending',
      sentToday: extractIsoDateFromTimestamp(r.createdAt, r.entryDate) === todayIsoIST(),
    };
  });

  if (scope?.branchFilterIds) {
    const allowedSet = new Set(scope.branchFilterIds.map(String));
    enriched = enriched.filter((r) => allowedSet.has(String(r.Branch_ID)));
  } else if (branchParam) {
    enriched = enriched.filter((r) => String(r.Branch_ID) === String(branchParam));
  }
  if (loanParam) enriched = enriched.filter((r) => String(r.LoanId) === String(loanParam));
  if (freqParam) enriched = enriched.filter((r) => String(r.frequency || '').toLowerCase() === freqParam);

  const summary = { total: enriched.length, success: 0, failed: 0, pending: 0, others: 0 };
  for (const r of enriched) {
    const st = String(r.status || '').toLowerCase();
    if (st === 'success') summary.success += 1;
    else if (st === 'failed') summary.failed += 1;
    else if (st === 'pending') {
      summary.pending += 1;
      summary.others += 1;
    } else {
      summary.others += 1;
    }
  }

  const stFilter = String(notifStatus || 'All').trim().toLowerCase();
  if (stFilter && stFilter !== 'all') {
    enriched = enriched.filter((r) => {
      const st = String(r.status || '').toLowerCase();
      if (stFilter === 'success') return st === 'success';
      if (stFilter === 'failed') return st === 'failed';
      if (stFilter === 'pending') return st === 'pending';
      if (stFilter === 'others') return st !== 'success' && st !== 'failed';
      return true;
    });
  }

  return {
    sentDate: targetIso || 'All',
    summary,
    items: enriched.slice(0, maxLimit),
  };
}

async function refreshMandateStatusBatch(items = []) {
  if (!Array.isArray(items) || !items.length) throw new Error('Select atleast one record from list then try again');
  const results = await mapWithConcurrency(items, 5, async (item) => {
    const loanId = item.loanId || item.LoanId;
    try {
      const r = await syncMandateStatus({ loanId, subscriptionId: item.subscriptionId || item.subscription_id });
      return { loanId, mandateId: item.subscriptionId || item.subscription_id || '', ok: true, entryId: item.entryId || item.EntryId || null, status: r.status };
    } catch (err) {
      return { loanId, mandateId: item.subscriptionId || item.subscription_id || '', ok: false, entryId: item.entryId || item.EntryId || null, message: err.message };
    }
  });
  return { message: 'Status Update Successfully', results };
}

async function executePredebitBatch(items = [], { bankAccountCode, username } = {}) {
  if (!Array.isArray(items) || !items.length) throw new Error('Select atleast one record from list then try again');
  const cfg = getSetuRuntimeConfig();
  const accessToken = await setuClientLogin();

  // Sort multi-sequence items per loan strictly oldest-first so e.g. Seq #13 always executes before Seq #14,
  // and serialize per loan while executing distinct loans concurrently (max 5).
  const indexedItems = items.map((item, idx) => ({ item, idx }));
  indexedItems.sort((a, b) => {
    const la = String(a.item.loanId || a.item.LoanId || '').toUpperCase();
    const lb = String(b.item.loanId || b.item.LoanId || '').toUpperCase();
    if (la !== lb) return la.localeCompare(lb);
    const sa = Number(a.item.sequenceNumber || 0);
    const sb = Number(b.item.sequenceNumber || 0);
    if (sa !== sb) return sa - sb;
    return Number(a.item.entryId || a.item.EntryId || a.idx) - Number(b.item.entryId || b.item.EntryId || b.idx);
  });
  const loanGroupMap = new Map();
  for (const row of indexedItems) {
    const gk = String(row.item.loanId || row.item.LoanId || `__idx_${row.idx}`).trim().toUpperCase();
    if (!loanGroupMap.has(gk)) loanGroupMap.set(gk, []);
    loanGroupMap.get(gk).push(row.item);
  }
  const loanGroups = Array.from(loanGroupMap.values());

  async function prepareSingleExecution(item) {
    const loanId = String(item.loanId || item.LoanId || '').trim();
    const entryId = item.entryId || item.EntryId;
    try {
      const [notifRows] = entryId
        ? await pool.query('SELECT * FROM subprenotification WHERE EntryId = ? LIMIT 1', [entryId])
        : await pool.query("SELECT * FROM subprenotification WHERE LoanId = ? AND status = 'success' AND LOWER(IFNULL(ExecutionStatus,'pending')) IN ('pending','failed','initiated') ORDER BY EntryId ASC LIMIT 1", [loanId]);

      const notif = notifRows[0];
      const mId = notif?.mandateId || item.subscriptionId || item.subscription_id || '';
      if (!notif) return { result: { loanId, mandateId: mId, entryId: entryId || null, ok: false, message: 'No eligible pre-debit notification found' } };
      const skip = (message) => ({ result: { loanId, mandateId: mId, entryId: notif.EntryId, ok: false, sequenceNumber: notif.sequenceNumber, message } });
      if (loanId && String(notif.LoanId).toUpperCase() !== loanId.toUpperCase()) {
        return skip('The selected notification belongs to a different loan.');
      }
      if (String(notif.status || '').trim().toLowerCase() !== 'success') {
        return skip('Setu pre-debit notification must be successful. Refresh notification status.');
      }
      const curExecSt = String(notif.ExecutionStatus || '').toLowerCase();
      if (curExecSt === 'success') {
        return { result: { loanId, mandateId: mId, entryId: notif.EntryId, ok: false, status: 'success', message: 'Installment Already pay' } };
      }
      if (curExecSt === 'initiated') {
        return { result: { loanId, mandateId: mId, entryId: notif.EntryId, ok: false, status: 'initiated', message: 'Already initiated â€” click Get Execution Status' } };
      }
      if (curExecSt && !['pending', 'failed'].includes(curExecSt)) {
        return skip('This notification is unavailable for execution.');
      }
      {
        const [inflight] = await pool.query(
          `SELECT id, status, createdAt FROM subsexecution
           WHERE mandateId = ? AND sequenceNumber = ?
             AND LOWER(IFNULL(status, 'pending')) IN ('pending', 'initiated', 'success')
           ORDER BY EntryId DESC LIMIT 1`,
          [notif.mandateId, String(notif.sequenceNumber || '')]
        );
        if (inflight.length) {
          const infSt = String(inflight[0].status || '').toLowerCase();
          if (infSt === 'success') {
            return {
              result: {
                loanId,
                mandateId: mId,
                entryId: notif.EntryId,
                ok: false,
                id: inflight[0].id,
                sequenceNumber: notif.sequenceNumber,
                status: 'success',
                message: `Already succeeded on Setu (${inflight[0].id}) â€” click Get Execution Status to reconcile without re-debiting`,
              },
            };
          }
          await pool.query(
            `UPDATE subprenotification SET ExecutionStatus = 'initiated'
             WHERE EntryId = ? AND LOWER(IFNULL(ExecutionStatus, 'pending')) = 'pending'`,
            [notif.EntryId]
          );
          return {
            result: {
              loanId,
              mandateId: mId,
              entryId: notif.EntryId,
              ok: false,
              id: inflight[0].id,
              sequenceNumber: notif.sequenceNumber,
              status: 'initiated',
              message: `Already initiated on Setu (${inflight[0].id} at ${inflight[0].createdAt || 'earlier'}) â€” click Get Execution Status`,
            },
          };
        }
      }

      const todayIso = todayIsoIST();
      const { isoDate: scheduledDate } = normalizeExecDateInfo(notif.executionDate);
      const execDateFormatted = scheduledDate ? toDdMmYyyy(scheduledDate) : '';
      if (cfg.mode === 'live' && (!scheduledDate || scheduledDate > todayIso)) {
        return skip(scheduledDate
          ? `Execution cannot be run before the notified debit date ${formatDateDDMMMYYYY(scheduledDate)} (IST).`
          : 'Setu notification is missing a valid execution date.');
      }
      if (cfg.mode === 'live') {
        const [[subEndRow]] = await pool.query(
          'SELECT endDate FROM subcriptionreq WHERE subscription_id = ? ORDER BY Id DESC LIMIT 1',
          [notif.mandateId]
        );
        const mandateEndIso = normalizeExecDateInfo(subEndRow?.endDate).isoDate;
        if (mandateEndIso && mandateEndIso < todayIso) {
          await pool.query(
            `UPDATE subprenotification SET ExecutionStatus = 'historical'
             WHERE EntryId = ? AND LOWER(IFNULL(ExecutionStatus, 'pending')) IN ('pending', 'failed')`,
            [notif.EntryId]
          );
          return skip(`Mandate ended on ${formatDateDDMMMYYYY(mandateEndIso)} â€” retired from active execution queue.`);
        }
        const [[maxExecRow]] = await pool.query(
          'SELECT MAX(CAST(sequenceNumber AS UNSIGNED)) AS maxSeq FROM subsexecution WHERE mandateId = ?',
          [notif.mandateId]
        );
        const execFloor = Math.max(Number(maxExecRow?.maxSeq || 0), getSetuExecFloor(loanId, notif.mandateId));
        if (execFloor > 0 && Number(notif.sequenceNumber || 0) < execFloor) {
          await pool.query(
            `UPDATE subprenotification SET ExecutionStatus = 'historical'
             WHERE EntryId = ? AND LOWER(IFNULL(ExecutionStatus, 'pending')) IN ('pending', 'failed')`,
            [notif.EntryId]
          );
          return skip(`Sequence #${notif.sequenceNumber} is older than last mandate execution (#${execFloor}) â€” retired from queue.`);
        }
        const createdMs = getNotifCreatedAtMs(notif.createdAt, notif.entryDate);
        const readyAtMs = createdMs ? (createdMs + SETU_EXEC_MIN_NOTICE_MS) : 0;
        if (!createdMs || Date.now() < readyAtMs) {
          return skip(readyAtMs
            ? `Setu requires 24 hours after pre-debit notification â€” ready at ${formatIstDateTime(readyAtMs)}.`
            : 'Setu notification timestamp missing â€” refresh notification status first.');
        }
      }
      const notifiedAmount = Number(notif.amount);
      if (cfg.mode === 'live' && (!notif.id || !notif.umn || !Number.isSafeInteger(notifiedAmount) ||
          notifiedAmount <= 0 || !Number.isSafeInteger(Number(notif.sequenceNumber)) || Number(notif.sequenceNumber) <= 0)) {
        return skip('Setu notification details are incomplete. Reconcile the notification before execution.');
      }
      const reqObj = {
        referenceId: notif.id,
        amount: notif.amount ? Number(notif.amount) : new Decimal(item.amount || item.EmiAmount || 0).times(100).toDecimalPlaces(0).toNumber(),
        executionDate: execDateFormatted || toDdMmYyyy(todayIso),
        sequenceNumber: Number(notif.sequenceNumber || 1),
        umn: notif.umn || '',
        merchantTransactionId: notif.txnId || '',
        remark: item.remark || 'Collect EMI',
      };

      const urlSuffix = `/${encodeURIComponent(notif.mandateId)}/execute`;
      const apiRes = await callSetuApi('execute', {
        method: 'POST',
        urlSuffix,
        accessToken,
        body: reqObj,
        simContext: { subscriptionId: notif.mandateId, notification: notif },
      });

      const debugIo = {
        requestUrl: `${cfg.baseUrl}${urlSuffix}`,
        requestPayload: reqObj,
        httpStatus: apiRes.status,
        responsePayload: apiRes.data,
      };

      if (!apiRes.ok || !apiRes.data?.id) {
        const meta = parseSetuErrorMeta(apiRes.status, apiRes.data);
        if (cfg.mode !== 'test') {
          console.error(
            `[SetuExecError] loanId=${loanId} seq=${notif.sequenceNumber} http=${apiRes.status} code=${meta.errorCode || 'ERR'} detail=${fitCol(meta.detail, 200)}`
          );
        }
        if (meta.errorCode === 'invalid-sequence-number' && meta.alreadyUsedSeq &&
            /last\s*mandate\s*execution|execution.*already\s*succeeded/i.test(meta.detail || '')) {
          recordSetuUsedExecSeq(loanId, meta.alreadyUsedSeq, 'setu_exec_400', notif.mandateId);
          if (Number(notif.sequenceNumber || 0) < meta.alreadyUsedSeq || /execution.*already\s*succeeded/i.test(meta.detail || '')) {
            await pool.query(
              `UPDATE subprenotification SET ExecutionStatus = 'historical'
               WHERE EntryId = ? AND LOWER(IFNULL(ExecutionStatus, 'pending')) IN ('pending', 'failed')`,
              [notif.EntryId]
            );
          }
        } else if (/after\s*mandate\s*end\s*date/i.test(meta.detail || '')) {
          await pool.query(
            `UPDATE subprenotification SET ExecutionStatus = 'historical'
             WHERE EntryId = ? AND LOWER(IFNULL(ExecutionStatus, 'pending')) IN ('pending', 'failed')`,
            [notif.EntryId]
          );
        }
        return {
          result: {
            loanId,
            mandateId: notif.mandateId || '',
            entryId: notif.EntryId,
            ok: false,
            sequenceNumber: notif.sequenceNumber,
            errorCode: meta.errorCode,
            message: formatSetuError(apiRes.status, apiRes.data),
            ...debugIo,
          },
        };
      }

      const resData = apiRes.data;
      const rawExecStatus = fitCol(String(resData.status || 'initiated').toLowerCase(), 150);
      // Setu synchronously returns "pending" or "initiated"; track as "initiated" in subprenotification
      // so sent items leave the "pending" queue and remain syncable under "Include In-Progress (Initiated)".
      const notifExecStatus = fitCol((rawExecStatus === 'pending' || rawExecStatus === 'initiated') ? 'initiated' : rawExecStatus, 50);
      await pool.query(
        `INSERT INTO subsexecution (amount, createdAt, executionDate, id, mandateId, merchantId, referenceId, sequenceNumber, status, txnId, umn, LoanId, Remark)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(resData.amount || reqObj.amount || 0),
          fitCol(resData.createdAt || new Date().toISOString(), 150),
          fitCol(resData.executionDate || reqObj.executionDate, 150),
          fitCol(resData.id, 150),
          fitCol(resData.mandateId || notif.mandateId, 150),
          fitCol(resData.merchantId || cfg.merchantId, 150),
          fitCol(resData.referenceId || reqObj.referenceId, 150),
          fitCol(resData.sequenceNumber || reqObj.sequenceNumber, 150),
          rawExecStatus,
          fitCol(resData.txnId || '', 150),
          fitCol(resData.umn || reqObj.umn, 150),
          fitCol(loanId, 200),
          fitCol(reqObj.remark, 450),
        ]
      );

      if (rawExecStatus === 'success') {
        return { immediateSuccess: { loanId, notif, resData, debugIo } };
      }

      await pool.query(
        `UPDATE subprenotification SET ExecutionStatus = ?
         WHERE EntryId = ? AND LOWER(IFNULL(ExecutionStatus, 'pending')) != 'success'`,
        [notifExecStatus, notif.EntryId]
      );
      return {
        result: {
          loanId,
          mandateId: resData.mandateId || notif.mandateId || '',
          entryId: notif.EntryId,
          ok: true,
          id: resData.id,
          txnId: resData.txnId || '',
          sequenceNumber: Number(resData.sequenceNumber || reqObj.sequenceNumber),
          status: notifExecStatus,
          setuStatus: rawExecStatus,
          ...debugIo,
        },
      };
    } catch (err) {
      return { result: { loanId, mandateId: item.subscriptionId || item.subscription_id || '', entryId: entryId || null, ok: false, message: err.message } };
    }
  }

  const preparedGroups = await mapWithConcurrency(loanGroups, 5, async (group) => {
    const out = [];
    for (const it of group) out.push(await prepareSingleExecution(it));
    return out;
  });
  const prepared = preparedGroups.flat();

  // Serialize synchronous payment deductions to keep VoucherNo/ReceiptNo locks contention-free
  const results = [];
  for (const entry of prepared) {
    if (entry.immediateSuccess) {
      const { loanId, notif, resData, debugIo } = entry.immediateSuccess;
      try {
        const rec = await recordExecutionResult({
          loanId,
          mandateId: notif.mandateId,
          entryId: notif.EntryId,
          notif,
          execRes: resData,
          bankAccountCode,
          username,
        });
        results.push({
          loanId,
          mandateId: resData.mandateId || notif.mandateId || '',
          entryId: notif.EntryId,
          ok: true,
          id: resData.id,
          txnId: resData.txnId || '',
          sequenceNumber: Number(resData.sequenceNumber || notif.sequenceNumber),
          status: 'success',
          setuStatus: 'success',
          recovery: rec?.results?.[0] || null,
          ...debugIo,
        });
      } catch (recErr) {
        results.push({
          loanId,
          mandateId: resData.mandateId || notif.mandateId || '',
          entryId: notif.EntryId,
          ok: false,
          id: resData.id,
          sequenceNumber: Number(resData.sequenceNumber || notif.sequenceNumber),
          message: recErr.message,
          ...debugIo,
        });
      }
    } else if (entry.result) {
      results.push(entry.result);
    }
  }

  const okCount = results.filter((r) => r.ok).length;
  const failCount = results.length - okCount;
  const message = okCount === 0
    ? (results[0]?.message || 'Execution failed / skipped')
    : results.some((r) => r.ok && (r.status === 'initiated' || r.status === 'pending'))
    ? 'Execution request sent to Setu (Status: INITIATED) â€” Click Get Execution Status to sync UPI debit result.'
    : failCount > 0
    ? 'Subscription Execution Partially Completed'
    : 'Subscription Execution Send Successfully';

  return { message, results, setuMode: cfg.mode };
}

/**
 * Resolve an operator username present in `user_administration` so webhook/automatic
 * collections post valid userid/branch receipts identical to C# Callback/PredebitExecution.
 */
async function resolveRecoveryOperator(username) {
  if (username) {
    const [uRows] = await pool.query('SELECT username FROM user_administration WHERE username = ? LIMIT 1', [username]);
    if (uRows.length) return uRows[0].username;
  }
  const [adminRows] = await pool.query("SELECT username FROM user_administration WHERE group_name = 'Administrator' ORDER BY user_code ASC LIMIT 1");
  return adminRows[0]?.username || 'superadmin';
}

/**
 * Shared helper: posts an executed EMI into `loancarduser` / `loancardsummary` / `payment_det` /
 * `vouchernos` / `bank_receipt_voucher` / `branchbank_receipt_voucher` + checks Loan Settlement.
 */
async function postMandateCollection({ debitId, loanId, amountPaise, umn, branchId, bankAccountCode, username }) {
  const rupees = new Decimal(amountPaise || 0).div(100);
  if (rupees.lte(0)) return null;

  const [pdRows] = await pool.query('SELECT Branch_ID, Member_id FROM purchase_details WHERE LoanId = ? LIMIT 1', [loanId]);
  if (!pdRows.length) return null;
  const effectiveBranchId = branchId || pdRows[0]?.Branch_ID || '001';
  const heads = await getBankHeads(effectiveBranchId);
  const accHead = bankAccountCode || heads[0]?.account_code || '140';

  const [emiRows] = await pool.query(
    `SELECT sNo FROM loancarduser WHERE loan_id = ? AND Status = 'Unpaid' ORDER BY sNo ASC LIMIT 1`,
    [loanId]
  );
  if (!emiRows.length) return null;

  const operator = await resolveRecoveryOperator(username);
  const payDateIso = todayIsoIST();

  const recoveryRes = await submitRecovery({
    branchId: effectiveBranchId,
    payDate: payDateIso,
    rows: [{
      loanId,
      memId: pdRows[0]?.Member_id || '',
      sNo: emiRows[0].sNo,
      paidAmt: rupees.toFixed(2),
      lateFee: '0.00',
      actualLateFee: '0.00',
      paymentModeGroup: '2',
      paymentModeName: 'Bank Accounts',
      accountHeadCode: String(accHead),
      utrNo: fitCol(umn || '', 50),
      payRemarks: 'Mandate',
      remark: 'Present',
    }],
  }, operator, debitId);

  const postedVoucherNo = recoveryRes?.results?.[0]?.voucherNo;
  if (postedVoucherNo) {
    const [existingBb] = await pool.query('SELECT entryid FROM branchbank_receipt_voucher WHERE voucherno = ? LIMIT 1', [postedVoucherNo]);
    if (!existingBb.length) {
      const [grp12Rows] = await pool.query(
        'SELECT account_code, account_name FROM accounts_head WHERE group_code = 12 AND Branch_ID = ? LIMIT 1',
        [String(effectiveBranchId)]
      );
      if (grp12Rows.length) {
        const g12Code = grp12Rows[0].account_code;
        const g12Name = grp12Rows[0].account_name;
        await pool.query(
          `INSERT INTO branchbank_receipt_voucher (voucherno, date1, account_code, account_name, narration, amount, comapanyid, userid, entrydate, bank_code, bank_name, BranchID, Status)
           VALUES (?, ?, ?, ?, 'Emi Collection', ?, '1', '1', CURDATE(), ?, ?, ?, 'Approved')`,
          [postedVoucherNo, payDateIso, String(g12Code), g12Name, rupees.toFixed(2), Number(g12Code), g12Name, String(effectiveBranchId)]
        );
      }
    }
  }

  const [remRows] = await pool.query(
    "SELECT COUNT(*) AS cnt FROM loancarduser WHERE loan_id = ? AND Status = 'Unpaid'",
    [loanId]
  );
  if (Number(remRows[0]?.cnt || 0) === 0) {
    await pool.query("UPDATE purchase_details SET Loan_Status = 'Settled' WHERE LoanId = ?", [loanId]);
  }

  return recoveryRes;
}

async function recordExecutionResult({ loanId, mandateId, entryId, notif, execRes, bankAccountCode, username }) {
  const cfg = getSetuRuntimeConfig();
  const status = fitCol(String(execRes.status || execRes.Status || '').toLowerCase(), 150);
  let postDebit=false;
  if(status==='success'){
    const {validateResult,registerDebit}=require('./setuDebit');
    const debit=validateResult(execRes,notif,loanId,mandateId);
    if(entryId && String(entryId)!==String(notif.EntryId))throw Error('Notification mismatch');
    if(cfg.mode!=='live')throw Error('Only live Setu payments can be posted');
    if(String(notif.ExecutionStatus).toLowerCase()==='success'){
      const [[known]]=await pool.query('SELECT execution_id FROM setu_debit_register WHERE execution_id=?',[debit.id]);
      if(!known)throw Error('Historical collection requires reconciliation');
    }
    postDebit=await registerDebit(debit,normalizeExecDateInfo(notif.executionDate).isoDate);
  }
  const reason = execRes.reason || execRes.Reason || {};
  const pay = execRes.payment || execRes.Payment || {};
  const amountPaise = Number(execRes.amount || execRes.Amount || notif?.amount || 0);
  const seq = execRes.sequenceNumber || execRes.SequenceNumber || execRes.seqNum || notif?.sequenceNumber || 1;
  const fetchId = fitCol(execRes.id || execRes.Id || '', 150);

  // Clamp every string column to exact MySQL schema widths so long NPCI descriptions never fail with ER_DATA_TOO_LONG
  const fCode = fitCol(reason.code || reason.Code, 150);
  const fDesc = fitCol(reason.desc || reason.Desc, 250);
  const fNpciErrCode = fitCol(reason.npciErrCode || reason.NpciErrCode, 150);
  const fNpciErrDesc = fitCol(reason.npciErrDesc || reason.NpciErrDesc, 250);
  const fNpciErrCat = fitCol(reason.npciErrCategory || reason.NpciErrCategory, 150);
  const fNpciRespCode = fitCol(reason.npciRespCode || reason.NpciRespCode, 150);
  const fNpciRespDesc = fitCol(reason.npciRespDesc || reason.NpciRespDesc, 150);
  const fSetuDesc = fitCol(reason.setuDescription || reason.SetuDescription, 250);
  const fSuggested = fitCol(reason.suggestedAction || reason.SuggestedAction, 250);
  const fPayId = fitCol(pay.paymentId || pay.PaymentId, 250);
  const fRrn = fitCol(pay.rrn || pay.Rrn, 250);
  const fCustVpa = fitCol(pay.customerVpa || pay.CustomerVpa, 250);
  const fPayStatus = fitCol(pay.paymentStatus || pay.PaymentStatus, 250);
  const fCustAccType = fitCol(pay.customerAccountType || pay.CustomerAccountType, 250);
  const fTxnTs = fitCol(pay.txnTs || pay.TxnTs || execRes.eventTs, 250);

  const [existingExec] = await pool.query(
    `SELECT EntryId, status, createdAt FROM subsexecution WHERE LoanId = ? AND mandateId = ? AND sequenceNumber = ? AND (id = ? OR FetchId = ?) ORDER BY EntryId DESC LIMIT 1`,
    [loanId, mandateId, String(seq), fetchId, fetchId]
  );
  if (existingExec.length) {
    await pool.query(
      `UPDATE subsexecution
       SET status = ?, FetchId = ?, Code = ?, Description = ?, NpciErrCode = ?, NpciErrDesc = ?,
           NpciErrCategory = ?, NpciRespCode = ?, NpciRespDesc = ?, SetuDescription = ?, SuggestedAction = ?,
           PaymentId = ?, Rrn = ?, CustomerVpa = ?, PaymentStatus = ?, CustomerAccountType = ?, TxnTs = ?
       WHERE EntryId = ? AND (LOWER(IFNULL(status, '')) != 'success' OR ? = 'success')`,
      [
        status, fetchId, fCode, fDesc, fNpciErrCode, fNpciErrDesc,
        fNpciErrCat, fNpciRespCode, fNpciRespDesc, fSetuDesc, fSuggested,
        fPayId, fRrn, fCustVpa, fPayStatus, fCustAccType, fTxnTs, existingExec[0].EntryId, status,
      ]
    );
  } else {
    await pool.query(
      `INSERT INTO subsexecution (
         amount, createdAt, executionDate, id, mandateId, merchantId, referenceId, sequenceNumber, status, txnId, umn, LoanId, Remark,
         FetchId, Code, Description, NpciErrCode, NpciErrDesc, NpciErrCategory, NpciRespCode, NpciRespDesc, SetuDescription, SuggestedAction,
         PaymentId, Rrn, CustomerVpa, PaymentStatus, CustomerAccountType, TxnTs
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        amountPaise,
        fitCol(execRes.createdAt, 150),
        fitCol(execRes.executionDate || notif?.executionDate, 150),
        fetchId,
        fitCol(mandateId, 150),
        fitCol(cfg.merchantId, 150),
        fitCol(execRes.referenceId || notif?.id, 150),
        fitCol(seq, 150),
        status,
        fitCol(execRes.txnId || notif?.txnId, 150),
        fitCol(execRes.umn || notif?.umn, 150),
        fitCol(loanId, 200),
        'Execute Payment',
        fetchId, fCode, fDesc, fNpciErrCode, fNpciErrDesc,
        fNpciErrCat, fNpciRespCode, fNpciRespDesc, fSetuDesc, fSuggested,
        fPayId, fRrn, fCustVpa, fPayStatus, fCustAccType, fTxnTs,
      ]
    );
  }

  let recoveryResult = null;
  const targetEntryId = entryId || notif?.EntryId;
  if (targetEntryId) {
    const nextNotifExecStatus = fitCol((postDebit || status === 'pending' || status === 'initiated') ? 'initiated' : status, 50);
    // Atomic status transition: prevents double EMI collection when webhook & manual sync race
    await pool.query(
      `UPDATE subprenotification SET ExecutionStatus = ?
       WHERE EntryId = ? AND LOWER(IFNULL(ExecutionStatus, 'pending')) != 'success'`,
      [nextNotifExecStatus, targetEntryId]
    );
    if (postDebit) {
      const [subInfo] = await pool.query(
        'SELECT BankId, Branch_Id FROM subcriptionreq WHERE subscription_id = ? AND LoanId = ? ORDER BY Id DESC LIMIT 1',
        [mandateId, loanId]
      );
      try {
        recoveryResult = await postMandateCollection({
          debitId:fetchId, loanId, amountPaise, umn:execRes.umn||notif.umn||'',
          branchId:subInfo[0]?.Branch_Id, bankAccountCode:bankAccountCode||subInfo[0]?.BankId, username
        });
        if(!recoveryResult)throw Error('Confirmed debit needs manual allocation');
        await pool.query("UPDATE subprenotification SET ExecutionStatus='success' WHERE EntryId=?",[targetEntryId]);
      } catch(err) {
        await pool.query(`UPDATE subprenotification SET ExecutionStatus='initiated' WHERE EntryId=?
          AND EXISTS (SELECT 1 FROM setu_debit_register WHERE execution_id=? AND payment_id IS NULL AND origin='live')`,[targetEntryId,fetchId]);
        throw err;
      }
    }
  }
  return recoveryResult;
}

async function syncExecutionStatusBatch({ items = [], bankAccountCode, username, simulateOutcome } = {}) {
  if (!Array.isArray(items) || !items.length) throw new Error('Select atleast one record from list then try again');
  const cfg = getSetuRuntimeConfig();
  const accessToken = await setuClientLogin();

  // Fetch Setu execution status concurrently (5 workers), then serialize DB accounting writes
  const fetched = await mapWithConcurrency(items, 5, async (item) => {
    const loanId = String(item.loanId || item.LoanId || '').trim();
    try {
      const seq = Number(item.sequenceNumber || 1);
      const [notifRows] = item.entryId || item.EntryId
        ? await pool.query('SELECT * FROM subprenotification WHERE EntryId = ? LIMIT 1', [item.entryId || item.EntryId])
        : await pool.query("SELECT * FROM subprenotification WHERE LoanId = ? AND status = 'success' AND sequenceNumber = ? ORDER BY EntryId DESC LIMIT 1", [loanId, String(seq)]);

      const notif = notifRows[0];
      const mId = notif?.mandateId || item.subscriptionId || item.subscription_id || '';
      if (!notif) return { result: { loanId, mandateId: mId, entryId: item.entryId || item.EntryId || null, ok: false, message: 'Notification record not found' } };
      if (loanId && String(notif.LoanId || '').toUpperCase() !== loanId.toUpperCase()) {
        return { result: { loanId, mandateId: mId, entryId: notif.EntryId, ok: false, message: 'Notification belongs to a different loan.' } };
      }
      if (String(notif.ExecutionStatus || '').toLowerCase() === 'success') {
        return { result: { loanId, mandateId: mId, entryId: notif.EntryId, ok: true, status: 'success', message: 'Execution already confirmed.' } };
      }

      const [execRows] = await pool.query(
        `SELECT * FROM subsexecution
         WHERE LoanId = ? AND mandateId = ? AND sequenceNumber = ?
         ORDER BY (LOWER(status) = 'success') DESC, EntryId DESC LIMIT 1`,
        [notif.LoanId, notif.mandateId, String(notif.sequenceNumber)]
      );
      const execId = execRows[0]?.id;
      if (!execId) return { result: { loanId, mandateId: mId, entryId: notif.EntryId, ok: false, sequenceNumber: notif.sequenceNumber, errorCode: 'execution-not-started', notificationStatus: notif.status, message: 'Payment execution has not started. Setu has no execution ID saved for this notification.' } };

      const urlSuffix = `/${encodeURIComponent(notif.mandateId)}/execute/${encodeURIComponent(execId)}`;
      const apiRes = await callSetuApi('get_execute_status', {
        method: 'GET',
        urlSuffix,
        accessToken,
        simContext: {
          notification: notif,
          execution: execRows[0],
          desiredOutcome: cfg.mode !== 'live' ? (item.simulateOutcome || simulateOutcome) : undefined,
        },
      });
      const debugIo = {
        requestUrl: `${cfg.baseUrl}${urlSuffix}`,
        requestPayload: null,
        httpStatus: apiRes.status,
        responsePayload: apiRes.data,
      };
      if (!apiRes.ok) {
        return {
          result: {
            loanId,
            mandateId: notif.mandateId || '',
            entryId: notif.EntryId,
            ok: false,
            id: execId,
            sequenceNumber: notif.sequenceNumber,
            message: formatSetuError(apiRes.status, apiRes.data),
            ...debugIo,
          },
        };
      }
      const returnedId = apiRes.data?.id || apiRes.data?.Id;
      const returnedMandate = apiRes.data?.mandateId || apiRes.data?.MandateId;
      if (cfg.mode === 'live' && (returnedId !== execId || returnedMandate !== notif.mandateId ||
          Number(apiRes.data?.amount ?? apiRes.data?.Amount) !== Number(notif.amount))) {
        return { result: { loanId, mandateId: notif.mandateId, entryId: notif.EntryId, id: execId,
          ok: false, message: 'Setu execution ID, mandate or amount did not match the saved notification.', ...debugIo } };
      }
      const returnedSeq = apiRes.data?.sequenceNumber ?? apiRes.data?.SequenceNumber ?? apiRes.data?.seqNum;
      if (returnedSeq !== undefined && returnedSeq !== null && Number(returnedSeq) !== Number(notif.sequenceNumber)) {
        return {
          result: {
            loanId,
            mandateId: notif.mandateId || '',
            entryId: notif.EntryId,
            ok: false,
            id: execId,
            sequenceNumber: notif.sequenceNumber,
            message: `Sequence mismatch: Setu returned Seq #${returnedSeq}, expected Seq #${notif.sequenceNumber}`,
            ...debugIo,
          },
        };
      }

      return { pendingWrite: { loanId, notif, execId, apiData: apiRes.data, debugIo } };
    } catch (err) {
      return { result: { loanId, mandateId: item.subscriptionId || item.subscription_id || '', entryId: item.entryId || item.EntryId || null, ok: false, message: err.message } };
    }
  });

  const results = [];
  for (const item of fetched) {
    if (item.pendingWrite) {
      const { loanId, notif, execId, apiData, debugIo } = item.pendingWrite;
      const st = String(apiData?.status || apiData?.Status || '').toLowerCase();
      try {
        if(st==='success' && apiData?.id!==execId)throw Error('Execution ID mismatch');
        const recoveryRes = await recordExecutionResult({
          loanId,
          mandateId: notif.mandateId,
          entryId: notif.EntryId,
          notif,
          execRes: apiData,
          bankAccountCode,
          username,
        });
        results.push({
          loanId,
          mandateId: apiData?.mandateId || notif.mandateId || '',
          entryId: notif.EntryId,
          ok: true,
          id: apiData?.id || execId,
          txnId: apiData?.txnId || '',
          sequenceNumber: Number(apiData?.sequenceNumber || notif.sequenceNumber),
          status: st,
          reasonDesc: formatExecReason(apiData, st),
          rrn: apiData?.payment?.rrn || '',
          recovery: recoveryRes?.results?.[0] || null,
          ...debugIo,
        });
      } catch (writeErr) {
        results.push({
          loanId,
          mandateId: apiData?.mandateId || notif.mandateId || '',
          entryId: notif.EntryId,
          ok: false,
          id: apiData?.id || execId,
          sequenceNumber: Number(apiData?.sequenceNumber || notif.sequenceNumber),
          status: st,
          message: writeErr.message,
          ...debugIo,
        });
      }
    } else if (item.result) {
      results.push(item.result);
    }
  }

  const okCount = results.filter((r) => r.ok).length;
  const message = okCount === 0
    ? (results[0]?.message || 'Execution status sync failed / skipped')
    : 'Status Update SuccessFully';

  return { message, results, setuMode: cfg.mode };
}

async function updateMandateBankBatch({ items = [], branchId, bankAccountCode } = {}) {
  const bankIdNum = Number(bankAccountCode || 0);
  if (!bankIdNum) throw new Error('Please select a Bank Account Head.');
  const loanIds = [...new Set((items || []).map((i) => String(i.loanId || i.LoanId || '').trim()).filter(Boolean))];
  let upd;
  if (loanIds.length) {
    [upd] = await pool.query(
      `UPDATE subcriptionreq SET BankId = ?, Update_Date = NOW(3)
       WHERE LoanId IN (${loanIds.map(() => '?').join(',')})`,
      [bankIdNum, ...loanIds]
    );
  } else if (branchId && branchId !== 'All') {
    [upd] = await pool.query(
      `UPDATE subcriptionreq SET BankId = ?, Update_Date = NOW(3)
       WHERE Branch_Id = ? AND IFNULL(Status, '') != 'completed'`,
      [bankIdNum, String(branchId)]
    );
  } else {
    throw new Error('Select atleast one record or specific branch to update collection bank.');
  }
  return { message: 'Bank Update Successfully !', updatedCount: upd.affectedRows || 0 };
}

/**
 * Legacy webhook parity: CallBackSubscriptionWebhook.aspx
 */
async function handleSetuWebhook(rawBody, logDir) {
  const dir = logDir || path.resolve(__dirname, '../../WebhookLogs');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'mandate.txt'), `${new Date().toISOString()} : ${rawBody || ''}\n`, 'utf8');
  } catch { /* logging must not break webhook ACK */ }

  if (!rawBody || !String(rawBody).trim()) {
    return { status: 'ok', message: 'Webhook received' };
  }

  const webhook = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody;
  const eventType = String(webhook.eventType || '').trim();
  const mandateId = String(webhook.mandateId || '').trim();
  const seq = String(webhook.seqNum ?? webhook.sequenceNumber ?? '').trim();
  const webhookStatus = String(webhook.status || '').trim().toLowerCase();

  if (eventType.startsWith('mandate.') && mandateId) {
    const newStatus = fitCol(webhookStatus || eventType.split('.')[1] || 'updated', 100);
    await pool.query(
      'UPDATE subcriptionreq SET Status = ?, txnId = IFNULL(?, txnId), umn = IFNULL(?, umn), Update_Date = NOW(3) WHERE subscription_id = ?',
      [newStatus, webhook.txnId ? fitCol(webhook.txnId, 250) : null, webhook.umn ? fitCol(webhook.umn, 250) : null, mandateId]
    );
    if (eventType === 'mandate.revoked') {
      const [subRows] = await pool.query('SELECT LoanId, merchantId, referenceId, UnreferenceId, umn, txnId FROM subcriptionreq WHERE subscription_id = ? ORDER BY Id DESC LIMIT 1', [mandateId]);
      const [alreadyRevoked] = await pool.query('SELECT RevokeId FROM subcriptionrevoke WHERE mandate_id = ? LIMIT 1', [mandateId]);
      if (subRows.length && !alreadyRevoked.length) {
        const s = subRows[0];
        await pool.query(
          `INSERT INTO subcriptionrevoke (mandate_id, merchant_id, reference_id, status, api_id, loan_id, txnId, umn, mode)
           VALUES (?, ?, ?, 'revoked', ?, ?, ?, ?, 'webhook')`,
          [
            fitCol(mandateId, 100),
            fitCol(webhook.merchantId, 100),
            fitCol(s.UnreferenceId, 100),
            fitCol(webhook.id, 100),
            fitCol(s.LoanId, 50),
            fitCol(webhook.txnId || s.txnId, 100),
            fitCol(webhook.umn || s.umn, 100),
          ]
        );
      }
    }
  } else if (eventType === 'mandate_operation.notify.initiated') {
    const [existingNotif] = webhook.id
      ? await pool.query('SELECT EntryId FROM subprenotification WHERE id = ? LIMIT 1', [fitCol(webhook.id, 150)])
      : [[]];
    if (!existingNotif.length) {
      const [sub] = await pool.query('SELECT LoanId FROM subcriptionreq WHERE subscription_id = ? ORDER BY Id DESC LIMIT 1', [mandateId]);
      const loanId = fitCol(sub[0]?.LoanId, 200);
      const entryDtSql = toIstDatetimeSql(webhook.eventTs) || toIstDatetimeSql(new Date().toISOString());
      await pool.query(
        `INSERT INTO subprenotification (amount, createdAt, entryDate, executionDate, id, mandateId, merchantId, referenceId, sequenceNumber, status, txnId, umn, LoanId, Remark, ExecutionStatus)
         VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'Update By webhook', 'pending')`,
        [
          Number(webhook.amount || 0),
          fitCol(webhook.eventTs || new Date().toISOString(), 150),
          entryDtSql,
          fitCol(webhook.executionDate, 150),
          fitCol(webhook.id, 150),
          fitCol(mandateId, 150),
          fitCol(webhook.merchantId, 150),
          fitCol(seq, 150),
          fitCol(webhookStatus || 'pending', 150),
          fitCol(webhook.txnId, 150),
          fitCol(webhook.umn, 150),
          loanId,
        ]
      );
    }
  } else if (eventType === 'mandate_operation.notify.success' || eventType === 'mandate_operation.notify.failed') {
    const resolvedStatus = fitCol(webhookStatus || (eventType.endsWith('.failed') ? 'failed' : 'success'), 150);
    const reasonText = formatExecReason(webhook, resolvedStatus);
    const remarkText = fitCol(
      resolvedStatus === 'failed'
        ? (reasonText || (webhook.reason?.desc ? `Update By webhook: ${webhook.reason.desc}` : 'Update By webhook'))
        : 'Update By webhook',
      450
    );
    let upd;
    if (webhook.id) {
      [upd] = await pool.query(
        `UPDATE subprenotification SET status = ?, Remark = ? WHERE id = ?`,
        [resolvedStatus, remarkText, fitCol(webhook.id, 150)]
      );
    }
    if ((!upd || !upd.affectedRows) && seq) {
      [upd] = await pool.query(
        `UPDATE subprenotification SET status = ?, Remark = ? WHERE mandateId = ? AND sequenceNumber = ?`,
        [resolvedStatus, remarkText, mandateId, seq]
      );
    } else if (!upd || !upd.affectedRows) {
      [upd] = await pool.query(
        `UPDATE subprenotification SET status = ?, Remark = ? WHERE mandateId = ? ORDER BY EntryId DESC LIMIT 1`,
        [resolvedStatus, remarkText, mandateId]
      );
    }
    if ((!upd || !upd.affectedRows) && webhook.id && mandateId) {
      const [sub] = await pool.query('SELECT LoanId FROM subcriptionreq WHERE subscription_id = ? ORDER BY Id DESC LIMIT 1', [mandateId]);
      const loanId = fitCol(sub[0]?.LoanId, 200);
      const entryDtSql = toIstDatetimeSql(webhook.eventTs) || toIstDatetimeSql(new Date().toISOString());
      await pool.query(
        `INSERT INTO subprenotification (amount, createdAt, entryDate, executionDate, id, mandateId, merchantId, referenceId, sequenceNumber, status, txnId, umn, LoanId, Remark, ExecutionStatus)
         VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          Number(webhook.amount || 0),
          fitCol(webhook.eventTs || new Date().toISOString(), 150),
          entryDtSql,
          fitCol(webhook.executionDate, 150),
          fitCol(webhook.id, 150),
          fitCol(mandateId, 150),
          fitCol(webhook.merchantId, 150),
          fitCol(seq, 150),
          resolvedStatus,
          fitCol(webhook.txnId, 150),
          fitCol(webhook.umn, 150),
          loanId,
          remarkText,
        ]
      );
    }
  } else if (eventType === 'mandate_operation.execute.initiated') {
    const [notif] = seq
      ? await pool.query('SELECT EntryId, LoanId FROM subprenotification WHERE mandateId = ? AND sequenceNumber = ? ORDER BY EntryId DESC LIMIT 1', [mandateId, seq])
      : await pool.query('SELECT EntryId, LoanId FROM subprenotification WHERE mandateId = ? ORDER BY EntryId DESC LIMIT 1', [mandateId]);
    const loanId = fitCol(notif[0]?.LoanId, 200);
    const payStatus = 'initiated';
    await pool.query(
      `INSERT INTO subsexecution (amount, createdAt, executionDate, id, mandateId, merchantId, referenceId, sequenceNumber, status, txnId, umn, LoanId, Remark)
       VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'Execute Payment by Webhook')`,
      [
        Number(webhook.amount || 0),
        fitCol(webhook.eventTs || new Date().toISOString(), 150),
        fitCol(webhook.executionDate, 150),
        fitCol(webhook.id, 150),
        fitCol(mandateId, 150),
        fitCol(webhook.merchantId, 150),
        fitCol(seq, 150),
        payStatus,
        fitCol(webhook.txnId, 150),
        fitCol(webhook.umn, 150),
        loanId,
      ]
    );
    if (notif[0]?.EntryId) {
      await pool.query(
        `UPDATE subprenotification SET ExecutionStatus = ? WHERE EntryId = ? AND LOWER(IFNULL(ExecutionStatus, 'pending')) != 'success'`,
        [fitCol(payStatus, 50), notif[0].EntryId]
      );
    }
  } else if (eventType === 'mandate_operation.execute.success' || eventType === 'mandate_operation.execute.failed') {
    const [notif] = seq
      ? await pool.query('SELECT * FROM subprenotification WHERE mandateId = ? AND sequenceNumber = ? ORDER BY EntryId DESC LIMIT 1', [mandateId, seq])
      : await pool.query('SELECT * FROM subprenotification WHERE mandateId = ? ORDER BY EntryId DESC LIMIT 1', [mandateId]);
    const loanId = notif[0]?.LoanId || '';
    if (loanId) {
      let normalizedWebhook = {
        ...webhook,
        status: webhookStatus || (eventType.endsWith('.failed') ? 'failed' : 'success'),
      };
      if(eventType.endsWith('.success') || String(normalizedWebhook.status).toLowerCase()==='success'){
        if(!seq||!webhook.id)throw Error('Incomplete execution callback');
        const verified=await callSetuApi('get_execute_status',{
          method:'GET',accessToken:await setuClientLogin(),
          urlSuffix:'/'+encodeURIComponent(mandateId)+'/execute/'+encodeURIComponent(webhook.id)
        });
        if(!verified.ok||verified.data?.id!==webhook.id||verified.data?.status!=='success')
          throw Error('Setu confirmation pending');
        normalizedWebhook=verified.data;
      }
      await recordExecutionResult({
        loanId,
        mandateId,
        entryId: notif[0]?.EntryId,
        notif: notif[0],
        execRes: normalizedWebhook,
        username: 'Webhook',
      });
    }
  }

  return { status: 'ok', message: 'Webhook received', eventType };
}

/**
 * Legacy redirect parity: Paymentredirect.aspx
 */
async function handlePaymentRedirect(query) {
  const status = String(query.status || '');
  const merchantTrxnRefId = String(query.merchantTrxnRefId || '');
  const mandateId = String(query.mandateId || '');
  const trxnId = String(query.trxnId || '');
  const description = String(query.description || '');
  let nachId = null;

  if (status === 'Success' && merchantTrxnRefId) {
    const [existing] = await pool.query(
      'SELECT pk_mandate_id AS ID FROM tbl_enachmandate_loan WHERE loan_id = ? LIMIT 1',
      [merchantTrxnRefId]
    );
    if (existing.length) {
      nachId = existing[0].ID;
    } else {
      const [ins] = await pool.query(
        `INSERT INTO tbl_enachmandate_loan (loan_id, mandateId, trxnId, discription_msg, status, InsertDate)
         VALUES (?, ?, ?, ?, ?, NOW(3))`,
        [merchantTrxnRefId, mandateId, trxnId, description, status]
      );
      nachId = ins.insertId;
    }
  }

  return { status, merchantTrxnRefId, description, nachId };
}

/* ==================== CallingEntry (`tblEnquiryEntry`) ==================== */
async function listCallingEntries() {
  const [rows] = await pool.query('SELECT * FROM tblenquiryentry ORDER BY Id DESC LIMIT 500');
  return rows;
}

async function createCallingEntry(data, username) {
  if (!data?.name) throw new Error('Customer Name is required');
  const [res] = await pool.query(
    `INSERT INTO tblenquiryentry (Name, LoanAmount, NoOfInst, LoanDuration, GuarantorName, GuarantorRel, MobileNo, EntryUser, EntryDate)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(3))`,
    [
      String(data.name).trim(),
      new Decimal(data.loanAmount || 0).toFixed(2),
      Number(data.noOfInst || 0),
      Number(data.loanDuration || 0),
      String(data.guarantorName || '').trim(),
      String(data.guarantorRel || '').trim(),
      String(data.mobileNo || '').trim(),
      username || 'Admin',
    ]
  );
  return { id: res.insertId, message: 'Record Saved Successfully !' };
}

async function updateCallingEntry(id, data) {
  await pool.query(
    `UPDATE tblenquiryentry
     SET Name = ?, LoanAmount = ?, NoOfInst = ?, LoanDuration = ?, GuarantorName = ?, GuarantorRel = ?, MobileNo = ?
     WHERE Id = ?`,
    [
      String(data.name || '').trim(),
      new Decimal(data.loanAmount || 0).toFixed(2),
      Number(data.noOfInst || 0),
      Number(data.loanDuration || 0),
      String(data.guarantorName || '').trim(),
      String(data.guarantorRel || '').trim(),
      String(data.mobileNo || '').trim(),
      Number(id),
    ]
  );
  return { message: 'Record Updated Successfully !' };
}

async function deleteCallingEntry(id) {
  await pool.query('DELETE FROM tblenquiryentry WHERE Id = ?', [Number(id)]);
  return { message: 'Record Deleted Successfully !' };
}

module.exports = {
  setuClientLogin,
  getSubscriptionInit,
  getSubscriptionLoanDetails,
  createMandateSubscription,
  syncMandateStatus,
  deleteMandate,
  revokeMandate,
  getPredebitFilters,
  listPredebitItems,
  listPredebitNotificationsLog,
  sendPredebitNotificationBatch,
  refreshPredebitNotificationStatus,
  syncNotificationsByIds,
  refreshMandateStatusBatch,
  executePredebitBatch,
  syncExecutionStatusBatch,
  updateMandateBankBatch,
  handleSetuWebhook,
  handlePaymentRedirect,
  listCallingEntries,
  createCallingEntry,
  updateCallingEntry,
  deleteCallingEntry,
  fitCol,
  formatExecReason,
  parseSetuErrorMeta,
  recordExecutionResult,
  loadSetuSeqFloorMap,
  getSetuSeqFloor,
  recordSetuUsedSeq,
  getSetuExecFloor,
  recordSetuUsedExecSeq,
  SETU_EXEC_MIN_NOTICE_MS,
  getNotifCreatedAtMs,
  formatIstDateTime,
};
