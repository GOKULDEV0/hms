import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck, Check, Trash2, ExternalLink } from "lucide-react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import EmptyState from "../components/EmptyState";
import { toastError, toastSuccess } from "../components/ErrorToast";

const TYPE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "checkout_due", label: "Checkout Due" },
  { value: "pending_due", label: "Pending Dues" },
  { value: "task_pending", label: "Housekeeping" },
  { value: "maintenance_pending", label: "Maintenance" },
  { value: "low_stock", label: "Low Stock" },
];

const TYPE_LABEL = {
  checkout_due: "Checkout Due",
  pending_due: "Pending Dues",
  task_pending: "Housekeeping",
  maintenance_pending: "Maintenance",
  low_stock: "Low Stock",
};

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

export default function Notifications() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [typeFilter, setTypeFilter] = useState("all");

  async function load() {
    try {
      const res = await client.get("/api/notifications");
      setItems(res.data || []);
    } catch (err) {
      toastError(err, "Could not load notifications");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, []);

  function notifyBadge() {
    window.dispatchEvent(new CustomEvent("hms-notif-updated"));
  }

  async function markRead(id) {
    try {
      await client.patch(`/api/notifications/${id}/read`);
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      notifyBadge();
    } catch (err) {
      toastError(err, "Could not update notification");
    }
  }

  async function markAllRead() {
    try {
      await client.post("/api/notifications/mark-all-read");
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      toastSuccess("All notifications marked as read");
      notifyBadge();
    } catch (err) {
      toastError(err, "Could not mark all read");
    }
  }

  async function removeNotif(id) {
    try {
      await client.delete(`/api/notifications/${id}`);
      setItems((prev) => prev.filter((n) => n.id !== id));
      notifyBadge();
    } catch (err) {
      toastError(err, "Could not delete notification");
    }
  }

  const unreadCount = items.filter((n) => !n.is_read).length;
  const visible = items.filter((n) => {
    if (unreadOnly && n.is_read) return false;
    if (typeFilter !== "all" && n.type !== typeFilter) return false;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, flex: 1, minHeight: 0 }}>
      <PageTitle title="Notifications">
        <button type="button" className="ui-btn-ghost" onClick={() => setUnreadOnly((v) => !v)}>
          {unreadOnly ? "Show all" : `Unread only (${unreadCount})`}
        </button>
        {unreadCount > 0 && (
          <button type="button" onClick={markAllRead}>
            <CheckCheck size={15} /> Mark all read
          </button>
        )}
      </PageTitle>

      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left">
            <div className="ui-chips" role="tablist" aria-label="Notification category">
              {TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={typeFilter === opt.value}
                  className={`ui-chip${typeFilter === opt.value ? " active" : ""}`}
                  onClick={() => setTypeFilter(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="ui-toolbar-right">
            <span className="ui-card-count">
              {visible.length} alert{visible.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        <div className="ui-card-body">
          {loading ? (
            <p className="muted" style={{ padding: 24 }}>Loading notifications…</p>
          ) : visible.length === 0 ? (
            <EmptyState
              icon={Bell}
              title="All caught up"
              description={unreadOnly ? "No unread notifications right now." : "No alerts match the selected filter."}
            />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Type</th>
                  <th>Message</th>
                  <th>Status</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((n) => {
                  const link = linkForNotification(n);
                  return (
                    <tr
                      key={n.id}
                      className={link ? "clickable" : undefined}
                      style={!n.is_read ? { background: "var(--brand-soft)" } : undefined}
                      onClick={() => {
                        if (!n.is_read) markRead(n.id);
                        if (link) navigate(link);
                      }}
                    >
                      <td className="muted" style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                        {n.created_at ? new Date(n.created_at).toLocaleString("en-IN") : "—"}
                      </td>
                      <td>
                        <span className="role-chip">{TYPE_LABEL[n.type] || n.type}</span>
                      </td>
                      <td style={{ fontWeight: n.is_read ? 400 : 600 }}>{n.message}</td>
                      <td>
                        <span className={`status-badge ${n.is_read ? "status-checked_out" : "status-pending"}`}>
                          {n.is_read ? "Read" : "Unread"}
                        </span>
                      </td>
                      <td className="actions">
                        <div className="ui-row-actions" onClick={(e) => e.stopPropagation()}>
                          {link && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => { if (!n.is_read) markRead(n.id); navigate(link); }} title="Open related page">
                              <ExternalLink size={13} /> Open
                            </button>
                          )}
                          {!n.is_read && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => markRead(n.id)} title="Mark read">
                              <Check size={13} /> Read
                            </button>
                          )}
                          <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => removeNotif(n.id)} title="Dismiss">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
