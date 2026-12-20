import { useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  Clock,
  ClipboardCheck,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  X,
} from "lucide-react";
import api from "../api/client";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";
import { toastError, toastSuccess } from "../components/ErrorToast";
import { errorMessage } from "../utils/errors";

const DEFAULT_CHECKLIST = ["Bedsheet changed", "Bathroom cleaned", "Amenities refilled"];

const CURRENCY_OPTIONS = ["₹", "$", "€", "£", "AED", "SGD"];

const TIMEZONE_OPTIONS = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "UTC",
];

const CUTOFF_PRESETS = [
  { value: "12:00", label: "12:00 PM (Noon)" },
  { value: "06:00", label: "06:00 AM" },
  { value: "00:00", label: "12:00 AM (Midnight)" },
];

const ASSIGN_PRESETS = [
  { value: "08:00", label: "08:00 AM" },
  { value: "09:00", label: "09:00 AM" },
  { value: "10:00", label: "10:00 AM" },
];

function format12h(hhmm) {
  if (!hhmm || !hhmm.includes(":")) return hhmm || "";
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function cutoffWindowLabel(hhmm) {
  if (!hhmm || !hhmm.includes(":")) return "";
  const [hStr, mStr] = hhmm.split(":");
  let totalMin = (Number(hStr) * 60 + Number(mStr) - 1 + 1440) % 1440;
  const endH = String(Math.floor(totalMin / 60)).padStart(2, "0");
  const endM = String(totalMin % 60).padStart(2, "0");
  return `${format12h(hhmm)} → ${format12h(`${endH}:${endM}`)} next day`;
}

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
    last_auto_assign_date: null,
    default_checklist: DEFAULT_CHECKLIST,
    invoice_footer: "",
  });
  const [newCheckItem, setNewCheckItem] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");

  function update(patch) {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  }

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
          last_auto_assign_date: d.last_auto_assign_date || null,
          default_checklist: Array.isArray(d.default_checklist) && d.default_checklist.length > 0
            ? d.default_checklist
            : DEFAULT_CHECKLIST,
          invoice_footer: d.invoice_footer || "",
        });
        setDirty(false);
      })
      .catch((err) => setError(errorMessage(err, "Could not load settings")))
      .finally(() => setLoading(false));
  }, []);

  function addChecklistItem() {
    const label = newCheckItem.trim();
    if (!label) return;
    if (form.default_checklist.some((x) => x.toLowerCase() === label.toLowerCase())) {
      setNewCheckItem("");
      return;
    }
    update({ default_checklist: [...form.default_checklist, label] });
    setNewCheckItem("");
  }

  function removeChecklistItem(idx) {
    update({ default_checklist: form.default_checklist.filter((_, i) => i !== idx) });
  }

  async function save(e) {
    e?.preventDefault();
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
      const res = await api.put("/api/settings", {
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
        default_checklist: form.default_checklist.length > 0 ? form.default_checklist : DEFAULT_CHECKLIST,
        invoice_footer: form.invoice_footer.trim() || null,
      });
      setForm((f) => ({
        ...f,
        last_auto_assign_date: res.data.last_auto_assign_date || f.last_auto_assign_date,
        default_checklist: res.data.default_checklist || f.default_checklist,
      }));
      setDirty(false);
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
    <div>
      <PageTitle title="Settings">
        {dirty && (
          <span className="status-badge status-pending" style={{ fontSize: 11.5 }}>
            Unsaved changes
          </span>
        )}
        <button type="submit" form="hms-settings-form" disabled={loading || saving}>
          <Save size={15} /> {saving ? "Saving…" : "Save Settings"}
        </button>
      </PageTitle>

      {error && <div className="error-box">{error}</div>}

      {loading ? (
        <div className="settings-card">
          <p className="muted" style={{ margin: 0 }}>Loading settings…</p>
        </div>
      ) : (
        <form id="hms-settings-form" onSubmit={save} className="settings-grid">
          {/* Card 1: Property Profile */}
          <section className="settings-card">
            <div className="settings-card-head">
              <div className="settings-card-title">
                <span className="settings-card-icon"><Building2 size={16} /></span>
                <div>
                  <h3>Property Profile</h3>
                  <div className="settings-card-sub">Displayed on invoices, payslips, and reports.</div>
                </div>
              </div>
            </div>

            <div className="ui-form-grid">
              <div className="ui-field span-2">
                <label>Hotel / Property Name *</label>
                <input
                  value={form.hotel_name}
                  placeholder="e.g. Rockfort Hotel"
                  onChange={(e) => update({ hotel_name: e.target.value })}
                  required
                />
              </div>
              <div className="ui-field">
                <label>Phone</label>
                <input
                  value={form.phone}
                  placeholder="+91 98765 43210"
                  onChange={(e) => update({ phone: e.target.value })}
                />
              </div>
              <div className="ui-field">
                <label>Email</label>
                <input
                  type="email"
                  value={form.email}
                  placeholder="reception@hotel.com"
                  onChange={(e) => update({ email: e.target.value })}
                />
              </div>
              <div className="ui-field span-2">
                <label>Address</label>
                <textarea
                  rows={2}
                  value={form.address}
                  placeholder="Street, city, state, PIN code"
                  onChange={(e) => update({ address: e.target.value })}
                />
              </div>
              <div className="ui-field">
                <label>GSTIN / Tax ID</label>
                <input
                  value={form.gstin}
                  placeholder="Optional"
                  onChange={(e) => update({ gstin: e.target.value })}
                />
              </div>
              <div className="ui-field">
                <label>Currency Symbol</label>
                <CustomDropdown
                  allowCustom
                  value={form.currency_symbol}
                  options={CURRENCY_OPTIONS}
                  onChange={(v) => update({ currency_symbol: v || "₹" })}
                />
              </div>
            </div>
          </section>

          {/* Card 2: Business Day & Operations */}
          <section className="settings-card">
            <div className="settings-card-head">
              <div className="settings-card-title">
                <span className="settings-card-icon"><Clock size={16} /></span>
                <div>
                  <h3>Business Day &amp; Automation</h3>
                  <div className="settings-card-sub">Controls system day rollover, auto-assign schedule, and payroll.</div>
                </div>
              </div>
            </div>

            <div className="settings-info-banner">
              <span>Current hotel day window</span>
              <strong>{cutoffWindowLabel(form.day_cutoff_time)}</strong>
            </div>

            <div className="ui-form-grid">
              <div className="ui-field span-2">
                <label>Hotel Day Cutoff Time (system-wide)</label>
                <input
                  type="time"
                  value={form.day_cutoff_time}
                  onChange={(e) => update({ day_cutoff_time: e.target.value })}
                />
                <div className="settings-preset-row">
                  {CUTOFF_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      className={`settings-preset-chip${form.day_cutoff_time === p.value ? " active" : ""}`}
                      onClick={() => update({ day_cutoff_time: p.value })}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <span className="muted" style={{ fontSize: 11.5 }}>
                  Defines when a new hotel business day begins across bookings, reports, and daily tracking.
                </span>
              </div>

              <div className="ui-field span-2">
                <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>Housekeeping Auto-Assign Time</span>
                  {form.last_auto_assign_date && (
                    <span className="muted" style={{ fontSize: 11, fontWeight: 500 }}>
                      Last auto-run: {form.last_auto_assign_date}
                    </span>
                  )}
                </label>
                <input
                  type="time"
                  value={form.auto_assign_time}
                  onChange={(e) => update({ auto_assign_time: e.target.value })}
                />
                <div className="settings-preset-row">
                  {ASSIGN_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      className={`settings-preset-chip${form.auto_assign_time === p.value ? " active" : ""}`}
                      onClick={() => update({ auto_assign_time: p.value })}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <span className="muted" style={{ fontSize: 11.5 }}>
                  Open cleaning work &amp; daily services split equally across active staff marked Housekeeping Duty.
                </span>
              </div>

              <div className="ui-field">
                <label>Timezone</label>
                <CustomDropdown
                  allowCustom
                  value={form.timezone}
                  options={TIMEZONE_OPTIONS}
                  onChange={(v) => update({ timezone: v || "Asia/Kolkata" })}
                />
              </div>
              <div className="ui-field">
                <label>Standard Workday Hours</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="24"
                  value={form.workday_hours}
                  onChange={(e) => update({ workday_hours: e.target.value })}
                />
                <span className="muted" style={{ fontSize: 11.5 }}>Used for hourly payroll calculations.</span>
              </div>
            </div>
          </section>

          {/* Card 3: Default Housekeeping Checklist */}
          <section className="settings-card">
            <div className="settings-card-head">
              <div className="settings-card-title">
                <span className="settings-card-icon"><ClipboardCheck size={16} /></span>
                <div>
                  <h3>Default Housekeeping Checklist</h3>
                  <div className="settings-card-sub">Automatically attached to every newly created cleaning task.</div>
                </div>
              </div>
              <button
                type="button"
                className="link-btn"
                style={{ fontSize: 12 }}
                onClick={() => update({ default_checklist: DEFAULT_CHECKLIST })}
                title="Reset to default items"
              >
                <RotateCcw size={12} /> Reset
              </button>
            </div>

            <div className="settings-checklist">
              {form.default_checklist.map((item, idx) => (
                <div key={`${item}-${idx}`} className="settings-checklist-item">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <CheckCircle2 size={15} style={{ color: "var(--brand)", flexShrink: 0 }} />
                    <span>{item}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${item}`}
                    onClick={() => removeChecklistItem(idx)}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              {form.default_checklist.length === 0 && (
                <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                  No checklist items yet. Add one below (defaults apply if left empty).
                </p>
              )}
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <input
                style={{ flex: 1 }}
                placeholder="Add checklist item (e.g. Towels replaced)…"
                value={newCheckItem}
                onChange={(e) => setNewCheckItem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addChecklistItem();
                  }
                }}
              />
              <button type="button" className="ui-btn-ghost" onClick={addChecklistItem} disabled={!newCheckItem.trim()}>
                <Plus size={14} /> Add
              </button>
            </div>
          </section>

          {/* Card 4: Invoice Footer & Live Preview */}
          <section className="settings-card">
            <div className="settings-card-head">
              <div className="settings-card-title">
                <span className="settings-card-icon"><Receipt size={16} /></span>
                <div>
                  <h3>Invoice Header &amp; Footer Preview</h3>
                  <div className="settings-card-sub">Live preview of how your printed guest bill looks.</div>
                </div>
              </div>
            </div>

            <div className="ui-field">
              <label>Invoice Footer Note</label>
              <input
                value={form.invoice_footer}
                placeholder="Thank you for staying with us!"
                onChange={(e) => update({ invoice_footer: e.target.value })}
              />
            </div>

            <div className="settings-invoice-preview" aria-label="Invoice preview">
              <div className="settings-invoice-preview-name">
                {form.hotel_name || "Your Hotel Name"}
              </div>
              {form.address && (
                <div className="muted" style={{ fontSize: 12.5, whiteSpace: "pre-line" }}>
                  {form.address}
                </div>
              )}
              {(form.phone || form.email) && (
                <div className="muted" style={{ fontSize: 12 }}>
                  {[form.phone, form.email].filter(Boolean).join(" · ")}
                </div>
              )}
              {form.gstin && (
                <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                  GSTIN: {form.gstin}
                </div>
              )}
              <div className="settings-invoice-preview-foot">
                {form.invoice_footer || "Thank you for staying with us!"}
              </div>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
