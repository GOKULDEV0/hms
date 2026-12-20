import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Minus,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import StatusBadge from "../components/StatusBadge";
import CustomDropdown from "../components/CustomDropdown";
import PageTitle from "../components/PageTitle";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { money } from "../utils/format";
import { errorMessage } from "../utils/errors";

const TABS = [
  { key: "orders", label: "Orders" },
  { key: "menu", label: "Menu & Pricing" },
];

const ORDER_STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "billed_to_room", label: "Billed to room" },
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "cancelled", label: "Cancelled" },
];

function orderFor(o) {
  if (o.booking_id) return `Room ${o.room_label || "—"}`;
  return o.table_no ? `Table ${o.table_no}` : "Walk-in";
}

function MenuTab({ menu, reloadMenu, canDelete }) {
  const [modal, setModal] = useState(null); // { editingId, form }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const categories = [...new Set(menu.map((m) => m.category || "Other"))];
  const categoryOptions = [{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))];

  const q = search.trim().toLowerCase();
  const filtered = menu.filter((m) => {
    const cat = m.category || "Other";
    if (categoryFilter && cat !== categoryFilter) return false;
    return !q || [m.name, cat].some((v) => (v || "").toLowerCase().includes(q));
  });

  async function saveItem(e) {
    e.preventDefault();
    if (!modal) return;
    setError("");
    const priceNum = Number(modal.form.price);
    if (!modal.form.name.trim() || modal.form.price === "") return setError("Enter item name and price");
    if (Number.isNaN(priceNum) || priceNum < 0) return setError("Price cannot be negative");
    const body = {
      name: modal.form.name.trim(),
      price: priceNum,
      category: modal.form.category.trim() || null,
      is_available: Boolean(modal.form.is_available ?? true),
    };
    setSaving(true);
    try {
      if (modal.editingId) {
        await client.put(`/api/restaurant/menu/${modal.editingId}`, body);
        toastSuccess("Menu item updated");
      } else {
        await client.post("/api/restaurant/menu", body);
        toastSuccess("Menu item added");
      }
      setModal(null);
      await reloadMenu();
    } catch (err) {
      setError(errorMessage(err, "Could not save menu item"));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeleteItem() {
    if (!deleteTarget) return;
    try {
      const res = await client.delete(`/api/restaurant/menu/${deleteTarget.id}`);
      toastSuccess(res.data?.archived ? res.data.detail : "Menu item deleted");
      setDeleteTarget(null);
      await reloadMenu();
    } catch (err) {
      toastError(err, "Could not delete menu item");
      setDeleteTarget(null);
    }
  }

  return (
    <section className="ui-card ui-card-fill">
      <div className="ui-toolbar">
        <div className="ui-toolbar-left">
          <div className="ui-search-wrap">
            <span className="ui-search-icon"><Search size={15} /></span>
            <input placeholder="Search dish or category…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div style={{ width: 180 }}>
            <CustomDropdown allowCustom={false} placeholder="All categories" value={categoryFilter} options={categoryOptions} onChange={(v) => setCategoryFilter(v || "")} />
          </div>
        </div>
        <div className="ui-toolbar-right">
          <button type="button" className="ui-btn-sm" onClick={() => { setError(""); setModal({ editingId: null, form: { name: "", price: "", category: "", is_available: true } }); }}>
            <Plus size={14} /> Add Item
          </button>
        </div>
      </div>

      <div className="ui-card-body">
        {filtered.length === 0 ? (
          <EmptyState icon={UtensilsCrossed} title="No menu items" description="Add dishes and drinks to take room-service and walk-in orders." />
        ) : (
          <table className="ui-table">
            <thead><tr><th>Item</th><th>Category</th><th>Status</th><th className="num">Price</th><th className="actions">Action</th></tr></thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.id}>
                  <td style={{ fontWeight: 600 }}>{m.name}</td>
                  <td><span className="status-badge status-none">{m.category || "Other"}</span></td>
                  <td><StatusBadge status={m.is_available === false ? "inactive" : "active"} /></td>
                  <td className="num" style={{ fontWeight: 700 }}>{money(m.price)}</td>
                  <td className="actions">
                    <div className="ui-row-actions">
                      <button
                        type="button"
                        className="ui-btn-sm ui-btn-ghost"
                        onClick={() => {
                          setError("");
                          setModal({
                            editingId: m.id,
                            form: { name: m.name, price: String(m.price), category: m.category || "", is_available: m.is_available !== false },
                          });
                        }}
                      >
                        <Pencil size={13} /> Edit
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          className="ui-btn-sm ui-btn-ghost"
                          style={{ color: "var(--danger-solid)" }}
                          onClick={() => setDeleteTarget(m)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.editingId ? "Edit Menu Item" : "Add Menu Item"}
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" form="menu-item-form" disabled={saving}>{modal?.editingId ? "Save Changes" : "Add Item"}</button>
          </>
        }
      >
        {modal && (
          <form id="menu-item-form" onSubmit={saveItem} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {error && <div className="error-box">{error}</div>}
            <div className="ui-form-grid">
              <div className="ui-field">
                <label>Item Name *</label>
                <input placeholder="e.g. Masala Dosa" value={modal.form.name} onChange={(e) => setModal({ ...modal, form: { ...modal.form, name: e.target.value } })} />
              </div>
              <div className="ui-field">
                <label>Price (₹) *</label>
                <input type="number" min="0" step="0.01" placeholder="120" value={modal.form.price} onChange={(e) => setModal({ ...modal, form: { ...modal.form, price: e.target.value } })} />
              </div>
              <div className="ui-field span-2">
                <label>Category</label>
                <CustomDropdown placeholder="Choose or add category" value={modal.form.category || null} options={categories.map((c) => ({ value: c, label: c }))} onChange={(v) => setModal({ ...modal, form: { ...modal.form, category: v || "" } })} />
              </div>
              <div className="ui-field span-2">
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                  <input type="checkbox" checked={modal.form.is_available !== false} onChange={(e) => setModal({ ...modal, form: { ...modal.form, is_available: e.target.checked } })} style={{ width: "auto" }} />
                  Available for ordering
                </label>
              </div>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Menu Item"
        message={`Delete "${deleteTarget?.name}"? Items used in past orders will be marked unavailable instead.`}
        confirmLabel="Delete"
        danger
        onConfirm={confirmDeleteItem}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}

function OrderModal({ menu, bookings, employees, editingOrder, onClose, onSaved }) {
  const isEdit = Boolean(editingOrder);
  const [orderType, setOrderType] = useState(editingOrder ? (editingOrder.booking_id ? "room" : "table") : "room");
  const [bookingId, setBookingId] = useState(editingOrder?.booking_id ? String(editingOrder.booking_id) : "");
  const [tableNo, setTableNo] = useState(editingOrder?.table_no || "");
  const [takenBy, setTakenBy] = useState(editingOrder?.taken_by ? String(editingOrder.taken_by) : "");
  const [notes, setNotes] = useState(editingOrder?.notes || "");
  const [cart, setCart] = useState(() => {
    if (!editingOrder) return {};
    const initial = {};
    for (const it of editingOrder.items) initial[it.menu_item_id] = it.qty;
    return initial;
  });
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const categories = [...new Set(menu.map((m) => m.category || "Other"))];
  const roomOptions = bookings.map((b) => ({
    value: String(b.id),
    label: `Room ${(b.room_names || []).join(", ") || "—"} · ${b.guest_name || "Guest"}`,
  }));
  const empOptions = [{ value: "", label: "Unassigned" }, ...employees.map((e) => ({ value: String(e.id), label: e.full_name }))];

  function adjustQty(id, delta) {
    setCart((c) => {
      const nextQty = (c[id] || 0) + delta;
      const next = { ...c };
      if (nextQty <= 0) delete next[id];
      else next[id] = nextQty;
      return next;
    });
  }

  const cartItems = Object.entries(cart)
    .map(([id, qty]) => ({ id: Number(id), qty, item: menu.find((m) => m.id === Number(id)) }))
    .filter((c) => c.item);
  const cartTotal = cartItems.reduce((s, c) => s + c.qty * c.item.price, 0);

  const q = search.trim().toLowerCase();
  const filtered = menu.filter((m) => {
    if (!isEdit && m.is_available === false && !cart[m.id]) return false;
    const c = m.category || "Other";
    if (cat && c !== cat) return false;
    return !q || [m.name, c].some((v) => (v || "").toLowerCase().includes(q));
  });

  async function submitOrder() {
    setError("");
    if (cartItems.length === 0) return setError("Add at least one item");
    if (orderType === "room" && !bookingId) return setError("Choose a checked-in room");
    if (orderType === "table" && !tableNo.trim()) return setError("Enter a table number for walk-in orders");
    const payload = {
      booking_id: orderType === "room" ? Number(bookingId) : null,
      table_no: orderType === "table" ? tableNo.trim() : null,
      taken_by: takenBy ? Number(takenBy) : null,
      notes: notes.trim() || null,
      items: cartItems.map((c) => ({ menu_item_id: c.id, qty: c.qty })),
    };
    setSaving(true);
    try {
      const res = isEdit
        ? await client.put(`/api/restaurant/orders/${editingOrder.id}`, payload)
        : await client.post("/api/restaurant/orders", payload);
      onSaved(res.data, isEdit);
    } catch (err) {
      setError(errorMessage(err, isEdit ? "Could not update order" : "Could not place order"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? `Edit Order #${editingOrder.id}` : "New Restaurant Order"}
      size="wide"
      footer={
        <>
          <div style={{ marginRight: "auto", fontFamily: "var(--font-display)", fontSize: 15, fontWeight: 800 }}>
            Total: {money(cartTotal)} <span className="muted" style={{ fontWeight: 500 }}>({cartItems.reduce((s, c) => s + c.qty, 0)} items)</span>
          </div>
          <button type="button" className="ui-btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" disabled={saving || cartItems.length === 0} onClick={submitOrder}>
            {saving ? "Saving…" : isEdit ? "Save Changes" : orderType === "room" ? "Place Order & Bill Room" : "Place Walk-in Order"}
          </button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {error && <div className="error-box">{error}</div>}
        <div className="ui-chips" role="tablist">
          <button type="button" className={`ui-chip${orderType === "room" ? " active" : ""}`} onClick={() => setOrderType("room")}>Room Service</button>
          <button type="button" className={`ui-chip${orderType === "table" ? " active" : ""}`} onClick={() => setOrderType("table")}>Walk-in / Table</button>
        </div>
        <div className="ui-form-grid">
          {orderType === "room" ? (
            <div className="ui-field">
              <label>Checked-in Room *</label>
              <CustomDropdown allowCustom={false} placeholder="Select room" value={bookingId || null} options={roomOptions} onChange={(v) => setBookingId(v || "")} />
            </div>
          ) : (
            <div className="ui-field">
              <label>Table No. / Label *</label>
              <input placeholder="e.g. T1, Takeaway" value={tableNo} onChange={(e) => setTableNo(e.target.value)} />
            </div>
          )}
          <div className="ui-field">
            <label>Taken By (Optional)</label>
            <CustomDropdown allowCustom={false} placeholder="Assign staff" value={takenBy} options={empOptions} onChange={(v) => setTakenBy(v || "")} />
          </div>
          <div className="ui-field span-2">
            <label>Notes (Optional)</label>
            <input placeholder="Less spicy, no onion, etc." value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div className="ui-search-wrap" style={{ maxWidth: "none" }}>
            <span className="ui-search-icon"><Search size={15} /></span>
            <input placeholder="Search menu items…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div style={{ width: 170 }}>
            <CustomDropdown allowCustom={false} value={cat} options={[{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))]} onChange={(v) => setCat(v || "")} />
          </div>
        </div>

        <div className="ui-card" style={{ maxHeight: 300 }}>
          <div className="ui-card-body">
            <table className="ui-table">
              <thead><tr><th>Item</th><th>Category</th><th className="num">Price</th><th className="actions">Qty</th></tr></thead>
              <tbody>
                {filtered.map((m) => {
                  const qty = cart[m.id] || 0;
                  return (
                    <tr key={m.id} className={qty > 0 ? "selected" : ""}>
                      <td style={{ fontWeight: 600 }}>{m.name}{m.is_available === false ? " (unavailable)" : ""}</td>
                      <td className="muted" style={{ fontSize: 12.5 }}>{m.category || "Other"}</td>
                      <td className="num">{money(m.price)}</td>
                      <td className="actions">
                        <div className="ui-row-actions">
                          <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => adjustQty(m.id, -1)} disabled={qty === 0} aria-label="Decrease"><Minus size={13} /></button>
                          <span style={{ minWidth: 24, textAlign: "center", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{qty}</span>
                          <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => adjustQty(m.id, 1)} aria-label="Increase"><Plus size={13} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && <tr><td colSpan={4} className="muted" style={{ textAlign: "center", padding: 18 }}>No menu items found.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function Restaurant() {
  const { user } = useAuth();
  const canDelete = ["admin", "manager"].includes(user?.role);
  const [tab, setTab] = useState("orders");
  const [menu, setMenu] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [orders, setOrders] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [orderModal, setOrderModal] = useState(null); // null | { editing: order | null }
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(null);
  const [confirmClose, setConfirmClose] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  async function loadAll() {
    try {
      const [m, b, o, e] = await Promise.all([
        client.get("/api/restaurant/menu"),
        client.get("/api/bookings"),
        client.get("/api/restaurant/orders"),
        client.get("/api/employees"),
      ]);
      setMenu(m.data);
      setBookings(b.data.filter((x) => x.status === "checked_in"));
      setOrders(o.data);
      setEmployees(e.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load restaurant data"));
    }
  }

  useEffect(() => { loadAll(); }, []);

  async function reloadMenu() {
    try {
      setMenu((await client.get("/api/restaurant/menu")).data);
    } catch (err) {
      toastError(err, "Could not refresh menu");
    }
  }

  async function setOrderStatus(id, status) {
    setError("");
    try {
      await client.patch(`/api/restaurant/orders/${id}/status`, { status });
      const o = await client.get("/api/restaurant/orders");
      setOrders(o.data);
      toastSuccess(`Order #${id} marked ${status.replace(/_/g, " ")}`);
    } catch (err) {
      setError(errorMessage(err, "Could not update order"));
    }
  }

  async function deleteOrder(id) {
    try {
      await client.delete(`/api/restaurant/orders/${id}`);
      toastSuccess(`Order #${id} deleted`);
      setConfirmDelete(null);
      await loadAll();
    } catch (err) {
      toastError(err, "Could not delete order");
      setConfirmDelete(null);
    }
  }

  const q = search.trim().toLowerCase();
  const filteredOrders = orders.filter((o) => {
    if (statusFilter !== "all" && o.status !== statusFilter) return false;
    if (!q) return true;
    const itemNames = o.items.map((it) => it.menu_item_name).join(" ");
    return [o.room_label, o.guest_name, o.booking_code, o.table_no, o.taken_by_name, o.notes, itemNames]
      .some((v) => (v || "").toLowerCase().includes(q));
  });

  return (
    <div>
      <PageTitle title="Restaurant & Room Service">
        <button type="button" onClick={() => { setNotice(""); setError(""); setOrderModal({ editing: null }); }}>
          <Plus size={15} /> New Order
        </button>
      </PageTitle>

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`tab-btn${tab === t.key ? " active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderRadius: 10, background: "var(--success-bg)", color: "var(--success-fg)", fontSize: 13, fontWeight: 600 }}>
          <CheckCircle2 size={16} /> {notice}
        </div>
      )}
      {error && <div className="error-box">{error}</div>}

      {tab === "orders" ? (
        <section className="ui-card ui-card-fill">
          <div className="ui-toolbar">
            <div className="ui-toolbar-left">
              <div className="ui-search-wrap">
                <span className="ui-search-icon"><Search size={15} /></span>
                <input placeholder="Search room, guest, table, dish, or staff…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div style={{ width: 170 }}>
                <CustomDropdown allowCustom={false} value={statusFilter} options={ORDER_STATUS_OPTIONS} onChange={(v) => setStatusFilter(v || "all")} />
              </div>
            </div>
            <span className="ui-card-count">{filteredOrders.length} orders</span>
          </div>

          <div className="ui-card-body">
            {filteredOrders.length === 0 ? (
              <EmptyState icon={ShoppingBag} title="No orders yet" description="Click New Order to place a room-service or walk-in table order." />
            ) : (
              <table className="ui-table">
                <thead>
                  <tr><th>#</th><th>Time</th><th>Room / Table</th><th>Items</th><th>Taken By</th><th className="num">Total</th><th>Status</th><th className="actions">Actions</th></tr>
                </thead>
                <tbody>
                  {filteredOrders.map((o) => (
                    <tr key={o.id}>
                      <td style={{ fontWeight: 700 }}>#{o.id}</td>
                      <td className="muted" style={{ fontSize: 12 }}>{new Date(o.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                      <td>
                        <strong>{orderFor(o)}</strong>
                        {o.guest_name && <div className="muted" style={{ fontSize: 12 }}>{o.guest_name}</div>}
                      </td>
                      <td>
                        {o.items.map((it) => `${it.menu_item_name} ×${it.qty}`).join(", ")}
                        {o.notes && <div className="muted" style={{ fontSize: 11.5 }}>{o.notes}</div>}
                      </td>
                      <td>{o.taken_by_name || "—"}</td>
                      <td className="num" style={{ fontWeight: 700 }}>{money(o.total)}</td>
                      <td><StatusBadge status={o.status} /></td>
                      <td className="actions">
                        <div className="ui-row-actions">
                          {o.status !== "cancelled" && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setOrderModal({ editing: o })}>
                              <Pencil size={12} /> Edit
                            </button>
                          )}
                          {(o.status === "billed_to_room" || o.status === "open") && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => setConfirmCancel(o)}>Cancel</button>
                          )}
                          {o.status !== "closed" && o.status !== "cancelled" && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => setConfirmClose(o)}>Close</button>
                          )}
                          {canDelete && (
                            <button type="button" className="ui-btn-sm ui-btn-ghost" style={{ color: "var(--danger-solid)" }} onClick={() => setConfirmDelete(o)}>
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      ) : (
        <MenuTab menu={menu} reloadMenu={reloadMenu} canDelete={canDelete} />
      )}

      {orderModal && (
        <OrderModal
          menu={menu}
          bookings={bookings}
          employees={employees}
          editingOrder={orderModal.editing}
          onClose={() => setOrderModal(null)}
          onSaved={(o, isEdit) => {
            setNotice(
              isEdit
                ? `Order #${o.id} updated (${money(o.total)}).`
                : o.booking_id
                  ? `Order #${o.id} (${money(o.total)}) billed to Room ${o.room_label || "—"}.`
                  : `Walk-in order #${o.id} (${money(o.total)}) created for ${o.table_no}.`
            );
            setOrderModal(null);
            loadAll();
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmCancel)}
        title="Cancel Order"
        message={`Cancel order #${confirmCancel?.id}? ${confirmCancel?.booking_id ? `Its ${money(confirmCancel?.total)} will be removed from Room ${confirmCancel?.room_label || "—"}'s folio.` : ""}`}
        confirmLabel="Cancel Order"
        danger
        onConfirm={async () => {
          await setOrderStatus(confirmCancel.id, "cancelled");
          setConfirmCancel(null);
        }}
        onCancel={() => setConfirmCancel(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmClose)}
        title="Close Order"
        message={`Mark order #${confirmClose?.id} as closed? Closed orders cannot be cancelled later.`}
        confirmLabel="Close Order"
        onConfirm={async () => {
          await setOrderStatus(confirmClose.id, "closed");
          setConfirmClose(null);
        }}
        onCancel={() => setConfirmClose(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete Order"
        message={`Permanently delete order #${confirmDelete?.id}? Any linked room bill will be recalculated.`}
        confirmLabel="Delete"
        danger
        onConfirm={() => deleteOrder(confirmDelete.id)}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
