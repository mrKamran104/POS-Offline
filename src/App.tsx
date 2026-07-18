import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { POSProvider } from "./contexts/POSContext";
import { AuthProvider } from "./contexts/AuthContext";
import { InvoiceSettingsProvider } from "./contexts/InvoiceSettingsContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { LicenseProvider } from "./contexts/LicenseContext";
import { LicenseGate } from "./components/LicenseGate";
import { Layout } from "./components/Layout";
import { isDesktopApp } from "./lib/isDesktop";
import Dashboard from "./pages/Dashboard";
import Products from "./pages/Products";
import Customers from "./pages/Customers";
import Suppliers from "./pages/Suppliers";
import Purchases from "./pages/Purchases";
import PurchaseReturns from "./pages/PurchaseReturns";
import Payables from "./pages/Payables";
import StockAdjust from "./pages/StockAdjust";
import StockReport from "./pages/StockReport";
import PurchaseReport from "./pages/PurchaseReport";
import ItemProfit from "./pages/ItemProfit";
import AgingReport from "./pages/AgingReport";
import Expenses from "./pages/Expenses";
import Labels from "./pages/Labels";
import Quotations from "./pages/Quotations";
import PriceList from "./pages/PriceList";
import Credit from "./pages/Credit";
import DayClosePage from "./pages/DayClose";
import POS from "./pages/POS";
import Invoices from "./pages/Invoices";
import Returns from "./pages/Returns";
import Analytics from "./pages/Analytics";
import Profile from "./pages/Profile";
import Users from "./pages/Users";
import SettingsPage from "./pages/Settings";
import Templates from "./pages/Templates";
import About from "./pages/About";
import Auth from "./pages/Auth";
import LicenseActivate from "./pages/LicenseActivate";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();
const isDesktop = isDesktopApp();

function AppRoutes() {
  return (
    <Routes>
      <Route path="/auth" element={<Auth />} />
      {isDesktop && <Route path="/license" element={<LicenseActivate />} />}
      <Route path="/" element={
        <ProtectedRoute page="dashboard">
          <Layout><Dashboard /></Layout>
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
      <Route path="/pos" element={
        <ProtectedRoute page="pos">
          <Layout><POS /></Layout>
        </ProtectedRoute>
      } />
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
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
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
  </QueryClientProvider>
);

export default App;
