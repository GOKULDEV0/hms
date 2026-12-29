import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  BedDouble,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChevronsLeft,
  ChevronsRight,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  UserRound,
  Users,
  UtensilsCrossed,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import NotificationBell from "../components/NotificationBell";
import ErrorToast, { toastError, toastSuccess } from "../components/ErrorToast";
import Modal from "../components/Modal";
import api from "../api/client";
import { errorMessage } from "../utils/errors";
import { isStaffApp } from "../utils/appMode";

const NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true, roles: ["admin", "manager", "receptionist"] },
    ],
  },
  {
    label: "Operations",
    items: [
      { to: "/front-desk", label: "Front Desk", icon: CalendarCheck, roles: ["admin", "manager", "receptionist"] },
      { to: "/room-calendar", label: "Room Calendar", icon: CalendarDays, roles: ["admin", "manager", "receptionist"] },
      { to: "/housekeeping", label: "Housekeeping", icon: Sparkles },
      { to: "/my", label: "My Attendance & Salary", icon: UserRound, roles: ["housekeeping"] },
      { to: "/maintenance", label: "Maintenance", icon: Wrench },
      { to: "/restaurant", label: "Restaurant", icon: UtensilsCrossed, roles: ["admin", "manager", "receptionist"] },
    ],
  },
  {
    label: "Directory",
    items: [
      { to: "/guests", label: "Guests", icon: Users, roles: ["admin", "manager", "receptionist"] },
      { to: "/companies", label: "Companies", icon: Briefcase, roles: ["admin", "manager", "receptionist"] },
    ],
  },
  {
    label: "Finance & Stock",
    items: [
      { to: "/billing", label: "Billing", icon: Receipt, roles: ["admin", "manager", "receptionist"] },
      { to: "/inventory", label: "Inventory", icon: Package },
      { to: "/reports", label: "Reports", icon: BarChart3, roles: ["admin", "manager", "receptionist"] },
    ],
  },
  {
    label: "Property",
    items: [
      { to: "/houses", label: "Houses & Rooms", icon: Building2 },
      { to: "/staff", label: "Staff & Payroll", icon: BedDouble, roles: ["admin", "manager"] },
      { to: "/users", label: "Users & Access", icon: ShieldCheck, roles: ["admin"] },
      { to: "/settings", label: "Settings", icon: Settings, roles: ["admin", "manager"] },
    ],
  },
];

const SIDEBAR_KEY = "sidebarCollapsed";
const THEME_KEY = "hmsTheme";

export default function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === "1");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || "light");
  const [pwOpen, setPwOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ current_password: "", new_password: "", confirm: "" });
  const [pwError, setPwError] = useState("");
  const [pwSaving, setPwSaving] = useState(false);

  async function submitPasswordChange(e) {
    e.preventDefault();
    setPwError("");
    if (pwForm.new_password.length < 6) {
      setPwError("New password must be at least 6 characters.");
      return;
    }
    if (pwForm.new_password !== pwForm.confirm) {
      setPwError("New passwords do not match.");
      return;
    }
    setPwSaving(true);
    try {
      await api.post("/api/auth/change-password", {
        current_password: pwForm.current_password,
        new_password: pwForm.new_password,
      });
      setPwOpen(false);
      setPwForm({ current_password: "", new_password: "", confirm: "" });
      toastSuccess("Password updated");
    } catch (err) {
      const msg = errorMessage(err, "Could not update password");
      setPwError(msg);
      toastError(msg);
    } finally {
      setPwSaving(false);
    }
  }

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
  }, [collapsed]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  function handleLogout() {
    logout();
    navigate("/login");
  }

  const role = user?.role || "";
  const initials = (user?.full_name || user?.username || "U")
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const canBook = ["admin", "manager", "receptionist"].includes(role);

  return (
    <div className={`app-shell${collapsed ? " sidebar-collapsed" : ""}${mobileOpen ? " mobile-nav-open" : ""}`}>
      <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-hidden="true" />
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-head">
          <button
            type="button"
            className="brand-lockup brand-lockup-btn"
            onClick={() => navigate(role === "housekeeping" ? "/housekeeping" : "/")}
          >
            <span className="brand-mark" aria-hidden="true">
              <Building2 size={18} strokeWidth={2.2} />
            </span>
            <span className="brand-text">
              <span className="brand-name">Rockfort</span>
              <span className="brand-sub">Hotel Suite</span>
            </span>
          </button>
          <button
            type="button"
            className="sidebar-toggle"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => (mobileOpen ? setMobileOpen(false) : setCollapsed((c) => !c))}
          >
            {mobileOpen ? <X size={16} /> : collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
          </button>
        </div>

        <nav>
          {NAV_GROUPS.map((group) => {
            const visible = group.items.filter((item) =>
              isStaffApp(role) ? ["/housekeeping", "/my"].includes(item.to) : !item.roles || item.roles.includes(role)
            );
            if (visible.length === 0) return null;
            return (
              <div className="nav-group" key={group.label}>
                <div className="nav-group-label">{group.label}</div>
                {visible.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.end
                    ? location.pathname === item.to
                    : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
                  return (
                    <button
                      key={item.to}
                      type="button"
                      className={`nav-item${isActive ? " active" : ""}`}
                      aria-current={isActive ? "page" : undefined}
                      title={item.label}
                      onClick={() => navigate(item.to)}
                    >
                      <span className="nav-icon" aria-hidden="true">
                        <Icon size={17} strokeWidth={1.9} />
                      </span>
                      <span className="nav-label">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-tools-row" role="toolbar" aria-label="Quick actions">
            {!isStaffApp(role) && <NotificationBell variant="sidebar-icon" />}
            <button
              type="button"
              className="sidebar-icon-btn"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              type="button"
              className="sidebar-icon-btn"
              aria-label="Change password"
              title="Change password"
              onClick={() => {
                setPwError("");
                setPwForm({ current_password: "", new_password: "", confirm: "" });
                setPwOpen(true);
              }}
            >
              <KeyRound size={17} />
            </button>
          </div>
          <div className="sidebar-user" title={`${user?.full_name || ""} (${role})`}>
            <span className="sidebar-avatar" aria-hidden="true">{initials}</span>
            <div className="sidebar-user-meta">
              <span className="sidebar-user-name">{user?.full_name || user?.username}</span>
              <span className="sidebar-user-role">{role}</span>
            </div>
            <button
              type="button"
              className="sidebar-user-logout"
              aria-label="Sign out"
              title="Sign out"
              onClick={handleLogout}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn mobile-menu-btn"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} />
            </button>
            <div id="topbar-actions" className="topbar-actions" />
          </div>
          <div className="topbar-right">
            {canBook && location.pathname !== "/front-desk" && (
              <button type="button" onClick={() => navigate("/front-desk")} title="Open Front Desk">
                <Plus size={15} />
                <span>New Booking</span>
              </button>
            )}
          </div>
        </header>
        <div className="page-viewport">
          <Outlet />
        </div>
      </main>
      <Modal
        open={pwOpen}
        onClose={() => setPwOpen(false)}
        title="Change Password"
        size="sm"
        footer={
          <>
            <button type="button" className="secondary-btn" onClick={() => setPwOpen(false)}>Cancel</button>
            <button type="submit" form="change-pw-form" className="btn-primary" disabled={pwSaving}>
              {pwSaving ? "Saving…" : "Update Password"}
            </button>
          </>
        }
      >
        <form id="change-pw-form" onSubmit={submitPasswordChange} className="ui-form-grid">
          {pwError && <div className="error-box full">{pwError}</div>}
          <div className="ui-field full">
            <label>Current Password</label>
            <input type="password" required value={pwForm.current_password} onChange={(e) => setPwForm((f) => ({ ...f, current_password: e.target.value }))} />
          </div>
          <div className="ui-field full">
            <label>New Password (min 6 chars)</label>
            <input type="password" required minLength={6} value={pwForm.new_password} onChange={(e) => setPwForm((f) => ({ ...f, new_password: e.target.value }))} />
          </div>
          <div className="ui-field full">
            <label>Confirm New Password</label>
            <input type="password" required value={pwForm.confirm} onChange={(e) => setPwForm((f) => ({ ...f, confirm: e.target.value }))} />
          </div>
        </form>
      </Modal>
      <ErrorToast />
    </div>
  );
}
