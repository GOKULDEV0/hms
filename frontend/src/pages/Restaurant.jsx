import { useEffect, useState } from "react";
import client from "../api/client";
import StatusBadge from "../components/StatusBadge";
import CustomDropdown from "../components/CustomDropdown";
import PageTitle from "../components/PageTitle";
import useEscapeKey from "../hooks/useEscapeKey";
import { money } from "../utils/format";
import { errorMessage } from "../utils/errors";

const TABS = [
  { key: "orders", label: "Orders" },
  { key: "menu", label: "Menu" },
];

const ORDER_STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "billed_to_room", label: "Billed to room" },
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "cancelled", label: "Cancelled" },
];

function emptyMenuForm() {
  return { name: "", price: "", category: "" };
}

function orderFor(o) {
  if (o.booking_id) return `Room ${o.room_label || "-"}`;
  return o.table_no ? `Table ${o.table_no}` : "-";
}

function MenuModal({ mode, form, setForm, error, saving, onClose, onSubmit, categoryOptions }) {
  useEscapeKey(onClose, true);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box form-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{mode === "edit" ? "Edit menu item" : "Add menu item"}</h3>
          <div className="modal-header-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>Close</button>
          </div>
        </div>
        {error && <div className="error-box">{error}</div>}
        <form className="modal-form" onSubmit={onSubmit}>
          <label>Item name *
            <input placeholder="e.g. Masala Dosa" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>Price (₹) *
            <input type="number" min="0" step="0.01" placeholder="e.g. 60" value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </label>
          <label className="modal-form-full">Category
            <CustomDropdown placeholder="Choose or type a category" value={form.category || null}
              options={categoryOptions} onChange={(v) => setForm({ ...form, category: v || "" })} />
          </label>
          <div className="modal-form-full modal-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>Cancel</button>
            <button type="submit" disabled={saving}>{mode === "edit" ? "Save changes" : "Add item"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function MenuTab({ menu, reloadMenu }) {
  const [modal, setModal] = useState(null); // "add" | "edit" | null
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyMenuForm());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const categories = [...new Set(menu.map((m) => m.category || "Other"))];
  const categoryFilterOptions = [{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))];

  function openAdd() {
    setError("");
    setEditingId(null);
    setForm(emptyMenuForm());
    setModal("add");
  }

  function openEdit(m) {
    setError("");
    setEditingId(m.id);
    setForm({ name: m.name, price: String(m.price), category: m.category || "" });
    setModal("edit");
  }

  async function saveItem(e) {
    e.preventDefault();
    setError("");
    if (!form.name.trim() || form.price === "") {
      setError("Enter the item name and price");
      return;
    }
    const body = {
      name: form.name.trim(),
      price: Number(form.price),
      category: form.category.trim() || null,
    };
    setSaving(true);
    try {
      if (editingId) {
        await client.put(`/api/restaurant/menu/${editingId}`, body);
      } else {
        await client.post("/api/restaurant/menu", body);
      }
      setModal(null);
      reloadMenu();
    } catch (err) {
      setError(errorMessage(err, "Could not save menu item"));
    } finally {
      setSaving(false);
    }
  }

  const query = search.trim().toLowerCase();
  const filtered = menu.filter((m) => {
    const cat = m.category || "Other";
    if (categoryFilter && cat !== categoryFilter) return false;
    if (!query) return true;
    return [m.name, cat].some((v) => (v || "").toLowerCase().includes(query));
  });

  return (
    <section className="card">
      <div className="inv-card-head">
        <h3>Menu & pricing <span className="muted">({filtered.length === menu.length ? menu.length : `${filtered.length} of ${menu.length}`})</span></h3>
        <button type="button" onClick={openAdd}>+ Add item</button>
      </div>

      <div className="staff-toolbar">
        <input className="staff-search" placeholder="Search item or category..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown allowCustom={false} placeholder="All categories"
          value={categoryFilter || null} options={categoryFilterOptions}
          onChange={(v) => setCategoryFilter(v || "")} />
      </div>

      <div className="scroll-card-body">
        <table className="staff-table">
          <thead>
            <tr><th>Category</th><th>Item</th><th className="num">Price</th><th></th></tr>
          </thead>
          <tbody>
            {filtered.map((m) => (
              <tr key={m.id}>
                <td>{m.category || "Other"}</td>
                <td>{m.name}</td>
                <td className="num">{money(m.price)}</td>
                <td className="staff-actions">
                  <button type="button" className="secondary-btn row-btn" onClick={() => openEdit(m)}>Edit</button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={4} className="muted">
                {menu.length === 0 ? "No menu items yet. Click “+ Add item” to add one." : "No items match your search or filter."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>

      {modal && (
        <MenuModal mode={modal} form={form} setForm={setForm} error={error} saving={saving}
          onClose={() => setModal(null)} onSubmit={saveItem}
          categoryOptions={categories.map((c) => ({ value: c, label: c }))} />
      )}
    </section>
  );
}

function NewOrderModal({ menu, bookings, employees, onClose, onPlaced }) {
  useEscapeKey(onClose, true);
  const [bookingId, setBookingId] = useState("");
  const [takenBy, setTakenBy] = useState("");
  const [cart, setCart] = useState({}); // menu_item_id -> qty
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const categories = [...new Set(menu.map((m) => m.category || "Other"))];
  const categoryFilterOptions = [{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))];
  const roomOptions = bookings.map((b) => ({
    value: String(b.id),
    label: `Room ${(b.room_names || []).join(", ") || "-"} · ${b.guest_name || "Guest"} · ${b.booking_code}`,
  }));
  const employeeOptions = employees.map((emp) => ({ value: String(emp.id), label: emp.full_name }));

  function setCartQty(itemId, qty) {
    setCart((c) => {
      const next = { ...c };
      if (!qty || qty <= 0) delete next[itemId];
      else next[itemId] = qty;
      return next;
    });
  }

  const cartItems = Object.entries(cart).map(([id, qty]) => {
    const item = menu.find((m) => m.id === Number(id));
    return { id: Number(id), qty, item };
  }).filter((c) => c.item);
  const cartTotal = cartItems.reduce((sum, c) => sum + c.qty * c.item.price, 0);

  const query = search.trim().toLowerCase();
  const filtered = menu.filter((m) => {
    const cat = m.category || "Other";
    if (categoryFilter && cat !== categoryFilter) return false;
    if (!query) return true;
    return [m.name, cat].some((v) => (v || "").toLowerCase().includes(query));
  });

  async function submitOrder() {
    setError("");
    if (cartItems.length === 0) {
      setError("Add at least one item to the order");
      return;
    }
    if (!bookingId) {
      setError("Choose the checked-in room to add this order to");
      return;
    }
    setSaving(true);
    try {
      const res = await client.post("/api/restaurant/orders", {
        booking_id: Number(bookingId),
        taken_by: takenBy ? Number(takenBy) : null,
        items: cartItems.map((c) => ({ menu_item_id: c.id, qty: c.qty })),
      });
      onPlaced(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not place the order"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box form-modal maint-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>New room order</h3>
          <div className="modal-header-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>Close</button>
          </div>
        </div>
        {error && <div className="error-box">{error}</div>}
        <div className="modal-form">
          <label>Room *
            <CustomDropdown allowCustom={false} placeholder="Select checked-in room"
              value={bookingId || null} options={roomOptions}
              onChange={(v) => setBookingId(v)} />
          </label>
          <label>Taken by
            <CustomDropdown allowCustom={false} placeholder="Taken by (optional)"
              value={takenBy || null} options={employeeOptions}
              onChange={(v) => setTakenBy(v)} />
          </label>

          <div className="modal-form-full staff-toolbar">
            <input className="staff-search" placeholder="Search item or category..."
              value={search} onChange={(e) => setSearch(e.target.value)} />
            <CustomDropdown allowCustom={false} placeholder="All categories"
              value={categoryFilter || null} options={categoryFilterOptions}
              onChange={(v) => setCategoryFilter(v || "")} />
          </div>

          <div className="modal-form-full scroll-card-body">
            <table className="staff-table">
              <thead>
                <tr><th>Category</th><th>Item</th><th className="num">Price</th><th className="num">Qty</th></tr>
              </thead>
              <tbody>
                {filtered.map((m) => (
                  <tr key={m.id}>
                    <td>{m.category || "Other"}</td>
                    <td>{m.name}</td>
                    <td className="num">{money(m.price)}</td>
                    <td className="num">
                      <input type="number" min="0" placeholder="0" value={cart[m.id] || ""}
                        onChange={(e) => setCartQty(m.id, Number(e.target.value))}
                        style={{ width: 80 }} />
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr><td colSpan={4} className="muted">
                    {menu.length === 0 ? "No menu items yet. Add them in the Menu tab." : "No items match your search or filter."}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="modal-form-full">
            <span className="rest-total">Cart total: <strong>{money(cartTotal)}</strong></span>
            {cartItems.length > 0 && (
              <p className="muted">{cartItems.map((c) => `${c.item.name} x${c.qty}`).join(", ")}</p>
            )}
          </div>

          <div className="modal-form-full modal-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>Cancel</button>
            <button type="button" disabled={saving || cartItems.length === 0} onClick={submitOrder}>Place order</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function OrdersTab({ orders, onCancel, onClose, onNewOrder }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const query = search.trim().toLowerCase();
  const filtered = orders.filter((o) => {
    if (statusFilter !== "all" && o.status !== statusFilter) return false;
    if (!query) return true;
    const itemNames = o.items.map((it) => it.menu_item_name).join(" ");
    return [o.room_label, o.guest_name, o.booking_code, o.table_no, o.taken_by_name, itemNames]
      .some((v) => (v || "").toLowerCase().includes(query));
  });

  return (
    <section className="card">
      <div className="inv-card-head">
        <h3>Orders <span className="muted">({filtered.length === orders.length ? orders.length : `${filtered.length} of ${orders.length}`})</span></h3>
        <button type="button" onClick={onNewOrder}>+ New order</button>
      </div>

      <div className="staff-toolbar">
        <input className="staff-search" placeholder="Search room, guest, item or staff..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown allowCustom={false} value={statusFilter} options={ORDER_STATUS_OPTIONS}
          onChange={(v) => setStatusFilter(v || "all")} />
      </div>

      <div className="scroll-card-body">
        <table className="staff-table">
          <thead>
            <tr><th>#</th><th>For</th><th>Items</th><th>Taken by</th><th className="num">Total</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            {filtered.map((o) => (
              <tr key={o.id}>
                <td>{o.id}</td>
                <td>
                  {orderFor(o)}
                  {o.booking_id && o.guest_name && <span className="muted"> · {o.guest_name}</span>}
                </td>
                <td>{o.items.map((it) => `${it.menu_item_name} x${it.qty}`).join(", ")}</td>
                <td>{o.taken_by_name || "-"}</td>
                <td className="num">{money(o.total)}</td>
                <td><StatusBadge status={o.status} /></td>
                <td className="staff-actions">
                  {o.status === "billed_to_room" && (
                    <button type="button" className="secondary-btn row-btn" onClick={() => onCancel(o)}>Cancel</button>
                  )}
                  {o.status !== "closed" && o.status !== "cancelled" && (
                    <button type="button" className="secondary-btn row-btn" onClick={() => onClose(o)}>Close</button>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={7} className="muted">
                {orders.length === 0 ? "No orders yet. Click “+ New order” to place one." : "No orders match your search or filter."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function Restaurant() {
  const [tab, setTab] = useState("orders");
  const [menu, setMenu] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [orders, setOrders] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [orderOpen, setOrderOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function loadMenu() {
    const res = await client.get("/api/restaurant/menu");
    setMenu(res.data);
  }

  async function loadBookings() {
    const res = await client.get("/api/bookings");
    setBookings(res.data.filter((b) => b.status === "checked_in"));
  }

  async function loadOrders() {
    const res = await client.get("/api/restaurant/orders");
    setOrders(res.data);
  }

  async function loadEmployees() {
    const res = await client.get("/api/employees");
    setEmployees(res.data);
  }

  useEffect(() => {
    loadMenu();
    loadBookings();
    loadOrders();
    loadEmployees();
  }, []);

  function openNewOrder() {
    setNotice("");
    setError("");
    setOrderOpen(true);
  }

  function orderPlaced(o) {
    setNotice(`Order #${o.id} (${money(o.total)}) added to Room ${o.room_label || "-"}'s bill. It shows on the Billing page.`);
    setOrderOpen(false);
    loadOrders();
  }

  async function setOrderStatus(id, status) {
    setError("");
    try {
      await client.patch(`/api/restaurant/orders/${id}/status?status=${status}`);
      loadOrders();
    } catch (err) {
      setError(errorMessage(err, "Could not update the order"));
    }
  }

  function cancelOrder(o) {
    const ok = window.confirm(`Cancel order #${o.id}? Its ${money(o.total)} will be removed from Room ${o.room_label || "-"}'s bill.`);
    if (ok) setOrderStatus(o.id, "cancelled");
  }

  return (
    <div>
      <PageTitle title="Restaurant / Room Service" />

      <div className="tab-bar" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className={`tab-btn${tab === t.key ? " active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {notice && <div className="success-box">{notice}</div>}
      {error && <div className="error-box">{error}</div>}

      {tab === "orders" && (
        <OrdersTab orders={orders} onCancel={cancelOrder}
          onClose={(o) => setOrderStatus(o.id, "closed")} onNewOrder={openNewOrder} />
      )}
      {tab === "menu" && <MenuTab menu={menu} reloadMenu={loadMenu} />}

      {orderOpen && (
        <NewOrderModal menu={menu} bookings={bookings} employees={employees}
          onClose={() => setOrderOpen(false)} onPlaced={orderPlaced} />
      )}
    </div>
  );
}
