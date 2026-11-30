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

// Lazy-loaded retail application pages
const AboutUs = lazy(() => import('./pages/AboutUs'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const InventoryDashboard = lazy(() => import('./pages/InventoryDashboard'));
const ProductsPage = lazy(() => import('./pages/ProductsPage'));
const InventoryControl = lazy(() => import('./pages/InventoryControl'));
const SalesImportPage = lazy(() => import('./pages/SalesImportPage'));
const ReorderRecommendationsPage = lazy(() => import('./pages/ReorderRecommendationsPage'));
const AiAssistantPage = lazy(() => import('./pages/AiAssistantPage'));
const StockMovements = lazy(() => import('./pages/StockMovements'));
const VendorsPage = lazy(() => import('./pages/SuppliersPage'));
const OrdersPage = lazy(() => import('./pages/OrdersPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const AdminBackupRecoveryPage = lazy(() => import('./pages/AdminBackupRecoveryPage'));
const DataRecoveryPage = lazy(() => import('./pages/DataRecoveryPage'));
const AdminDataManagement = lazy(() => import('./pages/AdminDataManagement'));
const BillingPage = lazy(() => import('./pages/BillingPage'));
const SalesHistoryPage = lazy(() => import('./pages/SalesHistoryPage'));
const SalesReturnsPage = lazy(() => import('./pages/SalesReturnsPage'));
const SalesReportsPage = lazy(() => import('./pages/SalesReportsPage'));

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
