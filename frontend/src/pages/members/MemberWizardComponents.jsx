import { displayMessage } from '../../api/displayMessage';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { uploadInlineDocument } from './memberRegistrationHelpers';

export const LEGACY_REG_CSS = `
  .nd-reg-page {
    padding: 0 12px 58px 12px;
  }
  .nd-reg-topbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 4px;
    flex-wrap: wrap;
    gap: 8px;
  }
  .nd-reg-heading {
    margin: 0;
    color: #2b4a7c;
    font-size: 20px;
    font-weight: 500;
    letter-spacing: 0.3px;
    text-transform: uppercase;
  }
  .nd-reg-step-heading {
    margin: 6px 0 8px 0;
    font-size: 16px;
    font-weight: 700;
    color: #111;
    text-transform: uppercase;
  }
  .nd-black-panel {
    background: #fff;
    border: 1px solid #d5d8dc;
    border-radius: 2px;
    margin-bottom: 16px;
    box-shadow: 0 1px 3px rgba(0,0,0,0.04);
  }
  .nd-black-panel-head {
    background: #0d0d0d;
    color: #ffffff;
    padding: 9px 14px;
    font-weight: 700;
    font-size: 13px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .nd-black-panel-body {
    padding: 16px 18px 14px 18px;
  }
  .nd-black-panel-body label.nd-lbl {
    display: block;
    font-size: 11px;
    font-weight: 600;
    color: #3a3f45;
    text-transform: uppercase;
    margin-bottom: 5px;
    margin-top: 2px;
  }
  .nd-black-panel-body .form-control {
    border: 1px solid #d8dde3;
    border-radius: 2px;
    height: 36px;
    font-size: 13px;
    color: #2c3e50;
    background: #fff;
    box-shadow: none;
  }
  .nd-black-panel-body textarea.form-control {
    height: auto;
    min-height: 60px;
  }
  .nd-black-panel-body .form-control[readonly],
  .nd-black-panel-body .form-control:disabled {
    background-color: #e6e7e9;
    color: #333;
    cursor: not-allowed;
  }
  .nd-orange-bar {
    background: #f59c00;
    color: #ffffff;
    padding: 8px 14px;
    margin: 12px 0 16px 0;
    border-radius: 2px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
  }
  .nd-orange-bar input[type="checkbox"] {
    width: 18px;
    height: 18px;
    margin: 0;
    cursor: pointer;
    accent-color: #fff;
  }
  .nd-sub-heading {
    margin: 12px 0 12px 0;
    font-size: 16px;
    font-weight: 700;
    color: #222;
  }
  .nd-nav-footer {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
    padding-top: 8px;
  }
  .nd-btn-danger {
    background: #c9302c;
    border: 1px solid #ac2925;
    color: #fff;
    padding: 6px 14px;
    font-size: 12px;
    font-weight: 600;
    border-radius: 3px;
  }
  .nd-btn-danger:hover {
    background: #b52b27;
    color: #fff;
  }
  .nd-doc-bar {
    background: #e6e7e9;
    border: 1px solid #d5d8dc;
    padding: 6px 8px;
    border-radius: 2px;
  }
  .nd-doc-preview-box {
    margin-top: 6px;
    width: 34px;
    height: 34px;
    background: #d9dbde;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 2px;
    overflow: hidden;
    border: 1px solid #c8cbcf;
  }
  .nd-doc-preview-box img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* Searchable Select2-equivalent dropdown */
  .nd-s2-wrap {
    position: relative;
    width: 100%;
  }
  .nd-s2-trigger {
    width: 100%;
    height: 36px;
    padding: 6px 26px 6px 10px;
    border: 1px solid #d8dde3;
    border-radius: 2px;
    background: #fff;
    color: #2c3e50;
    font-size: 13px;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
    position: relative;
    display: block;
  }
  .nd-s2-trigger.disabled {
    background: #e6e7e9;
    cursor: not-allowed;
    color: #555;
  }
  .nd-s2-caret {
    position: absolute;
    right: 9px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 10px;
    color: #555;
    pointer-events: none;
  }
  .nd-s2-menu {
    position: absolute;
    left: 0;
    right: 0;
    top: 100%;
    z-index: 1200;
    background: #fff;
    border: 1px solid #d0d5dd;
    box-shadow: 0 4px 12px rgba(0,0,0,0.12);
    border-radius: 2px;
  }
  .nd-s2-search {
    width: 100%;
    border: none;
    border-bottom: 1px solid #e68a63;
    padding: 7px 10px;
    font-size: 13px;
    outline: none;
  }
  .nd-s2-list {
    max-height: 220px;
    overflow-y: auto;
  }
  .nd-s2-item {
    padding: 7px 10px;
    font-size: 13px;
    color: #222;
    cursor: pointer;
    border-bottom: 1px solid #f4f4f4;
  }
  .nd-s2-item:hover,
  .nd-s2-item.selected {
    background: #f5dfd5;
    color: #111;
  }
  .panel-default > .panel-heading.nd-preview-header .panel-title {
    color: #ffffff !important;
    font-weight: 700;
  }
`;

/**
 * Searchable Select2-style dropdown matching ASP.NET search-select controls in live screenshots.
 */
export function SearchableSelect({
  value = '',
  options = [],
  placeholder = 'SELECT',
  disabled = false,
  onChange,
  uppercaseDisplay = false,
  label,
  floating = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);
  const [position, setPosition] = useState(null);

  useLayoutEffect(() => {
    if (!floating || !open) return;
    function placeMenu() {
      const rect = triggerRef.current.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 62;
      const opensUp = below < 240 && above > below;
      setPosition({
        left: rect.left,
        width: rect.width,
        top: opensUp ? undefined : rect.bottom + 5,
        bottom: opensUp ? window.innerHeight - rect.top + 5 : undefined,
        '--nd-select-list-height': `${Math.max(44, Math.min(220, (opensUp ? above : below) - 48))}px`,
      });
    }
    placeMenu();
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
    };
  }, [floating, open]);

  useEffect(() => {
    function handleOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target) && !menuRef.current?.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useLayoutEffect(() => {
    if (open) searchRef.current?.focus({ preventScroll: true });
  }, [open]);

  const selectedObj = useMemo(
    () => options.find((o) => String(o.value) === String(value)),
    [options, value]
  );

  const filtered = useMemo(() => {
    const terms = query.toLowerCase().split(/[\s/]+/).filter(Boolean);
    if (!terms.length) return options;
    return options.filter((option) => {
      const searchable = `${option.value} ${option.label || ''}`.toLowerCase();
      return terms.every((term) => searchable.includes(term));
    });
  }, [options, query]);

  const displayLabel = selectedObj ? selectedObj.label : placeholder;

  const menu = (
        <div ref={menuRef} className={floating ? "nd-s2-menu nd-s2-floating" : "nd-s2-menu"} style={floating ? position : undefined}>
          <input
            type="text"
            ref={searchRef}
            className="nd-s2-search"
            placeholder="Search..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="nd-s2-list">
            {filtered.map((opt, idx) => (
              <button
                type="button"
                aria-pressed={String(opt.value) === String(value)}
                key={`${String(opt.value)}_${idx}`}
                className={`nd-s2-item ${String(opt.value) === String(value) ? 'selected' : ''}`}
                onClick={() => {
                  onChange(opt.value, opt);
                  setOpen(false);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
              >
                {opt.label}
              </button>
            ))}
            {!filtered.length && (
              <div className="nd-s2-item" style={{ color: '#888' }}>No matching option</div>
            )}
          </div>
        </div>
  );

  return (
    <div className="nd-s2-wrap" ref={wrapRef} onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    }}>
      <button
        type="button"
        ref={triggerRef}
        aria-label={label ? `${label}: ${displayLabel}` : undefined}
        aria-expanded={open}
        className={`nd-s2-trigger ${disabled ? 'disabled' : ''}`}
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setQuery('');
            setOpen((v) => !v);
          }
        }}
      >
        <span style={uppercaseDisplay ? { textTransform: 'uppercase' } : undefined}>
          {displayLabel}
        </span>
        <span className="nd-s2-caret">&#9662;</span>
      </button>
      {open && (floating ? createPortal(menu, document.body) : menu)}
    </div>
  );
}

/**
 * Legacy grey file upload strip with small thumbnail preview below (Screenshots 7 & 14).
 */
export function UploadThumbField({ label, required = false, docKey, filename, onUploaded, onStatus, colClass = 'col-sm-6' }) {
  const isPdf = String(filename || '').toLowerCase().endsWith('.pdf');
  const fileUrl = filename ? `/DocumentUpload/${filename}` : '/img/default.png';
  const thumbSrc = !filename ? '/img/default.png' : (isPdf ? '/img/pdf.png' : fileUrl);

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const savedName = await uploadInlineDocument(file, docKey);
      onUploaded(docKey, savedName);
      if (onStatus) onStatus({ type: 'success', message: `${label} uploaded: ${savedName}` });
    } catch (err) {
      if (onStatus) onStatus({ type: 'danger', message: `${label} upload failed: ${err.message}` });
    }
  }

  return (
    <div className={colClass} style={{ marginBottom: 12 }}>
      <div className="form-group" style={{ marginBottom: 4 }}>
        <label className="nd-lbl">
          {label} {required && <span style={{ color: 'red' }}>*</span>}
        </label>
        <div className="nd-doc-bar">
          <input type="file" accept=".jpg,.jpeg,.png,.pdf" onChange={handleFileChange} style={{ fontSize: 12, width: '100%' }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <a
            href={filename ? fileUrl : '#'}
            target={filename ? '_blank' : undefined}
            rel="noreferrer"
            className="nd-doc-preview-box"
            title={filename ? `View ${label}` : 'Preview'}
          >
            <img src={thumbSrc} alt={label} />
          </a>
          {filename && (
            <small className="text-success" style={{ fontSize: 11 }}>
              <a href={fileUrl} target="_blank" rel="noreferrer">{filename}</a>
            </small>
          )}
        </div>
      </div>
    </div>
  );
}

export function KycAndPreviewModals({
  aadhaarModal,
  onCloseAadhaar,
  onApplyAadhaar,
  cibilModal,
  onCloseCibil,
  onRunCibil,
  previewOpen,
  onClosePreview,
  onEditPreview,
  form,
  docs,
  familyMembers,
  yearlyIncomes,
  guarantors,
}) {
  return (
    <>
      {aadhaarModal.open && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="panel panel-primary" style={{ width: '100%', maxWidth: 680, margin: 0 }}>
            <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h4 className="panel-title">Aadhaar Duplicate Check & Verification</h4>
              <button type="button" className="btn btn-xs btn-default" onClick={onCloseAadhaar}>Close</button>
            </div>
            <div className="panel-body">
              <div className="row">
                <div className="col-md-8 form-group">
                  <label>Aadhaar Number (12 digits)</label>
                  <input className="form-control input-sm" maxLength={12} value={aadhaarModal.input} onChange={(e) => aadhaarModal.setInput(e.target.value.replace(/\D/g, '').slice(0, 12))} />
                </div>
                <div className="col-md-4 form-group" style={{ paddingTop: 22 }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={onApplyAadhaar} disabled={aadhaarModal.busy}>
                    {aadhaarModal.busy ? 'Checking...' : 'Check & Verify'}
                  </button>
                </div>
              </div>
              {aadhaarModal.result && (
                <div>
                  <div className={`alert ${aadhaarModal.result.hasActiveUnpaidLoan ? 'alert-danger' : 'alert-success'}`}>
                    {aadhaarModal.result.hasActiveUnpaidLoan
                      ? `Warning: Already running Unpaid Loan found with this Aadhaar (${aadhaarModal.result.activeCount} unpaid EMIs).`
                      : 'No active unpaid loan conflicts found for this Aadhaar number.'}
                  </div>
                  {aadhaarModal.result.apiInfo && (
                    <div className="alert alert-info" style={{ fontSize: 12 }}>
                      <strong>Verification</strong> {aadhaarModal.result.apiInfo}
                    </div>
                  )}
                  {(aadhaarModal.result.existingMatches || []).length > 0 && (
                    <div className="table-responsive" style={{ maxHeight: 200, overflowY: 'auto' }}>
                      <table className="table table-bordered table-condensed">
                        <thead><tr><th>Member ID</th><th>App No</th><th>Name</th><th>Father</th><th>Branch</th></tr></thead>
                        <tbody>
                          {aadhaarModal.result.existingMatches.map((m, i) => (
                            <tr key={i}><td>{m.Member_Id}</td><td>{m.appNo}</td><td>{m.Name}</td><td>{m.f_name}</td><td>{m.Branch}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {cibilModal.open && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="panel panel-info" style={{ width: '100%', maxWidth: 520, margin: 0 }}>
            <div className="panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h4 className="panel-title">Check CIBIL Score</h4>
              <button type="button" className="btn btn-xs btn-default" onClick={onCloseCibil}>Close</button>
            </div>
            <div className="panel-body">
              <div className="form-group">
                <label>Customer Name</label>
                <input className="form-control input-sm" value={cibilModal.name} onChange={(e) => cibilModal.setName(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Mobile No</label>
                <input className="form-control input-sm" maxLength={10} value={cibilModal.mobile} onChange={(e) => cibilModal.setMobile(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Inquiry Purpose</label>
                <select className="form-control input-sm" value={cibilModal.purpose} onChange={(e) => cibilModal.setPurpose(e.target.value)}>
                  <option value="00">Other (00)</option>
                  <option value="05">Personal Loan (05)</option>
                  <option value="11">Business Loan (11)</option>
                  <option value="13">Commercial Vehicle (13)</option>
                </select>
              </div>
              <button type="button" className="btn btn-info btn-sm" onClick={onRunCibil} disabled={cibilModal.busy}>
                {cibilModal.busy ? 'Checking...' : 'Fetch CIBIL Report'}
              </button>
              {cibilModal.result && (
                <div role="status" className="alert alert-info" style={{marginTop:12}}>{cibilModal.result}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {previewOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="panel panel-default" style={{ width: '100%', maxWidth: 880, maxHeight: '90vh', display: 'flex', flexDirection: 'column', margin: 0 }}>
            <div className="panel-heading nd-preview-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#0d0d0d', color: '#fff' }}>
              <h4 className="panel-title">Application Preview — {form.appNo} / {form.memberId}</h4>
              <div>
                {onEditPreview && (
                  <button type="button" className="btn btn-xs btn-warning" onClick={onEditPreview} style={{ marginRight: 6 }}>Edit Application</button>
                )}
                <button type="button" className="btn btn-xs btn-primary" onClick={() => window.print()} style={{ marginRight: 6 }}>Print</button>
                <button type="button" className="btn btn-xs btn-default" onClick={onClosePreview}>Close</button>
              </div>
            </div>
            <div className="panel-body" style={{ overflowY: 'auto', fontSize: 12 }}>
              <table className="table table-bordered table-condensed">
                <tbody>
                  <tr><th>Application / Form No</th><td>{form.appNo} / {form.formNo}</td><th>Member ID</th><td>{form.memberId}</td></tr>
                  <tr><th>Customer Name</th><td>{form.name}</td><th>Father</th><td>{form.fName}</td></tr>
                  <tr><th>Mobile / Alt Mobile</th><td>{form.mobile} / {form.altMobile}</td><th>Aadhaar / PAN</th><td>{form.adharNo} / {form.panNo}</td></tr>
                  <tr><th>Branch / FO</th><td>{form.branch} / {form.agentCode}</td><th>Reg Date</th><td>{form.regDate}</td></tr>
                  <tr><th>Present Address</th><td colSpan={3}>{form.presentAddress} ({form.presentPincode})</td></tr>
                  <tr><th>Permanent Address</th><td colSpan={3}>{form.permanentAddress} ({form.permanentPincode})</td></tr>
                  <tr><th>Guarantor</th><td>{form.nomName} ({form.relation}, Mob {form.guarMobile})</td><th>Business</th><td>{form.busNameEntity} ({form.busLegalStatus})</td></tr>
                  <tr><th>Loan Plan</th><td>{form.prodName} ({form.intrestMethod})</td><th>Loan Amount</th><td>Rs. {form.prodAmo} ({form.planMode})</td></tr>
                  <tr><th>Installments & EMI</th><td>{form.noOfInst} x Rs. {form.denomAmount}</td><th>Net Disbursement</th><td><strong>Rs. {form.disbursmentAmt}</strong></td></tr>
                  <tr><th>Bank Account</th><td colSpan={3}>{form.bankName} / {form.bankAccNo} / IFSC: {form.bankIfscCode}</td></tr>
                </tbody>
              </table>
              {familyMembers.length > 0 && <p><strong>Family Members:</strong> {familyMembers.map((f) => `${f.familyName || f.FamilyName} (${f.familyRelation || f.FamilyRelation})`).join(', ')}</p>}
              {guarantors.length > 0 && <p><strong>Guarantors Grid:</strong> {guarantors.map((g) => `${g.guranterName || g.GuranterName} (${g.guranterMobileNo || g.GuranterMobileNo})`).join(', ')}</p>}
              {yearlyIncomes.length > 0 && <p><strong>Yearly Financials:</strong> {yearlyIncomes.map((y) => `${y.yearly || y.Yearly}: Gross ${y.grossSales || y.GrossSales} / Net ${y.netSales || y.NetSales}`).join(' | ')}</p>}
              <p><strong>Uploaded Docs:</strong> {Object.entries(docs).filter(([, v]) => Boolean(v)).map(([k]) => k).join(', ') || 'None'}</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Step 6: AutoPay Mandate & Pre-Debit Notification panel matching Image 2 layout.
 * Installment Amount stays locked for Daily / Weekly / Monthly and becomes editable when As Presented is selected.
 */
export function Step6MandatePanel({
  form,
  mandateForm,
  setMandateForm,
  mandateContext,
  skipMandate,
  setSkipMandate,
  mandateBusy,
  busy,
  isAgainMode,
  isEditFlow,
  onCreateMandate,
  onUpdateMandateStatus,
  onSendPreDebit,
  onGetNotifStatus,
  onPrev,
  onPreview,
  onCopyLink,
}) {
  const sub = mandateContext?.subscription || null;
  const subStatusLower = String(sub?.Status || '').toLowerCase();
  const hasActiveMandate = Boolean(sub && !['completed', 'revoked', 'failed', 'expired'].includes(subStatusLower));
  const isMaxEmiEditable = mandateForm.installmentMode === 'as presented' && !hasActiveMandate && !skipMandate;
  const latestNotif = mandateContext?.latestNotification || null;
  const lockedEmiVal = Number(form.denomAmount || 0) > 0 ? Number(form.denomAmount).toFixed(2) : mandateForm.maxEmiAmount;
  const mandateIdDisplay = sub?.subscription_id || (skipMandate ? 'MANDATE SKIPPED' : '');
  const mandateStatusDisplay = sub?.Status
    ? String(sub.Status).toUpperCase()
    : (skipMandate ? 'SKIPPED' : '');

  return (
    <div className="nd-black-panel nd-registration-mandate">
      <style>{`
        .nd-registration-mandate .nd-mandate-readouts { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
        .nd-registration-mandate .nd-mandate-readouts input { margin-top:4px; }
        .nd-registration-mandate button { white-space:normal; }
        @media(max-width:520px) { .nd-registration-mandate .nd-mandate-readouts { grid-template-columns:1fr; } }
      `}</style>
      <div className="nd-black-panel-head">
        <span>UPI AutoPay Mandate Management</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 11, fontWeight: 600 }}>
          <span style={{ background: '#1e293b', border: '1px solid #475569', padding: '1px 7px', borderRadius: 2, color: '#93c5fd' }}>
            Loan ID: {mandateContext?.resolvedLoanId || form.loanId || (form.appNo ? `APP${form.appNo}` : 'AUTO')}
          </span>
          <span style={{ color: subStatusLower === 'live' ? '#86efac' : (skipMandate ? '#fde68a' : '#ddd') }}>
            {subStatusLower === 'live'
              ? 'MANDATE LIVE'
              : (sub?.Status ? `STATUS: ${String(sub.Status).toUpperCase()}` : (skipMandate ? 'MANDATE SKIPPED' : 'MANDATE PENDING'))}
          </span>
        </span>
      </div>
      <div className="nd-black-panel-body">
        {/* Row 1 matching Image 2 */}
        <div className="row">
          <div className="col-sm-3 form-group">
            <label className="nd-lbl">ENTER MAX EMI AMOUNT.</label>
            <input
              id="step6-max-emi"
              type="number"
              step="0.01"
              className="form-control"
              readOnly={!isMaxEmiEditable}
              title={isMaxEmiEditable ? 'Editable in As Presented mode' : 'Locked to Loan Installment Amount'}
              value={mandateForm.maxEmiAmount}
              onChange={(e) => setMandateForm((p) => ({ ...p, maxEmiAmount: e.target.value }))}
            />
          </div>
          <div className="col-sm-3 form-group">
            <label className="nd-lbl">ENTER START DATE (DDMMYYYY).</label>
            <input
              id="step6-start-date"
              className="form-control"
              maxLength={8}
              placeholder="ddMMyyyy"
              readOnly={hasActiveMandate || skipMandate}
              value={mandateForm.startDate}
              onChange={(e) => setMandateForm((p) => ({ ...p, startDate: e.target.value.replace(/\D/g, '').slice(0, 8) }))}
            />
          </div>
          <div className="col-sm-3 form-group">
            <label className="nd-lbl">ENTER END DATE (DDMMYYYY).</label>
            <input
              id="step6-end-date"
              className="form-control"
              maxLength={8}
              placeholder="ddMMyyyy"
              readOnly={hasActiveMandate || skipMandate}
              value={mandateForm.endDate}
              onChange={(e) => setMandateForm((p) => ({ ...p, endDate: e.target.value.replace(/\D/g, '').slice(0, 8) }))}
            />
          </div>
          <div className="col-sm-3 form-group">
            <label className="nd-lbl">FREQUENCY</label>
            <select
              id="step6-installment-mode"
              className="form-control"
              disabled={hasActiveMandate || mandateBusy || skipMandate}
              value={mandateForm.installmentMode || 'selected'}
              onChange={(e) => {
                const mode = e.target.value;
                setMandateForm((p) => ({
                  ...p,
                  installmentMode: mode,
                  maxEmiAmount: mode !== 'as presented' ? lockedEmiVal : p.maxEmiAmount,
                }));
              }}
            >
              <option value="selected">As Selected Frequency</option>
              <option value="as presented">as presented</option>
            </select>
          </div>
        </div>

        {/* Row 2 matching Image 2: Left Create/Update buttons + Skip Mandate | Right MANDATES STATUS dual boxes */}
        <div className="row" style={{ alignItems: 'flex-end', marginTop: 4 }}>
          <div className="col-sm-6 form-group">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 18 }}>
              <button
                type="button"
                id="btn-step6-create-mandate"
                className="btn btn-success"
                disabled={mandateBusy || hasActiveMandate || skipMandate}
                onClick={onCreateMandate}
              >
                {mandateBusy ? 'Processing...' : 'Create AutoPay Mandate'}
              </button>
              <button
                type="button"
                id="btn-step6-update-mandate-status"
                className="btn btn-primary"
                disabled={mandateBusy || !sub?.subscription_id}
                onClick={onUpdateMandateStatus}
              >
                Update Mandate Status
              </button>

            </div>
            {sub?.shortLink && (
              <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <a href={sub.shortLink} target="_blank" rel="noreferrer" className="btn btn-info btn-xs">
                  Pay Now / Customer UPI Authorization Link
                </a>
                <button
                  type="button"
                  className="btn btn-default btn-xs"
                  onClick={() => onCopyLink(sub.shortLink)}
                >
                  Copy Link
                </button>
              </div>
            )}
          </div>
          <div className="col-sm-6 form-group">
            <div className="nd-mandate-readouts">
              <label htmlFor="step6-mandate-status-box">Mandate Status
                <input id="step6-mandate-status-box" className="form-control" readOnly value={mandateStatusDisplay} />
              </label>
              <label htmlFor="step6-mandate-id-box">Mandate ID
                <input id="step6-mandate-id-box" className="form-control" readOnly value={mandateIdDisplay} />
              </label>
            </div>
            {sub?.umn && (
              <div style={{ fontSize: 11, marginTop: 4, color: '#15803d', fontWeight: 600 }}>
                LIVE UMN: {sub.umn}
              </div>
            )}
          </div>
        </div>

        {/* Row 3 matching Image 2: Pre-Debit Notification */}
        <div className="row" style={{ marginTop: 6 }}>
          <div className="col-sm-3 form-group">
            <label className="nd-lbl">ENTER EMI AMOUNT.</label>
            <input
              id="step6-notif-emi"
              type="number"
              step="0.01"
              className="form-control"
              disabled={skipMandate}
              value={mandateForm.notifEmiAmount}
              onChange={(e) => setMandateForm((p) => ({ ...p, notifEmiAmount: e.target.value }))}
            />
          </div>
          <div className="col-sm-2 form-group">
            <label className="nd-lbl">ENTER SEQUENCE NO.</label>
            <input
              id="step6-seq-no"
              type="number"
              min="2"
              className="form-control"
              disabled={skipMandate}
              value={mandateForm.sequenceNumber}
              onChange={(e) => setMandateForm((p) => ({ ...p, sequenceNumber: e.target.value }))}
            />
          </div>
          <div className="col-sm-3 form-group">
            <label className="nd-lbl">EXECUTE PAYMENT DATE.</label>
            <input
              id="step6-exec-date"
              className="form-control"
              disabled={skipMandate}
              placeholder="dd-MMM-yyyy"
              value={mandateForm.executePaymentDate}
              onChange={(e) => setMandateForm((p) => ({ ...p, executePaymentDate: e.target.value }))}
            />
          </div>
          <div className="col-sm-4 form-group" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 22 }}>
            <button
              type="button"
              id="btn-step6-predebit-notif"
              className="btn btn-primary btn-sm"
              disabled={mandateBusy || !sub?.subscription_id || skipMandate}
              onClick={onSendPreDebit}
            >
              Pre Debit Notification
            </button>
            <button
              type="button"
              id="btn-step6-notif-status"
              className="btn btn-info"
              disabled={mandateBusy || !sub?.subscription_id}
              onClick={onGetNotifStatus}
            >
              Get Notification Status
            </button>
            <button type="button" id="chk-step6-skip-mandate" className="btn btn-warning"
              aria-pressed={skipMandate} disabled={busy || mandateBusy || hasActiveMandate}
              onClick={() => setSkipMandate(!skipMandate)}>
              {skipMandate ? 'Enable Mandate' : 'Skip Mandate'}
            </button>
          </div>
        </div>

        {latestNotif && (
          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: 2,
              padding: '8px 12px',
              marginTop: 4,
              fontSize: 12,
              color: '#1e293b',
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <span><strong>Latest Pre-Debit Notification:</strong> Seq #{latestNotif.sequenceNumber} · Rs. {(Number(latestNotif.amount || 0) / 100).toFixed(2)} · Exec: {latestNotif.executionDate}</span>
            <span>
              <strong>Status:</strong>{' '}
              <span style={{ fontWeight: 700, color: String(latestNotif.status || '').toLowerCase() === 'success' ? '#15803d' : (String(latestNotif.status || '').toLowerCase() === 'failed' ? '#b91c1c' : '#b45309') }}>
                {String(latestNotif.status || '').toUpperCase()}
              </span>
              {displayMessage(latestNotif.Remark) ? ` (${displayMessage(latestNotif.Remark)})` : ''}
            </span>
          </div>
        )}

        <div className="nd-nav-footer">
          {!isAgainMode && (
            <button type="button" className="btn nd-btn-danger" onClick={onPrev}>Previous</button>
          )}
          <button type="button" className="btn btn-info btn-sm" onClick={onPreview}>Preview</button>
          <button type="submit" id="btn-step6-final-submit" className="btn btn-primary btn-sm" disabled={busy || mandateBusy}>
            {busy ? 'Submitting...' : isEditFlow ? 'Update Application' : 'Final Submit'}
          </button>
        </div>
      </div>
    </div>
  );
}
