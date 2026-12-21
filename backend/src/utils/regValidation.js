'use strict';

const { parseFlexibleDate } = require('./dates');

function cleanDigits(val) {
  return String(val || '').replace(/\D/g, '');
}

function isBlankChoice(val) {
  const s = String(val ?? '').trim();
  return !s || s === '0' || s.toLowerCase() === 'select';
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/**
 * Server-side enforcement of mandatory (*) Loan Registration fields matching
 * MemberRegistration.aspx / MemberFixLoanRegistration.aspx / MemberLoanAgainNew.aspx.
 */
function validateRegistrationPayload(payload = {}) {
  const isEdit = Boolean(payload.isEdit && payload.appNo);

  // Step 1: Customer Details (Client Type, Center & Registration Date are defaulted cleanly if omitted from UI)
  if (isBlankChoice(payload.branchId)) throw badRequest('Please select a Branch.');
  if (String(payload.regDate || '').trim() && !parseFlexibleDate(payload.regDate)) {
    throw badRequest('Valid Registration Date is required.');
  }
  if (!String(payload.name || '').trim()) throw badRequest('Customer Name is required.');
  if (isBlankChoice(payload.gender)) throw badRequest('Please select Gender.');
  if (!String(payload.mDob || '').trim() || !parseFlexibleDate(payload.mDob)) {
    throw badRequest('Valid Customer DOB is required.');
  }
  if (String(payload.loanType || '').toUpperCase() === 'D' && isBlankChoice(payload.dealerId)) {
    throw badRequest('Please Select Dealer !');
  }
  if (!String(payload.fName || '').trim()) throw badRequest('Father Name is required.');
  if (cleanDigits(payload.mobile).length !== 10) {
    throw badRequest('Valid 10-digit Mobile No is required.');
  }
  if (cleanDigits(payload.adharNo).length !== 12) {
    throw badRequest('Valid 12-digit Aadhar Number is required.');
  }
  const pan = String(payload.panNo || '').trim().toUpperCase();
  if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) {
    throw badRequest('Please enter valid PAN No (e.g. ABCDE1234F).');
  }

  if (!String(payload.presentAddress || '').trim()) throw badRequest('Present Residence Address is required.');
  if (isBlankChoice(payload.presentStateCode)) throw badRequest('Please select Present State Code.');
  if (!isEdit && isBlankChoice(payload.presentDistrict)) throw badRequest('Please select Present District.');
  if (cleanDigits(payload.presentPincode).length !== 6) {
    throw badRequest('Valid 6-digit Present Pincode is required.');
  }
  if (!isEdit && isBlankChoice(payload.residenceCode)) throw badRequest('Please select Residence Type.');
  if (!isEdit && isBlankChoice(payload.maritalStatus)) throw badRequest('Please select Marital Status.');
  if (!isEdit && isBlankChoice(payload.occupation)) throw badRequest('Please select Occupation.');

  if (!String(payload.permanentAddress || '').trim()) throw badRequest('Permanent Residence Address is required.');
  if (isBlankChoice(payload.permanentStateCode)) throw badRequest('Please select Permanent State Code.');
  if (!isEdit && isBlankChoice(payload.permanentDistrict)) throw badRequest('Please select Permanent District.');
  if (cleanDigits(payload.permanentPincode).length !== 6) {
    throw badRequest('Valid 6-digit Permanent Pincode is required.');
  }
  if (isBlankChoice(payload.agentCode)) throw badRequest('Please select Employee Code.');

  // Step 2: Guarantor Details (completely optional — validate format only if user enters values)
  const g0 = Array.isArray(payload.guarantors) && payload.guarantors.length ? payload.guarantors[0] : {};
  const gMob = payload.guarMobile || g0.guranterMobileNo || g0.GuranterMobileNo || '';
  const gAadhar = payload.gurAadharNo || g0.guranterAdharNo || g0.GuranterAdharNo || '';
  const gPin = payload.gurPincode || g0.gurPincode || g0.pincode || g0.Pincode || g0.GurPincode || '';

  if (String(gMob || '').trim() && cleanDigits(gMob).length !== 10) {
    throw badRequest('Valid 10-digit Guarantor Mobile No is required.');
  }
  if (String(gAadhar || '').trim() && cleanDigits(gAadhar).length !== 12) {
    throw badRequest('Valid 12-digit Guarantor Aadhar No is required.');
  }
  if (String(gPin || '').trim() && cleanDigits(gPin).length !== 6) {
    throw badRequest('Valid 6-digit Guarantor Pincode is required.');
  }

  // Step 4: Loan Details
  if (isBlankChoice(payload.productId)) throw badRequest('Please select Loan Type.');
  if (Number(payload.prodAmo || 0) <= 0) throw badRequest('Loan Amount must be greater than 0.');
  // Only the open-ended Fixi plan has an optional rate and no tenure.
  const fixi = payload.productId === 'P02' && payload.prodName === 'Fixi Loan';
  const missingRate = payload.roi === '' || payload.roi == null;
  if (missingRate ? !fixi : Number.isNaN(Number(payload.roi))) {
    throw badRequest('Rate of Interest is required.');
  }
  if (isBlankChoice(payload.planMode)) throw badRequest('Please select Mode of Installments.');
  if (!fixi && Number(payload.timePeriod || 0) <= 0) throw badRequest('Time Period must be greater than 0.');
  if (!isEdit) {
    if (payload.lateFeeType === '' || payload.lateFeeType === undefined || payload.lateFeeType === null) {
      throw badRequest('Please select Bounce Charge Type.');
    }
    if (payload.lateFeeAmt === '' || payload.lateFeeAmt === undefined || payload.lateFeeAmt === null || Number(payload.lateFeeAmt) < 0) {
      throw badRequest('Bounce Charge Amount is required.');
    }
    if (!String(payload.loanStartDate || '').trim() || !parseFlexibleDate(payload.loanStartDate)) {
      throw badRequest('Valid Loan Start Date is required.');
    }
    if (isBlankChoice(payload.collectorId)) throw badRequest('Please select Collector.');
  }

  // Step 5: Optional KYC Documents (Photo, Aadhaar Front/Back are optional)
}

module.exports = {
  validateRegistrationPayload,
};
