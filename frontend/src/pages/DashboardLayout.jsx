import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  BedDouble,
  Briefcase,
  Building2,
  CalendarCheck,
  ChevronsLeft,
  ChevronsRight,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  UtensilsCrossed,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import NotificationBell from "../components/NotificationBell";
import ErrorToast from "../components/ErrorToast";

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
      { to: "/housekeeping", label: "Housekeeping", icon: Sparkles },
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
          <NavLink to="/" className="brand-lockup">
            <span className="brand-mark" aria-hidden="true">
              <Building2 size={18} strokeWidth={2.2} />
            </span>
            <span className="brand-text">
              <span className="brand-name">Rockfort</span>
              <span className="brand-sub">Hotel Suite</span>
            </span>
          </NavLink>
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
            const visible = group.items.filter((item) => !item.roles || item.roles.includes(role));
            if (visible.length === 0) return null;
            return (
              <div className="nav-group" key={group.label}>
                <div className="nav-group-label">{group.label}</div>
                {visible.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink key={item.to} to={item.to} end={item.end} title={item.label}>
                      <span className="nav-icon" aria-hidden="true">
                        <Icon size={17} strokeWidth={1.9} />
                      </span>
                      <span className="nav-label">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <NotificationBell variant="sidebar" />
          <button
            type="button"
            className="sidebar-tool"
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          >
            <span className="nav-abbr" aria-hidden="true">
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </span>
            <span className="nav-label">{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>
          </button>
          <button type="button" className="sidebar-tool" title="Sign out" onClick={handleLogout}>
            <span className="nav-abbr" aria-hidden="true">
              <LogOut size={17} />
            </span>
            <span className="nav-label">Sign out</span>
          </button>
          <div className="sidebar-user" title={`${user?.full_name || ""} (${role})`}>
            <span className="sidebar-avatar" aria-hidden="true">{initials}</span>
            <div className="sidebar-user-meta">
              <span className="sidebar-user-name">{user?.full_name || user?.username}</span>
              <span className="sidebar-user-role">{role}</span>
            </div>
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
      <ErrorToast />
    </div>
  );
}
