/**
 * State shape, hydration helpers, age-from-DOB utilities, and step validation
 * aligned 1:1 with the live Loan Apply For New Customer multi-step ASP.NET UI & DB.
 */
import { apiFetch } from '../../api/client';
import { addCalendarDaysToIso, addCalendarMonthsToIso, formatDateIst, istToday } from '../../utils/dateIst';

export const BLANK_FORM = {
  isEdit: false,
  backDateEntry: false,
  formNo: '',
  appNo: '',
  loanId: '',
  memberId: '',
  selectedCustomerId: '0',
  clientType: 'Individual',
  ckycNoCustomer: '',
  loanType: 'I',
  branchId: '',
  branch: '',
  regDate: '',
  centerId: '',
  centerName: '',
  name: '',
  gender: '',
  mDob: '',
  age: '',
  dealerId: '',
  agencyName: '',
  agencyAddress: '',
  agencyMobileNo: '',
  agencyLoanRequired: '0',
  agencySanctionedAmount: '0',
  fName: '',
  motherName: '',
  mobile: '',
  altMobile: '',
  emailId: '',
  adharNo: '',
  panNo: '',
  voterId: '',
  placeOfBirth: '',
  citizenship: 'Indian',
  presentAddress: '',
  presentStateCode: '',
  presentDistrict: '',
  presentPostOffice: '',
  presentPincode: '',
  residenceCode: '',
  education: '',
  maritalStatus: '',
  occupation: '',
  yearsPresentAddress: '',
  noOfDependents: '',
  monthlyFamilyIncome: '',
  monthlyFamilyExpenses: '',
  ref1Name: '',
  ref1Mobile: '',
  ref2Name: '',
  ref2Mobile: '',
  sameAsPresent: false,
  permanentAddress: '',
  permanentStateCode: '',
  permanentDistrict: '',
  permanentPostOffice: '',
  permanentPincode: '',
  agentCode: '',
  agentName: '',
  companyName: '',

  // Optional Nominee Details
  newNomName: '',
  newNomRelation: '',
  newNomAge: '',
  newNomMobile: '',
  newNomAddress: '',
  newNomPincode: '',
  newNomAadhar: '',

  // Step 2: Guarantor Details
  guarCustomerId: '0',
  nomName: '',
  relation: '',
  nomDob: '',
  guarFather: '',
  nomAge: '',
  gurGender: '',
  guarMobile: '',
  guarAltMobile: '',
  gurAadharNo: '',
  gurPanNo: '',
  guarAddress: '',
  gurPermanentState: '',
  gurPermanentDistrict: '',
  gurPincode: '',
  gurPresentAddress: '',
  gurPresentState: '',
  gurPresentDistrict: '',
  gurPresentPincode: '',
  gurUdhyamNo: '',
  gurDrivLicNo: '',
  gurHouseNo: '',
  gurOtherDoc: '',

  // Co-Applicant fields (for Repeat Loan / Edit)
  guarenteerName: '',
  coAppName: '',
  coAppRel: '',
  coAppDob: '',
  coAppAge: '',
  coAppMob: '',
  coAppPhone: '',
  coAppFatherName: '',
  coAppGender: 'Male',
  coAppAddress: '',
  coAppState: '',
  coAppDistrict: '',
  coAppPincode: '',
  coAppAdharno: '',
  coAppPanno: '',
  coAppUdhyam: '',
  coAppDl: '',
  coAppHno: '',
  coAppOther: '',

  // Step 3: Business Details
  busNameEntity: '',
  busLegalStatus: '',
  busTradeName: '',
  busCkycNo: '',
  busPanNo: '',
  busUdyamGstNo: '',
  busGstNo: '',
  busNoOfEmployee: '',
  busAddress: '',
  busTelNo: '',
  busFaxNo: '',
  busOperationYears: '',
  busEmailId: '',
  busNatureBusiness: '',
  busPincode: '',
  busYearsStay: '',

  // Step 4: Customer Loan Details
  purpose: 'BUSINESS',
  loanTypeNew: '',
  productId: '',
  prodName: '',
  prodAmo: '0',
  yearlyInc: '100000-200000',
  identityPr: 'AADHAR CARD',
  identityNo: '',
  roi: '',
  intrestRate: '0',
  collectPer: '0',
  interestDuration: 'Annually',
  tpDuration: 'Daily',
  timePeriod: '0',
  loanPlanPeriod: '0',
  procFeeEntryId: '',
  procRate: '0',
  gstRate: '0',
  docRate: '0',
  gstInclProc: false,
  procesfee: '0.00',
  formFee: '0.00',
  gstAmount: '0.00',
  documentcharge: '0.00',
  collectioncharge: '0.00',
  intrestMethod: 'Flat',
  minLoan: '100',
  maxLoan: '10000000',
  insurancefee: '0',
  legalcharge: '0.00',
  planMode: 'Daily',
  compound: 'Annually',
  disbursmentAmt: '0.00',
  overrideInterest: false,
  interestAmt: '0.00',
  totalReturn: '0.00',
  noOfInst: '0',
  denomAmount: '0.00',
  roundOffAmount: '',
  lateFeeType: '',
  lateFeeAmt: '',
  bounceRate: '0',
  loanStartDate: '',
  collectorId: '',

  // Bank Details (shown in Step 3 under Bank Details)
  bankAccNo: '',
  bankAccName: '',
  bankName: '',
  bankBranch: '',
  bankIfscCode: '',

  // Step 5 (Final Step): Doc ref numbers
  gstDetails: '',
  memDlNo: '',
  memBillNo: '',
  otherDocNo: '',
};

export const BLANK_DOCS = {
  photo: '',
  pan: '',
  aadhaar: '',
  aadhaarBack: '',
  drivLic: '',
  udyam: '',
  cheque: '',
  otherDoc: '',
  rentAgr: '',
  electricity: '',
  passbook: '',
  gurPhoto: '',
  gurPan: '',
  gurAadhaar: '',
  gurAadhaarB: '',
  gurUdyam: '',
  gurDriv: '',
  gurRent: '',
  gurElect: '',
  gurOther: '',
  coAppPhoto: '',
  coAppPan: '',
  coAppAadhaar: '',
  coAppAadhaarB: '',
  coAppUdyam: '',
  coAppDriv: '',
  coAppRent: '',
  coAppElect: '',
  coAppOther: '',
};

export function toIsoDateInput(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const months = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
  const mmm = s.match(/^(\d{1,2})[-/]([A-Za-z]{3})[-/](\d{4})$/);
  if (mmm && months[mmm[2].toLowerCase()]) {
    return `${mmm[3]}-${months[mmm[2].toLowerCase()]}-${mmm[1].padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return formatDateIst(val);
}

const MONTHS_SHORT_LIST = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isoToDdMmYyyy(isoDate) {
  const s = toIsoDateInput(isoDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const [y, m, d] = s.split('-');
  return `${d}${m}${y}`;
}

export function isoToDdMmmYyyyDash(isoDate) {
  const s = toIsoDateInput(isoDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const [y, m, d] = s.split('-');
  const mName = MONTHS_SHORT_LIST[Number(m) - 1] || m;
  return `${d}-${mName}-${y}`;
}

export function isValidDdMmYyyy(val) {
  const m = /^(\d{2})(\d{2})(\d{4})$/.exec(String(val || '').trim());
  if (!m) return '';
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function computeStep6MandateDefaults(form = {}) {
  const today = istToday();
  const loanStart = toIsoDateInput(form.loanStartDate) || today;
  const startIso = loanStart >= today ? loanStart : today;
  const periods = Math.max(1, Math.round(Number(form.timePeriod || 1)));
  const unit = String(form.tpDuration || form.planMode || 'Monthly').trim().toLowerCase();
  let endIso;
  if (unit === 'daily') {
    endIso = addCalendarDaysToIso(loanStart, periods);
  } else if (unit === 'weekly') {
    endIso = addCalendarDaysToIso(loanStart, periods * 7);
  } else if (unit === 'annually') {
    endIso = addCalendarMonthsToIso(loanStart, periods * 12);
  } else {
    endIso = addCalendarMonthsToIso(loanStart, periods);
  }
  if (endIso < startIso) endIso = startIso;
  const tomorrowIso = addCalendarDaysToIso(today, 1);
  const emiStr = Number(form.denomAmount || 0) > 0 ? Number(form.denomAmount).toFixed(2) : '0.00';
  return {
    maxEmiAmount: emiStr,
    startDate: isoToDdMmYyyy(startIso),
    endDate: isoToDdMmYyyy(endIso),
    notifEmiAmount: emiStr,
    executePaymentDate: isoToDdMmmYyyyDash(tomorrowIso),
  };
}

export function calcAgeFromDob(dobIso) {
  if (!dobIso) return '';
  const parts = String(dobIso).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const [dy, dm, dd] = parts;
  const [ty, tm, td] = istToday().split('-').map(Number);
  let age = ty - dy;
  const mDiff = tm - dm;
  if (mDiff < 0 || (mDiff === 0 && td < dd)) age -= 1;
  return age >= 0 ? String(age) : '0';
}

export async function uploadInlineDocument(file, docKey) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('docKey', docKey);
  const res = await apiFetch('/api/members/register/upload-inline', { method: 'POST', body: fd });
  return res.filename;
}

export function mapDocumentsRow(docRow) {
  if (!docRow) return { ...BLANK_DOCS };
  return {
    photo: docRow.Image_Path || '',
    pan: docRow.PanCard_Path || '',
    aadhaar: docRow.Aadhaar_Path || '',
    aadhaarBack: docRow.AadhaarB_Path || '',
    drivLic: docRow.DrivLicPath || '',
    udyam: docRow.UdyamCertPath || '',
    cheque: docRow.Cheque_Path || '',
    otherDoc: docRow.OtherDocPath || '',
    rentAgr: docRow.RentAgrPath || '',
    electricity: docRow.ElectPath || '',
    passbook: docRow.Passbook_Path || '',
    gurPhoto: docRow.GurPhoto_Path || '',
    gurPan: docRow.GurPan_Path || '',
    gurAadhaar: docRow.GurAdhar_Path || '',
    gurAadhaarB: docRow.GurAadhaarB_Path || '',
    gurUdyam: docRow.GurUdyamCertPath || '',
    gurDriv: docRow.GurDrivLicPath || '',
    gurRent: docRow.GurRentAgrPath || '',
    gurElect: docRow.GurElect_Path || '',
    gurOther: docRow.GurOtherDocPath || '',
    coAppPhoto: docRow.CoAppImage_Path || '',
    coAppPan: docRow.CoAppPanCard_Path || '',
    coAppAadhaar: docRow.CoAppAadhaar_Path || '',
    coAppAadhaarB: docRow.CoAppAadhaarB_Path || '',
    coAppUdyam: docRow.CoAppUdyamCertPath || '',
    coAppDriv: docRow.CoAppDrivLicPath || '',
    coAppRent: docRow.CoAppRentAgrPath || '',
    coAppElect: docRow.CoAppElectPath || '',
    coAppOther: docRow.CoAppOtherDocPath || '',
  };
}

export function hydrateFormFromRecord(r, { isEditMode = false, seq = {}, docRow = null, gurRow = null } = {}) {
  const mDobIso = toIsoDateInput(r.MdobIso || r.Mdob);
  const nomDobIso = toIsoDateInput(r.Gurdob || r.Nomdob || gurRow?.GuranterDOB);
  const coAppDobIso = toIsoDateInput(r.CoAppDob);
  const todayIso = toIsoDateInput(new Date());
  const normGender = (v) => (/^(male|female|others)$/i.test(String(v || '').trim()) ? String(v).trim().toUpperCase() : String(v || ''));
  const normPan = (v) => (/^(n\/?a|nil|none|-+)$/i.test(String(v || '').trim()) ? '' : String(v || '').trim().toUpperCase());
  return {
    ...BLANK_FORM,
    isEdit: isEditMode,
    formNo: String(isEditMode ? (r.FormNo || '') : (seq.formNo || '')),
    appNo: String(isEditMode ? (r.appNo || '') : (seq.appNo || '')),
    loanId: String(isEditMode ? (r.LoanId || '') : (seq.loanId || '')),
    memberId: r.Member_Id || '',
    clientType: r.ClientType || 'Individual',
    ckycNoCustomer: r.CKYCNoCustomer || '',
    loanType: r.LoanType || 'I',
    branchId: String(r.Branch_ID || ''),
    branch: r.Branch || '',
    regDate: isEditMode ? (toIsoDateInput(r.regDate) || todayIso) : todayIso,
    centerId: String(r.Center_ID || ''),
    centerName: r.Center_Name || '',
    name: r.Name || '',
    gender: normGender(r.gender),
    mDob: mDobIso,
    age: String(r.age || calcAgeFromDob(mDobIso) || ''),
    dealerId: r.DealerId ? String(r.DealerId) : '',
    agencyName: r.AgencyName || '',
    agencyAddress: r.AgencyAdress || '',
    agencyMobileNo: r.AgencyMobileNo || '',
    agencyLoanRequired: String(r.AgencyLoanRequired || '0'),
    agencySanctionedAmount: String(r.AgencySanctionedAmount || '0'),
    fName: r.f_name || '',
    motherName: r.MotherName || '',
    mobile: r.mobile || '',
    altMobile: r.AltMobile || '',
    emailId: r.EmailId || '',
    adharNo: r.AdharNo || '',
    panNo: normPan(r.panno),
    voterId: r.VoterId || '',
    placeOfBirth: r.PlaceOfBirth || '',
    citizenship: r.Citizanship || 'Indian',
    presentAddress: r.Presentresidencaddress || r.Address || '',
    presentStateCode: String(r.PresentStateCode || ''),
    presentDistrict: String(r.PresentDistrict || ''),
    presentPostOffice: r.PresentPostOffice || '',
    presentPincode: r.PresentPincode || '',
    residenceCode: r.ResidenceCode || '',
    education: r.EducationName || '',
    maritalStatus: r.Meritalstatus || '',
    occupation: r.OccupationStudent || '',
    yearsPresentAddress: r.YearInpresentaddress || '',
    noOfDependents: r.Noofdependchildren || '',
    monthlyFamilyIncome: r.MonthlyFamilyIncome && Number(r.MonthlyFamilyIncome) > 0 ? String(r.MonthlyFamilyIncome) : '',
    monthlyFamilyExpenses: r.MonthlyFamilyExpensess && Number(r.MonthlyFamilyExpensess) > 0 ? String(r.MonthlyFamilyExpensess) : '',
    ref1Name: docRow?.RefferenceName || '',
    ref1Mobile: docRow?.ReffMobNo || '',
    permanentAddress: r.Permanantresidencaddress || r.Address || '',
    permanentStateCode: String(r.PermanentStateCode || ''),
    permanentDistrict: String(r.PermanentDistrict || ''),
    permanentPostOffice: r.PermanentPostOffice || '',
    permanentPincode: r.PermanantPincode || '',
    agentCode: r.Agent_Code || '',
    agentName: r.Agent_Name || '',
    companyName: r.CompanyName || '',
    newNomName: r.NewNomneeName || '',
    newNomRelation: r.NewNomneeRelation || '',
    newNomAge: r.NewNomneeAge || '',
    newNomMobile: r.NewNomneeMobileNo || '',
    newNomAddress: r.NewNomneeAddress || '',
    newNomPincode: r.NewNomneePincode || '',
    newNomAadhar: r.NewNomneeAadhar || '',
    nomName: r.NomName || gurRow?.GuranterName || '',
    relation: r.Relation || gurRow?.GuranterRelation || '',
    nomDob: nomDobIso,
    guarFather: r.GuarFather || gurRow?.GuarFather || '',
    nomAge: String(r.NomAge || r.GurAge || gurRow?.GuranterAge || ''),
    gurGender: normGender(r.Gurantorgender || gurRow?.Gurantorgender),
    guarMobile: r.Guarant_Mobile || r.GurMobNo || gurRow?.GuranterMobileNo || '',
    guarAltMobile: r.GuarAlternateMobNo || '',
    gurAadharNo: r.GurAdharNo || gurRow?.GuranterAdharNo || '',
    gurPanNo: normPan(r.GurPanno || gurRow?.GuranterPanNo),
    guarAddress: r.GuarAddress || r.GurAddress || gurRow?.GuranterAddress || '',
    gurPermanentState: String(gurRow?.Guranterpermanentstate || ''),
    gurPermanentDistrict: String(gurRow?.Guranterpermanentdistrict || ''),
    gurPincode: gurRow?.Pincode || '',
    gurUdhyamNo: r.GurGstDetails || gurRow?.GuranterUdhyamGst || '',
    gurDrivLicNo: r.GurMemDl || gurRow?.GuranterDrivingLicence || '',
    gurHouseNo: r.GurMemBillNo || gurRow?.GuranterHouseTaxBill || '',
    gurOtherDoc: r.GurOtherDocNo || gurRow?.GuranterOtherDoc || '',
    guarenteerName: r.GuarenteerName || '',
    coAppName: r.CoAppName || r.GuarenteerName || '',
    coAppRel: r.CoAppRel || '',
    coAppDob: coAppDobIso,
    coAppAge: String(r.CoAppAge || ''),
    coAppMob: r.CoAppMob || '',
    coAppAddress: r.CoAppAddress || '',
    coAppAdharno: r.CoAppAdharno || '',
    coAppPanno: r.CoAppPanno || '',
    busNameEntity: r.BusNameofentity || '',
    busLegalStatus: r.BusLegalStatus || '',
    busTradeName: r.BusTradeName || '',
    busCkycNo: r.CKYCNo || '',
    busPanNo: r.BusPan || '',
    busUdyamGstNo: r.Busudyamgstno || '',
    busGstNo: r.BusGSTNO || '',
    busNoOfEmployee: r.BusNoOfEmployee || '',
    busAddress: r.BusAddress || '',
    busTelNo: r.BusTelNo || '',
    busFaxNo: r.BusFaxNo || '',
    busOperationYears: r.BusYearInOperation || '',
    busEmailId: r.BusEmailId || '',
    busNatureBusiness: r.BusNatureOfBusiness || '',
    busPincode: r.BusPincode || '',
    busYearsStay: r.BusYearOfStay || '',
    purpose: r.purpose || 'BUSINESS',
    loanTypeNew: String(r.LoanTypeNew || ''),
    productId: String(r.ProductId || ''),
    prodName: r.Prod_Name || '',
    prodAmo: String(r.Prod_Amo || '0'),
    yearlyInc: r.YearlyInc || '100000-200000',
    identityPr: r.identity_pr || 'AADHAR CARD',
    identityNo: r.identitty_no || '',
    roi: r.ROI !== undefined && r.ROI !== null ? String(r.ROI) : '',
    intrestRate: String(r.IntrestRate || r.ROI || '0'),
    collectPer: String(r.CollectPer || '0'),
    interestDuration: r.InterestDuration || 'Annually',
    tpDuration: r.TPDuration || r.PlanMode || 'Daily',
    timePeriod: String(r.TimePeriod || '0'),
    loanPlanPeriod: String(r.LoanPeriod || '0'),
    procRate: String(r.ProcRate || '0'),
    gstRate: String(r.GSTRate || '0'),
    docRate: String(r.DocRate || '0'),
    procesfee: String(r.procesfee || '0.00'),
    formFee: String(r.FormFee || '0.00'),
    gstAmount: String(r.GSTAmount || r.FormFee || '0.00'),
    documentcharge: String(r.Documentcharge || '0.00'),
    collectioncharge: String(r.Collectioncharge || '0.00'),
    intrestMethod: r.IntrestMethod || 'Flat',
    minLoan: String(r.MinimumLoan || '100'),
    maxLoan: String(r.MaximumLoan || '10000000'),
    insurancefee: String(r.insurancefee || '0'),
    legalcharge: String(r.Legalcharge || '0.00'),
    planMode: r.PlanMode || 'Daily',
    compound: r.Compound || 'Annually',
    disbursmentAmt: String(r.DisbursmentAmt || '0.00'),
    interestAmt: String(r.InterestAmt || '0.00'),
    totalReturn: String(r.OriginalTotalReturn || '0.00'),
    noOfInst: String(r.NoOfInst || '0'),
    denomAmount: String(r.DenomAmount || '0.00'),
    roundOffAmount: Number(r.RoundOffAmount || 0) > 0 ? String(r.RoundOffAmount) : '',
    lateFeeType: r.LateFeeType || '',
    lateFeeAmt: r.LateFeeAmount ? String(r.LateFeeAmount) : '',
    bounceRate: String(r.BounceRate || '0'),
    loanStartDate: toIsoDateInput(r.LoanStartDate) || todayIso,
    collectorId: r.CollectorId || '',
    bankAccNo: r.BankaccNo || '',
    bankAccName: r.BankaccName || '',
    bankName: r.BankName || '',
    bankBranch: r.BankBranch || '',
    bankIfscCode: r.BankIfscCode || '',
    gstDetails: r.GstDetails || '',
    memDlNo: r.MemDl || '',
    memBillNo: r.MemBillNo || '',
    otherDocNo: r.OtherDocNo || '',
  };
}

export const DEFAULT_STEP4_FIELDS = {
  purpose: 'BUSINESS',
  loanTypeNew: '',
  productId: '',
  prodName: '',
  prodAmo: '0',
  roi: '',
  intrestRate: '0',
  collectPer: '0',
  interestDuration: 'Annually',
  tpDuration: 'Daily',
  timePeriod: '0',
  loanPlanPeriod: '0',
  procFeeEntryId: '',
  procRate: '0',
  gstRate: '0',
  docRate: '0',
  gstInclProc: false,
  procesfee: '0.00',
  formFee: '0.00',
  gstAmount: '0.00',
  documentcharge: '0.00',
  collectioncharge: '0.00',
  intrestMethod: 'Flat',
  minLoan: '100',
  maxLoan: '10000000',
  insurancefee: '0',
  legalcharge: '0.00',
  planMode: 'Daily',
  compound: 'Annually',
  disbursmentAmt: '0.00',
  overrideInterest: false,
  interestAmt: '0.00',
  totalReturn: '0.00',
  noOfInst: '0',
  denomAmount: '0.00',
  roundOffAmount: '',
  lateFeeType: '',
  lateFeeAmt: '',
  bounceRate: '0',
};

export function pickDefaultLoanProduct(prodList = [], isFixMode = false) {
  if (!Array.isArray(prodList) || !prodList.length) return null;
  if (isFixMode) {
    return prodList.find((p) => String(p.Prod_Name || '').toUpperCase().includes('FIX')) || prodList[0];
  }
  return (
    prodList.find((p) => String(p.Prod_Name || '').trim().toUpperCase() === 'BUSINESS')
    || prodList.find((p) => String(p.ProductID || '').trim().toUpperCase() === 'P01')
    || prodList[0]
  );
}

export function validateWizardStepDetailed(step, form, docs = {}, options = {}) {
  const isEdit = Boolean(form.isEdit && form.appNo);
  const mode = options.mode || 'new';
  const digits = (v) => String(v || '').replace(/\D/g, '');
  const isBlankChoice = (v) => {
    const s = String(v ?? '').trim();
    return !s || s === '0' || s.toLowerCase() === 'select';
  };

  if (step === 1) {
    if (isBlankChoice(form.branchId)) return { field: 'branchId', message: 'Please select a Branch.' };
    if (mode === 'again' && !isEdit && isBlankChoice(form.selectedCustomerId)) {
      return { field: 'selectedCustomerId', message: 'Please select an existing Customer.' };
    }
    if (!form.name?.trim()) return { field: 'name', message: 'Customer Name is required.' };
    if (isBlankChoice(form.gender)) return { field: 'gender', message: 'Please select Gender.' };
    if (!form.mDob?.trim()) return { field: 'mDob', message: 'Customer DOB is required.' };
    if ((mode === 'fix' || String(form.loanType || '').toUpperCase() === 'D') && options.showDealer && isBlankChoice(form.dealerId)) {
      return { field: 'dealerId', message: 'Please Select Dealer !' };
    }
    if (!form.fName?.trim()) return { field: 'fName', message: 'Father Name is required.' };
    if (digits(form.mobile).length !== 10) return { field: 'mobile', message: 'Valid 10-digit Mobile No is required.' };
    if (digits(form.adharNo).length !== 12) return { field: 'adharNo', message: 'Valid 12-digit Aadhar Number is required.' };
    const pan = String(form.panNo || '').trim().toUpperCase();
    if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) {
      return { field: 'panNo', message: 'Please enter valid PAN No (e.g. ABCDE1234F).' };
    }
    if (!form.presentAddress?.trim()) return { field: 'presentAddress', message: 'Present Residence Address is required.' };
    if (isBlankChoice(form.presentStateCode)) return { field: 'presentStateCode', message: 'Please select Present State Code.' };
    if (!isEdit && isBlankChoice(form.presentDistrict)) return { field: 'presentDistrict', message: 'Please select Present District.' };
    if (!isEdit && !String(form.presentPostOffice || '').trim()) return { field: 'presentPostOffice', message: 'Please select or enter Present Post Office.' };
    if (digits(form.presentPincode).length !== 6) return { field: 'presentPincode', message: 'Valid 6-digit Present Pincode is required.' };
    if (!isEdit && isBlankChoice(form.residenceCode)) return { field: 'residenceCode', message: 'Please select Residence Type.' };
    if (!isEdit && isBlankChoice(form.maritalStatus)) return { field: 'maritalStatus', message: 'Please select Marital Status.' };
    if (!isEdit && isBlankChoice(form.occupation)) return { field: 'occupation', message: 'Please select Occupation.' };
    if (!form.permanentAddress?.trim()) return { field: 'permanentAddress', message: 'Permanent Residence Address is required.' };
    if (isBlankChoice(form.permanentStateCode)) return { field: 'permanentStateCode', message: 'Please select Permanent State Code.' };
    if (!isEdit && isBlankChoice(form.permanentDistrict)) return { field: 'permanentDistrict', message: 'Please select Permanent District.' };
    if (!isEdit && !String(form.permanentPostOffice || '').trim()) return { field: 'permanentPostOffice', message: 'Please select or enter Permanent Post Office.' };
    if (digits(form.permanentPincode).length !== 6) return { field: 'permanentPincode', message: 'Valid 6-digit Permanent Pincode is required.' };
    if (isBlankChoice(form.agentCode)) return { field: 'agentCode', message: 'Please select Employee Code.' };
  }

  if (step === 2) {
    // Guarantor Details are optional: only check format if the user entered partial digits
    const gList = Array.isArray(options.guarantors) ? options.guarantors : [];
    const hasDraft = Boolean(
      form.nomName?.trim() || form.relation?.trim() || form.guarMobile?.trim() || form.gurAadharNo?.trim() || form.guarAddress?.trim()
    );
    const g0 = gList[0] || {};
    const useListRow = gList.length > 0 && !hasDraft;
    const gMob = useListRow ? (g0.guranterMobileNo || g0.GuranterMobileNo) : form.guarMobile;
    const gAadhar = useListRow ? (g0.guranterAdharNo || g0.GuranterAdharNo) : form.gurAadharNo;
    const gPin = useListRow ? (g0.gurPincode || g0.pincode || g0.Pincode) : form.gurPincode;

    if (String(gMob || '').trim() && digits(gMob).length !== 10) return { field: 'guarMobile', message: 'Valid 10-digit Guarantor Mobile No is required.' };
    if (String(gAadhar || '').trim() && digits(gAadhar).length !== 12) return { field: 'gurAadharNo', message: 'Valid 12-digit Guarantor Aadhar No is required.' };
    if (String(gPin || '').trim() && digits(gPin).length !== 6) return { field: 'gurPincode', message: 'Valid 6-digit Guarantor Pincode is required.' };
  }

  if (step === 4) {
    if (isBlankChoice(form.productId)) return { field: 'productId', message: 'Please select Loan Type.' };
    if (Number(form.prodAmo || 0) <= 0) return { field: 'prodAmo', message: 'Loan Amount must be greater than 0.' };
    if (form.prodName === 'Fixi Loan') {
      if (!/^\d+(\.\d{1,2})?$/.test(String(form.roi || '0'))) return { field:'roi', message:'Select a valid annual interest rate.' };
    } else {
      if (form.roi === '' || form.roi === undefined || form.roi === null || Number.isNaN(Number(form.roi))) {
        return { field: 'roi', message: 'Rate of Interest is required.' };
      }
      if (isBlankChoice(form.planMode)) return { field: 'planMode', message: 'Please select Mode of Installments.' };
      if (Number(form.timePeriod || 0) <= 0) return { field: 'timePeriod', message: 'Please enter valid Time Period so Installments can be calculated.' };
      if (options.feeRatesForProduct?.length > 0 && !isEdit && isBlankChoice(form.procFeeEntryId)) {
        return { field: 'procFeeEntryId', message: 'Please select Total Deduction Incl. GST.' };
      }
      if (form.interestAmt === '' || Number.isNaN(Number(form.interestAmt))) {
        return { field: 'interestAmt', message: 'Interest Amount is required.' };
      }
      if (Number(form.totalReturn || 0) <= 0) return { field: 'totalReturn', message: 'Total Return is required.' };
      if (Number(form.denomAmount || 0) <= 0) return { field: 'denomAmount', message: 'Installment Amount is required.' };
    }
    if (!isEdit) {
      if (form.lateFeeType === '' || form.lateFeeType === undefined || form.lateFeeType === null) {
        return { field: 'lateFeeType', message: 'Please select Bounce Charge Type.' };
      }
      if (form.lateFeeAmt === '' || form.lateFeeAmt === undefined || form.lateFeeAmt === null || Number(form.lateFeeAmt) < 0) {
        return { field: 'lateFeeAmt', message: 'Bounce Charge Amount is required.' };
      }
      if (!form.loanStartDate?.trim()) return { field: 'loanStartDate', message: 'Loan Start Date is required.' };
      if (isBlankChoice(form.collectorId)) return { field: 'collectorId', message: 'Please select Collector.' };
    }
  }

  return null;
}

export function validateWizardStep(step, form, docs = {}, options = {}) {
  return validateWizardStepDetailed(step, form, docs, options)?.message || '';
}
