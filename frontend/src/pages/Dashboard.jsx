import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  BedDouble,
  CalendarArrowDown,
  CheckCircle2,
  IndianRupee,
  Package,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UtensilsCrossed,
  Wallet,
  Wrench,
} from "lucide-react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import { localDateISO, money } from "../utils/format";
import { errorMessage } from "../utils/errors";
import PageTitle from "../components/PageTitle";
import StatusBadge from "../components/StatusBadge";
import EmptyState from "../components/EmptyState";
import { BarChart, LineChart } from "../components/Charts";

const CATEGORY_LABELS = {
  overdue_bill: "Overdue bill",
  warranty_expiring: "Warranty",
  unassigned_maintenance: "Unassigned",
};

function presetRange(kind) {
  const to = new Date();
  const from = new Date();
  if (kind === "7d") from.setDate(from.getDate() - 6);
  else if (kind === "mtd") from.setDate(1);
  else from.setDate(from.getDate() - 29);
  return { from: localDateISO(from), to: localDateISO(to) };
}

function initialsOf(name) {
  return (name || "G").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

export default function Dashboard() {
  const { user } = useAuth();
  const canSeeFinance = ["admin", "manager"].includes(user?.role);
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [preset, setPreset] = useState("14d");
  const [range, setRange] = useState(() => {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - 13);
    return { from: localDateISO(from), to: localDateISO(to) };
  });
  const [occupancy, setOccupancy] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [daily, setDaily] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [bills, setBills] = useState([]);
  const [feedTab, setFeedTab] = useState("stays"); // stays | alerts | dues
  const [error, setError] = useState("");

  async function loadCore() {
    setSummaryError("");
    try {
      const [sumRes, bkRes, billRes] = await Promise.all([
        client.get("/api/reports/dashboard"),
        client.get("/api/bookings"),
        client.get("/api/bills"),
      ]);
      setSummary(sumRes.data);
      setBookings(bkRes.data || []);
      setBills(billRes.data || []);
    } catch (err) {
      setSummaryError(errorMessage(err, "Could not load dashboard"));
    }
  }

  async function loadRange() {
    setError("");
    if (range.from > range.to) {
      setError("'From' date must be on or before 'To' date");
      return;
    }
    try {
      const params = { from_date: range.from, to_date: range.to };
      const reqs = [
        client.get("/api/reports/occupancy", { params }),
        client.get("/api/reports/daily", { params }),
      ];
      if (canSeeFinance) reqs.push(client.get("/api/reports/revenue", { params }));
      const results = await Promise.all(reqs);
      setOccupancy(results[0].data);
      setDaily(results[1].data);
      setRevenue(canSeeFinance ? results[2].data : null);
    } catch (err) {
      setError(errorMessage(err, "Could not load trends for this period"));
    }
  }

  useEffect(() => { loadCore(); }, []);
  useEffect(() => { loadRange(); }, [range.from, range.to]);

  function applyPreset(kind) {
    setPreset(kind);
    if (kind === "14d") {
      const to = new Date();
      const from = new Date();
      from.setDate(from.getDate() - 13);
      setRange({ from: localDateISO(from), to: localDateISO(to) });
    } else {
      setRange(presetRange(kind));
    }
  }

  const liveStays = useMemo(() => {
    if (!summary) return [];
    const today = summary.date;
    return bookings
      .filter((b) =>
        b.status === "checked_in" ||
        (b.status === "booked" && b.check_in_date <= today) ||
        (b.status === "booked" && b.check_out_date >= today)
      )
      .sort((a, b) => {
        const score = (x) => (x.check_out_date === today && x.status === "checked_in" ? 0 : x.check_in_date === today ? 1 : x.status === "checked_in" ? 2 : 3);
        return score(a) - score(b);
      })
      .slice(0, 25);
  }, [bookings, summary]);

  const dueFolios = useMemo(
    () => bills.filter((b) => b.balance_due > 0 && b.status !== "paid").sort((a, b) => b.balance_due - a.balance_due),
    [bills]
  );

  if (summaryError) {
    return (
      <div className="cmd-dash">
        <PageTitle title="Dashboard" />
        <div className="error-box">{summaryError}</div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="cmd-dash">
        <PageTitle title="Dashboard" />
        <div className="ui-card" style={{ padding: 24 }}><p className="muted" style={{ margin: 0 }}>Loading live property data…</p></div>
      </div>
    );
  }

  const occPctToday = summary.total_rooms > 0 ? Math.round((summary.occupied_rooms / summary.total_rooms) * 100) : 0;
  const totalStaff =
    summary.attendance_today.present +
    summary.attendance_today.absent +
    summary.attendance_today.half_day +
    summary.attendance_today.hourly +
    summary.attendance_today.not_marked;

  return (
    <div className="cmd-dash">
      <PageTitle title="Dashboard">
        <div className="dash-range">
          <div className="ui-chips">
            {[["7d", "7D"], ["14d", "14D"], ["30d", "30D"], ["mtd", "MTD"]].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`ui-chip${preset === k ? " active" : ""}`}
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

      {error && <div className="error-box" style={{ flexShrink: 0 }}>{error}</div>}

      {/* Row 1: 4 Hero Executive KPI Cards directly on canvas (no outer wrapper!) */}
      <div className="cmd-kpi-row">
        <Link to="/front-desk" className="cmd-kpi">
          <div className="cmd-kpi-top">
            <span className="cmd-kpi-label">Occupancy Today</span>
            <span className="ui-kpi-icon"><BedDouble size={16} /></span>
          </div>
          <div className="cmd-kpi-val">{summary.occupied_rooms} / {summary.total_rooms}</div>
          <div className="cmd-progress"><span style={{ width: `${occPctToday}%` }} /></div>
          <div className="cmd-kpi-sub">
            <span>{occPctToday}% filled today</span>
            <span>{occupancy ? `${occupancy.overall_occupancy_pct}% avg` : "—"}</span>
          </div>
        </Link>

        <Link to="/billing" className="cmd-kpi">
          <div className="cmd-kpi-top">
            <span className="cmd-kpi-label">Collected Today</span>
            <span className="ui-kpi-icon"><IndianRupee size={16} /></span>
          </div>
          <div className="cmd-kpi-val">{money(summary.revenue_today)}</div>
          <div className="cmd-kpi-sub">
            <span>This month: <strong>{money(summary.revenue_month)}</strong></span>
          </div>
        </Link>

        <Link to="/front-desk" className="cmd-kpi">
          <div className="cmd-kpi-top">
            <span className="cmd-kpi-label">Today&apos;s Movement</span>
            <span className="ui-kpi-icon"><CalendarArrowDown size={16} /></span>
          </div>
          <div className="cmd-kpi-val">{summary.checkins_today} in · {summary.checkouts_today} out</div>
          <div className="cmd-kpi-sub">
            <span>{liveStays.filter((b) => b.status === "checked_in").length} currently in-house</span>
          </div>
        </Link>

        <Link to="/billing" className={`cmd-kpi${summary.pending_dues_total > 0 ? " alert" : ""}`}>
          <div className="cmd-kpi-top">
            <span className="cmd-kpi-label">Pending Guest Dues</span>
            <span className="ui-kpi-icon"><AlertTriangle size={16} /></span>
          </div>
          <div className="cmd-kpi-val">{money(summary.pending_dues_total)}</div>
          <div className="cmd-kpi-sub">
            <span>{dueFolios.length} unsettled folio{dueFolios.length === 1 ? "" : "s"}</span>
            <span>Billed: {revenue ? money(revenue.total_revenue) : "—"}</span>
          </div>
        </Link>
      </div>

      {/* Row 2: 2-Column Command Center (Charts + Ops left, Scrollable Live Feed right) */}
      <div className="cmd-main-grid">
        <div className="cmd-left-col">
          {/* 2 Side-by-Side Live Chart Cards */}
          <div className="cmd-chart-grid">
            <section className="ui-card" style={{ padding: 16 }}>
              <div className="chart-card-head">
                <h3>Occupancy Trend</h3>
                <span className="muted" style={{ fontWeight: 600 }}>{occupancy ? `${occupancy.overall_occupancy_pct}% avg` : ""}</span>
              </div>
              <div style={{ flex: 1, minHeight: 180 }}>
                {daily ? (
                  <BarChart
                    label="Occupancy by day"
                    labels={daily.days.map((d) => d.date)}
                    values={daily.days.map((d) => d.occupancy_pct)}
                    maxValue={100}
                    formatValue={(v) => `${v}%`}
                  />
                ) : <p className="muted">Loading chart…</p>}
              </div>
            </section>

            <section className="ui-card" style={{ padding: 16 }}>
              <div className="chart-card-head">
                <h3>Payments Received</h3>
                <span className="muted" style={{ fontWeight: 600 }}>{revenue ? money(revenue.total_payments_received) : ""}</span>
              </div>
              <div style={{ flex: 1, minHeight: 180 }}>
                {daily ? (
                  <LineChart
                    label="Payments received by day"
                    labels={daily.days.map((d) => d.date)}
                    values={daily.days.map((d) => d.payments_received)}
                    formatValue={(v) => money(v)}
                  />
                ) : <p className="muted">Loading chart…</p>}
              </div>
            </section>
          </div>

          {/* Compact Live Operations Health Strip */}
          <div className="cmd-ops-strip">
            <Link to="/housekeeping" className={`cmd-ops-tile${summary.pending_housekeeping > 0 ? " alert" : ""}`}>
              <span className="cmd-ops-tile-icon"><Sparkles size={15} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="cmd-ops-val">{summary.pending_housekeeping}</div>
                <div className="cmd-ops-lbl">Housekeeping</div>
              </div>
            </Link>
            <Link to="/maintenance" className={`cmd-ops-tile${summary.pending_maintenance > 0 ? " alert" : ""}`}>
              <span className="cmd-ops-tile-icon"><Wrench size={15} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="cmd-ops-val">{summary.pending_maintenance}</div>
                <div className="cmd-ops-lbl">Maintenance</div>
              </div>
            </Link>
            <Link to="/inventory" className={`cmd-ops-tile${summary.low_stock_count > 0 ? " alert" : ""}`}>
              <span className="cmd-ops-tile-icon"><Package size={15} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="cmd-ops-val">{summary.low_stock_count}</div>
                <div className="cmd-ops-lbl">Low Stock</div>
              </div>
            </Link>
            <Link to="/restaurant" className="cmd-ops-tile">
              <span className="cmd-ops-tile-icon"><UtensilsCrossed size={15} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="cmd-ops-val">{summary.open_restaurant_orders}</div>
                <div className="cmd-ops-lbl">Open Kitchen</div>
              </div>
            </Link>
            <Link to="/maintenance" className={`cmd-ops-tile${summary.assets_warranty_expiring > 0 ? " alert" : ""}`}>
              <span className="cmd-ops-tile-icon"><ShieldAlert size={15} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="cmd-ops-val">{summary.assets_warranty_expiring}</div>
                <div className="cmd-ops-lbl">Warranties (30d)</div>
              </div>
            </Link>
            <Link to="/staff" className="cmd-ops-tile">
              <span className="cmd-ops-tile-icon"><UserCheck size={15} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="cmd-ops-val">{summary.attendance_today.present}/{totalStaff}</div>
                <div className="cmd-ops-lbl">Staff Present</div>
              </div>
            </Link>
            <Link to="/staff" className={`cmd-ops-tile${summary.attendance_today.absent > 0 ? " alert" : ""}`}>
              <span className="cmd-ops-tile-icon"><AlertTriangle size={15} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="cmd-ops-val">{summary.attendance_today.absent}</div>
                <div className="cmd-ops-lbl">Staff Absent</div>
              </div>
            </Link>
            <Link to="/staff" className={`cmd-ops-tile${summary.payroll_pending_month > 0 ? " alert" : ""}`}>
              <span className="cmd-ops-tile-icon"><Wallet size={15} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="cmd-ops-val" style={{ fontSize: 13.5 }}>{money(summary.payroll_pending_month)}</div>
                <div className="cmd-ops-lbl">Payroll Pending</div>
              </div>
            </Link>
          </div>

          {/* Guests & Corporate Footer Bar */}
          <div className="cmd-corp-bar">
            <Link to="/guests" className="cmd-corp-item">
              <span className="cmd-corp-lbl">Total Guests</span>
              <span className="cmd-corp-val">{summary.total_guests}</span>
            </Link>
            <Link to="/guests" className="cmd-corp-item">
              <span className="cmd-corp-lbl">New This Month</span>
              <span className="cmd-corp-val">+{summary.new_guests_month}</span>
            </Link>
            <Link to="/companies" className="cmd-corp-item">
              <span className="cmd-corp-lbl">Companies</span>
              <span className="cmd-corp-val">{summary.active_companies}</span>
            </Link>
            <Link to="/companies" className="cmd-corp-item">
              <span className="cmd-corp-lbl">Corporate Revenue (Mo)</span>
              <span className="cmd-corp-val">{money(summary.company_revenue_month)}</span>
            </Link>
          </div>
        </div>

        {/* Right Live Feed Card — ONLY this inner list scrolls cleanly */}
        <section className="ui-card" style={{ height: "100%" }}>
          <div className="ui-card-head" style={{ paddingBottom: 10 }}>
            <div className="ui-chips" style={{ width: "100%" }}>
              <button type="button" className={`ui-chip${feedTab === "stays" ? " active" : ""}`} style={{ flex: 1 }} onClick={() => setFeedTab("stays")}>
                Stays ({liveStays.length})
              </button>
              <button type="button" className={`ui-chip${feedTab === "dues" ? " active" : ""}`} style={{ flex: 1 }} onClick={() => setFeedTab("dues")}>
                Dues ({dueFolios.length})
              </button>
              <button type="button" className={`ui-chip${feedTab === "alerts" ? " active" : ""}`} style={{ flex: 1 }} onClick={() => setFeedTab("alerts")}>
                Alerts ({summary.needs_attention.length})
              </button>
            </div>
          </div>

          <div className="ui-card-body">
            {feedTab === "stays" && (
              liveStays.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="Quiet day at front desk" description="No active or upcoming stays found." />
              ) : liveStays.map((b) => (
                <Link key={b.id} to="/front-desk" className="cmd-feed-item">
                  <div className="cmd-feed-main">
                    <span className="ui-avatar">{initialsOf(b.guest_name)}</span>
                    <div className="cmd-feed-text">
                      <span className="cmd-feed-title">{b.guest_name || "Guest"}</span>
                      <span className="cmd-feed-sub">
                        {b.booking_type === "whole_house" ? "Whole house" : (b.room_names?.join(", ") || "—")} · {b.check_in_date} → {b.check_out_date}
                      </span>
                    </div>
                  </div>
                  <div className="cmd-feed-right">
                    <StatusBadge status={b.status} />
                  </div>
                </Link>
              ))
            )}

            {feedTab === "dues" && (
              dueFolios.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="All folios settled" description="No pending guest or company balances right now." />
              ) : dueFolios.map((b) => (
                <Link key={b.bill_id} to="/billing" className="cmd-feed-item">
                  <div className="cmd-feed-main">
                    <span className="ui-avatar" style={{ background: "var(--danger-bg)", color: "var(--danger-solid)" }}>{initialsOf(b.guest_name)}</span>
                    <div className="cmd-feed-text">
                      <span className="cmd-feed-title">{b.guest_name}</span>
                      <span className="cmd-feed-sub">{b.booking_code} · {b.house_name}</span>
                    </div>
                  </div>
                  <div className="cmd-feed-right">
                    <span style={{ fontWeight: 800, fontSize: 13, color: "var(--danger-fg)", fontVariantNumeric: "tabular-nums" }}>{money(b.balance_due)}</span>
                    <span className="muted" style={{ fontSize: 11 }}>{b.billed_to === "company" ? "Company" : "Guest"}</span>
                  </div>
                </Link>
              ))
            )}

            {feedTab === "alerts" && (
              summary.needs_attention.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="All clear" description="No overdue bills, expiring warranties, or unassigned requests." />
              ) : summary.needs_attention.map((item, i) => (
                <Link key={i} to={item.link} className="cmd-feed-item">
                  <div className="cmd-feed-main">
                    <span className={`attention-badge attention-${item.category}`}>
                      {CATEGORY_LABELS[item.category] || item.category}
                    </span>
                    <div className="cmd-feed-text">
                      <span className="cmd-feed-title">{item.label}</span>
                      <span className="cmd-feed-sub">{item.detail}</span>
                    </div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
