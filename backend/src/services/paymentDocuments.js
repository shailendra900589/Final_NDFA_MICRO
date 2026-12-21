'use strict';
const { pool } = require('../config/db');
const { resolveCallerBranchScope } = require('../utils/branchScope');

function decode(files=[]) {
  if (!Array.isArray(files) || files.length>10) throw new Error('Maximum 10 documents.');
  let size=0;
  return files.map(f=>{
    const name=String(f.name||'').replace(/[\\/\x00-\x1f]/g,'_');
    const bytes=Buffer.from(typeof f.data==='string'?f.data:'','base64');
    size+=bytes.length;
    const valid=(/\.pdf$/i.test(name) && bytes.subarray(0,5).toString()==='%PDF-') ||
      (/\.jpe?g$/i.test(name) && bytes.subarray(0,3).toString('hex')==='ffd8ff') ||
      (/\.png$/i.test(name) && bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a');
    if (!valid || name.length>200 || size>5242880) throw new Error('Invalid document. Use PDF, JPEG or PNG up to 5 MB total.');
    return {name,bytes};
  });
}
async function read(req, receipt=false) {
  const table = receipt ? 'receipt_voucher_files' : 'payment_voucher_files';
  const {allowedBranchIds}=await resolveCallerBranchScope(req.session.username,'All');
  const modes=req.paymentModes || ['cash','bank'];
  if (!allowedBranchIds.length || !modes.length) return [];
  const {branch,mode,voucher}=req.query;
  const id=req.params.id;
  if (!id && (typeof branch!=='string' || !modes.includes(mode) || !/^\d+$/.test(String(voucher)))) return [];
  const [rows]=await pool.query(
    'SELECT id,filename AS name'+(id?',content':'')+' FROM '+table+' WHERE branch_id IN (?) AND payment_mode IN (?) AND '+
    (id?'id=?':'branch_id=? AND payment_mode=? AND JSON_CONTAINS(vouchers,?)'),
    [allowedBranchIds,modes,...(id?[id]:[branch,mode,String(Number(voucher))])]);
  return rows;
}
module.exports={decode,read};
