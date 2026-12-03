import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth-context';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';

// Static imports for shell & initial landing / login flow
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import ShopOnboardingPage from './pages/ShopOnboardingPage';

// Resilient lazy wrapper to recover from stale Vite dep hashes or transient chunk fetch failures
function isDynamicImportFetchError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk')
  );
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  moduleKey: string
) {
  return lazy(async () => {
    const storageKey = `kirana_lazy_reload_${moduleKey}`;
    try {
      const mod = await importer();
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // ignore storage errors
      }
      return mod;
    } catch (firstError) {
      if (!isDynamicImportFetchError(firstError)) {
        throw firstError;
      }
      // Retry once after a short delay in case Vite just finished optimizing deps
      await new Promise((resolve) => setTimeout(resolve, 400));
      try {
        const mod = await importer();
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          // ignore storage errors
        }
        return mod;
      } catch (secondError) {
        let alreadyReloaded = false;
        try {
          alreadyReloaded = sessionStorage.getItem(storageKey) === '1';
          if (!alreadyReloaded) {
            sessionStorage.setItem(storageKey, '1');
          }
        } catch {
          // ignore storage errors
        }
        if (!alreadyReloaded && typeof window !== 'undefined') {
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
        throw secondError;
      }
    }
  });
}

// Lazy-loaded retail application pages
const AboutUs = lazyWithRetry(() => import('./pages/AboutUs'), 'AboutUs');
const PrivacyPolicyPage = lazyWithRetry(() => import('./pages/PrivacyPolicyPage'), 'PrivacyPolicyPage');
const TermsPage = lazyWithRetry(() => import('./pages/TermsPage'), 'TermsPage');
const Dashboard = lazyWithRetry(() => import('./pages/Dashboard'), 'Dashboard');
const InventoryDashboard = lazyWithRetry(() => import('./pages/InventoryDashboard'), 'InventoryDashboard');
const ProductsPage = lazyWithRetry(() => import('./pages/ProductsPage'), 'ProductsPage');
const InventoryControl = lazyWithRetry(() => import('./pages/InventoryControl'), 'InventoryControl');
const ReturnsPage = lazyWithRetry(() => import('./pages/ReturnsPage'), 'ReturnsPage');
const SalesImportPage = lazyWithRetry(() => import('./pages/SalesImportPage'), 'SalesImportPage');
const ReorderRecommendationsPage = lazyWithRetry(() => import('./pages/ReorderRecommendationsPage'), 'ReorderRecommendationsPage');
const AiAssistantPage = lazyWithRetry(() => import('./pages/AiAssistantPage'), 'AiAssistantPage');
const StockMovements = lazyWithRetry(() => import('./pages/StockMovements'), 'StockMovements');
const VendorsPage = lazyWithRetry(() => import('./pages/SuppliersPage'), 'SuppliersPage');
const OrdersPage = lazyWithRetry(() => import('./pages/OrdersPage'), 'OrdersPage');
const ReportsPage = lazyWithRetry(() => import('./pages/ReportsPage'), 'ReportsPage');
const UsersPage = lazyWithRetry(() => import('./pages/UsersPage'), 'UsersPage');
const AdminPage = lazyWithRetry(() => import('./pages/AdminPage'), 'AdminPage');
const AdminBackupRecoveryPage = lazyWithRetry(() => import('./pages/AdminBackupRecoveryPage'), 'AdminBackupRecoveryPage');
const DataRecoveryPage = lazyWithRetry(() => import('./pages/DataRecoveryPage'), 'DataRecoveryPage');
const AdminDataManagement = lazyWithRetry(() => import('./pages/AdminDataManagement'), 'AdminDataManagement');
const BillingPage = lazyWithRetry(() => import('./pages/BillingPage'), 'BillingPage');
const SalesHistoryPage = lazyWithRetry(() => import('./pages/SalesHistoryPage'), 'SalesHistoryPage');
const SalesReturnsPage = lazyWithRetry(() => import('./pages/SalesReturnsPage'), 'SalesReturnsPage');
const SalesReportsPage = lazyWithRetry(() => import('./pages/SalesReportsPage'), 'SalesReportsPage');

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center p-8">
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 border-4 border-teal-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500 font-mono tracking-wider">Loading view...</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, needsOnboarding } = useAuth();

  if (loading) {
    return <RouteLoadingFallback />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (needsOnboarding) {
    return <Navigate to="/onboarding" replace />;
  }

  return <>{children}</>;
}

function OnboardingRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, needsOnboarding } = useAuth();

  if (loading) {
    return <RouteLoadingFallback />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!needsOnboarding) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <Router>
      <AuthProvider>
        <TooltipProvider>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/home" element={<LandingPage />} />
              <Route path="/landing" element={<LandingPage />} />
              <Route path="/about" element={<AboutUs />} />
              <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
              <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/terms-of-service" element={<Navigate to="/terms" replace />} />
              <Route path="/terms-and-conditions" element={<Navigate to="/terms" replace />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/onboarding" element={
                <OnboardingRoute>
                  <ShopOnboardingPage />
                </OnboardingRoute>
              } />
              <Route path="/*" element={
                <ProtectedRoute>
                  <DashboardLayout>
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <Routes>
                        <Route path="/dashboard" element={<Dashboard />} />
                        <Route path="/inventory/dashboard" element={<InventoryDashboard />} />
                        <Route path="/products" element={<ProductsPage />} />
                        <Route path="/inventory/control" element={<InventoryControl />} />
                        <Route path="/returns" element={<ReturnsPage />} />
                        <Route path="/inventory/sales-import" element={<SalesImportPage />} />
                        <Route path="/reorder-recommendations" element={<ReorderRecommendationsPage />} />
                        <Route path="/ai-assistant" element={<AiAssistantPage />} />
                        <Route path="/inventory/movements" element={<StockMovements />} />
                        <Route path="/vendors" element={<VendorsPage />} />
                        <Route path="/orders" element={<OrdersPage />} />
                        <Route path="/billing" element={<BillingPage />} />
                        <Route path="/billing/history" element={<SalesHistoryPage />} />
                        <Route path="/billing/returns" element={<SalesReturnsPage />} />
                        <Route path="/billing/reports" element={<SalesReportsPage />} />
                        <Route path="/reports" element={<ReportsPage />} />
                        <Route path="/users" element={<UsersPage />} />
                        <Route path="/admin" element={<AdminPage />} />
                        <Route path="/admin/backup-recovery" element={<AdminBackupRecoveryPage />} />
                        <Route path="/admin/data-recovery" element={<DataRecoveryPage />} />
                        <Route path="/admin/data-management" element={<AdminDataManagement />} />
                        <Route path="*" element={<div>404 Not Found</div>} />
                      </Routes>
                    </Suspense>
                  </DashboardLayout>
                </ProtectedRoute>
              } />
            </Routes>
          </Suspense>
          <Toaster position="top-right" />
        </TooltipProvider>
      </AuthProvider>
    </Router>
  );
}
