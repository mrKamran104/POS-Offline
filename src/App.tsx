import { Suspense, lazy, type ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { DemoClearConfirmDialog } from "@/components/DemoClearConfirmDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { POSProvider } from "./contexts/POSContext";
import { AuthProvider } from "./contexts/AuthContext";
import { InvoiceSettingsProvider } from "./contexts/InvoiceSettingsContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { LicenseProvider } from "./contexts/LicenseContext";
import { LicenseGate } from "./components/LicenseGate";
import { Layout } from "./components/Layout";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { isDesktopApp } from "./lib/isDesktop";

const Products = lazy(() => import("./pages/Products"));
const Customers = lazy(() => import("./pages/Customers"));
const Suppliers = lazy(() => import("./pages/Suppliers"));
const Purchases = lazy(() => import("./pages/Purchases"));
const PurchaseReturns = lazy(() => import("./pages/PurchaseReturns"));
const Payables = lazy(() => import("./pages/Payables"));
const StockAdjust = lazy(() => import("./pages/StockAdjust"));
const StockReport = lazy(() => import("./pages/StockReport"));
const PurchaseReport = lazy(() => import("./pages/PurchaseReport"));
const SalePurchaseReport = lazy(() => import("./pages/SalePurchaseReport"));
const ProfitLoss = lazy(() => import("./pages/ProfitLoss"));
const AuditReport = lazy(() => import("./pages/AuditReport"));
const ItemProfit = lazy(() => import("./pages/ItemProfit"));
const AgingReport = lazy(() => import("./pages/AgingReport"));
const Expenses = lazy(() => import("./pages/Expenses"));
const Labels = lazy(() => import("./pages/Labels"));
const Quotations = lazy(() => import("./pages/Quotations"));
const PriceList = lazy(() => import("./pages/PriceList"));
const Credit = lazy(() => import("./pages/Credit"));
const DayClosePage = lazy(() => import("./pages/DayClose"));
const POS = lazy(() => import("./pages/POS"));
const Invoices = lazy(() => import("./pages/Invoices"));
const Returns = lazy(() => import("./pages/Returns"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Profile = lazy(() => import("./pages/Profile"));
const Users = lazy(() => import("./pages/Users"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const Templates = lazy(() => import("./pages/Templates"));
const About = lazy(() => import("./pages/About"));
const Auth = lazy(() => import("./pages/Auth"));
const LicenseActivate = lazy(() => import("./pages/LicenseActivate"));
const NotFound = lazy(() => import("./pages/NotFound"));

const isDesktop = isDesktopApp();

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
function AppPage({ children }: { children: ReactNode }) {
  return (
    <Layout>
      <ErrorBoundary variant="page">
        <Suspense fallback={<PageFallback />}>{children}</Suspense>
      </ErrorBoundary>
    </Layout>
  );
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
      <Route path="/" element={
        <ProtectedRoute page="pos">
          <AppPage><POS /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/products" element={
        <ProtectedRoute page="products">
          <AppPage><Products /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/customers" element={
        <ProtectedRoute page="customers">
          <AppPage><Customers /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/suppliers" element={
        <ProtectedRoute page="suppliers">
          <AppPage><Suppliers /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/purchases" element={
        <ProtectedRoute page="purchases">
          <AppPage><Purchases /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/purchase-returns" element={
        <ProtectedRoute page="purchaseReturns">
          <AppPage><PurchaseReturns /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/payables" element={
        <ProtectedRoute page="payables">
          <AppPage><Payables /></AppPage>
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
          <AppPage><PurchaseReport /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/sale-purchase-report" element={
        <ProtectedRoute page="analytics">
          <AppPage><SalePurchaseReport /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/profit-loss" element={
        <ProtectedRoute page="profitLoss">
          <AppPage><ProfitLoss /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/audit-report" element={
        <ProtectedRoute page="auditReport">
          <AppPage><AuditReport /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/item-profit" element={
        <ProtectedRoute page="itemProfit">
          <AppPage><ItemProfit /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/aging" element={
        <ProtectedRoute page="agingReport">
          <AppPage><AgingReport /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/expenses" element={
        <ProtectedRoute page="expenses">
          <AppPage><Expenses /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/labels" element={
        <ProtectedRoute page="labels">
          <AppPage><Labels /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/quotations" element={
        <ProtectedRoute page="quotations">
          <AppPage><Quotations /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/price-list" element={
        <ProtectedRoute page="priceList">
          <AppPage><PriceList /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/credit" element={
        <ProtectedRoute page="credit">
          <AppPage><Credit /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/day-close" element={
        <ProtectedRoute page="dayClose">
          <AppPage><DayClosePage /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/pos" element={<Navigate to="/" replace />} />
      <Route path="/invoices" element={
        <ProtectedRoute page="invoices">
          <AppPage><Invoices /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/returns" element={
        <ProtectedRoute page="returns">
          <AppPage><Returns /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/analytics" element={
        <ProtectedRoute page="analytics">
          <AppPage><Analytics /></AppPage>
        </ProtectedRoute>
      } />
      <Route path="/profile" element={
        <ProtectedRoute page="profile">
          <AppPage><Profile /></AppPage>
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
      <Route path="/templates" element={
        <ProtectedRoute page="templates">
          <AppPage><Templates /></AppPage>
        </ProtectedRoute>
      } />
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

const App = () => (
  <ErrorBoundary variant="app">
    <AuthProvider>
      <InvoiceSettingsProvider>
        <POSProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <DemoClearConfirmDialog />
            <BrowserRouter>
              <LicenseProvider>
                {isDesktop ? (
                  <LicenseGate>
                    <AppRoutes />
                  </LicenseGate>
                ) : (
                  <AppRoutes />
                )}
              </LicenseProvider>
            </BrowserRouter>
          </TooltipProvider>
        </POSProvider>
      </InvoiceSettingsProvider>
    </AuthProvider>
  </ErrorBoundary>
);

export default App;
