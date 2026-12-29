import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  Pencil,
  Printer,
  Receipt,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import StatusBadge from "../components/StatusBadge";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";
import Drawer from "../components/Drawer";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { toastSuccess } from "../components/ErrorToast";
import { escapeHtml, money } from "../utils/format";
import { errorMessage } from "../utils/errors";

const PAYMENT_MODE_OPTIONS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "upi", label: "UPI" },
  { value: "online", label: "Online / net banking" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "split", label: "Split" },
];

const STATUS_CHIPS = [
  { value: "all", label: "All" },
  { value: "due", label: "Due" },
  { value: "partial", label: "Partial" },
  { value: "paid", label: "Paid" },
];

function modeLabel(value) {
  return PAYMENT_MODE_OPTIONS.find((m) => m.value === value)?.label || value;
}

export default function Billing() {
  const { user } = useAuth();
  const canEditPayments = ["admin", "manager"].includes(user?.role);
  const [searchParams] = useSearchParams();
  const [bills, setBills] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedRow, setSelectedRow] = useState(null);
  const [detail, setDetail] = useState(null);
  const [drawerTab, setDrawerTab] = useState("folio");
  const [roomService, setRoomService] = useState([]);
  const [editForm, setEditForm] = useState(null);
  const [payForm, setPayForm] = useState({ amount: "", mode: "cash", reference: "", notes: "" });
  const [editingPayment, setEditingPayment] = useState(null); // { id, amount, mode, reference, notes }
  const [deletePaymentTarget, setDeletePaymentTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [drawerError, setDrawerError] = useState("");

  async function loadBills() {
    setError("");
    try {
      const res = await client.get("/api/bills");
      setBills(res.data);
      const paramBooking = searchParams.get("booking");
      if (paramBooking && !selectedRow) {
        const match = res.data.find((b) => String(b.booking_id) === String(paramBooking));
        if (match) openBill(match);
      }
    } catch (err) {
      setError(errorMessage(err, "Could not load bills"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBills();
    client.get("/api/settings").then((r) => setSettings(r.data)).catch(() => {});
  }, []);

  const kpis = useMemo(() => {
    const totalBilled = bills.reduce((s, b) => s + Number(b.total_amount || 0), 0);
    const totalDue = bills.reduce((s, b) => s + Math.max(0, Number(b.balance_due || 0)), 0);
    const collected = Math.max(0, totalBilled - totalDue);
    const openCount = bills.filter((b) => b.status !== "paid" && b.balance_due > 0).length;
    return { totalBilled, collected, totalDue, openCount };
  }, [bills]);

  const query = search.trim().toLowerCase();
  const visibleBills = bills.filter((b) => {
    if (statusFilter !== "all" && b.status !== statusFilter) return false;
    if (!query) return true;
    return [b.booking_code, b.guest_name, b.house_name, b.company_name, b.status]
      .some((v) => String(v ?? "").toLowerCase().includes(query));
  });

  async function openBill(row) {
    setSelectedRow(row);
    setDrawerTab("folio");
    setDrawerError("");
    setDetail(null);
    try {
      const [res, svc] = await Promise.all([
        client.get(`/api/bills/booking/${row.booking_id}`),
        client.get(`/api/bills/booking/${row.booking_id}/room-service`),
      ]);
      setDetail(res.data);
      setRoomService(svc.data);
      setEditForm({
        room_charges: res.data.room_charges,
        extra_charges: res.data.extra_charges,
        tax_percent: res.data.tax_percent,
        discount_amount: res.data.discount_amount,
        advance_paid: res.data.advance_paid,
        billed_to: res.data.billed_to,
      });
      setPayForm({ amount: res.data.balance_due > 0 ? String(res.data.balance_due) : "", mode: "cash", reference: "" });
    } catch (err) {
      setDrawerError(errorMessage(err, "Could not load folio details"));
    }
  }

  function closeDrawer() {
    setSelectedRow(null);
    setDetail(null);
    setDrawerError("");
  }

  async function saveCharges() {
    if (!selectedRow || !detail) return;
    setDrawerError("");
    const room = Number(editForm.room_charges) || 0;
    const extra = Number(editForm.extra_charges) || 0;
    const tax = Number(editForm.tax_percent) || 0;
    const discount = Number(editForm.discount_amount) || 0;
    const advance = Number(editForm.advance_paid) || 0;
    if (room < 0 || extra < 0 || discount < 0 || advance < 0) {
      setDrawerError("Amounts cannot be negative");
      return;
    }
    if (tax < 0 || tax > 100) {
      setDrawerError("Tax % must be between 0 and 100");
      return;
    }
    setSaving(true);
    try {
      const res = await client.put(`/api/bills/booking/${selectedRow.booking_id}`, {
        ...(detail.is_group_bill ? {} : { room_charges: room }),
        extra_charges: extra,
        tax_percent: tax,
        discount_amount: discount,
        advance_paid: advance,
        billed_to: editForm.billed_to,
      });
      setDetail(res.data);
      setEditForm({
        room_charges: res.data.room_charges,
        extra_charges: res.data.extra_charges,
        tax_percent: res.data.tax_percent,
        discount_amount: res.data.discount_amount,
        advance_paid: res.data.advance_paid,
        billed_to: res.data.billed_to,
      });
      setPayForm((p) => ({ ...p, amount: res.data.balance_due > 0 ? String(res.data.balance_due) : "" }));
      toastSuccess("Charges updated");
      loadBills();
    } catch (err) {
      setDrawerError(errorMessage(err, "Could not update charges"));
    } finally {
      setSaving(false);
    }
  }

  async function addPayment(e) {
    e.preventDefault();
    if (!selectedRow) return;
    setDrawerError("");
    const amt = Number(payForm.amount);
    if (!amt || amt <= 0) {
      setDrawerError("Enter a payment amount greater than zero");
      return;
    }
    setSaving(true);
    try {
      const res = await client.post(`/api/bills/booking/${selectedRow.booking_id}/payments`, {
        amount: amt,
        mode: payForm.mode,
        reference: payForm.reference || null,
        notes: payForm.notes || null,
      });
      setDetail(res.data);
      setPayForm({ amount: res.data.balance_due > 0 ? String(res.data.balance_due) : "", mode: "cash", reference: "", notes: "" });
      toastSuccess("Payment recorded");
      loadBills();
    } catch (err) {
      setDrawerError(errorMessage(err, "Could not add payment"));
    } finally {
      setSaving(false);
    }
  }

  async function saveEditedPayment(e) {
    e.preventDefault();
    if (!editingPayment) return;
    const amt = Number(editingPayment.amount);
    if (!amt || amt <= 0) {
      setDrawerError("Payment amount must be greater than zero");
      return;
    }
    setSaving(true);
    setDrawerError("");
    try {
      const res = await client.put(`/api/bills/payments/${editingPayment.id}`, {
        amount: amt,
        mode: editingPayment.mode,
        reference: editingPayment.reference || null,
        notes: editingPayment.notes || null,
      });
      setDetail(res.data);
      setEditingPayment(null);
      toastSuccess("Payment updated");
      loadBills();
    } catch (err) {
      setDrawerError(errorMessage(err, "Could not update payment"));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeletePayment() {
    if (!deletePaymentTarget) return;
    setSaving(true);
    setDrawerError("");
    try {
      const res = await client.delete(`/api/bills/payments/${deletePaymentTarget.id}`);
      setDetail(res.data);
      setDeletePaymentTarget(null);
      toastSuccess("Payment deleted");
      loadBills();
    } catch (err) {
      setDeletePaymentTarget(null);
      setDrawerError(errorMessage(err, "Could not delete payment"));
    } finally {
      setSaving(false);
    }
  }

  function printInvoice(row, bill) {
    if (!row || !bill) return;
    const nights = Math.max(1, Math.round((new Date(row.check_out_date) - new Date(row.check_in_date)) / 86400000));
    const roomRate = nights ? bill.room_charges / nights : bill.room_charges;
    const billedTo = bill.billed_to === "company" ? `Company: ${bill.company_name || "-"}` : row.guest_name;
    const payments = bill.payments.map((p) =>
      `<tr><td>${escapeHtml(new Date(p.paid_at).toLocaleDateString("en-IN"))}</td>` +
      `<td>${escapeHtml(modeLabel(p.mode))}</td><td>${escapeHtml(p.reference || "-")}</td>` +
      `<td class="num">${escapeHtml(money(p.amount))}</td></tr>`
    ).join("") || `<tr><td colspan="4" style="color:#64748b">No payments recorded yet</td></tr>`;
    const roomLine = bill.is_group_bill
      ? `<tr><td>Group room charges (unified)</td><td class="num">—</td><td class="num">—</td><td class="num">${escapeHtml(money(bill.room_charges))}</td></tr>`
      : `<tr><td>Room charge</td><td class="num">${nights} night${nights > 1 ? "s" : ""}</td><td class="num">${escapeHtml(money(roomRate))}</td><td class="num">${escapeHtml(money(bill.room_charges))}</td></tr>`;
    // One row per item ordered, oldest day first. A cancelled stay has its food charge zeroed.
    const foodLines = bill.restaurant_charges > 0
      ? roomService
        .filter((o) => o.status !== "cancelled")
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
        .flatMap((o) => o.items.map((it) => ({ ...it, date: new Date(o.created_at).toLocaleDateString("en-IN") })))
      : [];
    const foodTable = foodLines.length ? `<h3>Food</h3>
<table>
  <thead><tr><th>Date</th><th>Item</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
  <tbody>
    ${foodLines.map((it) => `<tr><td>${escapeHtml(it.date)}</td><td>${escapeHtml(it.menu_item_name)}</td><td class="num">${Number(it.qty)}</td><td class="num">${escapeHtml(money(it.price))}</td><td class="num">${escapeHtml(money(it.qty * it.price))}</td></tr>`).join("")}
    <tr class="total"><td colspan="4">Food Total</td><td class="num">${escapeHtml(money(bill.restaurant_charges))}</td></tr>
  </tbody>
</table>
<h3>Summary</h3>` : "";
    const html = `<!DOCTYPE html><html><head><title>Invoice ${escapeHtml(row.booking_code)}</title>
<style>
body{font-family:Inter,Arial,sans-serif;color:#0f2023;margin:36px;font-size:14px}
.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f766e;padding-bottom:16px}
.brand{font-size:20px;font-weight:800;color:#0f766e;letter-spacing:-0.02em}
.muted{color:#667b7e;font-size:12px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:18px 0;background:#f4f7f6;padding:14px;border-radius:8px}
table{width:100%;border-collapse:collapse;margin-top:8px}
th,td{padding:9px 4px;border-bottom:1px solid #e2e8e7;text-align:left}
th{color:#667b7e;font-weight:700;font-size:11px;text-transform:uppercase}
.num{text-align:right} .total td{font-weight:800;border-top:2px solid #0f2023;font-size:15px}
h3{margin:22px 0 4px;font-size:13px;text-transform:uppercase;color:#415659}
.foot{margin-top:28px;color:#667b7e;font-size:12px;text-align:center}
</style></head><body>
<div class="head">
  <div>
    <div class="brand">${escapeHtml(settings?.hotel_name || "Rockfort HMS")}</div>
    <div style="font-weight:700;margin-top:2px">${escapeHtml(row.house_name)}</div>
    ${settings?.address ? `<div class="muted">${escapeHtml(settings.address)}</div>` : ""}
    ${settings?.phone || settings?.email ? `<div class="muted">${escapeHtml([settings?.phone, settings?.email].filter(Boolean).join(" · "))}</div>` : ""}
    ${settings?.gstin ? `<div class="muted">GSTIN: ${escapeHtml(settings.gstin)}</div>` : ""}
  </div>
  <div style="text-align:right"><div style="font-weight:800;font-size:15px">TAX INVOICE</div><div class="muted">${escapeHtml(row.booking_code)}</div><div class="muted">Issued ${escapeHtml(new Date().toLocaleDateString("en-IN"))}</div></div>
</div>
<div class="grid">
  <div><div class="muted">BILLED TO</div><div style="font-weight:600;margin-top:2px">${escapeHtml(billedTo)}</div></div>
  <div><div class="muted">STAY DATES</div><div style="font-weight:600;margin-top:2px">${escapeHtml(row.check_in_date)} → ${escapeHtml(row.check_out_date)} (${nights} night${nights > 1 ? "s" : ""})</div></div>
</div>
${foodTable}
<table>
  <thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
  <tbody>
    ${roomLine}
    <tr><td>Extra charges</td><td class="num">—</td><td class="num">—</td><td class="num">${escapeHtml(money(bill.extra_charges))}</td></tr>
    <tr><td>${foodLines.length ? "Food (listed above)" : "Food"}</td><td class="num">—</td><td class="num">—</td><td class="num">${escapeHtml(money(bill.restaurant_charges))}</td></tr>
    <tr><td>Discount</td><td></td><td></td><td class="num">- ${escapeHtml(money(bill.discount_amount))}</td></tr>
    <tr><td>Tax (${Number(bill.tax_percent || 0)}%)</td><td></td><td></td><td class="num">${escapeHtml(money(bill.tax_amount))}</td></tr>
    <tr class="total"><td>Total Amount</td><td></td><td></td><td class="num">${escapeHtml(money(bill.total_amount))}</td></tr>
  </tbody>
</table>
<h3>Payments Received</h3>
<table>
  <thead><tr><th>Date</th><th>Mode</th><th>Reference</th><th class="num">Amount</th></tr></thead>
  <tbody>${payments}</tbody>
</table>
<table style="margin-top:14px">
  <tbody>
    <tr><td>Advance paid</td><td class="num">${escapeHtml(money(bill.advance_paid))}</td></tr>
    <tr class="total"><td>Balance Due</td><td class="num">${escapeHtml(money(bill.balance_due))}</td></tr>
  </tbody>
</table>
<div class="foot">${escapeHtml(settings?.invoice_footer || `Thank you for staying with us · ${settings?.hotel_name || "Rockfort HMS"}`)}</div>
</body></html>`;
    const w = window.open("", "_blank", "width=820,height=900");
    if (!w) {
      setDrawerError("Allow pop-ups to print the invoice");
      return;
    }
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
  }

  return (
    <div>
      <PageTitle title="Billing & Folios" />

      <div className="ui-kpi-strip">
        <div className="ui-kpi">
          <div>
            <div className="ui-kpi-label">Total Billed</div>
            <div className="ui-kpi-value">{money(kpis.totalBilled)}</div>
          </div>
          <span className="ui-kpi-icon"><IndianRupee size={17} /></span>
        </div>
        <div className="ui-kpi">
          <div>
            <div className="ui-kpi-label">Collected</div>
            <div className="ui-kpi-value">{money(kpis.collected)}</div>
          </div>
          <span className="ui-kpi-icon"><CheckCircle2 size={17} /></span>
        </div>
        <div className={`ui-kpi${kpis.totalDue > 0 ? " alert" : ""}`}>
          <div>
            <div className="ui-kpi-label">Outstanding Balance</div>
            <div className="ui-kpi-value">{money(kpis.totalDue)}</div>
          </div>
          <span className="ui-kpi-icon"><AlertTriangle size={17} /></span>
        </div>
        <div className="ui-kpi">
          <div>
            <div className="ui-kpi-label">Unsettled Folios</div>
            <div className="ui-kpi-value">{kpis.openCount}</div>
          </div>
          <span className="ui-kpi-icon"><Wallet size={17} /></span>
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left">
            <div className="ui-search-wrap">
              <span className="ui-search-icon"><Search size={15} /></span>
              <input
                placeholder="Search code, guest, house, or company…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="ui-chips" role="tablist" aria-label="Filter by bill status">
              {STATUS_CHIPS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === c.value}
                  className={`ui-chip${statusFilter === c.value ? " active" : ""}`}
                  onClick={() => setStatusFilter(c.value)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <div className="ui-toolbar-right">
            <span className="ui-card-count">{visibleBills.length} folio{visibleBills.length === 1 ? "" : "s"}</span>
          </div>
        </div>

        <div className="ui-card-body">
          {loading ? (
            <p className="muted" style={{ padding: 24 }}>Loading folios…</p>
          ) : visibleBills.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="No matching folios"
              description="Try clearing your search or switching the status filter."
            />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Guest</th>
                  <th>Property</th>
                  <th>Stay</th>
                  <th className="num">Total</th>
                  <th className="num">Balance Due</th>
                  <th>Status</th>
                  <th>Billed To</th>
                  <th className="actions">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleBills.map((b) => (
                  <tr
                    key={b.bill_id}
                    className={`clickable${selectedRow?.booking_id === b.booking_id ? " selected" : ""}`}
                    onClick={() => openBill(b)}
                  >
                    <td style={{ fontWeight: 700, fontFamily: "var(--font-display)" }}>{b.booking_code}</td>
                    <td>{b.guest_name}</td>
                    <td className="muted" style={{ fontSize: 13 }}>{b.house_name}</td>
                    <td className="muted" style={{ fontSize: 12.5 }}>{b.check_in_date} → {b.check_out_date}</td>
                    <td className="num" style={{ fontWeight: 600 }}>{money(b.total_amount)}</td>
                    <td className="num" style={{ fontWeight: 700, color: b.balance_due > 0 ? "var(--danger-fg)" : "var(--success-fg)" }}>
                      {money(b.balance_due)}
                    </td>
                    <td><StatusBadge status={b.status} /></td>
                    <td>{b.billed_to === "company" ? `Company: ${b.company_name || "—"}` : "Guest"}</td>
                    <td className="actions">
                      <button
                        type="button"
                        className="ui-btn-sm ui-btn-ghost"
                        onClick={(e) => { e.stopPropagation(); openBill(b); }}
                      >
                        Open Folio
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <Drawer
        open={Boolean(selectedRow)}
        onClose={closeDrawer}
        wide
        title={selectedRow ? `${selectedRow.guest_name} · ${selectedRow.booking_code}` : "Folio"}
        subtitle={selectedRow ? `${selectedRow.house_name} · ${selectedRow.check_in_date} → ${selectedRow.check_out_date}` : ""}
        badge={detail ? <StatusBadge status={detail.status} /> : null}
        quickActions={detail && (
          <>
            <button type="button" className="ui-btn-sm" onClick={() => setDrawerTab("payments")}>
              <CreditCard size={14} /> Record Payment
            </button>
            <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={() => printInvoice(selectedRow, detail)}>
              <Printer size={14} /> Print Invoice
            </button>
          </>
        )}
        tabs={detail && (
          <>
            <button type="button" className={`drawer-tab${drawerTab === "folio" ? " active" : ""}`} onClick={() => setDrawerTab("folio")}>
              Charges &amp; Tax
            </button>
            <button type="button" className={`drawer-tab${drawerTab === "payments" ? " active" : ""}`} onClick={() => setDrawerTab("payments")}>
              Payments ({detail.payments.length})
            </button>
            <button type="button" className={`drawer-tab${drawerTab === "orders" ? " active" : ""}`} onClick={() => setDrawerTab("orders")}>
              Food ({roomService.length})
            </button>
          </>
        )}
        footer={detail && (
          <>
            <div>
              <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 700 }}>Balance Due</div>
              <div style={{ fontFamily: "var(--font-display)", fontSize: 19, fontWeight: 800, color: detail.balance_due > 0 ? "var(--danger-fg)" : "var(--success-fg)" }}>
                {money(detail.balance_due)}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 700 }}>Grand Total</div>
              <div style={{ fontFamily: "var(--font-display)", fontSize: 16, fontWeight: 700 }}>{money(detail.total_amount)}</div>
            </div>
          </>
        )}
      >
        {drawerError && <div className="error-box">{drawerError}</div>}
        {!detail ? (
          <p className="muted">Loading folio…</p>
        ) : drawerTab === "folio" ? (
          <>
            <div className="ui-form-grid">
              <div className="ui-field span-2">
                <label>Bill To</label>
                <CustomDropdown
                  value={editForm.billed_to}
                  allowCustom={false}
                  options={[
                    { value: "guest", label: "Guest" },
                    { value: "company", label: detail.company_name ? `Company: ${detail.company_name}` : "Company (none on file)" },
                  ]}
                  onChange={(v) => setEditForm({ ...editForm, billed_to: v })}
                />
              </div>

              <div className="ui-field">
                <label>Room Charges</label>
                {detail.is_group_bill ? (
                  <input value={`${money(detail.room_charges)} (unified group)`} disabled />
                ) : (
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editForm.room_charges}
                    onChange={(e) => setEditForm({ ...editForm, room_charges: e.target.value })}
                  />
                )}
              </div>
              <div className="ui-field">
                <label>Extra Charges</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editForm.extra_charges}
                  onChange={(e) => setEditForm({ ...editForm, extra_charges: e.target.value })}
                />
              </div>
              <div className="ui-field">
                <label>Tax (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={editForm.tax_percent}
                  onChange={(e) => setEditForm({ ...editForm, tax_percent: e.target.value })}
                />
              </div>
              <div className="ui-field">
                <label>Discount Amount</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editForm.discount_amount}
                  onChange={(e) => setEditForm({ ...editForm, discount_amount: e.target.value })}
                />
              </div>
              <div className="ui-field span-2">
                <label>Advance Paid</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editForm.advance_paid}
                  onChange={(e) => setEditForm({ ...editForm, advance_paid: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" onClick={saveCharges} disabled={saving}>
                {saving ? "Saving…" : "Save Charges"}
              </button>
            </div>

            <div className="folio-summary">
              <div className="folio-line"><span>Room charges</span><span>{money(detail.room_charges)}</span></div>
              <div className="folio-line"><span>Extra charges</span><span>{money(detail.extra_charges)}</span></div>
              <div className="folio-line"><span>Food</span><span>{money(detail.restaurant_charges)}</span></div>
              <div className="folio-line"><span>Discount</span><span>- {money(detail.discount_amount)}</span></div>
              <div className="folio-line"><span>Tax ({detail.tax_percent}%)</span><span>{money(detail.tax_amount)}</span></div>
              <div className="folio-line total"><span>Grand Total</span><span>{money(detail.total_amount)}</span></div>
              <div className="folio-line"><span>Advance + Payments</span><span>{money(detail.total_amount - detail.balance_due)}</span></div>
              <div className={`folio-line ${detail.balance_due > 0 ? "due" : "paid"}`}>
                <span>Balance Due</span><span>{money(detail.balance_due)}</span>
              </div>
            </div>
          </>
        ) : drawerTab === "payments" ? (
          <>
            {detail.balance_due > 0 && (
              <form className="ui-form-grid" onSubmit={addPayment} style={{ padding: 14, borderRadius: 12, background: "var(--bg-subtle)", border: "1px solid var(--border)" }}>
                <div className="ui-field">
                  <label>Amount</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="Amount"
                    value={payForm.amount}
                    onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                  />
                </div>
                <div className="ui-field">
                  <label>Payment Mode</label>
                  <CustomDropdown
                    value={payForm.mode}
                    allowCustom={false}
                    options={PAYMENT_MODE_OPTIONS}
                    onChange={(v) => setPayForm({ ...payForm, mode: v })}
                  />
                </div>
                <div className="ui-field span-2">
                  <label>Reference / Transaction No. (optional)</label>
                  <input
                    placeholder="UPI ref, card auth code, etc."
                    value={payForm.reference}
                    onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
                  />
                </div>
                <div className="ui-field span-2">
                  <label>Notes (optional)</label>
                  <input
                    placeholder="Split details or remark"
                    value={payForm.notes || ""}
                    onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                  />
                </div>
                <div className="ui-field span-2" style={{ alignItems: "flex-end" }}>
                  <button type="submit" disabled={saving}>{saving ? "Recording…" : "Add Payment"}</button>
                </div>
              </form>
            )}

            <div className="ui-card">
              <table className="ui-table">
                <thead>
                  <tr><th>Date</th><th>Mode</th><th>Reference</th><th className="num">Amount</th>{canEditPayments && <th className="actions">Actions</th>}</tr>
                </thead>
                <tbody>
                  {detail.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{new Date(p.paid_at).toLocaleString("en-IN")}</td>
                      <td>{modeLabel(p.mode)}</td>
                      <td className="muted">{[p.reference, p.notes].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="num" style={{ fontWeight: 700, color: "var(--success-fg)" }}>{money(p.amount)}</td>
                      {canEditPayments && (
                        <td className="actions">
                          <div className="ui-row-actions">
                            <button
                              type="button"
                              className="ui-btn-sm ui-btn-ghost"
                              onClick={() => setEditingPayment({ id: p.id, amount: String(p.amount), mode: p.mode, reference: p.reference || "", notes: p.notes || "" })}
                            >
                              <Pencil size={12} /> Edit
                            </button>
                            <button
                              type="button"
                              className="ui-btn-sm ui-btn-ghost"
                              style={{ color: "var(--danger-solid)" }}
                              onClick={() => setDeletePaymentTarget(p)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                  {detail.payments.length === 0 && (
                    <tr><td colSpan={canEditPayments ? 5 : 4} className="muted" style={{ textAlign: "center", padding: 20 }}>No payments recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="ui-card">
            <table className="ui-table">
              <thead>
                <tr><th>#</th><th>Time</th><th>Items</th><th className="num">Amount</th><th>Status</th></tr>
              </thead>
              <tbody>
                {roomService.map((o) => (
                  <tr key={o.id}>
                    <td>#{o.id}</td>
                    <td className="muted" style={{ fontSize: 12.5 }}>{new Date(o.created_at).toLocaleString()}</td>
                    <td>{o.items.map((it) => `${it.menu_item_name} ×${it.qty}`).join(", ")}</td>
                    <td className="num" style={{ fontWeight: 600 }}>{money(o.total)}</td>
                    <td><StatusBadge status={o.status} /></td>
                  </tr>
                ))}
                {roomService.length === 0 && (
                  <tr><td colSpan={5} className="muted" style={{ textAlign: "center", padding: 20 }}>No food orders on this folio.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Drawer>

      <Modal
        open={Boolean(editingPayment)}
        onClose={() => setEditingPayment(null)}
        title="Edit Payment"
        size="sm"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setEditingPayment(null)}>Cancel</button>
            <button type="submit" form="edit-payment-form" disabled={saving}>Save Payment</button>
          </>
        }
      >
        {editingPayment && (
          <form id="edit-payment-form" onSubmit={saveEditedPayment} className="ui-form-grid">
            <div className="ui-field">
              <label>Amount</label>
              <input type="number" min="0.01" step="0.01" value={editingPayment.amount} onChange={(e) => setEditingPayment({ ...editingPayment, amount: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Mode</label>
              <CustomDropdown value={editingPayment.mode} allowCustom={false} options={PAYMENT_MODE_OPTIONS} onChange={(v) => setEditingPayment({ ...editingPayment, mode: v })} />
            </div>
            <div className="ui-field span-2">
              <label>Reference</label>
              <input value={editingPayment.reference} onChange={(e) => setEditingPayment({ ...editingPayment, reference: e.target.value })} />
            </div>
            <div className="ui-field span-2">
              <label>Notes</label>
              <input value={editingPayment.notes} onChange={(e) => setEditingPayment({ ...editingPayment, notes: e.target.value })} />
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletePaymentTarget)}
        title="Delete / Void Payment"
        message={`Delete payment of ${money(deletePaymentTarget?.amount)} (${deletePaymentTarget ? modeLabel(deletePaymentTarget.mode) : ""})? The balance due will be recalculated.`}
        confirmLabel="Delete"
        danger
        busy={saving}
        onConfirm={confirmDeletePayment}
        onCancel={() => setDeletePaymentTarget(null)}
      />
    </div>
  );
}
