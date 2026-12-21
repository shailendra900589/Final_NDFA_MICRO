"use strict";
const { pool } = require("../config/db");
const { getMenuForUser } = require("../services/menuService");
const { resolveCallerBranchScope } = require("../utils/branchScope");

function permits(menu, req) {
  const [area, action, key] = req.path.toLowerCase().split("/").slice(1);
  const read = ["GET", "HEAD"].includes(req.method);
  const ids = new Set(
    menu.flatMap((m) => m.children.map((c) => Number(c.urlId))),
  );
  const main = (id) => menu.some((m) => Number(m.mId) === id);
  const has = (...keys) => keys.some((k) => ids.has(k));
  const registration = has(2, 34);
  switch (area) {
    case "permissions":
      return has(25);
    case "users":
      return has(22);
    case "masters":
      return has(
        {
          company: 15,
          branches: 16,
          designations: 18,
          "loan-types": 19,
          "soft-timing": 20,
          "back-date": 21,
          others: 24,
          "loan-plan-master": 57,
          "sms-email": 1110,
        }[action],
      );
    case "disbursement":
      return has(5) && action !== "request";
    case "dashboard":
      return action === "summary" && main(1);
    case "members":
      if (has(5) && ["calculate-loan", "docs", "approvals"].includes(action))
        return true;
      if (action === "account-heads")
        return registration || has(5, 6, 7, 12, 1121);
      if (action === "register" && !key && !read)
        return req.body?.isEdit && req.body.appNo ? has(34) : has(2);
      if (req.method === "DELETE") return action === "register" && has(34);
      return (
        registration &&
        [
          "register",
          "districts",
          "post-offices",
          "calculate-loan",
          "lookups",
        ].includes(action)
      );
    case "recovery":
      if (action === "branch-init") return has(6);
      if (action === "init") return has(5, 6, 7, 12, 1121);
      if (action === "settlement")
        return key === "request"
          ? has(1121)
          : ["pending-requests", "submit"].includes(key)
            ? has(12)
            : has(12, 1121);
      if (
        ["submit", "extra-amount"].includes(action) &&
        !read &&
        !has(7) &&
        (req.body?.isBranchRecovery !== true ||
          req.body?.individualCollection !== true)
      )
        return false;
      return (
        has(6, 7) &&
        ["filters", "bind", "submit", "extra-amount"].includes(action)
      );
    case "mandates":
      if (req.query.branchEmi === "1") {
        if (!has(6) || String(req.session.role_id) !== "2") return false;
        return action === "subscription"
          ? (read ? ["init","loan"] : ["create","sync","delete","revoke"]).includes(key)
          : action === "predebit" && !read && ["send-notification","refresh-notification-status","execute","sync-execution-status"].includes(key);
      }
      if (action === "subscription" && has(5, 7)) return true;
      if (action === "predebit" && has(7)) return true;
      if (action === "subscription")
        return registration && ["loan", "create", "sync"].includes(key);
      if (action !== "predebit") return false;
      if (["send-notification", "refresh-notification-status"].includes(key))
        return registration || has(2124);
      if (["notification-log", "sync-notification-ids"].includes(key))
        return has(2124);
      if (["filters", "list", "refresh-mandate-status"].includes(key))
        return has(2124, 2125, 2126);
      return has(2125, 2126);
    case "reports":
      if (action === "prints") {
        if (key === "lookups") return main(6);
        return has(
          {
            "insu-recpt": 30,
            "individual-receipt": 32,
            noc: 56,
            "application-form": 60,
            "sanction-letter": 61,
            "loan-agreement": 62,
            "agreement-meta": 62,
          }[key],
        );
      }
      return (
        main(7) &&
        (action === "filters" ||
          action === "loan-card" ||
          [
            "disbursement-report",
            "loan-card",
            "recovery-report",
            "recovery-summary-report",
            "loan-account-report",
            "default-loan-account",
            "loan-expiry-report",
            "mandates-report",
            "mandates-on-date-report",
            "revoke-mandates-report",
            "mandates-details-report",
            "revoke-mandates-details-report",
            "settled-report",
            "member-report",
            "coll-dem-sheet",
          ].includes(key))
      );
    case "hrm":
      if (read && action === "init") return main(7) || main(14);
      return has(
        {
          designations: 1103,
          employees: 1092,
          transfers: 1095,
          attendance: 1098,
          "salary-heads": 1099,
          "deduction-heads": 1102,
          salary: 1101,
        }[action],
      );
    case "accounting": {
      if (!main(8)) return false;
      if (["init", "branch-accounts", "account-balance"].includes(action))
        return read;
      if (action === "payments" || action === "receipts") {
        const receipt = action === "receipts";
        req.paymentModes = [
          ...(has(receipt ? 37 : 38) ? ["cash"] : []),
          ...(has(receipt ? 39 : 40) ? ["bank"] : []),
        ];
        return read
          ? req.paymentModes.length > 0
          : req.paymentModes.includes(req.body?.mode);
      }
      if (action === "vouchers")
        return has(
          {
            "cash-receipt": 37,
            "cash-payment": 38,
            "bank-receipt": 39,
            "bank-payment": 40,
            "branch-login": 1117,
            "branch-contra": 1114,
            contra: 1105,
          }[key || req.query.type],
        );
      if (action === "checklist")
        return has(
          {
            "cash-receipt": 44,
            "cash-payment": 45,
            "bank-receipt": 46,
            "bank-payment": 47,
            contra: 1106,
            "branch-to-branch": 1116,
          }[req.query.type],
        );
      if (action === "groups") return has(35) || (read && has(42, 36));
      if (action === "heads") return has(36) || (read && has(43));
      return has(
        {
          "branch-contra": 1114,
          "profit-loss": 1075,
          "ledger-report": 1118,
          "rp-report": 1108,
        }[action],
      );
    }
    default:
      return false;
  }
}
async function enforceMenu(req, res, next) {
  if (!req.session?.username) return next();
  const deny = () =>
    res
      .status(403)
      .json({ ok: false, message: "Access not assigned for this account." });
  try {
    const username = req.session.username;
    const [[user]] = await pool.query(
      "SELECT Role_Id,user_code FROM user_administration WHERE username=? LIMIT 1",
      [username],
    );
    if (
      !user ||
      !user.Role_Id ||
      String(user.Role_Id) !== String(req.session.role_id) ||
      String(user.user_code) !== String(req.session.UserCode)
    )
      return deny();
    if (Number(user.Role_Id) === 1 && username.toLowerCase() === "superadmin")
      return next();
    const menu = await getMenuForUser(user.Role_Id, username);
    if (!permits(menu, req)) return deny();
    const scope = await resolveCallerBranchScope(username, "All");
    if (!scope.allowedBranchIds.length) return deny();
    const route = req.path.toLowerCase().replace(/\/+$/, "");
    if (route.startsWith("/mandates/") && req.query.branchEmi === "1") {
      const assigned = [...new Set(scope.allowedBranchIds)];
      const branch = req.session.loginBranchId || (assigned.length === 1 ? assigned[0] : "");
      if (!branch || !assigned.includes(branch)) return deny();
      req.emiBranch = branch;
      const data = req.method === "POST" ? req.body : req.query;
      if (!data || data.simulateStatus || (data.branchId && data.branchId !== branch)) return deny();
      if (route !== "/mandates/subscription/init") {
        const batch = route.startsWith("/mandates/predebit/");
        if (batch && (!Array.isArray(data.items) || data.items.length !== 1)) return deny();
        const item = batch ? data.items[0] : data;
        if (!item || typeof item.loanId !== "string" || !item.loanId || item.simulateStatus) return deny();
        const [[loan]] = await pool.query("SELECT 1 FROM purchase_details WHERE LoanId=? AND Branch_ID=? LIMIT 1",[item.loanId,branch]);
        if (!loan) return deny();
        if (item.subscriptionId) {
          const [[sub]] = await pool.query("SELECT 1 FROM subcriptionreq WHERE LoanId=? AND subscription_id=? LIMIT 1",[item.loanId,item.subscriptionId]);
          if (!sub) return deny();
        }
        if (batch && !route.endsWith("/send-notification")) {
          if (!Number.isSafeInteger(Number(item.entryId))) return deny();
          const [[note]] = await pool.query("SELECT 1 FROM subprenotification WHERE LoanId=? AND EntryId=? LIMIT 1",[item.loanId,item.entryId]);
          if (!note) return deny();
        }
        if (data.bankAccountCode || route.endsWith("/execute")) {
          const [[bank]] = await pool.query("SELECT 1 FROM accounts_head WHERE Branch_ID=? AND group_code=2 AND account_code=? LIMIT 1",[branch,data.bankAccountCode || ""]);
          if (!bank) return deny();
        }
      }
    }
    if (Number(user.Role_Id) === 2 && [
      "/recovery/branch-init", "/recovery/filters", "/recovery/bind",
      "/recovery/submit", "/recovery/extra-amount/info", "/recovery/extra-amount/submit"
    ].includes(route)) {
      const assigned = [...new Set(scope.allowedBranchIds)];
      const branch = req.session.loginBranchId || (assigned.length === 1 ? assigned[0] : "");
      if (!branch || !assigned.includes(branch)) {
        return res.status(403).json({ok:false,message:"Sign in again to select your assigned branch."});
      }
      req.loginBranchId = branch;
      if (route !== "/recovery/branch-init") {
        const input = req.method === "POST" ? req.body : req.query;
        if (input?.branchId !== branch) return deny();
        const payment = route === "/recovery/submit" ? input.rows?.[0] : input;
        const loan = payment?.loanId;
        if (!loan && route !== "/recovery/filters") return deny();
        if (loan) {
          if (typeof loan !== "string") return deny();
          const [[match]] = await pool.query("SELECT 1 FROM purchase_details WHERE Branch_ID=? AND LoanId=? LIMIT 1",[branch,loan]);
          if (!match) return deny();
        }
        if (req.method === "POST") {
          const [[head]] = await pool.query("SELECT 1 FROM accounts_head WHERE Branch_ID=? AND account_code=? AND group_code=? LIMIT 1",[branch,payment.accountHeadCode,payment.paymentModeGroup]);
          if (!head) return deny();
        }
      }
    }
    if (
      req.method === "DELETE" &&
      req.path.startsWith("/accounting/vouchers/")
    ) {
      const [, , , type, entry] = req.path.split("/");
      const table = {
        "cash-payment": "cash_payment_voucher",
        "cash-receipt": "cash_receipt_voucher",
        "bank-payment": "bank_payment_voucher",
        "bank-receipt": "bank_receipt_voucher",
      }[type];
      if (!table) return deny();
      const [[row]] = await pool.query(
        "SELECT BranchID FROM " + table + " WHERE entryid=?",
        [entry],
      );
      if (!row || !scope.allowedBranchIds.includes(String(row.BranchID)))
        return deny();
    }
    for (const source of [req.query, req.body || {}]) {
      for (const [k, v] of Object.entries(source)) {
        if (!/^branch_?ids?$/i.test(k) || !v) continue;
        if (v === "All" && ["GET", "HEAD"].includes(req.method)) continue;
        if (
          String(v)
            .split(",")
            .some((id) => !scope.allowedBranchIds.includes(id.trim()))
        )
          return deny();
      }
    }
    return next();
  } catch (e) {
    next(e);
  }
}
module.exports = { permits, enforceMenu };
