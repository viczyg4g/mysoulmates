/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { LandingPage } from './pages/public/LandingPage';
import { QuizPage } from './pages/public/QuizPage';
import { PaymentPage } from './pages/public/PaymentPage';
import { PaymentSuccessPage } from './pages/public/PaymentSuccessPage';
import { ProfileFormPage } from './pages/public/ProfileFormPage';
import { ThankYouPlaceholderPage } from './pages/public/ThankYouPlaceholderPage';
import { PrivacyPage } from './pages/public/PrivacyPage';
import { TermsPage } from './pages/public/TermsPage';
import { MemberLoginPage } from './pages/public/MemberLoginPage';

// Admin modules lazy-loaded so the public bundle does not grow
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage'));
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage'));
const AdminProfilesPage = lazy(() => import('./pages/admin/AdminProfilesPage'));
const AdminProfileDetailPage = lazy(() => import('./pages/admin/AdminProfileDetailPage'));
const AdminMatchesPage = lazy(() => import('./pages/admin/AdminMatchesPage'));
const AdminLeadsPage = lazy(() => import('./pages/admin/AdminLeadsPage'));
const AdminLeadDetailPage = lazy(() => import('./pages/admin/AdminLeadDetailPage'));
const AdminCampaignsPage = lazy(() => import('./pages/admin/AdminCampaignsPage'));
const AdminResponsesPage = lazy(() => import('./pages/admin/AdminResponsesPage'));
const AdminMutualMatchesPage = lazy(() => import('./pages/admin/AdminMutualMatchesPage'));
const AdminSecurityPage = lazy(() => import('./pages/admin/AdminSecurityPage'));
const AdminPlansPage = lazy(() => import('./pages/admin/AdminPlansPage'));
const AdminPaymentsPage = lazy(() => import('./pages/admin/AdminPaymentsPage'));
const AdminAuthGuard = lazy(() =>
  import('./components/admin/AdminAuthGuard').then((m) => ({ default: m.AdminAuthGuard }))
);

const AdminSuspenseFallback = () => (
  <div className="min-h-screen bg-[#F5F3F0] flex items-center justify-center p-4">
    <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin" />
  </div>
);

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* ========================================================= */}
        {/* PUBLIC FUNNEL (Stages 1 to 5) - Zero changes */}
        {/* ========================================================= */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/quiz" element={<QuizPage />} />
        <Route path="/payment" element={<PaymentPage />} />
        <Route path="/payment/success/:paymentId" element={<PaymentSuccessPage />} />
        <Route path="/access/:token" element={<ProfileFormPage />} />
        <Route path="/thank-you" element={<ThankYouPlaceholderPage />} />
        <Route path="/login" element={<MemberLoginPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />

        {/* ========================================================= */}
        {/* STAGE 6A & 6B: ADMIN CONSOLE (Lazy loaded, isolated) */}
        {/* ========================================================= */}
        <Route
          path="/admin"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminLoginPage />
            </Suspense>
          }
        />
        <Route
          path="/admin/dashboard"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {(admin) => <AdminDashboardPage admin={admin} />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/leads"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminLeadsPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/leads/:id"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminLeadDetailPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/profiles"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminProfilesPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/profiles/:id"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminProfileDetailPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/profiles/:id/matches"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminMatchesPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/campaigns"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminCampaignsPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/responses"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminResponsesPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/matches"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminMutualMatchesPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/security"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminSecurityPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/plans"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminPlansPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/payments"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminPaymentsPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />

        {/* Catch-all: Redirect to / */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
