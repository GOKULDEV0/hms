import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import api from "../api/client";
import PageTitle from "../components/PageTitle";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { errorMessage } from "../utils/errors";

export default function Settings() {
  const [form, setForm] = useState({
    hotel_name: "",
    address: "",
    phone: "",
    email: "",
    gstin: "",
    currency_symbol: "₹",
    timezone: "Asia/Kolkata",
    workday_hours: "8",
    day_cutoff_time: "12:00",
    auto_assign_time: "09:00",
    default_checklist_text: "",
    invoice_footer: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/api/settings")
      .then((res) => {
        const d = res.data;
        setForm({
          hotel_name: d.hotel_name || "",
          address: d.address || "",
          phone: d.phone || "",
          email: d.email || "",
          gstin: d.gstin || "",
          currency_symbol: d.currency_symbol || "₹",
          timezone: d.timezone || "Asia/Kolkata",
          workday_hours: String(d.workday_hours ?? 8),
          day_cutoff_time: d.day_cutoff_time || "12:00",
          auto_assign_time: d.auto_assign_time || "09:00",
          default_checklist_text: (d.default_checklist || []).join("\n"),
          invoice_footer: d.invoice_footer || "",
        });
      })
      .catch((err) => setError(errorMessage(err, "Could not load settings")))
      .finally(() => setLoading(false));
  }, []);

  async function save(e) {
    e.preventDefault();
    setError("");
    const hours = Number(form.workday_hours);
    if (!form.hotel_name.trim()) {
      setError("Hotel name is required.");
      return;
    }
    if (!hours || hours <= 0 || hours > 24) {
      setError("Workday hours must be between 0.5 and 24.");
      return;
    }
    setSaving(true);
    try {
      await api.put("/api/settings", {
        hotel_name: form.hotel_name.trim(),
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        gstin: form.gstin.trim() || null,
        currency_symbol: form.currency_symbol.trim() || "₹",
        timezone: form.timezone.trim() || "Asia/Kolkata",
        workday_hours: hours,
        day_cutoff_time: form.day_cutoff_time || "12:00",
        auto_assign_time: form.auto_assign_time || "09:00",
        default_checklist: form.default_checklist_text
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        invoice_footer: form.invoice_footer.trim() || null,
      });
      toastSuccess("Settings saved");
    } catch (err) {
      const msg = errorMessage(err, "Could not save settings");
      setError(msg);
      toastError(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ui-page">
      <PageTitle
        title="Hotel Settings"
        subtitle="Property profile, invoice header, payroll defaults, and housekeeping checklist."
      />
      <div className="ui-card" style={{ padding: 20, maxWidth: 760, overflowY: "auto" }}>
        {loading ? (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Loading settings…</div>
        ) : (
          <form onSubmit={save} className="ui-form-grid">
            {error && <div className="error-box full">{error}</div>}
            <div className="ui-field full">
              <label>Hotel / Property Name</label>
              <input value={form.hotel_name} onChange={(e) => setForm((f) => ({ ...f, hotel_name: e.target.value }))} required />
            </div>
            <div className="ui-field">
              <label>Phone</label>
              <input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
            </div>
            <div className="ui-field">
              <label>Email</label>
              <input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
            </div>
            <div className="ui-field full">
              <label>Address</label>
              <textarea rows={2} value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
            </div>
            <div className="ui-field">
              <label>GSTIN / Tax ID</label>
              <input value={form.gstin} onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value }))} placeholder="Optional" />
            </div>
            <div className="ui-field">
              <label>Currency Symbol</label>
              <input value={form.currency_symbol} onChange={(e) => setForm((f) => ({ ...f, currency_symbol: e.target.value }))} />
            </div>
            <div className="ui-field">
              <label>Timezone</label>
              <input value={form.timezone} onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))} placeholder="Asia/Kolkata" />
            </div>
            <div className="ui-field">
              <label>Standard Workday Hours (for hourly payroll)</label>
              <input type="number" step="0.5" min="0.5" max="24" value={form.workday_hours} onChange={(e) => setForm((f) => ({ ...f, workday_hours: e.target.value }))} />
            </div>
            <div className="ui-field">
              <label>Hotel Day Cutoff Time (system-wide)</label>
              <input type="time" value={form.day_cutoff_time} onChange={(e) => setForm((f) => ({ ...f, day_cutoff_time: e.target.value }))} />
              <span className="muted" style={{ fontSize: 11.5 }}>Defines when a new hotel business day begins across the app (default 12:00 noon).</span>
            </div>
            <div className="ui-field">
              <label>Housekeeping Auto-Assign Time</label>
              <input type="time" value={form.auto_assign_time} onChange={(e) => setForm((f) => ({ ...f, auto_assign_time: e.target.value }))} />
              <span className="muted" style={{ fontSize: 11.5 }}>Daily time when open work orders split equally across Housekeeping Duty staff (default 09:00 AM).</span>
            </div>
            <div className="ui-field full">
              <label>Default Housekeeping Checklist (one item per line)</label>
              <textarea rows={4} value={form.default_checklist_text} onChange={(e) => setForm((f) => ({ ...f, default_checklist_text: e.target.value }))} />
            </div>
            <div className="ui-field full">
              <label>Invoice Footer Note</label>
              <input value={form.invoice_footer} onChange={(e) => setForm((f) => ({ ...f, invoice_footer: e.target.value }))} placeholder="Thank you for staying with us!" />
            </div>
            <div className="full" style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
              <button type="submit" className="btn-primary" disabled={saving}>
                <Save size={15} /> {saving ? "Saving…" : "Save Settings"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
