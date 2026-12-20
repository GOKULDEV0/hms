import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bell, Trash2 } from "lucide-react";
import client from "../api/client";
import { toastError } from "./ErrorToast";

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // audio not available in this environment; ignore
  }
}

function linkForNotification(n) {
  switch (n.type) {
    case "checkout_due":
      return "/front-desk";
    case "pending_due":
      return "/billing";
    case "task_pending":
      return "/housekeeping";
    case "maintenance_pending":
      return "/maintenance";
    case "low_stock":
      return "/inventory";
    default:
      return null;
  }
}

export default function NotificationBell({ variant = "topbar" }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [notifications, setNotifications] = useState([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [open, setOpen] = useState(false);
  const [panelPos, setPanelPos] = useState({ left: 0, bottom: 0 });
  const [toast, setToast] = useState(null);
  const knownIds = useRef(new Set());
  const firstLoad = useRef(true);
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const toastTimer = useRef(null);

  async function load() {
    try {
      const res = await client.get("/api/notifications");
      const list = res.data;
      const newOnes = list.filter((n) => !n.is_read && !knownIds.current.has(n.id));

      if (!firstLoad.current && newOnes.length > 0) {
        beep();
        setToast(newOnes[0]);
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(
          () => setToast((t) => (t && t.id === newOnes[0].id ? null : t)),
          6000
        );
      }
      firstLoad.current = false;
      knownIds.current = new Set(list.map((n) => n.id));
      setNotifications(list);
    } catch {
      // Background poll failures shouldn't spam error toasts.
    }
  }

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000);
    const onUpdated = () => load();
    window.addEventListener("hms-notif-updated", onUpdated);
    return () => {
      clearInterval(interval);
      window.removeEventListener("hms-notif-updated", onUpdated);
      clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    function onDown(e) {
      if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    }
    function onKey(e) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markRead(id) {
    try {
      await client.patch(`/api/notifications/${id}/read`);
      load();
    } catch (err) {
      toastError(err, "Could not update notification");
    }
  }

  async function markAllRead() {
    try {
      await client.post("/api/notifications/mark-all-read");
      load();
    } catch (err) {
      toastError(err, "Could not mark notifications read");
    }
  }

  async function removeNotif(id) {
    try {
      await client.delete(`/api/notifications/${id}`);
      load();
    } catch (err) {
      toastError(err, "Could not delete notification");
    }
  }

  function handleClickItem(n) {
    const target = linkForNotification(n);
    if (!n.is_read) markRead(n.id);
    if (target) {
      setOpen(false);
      navigate(target);
    }
  }

  function toggleOpen() {
    if (!open && variant === "sidebar" && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const sidebar = btnRef.current.closest(".sidebar")?.getBoundingClientRect();
      setPanelPos({ left: (sidebar ? sidebar.right : r.right) + 8, bottom: window.innerHeight - r.bottom });
    }
    setOpen((o) => !o);
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const visible = unreadOnly ? notifications.filter((n) => !n.is_read) : notifications;

  const panel = open && (
    <div
      className={`notif-panel${variant === "sidebar" ? " notif-panel-fixed" : ""}`}
      ref={panelRef}
      style={variant === "sidebar" ? { left: panelPos.left, bottom: panelPos.bottom } : undefined}
    >
      <div className="notif-panel-header">
        <strong>Notifications</strong>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button type="button" className="link-btn" onClick={() => setUnreadOnly((v) => !v)}>
            {unreadOnly ? "Show all" : "Unread only"}
          </button>
          {unreadCount > 0 && (
            <button type="button" className="link-btn" onClick={markAllRead}>
              Mark all read
            </button>
          )}
        </div>
      </div>
      {visible.length === 0 && <p className="muted">No alerts right now.</p>}
      {visible.map((n) => {
        const hasLink = Boolean(linkForNotification(n));
        return (
          <div key={n.id} className={`notif-item ${n.is_read ? "" : "unread"}`}>
            <span
              onClick={() => handleClickItem(n)}
              style={{ cursor: hasLink ? "pointer" : "default", flex: 1 }}
              title={hasLink ? "Open related page" : undefined}
            >
              {n.message}
            </span>
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
              {!n.is_read && (
                <button type="button" className="link-btn" onClick={() => markRead(n.id)}>
                  Read
                </button>
              )}
              <button
                type="button"
                className="link-btn"
                onClick={() => removeNotif(n.id)}
                title="Dismiss"
                aria-label="Dismiss notification"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  const toastEl = toast && (
    <div className="notif-toast">
      <strong>Alert:</strong> {toast.message}
    </div>
  );

  if (variant === "sidebar-icon") {
    const active = location.pathname === "/notifications";
    return (
      <>
        <button
          type="button"
          className={`sidebar-icon-btn${active ? " active" : ""}`}
          aria-label="Notifications"
          aria-current={active ? "page" : undefined}
          title={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
          onClick={() => navigate("/notifications")}
        >
          <Bell size={17} />
          {unreadCount > 0 && <span className="sidebar-icon-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>}
        </button>
        {toastEl}
      </>
    );
  }

  if (variant === "sidebar") {
    return (
      <>
        <button
          ref={btnRef}
          type="button"
          className="sidebar-tool"
          aria-expanded={open}
          aria-label="Notifications"
          title="Notifications"
          onClick={toggleOpen}
        >
          <span className="nav-abbr" aria-hidden="true"><Bell size={17} /></span>
          <span className="nav-label">Notifications</span>
          {unreadCount > 0 && <span className="sidebar-tool-badge">{unreadCount}</span>}
        </button>
        {panel}
        {toastEl}
      </>
    );
  }

  return (
    <div className="notif-wrap">
      <button ref={btnRef} type="button" className="notif-bell" onClick={toggleOpen} aria-label="Notifications">
        <Bell size={17} />
        {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
      </button>
      {panel}
      {toastEl}
    </div>
  );
}
