import { displayMessage } from './displayMessage';
function isSafeNetworkRetry(url, options) {
  const method = String(options.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return true;
  if (method === 'POST') {
    const u = String(url || '');
    return /\/(refresh-notification-status|sync-execution-status|refresh-mandate-status|sync-notification-ids)(\?|$)/.test(u);
  }
  return false;
}

export async function apiFetch(url, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const defaultHeaders = isFormData ? {} : { 'Content-Type': 'application/json' };
  const maxAttempts = isSafeNetworkRetry(url, options) ? 2 : 1;

  let res;
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      res = await fetch(url, {
        credentials: 'include',
        cache: 'no-store',
        ...options,
        headers: {
          ...defaultHeaders,
          ...(options.headers || {}),
        },
      });
      lastErr = null;
      break;
    } catch (netErr) {
      if (options.signal?.aborted) throw netErr;
      lastErr = netErr;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
      }
    }
  }
  if (lastErr) {
    throw lastErr;
  }

  const contentType = res.headers.get('content-type') || '';
  let data;
  if (contentType.includes('json')) {
    try { data = await res.json(); }
    catch (error) {
      if (options.signal?.aborted) throw error;
      throw new Error('Result unavailable. Check the latest status before trying again.');
    }
  } else data = await res.text();

  function clean(item) {
    if (!item || typeof item !== 'object') return;
    for (const key of ['message', 'reasonDesc']) {
      if (item[key]) item[key] = displayMessage(item[key]);
    }
  }
  clean(data);
  if (Array.isArray(data?.results)) data.results.forEach(clean);

  if (!res.ok || data?.ok === false || data?.success === false) {
    const err = new Error(data?.message || displayMessage(data?.error, 'Operation failed. Check the details and try again.'));
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}
