/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthBridge } from './components/AuthBridge';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { ScrollRestoration } from './components/ScrollRestoration';
import { MetaPixelPageViews } from './components/MetaPixelPageViews';
import { InstallAppWelcome } from './components/member/InstallAppWelcome';
import { MemberAccessGate } from './components/member/MemberAccessGate';
import { LandingPage } from './pages/public/LandingPage';
import { QuizPage } from './pages/public/QuizPage';
import { PaymentPage } from './pages/public/PaymentPage';
import { PaymentSuccessPage } from './pages/public/PaymentSuccessPage';
import { ProfileFormPage } from './pages/public/ProfileFormPage';
import { ThankYouPlaceholderPage } from './pages/public/ThankYouPlaceholderPage';
import { PrivacyPage } from './pages/public/PrivacyPage';
import { TermsPage } from './pages/public/TermsPage';
import { MemberLoginPage } from './pages/public/MemberLoginPage';
import { SignUpPage } from './pages/public/SignUpPage';
import { MemberProfileSetupPage } from './pages/public/MemberProfileSetupPage';
import { ResetPasswordPage } from './pages/public/ResetPasswordPage';
import { readPersistedSession } from './lib/memberSnapshot';
import { MotionProvider } from './components/ui/motion-controls';

/*
 * The member area is split into its own chunks so a first-time visitor does not
 * download it. `warmMemberRoutes` fetches every chunk shortly after the first
 * paint (immediately for a signed-in member), so moving between tabs never
 * waits on a download — the Suspense fallback is a shape, not a blank screen.
 */
const MemberDashboardPage = lazy(() =>
  import('./pages/public/MemberDashboardPage').then((m) => ({ default: m.MemberDashboardPage }))
);
const MateProfilePage = lazy(() =>
  import('./pages/public/MateProfilePage').then((m) => ({ default: m.MateProfilePage }))
);
const InterestsPage = lazy(() =>
  import('./pages/public/InterestsPage').then((m) => ({ default: m.InterestsPage }))
);
const PlansPage = lazy(() =>
  import('./pages/public/PlansPage').then((m) => ({ default: m.PlansPage }))
);
const BoostPage = lazy(() =>
  import('./pages/public/BoostPage').then((m) => ({ default: m.BoostPage }))
);
const MyAccountPage = lazy(() =>
  import('./pages/public/MyAccountPage').then((m) => ({ default: m.MyAccountPage }))
);
const VerifiedPage = lazy(() =>
  import('./pages/public/VerifiedPage').then((m) => ({ default: m.VerifiedPage }))
);
const LikesPage = lazy(() =>
  import('./pages/public/LikesPage').then((m) => ({ default: m.LikesPage }))
);
const ChatListPage = lazy(() =>
  import('./pages/public/ChatListPage').then((m) => ({ default: m.ChatListPage }))
);
const ChatThreadPage = lazy(() =>
  import('./pages/public/ChatThreadPage').then((m) => ({ default: m.ChatThreadPage }))
);

const WhoViewedYouPage = lazy(() =>
  import('./pages/public/WhoViewedYouPage').then((m) => ({ default: m.WhoViewedYouPage }))
);

function warmMemberRoutes() {
  void import('./pages/public/MemberDashboardPage');
  void import('./pages/public/MateProfilePage');
  void import('./pages/public/InterestsPage');
  void import('./pages/public/PlansPage');
  void import('./pages/public/MyAccountPage');
  void import('./pages/public/VerifiedPage');
  void import('./pages/public/LikesPage');
  void import('./pages/public/ChatListPage');
  void import('./pages/public/ChatThreadPage');
  void import('./pages/public/WhoViewedYouPage');
}

/** A quiet placeholder that keeps the page's shape while a chunk arrives. */
const PageSkeleton = () => (
  <div className="app-shell bg-ivory">
    <div className="shell py-8" aria-hidden>
      <div className="flex items-center justify-between">
        <div className="h-9 w-9 animate-pulse rounded-full bg-sunken" />
        <div className="h-6 w-24 animate-pulse rounded bg-sunken" />
      </div>
      <div className="mt-8 h-6 w-48 animate-pulse rounded bg-sunken" />
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="aspect-[4/5] animate-pulse rounded-lg bg-sunken" />
        ))}
      </div>
    </div>
  </div>
);

// Admin modules lazy-loaded so the public bundle does not grow
const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage'));
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage'));
const AdminActivityPage = lazy(() => import('./pages/admin/AdminActivityPage'));
const AdminProfilesPage = lazy(() => import('./pages/admin/AdminProfilesPage'));
const AdminProfileDetailPage = lazy(() => import('./pages/admin/AdminProfileDetailPage'));
const AdminMatchesPage = lazy(() => import('./pages/admin/AdminMatchesPage'));
const AdminLeadsPage = lazy(() => import('./pages/admin/AdminLeadsPage'));
const AdminLeadDetailPage = lazy(() => import('./pages/admin/AdminLeadDetailPage'));
const AdminCampaignsPage = lazy(() => import('./pages/admin/AdminCampaignsPage'));
const AdminAnnouncementsPage = lazy(() => import('./pages/admin/AdminAnnouncementsPage'));
const AdminResponsesPage = lazy(() => import('./pages/admin/AdminResponsesPage'));
const AdminMutualMatchesPage = lazy(() => import('./pages/admin/AdminMutualMatchesPage'));
const AdminSecurityPage = lazy(() => import('./pages/admin/AdminSecurityPage'));
const AdminPlansPage = lazy(() => import('./pages/admin/AdminPlansPage'));
const AdminPaymentsPage = lazy(() => import('./pages/admin/AdminPaymentsPage'));
const AdminIntroductionsPage = lazy(() => import('./pages/admin/AdminIntroductionsPage'));
const AdminInterestsPage = lazy(() => import('./pages/admin/AdminInterestsPage'));
const AdminIntentionsPage = lazy(() => import('./pages/admin/AdminIntentionsPage'));
const AdminPhotoHealthPage = lazy(() => import('./pages/admin/AdminPhotoHealthPage'));
const AdminAccessPage = lazy(() => import('./pages/admin/AdminAccessPage'));
const AdminRegisteredUsersPage = lazy(() => import('./pages/admin/AdminRegisteredUsersPage'));
const AdminOnlinePage = lazy(() => import('./pages/admin/AdminOnlinePage'));
const AdminAuthGuard = lazy(() =>
  import('./components/admin/AdminAuthGuard').then((m) => ({ default: m.AdminAuthGuard }))
);

const AdminSuspenseFallback = () => (
  <div className="min-h-svh bg-[#F5F3F0] flex items-center justify-center p-4">
    <div className="w-8 h-8 border-3 border-rose-900 border-t-transparent rounded-full animate-spin" />
  </div>
);

export default function App() {
  useEffect(() => {
    // Signed-in members get their route chunks straight away; visitors warm
    // them in the background so signing in is instant too.
    const delay = readPersistedSession() ? 150 : 4000;
    const timer = window.setTimeout(warmMemberRoutes, delay);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <BrowserRouter>
      <MotionProvider>
      {/* Session → cache bridge and per-entry scroll restoration. Both sit
          outside <Routes> so they survive every page change. */}
      <AuthBridge />
      <ScrollRestoration />
      {/* Meta Pixel PageView on first load and on every route change. */}
      <MetaPixelPageViews />
      {/* "A new version is ready" — checked on open, on resume and every 30 min. */}
      <AppUpdateBanner />
      {/* One "Get the app" nudge for signed-in members, never while another
          overlay is open and never once the app is installed. */}
      <InstallAppWelcome />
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

        {/* ========================================================= */}
        {/* MEMBER AREA: free account → free profile → dashboard       */}
        {/* ========================================================= */}
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="/profile-setup" element={<MemberProfileSetupPage />} />
        <Route
          path="/dashboard"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MemberAccessGate>
                <MemberDashboardPage />
              </MemberAccessGate>
            </Suspense>
          }
        />
        <Route
          path="/mates/:id"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MemberAccessGate>
                <MateProfilePage />
              </MemberAccessGate>
            </Suspense>
          }
        />
        <Route
          path="/me"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MyAccountPage />
            </Suspense>
          }
        />
        <Route
          path="/verified"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <VerifiedPage />
            </Suspense>
          }
        />
        <Route
          path="/chat"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MemberAccessGate>
                <ChatListPage />
              </MemberAccessGate>
            </Suspense>
          }
        />
        <Route
          path="/chat/:threadId"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MemberAccessGate>
                <ChatThreadPage />
              </MemberAccessGate>
            </Suspense>
          }
        />
        <Route
          path="/interests"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MemberAccessGate>
                <InterestsPage />
              </MemberAccessGate>
            </Suspense>
          }
        />
        <Route
          path="/viewed-you"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MemberAccessGate>
                <WhoViewedYouPage />
              </MemberAccessGate>
            </Suspense>
          }
        />
        <Route
          path="/likes"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MemberAccessGate>
                <LikesPage />
              </MemberAccessGate>
            </Suspense>
          }
        />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route
          path="/plans"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <PlansPage />
            </Suspense>
          }
        />
        <Route
          path="/boost"
          element={
            <Suspense fallback={<PageSkeleton />}>
              <MemberAccessGate>
                <BoostPage />
              </MemberAccessGate>
            </Suspense>
          }
        />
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
          path="/admin/activity"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminActivityPage />}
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
          path="/admin/photo-health"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminPhotoHealthPage />}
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
          path="/admin/introductions"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminIntroductionsPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/announcements"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminAnnouncementsPage />}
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
          path="/admin/interests"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminInterestsPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/intentions"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminIntentionsPage />}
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
          path="/admin/access"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminAccessPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />
        <Route
          path="/admin/registered-users"
                    element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminRegisteredUsersPage />}
              </AdminAuthGuard>
            </Suspense>
          }
        />

        <Route
          path="/admin/online"
          element={
            <Suspense fallback={<AdminSuspenseFallback />}>
              <AdminAuthGuard>
                {() => <AdminOnlinePage />}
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
      </MotionProvider>
    </BrowserRouter>
  );
}
