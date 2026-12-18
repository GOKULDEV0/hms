import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import client from "../api/client";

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

// variant "sidebar" renders a row for the sidebar's TOOLS group; the default is the top-bar bell.
export default function NotificationBell({ variant = "topbar" }) {
  const [notifications, setNotifications] = useState([]);
  const [open, setOpen] = useState(false);
  const [panelPos, setPanelPos] = useState({ left: 0, bottom: 0 });
  const [toast, setToast] = useState(null);
  const knownIds = useRef(new Set());
  const firstLoad = useRef(true);
  const btnRef = useRef(null);
  const panelRef = useRef(null);

  async function load() {
    try {
      const res = await client.get("/api/notifications");
      const list = res.data;
      const newOnes = list.filter((n) => !n.is_read && !knownIds.current.has(n.id));

      if (!firstLoad.current && newOnes.length > 0) {
        beep();
        setToast(newOnes[0]);
        setTimeout(() => setToast((t) => (t && t.id === newOnes[0].id ? null : t)), 6000);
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
    return () => clearInterval(interval);
  }, []);

  // In the sidebar the panel is fixed beside the button, so the scrolling sidebar cannot clip it.
  useEffect(() => {
    if (!open || variant !== "sidebar") return undefined;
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
  }, [open, variant]);

  async function markRead(id) {
    await client.patch(`/api/notifications/${id}/read`);
    load();
  }

  async function markAllRead() {
    await client.post("/api/notifications/mark-all-read");
    load();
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

  const panel = open && (
    <div className={`notif-panel${variant === "sidebar" ? " notif-panel-fixed" : ""}`} ref={panelRef}
      style={variant === "sidebar" ? { left: panelPos.left, bottom: panelPos.bottom } : undefined}>
      <div className="notif-panel-header">
        <strong>Notifications</strong>
        {unreadCount > 0 && <button className="link-btn" onClick={markAllRead}>Mark all read</button>}
      </div>
      {notifications.length === 0 && <p className="muted">No alerts right now.</p>}
      {notifications.map((n) => (
        <div key={n.id} className={`notif-item ${n.is_read ? "" : "unread"}`}>
          <span>{n.message}</span>
          {!n.is_read && <button className="link-btn" onClick={() => markRead(n.id)}>Dismiss</button>}
        </div>
      ))}
    </div>
  );

  const toastEl = toast && (
    <div className="notif-toast">
      <strong>Alert:</strong> {toast.message}
    </div>
  );

  if (variant === "sidebar") {
    return (
      <>
        <button ref={btnRef} type="button" className="sidebar-tool" aria-expanded={open}
          aria-label="Notifications" title="Notifications" onClick={toggleOpen}>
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
      <button className="notif-bell" onClick={() => setOpen((o) => !o)} aria-label="Notifications">
        <Bell size={17} />
        {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
      </button>
      {panel}
      {toastEl}
    </div>
  );
}
