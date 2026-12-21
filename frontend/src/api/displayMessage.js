// Only display human-readable fields from gateway messages, never the payload.
export function displayMessage(value, fallback = '', depth = 0) {
  if (depth > 4 || !value) return fallback;
  if (typeof value === 'object') {
    return displayMessage(value.message || value.reason?.desc || value.description || value.detail ||
      value.error || value.errors?.[0] || value[0], fallback, depth + 1);
  }
  if (typeof value !== 'string') return fallback;
  const text = value.trim();
  const start = text.search(/\{|\[\s*["{\[]/);
  if (start >= 0 || text.startsWith('[')) {
    try { return displayMessage(JSON.parse(text.slice(Math.max(0, start))), fallback, depth + 1); }
    catch { return fallback; }
  }
  if (/[{}]|^\[.*\]$|<(!doctype|html|body)|\b(bearer |api[_-]?key|access_token|authorization:)|\bSQLSTATE\b/i.test(text)) return fallback;
  return text || fallback;
}

export function outcome(row) {
  const status = String(row.status || row.setuStatus || '').trim().toLowerCase();
  if (/^(failed|failure|rejected|declined|cancelled|reversed|expired|error)$/.test(status)) return 'failed';
  if (!row.ok) return /skip|already|no eligible/i.test(row.message || '') ? 'skipped' : 'failed';
  if (/^(initiated|pending|processing|submitted|queued)$/.test(status)) return 'pending';
  if (row.recovery?.voucherNo || /^(success|successful|succeeded|completed|paid)$/.test(status)) return 'success';
  return 'pending';
}

export function verificationReport(label, response) {
  const data = response.data || {};
  const result = data.data || data.result || data;
  const state = String(result.status ?? data.status ?? '').toLowerCase();
  const flags = [result.verified, result.valid, result.success, data.success, data.ok];
  const failed = !response.upstreamReachable || response.statusCode >= 400 || flags.includes(false) ||
    /^(failed|failure|invalid|rejected|error|not verified)$/.test(state);
  const success = !failed && (flags.includes(true) || /^(success|verified|valid|completed)$/.test(state));
  const reason = displayMessage(result.message || data.message || data.error || response.message);
  const score = result.creditScore ?? result.score;
  const details = label === 'CIBIL' && success && /^\d{1,3}$/.test(String(score)) ? 'Score ' + score : '';
  return {
    type: failed ? 'danger' : success ? 'success' : 'info',
    message: [label + ' check', failed ? 'Failed' : success ? 'Success' : 'Unconfirmed',
      details, reason || (failed ? 'Verification could not be completed.' : '')].filter(Boolean).join(' · '),
  };
}
