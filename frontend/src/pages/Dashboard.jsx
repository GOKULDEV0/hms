import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import client from "../api/client";
import { money } from "../utils/format";
import PageTitle from "../components/PageTitle";
import { BarChart, LineChart } from "../components/Charts";

const CATEGORY_LABELS = {
  overdue_bill: "Overdue bill",
  warranty_expiring: "Warranty expiring",
  unassigned_maintenance: "Unassigned maintenance",
};

function isoDay(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Last 30 days, ending today.
function defaultRange() {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 29);
  return { from: isoDay(from), to: isoDay(to) };
}

// A headline number. With `to`, the tile is a link to the page it summarises.
function Tile({ value, label, alert, to }) {
  const inner = (
    <>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </>
  );
  if (to) {
    return <Link to={to} className={`stat-tile clickable dash-link${alert ? " alert" : ""}`}>{inner}</Link>;
  }
  return <div className={`stat-tile${alert ? " alert" : ""}`}>{inner}</div>;
}

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [range, setRange] = useState(defaultRange);
  const [occupancy, setOccupancy] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [daily, setDaily] = useState(null);
  const [error, setError] = useState("");

  async function loadSummary() {
    const res = await client.get("/api/reports/dashboard");
    setSummary(res.data);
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
      setError(err.response?.data?.detail || "Could not load the dashboard for this period");
    }
  }

  useEffect(() => { loadSummary(); }, []);
  useEffect(() => { loadRange(); }, [range.from, range.to]);

  if (!summary) {
    return <div><PageTitle title="Dashboard" /><p className="muted">Loading...</p></div>;
  }

  return (
    <div>
      <PageTitle title={`Dashboard · ${summary.date}`}>
        <div className="dash-range">
          <span className="muted">From</span>
          <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          <span className="muted">To</span>
          <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </div>
      </PageTitle>

      {error && <div className="error-box">{error}</div>}

      {summary.needs_attention.length > 0 && (
        <section className="card">
          <h3>Needs attention</h3>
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

      <div className="dash-section-title">Headline numbers</div>
      <div className="stat-grid">
        <Tile value={`${summary.occupied_rooms} / ${summary.total_rooms}`} label="Rooms occupied today" to="/front-desk" />
        <Tile value={occupancy ? `${occupancy.overall_occupancy_pct}%` : "-"} label="Occupancy in range" to="/reports" />
        <Tile value={summary.checkins_today} label="Check-ins today" to="/front-desk" />
        <Tile value={summary.checkouts_today} label="Check-outs today" to="/front-desk" />
        <Tile value={money(summary.revenue_today)} label="Collected today" to="/billing" />
        <Tile value={revenue ? money(revenue.total_revenue) : "-"} label="Billed revenue in range" to="/reports" />
        <Tile value={revenue ? money(revenue.total_payments_received) : "-"} label="Payments received in range" to="/billing" />
        <Tile value={money(summary.pending_dues_total)} label="Pending guest dues" alert={summary.pending_dues_total > 0} to="/billing" />
      </div>

      <div className="report-charts">
        <section className="card">
          <h3>Occupancy by day</h3>
          {daily ? (
            <BarChart
              label="Occupancy by day"
              labels={daily.days.map((d) => d.date)}
              values={daily.days.map((d) => d.occupancy_pct)}
              maxValue={100}
              formatValue={(v) => `${v}%`}
            />
          ) : <p className="muted">Loading...</p>}
        </section>
        <section className="card">
          <h3>Payments received by day</h3>
          {daily ? (
            <LineChart
              label="Payments by day"
              labels={daily.days.map((d) => d.date)}
              values={daily.days.map((d) => d.payments_received)}
              formatValue={(v) => money(v)}
            />
          ) : <p className="muted">Loading...</p>}
        </section>
      </div>

      <div className="dash-section-title">Operations today</div>
      <div className="stat-grid">
        <Tile value={summary.pending_housekeeping} label="Pending housekeeping tasks" alert={summary.pending_housekeeping > 0} to="/housekeeping" />
        <Tile value={summary.pending_maintenance} label="Open maintenance requests" alert={summary.pending_maintenance > 0} to="/maintenance" />
        <Tile value={summary.assets_warranty_expiring} label="Warranties expiring in 30 days" alert={summary.assets_warranty_expiring > 0} to="/maintenance" />
        <Tile value={summary.low_stock_count} label="Low-stock items" alert={summary.low_stock_count > 0} to="/inventory" />
        <Tile value={summary.open_restaurant_orders} label="Open restaurant orders" to="/restaurant" />
        <Tile value={summary.attendance_today.present} label="Present today" to="/staff" />
        <Tile value={summary.attendance_today.absent} label="Absent today" alert={summary.attendance_today.absent > 0} to="/staff" />
        <Tile value={summary.attendance_today.not_marked} label="Attendance not marked" alert={summary.attendance_today.not_marked > 0} to="/staff" />
        <Tile value={money(summary.payroll_pending_month)} label="Payroll pending this month" alert={summary.payroll_pending_month > 0} to="/staff" />
      </div>

      <div className="dash-section-title">Guests &amp; companies</div>
      <div className="stat-grid">
        <Tile value={summary.total_guests} label="Total guests" to="/guests" />
        <Tile value={summary.new_guests_month} label="New guests this month" to="/guests" />
        <Tile value={summary.active_companies} label="Companies on file" to="/companies" />
        <Tile value={money(summary.company_revenue_month)} label="Company-billed revenue (month)" to="/companies" />
      </div>
    </div>
  );
}
