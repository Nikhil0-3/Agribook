import React, { Suspense, lazy, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { RoleShell } from './components/layout/RoleShell';
import { CapabilityGuard, LandingRedirect } from './components/CapabilityGuard';
import { Toaster } from './components/ui';
import { OfflinePill } from './components/domain/OfflinePill';
import { PlanLimitModal } from './components/domain/PlanLimitModal';
import { LoadingSkeleton } from './components/common/LoadingSkeleton';
import { SessionLoadingScreen, WakingServerPill } from './components/common/ServerStatusBanner';
import { PwaUpdateBanner } from './components/common/PwaUpdateBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { startSyncLifecycle } from './lib/syncEngine';
import { reportPushInteraction, subscribeBrowserAndSync } from './lib/webPush';
import { useUiStore } from './stores/uiStore';
import Login from './pages/Login';
import LandingPage from './pages/LandingPage';

const DesignSystem = lazy(() => import('./pages/DesignSystem'));
const Dashboard = lazy(() => import('./pages/Dashboard.tsx'));
const Plots = lazy(() => import('./pages/Plots'));
const PlotDetail = lazy(() => import('./pages/PlotDetail'));
const Crops = lazy(() => import('./pages/Crops'));
const CreateCycle = lazy(() => import('./pages/CreateCycle'));
const CycleDetail = lazy(() => import('./pages/CycleDetail'));
const PartnerStatement = lazy(() => import('./pages/PartnerStatement'));
const Workers = lazy(() => import('./pages/Workers'));
const Partners = lazy(() => import('./pages/Partners'));
const WorkerDetail = lazy(() => import('./pages/WorkerDetail'));
const WorkerStatement = lazy(() => import('./pages/WorkerStatement'));
const Attendance = lazy(() => import('./pages/Attendance'));
const Expenses = lazy(() => import('./pages/Expenses'));
const Payments = lazy(() => import('./pages/Payments'));
const Market = lazy(() => import('./pages/Market'));
const Receivables = lazy(() => import('./pages/Receivables'));
const Weather = lazy(() => import('./pages/Weather'));
const Reports = lazy(() => import('./pages/Reports'));
const CyclePnl = lazy(() => import('./pages/CyclePnl'));
const Settings = lazy(() => import('./pages/Settings'));
const FarmAudit = lazy(() => import('./pages/FarmAudit'));
const OperationsHealth = lazy(() => import('./pages/OperationsHealth'));
const ResearchBaseline = lazy(() => import('./pages/ResearchBaseline'));
const PermissionMatrix = lazy(() => import('./pages/PermissionMatrix'));
const ChangePin = lazy(() => import('./pages/ChangePin'));
const VerifyStatement = lazy(() => import('./pages/VerifyStatement'));
const SyncQueue = lazy(() => import('./pages/SyncQueue'));
const PartnerHome = lazy(() => import('./pages/PartnerHome'));
const PartnerCycleView = lazy(() => import('./pages/PartnerCycleView'));
const PartnerStatementList = lazy(() => import('./pages/PartnerStatementList'));
const PartnerProfile = lazy(() => import('./pages/PartnerProfile'));
const Requests = lazy(() => import('./pages/Requests'));
const WorkerHome = lazy(() => import('./pages/WorkerHome'));
const WorkerDays = lazy(() => import('./pages/WorkerDays'));
const WorkerMoney = lazy(() => import('./pages/WorkerMoney'));
const WorkerProfile = lazy(() => import('./pages/WorkerProfile'));
const AdminFarms = lazy(() => import('./pages/AdminFarms'));
const AdminFarmDetail = lazy(() => import('./pages/AdminFarmDetail'));
const AdminMasters = lazy(() => import('./pages/AdminMasters'));
const AdminAudit = lazy(() => import('./pages/AdminAudit'));
const AdminStats = lazy(() => import('./pages/AdminStats'));
import { ImpersonationBanner } from './components/layout/ImpersonationBanner';

const ProtectedRoute = ({ children }) => {
  const { user, loading, reconnecting, refreshSession } = useAuth();
  if (loading || (reconnecting && !user)) {
    return (
      <SessionLoadingScreen
        reconnecting={reconnecting}
        onRetry={() => void refreshSession()}
        skeletonCount={5}
      />
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
};

const SuperAdminGuard = ({ children }) => {
  const { user, loading, reconnecting, refreshSession } = useAuth();
  if (loading || (reconnecting && !user)) {
    return (
      <SessionLoadingScreen
        reconnecting={reconnecting}
        onRetry={() => void refreshSession()}
      />
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'superadmin') return <LandingRedirect />;
  return children;
};

const RootEntry = () => {
  const { user, loading, reconnecting, refreshSession } = useAuth();
  if (loading || (reconnecting && !user)) {
    return (
      <SessionLoadingScreen
        reconnecting={reconnecting}
        onRetry={() => void refreshSession()}
        skeletonCount={3}
        skeletonHeight="200px"
      />
    );
  }
  if (!user) {
    return <LandingPage />;
  }
  return (
    <RoleShell>
      <CapabilityGuard capability="report.read">
        <Dashboard />
      </CapabilityGuard>
    </RoleShell>
  );
};

const AppRoutes = () => {
  const { loading, reconnecting, user, farm, refreshSession } = useAuth();
  const queryClient = useQueryClient();
  const collapseSidebar = useUiStore((s) => s.collapseSidebar);

  useEffect(() => {
    if (!reconnecting || user || typeof window === 'undefined') return;
    const onRecover = () => {
      void refreshSession();
    };
    window.addEventListener('online', onRecover);
    window.addEventListener('focus', onRecover);
    return () => {
      window.removeEventListener('online', onRecover);
      window.removeEventListener('focus', onRecover);
    };
  }, [reconnecting, user, refreshSession]);

  useEffect(() => {
    collapseSidebar();
  }, [user?.id, user?.role, collapseSidebar]);

  useEffect(() => {
    if (!user || !farm?.id) return;
    return startSyncLifecycle(queryClient);
  }, [user, farm?.id, queryClient]);

  useEffect(() => {
    if (!user?.id || user.role === 'superadmin') return;
    void subscribeBrowserAndSync(user.id).catch(() => undefined);

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('push_interacted') === '1') {
        void reportPushInteraction();
      }
    }

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const onSwMessage = (event) => {
        if (event?.data?.type === 'AGRIBOOK_PUSH_INTERACTION') {
          void reportPushInteraction();
        }
      };
      navigator.serviceWorker.addEventListener('message', onSwMessage);
      return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
    return undefined;
  }, [user?.id, user?.role]);

  if (loading || (reconnecting && !user)) {
    return (
      <SessionLoadingScreen
        reconnecting={reconnecting}
        onRetry={() => void refreshSession()}
        skeletonCount={3}
        skeletonHeight="200px"
      />
    );
  }

  return (
    <>
      <WakingServerPill />
      <ImpersonationBanner />
      {user ? <OfflinePill /> : null}
      <Suspense fallback={<div className="p-6"><LoadingSkeleton count={3} height="160px" /></div>}>
        <Routes>
      {import.meta.env.DEV ? <Route path="/design" element={<DesignSystem />} /> : null}
      <Route path="/login" element={<Login />} />
      <Route path="/admin/login" element={<Login adminOnly />} />
      <Route path="/verify/:hash" element={<VerifyStatement />} />
      <Route path="/verify" element={<VerifyStatement />} />
      <Route path="/change-pin" element={<ProtectedRoute><ChangePin /></ProtectedRoute>} />
      <Route path="/" element={<RootEntry />} />
      <Route element={<ProtectedRoute><RoleShell /></ProtectedRoute>}>
        <Route
          path="plots"
          element={
            <CapabilityGuard capability="cycle.read">
              <Plots />
            </CapabilityGuard>
          }
        />
        <Route
          path="plots/:id"
          element={
            <CapabilityGuard capability="cycle.read">
              <PlotDetail />
            </CapabilityGuard>
          }
        />
        <Route
          path="plots/:id/cycles/new"
          element={
            <CapabilityGuard capability="cycle.write">
              <CreateCycle />
            </CapabilityGuard>
          }
        />
        <Route
          path="crops"
          element={
            <CapabilityGuard capability="cycle.read">
              <Crops />
            </CapabilityGuard>
          }
        />
        <Route
          path="cycles/new"
          element={
            <CapabilityGuard capability="cycle.write">
              <CreateCycle />
            </CapabilityGuard>
          }
        />
        <Route
          path="cycles/:id"
          element={
            <CapabilityGuard capability="cycle.read">
              <CycleDetail />
            </CapabilityGuard>
          }
        />
        <Route
          path="partnerships/:id/statement"
          element={
            <CapabilityGuard capability="partnership.read">
              <PartnerStatement />
            </CapabilityGuard>
          }
        />
        <Route
          path="statements/partner/:id"
          element={
            <CapabilityGuard capability="partnership.read">
              <PartnerStatement />
            </CapabilityGuard>
          }
        />
        <Route
          path="workers"
          element={
            <CapabilityGuard capability="worker.read">
              <Workers />
            </CapabilityGuard>
          }
        />
        <Route
          path="workers/:id"
          element={
            <CapabilityGuard capability="worker.read">
              <WorkerDetail />
            </CapabilityGuard>
          }
        />
        <Route
          path="workers/:id/statement"
          element={
            <CapabilityGuard capability="worker.read">
              <WorkerStatement />
            </CapabilityGuard>
          }
        />
        <Route
          path="partners"
          element={
            <CapabilityGuard capability="partnership.write">
              <Partners />
            </CapabilityGuard>
          }
        />
        <Route
          path="attendance"
          element={
            <CapabilityGuard capability="attendance.read">
              <Attendance />
            </CapabilityGuard>
          }
        />
        <Route
          path="expenses"
          element={
            <CapabilityGuard capability="expense.read">
              <Expenses />
            </CapabilityGuard>
          }
        />
        <Route
          path="payments"
          element={
            <CapabilityGuard capability="worker.read">
              <Payments />
            </CapabilityGuard>
          }
        />
        <Route
          path="market"
          element={
            <CapabilityGuard capability="sale.read">
              <Market />
            </CapabilityGuard>
          }
        />
        <Route
          path="sales"
          element={
            <CapabilityGuard capability="sale.read">
              <Market />
            </CapabilityGuard>
          }
        />
        <Route
          path="receivables"
          element={
            <CapabilityGuard capability="sale.read">
              <Receivables />
            </CapabilityGuard>
          }
        />
        <Route
          path="weather"
          element={
            <CapabilityGuard capability="cycle.read">
              <Weather />
            </CapabilityGuard>
          }
        />
        <Route
          path="reports"
          element={
            <CapabilityGuard capability="cycle.read">
              <Reports />
            </CapabilityGuard>
          }
        />
        <Route
          path="reports/cycles/:id"
          element={
            <CapabilityGuard capability="cycle.read">
              <CyclePnl />
            </CapabilityGuard>
          }
        />
        <Route
          path="partner"
          element={
            <CapabilityGuard capability="cycle.read">
              <PartnerHome />
            </CapabilityGuard>
          }
        />
        <Route
          path="partner/cycles/:id"
          element={
            <CapabilityGuard capability="cycle.read">
              <PartnerCycleView />
            </CapabilityGuard>
          }
        />
        <Route
          path="partner/statement"
          element={
            <CapabilityGuard capability="partnership.read">
              <PartnerStatementList />
            </CapabilityGuard>
          }
        />
        <Route
          path="partner/profile"
          element={
            <CapabilityGuard capability="cycle.read">
              <PartnerProfile />
            </CapabilityGuard>
          }
        />
        <Route
          path="requests"
          element={
            <CapabilityGuard capability="cycle.read">
              <Requests />
            </CapabilityGuard>
          }
        />
        <Route
          path="settings"
          element={
            <CapabilityGuard capability="settings.manage">
              <Settings />
            </CapabilityGuard>
          }
        />
        <Route
          path="audit"
          element={
            <CapabilityGuard capability="audit.read">
              <FarmAudit />
            </CapabilityGuard>
          }
        />
        <Route
          path="operations"
          element={
            <CapabilityGuard capability="settings.manage">
              <OperationsHealth />
            </CapabilityGuard>
          }
        />
        <Route path="research" element={<ResearchBaseline />} />
        <Route path="permissions" element={<PermissionMatrix />} />
        <Route path="sync" element={<SyncQueue />} />
        <Route
          path="worker"
          element={
            <CapabilityGuard capability="attendance.read">
              <WorkerHome />
            </CapabilityGuard>
          }
        />
        <Route
          path="worker/days"
          element={
            <CapabilityGuard capability="attendance.read">
              <WorkerDays />
            </CapabilityGuard>
          }
        />
        <Route
          path="worker/money"
          element={
            <CapabilityGuard capability="attendance.read">
              <WorkerMoney />
            </CapabilityGuard>
          }
        />
        <Route
          path="worker/profile"
          element={
            <CapabilityGuard capability="attendance.read">
              <WorkerProfile />
            </CapabilityGuard>
          }
        />
        <Route
          path="admin"
          element={
            <SuperAdminGuard>
              <AdminFarms />
            </SuperAdminGuard>
          }
        />
        <Route
          path="admin/farms/:id"
          element={
            <SuperAdminGuard>
              <AdminFarmDetail />
            </SuperAdminGuard>
          }
        />
        <Route
          path="admin/masters"
          element={
            <SuperAdminGuard>
              <AdminMasters />
            </SuperAdminGuard>
          }
        />
        <Route
          path="admin/audit"
          element={
            <SuperAdminGuard>
              <AdminAudit />
            </SuperAdminGuard>
          }
        />
        <Route
          path="admin/stats"
          element={
            <SuperAdminGuard>
              <AdminStats />
            </SuperAdminGuard>
          }
        />
        <Route path="*" element={<LandingRedirect />} />
      </Route>
    </Routes>
      </Suspense>
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AppRoutes />
          <PlanLimitModal />
          <PwaUpdateBanner />
        </BrowserRouter>
        <Toaster />
      </AuthProvider>
    </ErrorBoundary>
  );
}
