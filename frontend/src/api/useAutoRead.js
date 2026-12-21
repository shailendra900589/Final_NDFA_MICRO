import { useEffect, useRef } from 'react';
import { apiFetch } from './client';

// Only GET lookups. Manual refresh and filter changes share cancellation.
export default function useAutoRead(url, apply, setStatus, reset) {
  const request = useRef(null);
  const timer = useRef(null);
  const latest = useRef(url);

  async function refresh() {
    if (latest.current !== url) return;
    clearTimeout(timer.current);
    request.current?.abort();
    if (!url) return;
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await apiFetch(url, { signal: controller.signal });
      if (!controller.signal.aborted) apply(response);
    } catch (error) {
      if (!controller.signal.aborted) setStatus({ type: 'danger', message: error.message });
    }
  }

  useEffect(() => {
    latest.current = url;
    reset?.();
    if (!url) return;
    timer.current = setTimeout(refresh, 250);
    return () => {
      latest.current = null;
      clearTimeout(timer.current);
      request.current?.abort();
    };
  }, [url]);

  return refresh;
}
