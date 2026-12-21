import React, { lazy, Suspense } from 'react';
import { toReactRoute } from './utils/routes';
import { BrowserRouter, useLocation, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import MasterLayout from './components/MasterLayout';
import LoginPage from './pages/LoginPage';

const SupperloginPage = lazy(() => import('./pages/SupperloginPage'));
const LogOutPage = lazy(() => import('./pages/LogOutPage'));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'));
const UserAdministrationPage = lazy(() => import('./pages/UserAdministrationPage'));
const AssignPermissionPage = lazy(() => import('./pages/AssignPermissionPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const DashboardNewPage = lazy(() => import('./pages/DashboardNewPage'));
const ReportLinkPage = lazy(() => import('./pages/ReportLinkPage'));
const WebsitePage = lazy(() => import('./pages/WebsitePage'));
const CompanyDetPage = lazy(() => import('./pages/masters/CompanyDetPage'));
const AddBranchPage = lazy(() => import('./pages/masters/AddBranchPage'));
const AddDesignationPage = lazy(() => import('./pages/masters/AddDesignationPage'));
const AddLoanTypePage = lazy(() => import('./pages/masters/AddLoanTypePage'));
const LoanPlanMasterPage = lazy(() => import('./pages/masters/LoanPlanMasterPage'));
const AddPlanLoanPage = lazy(() => import('./pages/masters/AddPlanLoanPage'));
const AddPlanPage = lazy(() => import('./pages/masters/AddPlanPage'));
const FeesMasterPage = lazy(() => import('./pages/masters/FeesMasterPage'));
const OtherMasterPage = lazy(() => import('./pages/masters/OtherMasterPage'));
const AddSoftTimingPage = lazy(() => import('./pages/masters/AddSoftTimingPage'));
const BackDateEntriesPage = lazy(() => import('./pages/masters/BackDateEntriesPage'));
const AllotLoanToCollectorPage = lazy(() => import('./pages/masters/AllotLoanToCollectorPage'));
const SmsEmailSettingsPage = lazy(() => import('./pages/masters/SmsEmailSettingsPage'));
const CustomerRegistrationPage = lazy(() => import('./pages/members/CustomerRegistrationPage'));
const FormMemRegistPage = lazy(() => import('./pages/members/FormMemRegistPage'));
const MemberRegistrationPage = lazy(() => import('./pages/members/MemberRegistrationPage'));
const CustBnkVehiclePage = lazy(() => import('./pages/members/CustBnkVehiclePage'));
const UploadDocumentsPage = lazy(() => import('./pages/members/UploadDocumentsPage'));
const CustomerApprovalPage = lazy(() => import('./pages/members/CustomerApprovalPage'));
const PendingApplicationsPage = lazy(() => import('./pages/members/PendingApplicationsPage'));
const DealerMasterPage = lazy(() => import('./pages/members/DealerMasterPage'));
const AgentMasterPage = lazy(() => import('./pages/members/AgentMasterPage'));
const CollectorRegistrationPage = lazy(() => import('./pages/members/CollectorRegistrationPage'));
const ApprovalCollectorsPage = lazy(() => import('./pages/members/ApprovalCollectorsPage'));
const DisbursementPage = lazy(() => import('./pages/disbursement/DisbursementPage'));
const EmiCollectionPage = lazy(() => import('./pages/recovery/EmiCollectionPage'));
const RecoveryIndivFixedPage = lazy(() => import('./pages/recovery/RecoveryIndivFixedPage'));
const RecoveryChequePage = lazy(() => import('./pages/recovery/RecoveryChequePage'));
const ApproveCollectionByAppPage = lazy(() => import('./pages/recovery/ApproveCollectionByAppPage'));
const SettlementPage = lazy(() => import('./pages/recovery/SettlementPage'));
const DeleteDisbursementPage = lazy(() => import('./pages/recovery/DeleteDisbursementPage'));
const RecoveryReversePage = lazy(() => import('./pages/recovery/RecoveryReversePage'));
const DelLoanSettlementPage = lazy(() => import('./pages/recovery/DelLoanSettlementPage'));
const NpaTransferPage = lazy(() => import('./pages/recovery/NpaTransferPage'));
const DisbursementLedgerPage = lazy(() => import('./pages/recovery/DisbursementLedgerPage'));
const LoanBranchTransferPage = lazy(() => import('./pages/recovery/LoanBranchTransferPage'));
const AccountGroupPage = lazy(() => import('./pages/accounting/AccountGroupPage'));
const BankUpdatePage = lazy(() => import('./pages/accounting/BankUpdatePage'));
const AccountHeadPage = lazy(() => import('./pages/accounting/AccountHeadPage'));
const SingleVoucherPage = lazy(() => import('./pages/accounting/SingleVoucherPage'));
const DoubleVoucherPage = lazy(() => import('./pages/accounting/DoubleVoucherPage'));
const NewLedgerApprovalPage = lazy(() => import('./pages/accounting/NewLedgerApprovalPage'));
const AccountsPage = lazy(() => import('./pages/accounting/AccountsPage'));
const AccountingDashboardPage = lazy(() => import('./pages/accounting/AccountingDashboardPage'));
const AccountingListPage = lazy(() => import('./pages/accounting/AccountingListPage'));
const VoucherCheckListPage = lazy(() => import('./pages/accounting/VoucherCheckListPage'));
const ReceiptsPaymentsReportPage = lazy(() => import('./pages/accounting/ReceiptsPaymentsReportPage'));
const TrialBalancePage = lazy(() => import('./pages/accounting/TrialBalancePage'));
const ProfitLossPage = lazy(() => import('./pages/accounting/ProfitLossPage'));
const BalanceSheetPage = lazy(() => import('./pages/accounting/BalanceSheetPage'));
const LedgerReportPage = lazy(() => import('./pages/accounting/LedgerReportPage'));
const HrmDesignationPage = lazy(() => import('./pages/hrm/HrmDesignationPage'));
const HrmEmployeeRegPage = lazy(() => import('./pages/hrm/HrmEmployeeRegPage'));
const HrmEmployeeTransferPage = lazy(() => import('./pages/hrm/HrmEmployeeTransferPage'));
const HrmAttendancePage = lazy(() => import('./pages/hrm/HrmAttendancePage'));
const HrmSalaryMasterPage = lazy(() => import('./pages/hrm/HrmSalaryMasterPage'));
const HrmSalaryCalculationPage = lazy(() => import('./pages/hrm/HrmSalaryCalculationPage'));
const HrmReportsPage = lazy(() => import('./pages/hrm/HrmReportsPage'));
const SubscriptionCreatePage = lazy(() => import('./pages/mandates/SubscriptionCreatePage'));
const PredebitPage = lazy(() => import('./pages/mandates/PredebitPage'));
const CallingEntryPage = lazy(() => import('./pages/mandates/CallingEntryPage'));
const DocumentPrintPage = lazy(() => import('./pages/prints/DocumentPrintPage'));
const ReportViewerPage = lazy(() => import('./pages/reports/ReportViewerPage'));
const LoanCardPage = lazy(() => import('./pages/reports/LoanCardPage'));
const MandatesReportPage = lazy(() => import('./pages/reports/MandatesReportPage'));
const LoanAccountReportPage = lazy(() => import('./pages/reports/LoanAccountReportPage'));
const PendingPage = lazy(() => import('./pages/PendingPage'));

function LoadingPage() {
  return <div role="status" style={{ padding: 40, textAlign: 'center' }}>Loading...</div>;
}

function ProtectedShell({ children }) {
  const { loading, user, menu } = useAuth();
  const path = useLocation().pathname.toLowerCase().replace(/\/+$/, '');

  if (loading) {
    return <LoadingPage />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (path === '/branch-recovery-indiv' && String(user.roleId) !== '2') {
    return <MasterLayout><div className="alert alert-info" role="status">Branch login required for this page.</div></MasterLayout>;
  }
  if (!(String(user.roleId) === '1' && user.username?.toLowerCase() === 'superadmin') && path !== '/change-password') {
    const allowed = new Set(menu.flatMap(item => [item,...item.children])
      .map(item => toReactRoute(item.url).split('?')[0].toLowerCase()));
    if (menu.some(item => /^accounts$/i.test(item.menu.trim()) && item.children?.length)) allowed.add('/accounts');
    if (allowed.has('/reports')) {
      for (const key of ['disbursement-det-report','loan-card','recovery-coll-det-report','recovery-summary-report',
        'loan-account-report','default-loan-account','loan-expiry-report','mandates-report','mandates-on-date-report',
        'revoke-mandates-report','settled-report-news','member-report','employee-report','coll-dem-sheet']) {
        allowed.add('/' + key);
      }
    }
    // Detail views inherit Reports access, matching menuAccess.permits on the API.
    const mandateDetail = ['/mandates-details-report', '/revoke-mandates-details-report'].includes(path);
    const canOpen = mandateDetail ? menu.some(item => Number(item.mId) === 7) : allowed.has(path);
    if (!canOpen) return <MasterLayout><div role="status" className="alert alert-info">
      {path === '/dashboard' ? 'Choose an assigned page from the menu. Dashboard access is not assigned.' : 'You do not have permission to view this page.'}
    </div></MasterLayout>;
  }
  return <MasterLayout><Suspense fallback={<LoadingPage />}>{children}</Suspense></MasterLayout>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Suspense fallback={<LoadingPage />}>
        <Routes>
          <Route path="/" element={<WebsitePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/super-login" element={<SupperloginPage />} />
          <Route path="/logout" element={<LogOutPage />} />
          <Route path="/website" element={<WebsitePage />} />
          <Route path="/website/:legacyPage" element={<WebsitePage />} />
          <Route path="/Website/Default.aspx" element={<Navigate to="/website" replace />} />

          <Route
            path="/dashboard"
            element={
              <ProtectedShell>
                <DashboardPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/dashboard-new"
            element={
              <ProtectedShell>
                <DashboardNewPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/change-password"
            element={
              <ProtectedShell>
                <ChangePasswordPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/user-administration"
            element={
              <ProtectedShell>
                <UserAdministrationPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/assign-permission"
            element={
              <ProtectedShell>
                <AssignPermissionPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedShell>
                <ReportLinkPage />
              </ProtectedShell>
            }
          />

          {/* Module 2: Masters */}
          <Route path="/company-det" element={<ProtectedShell><CompanyDetPage /></ProtectedShell>} />
          <Route path="/add-branch" element={<ProtectedShell><AddBranchPage /></ProtectedShell>} />
          <Route path="/add-center" element={<Navigate to="/dashboard" replace />} />
          <Route path="/add-designation" element={<ProtectedShell><AddDesignationPage /></ProtectedShell>} />
          <Route path="/add-loan-type" element={<ProtectedShell><AddLoanTypePage /></ProtectedShell>} />
          <Route path="/loan-plan-master" element={<ProtectedShell><LoanPlanMasterPage /></ProtectedShell>} />
          <Route path="/add-plan-loan" element={<ProtectedShell><AddPlanLoanPage /></ProtectedShell>} />
          <Route path="/add-plan" element={<ProtectedShell><AddPlanPage /></ProtectedShell>} />
          <Route path="/addplanloanemi" element={<ProtectedShell><AddPlanPage /></ProtectedShell>} />
          <Route path="/fees-master" element={<ProtectedShell><FeesMasterPage /></ProtectedShell>} />
          <Route path="/other-master" element={<ProtectedShell><OtherMasterPage /></ProtectedShell>} />
          <Route path="/add-soft-timing" element={<ProtectedShell><AddSoftTimingPage /></ProtectedShell>} />
          <Route path="/back-date-entries" element={<ProtectedShell><BackDateEntriesPage /></ProtectedShell>} />
          <Route path="/back-date-entries-new" element={<ProtectedShell><BackDateEntriesPage /></ProtectedShell>} />
          <Route path="/allot-loan-to-collector" element={<ProtectedShell><AllotLoanToCollectorPage /></ProtectedShell>} />
          <Route path="/sms-nemail-settings" element={<ProtectedShell><SmsEmailSettingsPage /></ProtectedShell>} />

          {/* Module 3: Members, Registration, KYC, Approvals, Agents, Collectors, Dealers */}
          <Route path="/customerregistration" element={<ProtectedShell><CustomerRegistrationPage /></ProtectedShell>} />
          <Route path="/form-mem-regist" element={<ProtectedShell><FormMemRegistPage /></ProtectedShell>} />
          <Route path="/member-registration" element={<ProtectedShell><MemberRegistrationPage mode="new" /></ProtectedShell>} />
          <Route path="/member-fix-loan-registration" element={<ProtectedShell><MemberRegistrationPage mode="fix" /></ProtectedShell>} />
          <Route path="/member-loan-again-new" element={<ProtectedShell><MemberRegistrationPage mode="again" /></ProtectedShell>} />
          <Route path="/member-details-edit" element={<ProtectedShell><MemberRegistrationPage mode="edit" /></ProtectedShell>} />
          <Route path="/cust-bnk-vehicle-details" element={<ProtectedShell><CustBnkVehiclePage /></ProtectedShell>} />
          <Route path="/upload-dcuments" element={<ProtectedShell><UploadDocumentsPage /></ProtectedShell>} />
          <Route path="/document-upload-approval" element={<Navigate to="/plan-purchase" replace />} />
          <Route path="/customer-approval" element={<ProtectedShell><CustomerApprovalPage /></ProtectedShell>} />
          <Route path="/member-approved-list" element={<Navigate to="/plan-purchase" replace />} />
          <Route path="/pending-applications" element={<ProtectedShell><PendingApplicationsPage /></ProtectedShell>} />
          <Route path="/dealermater" element={<ProtectedShell><DealerMasterPage /></ProtectedShell>} />
          <Route path="/agent-master" element={<ProtectedShell><AgentMasterPage /></ProtectedShell>} />
          <Route path="/collector-registration" element={<ProtectedShell><CollectorRegistrationPage /></ProtectedShell>} />
          <Route path="/approval-collectors" element={<ProtectedShell><ApprovalCollectorsPage /></ProtectedShell>} />

          {/* Module 4: Loan Disbursement */}
          <Route path="/plan-purchase-new" element={<ProtectedShell><DisbursementPage mode="disburse" /></ProtectedShell>} />
          <Route path="/plan-purchase" element={<ProtectedShell><DisbursementPage mode="disburse" /></ProtectedShell>} />
          <Route path="/disbursement-request-send" element={<ProtectedShell><DisbursementPage mode="request" /></ProtectedShell>} />

          {/* Module 5: Recovery, Settlement, NPA & Loan Utilities */}
          <Route path="/recovery-indiv" element={<ProtectedShell><EmiCollectionPage key="admin-emi" /></ProtectedShell>} />
          <Route path="/m/emi-collection" element={<Navigate to="/recovery-indiv" replace />} />
          <Route path="/branch-recovery-indiv" element={<ProtectedShell><EmiCollectionPage key="branch-emi" isBranch /></ProtectedShell>} />
          <Route path="/recovery-indiv-fixed" element={<ProtectedShell><RecoveryIndivFixedPage /></ProtectedShell>} />
          <Route path="/recoverycheque" element={<ProtectedShell><RecoveryChequePage /></ProtectedShell>} />
          <Route path="/approve-collection-by-app" element={<ProtectedShell><ApproveCollectionByAppPage /></ProtectedShell>} />
          <Route path="/settlement" element={<ProtectedShell><SettlementPage isBranch={false} /></ProtectedShell>} />
          <Route path="/branch-settlement" element={<ProtectedShell><SettlementPage isBranch /></ProtectedShell>} />
          <Route path="/delete-disbursement" element={<ProtectedShell><DeleteDisbursementPage /></ProtectedShell>} />
          <Route path="/recovery-reverse" element={<ProtectedShell><RecoveryReversePage /></ProtectedShell>} />
          <Route path="/recovery-reversea" element={<ProtectedShell><RecoveryReversePage /></ProtectedShell>} />
          <Route path="/del-loan-settlement" element={<ProtectedShell><DelLoanSettlementPage /></ProtectedShell>} />
          <Route path="/del-loan-settlementa" element={<ProtectedShell><DelLoanSettlementPage /></ProtectedShell>} />
          <Route path="/npa-transfer" element={<ProtectedShell><NpaTransferPage /></ProtectedShell>} />
          <Route path="/disbursement-ledger" element={<ProtectedShell><DisbursementLedgerPage /></ProtectedShell>} />
          <Route path="/loan-branch-transfer" element={<ProtectedShell><LoanBranchTransferPage /></ProtectedShell>} />

          {/* Module 6: Accounting (Vouchers, Approvals, Books, Financial Statements & Auditor Equivalents) */}
          <Route path="/accounts" element={<ProtectedShell><AccountsPage /></ProtectedShell>} />
          <Route path="/accounting/dashboard"  element={<ProtectedShell><AccountingDashboardPage /></ProtectedShell>} />
          <Route path="/account-group" element={<ProtectedShell><AccountGroupPage /></ProtectedShell>} />
          <Route path="/bank-update" element={<ProtectedShell><BankUpdatePage /></ProtectedShell>} />
          <Route path="/account-head" element={<ProtectedShell><AccountHeadPage /></ProtectedShell>} />
          <Route path="/cash-reciept-voucher-new" element={<ProtectedShell><SingleVoucherPage type="cash-receipt" /></ProtectedShell>} />
          <Route path="/cash-reciept-voucher" element={<ProtectedShell><SingleVoucherPage type="cash-receipt" /></ProtectedShell>} />
          <Route path="/cash-payment-voucher" element={<ProtectedShell><SingleVoucherPage type="cash-payment" /></ProtectedShell>} />
          <Route path="/bank-reciept-voucher" element={<Navigate to="/accounts" replace />} />
          <Route path="/bank-payment-voucher" element={<Navigate to="/accounts" replace />} />
          <Route path="/journal-voucher" element={<ProtectedShell><DoubleVoucherPage type="journal" /></ProtectedShell>} />
          <Route path="/contra-voucher" element={<ProtectedShell><DoubleVoucherPage type="contra" /></ProtectedShell>} />
          <Route path="/branch-contra-voucher" element={<ProtectedShell><DoubleVoucherPage type="branch-contra" /></ProtectedShell>} />
          <Route path="/branch-login-voucher" element={<ProtectedShell><DoubleVoucherPage type="branch-login" /></ProtectedShell>} />
          <Route path="/new-ledger-approval" element={<ProtectedShell><NewLedgerApprovalPage /></ProtectedShell>} />
          <Route path="/account-group-print" element={<ProtectedShell><AccountingListPage mode="groups" /></ProtectedShell>} />
          <Route path="/account-head-report" element={<ProtectedShell><AccountingListPage mode="heads" /></ProtectedShell>} />
          <Route path="/cash-recipt-check-list" element={<ProtectedShell><VoucherCheckListPage type="cash-receipt" /></ProtectedShell>} />
          <Route path="/cash-recipt-check-list-new" element={<ProtectedShell><VoucherCheckListPage type="cash-receipt" /></ProtectedShell>} />
          <Route path="/cash-reciept-check-list" element={<ProtectedShell><VoucherCheckListPage type="cash-receipt" /></ProtectedShell>} />
          <Route path="/cash-payment-check-list" element={<ProtectedShell><VoucherCheckListPage type="cash-payment" /></ProtectedShell>} />
          <Route path="/cash-payment-check-list-new" element={<ProtectedShell><VoucherCheckListPage type="cash-payment" /></ProtectedShell>} />
          <Route path="/bank-recipt-check-list" element={<Navigate to="/accounts" replace />} />
          <Route path="/bank-recipt-check-list-new" element={<Navigate to="/accounts" replace />} />
          <Route path="/bank-payment-check-list" element={<Navigate to="/accounts" replace />} />
          <Route path="/bank-payment-check-list-new" element={<Navigate to="/accounts" replace />} />
          <Route path="/journal-voucher-check-list" element={<ProtectedShell><VoucherCheckListPage type="journal" /></ProtectedShell>} />
          <Route path="/contravoucherreport" element={<ProtectedShell><VoucherCheckListPage type="contra" /></ProtectedShell>} />
          <Route path="/branch-to-branch-voucher-report" element={<ProtectedShell><VoucherCheckListPage type="branch-to-branch" /></ProtectedShell>} />
          <Route path="/rpreport" element={<ProtectedShell><ReceiptsPaymentsReportPage defaultMode="all" /></ProtectedShell>} />
          <Route path="/rpreport-new" element={<ProtectedShell><ReceiptsPaymentsReportPage defaultMode="all" /></ProtectedShell>} />
          <Route path="/cashbankbalancerpt" element={<ProtectedShell><ReceiptsPaymentsReportPage defaultMode="cash" /></ProtectedShell>} />
          <Route path="/cashbankbalancerptnew" element={<ProtectedShell><ReceiptsPaymentsReportPage defaultMode="cash" /></ProtectedShell>} />
          <Route path="/trail-balance" element={<ProtectedShell><TrialBalancePage /></ProtectedShell>} />
          <Route path="/trail-balance-new" element={<ProtectedShell><TrialBalancePage /></ProtectedShell>} />
          <Route path="/profit-and-loss-ac" element={<ProtectedShell><ProfitLossPage /></ProtectedShell>} />
          <Route path="/profit-and-loss-acnew" element={<ProtectedShell><ProfitLossPage /></ProtectedShell>} />
          <Route path="/profit-and-loss-ac-new" element={<ProtectedShell><ProfitLossPage /></ProtectedShell>} />
          <Route path="/balance-sheet" element={<Navigate to="/accounts" replace />} />
          <Route path="/balance-sheet-new" element={<Navigate to="/accounts" replace />} />
          <Route path="/ledger-new-report" element={<ProtectedShell><LedgerReportPage /></ProtectedShell>} />

          {/* Module 7: HRM (12 Pages) */}
          <Route path="/frm-emp-designation" element={<ProtectedShell><HrmDesignationPage /></ProtectedShell>} />
          <Route path="/frm-employee-registration" element={<ProtectedShell><HrmEmployeeRegPage /></ProtectedShell>} />
          <Route path="/employee-transfer" element={<ProtectedShell><HrmEmployeeTransferPage /></ProtectedShell>} />
          <Route path="/attandence-master" element={<ProtectedShell><HrmAttendancePage /></ProtectedShell>} />
          <Route path="/salary-master" element={<ProtectedShell><HrmSalaryMasterPage mode="master" /></ProtectedShell>} />
          <Route path="/salary-deduction-head" element={<ProtectedShell><HrmSalaryMasterPage mode="deduction" /></ProtectedShell>} />
          <Route path="/frm-salary-calculation" element={<ProtectedShell><HrmSalaryCalculationPage /></ProtectedShell>} />
          <Route path="/employee-report" element={<ProtectedShell><HrmReportsPage reportType="employees" /></ProtectedShell>} />
          <Route path="/employee-salary-details" element={<ProtectedShell><HrmReportsPage reportType="salary-details" /></ProtectedShell>} />
          <Route path="/employee-leave-report" element={<ProtectedShell><HrmReportsPage reportType="leave" /></ProtectedShell>} />
          <Route path="/employee-absent-deatils" element={<ProtectedShell><HrmReportsPage reportType="absent" /></ProtectedShell>} />
          <Route path="/frm-salary-report" element={<ProtectedShell><HrmReportsPage reportType="salary-report" /></ProtectedShell>} />

          {/* Module 8: Mandates, Predebit, Calling Entry */}
          <Route path="/subscription-create" element={<ProtectedShell><SubscriptionCreatePage /></ProtectedShell>} />
          <Route path="/subscription-new" element={<ProtectedShell><SubscriptionCreatePage /></ProtectedShell>} />
          <Route path="/predebit-notification" element={<ProtectedShell><PredebitPage mode="notify" /></ProtectedShell>} />
          <Route path="/predebit-execution" element={<ProtectedShell><PredebitPage mode="execute" /></ProtectedShell>} />
          <Route path="/retry-predebit-execution" element={<ProtectedShell><PredebitPage mode="retry" /></ProtectedShell>} />
          <Route path="/calling-entry" element={<ProtectedShell><CallingEntryPage /></ProtectedShell>} />

          {/* Module 9A: Document Prints (12 Letters & Receipts) */}
          <Route path="/duplicate-insu-recpt" element={<ProtectedShell><DocumentPrintPage docType="insu-recpt" /></ProtectedShell>} />
          <Route path="/duplicate-recovery-recpt" element={<Navigate to="/reports" replace />} />
          <Route path="/recovery-receipt" element={<ProtectedShell><DocumentPrintPage docType="individual-receipt" /></ProtectedShell>} />
          <Route path="/print-no-dues-certificate" element={<ProtectedShell><DocumentPrintPage docType="noc" /></ProtectedShell>} />
          <Route path="/duplicateschedulecharges" element={<ProtectedShell><DocumentPrintPage docType="schedule-charges" /></ProtectedShell>} />
          <Route path="/duplicateapplicationform" element={<ProtectedShell><DocumentPrintPage docType="application-form" /></ProtectedShell>} />
          <Route path="/duplicate-sanction-letter" element={<ProtectedShell><DocumentPrintPage docType="sanction-letter" /></ProtectedShell>} />
          <Route path="/loanagrementprint" element={<ProtectedShell><DocumentPrintPage docType="loan-agreement" /></ProtectedShell>} />
          <Route path="/duplicatedemandpromiss" element={<ProtectedShell><DocumentPrintPage docType="demand-promissory" /></ProtectedShell>} />
          <Route path="/duplicatedeedofguarantee" element={<ProtectedShell><DocumentPrintPage docType="deed-of-guarantee" /></ProtectedShell>} />
          <Route path="/duplicate-pdc-cheque" element={<ProtectedShell><DocumentPrintPage docType="pdc-cheque" /></ProtectedShell>} />
          <Route path="/duplicatevernacular" element={<ProtectedShell><DocumentPrintPage docType="vernacular" /></ProtectedShell>} />

          {/* Module 9B: Reports, Bureau Exports & Auditor Reports */}
          <Route path="/loan-card" element={<ProtectedShell><LoanCardPage /></ProtectedShell>} />
          <Route path="/loan-card-new" element={<ProtectedShell><LoanCardPage /></ProtectedShell>} />
          <Route path="/fixed-loan-card" element={<ProtectedShell><LoanCardPage /></ProtectedShell>} />
          <Route path="/member-report" element={<ProtectedShell><ReportViewerPage reportKey="member-report" /></ProtectedShell>} />
          <Route path="/member-report-new" element={<ProtectedShell><ReportViewerPage reportKey="member-report" /></ProtectedShell>} />
          <Route path="/disbursement-det-report" element={<ProtectedShell><ReportViewerPage reportKey="disbursement-report" /></ProtectedShell>} />
          <Route path="/disbursement-det-report-new" element={<ProtectedShell><ReportViewerPage reportKey="disbursement-report" /></ProtectedShell>} />
          <Route path="/recovery-coll-det-report" element={<ProtectedShell><ReportViewerPage reportKey="recovery-report" /></ProtectedShell>} />
          <Route path="/recovery-coll-det-report-new" element={<ProtectedShell><ReportViewerPage reportKey="recovery-report" /></ProtectedShell>} />
          <Route path="/recovery-summary-report" element={<ProtectedShell><ReportViewerPage reportKey="recovery-summary-report" /></ProtectedShell>} />
          <Route path="/rec-summ-det-report-new" element={<ProtectedShell><ReportViewerPage reportKey="recovery-summary-report" /></ProtectedShell>} />
          <Route path="/rec-summ-det-report" element={<ProtectedShell><ReportViewerPage reportKey="recovery-summary-report" /></ProtectedShell>} />
          <Route path="/settled-report-news" element={<ProtectedShell><ReportViewerPage reportKey="settled-report" /></ProtectedShell>} />
          <Route path="/settled-report-new" element={<ProtectedShell><ReportViewerPage reportKey="settled-report" /></ProtectedShell>} />
          <Route path="/settled-report" element={<ProtectedShell><ReportViewerPage reportKey="settled-report" /></ProtectedShell>} />
          <Route path="/employee-report-new" element={<ProtectedShell><HrmReportsPage reportType="employees" /></ProtectedShell>} />
          <Route path="/loan-account-open-report-new" element={<ProtectedShell><ReportViewerPage reportKey="loan-account-open-report" /></ProtectedShell>} />
          <Route path="/loan-account-open-report" element={<ProtectedShell><ReportViewerPage reportKey="loan-account-open-report" /></ProtectedShell>} />
          <Route path="/coll-dem-sheet" element={<ProtectedShell><ReportViewerPage reportKey="coll-dem-sheet" /></ProtectedShell>} />
          <Route path="/coll-dem-sheet-new" element={<ProtectedShell><ReportViewerPage reportKey="coll-dem-sheet" /></ProtectedShell>} />
          <Route path="/consumerguide" element={<ProtectedShell><ReportViewerPage reportKey="consumer-guide" /></ProtectedShell>} />
          <Route path="/consumerguidenew" element={<ProtectedShell><ReportViewerPage reportKey="consumer-guide" /></ProtectedShell>} />
          <Route path="/cibilmfireport" element={<ProtectedShell><ReportViewerPage reportKey="cibil-mfi-report" /></ProtectedShell>} />
          <Route path="/cibilmfireportnew" element={<ProtectedShell><ReportViewerPage reportKey="cibil-mfi-report" /></ProtectedShell>} />
          <Route path="/extra-amount-report" element={<ProtectedShell><ReportViewerPage reportKey="extra-amount-report" /></ProtectedShell>} />
          <Route path="/loan-expiry-report" element={<ProtectedShell><ReportViewerPage reportKey="loan-expiry-report" /></ProtectedShell>} />
          <Route path="/loan-grantor-report" element={<ProtectedShell><ReportViewerPage reportKey="loan-grantor-report" /></ProtectedShell>} />
          <Route path="/loan-account-report" element={<ProtectedShell><LoanAccountReportPage /></ProtectedShell>} />
          <Route path="/default-loan-account" element={<ProtectedShell><ReportViewerPage reportKey="default-loan-account" /></ProtectedShell>} />
          <Route path="/default-loan-account-new" element={<ProtectedShell><ReportViewerPage reportKey="default-loan-account" /></ProtectedShell>} />
          <Route path="/mandates-report" element={<ProtectedShell><MandatesReportPage reportMode="mandates" /></ProtectedShell>} />
          <Route path="/mandates-details-report" element={<ProtectedShell><MandatesReportPage reportMode="mandates-details" /></ProtectedShell>} />
          <Route path="/mandates-on-date-report" element={<ProtectedShell><MandatesReportPage reportMode="mandates-on-date" /></ProtectedShell>} />
          <Route path="/revoke-mandates-report" element={<ProtectedShell><MandatesReportPage reportMode="revoke-mandates" /></ProtectedShell>} />
          <Route path="/revoke-mandates-details-report" element={<ProtectedShell><MandatesReportPage reportMode="revoke-mandates-details" /></ProtectedShell>} />
          <Route path="/loan-balance-report" element={<ProtectedShell><ReportViewerPage reportKey="loan-balance-report" /></ProtectedShell>} />
          <Route path="/auditor-outstanding" element={<ProtectedShell><ReportViewerPage reportKey="auditor-outstanding" /></ProtectedShell>} />
          <Route path="/customer-statement" element={<ProtectedShell><ReportViewerPage reportKey="customer-statement" /></ProtectedShell>} />

          {/* Legacy URL redirects to clean React routes */}
          <Route path="/Login.aspx" element={<Navigate to="/login" replace />} />
          <Route path="/Supperlogin.aspx" element={<Navigate to="/super-login" replace />} />
          <Route path="/LogOut.aspx" element={<Navigate to="/logout" replace />} />
          <Route path="/Default.aspx" element={<Navigate to="/dashboard" replace />} />
          <Route path="/Defaultnew.aspx" element={<Navigate to="/dashboard-new" replace />} />
          <Route path="/ChangePassword.aspx" element={<Navigate to="/change-password" replace />} />
          <Route path="/UserAdministration.aspx" element={<Navigate to="/user-administration" replace />} />
          <Route path="/newmanage_operator.aspx" element={<Navigate to="/assign-permission" replace />} />
          <Route path="/Newmanage_operator111.aspx" element={<Navigate to="/assign-permission" replace />} />
          <Route path="/ReportLink.aspx" element={<Navigate to="/reports" replace />} />
          <Route path="/ReportLink_New.aspx" element={<Navigate to="/reports" replace />} />
          <Route path="/CompanyDet.aspx" element={<Navigate to="/company-det" replace />} />
          <Route path="/AddBranch.aspx" element={<Navigate to="/add-branch" replace />} />
          <Route path="/AddCenter.aspx" element={<Navigate to="/add-center" replace />} />
          <Route path="/AddDesignation.aspx" element={<Navigate to="/add-designation" replace />} />
          <Route path="/AddLoanType.aspx" element={<Navigate to="/add-loan-type" replace />} />
          <Route path="/LoanPlanMaster.aspx" element={<Navigate to="/loan-plan-master" replace />} />
          <Route path="/AddPlanLoan.aspx" element={<Navigate to="/add-plan-loan" replace />} />
          <Route path="/AddPlan.aspx" element={<Navigate to="/add-plan" replace />} />
          <Route path="/Addplanloanemi.aspx" element={<Navigate to="/addplanloanemi" replace />} />
          <Route path="/FeesMaster.aspx" element={<Navigate to="/fees-master" replace />} />
          <Route path="/OtherMaster.aspx" element={<Navigate to="/other-master" replace />} />
          <Route path="/AddSoftTiming.aspx" element={<Navigate to="/add-soft-timing" replace />} />
          <Route path="/BackDateEntries.aspx" element={<Navigate to="/back-date-entries" replace />} />
          <Route path="/BackDateEntriesNew.aspx" element={<Navigate to="/back-date-entries-new" replace />} />
          <Route path="/AllotLoanToCollector.aspx" element={<Navigate to="/allot-loan-to-collector" replace />} />
          <Route path="/smsNemailSettings.aspx" element={<Navigate to="/sms-nemail-settings" replace />} />
          <Route path="/Customerregistration.aspx" element={<Navigate to="/customerregistration" replace />} />
          <Route path="/FormMemRegist.aspx" element={<Navigate to="/form-mem-regist" replace />} />
          <Route path="/MemberRegistration.aspx" element={<Navigate to="/member-registration" replace />} />
          <Route path="/MemberFixLoanRegistration.aspx" element={<Navigate to="/member-fix-loan-registration" replace />} />
          <Route path="/MemberLoanAgainNew.aspx" element={<Navigate to="/member-loan-again-new" replace />} />
          <Route path="/MemberDetails_Edit.aspx" element={<Navigate to="/member-details-edit" replace />} />
          <Route path="/CustBnkVehicle_Details.aspx" element={<Navigate to="/cust-bnk-vehicle-details" replace />} />
          <Route path="/UploadDcuments.aspx" element={<Navigate to="/upload-dcuments" replace />} />
          <Route path="/DocumentUploadApproval.aspx" element={<Navigate to="/plan-purchase" replace />} />
          <Route path="/CustomerApproval.aspx" element={<Navigate to="/customer-approval" replace />} />
          <Route path="/MemberApprovedList.aspx" element={<Navigate to="/plan-purchase" replace />} />
          <Route path="/PendingApplications.aspx" element={<Navigate to="/pending-applications" replace />} />
          <Route path="/dealermater.aspx" element={<Navigate to="/dealermater" replace />} />
          <Route path="/AgentMaster.aspx" element={<Navigate to="/agent-master" replace />} />
          <Route path="/CollectorRegistration.aspx" element={<Navigate to="/collector-registration" replace />} />
          <Route path="/ApprovalCollectors.aspx" element={<Navigate to="/approval-collectors" replace />} />
          <Route path="/PlanPurchaseNew.aspx" element={<Navigate to="/plan-purchase-new" replace />} />
          <Route path="/PlanPurchase.aspx" element={<Navigate to="/plan-purchase" replace />} />
          <Route path="/DisbursementRequestSend.aspx" element={<Navigate to="/disbursement-request-send" replace />} />
          <Route path="/RecoveryIndiv.aspx" element={<Navigate to="/recovery-indiv" replace />} />
          <Route path="/BranchRecoveryIndiv.aspx" element={<Navigate to="/branch-recovery-indiv" replace />} />
          <Route path="/RecoveryIndivFixed.aspx" element={<Navigate to="/recovery-indiv-fixed" replace />} />
          <Route path="/Recoverycheque.aspx" element={<Navigate to="/recoverycheque" replace />} />
          <Route path="/ApproveCollectionByApp.aspx" element={<Navigate to="/approve-collection-by-app" replace />} />
          <Route path="/Settlement.aspx" element={<Navigate to="/settlement" replace />} />
          <Route path="/BranchSettlement.aspx" element={<Navigate to="/branch-settlement" replace />} />
          <Route path="/DeleteDisbursement.aspx" element={<Navigate to="/delete-disbursement" replace />} />
          <Route path="/RecoveryReverse.aspx" element={<Navigate to="/recovery-reverse" replace />} />
          <Route path="/RecoveryReversea.aspx" element={<Navigate to="/recovery-reversea" replace />} />
          <Route path="/DelLoanSettlement.aspx" element={<Navigate to="/del-loan-settlement" replace />} />
          <Route path="/DelLoanSettlementa.aspx" element={<Navigate to="/del-loan-settlementa" replace />} />
          <Route path="/NPA_Transfer.aspx" element={<Navigate to="/npa-transfer" replace />} />
          <Route path="/DisbursementLedger.aspx" element={<Navigate to="/disbursement-ledger" replace />} />
          <Route path="/LoanBranchTransfer.aspx" element={<Navigate to="/loan-branch-transfer" replace />} />
          <Route path="/Accounting/Dashboard.aspx" element={<Navigate to="/accounting/dashboard" replace />} />
          <Route path="/Account_group.aspx" element={<Navigate to="/account-group" replace />} />
          <Route path="/Account_Head.aspx" element={<Navigate to="/account-head" replace />} />
          <Route path="/Cash_Reciept_voucherNew.aspx" element={<Navigate to="/cash-reciept-voucher-new" replace />} />
          <Route path="/Cash_payment_voucher.aspx" element={<Navigate to="/cash-payment-voucher" replace />} />
          <Route path="/Bank_reciept_voucher.aspx" element={<Navigate to="/bank-reciept-voucher" replace />} />
          <Route path="/Bank_payment_voucher.aspx" element={<Navigate to="/bank-payment-voucher" replace />} />
          <Route path="/Journal_voucher.aspx" element={<Navigate to="/journal-voucher" replace />} />
          <Route path="/Contra_voucher.aspx" element={<Navigate to="/contra-voucher" replace />} />
          <Route path="/BranchContra_voucher.aspx" element={<Navigate to="/branch-contra-voucher" replace />} />
          <Route path="/BranchLoginVoucher.aspx" element={<Navigate to="/branch-login-voucher" replace />} />
          <Route path="/NewLedgerApproval.aspx" element={<Navigate to="/new-ledger-approval" replace />} />
          <Route path="/Account_group_Print.aspx" element={<Navigate to="/account-group-print" replace />} />
          <Route path="/AccountHeadReport.aspx" element={<Navigate to="/account-head-report" replace />} />
          <Route path="/CashReciptCheckList.aspx" element={<Navigate to="/cash-recipt-check-list" replace />} />
          <Route path="/CashReciptCheckListNew.aspx" element={<Navigate to="/cash-recipt-check-list-new" replace />} />
          <Route path="/CashPaymentCheckList.aspx" element={<Navigate to="/cash-payment-check-list" replace />} />
          <Route path="/CashPaymentCheckListNew.aspx" element={<Navigate to="/cash-payment-check-list-new" replace />} />
          <Route path="/BankReciptCheckList.aspx" element={<Navigate to="/accounts" replace />} />
          <Route path="/BankReciptCheckListNew.aspx" element={<Navigate to="/accounts" replace />} />
          <Route path="/BankPaymentCheckList.aspx" element={<Navigate to="/bank-payment-check-list" replace />} />
          <Route path="/BankPaymentCheckListNew.aspx" element={<Navigate to="/bank-payment-check-list-new" replace />} />
          <Route path="/JournalVoucherCheckList.aspx" element={<Navigate to="/journal-voucher-check-list" replace />} />
          <Route path="/Contravoucherreport.aspx" element={<Navigate to="/contravoucherreport" replace />} />
          <Route path="/BranchToBranchVoucherReport.aspx" element={<Navigate to="/branch-to-branch-voucher-report" replace />} />
          <Route path="/RPReport.aspx" element={<Navigate to="/rpreport" replace />} />
          <Route path="/RPReportNew.aspx" element={<Navigate to="/rpreport-new" replace />} />
          <Route path="/cashbankbalancerpt.aspx" element={<Navigate to="/cashbankbalancerpt" replace />} />
          <Route path="/cashbankbalancerptnew.aspx" element={<Navigate to="/cashbankbalancerptnew" replace />} />
          <Route path="/TrailBalance.aspx" element={<Navigate to="/trail-balance" replace />} />
          <Route path="/TrailBalanceNew.aspx" element={<Navigate to="/trail-balance-new" replace />} />
          <Route path="/ProfitAndLossAC.aspx" element={<Navigate to="/profit-and-loss-ac" replace />} />
          <Route path="/ProfitAndLossACNew.aspx" element={<Navigate to="/profit-and-loss-acnew" replace />} />
          <Route path="/BalanceSheet.aspx" element={<Navigate to="/accounts" replace />} />
          <Route path="/BalanceSheetNew.aspx" element={<Navigate to="/accounts" replace />} />
          <Route path="/LedgerNewReport.aspx" element={<Navigate to="/ledger-new-report" replace />} />
          <Route path="/frmEmpDesignation.aspx" element={<Navigate to="/frm-emp-designation" replace />} />
          <Route path="/frmEmployeeRegistration.aspx" element={<Navigate to="/frm-employee-registration" replace />} />
          <Route path="/EmployeeTransfer.aspx" element={<Navigate to="/employee-transfer" replace />} />
          <Route path="/Attandence_Master.aspx" element={<Navigate to="/attandence-master" replace />} />
          <Route path="/SalaryMaster.aspx" element={<Navigate to="/salary-master" replace />} />
          <Route path="/SalaryDeductionHead.aspx" element={<Navigate to="/salary-deduction-head" replace />} />
          <Route path="/frmSalaryCalculation.aspx" element={<Navigate to="/frm-salary-calculation" replace />} />
          <Route path="/EmployeeReport.aspx" element={<Navigate to="/employee-report" replace />} />
          <Route path="/EmployeeSalaryDetails.aspx" element={<Navigate to="/employee-salary-details" replace />} />
          <Route path="/EmployeeLeaveReport.aspx" element={<Navigate to="/employee-leave-report" replace />} />
          <Route path="/EmployeeAbsentDeatils.aspx" element={<Navigate to="/employee-absent-deatils" replace />} />
          <Route path="/frmSalaryReport.aspx" element={<Navigate to="/frm-salary-report" replace />} />
          <Route path="/Subscription_Create.aspx" element={<Navigate to="/subscription-create" replace />} />
          <Route path="/SubscriptionNew.aspx" element={<Navigate to="/subscription-new" replace />} />
          <Route path="/PredebitNotification.aspx" element={<Navigate to="/predebit-notification" replace />} />
          <Route path="/PredebitExecution.aspx" element={<Navigate to="/predebit-execution" replace />} />
          <Route path="/RetryPredebitExecution.aspx" element={<Navigate to="/retry-predebit-execution" replace />} />
          <Route path="/CallingEntry.aspx" element={<Navigate to="/calling-entry" replace />} />
          <Route path="/DuplicateInsuRecpt.aspx" element={<Navigate to="/duplicate-insu-recpt" replace />} />
          <Route path="/DuplicateRecoveryRecpt.aspx" element={<Navigate to="/duplicate-recovery-recpt" replace />} />
          <Route path="/RecoveryReceipt.aspx" element={<Navigate to="/recovery-receipt" replace />} />
          <Route path="/PrintNoDuesCertificate.aspx" element={<Navigate to="/print-no-dues-certificate" replace />} />
          <Route path="/Duplicateschedulecharges.aspx" element={<Navigate to="/duplicateschedulecharges" replace />} />
          <Route path="/Duplicateapplicationform.aspx" element={<Navigate to="/duplicateapplicationform" replace />} />
          <Route path="/DuplicateSanctionLetter.aspx" element={<Navigate to="/duplicate-sanction-letter" replace />} />
          <Route path="/Loanagrementprint.aspx" element={<Navigate to="/loanagrementprint" replace />} />
          <Route path="/Duplicatedemandpromiss.aspx" element={<Navigate to="/duplicatedemandpromiss" replace />} />
          <Route path="/Duplicatedeedofguarantee.aspx" element={<Navigate to="/duplicatedeedofguarantee" replace />} />
          <Route path="/DuplicatePdcCheque.aspx" element={<Navigate to="/duplicate-pdc-cheque" replace />} />
          <Route path="/Duplicatevernacular.aspx" element={<Navigate to="/duplicatevernacular" replace />} />
          <Route path="/LoanCard.aspx" element={<Navigate to="/loan-card" replace />} />
          <Route path="/LoanCardNew.aspx" element={<Navigate to="/loan-card-new" replace />} />
          <Route path="/FixedLoanCard.aspx" element={<Navigate to="/fixed-loan-card" replace />} />
          <Route path="/MemberReport.aspx" element={<Navigate to="/member-report" replace />} />
          <Route path="/MemberReportNew.aspx" element={<Navigate to="/member-report-new" replace />} />
          <Route path="/Disbursement_Det_Report.aspx" element={<Navigate to="/disbursement-det-report" replace />} />
          <Route path="/Disbursement_Det_ReportNew.aspx" element={<Navigate to="/disbursement-det-report-new" replace />} />
          <Route path="/Recovery_Coll_Det_Report.aspx" element={<Navigate to="/recovery-coll-det-report" replace />} />
          <Route path="/Recovery_Coll_Det_ReportNew.aspx" element={<Navigate to="/recovery-coll-det-report-new" replace />} />
          <Route path="/Rec_summ_Det_Report.aspx" element={<Navigate to="/rec-summ-det-report" replace />} />
          <Route path="/Rec_summ_Det_ReportNew.aspx" element={<Navigate to="/rec-summ-det-report-new" replace />} />
          <Route path="/SettledReportNew.aspx" element={<Navigate to="/settled-report-new" replace />} />
          <Route path="/SettledReportNews.aspx" element={<Navigate to="/settled-report-news" replace />} />
          <Route path="/EmployeeReportNew.aspx" element={<Navigate to="/employee-report-new" replace />} />
          <Route path="/LoanAccountOpenReport.aspx" element={<Navigate to="/loan-account-open-report" replace />} />
          <Route path="/LoanAccountOpenReportNew.aspx" element={<Navigate to="/loan-account-open-report-new" replace />} />
          <Route path="/CollDemSheet.aspx" element={<Navigate to="/coll-dem-sheet" replace />} />
          <Route path="/CollDemSheetNew.aspx" element={<Navigate to="/coll-dem-sheet-new" replace />} />
          <Route path="/Consumerguide.aspx" element={<Navigate to="/consumerguide" replace />} />
          <Route path="/Consumerguidenew.aspx" element={<Navigate to="/consumerguidenew" replace />} />
          <Route path="/Cibilmfireport.aspx" element={<Navigate to="/cibilmfireport" replace />} />
          <Route path="/Cibilmfireportnew.aspx" element={<Navigate to="/cibilmfireportnew" replace />} />
          <Route path="/ExtraAmountReport.aspx" element={<Navigate to="/extra-amount-report" replace />} />
          <Route path="/LoanExpiryReport.aspx" element={<Navigate to="/loan-expiry-report" replace />} />
          <Route path="/LoanGrantorReport.aspx" element={<Navigate to="/loan-grantor-report" replace />} />
          <Route path="/LoanAccountReport.aspx" element={<Navigate to="/loan-account-report" replace />} />
          <Route path="/DefaultLoanAccount.aspx" element={<Navigate to="/default-loan-account" replace />} />
          <Route path="/DefaultLoanAccountNew.aspx" element={<Navigate to="/default-loan-account-new" replace />} />
          <Route path="/MandatesReport.aspx" element={<Navigate to="/mandates-report" replace />} />
          <Route path="/MandatesDetailsReport.aspx" element={<Navigate to="/mandates-details-report" replace />} />
          <Route path="/MandatesOnDateReport.aspx" element={<Navigate to="/mandates-on-date-report" replace />} />
          <Route path="/RevokeMandatesReport.aspx" element={<Navigate to="/revoke-mandates-report" replace />} />
          <Route path="/RevokeMandatesDetailsReport.aspx" element={<Navigate to="/revoke-mandates-details-report" replace />} />
          <Route path="/LoanBalanceReport.aspx" element={<Navigate to="/loan-balance-report" replace />} />
          <Route path="/AuditorOutstanding.aspx" element={<Navigate to="/auditor-outstanding" replace />} />
          <Route path="/CustomerStatement.aspx" element={<Navigate to="/customer-statement" replace />} />

          <Route
            path="*"
            element={
              <ProtectedShell>
                <PendingPage />
              </ProtectedShell>
            }
          />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}
