'use strict';
const {pool}=require('../config/db');
const {resolveCallerBranchScope}=require('../utils/branchScope');

module.exports=async function applicationForm(username,id){
  const {branches,allowedBranchIds:ids}=await resolveCallerBranchScope(username,'All',{defaultToFirst:false});
  if(!id){
    if(!ids.length)return {branches:[],applications:[]};
    const [applications]=await pool.query(`SELECT ID AS recordId,Branch_ID AS branchId,Member_Id AS memberId,Name AS name,appNo AS application
      FROM memberdetails WHERE Branch_ID IN (?) AND Member_Id<>'' AND appNo<>'' ORDER BY ID DESC`,[ids]);
    return {branches,applications};
  }
  if(!ids.length||!/^\d+$/.test(String(id)))throw Error('Application unavailable');
  const [[m]]=await pool.query(`SELECT m.*,
    (SELECT statename FROM tblstatemaster WHERE StateId=BINARY m.PresentStateCode LIMIT 1) AS stateName,
    (SELECT DistrictName FROM tbl_district WHERE Id=BINARY m.PresentDistrict AND StateId=BINARY m.PresentStateCode LIMIT 1) AS districtName
    FROM memberdetails m WHERE m.ID=? AND m.Branch_ID IN (?)`,[id,ids]);
  if(!m)throw Error('Application unavailable');
  const pair=[m.Member_Id,m.appNo];
  const [[[g={}]],[[d={}]],[[p={}]]]=await Promise.all([
    pool.query('SELECT * FROM tbl_guranterdetail WHERE MemberId=? AND AppId=? ORDER BY Id DESC LIMIT 1',pair),
    pool.query('SELECT Image_Path,GurPhoto_Path,RefferenceName,ReffMobNo FROM tbldocuments WHERE Member_Id=? AND AppNo=? ORDER BY id DESC LIMIT 1',pair),
    pool.query('SELECT LoanId,Disb_Date,PaymentMode FROM purchase_details WHERE Member_id=? AND appNo=? AND Branch_ID=? ORDER BY entryid DESC LIMIT 1',[...pair,m.Branch_ID])
  ]);
  const [[schedule={}]]=p.LoanId?await pool.query(`SELECT MAX(InsDate) AS closing,SUM(Total) AS total,COUNT(*) AS installments,
    (SELECT Total FROM loancarduser WHERE MemID=? AND loan_id=? ORDER BY sNo LIMIT 1) AS emi
    FROM loancarduser WHERE MemID=? AND loan_id=?`,[m.Member_Id,p.LoanId,m.Member_Id,p.LoanId]):[[]];
  const fields='ID Member_Id appNo Branch_ID Branch Name Mdob f_name gender Meritalstatus mobile AltMobile AdharNo panno NomName NomAge Relation NewNomneeName NewNomneeAge NewNomneeRelation Presentresidencaddress Address PresentPostOffice districtName stateName PresentPincode BusNameofentity BusTradeName BusAddress BusNatureOfBusiness BankName BankBranch BankaccNo BankIfscCode regDate Prod_Amo FormFee procesfee GSTAmount insurancefee DisbursmentAmt InterestAmt Collectioncharge PlanMode DenomAmount NoOfInst ROI'.split(' ');
  return {form:{...Object.fromEntries(fields.map(k=>[k,m[k]])),...d,...p,...schedule,
    guarantor:g.GuranterName||m.GuarenteerName,guarDob:g.GuranterDOB||m.Gurdob,guarFather:g.GuarFather||m.GuarFather,
    guarMobile:g.GuranterMobileNo||m.Guarant_Mobile||m.GurMobNo,guarPan:g.GuranterPanNo||m.GurPanno,
    guarAadhaar:g.GuranterAdharNo||m.GurAdharNo,guarAddress:g.Guranterpresentaddress||g.GuranterAddress||m.GurAddress,
    guarPin:g.Guranterpresentaddress?g.Guranterpresentpincode:g.Pincode}};
};
