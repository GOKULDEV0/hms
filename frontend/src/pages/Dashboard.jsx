import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  BedDouble,
  Briefcase,
  CalendarArrowDown,
  CalendarArrowUp,
  IndianRupee,
  Package,
  Percent,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Users,
  UtensilsCrossed,
  Wallet,
  Wrench,
} from "lucide-react";
import client from "../api/client";
import { localDateISO, money } from "../utils/format";
import { errorMessage } from "../utils/errors";
import PageTitle from "../components/PageTitle";
import { BarChart, LineChart } from "../components/Charts";

const CATEGORY_LABELS = {
  overdue_bill: "Overdue bill",
  warranty_expiring: "Warranty expiring",
  unassigned_maintenance: "Unassigned maintenance",
};

function presetRange(kind) {
  const to = new Date();
  const from = new Date();
  if (kind === "7d") from.setDate(from.getDate() - 6);
  else if (kind === "mtd") from.setDate(1);
  else from.setDate(from.getDate() - 29);
  return { from: localDateISO(from), to: localDateISO(to) };
}

function Tile({ value, label, alert, to, icon: Icon }) {
  const inner = (
    <>
      <div className="stat-tile-head">
        <div className="stat-label">{label}</div>
        {Icon && (
          <span className="stat-icon" aria-hidden="true">
            <Icon size={16} strokeWidth={2} />
          </span>
        )}
      </div>
      <div className="stat-value">{value}</div>
    </>
  );
  if (to) {
    return <Link to={to} className={`stat-tile clickable dash-link${alert ? " alert" : ""}`}>{inner}</Link>;
  }
  return <div className={`stat-tile${alert ? " alert" : ""}`}>{inner}</div>;
}

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [preset, setPreset] = useState("30d");
  const [range, setRange] = useState(() => presetRange("30d"));
  const [occupancy, setOccupancy] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [daily, setDaily] = useState(null);
  const [error, setError] = useState("");

  async function loadSummary() {
    setSummaryError("");
    try {
      const res = await client.get("/api/reports/dashboard");
      setSummary(res.data);
    } catch (err) {
      setSummaryError(errorMessage(err, "Could not load dashboard summary"));
    }
  }

  async function loadRange() {
    setError("");
    if (range.from > range.to) {
      setError("The From date must be on or before the To date");
      return;
    }
    try {
      const params = { from_date: range.from, to_date: range.to };
      const [occ, rev, day] = await Promise.all([
        client.get("/api/reports/occupancy", { params }),
        client.get("/api/reports/revenue", { params }),
        client.get("/api/reports/daily", { params }),
      ]);
      setOccupancy(occ.data);
      setRevenue(rev.data);
      setDaily(day.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load the dashboard for this period"));
    }
  }

  useEffect(() => { loadSummary(); }, []);
  useEffect(() => { loadRange(); }, [range.from, range.to]);

  function applyPreset(kind) {
    setPreset(kind);
    setRange(presetRange(kind));
  }

  if (summaryError) {
    return (
      <div className="dash-shell">
        <PageTitle title="Dashboard" />
        <div className="card">
          <div className="error-box">{summaryError}</div>
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="dash-shell">
        <PageTitle title="Dashboard" />
        <div className="card"><p className="muted" style={{ margin: 0 }}>Loading dashboard…</p></div>
      </div>
    );
  }

  return (
    <div className="dash-shell">
      <PageTitle title={`Dashboard · ${summary.date}`}>
        <div className="dash-range">
          <div className="tabs" style={{ padding: 3 }}>
            {[["7d", "7D"], ["30d", "30D"], ["mtd", "MTD"]].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`tab-btn${preset === k ? " active" : ""}`}
                style={{ padding: "4px 10px", fontSize: 12 }}
                onClick={() => applyPreset(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <input
            type="date"
            aria-label="From date"
            value={range.from}
            onChange={(e) => { setPreset("custom"); setRange({ ...range, from: e.target.value }); }}
          />
          <span className="muted">to</span>
          <input
            type="date"
            aria-label="To date"
            value={range.to}
            onChange={(e) => { setPreset("custom"); setRange({ ...range, to: e.target.value }); }}
          />
        </div>
      </PageTitle>

      <div className="dash-scroll-card">
        {error && <div className="error-box">{error}</div>}

        <div className="dash-section-title">Snapshot &amp; Revenue</div>
        <div className="stat-grid">
          <Tile icon={BedDouble} value={`${summary.occupied_rooms} / ${summary.total_rooms}`} label="Rooms occupied today" to="/front-desk" />
          <Tile icon={Percent} value={occupancy ? `${occupancy.overall_occupancy_pct}%` : "-"} label="Occupancy in range" to="/reports" />
          <Tile icon={CalendarArrowDown} value={summary.checkins_today} label="Check-ins today" to="/front-desk" />
          <Tile icon={CalendarArrowUp} value={summary.checkouts_today} label="Check-outs today" to="/front-desk" />
          <Tile icon={IndianRupee} value={money(summary.revenue_today)} label="Collected today" to="/billing" />
          <Tile icon={Wallet} value={money(summary.revenue_month)} label="Collected this month" to="/billing" />
          <Tile icon={IndianRupee} value={revenue ? money(revenue.total_revenue) : "-"} label="Billed revenue in range" to="/reports" />
          <Tile icon={AlertTriangle} value={money(summary.pending_dues_total)} label="Pending guest dues" alert={summary.pending_dues_total > 0} to="/billing" />
        </div>

        <div className="report-charts">
          <section className="card" style={{ marginBottom: 0 }}>
            <div className="chart-card-head">
              <h3>Occupancy by day</h3>
              <span className="muted">{occupancy ? `${occupancy.overall_occupancy_pct}% avg` : ""}</span>
            </div>
            {daily ? (
              <BarChart
                label="Occupancy by day"
                labels={daily.days.map((d) => d.date)}
                values={daily.days.map((d) => d.occupancy_pct)}
                maxValue={100}
                formatValue={(v) => `${v}%`}
              />
            ) : <p className="muted">Loading chart…</p>}
          </section>
          <section className="card" style={{ marginBottom: 0 }}>
            <div className="chart-card-head">
              <h3>Payments received by day</h3>
              <span className="muted">{revenue ? money(revenue.total_payments_received) : ""}</span>
            </div>
            {daily ? (
              <LineChart
                label="Payments by day"
                labels={daily.days.map((d) => d.date)}
                values={daily.days.map((d) => d.payments_received)}
                formatValue={(v) => money(v)}
              />
            ) : <p className="muted">Loading chart…</p>}
          </section>
        </div>

        {summary.needs_attention.length > 0 && (
          <section className="card" style={{ marginBottom: 0 }}>
            <h3>Needs attention ({summary.needs_attention.length})</h3>
            <div className="attention-list">
              {summary.needs_attention.map((item, i) => (
                <Link key={i} to={item.link} className="attention-item">
                  <span className={`attention-badge attention-${item.category}`}>
                    {CATEGORY_LABELS[item.category] || item.category}
                  </span>
                  <span className="attention-label">{item.label}</span>
                  <span className="muted">{item.detail}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="dash-section-title">Operations Today</div>
        <div className="stat-grid">
          <Tile icon={Sparkles} value={summary.pending_housekeeping} label="Pending housekeeping" alert={summary.pending_housekeeping > 0} to="/housekeeping" />
          <Tile icon={Wrench} value={summary.pending_maintenance} label="Open maintenance" alert={summary.pending_maintenance > 0} to="/maintenance" />
          <Tile icon={ShieldAlert} value={summary.assets_warranty_expiring} label="Warranties expiring (30d)" alert={summary.assets_warranty_expiring > 0} to="/maintenance" />
          <Tile icon={Package} value={summary.low_stock_count} label="Low-stock items" alert={summary.low_stock_count > 0} to="/inventory" />
          <Tile icon={UtensilsCrossed} value={summary.open_restaurant_orders} label="Open kitchen orders" to="/restaurant" />
          <Tile icon={UserCheck} value={summary.attendance_today.present} label="Staff present today" to="/staff" />
          <Tile icon={AlertTriangle} value={summary.attendance_today.absent} label="Staff absent today" alert={summary.attendance_today.absent > 0} to="/staff" />
          <Tile icon={Wallet} value={money(summary.payroll_pending_month)} label="Payroll pending (month)" alert={summary.payroll_pending_month > 0} to="/staff" />
        </div>

        <div className="dash-section-title">Guests &amp; Corporate</div>
        <div className="stat-grid">
          <Tile icon={Users} value={summary.total_guests} label="Total guests" to="/guests" />
          <Tile icon={Users} value={summary.new_guests_month} label="New guests this month" to="/guests" />
          <Tile icon={Briefcase} value={summary.active_companies} label="Companies on file" to="/companies" />
          <Tile icon={IndianRupee} value={money(summary.company_revenue_month)} label="Company revenue (month)" to="/companies" />
        </div>
      </div>
    </div>
  );
}
