import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { POSProvider } from "./contexts/POSContext";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { InvoiceSettingsProvider } from "@/hooks/useInvoiceSettings";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { LicenseProvider } from "./contexts/LicenseContext";
import { ShopBrandProvider } from "./contexts/ShopBrandContext";
import { LicenseGate } from "./components/LicenseGate";
import { Layout } from "./components/Layout";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { isDesktopApp } from "./lib/isDesktop";
import { refreshTillProofHeaders, setTillIdentity } from "@/lib/api/client";
import { getDefaultRoute } from "./lib/permissions";
import { useShopLocale } from "@/hooks/useShopLocale";
import { BRAND } from "@/lib/branding";
import { useEditionBrand } from "@/hooks/useEditionBrand";

const Products = lazy(() => import("./pages/Products"));
const Customers = lazy(() => import("./pages/Customers"));
const Suppliers = lazy(() => import("./pages/Suppliers"));
const Purchases = lazy(() => import("./pages/Purchases"));
const StockAdjust = lazy(() => import("./pages/StockAdjust"));
const StockReport = lazy(() => import("./pages/StockReport"));
const PurchaseReport = lazy(() => import("./pages/PurchaseReport"));
const ProfitLoss = lazy(() => import("./pages/ProfitLoss"));
const AuditReport = lazy(() => import("./pages/AuditReport"));
const ItemProfit = lazy(() => import("./pages/ItemProfit"));
const Expenses = lazy(() => import("./pages/Expenses"));
const Quotations = lazy(() => import("./pages/Quotations"));
const DayClosePage = lazy(() => import("./pages/DayClose"));
const POS = lazy(() => import("./pages/POS"));
const Invoices = lazy(() => import("./pages/Invoices"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Profile = lazy(() => import("./pages/Profile"));
const Users = lazy(() => import("./pages/Users"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const Templates = import.meta.env.DEV
  ? lazy(() => import("./pages/Templates"))
  : null;
const Vouchers = lazy(() => import("./pages/Vouchers"));
const About = lazy(() => import("./pages/About"));
const Auth = lazy(() => import("./pages/Auth"));
const LicenseActivate = lazy(() => import("./pages/LicenseActivate"));
const NotFound = lazy(() => import("./pages/NotFound"));

const isDesktop = isDesktopApp();

function TillIdentityPrime() {
  useEffect(() => {
    if (!isDesktop || !window.electronAPI?.getDeviceInfo) return;
    void window.electronAPI.getDeviceInfo().then(async (info) => {
      const host =
        typeof info?.fingerprintMeta?.hostname === 'string'
          ? info.fingerprintMeta.hostname
          : undefined;
      setTillIdentity(info?.deviceId, host);
      await refreshTillProofHeaders(true);
    });
  }, []);
  return null;
}

function PageFallback() {
  return (
    <div className="flex min-h-[50vh] flex-1 items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
}

function FullPageFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
}

/** Keep Layout mounted; only page content suspends / crashes. */
function CustomersGate({ children }: { children: ReactNode }) {
  const { enableCustomers, loading } = useShopLocale();
  if (loading) {
    return <PageFallback />;
  }
  if (!enableCustomers) {
    return <Navigate to="/pos" replace />;
  }
  return <>{children}</>;
}

function QuotationsGate({ children }: { children: ReactNode }) {
  const { enableQuotations, loading } = useShopLocale();
  if (loading) {
    return <PageFallback />;
  }
  if (!enableQuotations) {
    return <Navigate to="/pos" replace />;
  }
  return <>{children}</>;
}

function SuppliersGate({ children }: { children: ReactNode }) {
  const { enableSuppliers, loading } = useShopLocale();
  if (loading) {
    return <PageFallback />;
  }
  if (!enableSuppliers) {
    return <Navigate to="/pos" replace />;
  }
  return <>{children}</>;
}

function PurchasesGate({ children }: { children: ReactNode }) {
  const { enablePurchases, loading } = useShopLocale();
  if (loading) {
    return <PageFallback />;
  }
  if (!enablePurchases) {
    return <Navigate to="/pos" replace />;
  }
  return <>{children}</>;
}

function AppPage({ children }: { children: ReactNode }) {
  return (
    <Layout>
      <ErrorBoundary variant="page">
        <Suspense fallback={<PageFallback />}>{children}</Suspense>
      </ErrorBoundary>
    </Layout>
  );
}

/** `/` has no page — send logged-in users to their first allowed route. */
function HomeRedirect() {
  const { user, role } = useAuth();
  return <Navigate to={getDefaultRoute(role, user?.permissions)} replace />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/auth"
        element={
          <ErrorBoundary variant="app">
            <Suspense fallback={<FullPageFallback />}>
              <Auth />
            </Suspense>
          </ErrorBoundary>
        }
      />
      {isDesktop && (
        <Route
          path="/license"
          element={
            <ErrorBoundary variant="app">
              <Suspense fallback={<FullPageFallback />}>
                <LicenseActivate />
              </Suspense>
            </ErrorBoundary>
          }
        />
      )}
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <HomeRedirect />
          </ProtectedRoute>
        }
      />
      <Route path="/pos" element={
        <ProtectedRoute page="pos">
          <AppPage><POS /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/products" element={
        <ProtectedRoute page={['products', 'priceList', 'labels']}>
          <AppPage><Products /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/customers" element={
        <ProtectedRoute page={['customers', 'credit', 'agingReport']}>
          <AppPage>
            <CustomersGate>
              <Customers />
            </CustomersGate>
          </AppPage>
        </ProtectedRoute>
      } />
      <Route path="/suppliers" element={
        <ProtectedRoute page={['suppliers', 'payables']}>
          <AppPage>
            <SuppliersGate>
              <Suppliers />
            </SuppliersGate>
          </AppPage>
        </ProtectedRoute>
      } />
      <Route path="/purchases" element={
        <ProtectedRoute page={['purchases', 'purchaseReturns']}>
          <AppPage>
            <PurchasesGate>
              <Purchases />
            </PurchasesGate>
          </AppPage>
        </ProtectedRoute>
      } />
      <Route path="/supplier-payments" element={
        <ProtectedRoute page={['suppliers', 'payables']}>
          <SuppliersGate>
            <Navigate to="/suppliers?view=payments" replace />
          </SuppliersGate>
        </ProtectedRoute>
      } />
      <Route path="/stock-adjust" element={
        <ProtectedRoute page="stockAdjust">
          <AppPage><StockAdjust /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/stock-report" element={
        <ProtectedRoute page="stockReport">
          <AppPage><StockReport /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/purchase-report" element={
        <ProtectedRoute page="purchaseReport">
          <AppPage>
            <PurchasesGate>
              <PurchaseReport />
            </PurchasesGate>
          </AppPage>
        </ProtectedRoute>
      } />
      <Route path="/profit-loss" element={
        <ProtectedRoute page="profitLoss">
          <AppPage><ProfitLoss /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/tax-register" element={
        <ProtectedRoute page="profitLoss">
          <Navigate to="/profit-loss?view=tax" replace />
        </ProtectedRoute>
      } />
      <Route path="/audit-log" element={
        <ProtectedRoute page="auditReport">
          <AppPage><AuditReport /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/item-profit" element={
        <ProtectedRoute page="itemProfit">
          <AppPage><ItemProfit /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/expenses" element={
        <ProtectedRoute page="expenses">
          <AppPage><Expenses /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/quotations" element={
        <ProtectedRoute page="quotations">
          <AppPage>
            <QuotationsGate>
              <Quotations />
            </QuotationsGate>
          </AppPage>
        </ProtectedRoute>
      } />
      <Route path="/day-close" element={
        <ProtectedRoute page="dayClose">
          <AppPage><DayClosePage /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/sales" element={
        <ProtectedRoute page={['invoices', 'returns']}>
          <AppPage><Invoices /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/sales-report" element={
        <ProtectedRoute page={['analytics', 'salePurchaseReport']}>
          <AppPage><Analytics /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/profile" element={
        <ProtectedRoute page="profile">
          <AppPage><Profile /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/vouchers" element={
        <ProtectedRoute page={['payables', 'credit']}>
          <AppPage><Vouchers /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/about" element={
        <ProtectedRoute page="about">
          <AppPage><About /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/users" element={
        <ProtectedRoute page="users">
          <AppPage><Users /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/settings" element={
        <ProtectedRoute page="settings">
          <AppPage><SettingsPage /></AppPage>
        </ProtectedRoute>
      } />
      {import.meta.env.DEV && Templates ? (
      <Route path="/templates" element={
        <ProtectedRoute page={['settings', 'templates']}>
          <AppPage><Templates /></AppPage>
        </ProtectedRoute>
      } />
      ) : null}
      <Route
        path="*"
        element={
          <Suspense fallback={<FullPageFallback />}>
            <NotFound />
          </Suspense>
        }
      />
    </Routes>
  );
}

function BrandDocumentTitle() {
  const { windowTitle } = useEditionBrand();
  useEffect(() => {
    document.title = windowTitle || BRAND.windowTitle;
  }, [windowTitle]);
  return null;
}

const App = () => (
  <ErrorBoundary variant="app">
    <TillIdentityPrime />
    <AuthProvider>
      <InvoiceSettingsProvider>
        <POSProvider>
          <TooltipProvider>
            <Toaster />
            <BrowserRouter>
              <LicenseProvider>
                <ShopBrandProvider>
                <BrandDocumentTitle />
                {isDesktop ? (
                  <LicenseGate>
                    <AppRoutes />
                  </LicenseGate>
                ) : (
                  <AppRoutes />
                )}
                </ShopBrandProvider>
              </LicenseProvider>
            </BrowserRouter>
          </TooltipProvider>
        </POSProvider>
      </InvoiceSettingsProvider>
    </AuthProvider>
  </ErrorBoundary>
);

export default App;
