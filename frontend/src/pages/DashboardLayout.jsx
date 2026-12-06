import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import NotificationBell from "../components/NotificationBell";
import ErrorToast from "../components/ErrorToast";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", abbr: "DB", end: true },
  { to: "/houses", label: "Houses & Rooms", abbr: "HR" },
  { to: "/front-desk", label: "Front Desk", abbr: "FD" },
  { to: "/guests", label: "Guests", abbr: "GS" },
  { to: "/companies", label: "Companies", abbr: "CO" },
  { to: "/billing", label: "Billing", abbr: "BL" },
  { to: "/housekeeping", label: "Housekeeping", abbr: "HK" },
  { to: "/staff", label: "Staff", abbr: "ST" },
  { to: "/inventory", label: "Inventory", abbr: "IN" },
  { to: "/maintenance", label: "Maintenance", abbr: "MT" },
  { to: "/restaurant", label: "Restaurant", abbr: "RS" },
  { to: "/reports", label: "Reports", abbr: "RP" },
];

const SIDEBAR_KEY = "sidebarCollapsed";

export default function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === "1");

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
  }, [collapsed]);

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <div className={`app-shell${collapsed ? " sidebar-collapsed" : ""}`}>
      <aside className="sidebar">
        <div className="sidebar-head">
          <h2>HMS</h2>
          <button type="button" className="sidebar-toggle"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((c) => !c)}>
            {collapsed ? "»" : "«"}
          </button>
        </div>
        <nav>
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} title={item.label}>
              <span className="nav-abbr" aria-hidden="true">{item.abbr}</span>
              <span className="nav-label">{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="sidebar-section">Tools</div>
          <NotificationBell variant="sidebar" />
          <button type="button" className="sidebar-tool" title="Logout" onClick={handleLogout}>
            <span className="nav-abbr" aria-hidden="true">OUT</span>
            <span className="nav-label">Logout</span>
          </button>
          <div className="sidebar-status" title={`${user?.full_name || ""} (${user?.role || ""})`}>
            <span className="sidebar-status-dot" aria-hidden="true" />
            <span className="nav-label">HMS v1.0</span>
          </div>
        </div>
      </aside>
      <main className="main-area">
        <div className="topbar">
          <div id="topbar-actions" className="topbar-actions" />
        </div>
        <Outlet />
      </main>
      <ErrorToast />
    </div>
  );
}
