import React from 'react';
import { registerServiceWorker } from './pwa.js';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import { TestModeProvider } from './testmode.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import PanPage from './pages/PanPage.jsx';
import AadhaarPage from './pages/AadhaarPage.jsx';
import History from './pages/History.jsx';
import KycDone from './pages/KycDone.jsx';
import Users from './pages/Users.jsx';
import ApiKeys from './pages/ApiKeys.jsx';
import Docs from './pages/Docs.jsx';
import AdminKeys from './pages/AdminKeys.jsx';
import Statements from './pages/Statements.jsx';
import AadhaarPanPage from './pages/AadhaarPanPage.jsx';
import SanctionsPage from './pages/SanctionsPage.jsx';
import SanctionsBulk from './pages/SanctionsBulk.jsx';
import CibilPage from './pages/CibilPage.jsx';
import GstPage from './pages/GstPage.jsx';
import BankPage from './pages/BankPage.jsx';
import DlPage from './pages/DlPage.jsx';
import VoterPage from './pages/VoterPage.jsx';
import AadhaarValidationPage from './pages/AadhaarValidationPage.jsx';
import CourtSearchPage from './pages/CourtSearchPage.jsx';
import LegalCheckPage from './pages/LegalCheckPage.jsx';
import PassportPage from './pages/PassportPage.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import Vendors from './pages/Vendors.jsx';
import { Terms, Privacy } from './pages/Legal.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import ServiceStatus from './pages/ServiceStatus.jsx';
import AdminInvoices from './pages/AdminInvoices.jsx';
import WalletRequests from './pages/WalletRequests.jsx';
import ClientWallet from './pages/ClientWallet.jsx';
import SubUsers from './pages/SubUsers.jsx';
import PasswordRequests from './pages/PasswordRequests.jsx';
import './styles.css';

function Protected({ children }) {
  const { loggedIn } = useAuth();
  const loc = useLocation();
  return loggedIn ? children : <Navigate to="/login" replace state={{ from: loc.pathname }} />;
}

// Super admin only manages client accounts; clients run the verifications
function AppRoutes() {
  const { isSuper, isSub } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {/* Public: customers land here after DigiLocker */}
      <Route path="/kyc-done" element={<KycDone />} />
      {/* Public legal pages, open without login */}
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route element={<Protected><Layout /></Protected>}>
        {isSuper ? (
          <>
            <Route path="/dashboard" element={<AdminDashboard />} />
            <Route path="/users" element={<Users />} />
            <Route path="/history" element={<History />} />
            <Route path="/admin-keys" element={<AdminKeys />} />
            <Route path="/admin-invoices" element={<AdminInvoices />} />
            <Route path="/wallet-requests" element={<WalletRequests />} />
            <Route path="/password-requests" element={<PasswordRequests />} />
            <Route path="/vendors" element={<Vendors />} />
            <Route path="/service-status" element={<ServiceStatus />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </>
        ) : (
          <>
            <Route path="/" element={<Dashboard />} />
            <Route path="/pan" element={<PanPage />} />
            <Route path="/aadhaar" element={<AadhaarPage key="full" />} />
            <Route path="/aadhaar-pan" element={<AadhaarPanPage />} />
            <Route path="/sanctions" element={<SanctionsPage key="name" />} />
            <Route path="/sanctions/bulk" element={<SanctionsBulk />} />
            <Route path="/sanctions/id" element={<SanctionsPage key="id" variant="id" />} />
            <Route path="/cibil" element={<CibilPage />} />
            <Route path="/gst" element={<GstPage />} />
            <Route path="/bank" element={<BankPage />} />
            <Route path="/dl" element={<DlPage />} />
            <Route path="/voter" element={<VoterPage />} />
            <Route path="/aadhaar-validation" element={<AadhaarValidationPage />} />
            <Route path="/court-search" element={<CourtSearchPage />} />
            <Route path="/legal-check" element={<LegalCheckPage />} />
            <Route path="/passport" element={<PassportPage />} />
            <Route path="/history" element={<History />} />
            <Route path="/keys" element={<ApiKeys />} />
            <Route path="/docs" element={<Docs />} />
            <Route path="/statements" element={<Statements />} />
            <Route path="/wallet" element={<ClientWallet />} />
            <Route path="/password" element={isSub ? <Navigate to="/" replace /> : <ChangePassword />} />
            <Route path="/sub-users" element={<SubUsers />} />
            <Route path="/invoices" element={<Navigate to="/statements" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        )}
      </Route>
    </Routes>
  );
}

registerServiceWorker(); // installable app + push notifications

ReactDOM.createRoot(document.getElementById('root')).render(
  <AuthProvider>
   <TestModeProvider>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
   </TestModeProvider>
  </AuthProvider>
);
