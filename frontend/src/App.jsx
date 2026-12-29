import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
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
import RoomCalendar from "./pages/RoomCalendar";
import Inventory from "./pages/Inventory";
import Maintenance from "./pages/Maintenance";
import Restaurant from "./pages/Restaurant";
import Reports from "./pages/Reports";
import Dashboard from "./pages/Dashboard";
import Users from "./pages/Users";
import Settings from "./pages/Settings";
import Notifications from "./pages/Notifications";
import MyProfile from "./pages/MyProfile";
import { isStaffApp } from "./utils/appMode";

function homeForRole(role) {
  return role === "housekeeping" ? "/housekeeping" : "/";
}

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

function StaffAppGuard({ children }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (isStaffApp(user?.role) && !["/housekeeping", "/my"].includes(pathname)) {
    return <Navigate to="/housekeeping" replace />;
  }
  return children;
}

function RequireRole({ roles, children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={homeForRole(user.role)} replace />;
  }
  return children;
}

function HomeRoute() {
  const { user } = useAuth();
  if (user?.role === "housekeeping") return <Navigate to="/housekeeping" replace />;
  return <Dashboard />;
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
                <StaffAppGuard>
                  <DashboardLayout />
                </StaffAppGuard>
              </PrivateRoute>
            }
          >
            <Route index element={<HomeRoute />} />
            <Route path="houses" element={<Houses />} />
            <Route path="front-desk" element={<RequireRole roles={["admin", "manager", "receptionist"]}><FrontDesk /></RequireRole>} />
            <Route path="room-calendar" element={<RequireRole roles={["admin", "manager", "receptionist"]}><RoomCalendar /></RequireRole>} />
            <Route path="guests" element={<RequireRole roles={["admin", "manager", "receptionist"]}><Guests /></RequireRole>} />
            <Route path="companies" element={<RequireRole roles={["admin", "manager", "receptionist"]}><Companies /></RequireRole>} />
            <Route path="billing" element={<RequireRole roles={["admin", "manager", "receptionist"]}><Billing /></RequireRole>} />
            <Route path="housekeeping" element={<Housekeeping />} />
            <Route path="staff" element={<RequireRole roles={["admin", "manager"]}><Staff /></RequireRole>} />
            <Route path="inventory" element={<Inventory />} />
            <Route path="maintenance" element={<Maintenance />} />
            <Route path="restaurant" element={<RequireRole roles={["admin", "manager", "receptionist"]}><Restaurant /></RequireRole>} />
            <Route path="reports" element={<RequireRole roles={["admin", "manager", "receptionist"]}><Reports /></RequireRole>} />
            <Route path="users" element={<RequireRole roles={["admin"]}><Users /></RequireRole>} />
            <Route path="settings" element={<RequireRole roles={["admin", "manager"]}><Settings /></RequireRole>} />
            <Route path="my" element={<MyProfile />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
