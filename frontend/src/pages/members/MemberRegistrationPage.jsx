import { verificationReport } from '../../api/displayMessage';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../api/client';
import StatusAlert from '../../components/StatusAlert';
import {
  BLANK_DOCS,
  BLANK_FORM,
  DEFAULT_STEP4_FIELDS,
  calcAgeFromDob,
  computeStep6MandateDefaults,
  hydrateFormFromRecord,
  isValidDdMmYyyy,
  mapDocumentsRow,
  pickDefaultLoanProduct,
  toIsoDateInput,
  validateWizardStep,
  validateWizardStepDetailed,
} from './memberRegistrationHelpers';
import {
  KycAndPreviewModals,
  LEGACY_REG_CSS,
  SearchableSelect,
  Step6MandatePanel,
  UploadThumbField,
} from './MemberWizardComponents';
import { istToday } from '../../utils/dateIst';

export default function MemberRegistrationPage({ mode = 'new' }) {
  const [searchParams] = useSearchParams();
  const isAgainMode = mode === 'again';
  const isFixMode = mode === 'fix';
  const isEditRoute = mode === 'edit';

  const [lookups, setLookups] = useState(null);
  const [recent, setRecent] = useState([]);
  const [form, setForm] = useState(BLANK_FORM);
  const fixi = form.prodName === 'Fixi Loan';
  const [docs, setDocs] = useState(BLANK_DOCS);
  const [currentStep, setCurrentStep] = useState(1);
  const [showListOnly, setShowListOnly] = useState(false);

  // Child grid tables persisted to MySQL child tables
  const [familyMembers, setFamilyMembers] = useState([]);
  const [familyDraft, setFamilyDraft] = useState({ familyName: '', familyRelation: '', familyAge: '', familyMobileNo: '', familyAddress: '', familyOccupation: '', pincode: '' });
  const [yearlyIncomes, setYearlyIncomes] = useState([]);
  const [yearlyDraft, setYearlyDraft] = useState({ yearly: '', grossSales: '', netSales: '' });
  const [guarantors, setGuarantors] = useState([]);
  const [coApplicants, setCoApplicants] = useState([]);
  const [businessAccounts, setBusinessAccounts] = useState([]);
  const [financialInstitutes, setFinancialInstitutes] = useState([]);

  // Cascading districts & post offices
  const [presentDistricts, setPresentDistricts] = useState([]);
  const [permanentDistricts, setPermanentDistricts] = useState([]);
  const [gurPermDistricts, setGurPermDistricts] = useState([]);
  const [presentPostOffices, setPresentPostOffices] = useState([]);
  const [permanentPostOffices, setPermanentPostOffices] = useState([]);

  // Prefill & existing loan tracking
  const [searchTerm, setSearchTerm] = useState('');
  const [searchHits, setSearchHits] = useState([]);
  const [previousLoans, setPreviousLoans] = useState([]);
  const [listFilter, setListFilter] = useState('');
  const [loanWords, setLoanWords] = useState('');
  const lastAutoPrefillRef = useRef({ mobile: '', adharNo: '' });
  const skipNextRecalcRef = useRef(false);
  const startedAsNewRef = useRef(false);
  const pendingReturnAfterSubmitRef = useRef(false);

  // Step 6: AutoPay Mandate & Pre-Debit Notification state
  const [skipMandate, setSkipMandate] = useState(false);
  const [mandateBusy, setMandateBusy] = useState(false);
  const [mandateContext, setMandateContext] = useState(null);
  const [mandateForm, setMandateForm] = useState(() => ({
    ...computeStep6MandateDefaults(BLANK_FORM),
    installmentMode: 'selected',
    bankAccountCode: '',
    sequenceNumber: '2',
  }));

  // Modals & UI feedback
  const [aadhaarModalOpen, setAadhaarModalOpen] = useState(false);
  const [aadhaarInput, setAadhaarInput] = useState('');
  const [aadhaarBusy, setAadhaarBusy] = useState(false);
  const [aadhaarResult, setAadhaarResult] = useState(null);

  const [cibilModalOpen, setCibilModalOpen] = useState(false);
  const [cibilName, setCibilName] = useState('');
  const [cibilMobile, setCibilMobile] = useState('');
  const [cibilPurpose, setCibilPurpose] = useState('00');
  const [cibilBusy, setCibilBusy] = useState(false);
  const [cibilResult, setCibilResult] = useState('');

  const [previewOpen, setPreviewOpen] = useState(false);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [busy, setBusy] = useState(false);

  const fetchDistricts = useCallback(async (stateId, setter) => {
    if (!stateId) {
      setter([]);
      return;
    }
    try {
      const res = await apiFetch(`/api/members/districts?stateId=${encodeURIComponent(stateId)}`);
      setter(res.rows || []);
    } catch {
      setter([]);
    }
  }, []);

  const fetchPostOffices = useCallback(async (pin, setter) => {
    const clean = String(pin || '').replace(/\D/g, '').slice(0, 6);
    if (clean.length !== 6) {
      setter([]);
      return;
    }
    try {
      const res = await apiFetch(`/api/members/post-offices?pincode=${encodeURIComponent(clean)}`);
      setter(res.rows || []);
    } catch {
      setter([]);
    }
  }, []);

  const applyPlanSelection = useCallback((prodList, productId, feeList, intList, currentForm) => {
    const prod = prodList.find((p) => String(p.ProductID) === String(productId));
    if (!prod) {
      return { productId: '', loanTypeNew: '', prodName: '' };
    }
    const openLoan = String(prod.ProductID) === 'P02' && /^fix(ed|i) loan$/i.test(prod.Prod_Name.trim());
    const nextMethod = prod.IntrestMethod || 'Flat';
    const isFixedInterest = String(nextMethod).toLowerCase() === 'interest';
    const modeFixPatch = isFixedInterest && currentForm.planMode === 'Weekly'
      ? { planMode: 'Monthly', tpDuration: 'Monthly' }
      : {};
    return {
      loanTypeNew: String(prod.ProductType ?? prod.LoanPlanType ?? currentForm.loanTypeNew ?? ''),
      productId: prod.ProductID,
      prodName: openLoan ? 'Fixi Loan' : prod.Prod_Name,
      intrestMethod: nextMethod,
      minLoan: String(prod.MinLoanAmount ?? '100'),
      maxLoan: String(prod.MaxLoanAmount ?? '10000000'),
      insurancefee: Number(prod.InsuranceFees ?? prod.InsuranceAmt ?? 0) > 0
        ? String(prod.InsuranceFees ?? prod.InsuranceAmt)
        : (currentForm.insurancefee || '0'),
      legalcharge: String(prod.LegalCharge ?? '0.00'),
      procFeeEntryId: '',
      procRate: '0',
      gstRate: '0',
      docRate: '0',
      roi: '',
      intrestRate: '0',
      collectPer: '0',
      ...modeFixPatch,
      ...(openLoan ? { timePeriod: '0', planMode: 'Monthly', tpDuration: 'Monthly',
        legalcharge: '0', roi: '', overrideInterest: false, roundOffAmount: '0',
        interestAmt: '0', insurancefee: '0', collectPer: '0' } : {}),
    };
  }, []);

  const buildNewStep4State = useCallback((prodList, feeList, intList, overrides = {}) => {
    const defaultMode = isFixMode ? 'Monthly' : 'Daily';
    const defaultProd = pickDefaultLoanProduct(prodList, isFixMode);
    const stepBase = {
      ...DEFAULT_STEP4_FIELDS,
      planMode: defaultMode,
      tpDuration: defaultMode,
      ...overrides,
    };
    const planPatch = defaultProd
      ? applyPlanSelection(prodList, defaultProd.ProductID, feeList, intList, stepBase)
      : {};
    return { ...stepBase, ...planPatch };
  }, [applyPlanSelection, isFixMode]);

  const fetchMandateContext = useCallback(async (bId, targetLoanOrAppId, sourceForm = null) => {
    if (!targetLoanOrAppId) {
      setMandateContext(null);
      return null;
    }
    const res = await apiFetch(
      `/api/mandates/subscription/loan?branchId=${encodeURIComponent(bId || '')}&loanId=${encodeURIComponent(targetLoanOrAppId)}`
    );
    setMandateContext(res);
    const sub = res.subscription;
    const subSt = String(sub?.Status || '').toLowerCase();
    const hasActive = Boolean(sub && !['completed', 'revoked', 'failed', 'expired'].includes(subSt));
    const defaults = computeStep6MandateDefaults(sourceForm || form);
    setMandateForm((prev) => {
      const freqLower = String(sub?.frequency || '').toLowerCase();
      const mappedMode = freqLower === 'as presented'
        ? 'as presented'
        : (['daily', 'weekly', 'monthly'].includes(freqLower) ? 'selected' : (prev.installmentMode || 'selected'));
      return {
        ...prev,
        installmentMode: hasActive ? mappedMode : (prev.installmentMode || 'selected'),
        maxEmiAmount: hasActive && Number(sub?.amount || 0) > 0
          ? (Number(sub.amount) / 100).toFixed(2)
          : defaults.maxEmiAmount,
        startDate: hasActive && sub?.startDate ? sub.startDate : defaults.startDate,
        endDate: hasActive && sub?.endDate ? sub.endDate : defaults.endDate,
        bankAccountCode: sub?.BankId ? String(sub.BankId) : prev.bankAccountCode,
        notifEmiAmount: defaults.notifEmiAmount,
        sequenceNumber: String(res.nextSequenceNumber || prev.sequenceNumber || '2'),
        executePaymentDate: res.tomorrowDisplay || prev.executePaymentDate || defaults.executePaymentDate,
      };
    });
    if (hasActive) setSkipMandate(false);
    return res;
  }, [form]);

  const loadInit = useCallback(async (qMemberId = '', qAppNo = '', opts = {}) => {
    const res = await apiFetch(`/api/members/register/init?memberId=${encodeURIComponent(qMemberId)}&appNo=${encodeURIComponent(qAppNo)}`);
    setLookups(res);
    if (!opts?.preserveList) {
      setRecent(res.recent || []);
    }

    const seq = { formNo: res.formNo, appNo: res.appNo, loanId: res.nextLoanId || '' };
    const effectiveProducts = (res.loanProducts?.length ? res.loanProducts : res.products) || [];
    const todayIso = toIsoDateInput(new Date());

    if (res.record) {
      const isEditMode = !isAgainMode;
      startedAsNewRef.current = false;
      const gurRow = res.guarantors?.[0] || null;
      const hydrated = hydrateFormFromRecord(res.record, { isEditMode, seq, docRow: res.documents, gurRow });
      const matchedFee = isEditMode
        ? (res.feeRates || []).find(
            (f) => String(f.ProductID) === String(hydrated.productId)
              && Number(f.LoanProcFeesPer || 0) === Number(hydrated.procRate || 0)
              && Number(f.DocChargePer || 0) === Number(hydrated.docRate || 0)
              && Number(f.GSTPer || 0) === Number(hydrated.gstRate || 0)
          )
        : null;
      const nextForm = isEditMode
        ? {
            ...hydrated,
            ...(matchedFee ? { procFeeEntryId: String(matchedFee.EntryId) } : {}),
          }
        : {
            ...hydrated,
            selectedCustomerId: hydrated.memberId || '0',
            ...buildNewStep4State(effectiveProducts, res.feeRates || [], res.intRates || [], {
              loanStartDate: todayIso,
              collectorId: hydrated.collectorId || hydrated.agentCode || '',
            }),
          };
      if (isEditMode) {
        skipNextRecalcRef.current = true;
      }
      setForm(nextForm);
      setDocs(mapDocumentsRow(res.documents));
      setFamilyMembers(res.familyMembers || []);
      setYearlyIncomes(res.yearlyIncomes || []);
      setGuarantors(res.guarantors || []);
      setCoApplicants(res.coApplicants || []);
      setBusinessAccounts(res.businessAccounts || []);
      setFinancialInstitutes(res.financialInstitutes || []);
      setSkipMandate(false);
      setMandateContext(null);
      setMandateForm({
        ...computeStep6MandateDefaults(nextForm),
        installmentMode: 'selected',
        bankAccountCode: '',
        sequenceNumber: '2',
      });
      lastAutoPrefillRef.current = { mobile: hydrated.mobile || '', adharNo: hydrated.adharNo || '' };
      fetchDistricts(hydrated.presentStateCode, setPresentDistricts);
      fetchDistricts(hydrated.permanentStateCode, setPermanentDistricts);
      if (hydrated.gurPermanentState) fetchDistricts(hydrated.gurPermanentState, setGurPermDistricts);
      if (hydrated.presentPincode) fetchPostOffices(hydrated.presentPincode, setPresentPostOffices);
      if (hydrated.permanentPincode) fetchPostOffices(hydrated.permanentPincode, setPermanentPostOffices);
      if (isEditMode && (hydrated.loanId || hydrated.appNo)) {
        fetchMandateContext(hydrated.branchId, hydrated.loanId || `APP${hydrated.appNo}`, nextForm).catch(() => {});
      }
      return { seq, record: nextForm };
    }

    startedAsNewRef.current = false;
    const defaultB = (res.branches || []).length === 1 ? res.branches[0] : null;
    const defaultC = defaultB
      ? (res.centers || []).find((x) => String(x.Branch_ID) === String(defaultB.Branch_ID))
      : null;

    const step4Defaults = buildNewStep4State(effectiveProducts, res.feeRates || [], res.intRates || [], {
      loanStartDate: todayIso,
    });

    const baseInit = {
      ...BLANK_FORM,
      isEdit: false,
      formNo: String(res.appNo || res.formNo || ''),
      appNo: String(res.appNo || ''),
      loanId: String(res.nextLoanId || ''),
      memberId: isAgainMode ? '' : (res.nextMemberId || ''),
      regDate: todayIso,
      loanStartDate: todayIso,
      branchId: defaultB ? String(defaultB.Branch_ID) : '',
      branch: defaultB ? String(defaultB.Branch) : '',
      centerId: defaultC ? String(defaultC.Center_code) : '',
      centerName: defaultC ? String(defaultC.Center_Name) : '',
      ...step4Defaults,
    };

    setForm(baseInit);
    setSkipMandate(false);
    setMandateContext(null);
    setMandateForm({
      ...computeStep6MandateDefaults(baseInit),
      installmentMode: 'selected',
      bankAccountCode: '',
      sequenceNumber: '2',
    });
    setDocs({ ...BLANK_DOCS });
    setFamilyMembers([]);
    setYearlyIncomes([]);
    setGuarantors([]);
    setCoApplicants([]);
    setBusinessAccounts([]);
    setFinancialInstitutes([]);
    setPreviousLoans([]);
    lastAutoPrefillRef.current = { mobile: '', adharNo: '' };
  }, [applyPlanSelection, fetchDistricts, isAgainMode, isFixMode]);

  useEffect(() => {
    const qMem = searchParams.get('memberId') || searchParams.get('MemId') || '';
    const qApp = searchParams.get('appNo') || searchParams.get('AppNo') || '';
    setCurrentStep(1);
    setShowListOnly(!isAgainMode && !isEditRoute && !qMem && !qApp);
    loadInit(qMem, qApp).catch((err) => setStatus({ type: 'danger', message: err.message }));
  }, [mode, searchParams, loadInit, isAgainMode, isEditRoute]);

  const allLoanProducts = useMemo(
    () => (lookups?.loanProducts?.length ? lookups.loanProducts : lookups?.products) || [],
    [lookups]
  );

  const filteredIntRates = useMemo(
    () => (lookups?.intRates || []).filter((r) => String(r.ProductID) === String(form.productId)),
    [lookups, form.productId]
  );

  const filteredFeeRates = useMemo(
    () => (lookups?.feeRates || []).filter((r) => String(r.ProductID) === String(form.productId)),
    [lookups, form.productId]
  );

  // Live backend EMI & fee summary calculation
  const calcVersion = useRef(0);
  const recalcLoan = useCallback(async (patchOrForm = null) => {
    const version = ++calcVersion.current;
    const f = patchOrForm || form;
    const amt = Number(f.prodAmo || 0);
    if (amt <= 0) {
      setLoanWords('');
      setForm((prev) => {
        if (
          prev.procesfee === '0.00'
          && prev.documentcharge === '0.00'
          && prev.formFee === '0.00'
          && prev.gstAmount === '0.00'
          && prev.disbursmentAmt === '0.00'
          && prev.collectioncharge === '0.00'
          && prev.totalReturn === '0.00'
          && prev.noOfInst === '0'
          && prev.denomAmount === '0.00'
          && (prev.overrideInterest || prev.interestAmt === '0.00')
        ) {
          return prev;
        }
        return {
          ...prev,
          procesfee: '0.00',
          documentcharge: '0.00',
          formFee: '0.00',
          gstAmount: '0.00',
          disbursmentAmt: '0.00',
          interestAmt: prev.overrideInterest ? prev.interestAmt : '0.00',
          collectioncharge: '0.00',
          totalReturn: '0.00',
          noOfInst: '0',
          denomAmount: '0.00',
          lateFeeAmt: prev.lateFeeType ? '0.00' : '',
        };
      });
      return;
    }
    try {
      const res = await apiFetch('/api/members/calculate-loan', {
        method: 'POST',
        body: JSON.stringify({
          fixi: f.prodName === 'Fixi Loan',
          loanAmount: f.prodAmo,
          intrestMethod: f.intrestMethod || 'Flat',
          insMode: f.planMode || 'Monthly',
          timePeriod: f.timePeriod || 0,
          tpDuration: f.tpDuration || f.planMode || 'Monthly',
          rateOfInt: f.roi || 0,
          procRate: f.procRate || 0,
          gstRate: f.gstRate || 0,
          docRate: f.docRate || 0,
          insuranceAmt: f.insurancefee || 0,
          legalCharge: f.legalcharge || 0,
          collectionPer: f.collectPer || 0,
          annualIntRate: f.intrestRate !== undefined && f.intrestRate !== '' ? f.intrestRate : null,
          interestOverride: f.overrideInterest ? f.interestAmt : null,
          roundOffAmount: f.roundOffAmount || null,
        }),
      });
      if (version !== calcVersion.current) return;
      const s = res.summary;
      setLoanWords(res.amountWords || '');
      const prodObj = allLoanProducts.find((p) => String(p.ProductID) === String(f.productId));
      let computedLate = f.lateFeeAmt;
      if (prodObj && f.lateFeeType) {
        const emiVal = Number(s.denomAmount || 0);
        if (f.lateFeeType === 'Flat') {
          computedLate = emiVal <= 500
            ? String(Number(prodObj.LessThan500LateFees ?? 0).toFixed(2))
            : String(Number(prodObj.MoreThan500LateFees ?? 0).toFixed(2));
        } else if (f.lateFeeType === 'Percent') {
          const pct = Number(prodObj.LateFeesPer ?? 0);
          computedLate = (emiVal * pct * 0.01).toFixed(2);
        }
      }
      setForm((prev) => ({
        ...prev,
        procesfee: s.processFee,
        documentcharge: s.documentationCharge,
        formFee: s.gstAmount,
        gstAmount: s.gstAmount,
        disbursmentAmt: s.disbursementAmt,
        interestAmt: prev.overrideInterest ? prev.interestAmt : s.interestAmt,
        collectioncharge: s.collectionCharge,
        totalReturn: s.totalReturn,
        noOfInst: s.noOfIns,
        denomAmount: s.denomAmount,
        loanPlanPeriod: s.loanPlanPeriod,
        lateFeeAmt: computedLate,
      }));
    } catch (err) {
      setStatus({ type: 'warning', message: err.message });
    }
  }, [allLoanProducts, form]);

  useEffect(() => {
    if (skipNextRecalcRef.current) {
      skipNextRecalcRef.current = false;
      return undefined;
    }
    const t = setTimeout(() => {
      recalcLoan(form);
    }, 200);
    return () => clearTimeout(t);
  }, [
    form.prodAmo,
    form.intrestMethod,
    form.planMode,
    form.tpDuration,
    form.timePeriod,
    form.roi,
    form.procRate,
    form.gstRate,
    form.docRate,
    form.insurancefee,
    form.legalcharge,
    form.collectPer,
    form.intrestRate,
    form.roundOffAmount,
    form.lateFeeType,
    form.productId,
    form.overrideInterest,
    form.overrideInterest ? form.interestAmt : '',
  ]);

  async function applyCustomerPrefill(res, { overrideMobile = '', overrideAadhar = '', sourceLabel = '', seqOverride = null } = {}) {
    setPreviousLoans(res.previousLoans || []);
    if (res.member) {
      const gurRow = res.guarantors?.[0] || res.latestGuarantor || null;
      const effSeq = seqOverride || { formNo: form.formNo, appNo: form.appNo, loanId: form.loanId };
      const hydrated = hydrateFormFromRecord(res.member, { isEditMode: false, seq: effSeq, gurRow });
      const allowedBranchIds = new Set((lookups?.branches || []).map((b) => String(b.Branch_ID)));
      const useMemberBranch = !allowedBranchIds.size || allowedBranchIds.has(String(hydrated.branchId || ''));
      const effMobile = hydrated.mobile || overrideMobile || '';
      const effAadhar = hydrated.adharNo || overrideAadhar || '';
      lastAutoPrefillRef.current = { mobile: effMobile, adharNo: effAadhar };
      setForm((prev) => {
        const effProducts = (lookups?.loanProducts?.length ? lookups.loanProducts : lookups?.products) || [];
        const step4Defaults = prev.isEdit
          ? {}
          : buildNewStep4State(effProducts, lookups?.feeRates || [], lookups?.intRates || [], {
              loanStartDate: prev.loanStartDate || toIsoDateInput(new Date()),
              collectorId: hydrated.collectorId || hydrated.agentCode || prev.collectorId || '',
            });
        return {
          ...hydrated,
          ...step4Defaults,
          selectedCustomerId: res.member.Member_Id || prev.selectedCustomerId || '0',
          memberId: res.member.Member_Id || hydrated.memberId || prev.memberId || '',
          formNo: seqOverride?.formNo ? String(seqOverride.formNo) : prev.formNo,
          appNo: seqOverride?.appNo ? String(seqOverride.appNo) : prev.appNo,
          loanId: seqOverride?.loanId ? String(seqOverride.loanId) : (prev.loanId || ''),
          regDate: prev.regDate,
          loanStartDate: prev.loanStartDate || toIsoDateInput(new Date()),
          branchId: useMemberBranch ? hydrated.branchId : prev.branchId,
          branch: useMemberBranch ? hydrated.branch : prev.branch,
          centerId: useMemberBranch ? hydrated.centerId : prev.centerId,
          centerName: useMemberBranch ? hydrated.centerName : prev.centerName,
          mobile: effMobile,
          adharNo: effAadhar,
        };
      });
      if (Array.isArray(res.familyMembers)) setFamilyMembers(res.familyMembers);
      if (Array.isArray(res.yearlyIncomes)) setYearlyIncomes(res.yearlyIncomes);
      if (Array.isArray(res.guarantors)) setGuarantors(res.guarantors);
      if (Array.isArray(res.coApplicants)) setCoApplicants(res.coApplicants);
      if (Array.isArray(res.businessAccounts)) setBusinessAccounts(res.businessAccounts);
      if (Array.isArray(res.financialInstitutes)) setFinancialInstitutes(res.financialInstitutes);
      fetchDistricts(hydrated.presentStateCode, setPresentDistricts);
      fetchDistricts(hydrated.permanentStateCode, setPermanentDistricts);
      if (hydrated.gurPermanentState) fetchDistricts(hydrated.gurPermanentState, setGurPermDistricts);
      if (hydrated.presentPincode) fetchPostOffices(hydrated.presentPincode, setPresentPostOffices);
      if (hydrated.permanentPincode) fetchPostOffices(hydrated.permanentPincode, setPermanentPostOffices);
      if (sourceLabel) {
        setStatus({ type: 'info', message: `Customer details auto-filled for ${hydrated.name} (${res.member.Member_Id}) via ${sourceLabel}.` });
      }
      return true;
    }
    if (res.customer) {
      const c = res.customer;
      const resolvedMob = c.MobileNo || overrideMobile || form.mobile;
      lastAutoPrefillRef.current = { mobile: resolvedMob, adharNo: overrideAadhar || form.adharNo };
      setForm((prev) => ({
        ...prev,
        selectedCustomerId: c.MemberId || prev.selectedCustomerId || '0',
        name: c.Name || prev.name,
        fName: c.FatherName || prev.fName,
        motherName: c.MotherName || prev.motherName,
        mobile: resolvedMob,
        emailId: c.EmailId || prev.emailId,
        presentAddress: c.Address || prev.presentAddress,
        presentPincode: c.Pincode || prev.presentPincode,
      }));
      if (sourceLabel) {
        setStatus({ type: 'info', message: `Customer details auto-filled for ${c.Name} (${c.MemberId}) via ${sourceLabel}.` });
      }
      return true;
    }
    return false;
  }

  async function handleSelectCustomerPrefill(custMemId, seqOverride = null) {
    if (!custMemId || custMemId === '0') {
      lastAutoPrefillRef.current = { mobile: '', adharNo: '' };
      setPreviousLoans([]);
      setForm((prev) => ({
        ...prev,
        selectedCustomerId: '0',
        memberId: isAgainMode ? '' : (lookups?.nextMemberId || prev.memberId || ''),
      }));
      return;
    }
    setForm((prev) => ({ ...prev, selectedCustomerId: custMemId, memberId: custMemId }));
    try {
      const res = await apiFetch(`/api/members/register/customer-prefill?id=${encodeURIComponent(custMemId)}`);
      await applyCustomerPrefill(res, { sourceLabel: 'Select Customer', seqOverride });
    } catch (err) {
      setStatus({ type: 'warning', message: err.message });
    }
  }

  async function handleLookupByMobileOrAadhaar({ mobile = '', adharNo = '' }) {
    if (form.isEdit) return;
    const cleanMob = String(mobile || '').replace(/\D/g, '');
    const cleanAadhaar = String(adharNo || '').replace(/\D/g, '');
    if (cleanMob) {
      if (cleanMob.length !== 10 || lastAutoPrefillRef.current.mobile === cleanMob) return;
      lastAutoPrefillRef.current.mobile = cleanMob;
      try {
        const res = await apiFetch(`/api/members/register/customer-prefill?mobile=${encodeURIComponent(cleanMob)}`);
        await applyCustomerPrefill(res, { overrideMobile: cleanMob, sourceLabel: `Mobile No (${cleanMob})` });
      } catch (err) {
        setStatus({ type: 'warning', message: err.message });
      }
      return;
    }
    if (cleanAadhaar) {
      if (cleanAadhaar.length !== 12 || lastAutoPrefillRef.current.adharNo === cleanAadhaar) return;
      lastAutoPrefillRef.current.adharNo = cleanAadhaar;
      try {
        const res = await apiFetch(`/api/members/register/customer-prefill?adharNo=${encodeURIComponent(cleanAadhaar)}`);
        await applyCustomerPrefill(res, { overrideAadhar: cleanAadhaar, sourceLabel: `Aadhar No (${cleanAadhaar})` });
      } catch (err) {
        setStatus({ type: 'warning', message: err.message });
      }
    }
  }

  async function handleGuarantorPrefill(memId) {
    setForm((prev) => ({ ...prev, guarCustomerId: memId }));
    if (!memId || memId === '0') return;
    try {
      const res = await apiFetch(`/api/members/register/customer-prefill?id=${encodeURIComponent(memId)}`);
      if (res.member) {
        const m = res.member;
        const dobIso = toIsoDateInput(m.MdobIso || m.Mdob);
        setForm((prev) => ({
          ...prev,
          nomName: m.Name || '',
          nomDob: dobIso,
          nomAge: String(m.age || calcAgeFromDob(dobIso) || ''),
          guarFather: m.f_name || '',
          gurGender: (m.gender || '').toUpperCase(),
          guarMobile: m.mobile || '',
          gurAadharNo: m.AdharNo || '',
          gurPanNo: m.panno || '',
          guarAddress: m.Address || '',
          gurPermanentState: String(m.PresentStateCode || ''),
          gurPermanentDistrict: String(m.PresentDistrict || ''),
          gurPincode: m.PresentPincode || '',
        }));
        fetchDistricts(m.PresentStateCode, setGurPermDistricts);
      }
    } catch (err) {
      setStatus({ type: 'warning', message: err.message });
    }
  }

  async function runAutocomplete(q) {
    setSearchTerm(q);
    if (q.trim().length < 2) {
      setSearchHits([]);
      return;
    }
    try {
      const res = await apiFetch(`/api/members/register/search?q=${encodeURIComponent(q)}`);
      setSearchHits(res.rows || []);
    } catch {
      setSearchHits([]);
    }
  }

  async function pickExistingMember(hit) {
    setSearchHits([]);
    setSearchTerm(`${hit.Member_Id} â€” ${hit.Name}`);
    const initRes = await loadInit(hit.Member_Id, hit.appNo);
    if (isAgainMode) {
      await handleSelectCustomerPrefill(hit.Member_Id, initRes?.seq || null);
    }
    setStatus({ type: 'info', message: `Loaded member ${hit.Member_Id} (${hit.Name}).` });
  }

  async function handleAadhaarCheck() {
    setAadhaarBusy(true);
    try {
      const dbRes = await apiFetch(`/api/members/register/check-aadhaar?adharNo=${encodeURIComponent(aadhaarInput)}`);
      let apiInfo = '';
      try {
        const kycRes = await apiFetch('/api/members/register/kyc/aadhaar', {
          method: 'POST',
          body: JSON.stringify({ idNumber: aadhaarInput }),
        });
        apiInfo = verificationReport('Aadhaar', kycRes).message;
      } catch {
        apiInfo = 'External KYC check skipped.';
      }
      setAadhaarResult({ ...dbRes, apiInfo });
      if (!dbRes.hasActiveUnpaidLoan) {
        setForm((prev) => ({ ...prev, adharNo: aadhaarInput }));
      }
    } catch (err) {
      setStatus({ type: 'warning', message: err.message });
    } finally {
      setAadhaarBusy(false);
    }
  }

  async function handleValidatePan(panNo) {
    if (!panNo?.trim()) return setStatus({ type: 'warning', message: 'Enter PAN number first.' });
    try {
      const res = await apiFetch('/api/members/register/kyc/pan', {
        method: 'POST',
        body: JSON.stringify({ idNumber: panNo }),
      });
      setStatus(verificationReport('PAN', res));
    } catch (err) {
      setStatus({ type: 'warning', message: err.message });
    }
  }

  async function handleRunCibil() {
    setCibilBusy(true);
    try {
      const res = await apiFetch('/api/members/register/kyc/cibil', {
        method: 'POST',
        body: JSON.stringify({ name: cibilName, mobile: cibilMobile, inquiryPurpose: cibilPurpose }),
      });
      setCibilResult(verificationReport('CIBIL', res).message);
    } catch (err) {
      setCibilResult('CIBIL check Â· Failed Â· ' + err.message);
    } finally {
      setCibilBusy(false);
    }
  }

  const navigate = useNavigate();
  const [validationField, setValidationField] = useState('');
  const stepOptions = useMemo(() => {
    const centersForBranch = (lookups?.centers || []).filter((c) => String(c.Branch_ID) === String(form.branchId));
    const feeRatesForProduct = (lookups?.feeRates || []).filter((f) => !form.productId || String(f.ProductID) === String(form.productId));
    return {
      mode,
      centersForBranch,
      showDealer: mode === 'fix' || String(form.loanType || '').toUpperCase() === 'D',
      guarantors,
      feeRatesForProduct,
    };
  }, [lookups, form.branchId, form.productId, form.loanType, mode, guarantors]);

  function runWizardStepCheck(stepNum) {
    const res = validateWizardStepDetailed(stepNum, form, docs, stepOptions);
    if (res) {
      setValidationField(res.field || '');
      return res;
    }
    setValidationField('');
    return null;
  }

  // Keep Step 6 Mandate defaults synced to Step 4 loan EMI/tenure when no active mandate exists yet
  useEffect(() => {
    const sub = mandateContext?.subscription;
    const subSt = String(sub?.Status || '').toLowerCase();
    const hasActive = Boolean(sub && !['completed', 'revoked', 'failed', 'expired'].includes(subSt));
    if (hasActive) return;
    const d = computeStep6MandateDefaults(form);
    setMandateForm((prev) => ({
      ...prev,
      maxEmiAmount: prev.installmentMode === 'as presented' ? prev.maxEmiAmount : d.maxEmiAmount,
      startDate: d.startDate,
      endDate: d.endDate,
      notifEmiAmount: d.notifEmiAmount,
      executePaymentDate: prev.executePaymentDate || d.executePaymentDate,
    }));
  }, [form.denomAmount, form.loanStartDate, form.timePeriod, form.tpDuration, form.planMode, mandateContext]);

  // Auto-update Mandate Status on Step 6 while initiated/pending (picks up Setu webhook updates immediately)
  const mandateSubStatusLower = String(mandateContext?.subscription?.Status || '').toLowerCase();
  const mandateSubId = mandateContext?.subscription?.subscription_id || '';
  const mandateResolvedLoanId = mandateContext?.resolvedLoanId || form.loanId || (form.appNo ? `APP${form.appNo}` : '');

  useEffect(() => {
    if (showListOnly || (!isAgainMode && currentStep !== 6)) return undefined;
    if (!mandateSubId || !mandateResolvedLoanId) return undefined;
    if (!['initiated', 'pending'].includes(mandateSubStatusLower)) return undefined;

    const timer = setInterval(async () => {
      try {
        const res = await fetchMandateContext(form.branchId, mandateResolvedLoanId, form);
        const nextSt = String(res?.subscription?.Status || '').toLowerCase();
        if (nextSt === 'live') {
          setStatus({ type: 'success', message: `AutoPay Mandate is now LIVE! (${res.subscription.subscription_id})` });
        } else if (nextSt && nextSt !== mandateSubStatusLower) {
          setStatus({ type: 'info', message: `Mandate status updated: ${nextSt.toUpperCase()}` });
        }
      } catch { /* ignore background poll failures */ }
    }, 4000);
    return () => clearInterval(timer);
  }, [showListOnly, isAgainMode, currentStep, mandateSubId, mandateSubStatusLower, mandateResolvedLoanId, form, fetchMandateContext]);

  function handleStepNext(nextStep) {
    for (let s = 1; s < nextStep; s += 1) {
      if (s === 3) continue; // Step 3 has no mandatory (*) fields
      const errObj = runWizardStepCheck(s);
      if (errObj) {
        setCurrentStep(s);
        setStatus({ type: 'warning', message: errObj.message });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    setStatus({ type: '', message: '' });
    setCurrentStep(nextStep);
    if (nextStep === 6 && form.isEdit && (form.loanId || form.appNo)) {
      fetchMandateContext(form.branchId, form.loanId || `APP${form.appNo}`, form).catch(() => {});
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function buildRegistrationPayload(overrideForm = null) {
    const f = overrideForm || form;
    const branchCenter = lookups?.centers?.find((c) => String(c.Branch_ID) === String(f.branchId));
    const resolvedMemberId = (!f.isEdit && f.selectedCustomerId && f.selectedCustomerId !== '0')
      ? String(f.selectedCustomerId)
      : f.memberId;
    return {
      ...f,
      memberId: resolvedMemberId,
      centerId: f.centerId || branchCenter?.Center_code || '',
      centerName: f.centerName || branchCenter?.Center_Name || '',
      familyMembers,
      yearlyIncomes,
      guarantors,
      coApplicants,
      businessAccounts,
      financialInstitutes,
      docs,
    };
  }

  async function ensureApplicationSavedBeforeMandate() {
    if (form.isEdit && form.appNo) {
      return { memberId: form.memberId, appNo: form.appNo, loanId: form.loanId || '', formSnapshot: form };
    }
    const payload = buildRegistrationPayload();
    const res = await apiFetch('/api/members/register', { method: 'POST', body: JSON.stringify(payload) });
    startedAsNewRef.current = true;
    const nextForm = {
      ...form,
      isEdit: true,
      memberId: String(res.memberId || form.memberId || ''),
      appNo: String(res.appNo || form.appNo || ''),
      formNo: String(res.appNo || form.formNo || ''),
      loanId: String(res.loanId || form.loanId || ''),
    };
    setForm(nextForm);
    return { memberId: nextForm.memberId, appNo: nextForm.appNo, loanId: nextForm.loanId, formSnapshot: nextForm };
  }

  async function handleStep6CreateMandate() {
    setStatus({ type: '', message: '' });
    for (const s of [1, 2, 4, 5]) {
      const errObj = runWizardStepCheck(s);
      if (errObj) {
        setCurrentStep(s);
        setStatus({ type: 'warning', message: errObj.message });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    const chosenFrequency = mandateForm.installmentMode || 'selected';
    const effectiveMaxEmi = chosenFrequency === 'as presented'
      ? Number(mandateForm.maxEmiAmount || 0)
      : Number(form.denomAmount || mandateForm.maxEmiAmount || 0);
    if (!Number.isFinite(effectiveMaxEmi) || effectiveMaxEmi <= 0) {
      setStatus({ type: 'warning', message: 'Max EMI Amount must be greater than 0.' });
      return;
    }
    const startIso = isValidDdMmYyyy(mandateForm.startDate);
    const todayIso = istToday();
    if (!startIso) {
      setStatus({ type: 'warning', message: 'Invalid Start Date. Use ddMMyyyy format (e.g. 13122026).' });
      return;
    }
    if (startIso < todayIso) {
      setStatus({ type: 'warning', message: `Start Date (${mandateForm.startDate}) cannot be in the past.` });
      return;
    }
    const endIso = isValidDdMmYyyy(mandateForm.endDate);
    if (!endIso || endIso < startIso) {
      setStatus({ type: 'warning', message: 'Valid End Date (ddMMyyyy) on or after Start Date is required.' });
      return;
    }

    setMandateBusy(true);
    try {
      const saved = await ensureApplicationSavedBeforeMandate();
      const targetLoanId = mandateContext?.resolvedLoanId || saved.loanId || form.loanId || `APP${saved.appNo}`;
      const res = await apiFetch('/api/mandates/subscription/create', {
        method: 'POST',
        body: JSON.stringify({
          branchId: saved.formSnapshot.branchId,
          loanId: targetLoanId,
          maxEmiAmount: String(effectiveMaxEmi.toFixed(2)),
          startDate: mandateForm.startDate,
          endDate: mandateForm.endDate,
          installmentMode: chosenFrequency,
          bankAccountCode: mandateForm.bankAccountCode,
        }),
      });
      await fetchMandateContext(saved.formSnapshot.branchId, res.loanId || targetLoanId, saved.formSnapshot);
      setStatus({
        type: 'success',
        message: `${res.message || 'AutoPay Mandate created'} (Mandate ID: ${res.subscriptionId}, Status: ${String(res.status || 'initiated').toUpperCase()})`,
      });
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setMandateBusy(false);
    }
  }

  async function handleStep6SyncMandateStatus() {
    if (!mandateSubId || !mandateResolvedLoanId) return;
    setMandateBusy(true);
    try {
      const res = await apiFetch('/api/mandates/subscription/sync', {
        method: 'POST',
        body: JSON.stringify({ loanId: mandateResolvedLoanId, subscriptionId: mandateSubId }),
      });
      await fetchMandateContext(form.branchId, mandateResolvedLoanId, form);
      const st = String(res.status || '').toLowerCase();
      setStatus({
        type: st === 'live' ? 'success' : 'info',
        message: `${res.message || 'Mandate status updated'} (${String(res.status || '').toUpperCase()})`,
      });
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setMandateBusy(false);
    }
  }

  async function handleStep6SendPreDebit() {
    if (!mandateSubId || !mandateResolvedLoanId) return;
    if (mandateSubStatusLower !== 'live') {
      setStatus({ type: 'warning', message: 'Mandate must be LIVE before sending Pre-Debit Notification. Customer needs to authorize UPI mandate, then click "Update Mandate Status".' });
      return;
    }
    const amt = Number(mandateForm.notifEmiAmount || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      setStatus({ type: 'warning', message: 'Enter valid EMI Amount (> 0) for Pre-Debit Notification.' });
      return;
    }
    if (!String(mandateForm.executePaymentDate || '').trim()) {
      setStatus({ type: 'warning', message: 'Enter valid Execute Payment Date.' });
      return;
    }
    setMandateBusy(true);
    try {
      const res = await apiFetch('/api/mandates/predebit/send-notification', {
        method: 'POST',
        body: JSON.stringify({
          items: [{
            loanId: mandateResolvedLoanId,
            amount: String(amt),
            sequenceNumber: Number(mandateForm.sequenceNumber || 2),
            paidDate: mandateForm.executePaymentDate,
          }],
        }),
      });
      await fetchMandateContext(form.branchId, mandateResolvedLoanId, form);
      const first = res.results?.[0];
      if (first && !first.ok) {
        setStatus({ type: 'danger', message: first.message || res.message });
      } else {
        setStatus({ type: 'success', message: res.message || 'Pre-Debit Notification sent successfully!' });
      }
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setMandateBusy(false);
    }
  }

  async function handleStep6GetNotificationStatus() {
    if (!mandateResolvedLoanId) return;
    setMandateBusy(true);
    try {
      const res = await apiFetch('/api/mandates/predebit/refresh-notification-status', {
        method: 'POST',
        body: JSON.stringify({
          items: [{
            loanId: mandateResolvedLoanId,
            entryId: mandateContext?.latestNotification?.EntryId,
          }],
        }),
      });
      await fetchMandateContext(form.branchId, mandateResolvedLoanId, form);
      const first = res.results?.[0];
      if (first && !first.ok) {
        setStatus({ type: 'danger', message: first.message || res.message });
      } else {
        setStatus({
          type: 'success',
          message: `${res.message || 'Notification status updated'} (${String(first?.status || '').toUpperCase()})`,
        });
      }
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setMandateBusy(false);
    }
  }

  function addGuarantorToList() {
    if (!form.nomName?.trim() || !form.guarMobile?.trim()) {
      return setStatus({ type: 'warning', message: 'Guarantor Name and Mobile No are required to add.' });
    }
    setGuarantors((prev) => [
      ...prev,
      {
        guranterName: form.nomName,
        guranterRelation: form.relation,
        guranterDOB: form.nomDob,
        guranterAge: form.nomAge,
        guranterMobileNo: form.guarMobile,
        guranterAddress: form.guarAddress,
        guranterAdharNo: form.gurAadharNo,
        guranterPanNo: form.gurPanNo,
        pincode: form.gurPincode,
        gurantorgender: form.gurGender,
        guranterpermanentstate: form.gurPermanentState,
        guranterpermanentdistrict: form.gurPermanentDistrict,
        guarFather: form.guarFather,
      },
    ]);
    setStatus({ type: 'success', message: `Guarantor "${form.nomName}" added.` });
  }

  async function handleSubmit(e) {
    if (e) e.preventDefault();
    for (const s of [1, 2, 4, 5]) {
      const errObj = runWizardStepCheck(s);
      if (errObj) {
        setCurrentStep(s);
        setStatus({ type: 'warning', message: errObj.message });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    const isNewFlow = !form.isEdit || startedAsNewRef.current;
    if (isNewFlow && !mandateSubId && !skipMandate) {
      setCurrentStep(6);
      setStatus({ type: 'warning', message: 'Please click "Create AutoPay Mandate" or check "Skip Mandate" before Final Submit.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setBusy(true);
    try {
      const payload = buildRegistrationPayload();
      const res = await apiFetch('/api/members/register', { method: 'POST', body: JSON.stringify(payload) });
      if (isNewFlow) {
        startedAsNewRef.current = false;
        pendingReturnAfterSubmitRef.current = true;
        setStatus({
          type: 'success',
          message: res.loanId
            ? `Loan Application Submitted Successfully! Loan ID: ${res.loanId} | Member ID: ${res.memberId} | App No: ${res.appNo}`
            : res.message,
        });
        return;
      }
      setStatus({ type: 'success', message: res.message });
      await loadInit(payload.memberId, payload.appNo, { preserveList: true });
      await runListSearch(dateFiltered ? searchDate : '', searchMemberId);
      setPreviewOpen(true);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setBusy(false);
    }
  }

  const [searchDate, setSearchDate] = useState(() => toIsoDateInput(new Date()));
  const [dateFiltered, setDateFiltered] = useState(false);
  const [searchMemberId, setSearchMemberId] = useState('');
  const [listBusy, setListBusy] = useState(false);

  async function runListSearch(nextDate = dateFiltered ? searchDate : '', nextMember = searchMemberId) {
    setListBusy(true);
    try {
      const qs = new URLSearchParams();
      if (String(nextDate || '').trim()) qs.set('searchDate', String(nextDate).trim());
      if (String(nextMember || '').trim()) qs.set('memberId', String(nextMember).trim());
      const res = await apiFetch(`/api/members/register/list?${qs.toString()}`);
      setRecent(res.rows || []);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    } finally {
      setListBusy(false);
    }
  }

  async function handleStatusDismiss() {
    const shouldReturn = pendingReturnAfterSubmitRef.current;
    pendingReturnAfterSubmitRef.current = false;
    setStatus({ type: '', message: '' });
    if (!shouldReturn) return;
    if (isAgainMode) {
      navigate('/member-registration');
      return;
    }
    setSearchDate(toIsoDateInput(new Date()));
    setDateFiltered(false);
    setSearchMemberId('');
    setShowListOnly(true);
    setCurrentStep(1);
    await loadInit('', '', { preserveList: false });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleNewClick() {
    setStatus({ type: '', message: '' });
    setSearchDate(toIsoDateInput(new Date()));
    setDateFiltered(false);
    setSearchMemberId('');
    setShowListOnly(false);
    setCurrentStep(1);
    await loadInit();
  }

  async function handleViewRow(r) {
    try {
      await loadInit(r.Member_Id, r.appNo, { preserveList: true });
      setPreviewOpen(true);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function handleEditRow(r) {
    try {
      setShowListOnly(false);
      setCurrentStep(1);
      await loadInit(r.Member_Id, r.appNo, { preserveList: true });
      setStatus({ type: 'info', message: `Editing Application ${r.appNo} (${r.Name})` });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  async function handleDeleteRow(r) {
    if (!window.confirm('Are you sure you want to Remove this Record!')) return;
    try {
      const res = await apiFetch(`/api/members/register/${encodeURIComponent(r.Member_Id)}/${encodeURIComponent(r.appNo)}`, { method: 'DELETE' });
      setStatus({ type: 'success', message: res.message });
      await runListSearch(dateFiltered ? searchDate : '', searchMemberId);
    } catch (err) {
      setStatus({ type: 'danger', message: err.message });
    }
  }

  const pageTitle = isEditRoute
    ? 'UPDATE CUSTOMER DETAILS'
    : isAgainMode
      ? 'REPEAT CUSTOMER / LOAN AGAIN'
      : isFixMode
        ? 'FIXI LOAN APPLY FOR NEW CUSTOMER'
        : 'LOAN APPLY FOR NEW CUSTOMER';

  const stepLabelMap = {
    1: 'STEP 1',
    2: 'STEP 2',
    3: 'STEP 3',
    4: 'STEP 4',
    5: 'STEP 5',
    6: 'FINAL STEP',
  };
  const isRealEditMode = Boolean(form.isEdit && !startedAsNewRef.current);

  // SearchableSelect option lists matching DB
  const branchOpts = useMemo(
    () => [{ value: '', label: 'SELECT' }, ...(lookups?.branches || []).map((b) => ({ value: b.Branch_ID, label: b.Branch }))],
    [lookups]
  );

  const customerOpts = useMemo(() => {
    const map = new Map();
    for (const c of (lookups?.guarantorMembers || [])) {
      map.set(c.Member_Id, { value: c.Member_Id, label: String(c.memberdetail || c.Member_Id).replace(':', '-') });
    }
    for (const c of (lookups?.preRegisteredCustomers || [])) {
      if (!map.has(c.MemberId)) {
        map.set(c.MemberId, { value: c.MemberId, label: String(c.label || c.MemberId).replace(' : ', '-') });
      }
    }
    if (form.selectedCustomerId && form.selectedCustomerId !== '0' && !map.has(form.selectedCustomerId)) {
      map.set(form.selectedCustomerId, { value: form.selectedCustomerId, label: `${form.selectedCustomerId}-${form.name || form.selectedCustomerId}` });
    }
    return [{ value: '0', label: 'Select Member' }, ...Array.from(map.values())];
  }, [lookups, form.selectedCustomerId, form.name]);

  const genderOpts = useMemo(() => [
    { value: '', label: 'SELECT AN OPTION' },
    { value: 'MALE', label: 'MALE' },
    { value: 'FEMALE', label: 'FEMALE' },
    { value: 'OTHERS', label: 'OTHERS' },
  ], []);

  const stateOpts = useMemo(
    () => [{ value: '', label: 'SELECT' }, ...(lookups?.states || []).map((s) => ({ value: String(s.StateId), label: s.statename }))],
    [lookups]
  );

  const districtOpts = (list, curVal = '') => {
    const items = list.map((d) => ({ value: String(d.Id), label: d.DistrictName }));
    const curStr = String(curVal || '').trim();
    if (curStr && !items.some((i) => i.value === curStr)) {
      items.unshift({ value: curStr, label: curStr });
    }
    return [{ value: '', label: 'SELECT DISTRICT' }, ...items];
  };

  const postOfficeOpts = (list, curVal) => {
    const items = list.map((name) => ({ value: name, label: name }));
    if (curVal && !list.includes(curVal)) items.unshift({ value: curVal, label: curVal });
    return [{ value: '', label: 'SELECT POST OFFICE' }, ...items];
  };

  const agentOpts = useMemo(
    () => [{ value: '', label: 'SELECT AN OPTION' }, ...(lookups?.agents || []).map((a) => ({ value: a.FO_ID, label: a.FO_ID_Name }))],
    [lookups]
  );

  const relationOpts = useMemo(
    () => [{ value: '', label: 'SELECT AN OPTION' }, ...(lookups?.relations || []).map((r) => ({ value: r.Relation, label: r.Relation }))],
    [lookups]
  );

  const loanProductOpts = useMemo(
    () => [{ value: '', label: 'Select' }, ...allLoanProducts.map((p) => ({ value: p.ProductID, label: p.ProductID === 'P02' && /^fixed loan$/i.test(p.Prod_Name.trim()) ? 'Fixi Loan' : p.Prod_Name }))],
    [allLoanProducts]
  );

  const intRateOpts = useMemo(() => {
    const items = filteredIntRates.map((r) => ({ value: String(r.TotalIntrestPer), label: String(Number(r.TotalIntrestPer)) }));
    const curRoi = String(form.roi ?? '').trim();
    if (curRoi && !items.some((i) => i.value === curRoi || Number(i.value) === Number(curRoi))) {
      items.unshift({ value: curRoi, label: String(Number(curRoi)) });
    }
    return [{ value: '', label: 'Select Interest' }, ...items];
  }, [filteredIntRates, form.roi]);

  const feeRateOpts = useMemo(
    () => [
      { value: '', label: 'Select Deduction incl.GST' },
      ...filteredFeeRates.map((f) => {
        const tot = (Number(f.LoanProcFeesPer || 0) + Number(f.DocChargePer || 0));
        return {
          value: String(f.EntryId),
          label: tot.toFixed(2) + "% (Doc " + Number(f.DocChargePer) + "% incl. " + Number(f.GSTPer) + "% GST)",
          raw: f,
        };
      }),
    ],
    [filteredFeeRates]
  );

  const filteredRecent = useMemo(() => {
    const q = listFilter.trim().toLowerCase();
    if (!q) return recent;
    return recent.filter((r) =>
      String(r.appNo || '').toLowerCase().includes(q)
      || String(r.Member_Id || '').toLowerCase().includes(q)
      || String(r.Name || '').toLowerCase().includes(q)
      || String(r.mobile || '').toLowerCase().includes(q)
    );
  }, [recent, listFilter]);

  const showStep = (stepNo) => isAgainMode || currentStep === stepNo;

  return (
    <div className="nd-reg-page">
      <style>{LEGACY_REG_CSS}</style>

      {/* Top Page Header matching Screenshot 1 */}
      <div className="nd-reg-topbar">
        <h3 className="nd-reg-heading">{pageTitle}</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {!showListOnly && !isAgainMode && (
            <>
              <button
                type="button"
                className="btn btn-xs btn-default"
                onClick={() => { setShowListOnly(true); runListSearch(dateFiltered ? searchDate : '', searchMemberId); }}
              >
                Back to Customer List
              </button>
              <button
                type="button"
                className="btn btn-xs btn-default"
                onClick={handleNewClick}
              >
                + New
              </button>
              <button
                type="button"
                className="btn btn-xs btn-default"
                onClick={() => { setCibilName(form.name); setCibilMobile(form.mobile); setCibilResult(''); setCibilModalOpen(true); }}
              >
                CIBIL Score
              </button>
            </>
          )}
          <span style={{ fontSize: 12, fontWeight: 600, color: '#444' }}>
            {lookups?.serverTime || ''}
          </span>
        </div>
      </div>

      <StatusAlert type={status.type} message={status.message} onClose={handleStatusDismiss} />

      {!showListOnly && !isAgainMode && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
          <div className="nd-reg-step-heading" style={{ margin: 0 }}>
            {stepLabelMap[currentStep]}
            {isRealEditMode ? ` â€” EDITING APP #${form.appNo} (${form.memberId})` : ''}
          </div>
          {isRealEditMode && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {[
                { num: 1, label: '1. Customer' },
                { num: 2, label: '2. Guarantor' },
                { num: 3, label: '3. Business & Bank' },
                { num: 4, label: '4. Loan' },
                { num: 5, label: '5. Documents' },
                { num: 6, label: '6. Mandate' },
              ].map((st) => (
                <button
                  key={st.num}
                  type="button"
                  className={`btn btn-xs ${currentStep === st.num ? 'btn-warning' : 'btn-default'}`}
                  style={{ fontWeight: currentStep === st.num ? 700 : 500 }}
                  onClick={() => {
                    setStatus({ type: '', message: '' });
                    setCurrentStep(st.num);
                    if (st.num === 6 && (form.loanId || form.appNo)) fetchMandateContext(form.branchId, form.loanId || `APP${form.appNo}`, form).catch(() => {});
                  }}
                >
                  {st.label}
                </button>
              ))}
              <button
                type="button"
                className="btn btn-xs btn-primary"
                disabled={busy}
                style={{ fontWeight: 700, marginLeft: 4 }}
                onClick={() => handleSubmit()}
              >
                {busy ? 'Updating...' : 'Update Application'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Existing Member Autocomplete bar for Edit / Loan Again modes */}
      {!showListOnly && (isAgainMode || isEditRoute) && (
        <div className="panel panel-info" style={{ marginBottom: 14 }}>
          <div className="panel-heading"><h4 className="panel-title">Search Existing Member (Member ID / Name / App No)</h4></div>
          <div className="panel-body" style={{ position: 'relative' }}>
            <input
              className="form-control input-sm"
              placeholder="Type 2+ characters to search existing customer..."
              value={searchTerm}
              onChange={(e) => runAutocomplete(e.target.value)}
            />
            {searchHits.length > 0 && (
              <div style={{ position: 'absolute', left: 15, right: 15, zIndex: 100, background: '#fff', border: '1px solid #ccc', maxHeight: 200, overflowY: 'auto' }}>
                {searchHits.map((h, i) => (
                  <div key={`${h.Member_Id}_${h.appNo}_${i}`} style={{ padding: '6px 10px', borderBottom: '1px solid #eee', cursor: 'pointer' }} onClick={() => pickExistingMember(h)}>
                    <strong>{h.Member_Id}</strong> â€” {h.Name} (App: {h.appNo})
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= MULTI-STEP FORM CONTAINER ================= */}
      {!showListOnly && (
        <form onSubmit={handleSubmit} noValidate>
          {/* ----------------- STEP 1: CUSTOMER DETAILS ----------------- */}
          {showStep(1) && (
            <div className="nd-black-panel">
              <div className="nd-black-panel-head">
                <span>Customer Details</span>
              </div>
              <div className="nd-black-panel-body">
                <div className="row">
                  <div className="col-sm-3 form-group">
                    <label className="nd-lbl">FORM NO <span style={{ color: 'red' }}>*</span></label>
                    <input className="form-control" value={form.isEdit ? `APP${form.appNo}` : `APP${form.formNo}`} readOnly />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label className="nd-lbl">LOAN ID <span style={{ color: 'red' }}>*</span></label>
                    <input
                      id="step1-loan-id"
                      className="form-control"
                      style={{ fontWeight: 700, color: '#0369a1' }}
                      value={form.loanId || 'AUTO GENERATED'}
                      title="Generated immediately when starting Loan Registration and attached directly to Step 6 AutoPay Mandate"
                      readOnly
                    />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label className="nd-lbl">CUSTOMER ID</label>
                    <input
                      id="step1-customer-id"
                      className="form-control"
                      value={form.memberId || 'AUTO GENERATED'}
                      title="Reuses existing Customer ID for repeat/again loans"
                      readOnly
                    />
                  </div>
                  <div className="col-sm-3 form-group">
                    <label className="nd-lbl">BRANCH <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.branchId}
                      options={branchOpts}
                      placeholder="SELECT"
                      onChange={(val) => {
                        const b = lookups?.branches?.find((x) => String(x.Branch_ID) === String(val));
                        const c = lookups?.centers?.find((x) => String(x.Branch_ID) === String(val));
                        setForm({ ...form, branchId: val, branch: b?.Branch || '', centerId: c?.Center_code || '', centerName: c?.Center_Name || '' });
                      }}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">SELECT CUSTOMER {isAgainMode && <span style={{ color: 'red' }}>*</span>}</label>
                    <SearchableSelect
                      value={form.selectedCustomerId}
                      options={customerOpts}
                      placeholder="SELECT MEMBER"
                      onChange={(val) => handleSelectCustomerPrefill(val)}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">CUSTOMER NAME <span style={{ color: 'red' }}>*</span></label>
                    <input className="form-control" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                {previousLoans.length > 0 && (
                  <div className="alert alert-warning" style={{ padding: 8, fontSize: 12, marginBottom: 14 }}>
                    <strong>Active Loans for {form.memberId}:</strong>
                    <table className="table table-bordered table-condensed" style={{ marginTop: 6, marginBottom: 0, background: '#fff' }}>
                      <thead><tr><th>Loan ID</th><th>Plan</th><th>Disb Date</th><th>Status</th><th>Unpaid EMIs</th><th>Due Amount</th></tr></thead>
                      <tbody>
                        {previousLoans.map((pl) => (
                          <tr key={pl.LoanId}><td>{pl.LoanId}</td><td>{pl.Prod_Name}</td><td>{pl.DisbDate}</td><td>{pl.Loan_Status}</td><td>{pl.UnpaidEmis}</td><td>Rs. {pl.DueAmount}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GENDER <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.gender}
                      options={genderOpts}
                      placeholder="SELECT AN OPTION"
                      onChange={(val) => setForm({ ...form, gender: val })}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">DOB (DD-MM-YYYY) <span style={{ color: 'red' }}>*</span></label>
                    <input
                      type="date"
                      className="form-control"
                      value={form.mDob}
                      onChange={(e) => setForm({ ...form, mDob: e.target.value, age: calcAgeFromDob(e.target.value) })}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">FATHER <span style={{ color: 'red' }}>*</span></label>
                    <input className="form-control" value={form.fName} onChange={(e) => setForm({ ...form, fName: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">MOBILE NO <span style={{ color: 'red' }}>*</span></label>
                    <input
                      className="form-control"
                      maxLength={10}
                      value={form.mobile}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/\D/g, '').slice(0, 10);
                        setForm((prev) => ({ ...prev, mobile: clean }));
                        if (clean.length === 10) {
                          handleLookupByMobileOrAadhaar({ mobile: clean });
                        }
                      }}
                      onBlur={() => {
                        if (String(form.mobile || '').length === 10) {
                          handleLookupByMobileOrAadhaar({ mobile: form.mobile });
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">ALTERNATE MOBILE NO</label>
                    <input className="form-control" maxLength={10} value={form.altMobile} onChange={(e) => setForm({ ...form, altMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">EMAIL ID</label>
                    <input type="email" className="form-control" value={form.emailId} onChange={(e) => setForm({ ...form, emailId: e.target.value })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">
                      AADHAR NO <span style={{ color: 'red' }}>*</span>{' '}
                      <a href="#check-aadhaar" onClick={(e) => { e.preventDefault(); setAadhaarInput(form.adharNo); setAadhaarResult(null); setAadhaarModalOpen(true); }} style={{ marginLeft: 8, fontSize: 10, textTransform: 'none' }}>
                        [Check / Verify]
                      </a>
                    </label>
                    <input
                      className="form-control"
                      maxLength={12}
                      value={form.adharNo}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/\D/g, '').slice(0, 12);
                        setForm((prev) => ({
                          ...prev,
                          adharNo: clean,
                          identityNo: prev.identityPr === 'AADHAR CARD' ? clean : prev.identityNo,
                        }));
                        if (clean.length === 12) {
                          handleLookupByMobileOrAadhaar({ adharNo: clean });
                        }
                      }}
                      onBlur={() => {
                        if (String(form.adharNo || '').length === 12) {
                          handleLookupByMobileOrAadhaar({ adharNo: form.adharNo });
                        }
                      }}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">
                      PAN NO.{' '}
                      <a href="#verify-pan" onClick={(e) => { e.preventDefault(); handleValidatePan(form.panNo); }} style={{ marginLeft: 8, fontSize: 10, textTransform: 'none' }}>
                        [Verify]
                      </a>
                    </label>
                    <input className="form-control" maxLength={10} value={form.panNo} onChange={(e) => setForm({ ...form, panNo: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PRESENT RESIDENCE ADDRESS <span style={{ color: 'red' }}>*</span></label>
                    <textarea
                      className="form-control"
                      rows={2}
                      value={form.presentAddress}
                      onChange={(e) => {
                        const v = e.target.value.toUpperCase();
                        setForm((prev) => ({ ...prev, presentAddress: v, ...(prev.sameAsPresent ? { permanentAddress: v } : {}) }));
                      }}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PRESENT STATE CODE <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.presentStateCode}
                      options={stateOpts}
                      placeholder="SELECT"
                      onChange={(st) => {
                        fetchDistricts(st, setPresentDistricts);
                        if (form.sameAsPresent) fetchDistricts(st, setPermanentDistricts);
                        setForm((prev) => ({
                          ...prev,
                          presentStateCode: st,
                          presentDistrict: '',
                          ...(prev.sameAsPresent ? { permanentStateCode: st, permanentDistrict: '' } : {}),
                        }));
                      }}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PRESENT DISTRICT <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.presentDistrict}
                      options={districtOpts(presentDistricts, form.presentDistrict)}
                      placeholder="SELECT DISTRICT"
                      onChange={(d) => setForm((prev) => ({ ...prev, presentDistrict: d, ...(prev.sameAsPresent ? { permanentDistrict: d } : {}) }))}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">POST OFFICE <span style={{ color: 'red' }}>*</span></label>
                    {presentPostOffices.length > 0 ? (
                      <SearchableSelect
                        value={form.presentPostOffice}
                        options={postOfficeOpts(presentPostOffices, form.presentPostOffice)}
                        placeholder="SELECT POST OFFICE"
                        onChange={(po) => setForm((prev) => ({ ...prev, presentPostOffice: po, ...(prev.sameAsPresent ? { permanentPostOffice: po } : {}) }))}
                      />
                    ) : (
                      <input
                        className="form-control"
                        placeholder="ENTER POST OFFICE"
                        value={form.presentPostOffice}
                        onChange={(e) => {
                          const po = e.target.value.toUpperCase();
                          setForm((prev) => ({ ...prev, presentPostOffice: po, ...(prev.sameAsPresent ? { permanentPostOffice: po } : {}) }));
                        }}
                      />
                    )}
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PINCODE <span style={{ color: 'red' }}>*</span></label>
                    <input
                      className="form-control"
                      maxLength={6}
                      value={form.presentPincode}
                      onChange={(e) => {
                        const pin = e.target.value.replace(/\D/g, '').slice(0, 6);
                        if (pin.length === 6) {
                          fetchPostOffices(pin, setPresentPostOffices);
                          if (form.sameAsPresent) fetchPostOffices(pin, setPermanentPostOffices);
                        }
                        setForm((prev) => ({ ...prev, presentPincode: pin, presentPostOffice: '', ...(prev.sameAsPresent ? { permanentPincode: pin, permanentPostOffice: '' } : {}) }));
                      }}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">RESIDENCE TYPE <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.residenceCode}
                      options={[
                        { value: '', label: 'SELECT' },
                        { value: 'Owned', label: 'OWNED' },
                        { value: 'Rented', label: 'RENTED' },
                        { value: 'Parental', label: 'PARENTAL' },
                      ]}
                      placeholder="SELECT"
                      onChange={(v) => setForm({ ...form, residenceCode: v })}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">MARITAL STATUS <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.maritalStatus}
                      options={[
                        { value: '', label: 'SELECT MARITAL' },
                        { value: 'Married', label: 'MARRIED' },
                        { value: 'Unmarried', label: 'UNMARRIED' },
                        { value: 'Separated', label: 'SEPARATED' },
                        { value: 'Divorced', label: 'DIVORCED' },
                        { value: 'Widowed', label: 'WIDOWED' },
                      ]}
                      placeholder="SELECT MARITAL"
                      onChange={(v) => setForm({ ...form, maritalStatus: v })}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">OCCUPATION <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.occupation}
                      options={[
                        { value: '', label: 'SELECT' },
                        { value: 'Self-Employed', label: 'SELF-EMPLOYED' },
                        { value: 'Business', label: 'BUSINESS' },
                        { value: 'Salaried', label: 'SALARIED' },
                        { value: 'Agriculture', label: 'AGRICULTURE' },
                        { value: 'Housewife', label: 'HOUSEWIFE' },
                        { value: 'Student', label: 'STUDENT' },
                        { value: 'Other', label: 'OTHER' },
                      ]}
                      placeholder="SELECT"
                      onChange={(v) => setForm({ ...form, occupation: v })}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">MONTHLY FAMILY INCOME</label>
                    <input type="number" className="form-control" value={form.monthlyFamilyIncome} onChange={(e) => setForm({ ...form, monthlyFamilyIncome: e.target.value })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">MONTHLY FAMILY EXPENSES</label>
                    <input type="number" className="form-control" value={form.monthlyFamilyExpenses} onChange={(e) => setForm({ ...form, monthlyFamilyExpenses: e.target.value })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">REFERENCE NAME</label>
                    <input className="form-control" value={form.ref1Name} onChange={(e) => setForm({ ...form, ref1Name: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">REFERENCE NUMBER</label>
                    <input className="form-control" maxLength={10} value={form.ref1Mobile} onChange={(e) => setForm({ ...form, ref1Mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">REFERENCE NAME</label>
                    <input className="form-control" value={form.ref2Name} onChange={(e) => setForm({ ...form, ref2Name: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">REFERENCE NUMBER</label>
                    <input className="form-control" maxLength={10} value={form.ref2Mobile} onChange={(e) => setForm({ ...form, ref2Mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                  </div>
                </div>

                {/* Orange Same Address Strip matching Screenshot 3 */}
                <div className="nd-orange-bar">
                  <span>PERMANENT RESIDENCE ADDRESS SAME AS PRESENT RESIDENCE ADDRESS</span>
                  <input
                    type="checkbox"
                    checked={form.sameAsPresent}
                    onChange={(e) => {
                      const chk = e.target.checked;
                      if (chk) {
                        setPermanentDistricts(presentDistricts);
                        setPermanentPostOffices(presentPostOffices);
                        setForm((prev) => ({
                          ...prev,
                          sameAsPresent: true,
                          permanentAddress: prev.presentAddress,
                          permanentStateCode: prev.presentStateCode,
                          permanentDistrict: prev.presentDistrict,
                          permanentPostOffice: prev.presentPostOffice,
                          permanentPincode: prev.presentPincode,
                        }));
                      } else {
                        setForm((prev) => ({ ...prev, sameAsPresent: false }));
                      }
                    }}
                  />
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PERMANENT RESIDENCE ADDRESS <span style={{ color: 'red' }}>*</span></label>
                    <textarea
                      className="form-control"
                      rows={2}
                      value={form.permanentAddress}
                      disabled={form.sameAsPresent}
                      onChange={(e) => setForm({ ...form, permanentAddress: e.target.value.toUpperCase() })}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PERMANENT STATE CODE <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.permanentStateCode}
                      options={stateOpts}
                      placeholder="SELECT"
                      disabled={form.sameAsPresent}
                      onChange={(st) => {
                        fetchDistricts(st, setPermanentDistricts);
                        setForm({ ...form, permanentStateCode: st, permanentDistrict: '' });
                      }}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PERMANENT DISTRICT <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.permanentDistrict}
                      options={districtOpts(permanentDistricts, form.permanentDistrict)}
                      placeholder="SELECT DISTRICT"
                      disabled={form.sameAsPresent}
                      onChange={(d) => setForm({ ...form, permanentDistrict: d })}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">POST OFFICE <span style={{ color: 'red' }}>*</span></label>
                    {permanentPostOffices.length > 0 ? (
                      <SearchableSelect
                        value={form.permanentPostOffice}
                        options={postOfficeOpts(permanentPostOffices, form.permanentPostOffice)}
                        placeholder="SELECT POST OFFICE"
                        disabled={form.sameAsPresent}
                        onChange={(po) => setForm({ ...form, permanentPostOffice: po })}
                      />
                    ) : (
                      <input
                        className="form-control"
                        placeholder="ENTER POST OFFICE"
                        readOnly={form.sameAsPresent}
                        value={form.permanentPostOffice}
                        onChange={(e) => setForm({ ...form, permanentPostOffice: e.target.value.toUpperCase() })}
                      />
                    )}
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PINCODE <span style={{ color: 'red' }}>*</span></label>
                    <input
                      className="form-control"
                      maxLength={6}
                      value={form.permanentPincode}
                      disabled={form.sameAsPresent}
                      onChange={(e) => {
                        const pin = e.target.value.replace(/\D/g, '').slice(0, 6);
                        if (pin.length === 6) fetchPostOffices(pin, setPermanentPostOffices);
                        setForm({ ...form, permanentPincode: pin, permanentPostOffice: '' });
                      }}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">EMPLOYEE CODE <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.agentCode}
                      options={agentOpts}
                      placeholder="SELECT AN OPTION"
                      onChange={(val) => {
                        const a = lookups?.agents?.find((x) => x.FO_ID === val);
                        setForm({ ...form, agentCode: val, agentName: a?.Name || '' });
                      }}
                    />
                  </div>
                </div>

                {!isAgainMode && (
                  <div className="nd-nav-footer">
                    <button type="button" className="btn btn-default btn-sm" onClick={() => { setShowListOnly(true); runListSearch(dateFiltered ? searchDate : '', searchMemberId); }}>Back to List</button>{' '}
                    <button type="button" className="btn nd-btn-danger" onClick={() => handleStepNext(2)}>Next</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ----------------- STEP 2: GUARANTOR DETAILS (Screenshots 6â€“7) ----------------- */}
          {showStep(2) && (
            <div className="nd-black-panel">
              <div className="nd-black-panel-head"><span>Guarantor Details</span></div>
              <div className="nd-black-panel-body">
                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">SELECT CUSTOMER</label>
                    <SearchableSelect
                      value={form.guarCustomerId}
                      options={customerOpts}
                      placeholder="SELECT MEMBER"
                      onChange={(val) => handleGuarantorPrefill(val)}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR NAME</label>
                    <input className="form-control" value={form.nomName} onChange={(e) => setForm({ ...form, nomName: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR RELATION</label>
                    <SearchableSelect
                      value={form.relation}
                      options={relationOpts}
                      placeholder="SELECT AN OPTION"
                      onChange={(v) => setForm({ ...form, relation: v })}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR DOB</label>
                    <input type="date" className="form-control" value={form.nomDob} onChange={(e) => setForm({ ...form, nomDob: e.target.value, nomAge: calcAgeFromDob(e.target.value) })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR FATHER</label>
                    <input className="form-control" value={form.guarFather} onChange={(e) => setForm({ ...form, guarFather: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GENDER</label>
                    <SearchableSelect
                      value={form.gurGender}
                      options={[{ value: '', label: 'SELECT GENDER' }, { value: 'MALE', label: 'MALE' }, { value: 'FEMALE', label: 'FEMALE' }, { value: 'OTHERS', label: 'OTHERS' }]}
                      placeholder="SELECT GENDER"
                      onChange={(v) => setForm({ ...form, gurGender: v })}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR MOBILE NO</label>
                    <input className="form-control" maxLength={10} value={form.guarMobile} onChange={(e) => setForm({ ...form, guarMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">AADHAR NO</label>
                    <input className="form-control" maxLength={12} value={form.gurAadharNo} onChange={(e) => setForm({ ...form, gurAadharNo: e.target.value.replace(/\D/g, '').slice(0, 12) })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PAN NO.</label>
                    <input className="form-control" maxLength={10} value={form.gurPanNo} onChange={(e) => setForm({ ...form, gurPanNo: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR PERMANENT ADDRESS</label>
                    <textarea className="form-control" rows={2} value={form.guarAddress} onChange={(e) => setForm({ ...form, guarAddress: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR PERMANENT STATE</label>
                    <SearchableSelect
                      value={form.gurPermanentState}
                      options={stateOpts}
                      placeholder="SELECT"
                      onChange={(st) => {
                        fetchDistricts(st, setGurPermDistricts);
                        setForm({ ...form, gurPermanentState: st, gurPermanentDistrict: '' });
                      }}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR PERMANENT DISTRICT</label>
                    <SearchableSelect
                      value={form.gurPermanentDistrict}
                      options={districtOpts(gurPermDistricts, form.gurPermanentDistrict)}
                      placeholder="SELECT DISTRICT"
                      onChange={(d) => setForm({ ...form, gurPermanentDistrict: d })}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GUARANTOR PERMANENT PINCODE</label>
                    <input className="form-control" maxLength={6} value={form.gurPincode} onChange={(e) => setForm({ ...form, gurPincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
                  </div>
                </div>

                <div className="row">
                  <UploadThumbField label="PHOTO" docKey="gurPhoto" filename={docs.gurPhoto} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                  <UploadThumbField label="UPLOAD PAN" docKey="gurPan" filename={docs.gurPan} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                </div>
                <div className="row">
                  <UploadThumbField label="UPLOAD AADHAR (FRONT)" docKey="gurAadhaar" filename={docs.gurAadhaar} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                  <UploadThumbField label="UPLOAD AADHAR (BACK)" docKey="gurAadhaarB" filename={docs.gurAadhaarB} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                </div>

                <div style={{ marginTop: 4, marginBottom: 8 }}>
                  <button type="button" className="btn btn-success btn-sm" onClick={addGuarantorToList}>Add</button>
                </div>

                <div className="table-responsive" style={{ border: '1px solid #d8dde3', minHeight: 42 }}>
                  <table className="table table-bordered table-condensed" style={{ marginBottom: 0 }}>
                    {guarantors.length > 0 && (
                      <thead><tr><th>#</th><th>Name</th><th>Relation</th><th>Mobile</th><th>Father</th><th>Aadhaar</th><th>PAN</th><th>Action</th></tr></thead>
                    )}
                    <tbody>
                      {guarantors.map((g, idx) => (
                        <tr key={idx}>
                          <td>{idx + 1}</td>
                          <td>{g.guranterName ?? g.GuranterName}</td>
                          <td>{g.guranterRelation ?? g.GuranterRelation}</td>
                          <td>{g.guranterMobileNo ?? g.GuranterMobileNo}</td>
                          <td>{g.guarFather ?? g.GuarFather}</td>
                          <td>{g.guranterAdharNo ?? g.GuranterAdharNo}</td>
                          <td>{g.guranterPanNo ?? g.GuranterPanNo}</td>
                          <td><button type="button" className="btn btn-xs btn-danger" onClick={() => setGuarantors((p) => p.filter((_, i) => i !== idx))}>Remove</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {!isAgainMode && (
                  <div className="nd-nav-footer">
                    <button type="button" className="btn nd-btn-danger" onClick={() => setCurrentStep(1)}>Previous</button>
                    <button type="button" className="btn nd-btn-danger" onClick={() => handleStepNext(3)}>Next</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ----------------- STEP 3: BUSINESS & BANK DETAILS (Screenshot 8) ----------------- */}
          {showStep(3) && (
            <div className="nd-black-panel">
              <div className="nd-black-panel-head"><span>Business Details</span></div>
              <div className="nd-black-panel-body">
                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">NAME OF BUSINESS</label>
                    <input className="form-control" value={form.busNameEntity} onChange={(e) => setForm({ ...form, busNameEntity: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">LEGAL STATUS OF BUSINESS</label>
                    <SearchableSelect
                      value={form.busLegalStatus}
                      options={[
                        { value: '', label: 'SELECT' },
                        { value: 'Proprietorship', label: 'PROPRIETORSHIP' },
                        { value: 'Partnership Firm', label: 'PARTNERSHIP FIRM' },
                        { value: 'Propritorship LLP', label: 'PROPRIETORSHIP LLP' },
                        { value: 'One Person Company', label: 'ONE PERSON COMPANY' },
                        { value: 'Other', label: 'OTHER' },
                      ]}
                      placeholder="SELECT"
                      onChange={(v) => setForm({ ...form, busLegalStatus: v })}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PAN</label>
                    <input className="form-control" maxLength={10} value={form.busPanNo} onChange={(e) => setForm({ ...form, busPanNo: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">UDYAM CERTIFICATE/GST DETAILS</label>
                    <input className="form-control" value={form.busUdyamGstNo} onChange={(e) => setForm({ ...form, busUdyamGstNo: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">NO. OF EMPLOYEES</label>
                    <input className="form-control" value={form.busNoOfEmployee} onChange={(e) => setForm({ ...form, busNoOfEmployee: e.target.value.replace(/\D/g, '') })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">ADDRESS</label>
                    <textarea className="form-control" rows={2} value={form.busAddress} onChange={(e) => setForm({ ...form, busAddress: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PINCODE</label>
                    <input className="form-control" maxLength={6} value={form.busPincode} onChange={(e) => setForm({ ...form, busPincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">YEARS OF BUSINESS</label>
                    <input className="form-control" value={form.busOperationYears} onChange={(e) => setForm({ ...form, busOperationYears: e.target.value })} />
                  </div>
                </div>

                <div className="nd-sub-heading">Bank Details</div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">BANK NAME</label>
                    <input className="form-control" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">BANK HOLDER NAME</label>
                    <input className="form-control" value={form.bankAccName} onChange={(e) => setForm({ ...form, bankAccName: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">ACCOUNT NO</label>
                    <input className="form-control" value={form.bankAccNo} onChange={(e) => setForm({ ...form, bankAccNo: e.target.value })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">IFSC CODE</label>
                    <input className="form-control" maxLength={11} value={form.bankIfscCode} onChange={(e) => setForm({ ...form, bankIfscCode: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-12 form-group">
                    <label className="nd-lbl">BRANCH ADDRESS</label>
                    <input className="form-control" value={form.bankBranch} onChange={(e) => setForm({ ...form, bankBranch: e.target.value.toUpperCase() })} />
                  </div>
                </div>

                {!isAgainMode && (
                  <div className="nd-nav-footer">
                    <button type="button" className="btn nd-btn-danger" onClick={() => setCurrentStep(2)}>Previous</button>
                    <button type="button" className="btn nd-btn-danger" onClick={() => handleStepNext(4)}>Next</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ----------------- STEP 4: CUSTOMER LOAN DETAILS (Screenshots 9â€“13, 15) ----------------- */}
          {showStep(4) && (
            <div className="nd-black-panel">
              <div className="nd-black-panel-head"><span>Customer Loan Details</span></div>
              <div className="nd-black-panel-body">
                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">LOAN TYPE <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.productId}
                      options={loanProductOpts}
                      placeholder="SELECT"
                      onChange={(pid) => {
                        const patch = applyPlanSelection(allLoanProducts, pid, lookups?.feeRates || [], lookups?.intRates || [], form);
                        setForm({ ...form, ...patch });
                      }}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">LOAN AMOUNT <span style={{ color: 'red' }}>*</span></label>
                    <input className="form-control" value={form.prodAmo} onChange={(e) => setForm({ ...form, prodAmo: e.target.value.replace(/[^\d.]/g, '') })} />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">LOAN AMOUNT IN WORDS</label>
                    <input className="form-control" value={loanWords} readOnly />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">RATE OF INTEREST {fixi ? '(% ANNUAL) · OPTIONAL' : <span style={{ color: 'red' }}>*</span>}</label>
                    <SearchableSelect
                      value={fixi ? String(Number(form.roi)||'') : form.roi}
                      options={fixi ? [{value:'',label:'No interest'}, ...filteredIntRates.map(r=>({
                        value:String(Number(r.TotalIntrestPer)), label:Number(r.TotalIntrestPer)+'% annually'
                      }))] : intRateOpts}
                      placeholder="SELECT INTEREST"
                      onChange={(val) => {
                        if (fixi) {
                          setForm({...form,roi:val,intrestRate:val || '0',collectPer:'0'});
                          return;
                        }
                        const ir = filteredIntRates.find((r) => String(r.TotalIntrestPer) === String(val));
                        setForm({
                          ...form,
                          roi: val,
                          intrestRate: ir ? String(ir.AnnualIntrestPer) : '0',
                          collectPer: ir ? String(ir.CollectionPer) : '0',
                        });
                      }}
                    />
                  </div>
                </div>

                <div className="row">
                  <div className={fixi ? 'col-sm-12 form-group' : 'col-sm-6 form-group'}>
                    <label className="nd-lbl">MODE OF INSTALLMENTS <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.planMode}
                      options={fixi ? ['Daily','Weekly','Monthly'].map(value=>({value,label:value})) : [
                        { value: 'Daily', label: 'Daily' },
                        { value: 'Monthly', label: 'Monthly' },
                        ...(isFixMode ? [] : [{ value: 'Weekly', label: 'Weekly' }]),
                      ]}
                      placeholder="Daily"
                      uppercaseDisplay
                      onChange={(v) => setForm({ ...form, planMode: v, tpDuration: v })}
                    />
                  </div>
                  {fixi ? null : (<div className="col-sm-6 form-group">
                    <label className="nd-lbl">TIME PERIOD <span style={{ color: 'red' }}>*</span></label>
                    <input className="form-control" value={form.timePeriod} onChange={(e) => setForm({ ...form, timePeriod: e.target.value.replace(/[^\d.]/g, '') })} />
                  </div>)}
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">TOTAL DEDUCTION INCL. GST {fixi ? '· OPTIONAL' : <span style={{ color: 'red' }}>*</span>}</label>
                    <SearchableSelect
                      value={form.procFeeEntryId}
                      options={fixi ? [{value:'', label:'No deduction'}, ...feeRateOpts.slice(1)] : feeRateOpts}
                      placeholder={form.productId ? 'SELECT DEDUCTION INCL. GST' : 'SELECT LOAN TYPE FIRST'}
                      onChange={(entryId, opt) => {
                        const fr = opt?.raw;
                        setForm({
                          ...form,
                          procFeeEntryId: entryId,
                          procRate: fr ? String(fr.LoanProcFeesPer) : '0',
                          docRate: fr ? String(fr.DocChargePer) : '0',
                          gstRate: fr ? String(fr.GSTPer) : '0',
                        });
                      }}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">PROCESSING FEES</label>
                    <input className="form-control" value={form.procesfee} readOnly />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">GST FEE</label>
                    <input className="form-control" value={form.formFee} readOnly />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">DOCUMENTATION CHARGE</label>
                    <input className="form-control" value={form.documentcharge} readOnly />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">COLLECTION CHARGE</label>
                    <input className="form-control" value={form.collectioncharge} readOnly />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">INTREST METHOD</label>
                    <input className="form-control" value={form.intrestMethod} readOnly />
                  </div>
                </div>

                <div className="row">
                  {fixi ? null : (<div className="col-sm-6 form-group">
                    <label className="nd-lbl">INSURANCE FEES</label>
                    <input className="form-control" value={form.insurancefee} onChange={(e) => setForm({ ...form, insurancefee: e.target.value.replace(/[^\d.]/g, '') })} />
                  </div>)}
                  {fixi ? null : (<div className="col-sm-6 form-group">
                    <label className="nd-lbl">LEGAL CHARGE</label>
                    <input className="form-control" value={form.legalcharge} readOnly />
                  </div>)}
                </div>

                <div className="row">
                  <div className={fixi ? 'col-sm-12 form-group' : 'col-sm-6 form-group'}>
                    <label className="nd-lbl">DISBURSED AMOUNT</label>
                    <input className="form-control" value={form.disbursmentAmt} readOnly />
                  </div>
                  {fixi ? null : (<div className="col-sm-6 form-group">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label className="nd-lbl">INTEREST AMT <span style={{ color: 'red' }}>*</span></label>
                      <input
                        type="checkbox"
                        title="Enable manual Interest override"
                        checked={form.overrideInterest}
                        onChange={(e) => setForm({ ...form, overrideInterest: e.target.checked })}
                      />
                    </div>
                    <input
                      className="form-control"
                      readOnly={!form.overrideInterest}
                      value={form.interestAmt}
                      onChange={(e) => setForm({ ...form, interestAmt: e.target.value })}
                    />
                  </div>)}
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">TOTAL RETURN <span style={{ color: 'red' }}>*</span></label>
                    <input className="form-control" value={form.totalReturn} readOnly />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">INST AMOUNT <span style={{ color: 'red' }}>*</span></label>
                    <input className="form-control" value={form.denomAmount} readOnly />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">BOUNCE CHARGE TYPE <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.lateFeeType}
                      options={[
                        { value: '', label: 'Select' },
                        { value: 'Flat', label: 'Flat' },
                        { value: 'Percent', label: 'Percent' },
                      ]}
                      placeholder="SELECT"
                      onChange={(v) => setForm({ ...form, lateFeeType: v })}
                    />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">BOUNCE CHARGE AMOUNT <span style={{ color: 'red' }}>*</span></label>
                    <input className="form-control" value={form.lateFeeAmt} readOnly />
                  </div>
                </div>

                <div className="row">
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">LOAN START DATE <span style={{ color: 'red' }}>*</span></label>
                    <input type="date" className="form-control" value={form.loanStartDate} onChange={(e) => setForm({ ...form, loanStartDate: e.target.value })} />
                  </div>
                  <div className="col-sm-6 form-group">
                    <label className="nd-lbl">COLLECTOR <span style={{ color: 'red' }}>*</span></label>
                    <SearchableSelect
                      value={form.collectorId}
                      options={agentOpts}
                      placeholder="SELECT"
                      onChange={(v) => setForm({ ...form, collectorId: v })}
                    />
                  </div>
                </div>

                {!isAgainMode && (
                  <div className="nd-nav-footer">
                    <button type="button" className="btn nd-btn-danger" onClick={() => setCurrentStep(3)}>Previous</button>
                    <button type="button" className="btn nd-btn-danger" onClick={() => handleStepNext(5)}>Next</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ----------------- FINAL STEP (STEP 5): UPLOAD DOCUMENT (Screenshot 14) ----------------- */}
          {showStep(5) && (
            <div className="nd-black-panel">
              <div className="nd-black-panel-head"><span>Upload Document</span></div>
              <div className="nd-black-panel-body">
                <div className="row">
                  <UploadThumbField label="PHOTO" docKey="photo" filename={docs.photo} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                  <UploadThumbField label="UPLOAD PAN" docKey="pan" filename={docs.pan} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                </div>
                <div className="row">
                  <UploadThumbField label="UPLOAD AADHAR (FRONT)" docKey="aadhaar" filename={docs.aadhaar} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                  <UploadThumbField label="UPLOAD AADHAR (BACK)" docKey="aadhaarBack" filename={docs.aadhaarBack} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                </div>
                <div className="row">
                  <UploadThumbField label="SHOP" docKey="drivLic" filename={docs.drivLic} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                  <UploadThumbField label="UDYAM CERTIFICATE/GST" docKey="udyam" filename={docs.udyam} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                </div>
                <div className="row">
                  <UploadThumbField label="CHEQUE" docKey="cheque" filename={docs.cheque} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                  <UploadThumbField label="UPLOAD OTHER DOC" docKey="otherDoc" filename={docs.otherDoc} onUploaded={(k, v) => setDocs((d) => ({ ...d, [k]: v }))} onStatus={setStatus} />
                </div>

                {/* Optional Family & Yearly financials expander so child tables are preserved cleanly without clutter */}
                <details style={{ marginTop: 8, padding: '8px 10px', border: '1px solid #e1e5ea', borderRadius: 3 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#2b4a7c' }}>
                    Optional: Nominee, Family Members &amp; Yearly Turnover ({familyMembers.length} Family, {yearlyIncomes.length} Yearly)
                  </summary>
                  <div style={{ marginTop: 10 }}>
                    <div className="row">
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Nominee Name</label><input className="form-control" value={form.newNomName} onChange={(e) => setForm({ ...form, newNomName: e.target.value.toUpperCase() })} /></div>
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Nominee Relation</label><input className="form-control" value={form.newNomRelation} onChange={(e) => setForm({ ...form, newNomRelation: e.target.value.toUpperCase() })} /></div>
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Nominee Age</label><input className="form-control" value={form.newNomAge} onChange={(e) => setForm({ ...form, newNomAge: e.target.value.replace(/\D/g, '') })} /></div>
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Nominee Mobile</label><input className="form-control" value={form.newNomMobile} onChange={(e) => setForm({ ...form, newNomMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })} /></div>
                    </div>
                    <div className="row">
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Family Name</label><input className="form-control" value={familyDraft.familyName} onChange={(e) => setFamilyDraft({ ...familyDraft, familyName: e.target.value.toUpperCase() })} /></div>
                      <div className="col-sm-2 form-group"><label className="nd-lbl">Relation</label><input className="form-control" value={familyDraft.familyRelation} onChange={(e) => setFamilyDraft({ ...familyDraft, familyRelation: e.target.value.toUpperCase() })} /></div>
                      <div className="col-sm-2 form-group"><label className="nd-lbl">Age</label><input className="form-control" value={familyDraft.familyAge} onChange={(e) => setFamilyDraft({ ...familyDraft, familyAge: e.target.value })} /></div>
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Mobile</label><input className="form-control" value={familyDraft.familyMobileNo} onChange={(e) => setFamilyDraft({ ...familyDraft, familyMobileNo: e.target.value })} /></div>
                      <div className="col-sm-2 form-group" style={{ paddingTop: 22 }}>
                        <button type="button" className="btn btn-xs btn-primary" onClick={() => {
                          if (!familyDraft.familyName.trim()) return;
                          setFamilyMembers((p) => [...p, { ...familyDraft }]);
                          setFamilyDraft({ familyName: '', familyRelation: '', familyAge: '', familyMobileNo: '', familyAddress: '', familyOccupation: '', pincode: '' });
                        }}>Add Family</button>
                      </div>
                    </div>
                    <div className="row">
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Financial Year</label><input className="form-control" value={yearlyDraft.yearly} onChange={(e) => setYearlyDraft({ ...yearlyDraft, yearly: e.target.value })} /></div>
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Gross Sales</label><input type="number" className="form-control" value={yearlyDraft.grossSales} onChange={(e) => setYearlyDraft({ ...yearlyDraft, grossSales: e.target.value })} /></div>
                      <div className="col-sm-3 form-group"><label className="nd-lbl">Net Sales</label><input type="number" className="form-control" value={yearlyDraft.netSales} onChange={(e) => setYearlyDraft({ ...yearlyDraft, netSales: e.target.value })} /></div>
                      <div className="col-sm-3 form-group" style={{ paddingTop: 22 }}>
                        <button type="button" className="btn btn-xs btn-primary" onClick={() => {
                          if (!yearlyDraft.yearly.trim()) return;
                          setYearlyIncomes((p) => [...p, { ...yearlyDraft }]);
                          setYearlyDraft({ yearly: '', grossSales: '', netSales: '' });
                        }}>Add Yearly</button>
                      </div>
                    </div>
                  </div>
                </details>

                {!isAgainMode && (
                  <div className="nd-nav-footer">
                    <button type="button" className="btn nd-btn-danger" onClick={() => setCurrentStep(4)}>Previous</button>
                    <button type="button" id="btn-step5-next" className="btn nd-btn-danger" onClick={() => handleStepNext(6)}>Next</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ----------------- STEP 6 (FINAL STEP): AUTOPAY MANDATE & PRE-DEBIT SETUP (Image 2 Parity) ----------------- */}
          {showStep(6) && (
            <Step6MandatePanel
              form={form}
              mandateForm={mandateForm}
              setMandateForm={setMandateForm}
              mandateContext={mandateContext}
              skipMandate={skipMandate}
              setSkipMandate={setSkipMandate}
              mandateBusy={mandateBusy}
              busy={busy}
              isAgainMode={isAgainMode}
              isEditFlow={isRealEditMode}
              onCreateMandate={handleStep6CreateMandate}
              onUpdateMandateStatus={handleStep6SyncMandateStatus}
              onSendPreDebit={handleStep6SendPreDebit}
              onGetNotifStatus={handleStep6GetNotificationStatus}
              onPrev={() => setCurrentStep(5)}
              onPreview={() => setPreviewOpen(true)}
              onCopyLink={(url) => {
                navigator.clipboard?.writeText(url);
                setStatus({ type: 'info', message: 'Mandate authorization link copied to clipboard.' });
              }}
            />
          )}
        </form>
      )}

      {/* ================= PANEL VIEW: CUSTOMER DETAILS (.NET MemberRegistration.aspx LANDING PARITY) ================= */}
      {(showListOnly || isAgainMode) && (
        <div style={{ marginTop: 8 }}>
          <div style={{ background: '#fff', border: '1px solid #d5d8dc', borderRadius: 2, padding: '14px 16px', marginBottom: 14 }}>
            <div style={{ background: '#fffdf0', border: '1px solid #f7e4a6', borderRadius: 3, padding: '10px 14px', marginBottom: 14, fontSize: 11, color: '#78350f', textTransform: 'uppercase', fontWeight: 600 }}>
              <span style={{ background: '#f59e0b', color: '#fff', fontWeight: 700, padding: '2px 7px', borderRadius: 2, marginRight: 8, fontSize: 10 }}>NOTE!</span>
              YOU CAN SEARCH DETAILS OF MEMBERS BY DATE WISE IN THE FIRST BOX BY ENTERING OR YOU CAN SEARCH MEMBER DETAILS BY MEMBER ID WISE BY OTHER BOX
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <button
                  type="button"
                  id="btn-new-application"
                  className="btn btn-primary btn-sm"
                  style={{ padding: '6px 22px', fontWeight: 600, fontSize: 13 }}
                  onClick={handleNewClick}
                >
                  New
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <input
                  id="reg-search-date"
                  type="date"
                  className="form-control input-sm"
                  style={{ width: 155, height: 34 }}
                  max={toIsoDateInput(new Date())}
                  title="Pick a date to view submissions automatically"
                  value={searchDate}
                  onChange={(e) => {
                    const v = e.target.value;
                    const todayIsoVal = toIsoDateInput(new Date());
                    if (!v || v === todayIsoVal) {
                      setSearchDate(todayIsoVal);
                      setDateFiltered(false);
                      runListSearch('', searchMemberId);
                      return;
                    }
                    setSearchDate(v);
                    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
                      setDateFiltered(true);
                      runListSearch(v, searchMemberId);
                    }
                  }}
                />
                <input
                  id="reg-search-member"
                  type="text"
                  className="form-control input-sm"
                  style={{ width: 175, height: 34 }}
                  placeholder="Customer ID"
                  value={searchMemberId}
                  onChange={(e) => {
                    const v = e.target.value;
                    setSearchMemberId(v);
                    if (!v.trim()) {
                      runListSearch(dateFiltered ? searchDate : '', '');
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      runListSearch(dateFiltered ? searchDate : '', searchMemberId);
                    }
                  }}
                />
                {(dateFiltered || searchMemberId) && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={listBusy}
                      onClick={() => runListSearch(dateFiltered ? searchDate : '', searchMemberId)}
                    >
                      {listBusy ? '...' : 'Search'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-default btn-sm"
                      onClick={() => { setSearchDate(toIsoDateInput(new Date())); setDateFiltered(false); setSearchMemberId(''); runListSearch('', ''); }}
                    >
                      Today
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="nd-black-panel">
            <div className="nd-black-panel-head">
              <span>CUSTOMER DETAILS</span>
              <span style={{ fontSize: 11, fontWeight: 500, color: '#ddd' }}>
                {dateFiltered || searchMemberId ? `Search Results (${recent.length})` : `Today (${recent.length})`}
              </span>
            </div>
            <div style={{ padding: 12 }}>
              <div className="table-responsive">
                <table className="table table-bordered table-condensed" style={{ marginBottom: 0, fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: '#de3e07', color: '#ffffff' }}>
                      <th style={{ whiteSpace: 'nowrap' }}>CUSTOMER CODE</th>
                      <th style={{ whiteSpace: 'nowrap' }}>LOAN ID</th>
                      <th style={{ whiteSpace: 'nowrap' }}>APPLICATION NO</th>
                      <th style={{ whiteSpace: 'nowrap' }}>BRANCH</th>
                      <th style={{ whiteSpace: 'nowrap' }}>NAME</th>
                      <th style={{ whiteSpace: 'nowrap' }}>EMPLOYEE NAME</th>
                      <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>PRODUCT AMOUNT</th>
                      <th style={{ whiteSpace: 'nowrap' }}>STATUS</th>
                      <th style={{ whiteSpace: 'nowrap' }}>DATE</th>
                      <th style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>EDIT</th>
                      <th style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>DELETE</th>
                      <th style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>VIEW</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((r) => (
                      <tr key={`${r.Member_Id}_${r.appNo}`}>
                        <td style={{ color: '#330099' }}>{r.Member_Id}</td>
                        <td style={{ color: '#330099' }}>
                          {r.LoanId || <span style={{ color: '#9ca3af', fontSize: 11 }}>Pending Disb.</span>}
                        </td>
                        <td style={{ color: '#330099' }}>{r.appNo}</td>
                        <td style={{ color: '#330099' }}>{r.Branch}</td>
                        <td style={{ color: '#330099' }}>{r.Name}</td>
                        <td style={{ color: '#330099' }}>{r.Agent_Name || ''}</td>
                        <td style={{ textAlign: 'right', color: '#330099', fontVariantNumeric: 'tabular-nums' }}>
                          {Number(r.Prod_Amo || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ color: '#330099' }}>{String(r.mem_status || '').toUpperCase()}</td>
                        <td style={{ whiteSpace: 'nowrap', color: '#330099' }}>{r.regDateFmt || r.regDate}</td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-link btn-xs"
                            title="Edit Application"
                            style={{ color: '#0284c7', fontWeight: 700, padding: '0 4px' }}
                            onClick={() => handleEditRow(r)}
                          >
                            EDIT
                          </button>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-link btn-xs"
                            title="Delete"
                            style={{ color: '#6b7280', padding: '0 4px' }}
                            onClick={() => handleDeleteRow(r)}
                          >
                            &#128465;
                          </button>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-link btn-xs"
                            style={{ color: '#ea580c', fontWeight: 700, padding: '0 4px' }}
                            onClick={() => handleViewRow(r)}
                          >
                            VIEW
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!recent.length && (
                      <tr>
                        <td colSpan={12} className="text-center" style={{ padding: 14, color: '#555' }}>
                          {listBusy ? 'Searching...' : 'No records Found'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      <KycAndPreviewModals
        aadhaarModal={{ open: aadhaarModalOpen, input: aadhaarInput, setInput: setAadhaarInput, busy: aadhaarBusy, result: aadhaarResult }}
        onCloseAadhaar={() => setAadhaarModalOpen(false)}
        onApplyAadhaar={handleAadhaarCheck}
        cibilModal={{ open: cibilModalOpen, name: cibilName, setName: setCibilName, mobile: cibilMobile, setMobile: setCibilMobile, purpose: cibilPurpose, setPurpose: setCibilPurpose, busy: cibilBusy, result: cibilResult }}
        onCloseCibil={() => setCibilModalOpen(false)}
        onRunCibil={handleRunCibil}
        previewOpen={previewOpen}
        onClosePreview={() => setPreviewOpen(false)}
        onEditPreview={showListOnly ? () => {
          setPreviewOpen(false);
          setShowListOnly(false);
          setCurrentStep(1);
          setStatus({ type: 'info', message: `Editing Application ${form.appNo} (${form.name})` });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } : undefined}
        form={form}
        docs={docs}
        familyMembers={familyMembers}
        yearlyIncomes={yearlyIncomes}
        guarantors={guarantors}
      />
    </div>
  );
}
