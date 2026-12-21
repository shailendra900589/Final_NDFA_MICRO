import { displayMessage } from '../api/displayMessage';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Global alert & confirmation presenter.
 * Success notifications render as a centered modal card with green checkmark badge and OK button
 * matching the legacy ASP.NET SweetAlert style across the entire application.
 */
export default function StatusAlert({ status, type, message, text, onDismiss, onClose }) {
  const rawText = status?.text || status?.message || text || message || '';
  const kind = String(status?.type || type || 'info').toLowerCase();
  const resolvedText = displayMessage(rawText, rawText ? 'No additional details available.' : '');
  const closeFn = onDismiss || onClose;
  const isSuccess = kind === 'success' && Boolean(resolvedText);

  const [modalOpen, setModalOpen] = useState(isSuccess);
  const okBtnRef = useRef(null);
  const closeFnRef = useRef(closeFn);
  closeFnRef.current = closeFn;

  useEffect(() => {
    if (isSuccess) {
      setModalOpen(true);
    } else {
      setModalOpen(false);
    }
  }, [isSuccess, resolvedText, status]);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const focusTimer = setTimeout(() => {
      okBtnRef.current?.focus({ preventScroll: true });
    }, 10);
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setModalOpen(false);
        if (closeFnRef.current) closeFnRef.current();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [modalOpen]);

  if (!resolvedText) return null;

  function handleConfirm() {
    setModalOpen(false);
    if (closeFnRef.current) closeFnRef.current();
  }

  if (isSuccess) {
    if (!modalOpen) return null;
    const modalContent = (
      <div
        className="nd-success-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nd-success-modal-text"
        onClick={(e) => {
          if (e.target === e.currentTarget) handleConfirm();
        }}
      >
        <div className="nd-success-modal">
          <div className="nd-success-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#28a745" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <div id="nd-success-modal-text" className="nd-success-message">
            <strong style={{display:"block",color:"#167244",marginBottom:8}}>Success</strong>
            {resolvedText}
          </div>
          <button
            ref={okBtnRef}
            type="button"
            className="nd-success-ok-btn"
            onClick={handleConfirm}
          >
            OK
          </button>
        </div>
      </div>
    );
    return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
  }

  return (
    <div className={`alert alert-${kind} nd-status-banner`} role="alert" style={{ marginBottom: '12px' }}>
      {closeFn && (
        <button type="button" className="close" aria-label="Close" onClick={closeFn}>
          <span aria-hidden="true">&times;</span>
        </button>
      )}
      {['danger','error','failed'].includes(kind) && <strong>Failed · </strong>}
      {resolvedText}
    </div>
  );
}
