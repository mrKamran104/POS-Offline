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
