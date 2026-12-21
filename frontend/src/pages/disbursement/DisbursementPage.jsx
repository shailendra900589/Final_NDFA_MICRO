import DisbursementMandateCard from './DisbursementMandateCard';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser } from '../../utils/branchAccess';
import { addCalendarDaysToIso, addCalendarMonthsToIso, istToday } from '../../utils/dateIst';
import { toDocUrl } from '../../utils/routes';
import { isoToDdMmmYyyyDash } from '../members/memberRegistrationHelpers';
import { LEGACY_REG_CSS, SearchableSelect } from '../members/MemberWizardComponents';
import { getLiveClockUpper } from '../reports/MandatesReportPage';
import StatusAlert from '../../components/StatusAlert';

const DISB_CSS = `
  ${LEGACY_REG_CSS}
  .nd-disb-bar {
    background: #fff;
    border: 1px solid #d5d8dc;
    border-radius: 2px;
    padding: 10px 14px;
    margin-bottom: 14px;
    box-shadow: 0 1px 2px rgba(0,0,0,0.03);
  }
  .nd-disb-branch-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .nd-disb-branch-lbl {
    font-size: 11px;
    font-weight: 700;
    color: #333;
    text-transform: uppercase;
    white-space: nowrap;
    margin: 0;
  }
  .nd-disb-branch-ctrl {
    flex: 1 1 auto;
    min-width: 0;
  }
  .nd-disb-branch-ctrl .nd-s2-trigger {
    height: 32px;
    padding: 4px 26px 4px 10px;
    font-size: 12px;
    font-weight: 600;
    border: 1px solid #d97742;
    border-radius: 2px;
  }
  .nd-disb-grid-table thead th {
    background: #DE3E07;
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    padding: 7px 8px;
    border: 1px solid #c43605;
    white-space: nowrap;
  }
  .nd-disb-grid-table tbody td {
    font-size: 11.5px;
    font-weight: 600;
    color: #2b4a7c;
    padding: 6px 8px;
    border: 1px solid #e2e5e9;
    vertical-align: middle;
  }
  .nd-disb-grid-table tbody tr:nth-child(odd) { background: #ffffff; }
  .nd-disb-grid-table tbody tr:nth-child(even) { background: #fafafa; }
  .nd-disb-grid-table tbody tr:hover { background: #f2f6fc; }
  .nd-disb-form-head {
    background: #0d0d0d;
    color: #ffffff;
    padding: 8px 14px;
    font-weight: 700;
    font-size: 12.5px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .nd-disb-form-head label {
    color: #ffffff !important;
  }
  .nd-disb-form-body {
    padding: 14px 16px 10px 16px;
  }
  .nd-disb-lbl-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 4px;
  }
  .nd-disb-lbl {
    font-size: 10.5px;
    font-weight: 700;
    color: #333;
    text-transform: uppercase;
    margin: 0;
  }
  .nd-disb-req { color: #d90000; }
  .nd-disb-ctrl {
    height: 32px !important;
    padding: 4px 10px !important;
    font-size: 12px !important;
    font-weight: 600;
    border: 1px solid #d5d8dc !important;
    border-radius: 2px !important;
    color: #222 !important;
    background: #fff !important;
    box-shadow: none !important;
  }
  .nd-disb-ctrl[readonly],
  .nd-disb-ctrl:disabled {
    background: #e9eaec !important;
    color: #222 !important;
    cursor: not-allowed;
  }
  .nd-disb-s2-wrap .nd-s2-trigger {
    height: 32px;
    padding: 4px 26px 4px 10px;
    font-size: 12px;
    font-weight: 600;
    border: 1px solid #d5d8dc;
    border-radius: 2px;
    color: #222;
  }
  .nd-prev-loan-table thead th {
    background: #DE3E07;
    color: #ffffff;
    font-size: 10.5px;
    font-weight: 700;
    padding: 5px 7px;
    border: 1px solid #c43605;
  }
  .nd-prev-loan-table tbody td {
    font-size: 11.5px;
    padding: 5px 7px;
    color: #2b4a7c;
  }
`;

function docBadge(val) {
  const n = Number(val || 0);
  if (n === 1) return <span className="label label-success">Approved</span>;
  if (n === 2) return <span className="label label-danger">Rejected</span>;
  if (n === 3) return <span className="label label-warning">Review</span>;
  return <span className="label label-default">Pending</span>;
}

function fmtAppNo(appNo) {
  const s = String(appNo || '').trim();
  if (!s) return '';
  return s.toUpperCase().startsWith('APP') ? s.toUpperCase() : `APP${s}`;
}

function fmt2(v) {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

const PLAN_MODES = ['Daily', 'Weekly', 'Monthly', 'Semi-Monthly', 'Biweekly'];
const BOUNCE_TYPES = ['Flat', 'Percent'];
function normOption(val, list, fallback) {
  const lower = String(val || '').trim().toLowerCase();
  return list.find((x) => x.toLowerCase() === lower) || fallback;
}

function parseToIsoDate(val, fallbackIso) {
  if (!val) return fallbackIso;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const months = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
  const m = s.match(/^(\d{1,2})[-/]([A-Za-z]{3})[-/](\d{4})$/);
  if (m && months[m[2].toLowerCase()]) return `${m[3]}-${months[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`;
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return fallbackIso;
}

function defaultLoanStartDate(disbIso, planMode) {
  const m = String(planMode || '').toLowerCase();
  if (m === 'monthly') return addCalendarMonthsToIso(disbIso, 1);
  if (m === 'weekly') return addCalendarDaysToIso(disbIso, 7);
  if (m === 'biweekly') return addCalendarDaysToIso(disbIso, 14);
  if (m === 'semi-monthly') return addCalendarDaysToIso(disbIso, 15);
  if (m === 'daily') return addCalendarDaysToIso(disbIso, 1);
  return disbIso;
}

export default function DisbursementPage({ mode = 'disburse' }) {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const qBranchId = searchParams.get('branchId') || '';
  const qAppNo = searchParams.get('appNo') || '';

  const [clock, setClock] = useState(getLiveClockUpper);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [stage, setStage] = useState('approved');
  const [reasons, setReasons] = useState([]);
  const [backDatePerm, setBackDatePerm] = useState({ backDays: 0, backDateBranchIds: [] });
  const [rows, setRows] = useState([]);
  const [collectors, setCollectors] = useState([]);
  const [bankGroups, setBankGroups] = useState([]);
  const [heads, setHeads] = useState([]);
  const [accountBalance, setAccountBalance] = useState('');
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(null);
  const [originals, setOriginals] = useState(null);
  const [overrides, setOverrides] = useState({});
  const [showDocs, setShowDocs] = useState(false);
  const [docRemarks, setDocRemarks] = useState({});
  const [rejectReason, setRejectReason] = useState('');
  const [status, setStatus] = useState(() => (
    location.state?.flashMessage
      ? { type: 'success', message: location.state.flashMessage }
      : { type: '', message: '' }
  ));
  const [busy, setBusy] = useState(false);
  const calcSeqRef = useRef(0);

  useEffect(() => {
    const id = setInterval(() => setClock(getLiveClockUpper()), 30000);
    return () => clearInterval(id);
  }, []);

  async function loadQueue(bId = branchId, targetApp = '', targetStage = stage) {
    const reqStage = mode === 'request' ? 'approved' : targetStage;
    const reqBranch = bId && bId !== 'All' ? bId : '';
    const res = await apiFetch(
      `/api/disbursement/queue?branchId=${encodeURIComponent(reqBranch)}&mode=${encodeURIComponent(mode)}&stage=${encodeURIComponent(reqStage)}&single=1`
    );
    setBranches(res.branches || []);
    setReasons(res.reasons || []);
    if (res.backDatePermission) setBackDatePerm(res.backDatePermission);
    const list = res.rows || [];
    setRows(list);
    setCollectors(res.collectors || []);
    setBankGroups(res.bankGroups || []);
    if ((!bId || bId === 'All') && res.selectedBranchId && res.selectedBranchId !== 'All') {
      setBranchId(String(res.selectedBranchId));
    } else if (bId && bId !== 'All') {
      setBranchId(String(bId));
    } else if (res.branches?.[0]?.Branch_ID) {
      setBranchId(String(res.branches[0].Branch_ID));
    }

    if (targetApp) {
      const hit = list.find((r) => String(r.appNo) === String(targetApp));
      if (hit) {
        await loadMemberDetail(hit);
      } else {
        const directDet = await loadMemberDetail({ appNo: targetApp });
        if (directDet && String(directDet.mem_status || 'Pending') === 'Pending' && reqStage === 'approved') {
          setStage('pending');
          const pRes = await apiFetch(
            `/api/disbursement/queue?branchId=${encodeURIComponent(reqBranch)}&mode=${encodeURIComponent(mode)}&stage=pending&single=1`
          );
          setRows(pRes.rows || []);
        }
      }
    }
  }

  useEffect(() => {
    const initBranch = qBranchId && qBranchId !== 'All' ? qBranchId : '';
    const initStage = searchParams.get('fromReg') === '1' ? 'pending' : 'approved';
    setStage(mode === 'request' ? 'approved' : initStage);
    setDetail(null);
    setForm(null);
    if (initBranch) setBranchId(initBranch);
    loadQueue(initBranch, qAppNo, mode === 'request' ? 'approved' : initStage).catch((err) =>
      setStatus({ type: 'danger', message: err.message })
    );
  }, [mode, user, qBranchId, qAppNo]);

  async function loadMemberDetail(row) {
    const res = await apiFetch(`/api/disbursement/member/${encodeURIComponent(row.appNo)}`);
    const d = res.detail;
    if (!d) return null;
    const todayIso = istToday();
    const gstInit = Number(d.GSTAmount || 0) > 0 ? d.GSTAmount : (d.FormFee || 0);
    const bounceInit = Number(d.LateFeeAmount || 0) > 0 ? d.LateFeeAmount : (d.BounceRate || 0);
    const denomInit = fmt2(d.deno || d.DenomAmount || 0);
    const intInit = fmt2(d.InterestAmt || 0);
    const collInit = fmt2(d.Collectioncharge || 0);
    const prodInit = fmt2(d.Prod_Amo || 0);
    const roundInit = Number(d.RoundOffAmount || 0) > 0 ? fmt2(d.RoundOffAmount) : '';

    const normMode = normOption(d.PlanMode, PLAN_MODES, 'Daily');
    const normBounce = normOption(d.LateFeeType, BOUNCE_TYPES, 'Flat');
    const origState = {
      prodAmo: prodInit,
      planMode: normMode,
      noOfIns: d.Prod_Name === 'Fixi Loan' ? '0' : String(d.NoOfInst || '12'),
      procFees: fmt2(d.procesfee || 0),
      docCharge: fmt2(d.Documentcharge || 0),
      gstAmount: fmt2(gstInit),
      bounceType: normBounce,
      bounceCharge: fmt2(bounceInit),
      collectionCharge: collInit,
      interestAmt: intInit,
      denomAmount: denomInit,
      disbursmentAmt: fmt2(d.DisbursmentAmt || 0),
      originalEMI: Number(d.OriginalEMI || 0) > 0 ? fmt2(d.OriginalEMI) : denomInit,
      originalInterest: Number(d.OriginalInterest || 0) > 0 ? fmt2(d.OriginalInterest) : intInit,
      originalNoOfInstallments: Number(d.OriginalNoOfInstallments || 0) > 0 ? Number(d.OriginalNoOfInstallments) : Number(d.NoOfInst || 1),
      originalTotalReturn: Number(d.OriginalTotalReturn || 0) > 0
        ? fmt2(d.OriginalTotalReturn)
        : fmt2(Number(d.Prod_Amo || 0) + Number(d.InterestAmt || 0) + Number(d.Collectioncharge || 0)),
    };

    setDetail(d);
    if (d.backDatePermission) setBackDatePerm(d.backDatePermission);
    setOriginals(origState);
    setOverrides({});
    setShowDocs(false);
    setHeads([]);
    setAccountBalance('');
    const remMap = {};
    (d.docFields || []).forEach((f) => { remMap[f.key] = f.remark || ''; });
    setDocRemarks(remMap);
    setRejectReason('');

    setForm({
      memberId: d.Member_Id,
      appNo: d.appNo,
      productId: d.ProductId,
      prodName: d.Prod_Name,
      intrestMethod: d.IntrestMethod || 'Flat',
      planMode: origState.planMode,
      prodAmo: origState.prodAmo,
      interestAmt: origState.interestAmt,
      denomAmount: origState.denomAmount,
      disbursmentAmt: origState.disbursmentAmt,
      noOfIns: origState.noOfIns,
      rateOfInt: fmt2(d.ROI || 0),
      collectionCharge: origState.collectionCharge,
      procFees: origState.procFees,
      docCharge: origState.docCharge,
      gstAmount: origState.gstAmount,
      insuranceFee: fmt2(d.insurancefee || 0),
      legalCharge: fmt2(d.Legalcharge || 0),
      bounceType: origState.bounceType,
      bounceCharge: origState.bounceCharge,
      roundOffAmount: roundInit,
      backDateEntry: false,
      feesOverridden: false,
      collectorId: String(d.Collector || d.Agent_Code || ''),
      disbDate: todayIso,
      loanStartDate: parseToIsoDate(d.LoanStartDate, defaultLoanStartDate(todayIso, origState.planMode)),
      accountGroupCode: '',
      paymentModeName: '',
      accountHeadCode: '',
      accountHeadName: '',
      utrDetails: '',
    });
    return d;
  }

  useEffect(() => {
    if (!form?.accountGroupCode || form.accountGroupCode === '0' || !detail) {
      setHeads([]);
      setAccountBalance('');
      return;
    }
    apiFetch(`/api/members/account-heads?groupCode=${encodeURIComponent(form.accountGroupCode)}&branchId=${encodeURIComponent(detail.Branch_ID || '')}`)
      .then((res) => {
        setHeads(res.rows || []);
      })
      .catch(() => {
        setHeads([]);
      });
  }, [form?.accountGroupCode, detail?.Branch_ID, detail?.appNo]);

  async function handleAccountHeadChange(code) {
    const h = heads.find((x) => String(x.account_code) === String(code));
    setForm((prev) => (prev ? { ...prev, accountHeadCode: code || '', accountHeadName: h?.account_name || '' } : prev));
    if (!code || code === '0' || !detail?.Branch_ID) {
      setAccountBalance('');
      return;
    }
    try {
      const balRes = await apiFetch(
        `/api/disbursement/account-balance?branchId=${encodeURIComponent(detail.Branch_ID)}&accountCode=${encodeURIComponent(code)}`
      );
      setAccountBalance(String(balRes.balance ?? '0.00'));
    } catch {
      setAccountBalance('0.00');
    }
  }

  function applyFeeOnlyDisbursement(nextForm, nextOverrides = overrides) {
    if (originals && !nextOverrides.prodAmo && !nextOverrides.planMode) {
      const origFeeSum = Number(originals.procFees || 0) + Number(originals.docCharge || 0) + Number(originals.gstAmount || 0);
      const nextFeeSum = Number(nextForm.procFees || 0) + Number(nextForm.docCharge || 0) + Number(nextForm.gstAmount || 0);
      const net = Number(originals.disbursmentAmt || 0) - (nextFeeSum - origFeeSum);
      const anyFeeOverride = Boolean(nextOverrides.procFees || nextOverrides.docCharge || nextOverrides.gstAmount || nextOverrides.bounceType || nextOverrides.bounceCharge || nextForm.roundOffAmount);
      setForm({ ...nextForm, feesOverridden: anyFeeOverride, disbursmentAmt: fmt2(net) });
      return;
    }
    const net = Number(nextForm.prodAmo || 0) - (
      Number(nextForm.procFees || 0) +
      Number(nextForm.docCharge || 0) +
      Number(nextForm.gstAmount || 0) +
      Number(nextForm.insuranceFee || 0) +
      Number(nextForm.legalCharge || 0)
    );
    setForm({ ...nextForm, feesOverridden: true, disbursmentAmt: fmt2(net) });
  }

  async function recalculateFromPlan(nextForm, nextOverrides = overrides, { clearRoundOff = true } = {}) {
    const seq = ++calcSeqRef.current;
    try {
      const res = await apiFetch('/api/members/calculate-loan', {
        method: 'POST',
        body: JSON.stringify({
          loanAmount: nextForm.prodAmo || 0,
          intrestMethod: nextForm.intrestMethod || 'Flat',
          insMode: nextForm.planMode || 'Daily',
          timePeriod: nextForm.noOfIns || 0,
          tpDuration: nextForm.planMode || 'Daily',
          rateOfInt: nextForm.rateOfInt || 0,
          procRate: detail?.ProcRate || 0,
          docRate: detail?.DocRate || 0,
          gstRate: detail?.GSTRate || 0,
          collectionPer: detail?.CollectPer || 0,
          annualIntRate: detail?.IntrestRate ?? null,
          insuranceAmt: nextForm.insuranceFee || 0,
          legalCharge: nextForm.legalCharge || 0,
          procFeeOverride: nextOverrides.procFees ? nextForm.procFees : null,
          docChargeOverride: nextOverrides.docCharge ? nextForm.docCharge : null,
          gstOverride: nextOverrides.gstAmount ? nextForm.gstAmount : null,
        }),
      });
      if (seq !== calcSeqRef.current || !res?.summary) return;
      const s = res.summary;
      setOriginals((prev) => (prev ? {
        ...prev,
        originalEMI: s.originalEMI || s.denomAmount,
        originalInterest: s.originalInterest || s.interestAmt,
        originalNoOfInstallments: Number(s.originalNoOfInstallments || s.noOfIns || nextForm.noOfIns || 1),
        originalTotalReturn: s.originalTotalReturn || s.totalReturn,
      } : prev));
      setForm((prev) => (prev ? {
        ...prev,
        ...nextForm,
        procFees: nextOverrides.procFees ? prev.procFees : s.processFee,
        docCharge: nextOverrides.docCharge ? prev.docCharge : s.documentationCharge,
        gstAmount: nextOverrides.gstAmount ? prev.gstAmount : s.gstAmount,
        disbursmentAmt: s.disbursementAmt,
        interestAmt: s.interestAmt,
        collectionCharge: s.collectionCharge,
        denomAmount: s.denomAmount,
        noOfIns: String(s.noOfIns || nextForm.noOfIns),
        roundOffAmount: clearRoundOff ? '' : prev.roundOffAmount,
        feesOverridden: true,
      } : prev));
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  function handleCheckboxToggle(fieldKey, checked) {
    if (!form || !originals) return;
    const nextOverrides = { ...overrides, [fieldKey]: checked };
    setOverrides(nextOverrides);
    const nextForm = { ...form, roundOffAmount: '' };

    if (!checked) {
      if (fieldKey === 'procFees') {
        nextForm.procFees = originals.procFees;
        applyFeeOnlyDisbursement(nextForm, nextOverrides);
        return;
      }
      if (fieldKey === 'docCharge') {
        nextForm.docCharge = originals.docCharge;
        applyFeeOnlyDisbursement(nextForm, nextOverrides);
        return;
      }
      if (fieldKey === 'gstAmount') {
        nextForm.gstAmount = originals.gstAmount;
        applyFeeOnlyDisbursement(nextForm, nextOverrides);
        return;
      }
      if (fieldKey === 'bounceType') {
        nextForm.bounceType = originals.bounceType;
        nextForm.bounceCharge = computeBounceAmount(originals.bounceType, nextForm.denomAmount, detail?.productMaster, originals.bounceCharge);
        setForm({ ...nextForm, feesOverridden: true });
        return;
      }
      if (fieldKey === 'bounceCharge') {
        nextForm.bounceCharge = originals.bounceCharge;
        setForm({ ...nextForm, feesOverridden: true });
        return;
      }
      if (fieldKey === 'prodAmo') {
        nextForm.prodAmo = originals.prodAmo;
        setForm(nextForm);
        recalculateFromPlan(nextForm, nextOverrides);
        return;
      }
      if (fieldKey === 'planMode') {
        nextForm.planMode = originals.planMode;
        nextForm.noOfIns = originals.noOfIns;
        nextForm.loanStartDate = defaultLoanStartDate(nextForm.disbDate, originals.planMode);
        setForm(nextForm);
        recalculateFromPlan(nextForm, nextOverrides);
        return;
      }
    }
    setForm(nextForm);
  }

  function computeBounceAmount(typeVal, denomAmt, prodMaster, fallbackVal) {
    const t = String(typeVal || '').toLowerCase();
    if (!prodMaster) return t ? fallbackVal : '0.00';
    if (t === 'flat') {
      return Number(denomAmt || 0) <= 500
        ? fmt2(prodMaster.LessThan500LateFees || fallbackVal)
        : fmt2(prodMaster.MoreThan500LateFees || fallbackVal);
    }
    if (t === 'percent') {
      return fmt2(Number(denomAmt || 0) * Number(prodMaster.LateFeesPer || 0) * 0.01);
    }
    return '';
  }

  function handleRoundOffCommit(rawVal) {
    if (!form || !originals) return;
    const origEmi = Number(originals.originalEMI || form.denomAmount || 0);
    const origInt = Number(originals.originalInterest || form.interestAmt || 0);
    const origInst = Number(originals.originalNoOfInstallments || form.noOfIns || 1);
    const trimmed = String(rawVal || '').trim();
    const parsed = Number(trimmed);

    if (!trimmed || !Number.isFinite(parsed) || parsed === 0) {
      setForm({
        ...form,
        roundOffAmount: '',
        denomAmount: fmt2(origEmi),
        interestAmt: fmt2(origInt),
        noOfIns: String(origInst),
      });
      return;
    }
    if (parsed < origEmi) {
      setStatus({ type: 'warning', message: `Round-off EMI cannot be less than calculated EMI ${fmt2(origEmi)}` });
      setForm({
        ...form,
        roundOffAmount: fmt2(origEmi),
        denomAmount: fmt2(origEmi),
        interestAmt: fmt2(origInt),
      });
      return;
    }
    const diff = parsed - origEmi;
    const newInt = origInt + diff * origInst;
    setForm({
      ...form,
      feesOverridden: true,
      roundOffAmount: fmt2(parsed),
      denomAmount: fmt2(parsed),
      interestAmt: fmt2(newInt),
    });
  }

  async function handleDocAction(fieldKey, action) {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/docs/action', {
        method: 'POST',
        body: JSON.stringify({
          memberId: detail.Member_Id,
          appNo: detail.appNo,
          fieldKey,
          action,
          remark: docRemarks[fieldKey] || '',
        }),
      });
      setStatus({ type: 'success', message: `${fieldKey}: marked ${res.label}` });
      const refreshed = await apiFetch(`/api/disbursement/member/${encodeURIComponent(detail.appNo)}`);
      if (refreshed.detail) setDetail(refreshed.detail);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveVerification() {
    if (!detail || !form) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/approvals/final', {
        method: 'POST',
        body: JSON.stringify({
          memberId: form.memberId,
          appNo: form.appNo,
          prodAmo: form.prodAmo,
          noOfInst: form.noOfIns,
          denomAmount: form.denomAmount,
          interestAmt: form.interestAmt,
          planMode: form.planMode,
          bankAccNo: detail.BankaccNo || '',
          bankAccName: detail.BankaccName || detail.Name || '',
          bankName: detail.BankName || '',
          bankBranch: detail.BankBranch || '',
          bankIfscCode: detail.BankIfscCode || '',
          accountType: detail.AccountType || 'SAVING',
          authenticationMode: detail.AuthenticationMode || 'NETBANKING',
          bankCodeApi: detail.BankCodeApi || '',
          collectorId: form.collectorId,
          loanStartDate: form.loanStartDate,
          legalCharge: form.legalCharge,
          gstAmount: form.gstAmount,
          documentCharge: form.docCharge,
          processFee: form.procFees,
          collectionCharge: form.collectionCharge,
          insuranceFee: form.insuranceFee,
          disbursmentAmt: form.disbursmentAmt,
          oldDisbursmentAmt: detail.DisbursmentAmt,
        }),
      });
      setStatus({ type: 'success', message: `${res.message} Ready for Disbursement below.` });
      setStage('approved');
      await loadQueue(branchId, form.appNo, 'approved');
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDisapproveVerification() {
    if (!detail) return;
    if (!window.confirm(`Disapprove application #${detail.appNo} (${detail.Name})?`)) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/members/approvals/pending', {
        method: 'POST',
        body: JSON.stringify({
          items: [{ memberId: detail.Member_Id, appNo: detail.appNo }],
          decision: 'disapprove',
          reason: rejectReason,
          date: istToday(),
        }),
      });
      setStatus({ type: 'info', message: res.message });
      setDetail(null);
      setForm(null);
      await loadQueue(branchId, '', stage);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDisburse(e) {
    e.preventDefault();
    if (!form) return;
    let submitForm = form;
    if (String(form.roundOffAmount || '').trim() && originals) {
      const origEmi = Number(originals.originalEMI || form.denomAmount || 0);
      const origInt = Number(originals.originalInterest || form.interestAmt || 0);
      const origInst = Number(originals.originalNoOfInstallments || form.noOfIns || 1);
      const parsedRo = Number(String(form.roundOffAmount).trim());
      if (!Number.isFinite(parsedRo) || parsedRo < origEmi) {
        setStatus({ type: 'warning', message: `Round-off EMI cannot be less than calculated EMI ${fmt2(origEmi)}` });
        return;
      }
      submitForm = {
        ...form,
        feesOverridden: true,
        roundOffAmount: fmt2(parsedRo),
        denomAmount: fmt2(parsedRo),
        interestAmt: fmt2(origInt + (parsedRo - origEmi) * origInst),
      };
    }
    if (!submitForm.collectorId || submitForm.collectorId === '0') {
      setStatus({ type: 'danger', message: '* Please select Collector.' });
      return;
    }
    if (!form.loanStartDate) {
      setStatus({ type: 'danger', message: '* Please select Loan Start Date.' });
      return;
    }
    if (mode !== 'request' && String(detail?.mem_status || '').trim().toUpperCase() !== 'DISAPPROVED') {
      if (!form.accountGroupCode || form.accountGroupCode === '0') {
        setStatus({ type: 'danger', message: '* Please select Account Group.' });
        return;
      }
      if (!form.accountHeadCode || form.accountHeadCode === '0') {
        setStatus({ type: 'danger', message: '* Please select Account Head.' });
        return;
      }
      if (accountBalance !== '' && Number(accountBalance) < Number(form.prodAmo || 0)) {
        setStatus({
          type: 'danger',
          message: `Insufficient balance in selected account (Available: ${fmt2(accountBalance)}, Product Amount: ${fmt2(form.prodAmo)}).`,
        });
        return;
      }
    }

    setBusy(true);
    try {
      const endpoint = mode === 'request' ? '/api/disbursement/request' : '/api/disbursement/submit';
      const payload = mode === 'request' ? { memberId: submitForm.memberId, appNo: submitForm.appNo } : submitForm;
      const res = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      setStatus({
        type: 'success',
        message: `${res.message}${res.voucherNo ? ` (Voucher #${res.voucherNo}, ${res.scheduleCount} EMIs created)` : ''}`,
      });
      setDetail(null);
      setForm(null);
      await loadQueue(branchId, '', stage);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  const branchOptions = useMemo(() => branches.map((b) => ({
    value: String(b.Branch_ID),
    label: String(b.Branch || '').toUpperCase(),
  })), [branches]);

  const collectorOptions = useMemo(() => [
    { value: '', label: 'Select' },
    ...collectors.map((c) => ({
      value: String(c.FO_ID),
      label: String(c.Name || c.FO_ID_Name || '').toUpperCase(),
    })),
  ], [collectors]);

  const accountGroupOptions = useMemo(() => [
    { value: '', label: 'Select' },
    ...bankGroups.map((g) => ({
      value: String(g.group_code),
      label: String(g.group_name || ''),
    })),
  ], [bankGroups]);

  const accountHeadOptions = useMemo(() => [
    { value: '', label: 'Select' },
    ...heads.map((h) => ({
      value: String(h.account_code),
      label: String(h.account_name || ''),
    })),
  ], [heads]);

  const isApprovedApp = String(detail?.mem_status || '').trim().toUpperCase() !== 'DISAPPROVED';
  const totalIntAndColl = fmt2(Number(form?.interestAmt || 0) + Number(form?.collectionCharge || 0));

  return (
    <div className="nd-reg-page">
      <style>{DISB_CSS}</style>

      {/* Top Page Title + Live Clock */}
      <div className="nd-reg-topbar" style={{ marginBottom: 8 }}>
        <h3 className="nd-reg-heading">
          {mode === 'request' ? 'DISBURSEMENT REQUEST' : 'DISBURSEMENT'}
        </h3>
        <span style={{ fontSize: 11.5, color: '#555', fontWeight: 500 }}>{clock}</span>
      </div>

      <StatusAlert type={status.type} message={status.message} onClose={() => setStatus({ type: '', message: '' })} />

      {!detail || !form ? (
        <>
          {/* Branch Selector Card (Screenshot 1) */}
          <div className="nd-disb-bar">
            <div className="nd-disb-branch-row">
              <label className="nd-disb-branch-lbl">BRANCH :</label>
              <div className="nd-disb-branch-ctrl">
                <SearchableSelect
                  value={branchId}
                  options={branchOptions}
                  placeholder="Select Branch"
                  onChange={(val) => {
                    const nextB = val || branches[0]?.Branch_ID || '';
                    setBranchId(nextB);
                    loadQueue(nextB, '', stage).catch((e) => setStatus({ type: 'danger', message: e.message }));
                  }}
                />
              </div>
            </div>
          </div>

          {/* Customer Details Queue Card (Screenshot 1) */}
          <div className="nd-black-panel">
            <div className="nd-black-panel-head">
              <span>Customer Details</span>
            </div>
            <div className="table-responsive">
              <table className="table table-bordered table-condensed nd-disb-grid-table" style={{ marginBottom: 0 }}>
                <thead>
                  <tr>
                    <th>CUSTOMER CODE</th>
                    <th>APPLICATION NO</th>
                    <th>BRANCH</th>
                    <th>NAME</th>
                    <th>EMPLOYEE</th>
                    <th style={{ textAlign: 'right' }}>PRODUCT AMOUNT</th>
                    <th>REQUEST STATUS</th>
                    <th>DISBURSEMENT</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const rowApproved = String(r.mem_status || '').trim().toUpperCase() !== 'DISAPPROVED';
                    const dispReq = String(r.DisbursementReqStatus || r.mem_status || 'APPROVED').replace(/^Pending$/i, 'APPROVED').toUpperCase();
                    return (
                      <tr key={r.appNo}>
                        <td>{r.Member_Id}</td>
                        <td>{fmtAppNo(r.appNo)}</td>
                        <td>{String(r.Branch || '').toUpperCase()}</td>
                        <td>{String(r.Name || '').toUpperCase()}</td>
                        <td>{String(r.Agent_Name || r.Agent_Code || '').toUpperCase()}</td>
                        <td style={{ textAlign: 'right' }}>{fmt2(r.Prod_Amo)}</td>
                        <td>{dispReq}</td>
                        <td>
                          <button
                            type="button"
                            className={`btn btn-xs ${rowApproved ? 'btn-primary' : 'btn-warning'}`}
                            style={{ fontWeight: 600 }}
                            onClick={() => loadMemberDetail(r).catch((e) => setStatus({ type: 'danger', message: e.message }))}
                          >
                            {mode === 'request' ? 'Process Request' : rowApproved ? 'Verify and Disburse' : 'Verify & Approve'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {!rows.length && (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 14, color: '#666' }}>
                        No records Found
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <form onSubmit={handleDisburse}>
          {/* Top Submit + Branch Toolbar (Screenshot 2) */}
          <div className="nd-disb-bar">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {isApprovedApp ? (
                  <button type="submit" className="btn btn-primary btn-sm" style={{ padding: '6px 18px', fontWeight: 600 }} disabled={busy}>
                    {busy ? 'Processing...' : mode === 'request' ? 'Approve Request' : 'Submit'}
                  </button>
                ) : (
                  <>
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={handleApproveVerification}>
                      {busy ? 'Approving...' : 'Verify & Approve for Disbursement'}
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={handleDisapproveVerification}>
                      Disapprove
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="btn btn-default btn-sm"
                  onClick={() => { setDetail(null); setForm(null); }}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="btn btn-link btn-xs"
                  style={{ fontWeight: 600 }}
                  onClick={() => setShowDocs((v) => !v)}
                >
                  {showDocs ? 'Hide KYC Docs' : 'View KYC Docs'}
                </button>
              </div>

              <div className="nd-disb-branch-row" style={{ flex: '1 1 380px', maxWidth: 680 }}>
                <label className="nd-disb-branch-lbl">BRANCH :</label>
                <div className="nd-disb-branch-ctrl">
                  <SearchableSelect
                    value={branchId}
                    options={branchOptions}
                    placeholder="Select Branch"
                    onChange={(val) => {
                      const nextB = val || branches[0]?.Branch_ID || '';
                      setBranchId(nextB);
                      setDetail(null);
                      setForm(null);
                      loadQueue(nextB, '', stage).catch((e) => setStatus({ type: 'danger', message: e.message }));
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Pending Reason + Uploaded KYC Docs Verification (expanded on Pending, toggleable on Approved) */}
          {showDocs && (
            <div className="nd-black-panel" style={{ marginBottom: 14 }}>
              <div className="nd-disb-form-head">
                <span>Applicant Summary &amp; KYC Verification — {detail.Name} ({fmtAppNo(detail.appNo)})</span>
                <span className={`label ${isApprovedApp ? 'label-success' : 'label-warning'}`}>
                  {isApprovedApp ? 'APPROVED FOR DISBURSEMENT' : `PENDING (${detail.ApproveStatus || 'L1 / DOCS PENDING'})`}
                </span>
              </div>
              <div className="nd-disb-form-body">
                <div className="well well-sm" style={{ marginBottom: 10, background: '#f8fafc', fontSize: 12 }}>
                  <strong>Member:</strong> {detail.Name} ({detail.Member_Id}) &middot; Father: {detail.f_name || '-'} &middot; Mobile: {detail.mobile || '-'} &middot; Aadhaar: {detail.AdharNo || '-'}
                  <br />
                  <strong>Guarantor:</strong> {(detail.guarantors?.[0]?.GuranterName || detail.NomName || '-')} ({detail.guarantors?.[0]?.GuranterRelation || detail.Relation || '-'}) &middot; Mob: {detail.guarantors?.[0]?.GuranterMobileNo || detail.Guarant_Mobile || detail.GurMobNo || '-'}
                  {' '}&middot;{' '}
                  <strong>Bank:</strong> {detail.BankName || '-'} / A/c {detail.BankaccNo || '-'} / IFSC {detail.BankIfscCode || '-'}
                </div>

                <DisbursementMandateCard key={detail.appNo} appNo={detail.appNo} branchId={detail.Branch_ID} />

                {(detail.docFields || []).length > 0 && (
                  <div className="row">
                    {detail.docFields.map((f) => (
                      <div key={f.key} className="col-md-4 col-sm-6" style={{ marginBottom: 8 }}>
                        <div style={{ border: '1px solid #d1d5db', borderRadius: 3, padding: 8, background: '#fff' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <strong style={{ fontSize: 11.5 }}>{f.label}</strong>
                            {docBadge(f.status)}
                          </div>
                          {f.isFile ? (
                            f.value ? (
                              <div style={{ marginBottom: 6 }}>
                                <a href={toDocUrl(f.value)} target="_blank" rel="noreferrer">
                                  <img
                                    src={toDocUrl(f.value)}
                                    alt={f.label}
                                    style={{ maxWidth: '100%', maxHeight: 75, objectFit: 'contain', border: '1px solid #eee' }}
                                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                  />
                                  <div style={{ fontSize: 10.5, overflow: 'hidden', textOverflow: 'ellipsis' }}>View: {f.value}</div>
                                </a>
                              </div>
                            ) : (
                              <div className="text-muted" style={{ fontSize: 11, marginBottom: 6 }}>No file uploaded</div>
                            )
                          ) : (
                            <div style={{ fontSize: 11.5, marginBottom: 6 }}>{f.value || '-'} {f.altValue ? `/ ${f.altValue}` : ''}</div>
                          )}
                          <div style={{ display: 'flex', gap: 4 }}>
                            <input
                              className="form-control input-sm"
                              placeholder="Remark..."
                              value={docRemarks[f.key] ?? ''}
                              onChange={(e) => setDocRemarks({ ...docRemarks, [f.key]: e.target.value })}
                            />
                            <button type="button" className="btn btn-xs btn-success" disabled={busy} onClick={() => handleDocAction(f.key, 'approve')}>Approve</button>
                            <button type="button" className="btn btn-xs btn-warning" disabled={busy} onClick={() => handleDocAction(f.key, 'review')}>Rev</button>
                            <button type="button" className="btn btn-xs btn-danger" disabled={busy} onClick={() => handleDocAction(f.key, 'reject')}>Rej</button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {!isApprovedApp && (
                  <div className="row" style={{ marginTop: 6 }}>
                    <div className="col-md-5">
                      <label className="nd-disb-lbl" style={{ marginBottom: 4 }}>DISAPPROVAL REASON (IF REJECTING)</label>
                      <select className="form-control nd-disb-ctrl" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)}>
                        <option value="">-- Optional Disapproval Reason --</option>
                        {reasons.map((r, i) => <option key={`${r}_${i}`} value={r}>{r}</option>)}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Two-Column Disbursement Panels (Screenshots 2 & 3) */}
          <div className="row">
            {/* LEFT COLUMN: Disbursement */}
            <div className="col-sm-6">
              <div className="nd-black-panel">
                <div className="nd-disb-form-head">
                  <span>Disbursement</span>
                  {(() => {
                    const disbBranchAllowed = backDatePerm?.backDateBranchIds?.includes(String(detail?.Branch_ID || ''));
                    const canBackDateDisb = (Number(backDatePerm?.backDays || 0) > 0 && disbBranchAllowed);
                    return (
                      <label
                        title={canBackDateDisb ? 'Enable Back Date Entry' : 'Requires Back Days Eligible & Branch Back Date enabled'}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0, cursor: canBackDateDisb ? 'pointer' : 'not-allowed', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', opacity: canBackDateDisb ? 1 : 0.65 }}
                      >
                        <input
                          type="checkbox"
                          disabled={!canBackDateDisb}
                          checked={Boolean(form.backDateEntry)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            const todayIso = istToday();
                            const nextDisb = checked ? form.disbDate : todayIso;
                            setForm({
                              ...form,
                              backDateEntry: checked,
                              disbDate: nextDisb,
                              loanStartDate: defaultLoanStartDate(nextDisb, form.planMode),
                            });
                          }}
                        />
                        BACK DATE ENTRY
                      </label>
                    );
                  })()}
                </div>

                <div className="nd-disb-form-body">
                  <div className="row">
                    <div className="col-sm-12 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">BRANCH</label></div>
                      <input className="form-control nd-disb-ctrl" value={String(detail.Branch || '').toUpperCase()} readOnly />
                    </div>

                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">CUSTOMER ID</label></div>
                      <input className="form-control nd-disb-ctrl" value={form.memberId} readOnly />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">CUSTOMER NAME</label></div>
                      <input className="form-control nd-disb-ctrl" value={String(detail.Name || '').toUpperCase()} readOnly />
                    </div>

                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">EMPLOYEE CODE</label></div>
                      <input className="form-control nd-disb-ctrl" value={detail.Agent_Code || ''} readOnly />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">EMPLOYEE NAME</label></div>
                      <input className="form-control nd-disb-ctrl" value={String(detail.Agent_Name || '').toUpperCase()} readOnly />
                    </div>

                    <div className="col-sm-12 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">LOAN ID</label></div>
                      <input className="form-control nd-disb-ctrl" value={detail.nextLoanId || 'AUTO GENERATED'} readOnly />
                    </div>

                    {/* GridView2: Previous Unpaid Loans Table */}
                    <div className="col-sm-12">
                      {(detail.previousLoans || []).length > 0 && (
                        <div className="table-responsive" style={{ marginTop: 4 }}>
                          <table className="table table-bordered table-condensed nd-prev-loan-table" style={{ marginBottom: 4 }}>
                            <thead>
                              <tr>
                                <th>Branch</th>
                                <th>Loan ID</th>
                                <th style={{ textAlign: 'right' }}>Loan Amount</th>
                                <th style={{ textAlign: 'right' }}>Due Amount Till Today</th>
                                <th style={{ textAlign: 'right' }}>Total Due Amount</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detail.previousLoans.map((pl) => (
                                <tr key={pl.loan_id}>
                                  <td>{pl.BranchName}</td>
                                  <td>{pl.loan_id}</td>
                                  <td style={{ textAlign: 'right' }}>{fmt2(pl.Prod_Amo)}</td>
                                  <td style={{ textAlign: 'right' }}>{fmt2(pl.DueTillToday)}</td>
                                  <td style={{ textAlign: 'right' }}>{fmt2(pl.TotalDue)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Disbursement Details */}
            <div className="col-sm-6">
              <div className="nd-black-panel">
                <div className="nd-disb-form-head">
                  <span>Disbursement Details</span>
                </div>

                <div className="nd-disb-form-body">
                  {/* Row 1: COLLECTOR * | INTREST METHOD */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">COLLECTOR <span className="nd-disb-req">*</span></label>
                      </div>
                      <div className="nd-disb-s2-wrap">
                        <SearchableSelect
                          value={form.collectorId}
                          options={collectorOptions}
                          placeholder="Select"
                          onChange={(val) => setForm({ ...form, collectorId: val || '' })}
                        />
                      </div>
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">INTREST METHOD</label></div>
                      <input className="form-control nd-disb-ctrl" value={form.intrestMethod} readOnly />
                    </div>
                  </div>

                  {/* Row 2: PRODUCT AMOUNT [chk] | MODE OF INSTALLMENTS [chk] */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">PRODUCT AMOUNT</label>
                        <input
                          type="checkbox"
                          checked={Boolean(overrides.prodAmo)}
                          onChange={(e) => handleCheckboxToggle('prodAmo', e.target.checked)}
                        />
                      </div>
                      <input
                        className="form-control nd-disb-ctrl"
                        readOnly={!overrides.prodAmo}
                        value={form.prodAmo}
                        onChange={(e) => {
                          const next = { ...form, prodAmo: e.target.value };
                          setForm(next);
                        }}
                        onBlur={() => {
                          if (overrides.prodAmo) recalculateFromPlan(form, overrides);
                        }}
                      />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">MODE OF INSTALLMENTS</label>
                        <input
                          type="checkbox"
                          checked={Boolean(overrides.planMode)}
                          onChange={(e) => handleCheckboxToggle('planMode', e.target.checked)}
                        />
                      </div>
                      <select
                        className="form-control nd-disb-ctrl"
                        disabled={!overrides.planMode}
                        value={form.planMode}
                        onChange={(e) => {
                          const nextMode = e.target.value;
                          const nextForm = {
                            ...form,
                            planMode: nextMode,
                            loanStartDate: defaultLoanStartDate(form.disbDate, nextMode),
                          };
                          setForm(nextForm);
                          recalculateFromPlan(nextForm, overrides);
                        }}
                      >
                        <option value="Daily">DAILY</option>
                        <option value="Weekly">WEEKLY</option>
                        <option value="Monthly">MONTHLY</option>
                        <option value="Semi-Monthly">SEMI-MONTHLY</option>
                        <option value="Biweekly">BIWEEKLY</option>
                      </select>
                    </div>
                  </div>

                  {/* Row 3: RATE OF INTEREST | NO OF INS */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">RATE OF INTEREST</label></div>
                      <input className="form-control nd-disb-ctrl" value={form.rateOfInt} readOnly />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">NO OF INS</label></div>
                      <input
                        className="form-control nd-disb-ctrl"
                        readOnly={!overrides.planMode}
                        value={form.noOfIns}
                        onChange={(e) => setForm({ ...form, noOfIns: e.target.value })}
                        onBlur={() => {
                          if (overrides.planMode) recalculateFromPlan(form, overrides);
                        }}
                      />
                    </div>
                  </div>

                  {/* Row 4: PROCESSING FEES [chk] | DOCUMENT CHARGES [chk] */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">PROCESSING FEES</label>
                        <input
                          type="checkbox"
                          checked={Boolean(overrides.procFees)}
                          onChange={(e) => handleCheckboxToggle('procFees', e.target.checked)}
                        />
                      </div>
                      <input
                        className="form-control nd-disb-ctrl"
                        readOnly={!overrides.procFees}
                        value={form.procFees}
                        onChange={(e) => applyFeeOnlyDisbursement({ ...form, procFees: e.target.value })}
                      />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">DOCUMENT CHARGES</label>
                        <input
                          type="checkbox"
                          checked={Boolean(overrides.docCharge)}
                          onChange={(e) => handleCheckboxToggle('docCharge', e.target.checked)}
                        />
                      </div>
                      <input
                        className="form-control nd-disb-ctrl"
                        readOnly={!overrides.docCharge}
                        value={form.docCharge}
                        onChange={(e) => applyFeeOnlyDisbursement({ ...form, docCharge: e.target.value })}
                      />
                    </div>
                  </div>

                  {/* Row 5: GST [chk] | BOUNCE CHARGE TYPE [chk] */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">GST</label>
                        <input
                          type="checkbox"
                          checked={Boolean(overrides.gstAmount)}
                          onChange={(e) => handleCheckboxToggle('gstAmount', e.target.checked)}
                        />
                      </div>
                      <input
                        className="form-control nd-disb-ctrl"
                        readOnly={!overrides.gstAmount}
                        value={form.gstAmount}
                        onChange={(e) => applyFeeOnlyDisbursement({ ...form, gstAmount: e.target.value })}
                      />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">BOUNCE CHARGE TYPE</label>
                        <input
                          type="checkbox"
                          checked={Boolean(overrides.bounceType)}
                          onChange={(e) => handleCheckboxToggle('bounceType', e.target.checked)}
                        />
                      </div>
                      <select
                        className="form-control nd-disb-ctrl"
                        disabled={!overrides.bounceType}
                        value={form.bounceType}
                        onChange={(e) => {
                          const bt = e.target.value;
                          const bc = computeBounceAmount(bt, form.denomAmount, detail.productMaster, form.bounceCharge);
                          setForm({ ...form, feesOverridden: true, bounceType: bt, bounceCharge: bc });
                        }}
                      >
                        <option value="">SELECT</option>
                        <option value="Flat">FLAT</option>
                        <option value="Percent">PERCENT</option>
                      </select>
                    </div>
                  </div>

                  {/* Row 6: BOUNCE CHARGE [chk] | DISBURSEMENT DATE */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">BOUNCE CHARGE</label>
                        <input
                          type="checkbox"
                          checked={Boolean(overrides.bounceCharge)}
                          onChange={(e) => handleCheckboxToggle('bounceCharge', e.target.checked)}
                        />
                      </div>
                      <input
                        className="form-control nd-disb-ctrl"
                        readOnly={!overrides.bounceCharge}
                        value={form.bounceCharge}
                        onChange={(e) => setForm({ ...form, feesOverridden: true, bounceCharge: e.target.value })}
                      />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">DISBURSEMENT DATE</label></div>
                      {form.backDateEntry ? (
                        <input
                          type="date"
                          className="form-control nd-disb-ctrl"
                          value={form.disbDate}
                          min={(Number(backDatePerm?.backDays || 0) > 0 ? addCalendarDaysToIso(istToday(), -Number(backDatePerm.backDays)) : istToday())}
                          max={istToday()}
                          onChange={(e) => setForm({
                            ...form,
                            disbDate: e.target.value,
                            loanStartDate: defaultLoanStartDate(e.target.value, form.planMode),
                          })}
                          required
                        />
                      ) : (
                        <input className="form-control nd-disb-ctrl" value={isoToDdMmmYyyyDash(form.disbDate) || form.disbDate} readOnly />
                      )}
                    </div>
                  </div>

                  {/* Row 7: DISBURSEMENT AMOUNT | LOAN START DATE */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">DISBURSEMENT AMOUNT</label></div>
                      <input className="form-control nd-disb-ctrl" value={form.disbursmentAmt} readOnly />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">LOAN START DATE</label></div>
                      <input
                        type="date"
                        className="form-control nd-disb-ctrl"
                        value={form.loanStartDate}
                        onChange={(e) => setForm({ ...form, loanStartDate: e.target.value })}
                        required
                      />
                    </div>
                  </div>

                  {/* Row 8: APPLICATION NO | COLLECTION CHARGE */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">APPLICATION NO</label></div>
                      <input className="form-control nd-disb-ctrl" value={fmtAppNo(form.appNo)} readOnly />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">COLLECTION CHARGE</label></div>
                      <input className="form-control nd-disb-ctrl" value={form.collectionCharge} readOnly />
                    </div>
                  </div>

                  {/* Row 9: INTEREST AMT | TOTAL (COLLECTION+INTEREST) AMT */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">INTEREST AMT</label></div>
                      <input className="form-control nd-disb-ctrl" value={form.interestAmt} readOnly />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">TOTAL (COLLECTION+INTEREST) AMT</label></div>
                      <input className="form-control nd-disb-ctrl" value={totalIntAndColl} readOnly />
                    </div>
                  </div>

                  {/* Row 10: INSTALLMENT AMOUNT | ROUND OFF INSTALLMENT AMOUNT */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">INSTALLMENT AMOUNT</label></div>
                      <input className="form-control nd-disb-ctrl" value={form.denomAmount} readOnly />
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">ROUND OFF INSTALLMENT AMOUNT</label></div>
                      <input
                        className="form-control nd-disb-ctrl"
                        value={form.roundOffAmount}
                        placeholder=""
                        onChange={(e) => setForm({ ...form, roundOffAmount: e.target.value })}
                        onBlur={(e) => handleRoundOffCommit(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Row 11: ACCOUNT GROUP * | ACCOUNT HEAD * (Screenshots 4 & 5) */}
                  <div className="row">
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">ACCOUNT GROUP <span className="nd-disb-req">*</span></label>
                      </div>
                      <div className="nd-disb-s2-wrap">
                        <SearchableSelect
                          value={form.accountGroupCode}
                          options={accountGroupOptions}
                          placeholder="SELECT"
                          uppercaseDisplay
                          onChange={(val) => {
                            const g = bankGroups.find((x) => String(x.group_code) === String(val));
                            setAccountBalance('');
                            setForm({
                              ...form,
                              accountGroupCode: val || '',
                              paymentModeName: g?.group_name || '',
                              accountHeadCode: '',
                              accountHeadName: '',
                            });
                          }}
                        />
                      </div>
                    </div>
                    <div className="col-sm-6 form-group">
                      <div className="nd-disb-lbl-row">
                        <label className="nd-disb-lbl">ACCOUNT HEAD <span className="nd-disb-req">*</span></label>
                      </div>
                      <div className="nd-disb-s2-wrap">
                        <SearchableSelect
                          value={form.accountHeadCode}
                          options={accountHeadOptions}
                          placeholder="SELECT"
                          uppercaseDisplay
                          onChange={(val) => handleAccountHeadChange(val)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Row 12: BALANCE AMOUNT */}
                  <div className="row">
                    <div className="col-sm-12 form-group" style={{ marginBottom: 4 }}>
                      <div className="nd-disb-lbl-row"><label className="nd-disb-lbl">BALANCE AMOUNT</label></div>
                      <input className="form-control nd-disb-ctrl" value={accountBalance} readOnly />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
