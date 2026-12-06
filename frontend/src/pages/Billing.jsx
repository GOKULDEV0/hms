import { Fragment, useEffect, useState } from "react";
import client from "../api/client";
import StatusBadge from "../components/StatusBadge";
import { money } from "../utils/format";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";

const PAYMENT_MODE_OPTIONS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "upi", label: "UPI" },
  { value: "online", label: "Online / net banking" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "split", label: "Split" },
];

function modeLabel(value) {
  return PAYMENT_MODE_OPTIONS.find((m) => m.value === value)?.label || value;
}

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "due", label: "Due" },
  { value: "partial", label: "Partial" },
  { value: "paid", label: "Paid" },
];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

export default function Billing() {
  const [bills, setBills] = useState([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [expandedBookingId, setExpandedBookingId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [roomService, setRoomService] = useState([]);
  const [editForm, setEditForm] = useState(null);
  const [payForm, setPayForm] = useState({ amount: "", mode: "cash", reference: "" });
  const [error, setError] = useState("");

  async function loadBills() {
    const res = await client.get("/api/bills");
    setBills(res.data);
  }

  useEffect(() => { loadBills(); }, []);

  // Search and status filter run on the loaded bills.
  const query = search.trim().toLowerCase();
  const visibleBills = bills.filter((b) => {
    if (statusFilter !== "all" && b.status !== statusFilter) return false;
    if (!query) return true;
    return [b.booking_code, b.guest_name, b.house_name, b.company_name, b.status]
      .some((v) => String(v ?? "").toLowerCase().includes(query));
  });

  async function openBill(bookingId) {
    if (expandedBookingId === bookingId) {
      setExpandedBookingId(null);
      setDetail(null);
      return;
    }
    const [res, svc] = await Promise.all([
      client.get(`/api/bills/booking/${bookingId}`),
      client.get(`/api/bills/booking/${bookingId}/room-service`),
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
    setExpandedBookingId(bookingId);
    setError("");
  }

  async function saveCharges(bookingId) {
    setError("");
    try {
      const res = await client.put(`/api/bills/booking/${bookingId}`, {
        ...(detail.is_group_bill ? {} : { room_charges: Number(editForm.room_charges) || 0 }),
        extra_charges: Number(editForm.extra_charges) || 0,
        tax_percent: Number(editForm.tax_percent) || 0,
        discount_amount: Number(editForm.discount_amount) || 0,
        advance_paid: Number(editForm.advance_paid) || 0,
        billed_to: editForm.billed_to,
      });
      setDetail(res.data);
      loadBills();
    } catch (err) {
      setError(err.response?.data?.detail || "Could not update bill");
    }
  }

  async function addPayment(bookingId) {
    setError("");
    if (!payForm.amount) return;
    try {
      const res = await client.post(`/api/bills/booking/${bookingId}/payments`, {
        amount: Number(payForm.amount),
        mode: payForm.mode,
        reference: payForm.reference || null,
      });
      setDetail(res.data);
      setPayForm({ amount: "", mode: "cash", reference: "" });
      loadBills();
    } catch (err) {
      setError(err.response?.data?.detail || "Could not add payment");
    }
  }

  function printInvoice(row, bill) {
    const nights = Math.max(1, Math.round((new Date(row.check_out_date) - new Date(row.check_in_date)) / 86400000));
    const roomRate = nights ? bill.room_charges / nights : bill.room_charges;
    const billedTo = bill.billed_to === "company" ? `Company: ${bill.company_name || "-"}` : row.guest_name;
    const payments = bill.payments.map((p) =>
      `<tr><td>${escapeHtml(new Date(p.paid_at).toLocaleDateString("en-IN"))}</td>` +
      `<td>${escapeHtml(modeLabel(p.mode))}</td><td>${escapeHtml(p.reference || "-")}</td>` +
      `<td class="num">${money(p.amount)}</td></tr>`
    ).join("") || `<tr><td colspan="4">No payments yet</td></tr>`;
    const html = `<!DOCTYPE html><html><head><title>Invoice ${escapeHtml(row.booking_code)}</title>
<style>
body{font-family:Arial,sans-serif;color:#111827;margin:32px;font-size:14px}
h1{font-size:22px;margin:0} .muted{color:#6b7280;font-size:12px}
.head{display:flex;justify-content:space-between;border-bottom:1px solid #e5e7eb;padding-bottom:14px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0}
table{width:100%;border-collapse:collapse;margin-top:8px}
th,td{padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:left}
th{color:#6b7280;font-weight:600;font-size:12px}
.num{text-align:right} .total td{font-weight:700;border-top:2px solid #111827}
.foot{margin-top:24px;color:#6b7280;font-size:12px}
</style></head><body>
<div class="head"><div><h1>${escapeHtml(row.house_name)}</h1><div class="muted">Guest invoice</div></div>
<div style="text-align:right"><strong>Invoice</strong><div class="muted">${escapeHtml(row.booking_code)}</div>
<div class="muted">Issued ${escapeHtml(new Date().toLocaleDateString("en-IN"))}</div></div></div>
<div class="grid">
  <div><div class="muted">Billed to</div><div>${escapeHtml(billedTo)}</div></div>
  <div><div class="muted">Stay</div><div>${escapeHtml(row.check_in_date)} to ${escapeHtml(row.check_out_date)} (${nights} night${nights > 1 ? "s" : ""})</div></div>
</div>
<table>
  <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
  <tbody>
    <tr><td>Room charge</td><td class="num">${nights} night${nights > 1 ? "s" : ""}</td><td class="num">${money(roomRate)}</td><td class="num">${money(bill.room_charges)}</td></tr>
    <tr><td>Extra charges</td><td class="num">-</td><td class="num">-</td><td class="num">${money(bill.extra_charges)}</td></tr>
    <tr><td>Room service (restaurant)</td><td class="num">-</td><td class="num">-</td><td class="num">${money(bill.restaurant_charges)}</td></tr>
    <tr><td>Tax (${bill.tax_percent}%)</td><td class="num"></td><td class="num"></td><td class="num">${money(bill.tax_amount)}</td></tr>
    <tr><td>Discount</td><td class="num"></td><td class="num"></td><td class="num">- ${money(bill.discount_amount)}</td></tr>
    <tr class="total"><td>Total</td><td></td><td></td><td class="num">${money(bill.total_amount)}</td></tr>
  </tbody>
</table>
<h3 style="margin:20px 0 4px;font-size:14px">Payments</h3>
<table>
  <thead><tr><th>Date</th><th>Mode</th><th>Reference</th><th class="num">Amount</th></tr></thead>
  <tbody>${payments}</tbody>
</table>
<table style="margin-top:12px">
  <tbody>
    <tr><td>Advance paid</td><td class="num">${money(bill.advance_paid)}</td></tr>
    <tr class="total"><td>Balance due</td><td class="num">${money(bill.balance_due)}</td></tr>
  </tbody>
</table>
<div class="foot">Thank you for staying with us.</div>
</body></html>`;
    const w = window.open("", "_blank", "width=800,height=900");
    if (!w) {
      setError("Allow pop-ups to print the invoice");
      return;
    }
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
  }

  return (
    <div>
      <PageTitle title="Billing & Invoicing" />

      <div className="bill-toolbar">
        <input className="bill-search" placeholder="Search code, guest, house, company or status..."
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <CustomDropdown value={statusFilter} allowCustom={false} options={STATUS_FILTER_OPTIONS}
          onChange={(v) => setStatusFilter(v)} />
      </div>

      <section className="card">
        <div className="scroll-card-body">
        <table className="simple-table">
          <thead>
            <tr>
              <th>Code</th><th>Guest</th><th>House</th><th>Check-in</th><th>Check-out</th>
              <th>Total</th><th>Balance Due</th><th>Status</th><th>Billed To</th><th></th>
            </tr>
          </thead>
          <tbody>
            {visibleBills.map((b) => (
              <Fragment key={b.bill_id}>
                <tr key={b.bill_id}>
                  <td>{b.booking_code}</td>
                  <td>{b.guest_name}</td>
                  <td>{b.house_name}</td>
                  <td>{b.check_in_date}</td>
                  <td>{b.check_out_date}</td>
                  <td>{money(b.total_amount)}</td>
                  <td>{money(b.balance_due)}</td>
                  <td><StatusBadge status={b.status} /></td>
                  <td>{b.billed_to === "company" ? `Company: ${b.company_name || "-"}` : "Guest"}</td>
                  <td><button type="button"
                    className={`secondary-btn bill-open-btn${expandedBookingId === b.booking_id ? " is-open" : ""}`}
                    onClick={() => openBill(b.booking_id)}>
                    {expandedBookingId === b.booking_id ? "Close" : "Open"}
                  </button></td>
                </tr>
                {expandedBookingId === b.booking_id && detail && (
                  <tr>
                    <td colSpan={10}>
                      <div className="bill-detail">
                        {error && <div className="error-box">{error}</div>}

                        <div className="bill-header">
                          <div className="bill-header-field">
                            <span className="muted">Bill to</span>
                            <CustomDropdown value={editForm.billed_to} allowCustom={false}
                              options={[
                                { value: "guest", label: "Guest" },
                                { value: "company", label: detail.company_name ? `Company: ${detail.company_name}` : "Company (none on file)" },
                              ]}
                              onChange={(v) => setEditForm({ ...editForm, billed_to: v })} />
                          </div>
                          <span className="muted">Save charges to apply the change</span>
                        </div>

                        <div className="bill-grid">
                          <div>
                            <span className="muted">Room charges</span>
                            {detail.is_group_bill ? (
                              <div className="muted" title="Total of all rooms on this unified bill">
                                {money(detail.room_charges)} (all rooms)
                              </div>
                            ) : (
                              <input type="number" min="0" step="0.01" value={editForm.room_charges}
                                onChange={(e) => setEditForm({ ...editForm, room_charges: e.target.value })} />
                            )}
                          </div>
                          <div>
                            <span className="muted">Extra charges</span>
                            <input type="number" value={editForm.extra_charges}
                              onChange={(e) => setEditForm({ ...editForm, extra_charges: e.target.value })} />
                          </div>
                          <div>
                            <span className="muted">Tax %</span>
                            <input type="number" value={editForm.tax_percent}
                              onChange={(e) => setEditForm({ ...editForm, tax_percent: e.target.value })} />
                          </div>
                          <div>
                            <span className="muted">Discount</span>
                            <input type="number" value={editForm.discount_amount}
                              onChange={(e) => setEditForm({ ...editForm, discount_amount: e.target.value })} />
                          </div>
                          <div>
                            <span className="muted">Advance paid</span>
                            <input type="number" value={editForm.advance_paid}
                              onChange={(e) => setEditForm({ ...editForm, advance_paid: e.target.value })} />
                          </div>
                          <div><button onClick={() => saveCharges(b.booking_id)}>Save charges</button></div>
                        </div>

                        <div className="bill-totals">
                          Room service: {money(detail.restaurant_charges)} &nbsp;|&nbsp;
                          Tax amount: {money(detail.tax_amount)} &nbsp;|&nbsp;
                          Total: <strong>{money(detail.total_amount)}</strong> &nbsp;|&nbsp;
                          Balance due: <strong>{money(detail.balance_due)}</strong> &nbsp;|&nbsp;
                          Status: <StatusBadge status={detail.status} />
                        </div>
                        <div className="bill-payments-head">
                          <h4>Room service orders</h4>
                        </div>
                        <div className="scroll-card-body">
                          <table className="staff-table">
                            <thead>
                              <tr><th>#</th><th>Date &amp; time</th><th>Items</th><th className="num">Amount</th><th>Status</th></tr>
                            </thead>
                            <tbody>
                              {roomService.map((o) => (
                                <tr key={o.id}>
                                  <td>{o.id}</td>
                                  <td>{new Date(o.created_at).toLocaleString()}</td>
                                  <td>{o.items.map((it) => `${it.menu_item_name} x${it.qty}`).join(", ")}</td>
                                  <td className="num">{money(o.total)}</td>
                                  <td><StatusBadge status={o.status} /></td>
                                </tr>
                              ))}
                              {roomService.length === 0 && (
                                <tr><td colSpan={5} className="muted">No room-service orders on this bill.</td></tr>
                              )}
                            </tbody>
                          </table>
                        </div>

                        <div className="bill-payments-head">
                          <h4>Payments</h4>
                          <button type="button" className="secondary-btn" onClick={() => printInvoice(b, detail)}>
                            Print invoice
                          </button>
                        </div>
                        <table className="simple-table">
                          <thead><tr><th>Amount</th><th>Mode</th><th>Transaction no.</th><th>Date</th></tr></thead>
                          <tbody>
                            {detail.payments.map((p) => (
                              <tr key={p.id}>
                                <td>{money(p.amount)}</td>
                                <td>{modeLabel(p.mode)}</td>
                                <td>{p.reference || "-"}</td>
                                <td>{new Date(p.paid_at).toLocaleString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>

                        <div className="bill-pay-row">
                          <input placeholder="Amount" type="number" value={payForm.amount}
                            onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
                          <CustomDropdown value={payForm.mode} allowCustom={false} options={PAYMENT_MODE_OPTIONS}
                            onChange={(v) => setPayForm({ ...payForm, mode: v })} />
                          <input placeholder="Transaction no. (UPI / ref, optional)" value={payForm.reference}
                            onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} />
                          <button onClick={() => addPayment(b.booking_id)}>Add payment</button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {visibleBills.length === 0 && (
              <tr><td colSpan={10} className="muted">No bills match.</td></tr>
            )}
          </tbody>
        </table>
        </div>
      </section>
    </div>
  );
}
