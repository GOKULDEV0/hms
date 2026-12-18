import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Login from "./pages/Login";
import DashboardLayout from "./pages/DashboardLayout";
import Houses from "./pages/Houses";
import FrontDesk from "./pages/FrontDesk";
import Guests from "./pages/Guests";
import Companies from "./pages/Companies";
import Billing from "./pages/Billing";
import Housekeeping from "./pages/Housekeeping";
import Staff from "./pages/Staff";
import Inventory from "./pages/Inventory";
import Maintenance from "./pages/Maintenance";
import Restaurant from "./pages/Restaurant";
import Reports from "./pages/Reports";
import Dashboard from "./pages/Dashboard";
import Users from "./pages/Users";

function PrivateRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="centered-screen">
        <div className="brand-lockup" style={{ color: "var(--text-primary)" }}>
          <span className="brand-mark">R</span>
          <div className="brand-text">
            <span className="brand-name" style={{ color: "var(--text-primary)" }}>Rockfort HMS</span>
            <span className="brand-sub" style={{ color: "var(--text-muted)" }}>Loading workspace…</span>
          </div>
        </div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/"
            element={
              <PrivateRoute>
                <DashboardLayout />
              </PrivateRoute>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="houses" element={<Houses />} />
            <Route path="front-desk" element={<FrontDesk />} />
            <Route path="guests" element={<Guests />} />
            <Route path="companies" element={<Companies />} />
            <Route path="billing" element={<Billing />} />
            <Route path="housekeeping" element={<Housekeeping />} />
            <Route path="staff" element={<Staff />} />
            <Route path="inventory" element={<Inventory />} />
            <Route path="maintenance" element={<Maintenance />} />
            <Route path="restaurant" element={<Restaurant />} />
            <Route path="reports" element={<Reports />} />
            <Route path="users" element={<Users />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
