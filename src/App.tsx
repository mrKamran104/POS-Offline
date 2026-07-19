import { Suspense, lazy } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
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
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Loader2 className="w-8 h-8 animate-spin text-primary" />
    </div>
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        {isDesktop && <Route path="/license" element={<LicenseActivate />} />}
        <Route path="/" element={
          <ProtectedRoute page="pos">
            <Layout><POS /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/products" element={
          <ProtectedRoute page="products">
            <Layout><Products /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/customers" element={
          <ProtectedRoute page="customers">
            <Layout><Customers /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/suppliers" element={
          <ProtectedRoute page="suppliers">
            <Layout><Suppliers /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/purchases" element={
          <ProtectedRoute page="purchases">
            <Layout><Purchases /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/purchase-returns" element={
          <ProtectedRoute page="purchaseReturns">
            <Layout><PurchaseReturns /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/payables" element={
          <ProtectedRoute page="payables">
            <Layout><Payables /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/stock-adjust" element={
          <ProtectedRoute page="stockAdjust">
            <Layout><StockAdjust /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/stock-report" element={
          <ProtectedRoute page="stockReport">
            <Layout><StockReport /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/purchase-report" element={
          <ProtectedRoute page="purchaseReport">
            <Layout><PurchaseReport /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/item-profit" element={
          <ProtectedRoute page="itemProfit">
            <Layout><ItemProfit /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/aging" element={
          <ProtectedRoute page="agingReport">
            <Layout><AgingReport /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/expenses" element={
          <ProtectedRoute page="expenses">
            <Layout><Expenses /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/labels" element={
          <ProtectedRoute page="labels">
            <Layout><Labels /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/quotations" element={
          <ProtectedRoute page="quotations">
            <Layout><Quotations /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/price-list" element={
          <ProtectedRoute page="priceList">
            <Layout><PriceList /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/credit" element={
          <ProtectedRoute page="credit">
            <Layout><Credit /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/day-close" element={
          <ProtectedRoute page="dayClose">
            <Layout><DayClosePage /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/pos" element={<Navigate to="/" replace />} />
        <Route path="/invoices" element={
          <ProtectedRoute page="invoices">
            <Layout><Invoices /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/returns" element={
          <ProtectedRoute page="returns">
            <Layout><Returns /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/analytics" element={
          <ProtectedRoute page="analytics">
            <Layout><Analytics /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/profile" element={
          <ProtectedRoute page="profile">
            <Layout><Profile /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/about" element={
          <ProtectedRoute page="about">
            <Layout><About /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/users" element={
          <ProtectedRoute page="users">
            <Layout><Users /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/settings" element={
          <ProtectedRoute page="settings">
            <Layout><SettingsPage /></Layout>
          </ProtectedRoute>
        } />
        <Route path="/templates" element={
          <ProtectedRoute page="templates">
            <Layout><Templates /></Layout>
          </ProtectedRoute>
        } />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

const App = () => (
  <AuthProvider>
    <InvoiceSettingsProvider>
      <POSProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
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
);

export default App;
