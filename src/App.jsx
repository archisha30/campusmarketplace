import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import Navbar from './components/Navbar.jsx'
import BottomNav from './components/BottomNav.jsx'
import Footer from './components/Footer.jsx'
import RequireAuth from './components/RequireAuth.jsx'
import { useAuth } from './hooks/useAuth.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import ScrollToHash from './components/ScrollToHash.jsx'
import AnalyticsTracker from './components/AnalyticsTracker.jsx'
import PhonePrompt from './components/PhonePrompt.jsx'
import SoldCheckPrompt from './components/SoldCheckPrompt.jsx'
import SetPasswordModal from './components/SetPasswordModal.jsx'

import Landing from './pages/Landing.jsx'
import Marketplace from './pages/Marketplace.jsx'
import ListingDetail from './pages/ListingDetail.jsx'
import Sell from './pages/Sell.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Resources from './pages/Resources.jsx'
import ResourceDetail from './pages/ResourceDetail.jsx'
import ResourceForm from './pages/ResourceForm.jsx'
import SellerProfile from './pages/SellerProfile.jsx'
import Login from './pages/Login.jsx'
import Signup from './pages/Signup.jsx'
import ForgotPassword from './pages/ForgotPassword.jsx'
import Privacy from './pages/legal/Privacy.jsx'
import Terms from './pages/legal/Terms.jsx'
import PostRequest from './pages/PostRequest.jsx'
import Onboarding from './pages/Onboarding.jsx'
import Interests from './pages/Interests.jsx'
import AdminLayout from './pages/admin/AdminLayout.jsx'
import AdminUsers from './pages/admin/AdminUsers.jsx'
import AdminContent from './pages/admin/AdminContent.jsx'
import AdminRequests from './pages/admin/AdminRequests.jsx'
import AdminColleges from './pages/admin/AdminColleges.jsx'
import AdminReports from './pages/admin/AdminReports.jsx'
import Wishlist from './pages/Wishlist.jsx'
import Profile from './pages/Profile.jsx'
import Notifications from './pages/Notifications.jsx'
import NotFound from './pages/NotFound.jsx'

export default function App() {
  const location = useLocation()
  const { needsPassword } = useAuth()
  return (
    <>
    <ScrollToHash />
    <AnalyticsTracker />
    <PhonePrompt />
    <SoldCheckPrompt />
    <SetPasswordModal />
    {/* While a password must be created, everything behind the modal is inert: no clicks, no tabbing. */}
    <div className="flex min-h-screen flex-col pb-[74px] md:pb-0" inert={needsPassword ? '' : undefined}>
      <Navbar />
      <main className="flex-1">
        <ErrorBoundary resetKey={location.pathname}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/how-it-works" element={<Navigate to="/#how-it-works" replace />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          {/* Public: Google and new visitors must be able to read these. */}
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />

          {/* Verified students only */}
          <Route element={<RequireAuth />}>
            {/* The marketplace and Resource Hub are never shown to logged-out visitors (the API enforces it too). */}
            <Route path="/marketplace" element={<Marketplace />} />
            <Route path="/listing/:id" element={<ListingDetail />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/resources" element={<Resources />} />
            <Route path="/resources/:id" element={<ResourceDetail />} />
            <Route path="/u/:id" element={<SellerProfile />} />
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/interests" element={<Interests />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/requests/new" element={<PostRequest />} />
            <Route path="/notifications" element={<Notifications />} />
          </Route>

          {/* Seller accounts only */}
          <Route element={<RequireAuth seller />}>
            <Route path="/sell" element={<Sell />} />
            <Route path="/sell/:id/edit" element={<Sell />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/resources/new" element={<ResourceForm />} />
            <Route path="/resources/:id/edit" element={<ResourceForm />} />
          </Route>

          {/* Admins only */}
          <Route element={<RequireAuth role="admin" />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<Navigate to="/admin/users" replace />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="content" element={<AdminContent />} />
              <Route path="requests" element={<AdminRequests />} />
              <Route path="colleges" element={<AdminColleges />} />
              <Route path="reports" element={<AdminReports />} />
            </Route>
          </Route>

          <Route path="/404" element={<NotFound />} />
          <Route path="*" element={<Navigate to="/404" replace />} />
        </Routes>
        </ErrorBoundary>
      </main>
      <Footer />
      <BottomNav />
    </div>
    </>
  )
}
