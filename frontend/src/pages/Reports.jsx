import { useEffect, useState } from "react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import { money, localDateISO, localMonthISO } from "../utils/format";
import { errorMessage } from "../utils/errors";
import PageTitle from "../components/PageTitle";
import { BarChart, LineChart } from "../components/Charts";

function todayStr() {
  return localDateISO();
}
function monthStr() {
  return localMonthISO();
}
function firstOfMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function round2(n) {
  return Math.round((n || 0) * 100) / 100;
}

export default function Reports() {
  const { user } = useAuth();
  const canSeeFinance = ["admin", "manager"].includes(user?.role);
  const [fromDate, setFromDate] = useState(firstOfMonth());
  const [toDate, setToDate] = useState(todayStr());
  const [month, setMonth] = useState(monthStr());
  const [error, setError] = useState("");

  const [occupancy, setOccupancy] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [daily, setDaily] = useState(null);
  const [payroll, setPayroll] = useState(null);
  const [inventory, setInventory] = useState(null);

  async function loadPeriod() {
    if (fromDate && toDate && fromDate > toDate) {
      setError("'From' date must be on or before 'To' date");
      return;
    }
    setError("");
    try {
      const params = { from_date: fromDate, to_date: toDate };
      const reqs = [
        client.get("/api/reports/occupancy", { params }),
        client.get("/api/reports/daily", { params }),
        client.get("/api/reports/inventory", { params }),
      ];
      if (canSeeFinance) reqs.push(client.get("/api/reports/revenue", { params }));
      const results = await Promise.all(reqs);
      setOccupancy(results[0].data);
      setDaily(results[1].data);
      setInventory(results[2].data);
      setRevenue(canSeeFinance ? results[3].data : null);
    } catch (err) {
      setError(errorMessage(err, "Could not load reports for this period"));
    }
  }

  async function loadPayroll() {
    if (!canSeeFinance) { setPayroll(null); return; }
    try {
      const res = await client.get("/api/reports/payroll", { params: { month } });
      setPayroll(res.data);
    } catch (err) {
      setError(errorMessage(err, "Could not load payroll report"));
    }
  }

  useEffect(() => { loadPeriod(); }, [fromDate, toDate, canSeeFinance]);
  useEffect(() => { loadPayroll(); }, [month, canSeeFinance]);

  const totalBookedNights = occupancy ? occupancy.houses.reduce((s, h) => s + h.booked_room_nights, 0) : 0;
  const totalPossibleNights = occupancy ? occupancy.houses.reduce((s, h) => s + h.possible_room_nights, 0) : 0;
  const adr = totalBookedNights ? (revenue?.total_revenue || 0) / totalBookedNights : 0;
  const revpar = totalPossibleNights ? (revenue?.total_revenue || 0) / totalPossibleNights : 0;

  const allLoaded = occupancy && daily && inventory && (!canSeeFinance || (revenue && payroll));

  // One sheet with every section on the page, using the current date range and payroll month.
  async function exportExcel() {
    if (!allLoaded) return;
    const XLSX = await import("xlsx");
    const rows = [];
    const section = (title, header, body) => {
      rows.push([title]);
      rows.push(header);
      body.forEach((r) => rows.push(r));
      rows.push([]);
    };

    rows.push(["Hotel Management System report"]);
    rows.push(["Period", `${fromDate} to ${toDate}`]);
    rows.push(["Payroll month", month]);
    rows.push([]);

    section("Summary", ["Measure", "Value"], [
      ["Occupancy %", occupancy.overall_occupancy_pct],
      ...(revenue ? [
        ["ADR (billed ÷ booked nights)", round2(adr)],
        ["RevPAR (billed ÷ available nights)", round2(revpar)],
        ["Billed revenue (checkouts)", revenue.total_revenue],
        ["Payments received", revenue.total_payments_received],
        ["Outstanding dues (all time)", revenue.outstanding_dues],
      ] : []),
    ]);

    section("Occupancy by house", ["House", "Rooms", "Booked room-nights", "Possible room-nights", "Occupancy %"],
      occupancy.houses.map((h) => [h.house_name, h.total_rooms, h.booked_room_nights, h.possible_room_nights, h.occupancy_pct]));

    if (revenue) {
      section("Revenue by house", ["House", "Bookings checked out", "Revenue"],
        revenue.houses.map((h) => [h.house_name, h.bookings_count, h.revenue]));
    }

    section("Daily occupancy and payments", ["Date", "Occupied rooms", "Total rooms", "Occupancy %", "Payments received"],
      daily.days.map((d) => [d.date, d.occupied_rooms, d.total_rooms, d.occupancy_pct, d.payments_received]));

    if (payroll) {
      section(`Staff payroll (${month})`, ["Employee", "Role", "Monthly salary", "Paid this month", "Present", "Absent", "Half day", "Hourly days", "Hours total"],
        payroll.employees.map((e) => [e.full_name, e.role, e.salary ?? "", e.paid_this_month, e.days_present, e.days_absent, e.days_half_day, e.days_hourly || 0, e.hours_worked_total || 0]));
      rows.push(["Total paid this month", payroll.total_paid]);
      rows.push([]);
    }

    section(`Inventory (${fromDate} to ${toDate})`, ["Measure", "Value"], [
      ["Purchase cost in range", inventory.purchase_cost],
      ["Consumption cost in range", inventory.consumption_cost],
      ["General expenses in range", inventory.expense_cost || 0],
    ]);
    section("Low-stock items", ["Item", "Current stock", "Unit", "Min threshold"],
      inventory.low_stock_items.map((i) => [i.name, i.current_stock, i.unit || "", i.min_threshold]));

    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = [{ wch: 34 }, { wch: 18 }, { wch: 16 }, { wch: 20 }, { wch: 16 }, { wch: 12 }, { wch: 12 }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Report");
    XLSX.writeFile(book, `reports_${fromDate}_to_${toDate}.xlsx`);
  }

  return (
    <div className="reports-page">
      <PageTitle title="Reports">
        <button type="button" onClick={exportExcel} disabled={!allLoaded}>Export Excel</button>
      </PageTitle>

      <section className="card" style={{ flexShrink: 0, marginBottom: 0 }}>
        <div className="inline-form" style={{ marginBottom: 0 }}>
          <label>From:</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <label>To:</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          <label>Payroll month:</label>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </div>
        {error && <div className="error-box" style={{ marginTop: 10 }}>{error}</div>}
      </section>

      <div className="dash-scroll-card">
      <section className="card" style={{ marginBottom: 0 }}>
        <div className="stat-grid">
          <div className="stat-tile">
            <div className="stat-value">{occupancy ? `${occupancy.overall_occupancy_pct}%` : "-"}</div>
            <div className="stat-label">Occupancy</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{money(adr)}</div>
            <div className="stat-label">ADR (billed ÷ booked nights)</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{money(revpar)}</div>
            <div className="stat-label">RevPAR (billed ÷ available nights)</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{revenue ? money(revenue.total_revenue) : "-"}</div>
            <div className="stat-label">Billed revenue (checkouts)</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{revenue ? money(revenue.total_payments_received) : "-"}</div>
            <div className="stat-label">Payments received</div>
          </div>
        </div>
      </section>

      <div className="report-charts">
        <section className="card">
          <h3>Occupancy % by day</h3>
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

      <section className="card">
        <h3>Occupancy by house ({fromDate} to {toDate})</h3>
        {occupancy ? (
          <div className="scroll-card-body">
          <table className="simple-table">
            <thead><tr><th>House</th><th>Rooms</th><th>Booked room-nights</th><th>Possible room-nights</th><th>Occupancy %</th></tr></thead>
            <tbody>
              {occupancy.houses.map((h) => (
                <tr key={h.house_id}>
                  <td>{h.house_name}</td>
                  <td>{h.total_rooms}</td>
                  <td>{h.booked_room_nights}</td>
                  <td>{h.possible_room_nights}</td>
                  <td>{h.occupancy_pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : <p className="muted">Loading...</p>}
      </section>

      {canSeeFinance && (
        <section className="card">
          <h3>Revenue by house ({fromDate} to {toDate})</h3>
          {revenue ? (
            <div className="scroll-card-body">
            <table className="simple-table">
              <thead><tr><th>House</th><th>Bookings checked out</th><th>Revenue</th></tr></thead>
              <tbody>
                {revenue.houses.map((h) => (
                  <tr key={h.house_id}>
                    <td>{h.house_name}</td>
                    <td>{h.bookings_count}</td>
                    <td>{money(h.revenue)}</td>
                  </tr>
                ))}
                {revenue.houses.length === 0 && <tr><td colSpan={3} className="muted">No checkouts in this range.</td></tr>}
              </tbody>
            </table>
            </div>
          ) : <p className="muted">Loading...</p>}
          {revenue && <p className="muted">Outstanding dues (all time): {money(revenue.outstanding_dues)}</p>}
        </section>
      )}

      {canSeeFinance && (
        <section className="card">
          <h3>Staff / Payroll ({month})</h3>
          {payroll ? (
            <>
              <p><strong>Total paid this month: {money(payroll.total_paid)}</strong></p>
              <div className="scroll-card-body">
              <table className="simple-table">
                <thead><tr><th>Employee</th><th>Role</th><th>Monthly salary</th><th>Paid this month</th><th>Present</th><th>Absent</th><th>Half day</th><th>Hourly</th></tr></thead>
                <tbody>
                  {payroll.employees.map((e) => (
                    <tr key={e.employee_id}>
                      <td>{e.full_name}</td>
                      <td>{e.role}</td>
                      <td>{e.salary != null ? money(e.salary) : "-"}</td>
                      <td>{money(e.paid_this_month)}</td>
                      <td>{e.days_present}</td>
                      <td>{e.days_absent}</td>
                      <td>{e.days_half_day}</td>
                      <td>{e.days_hourly || 0}{e.hours_worked_total ? ` (${e.hours_worked_total}h)` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          ) : <p className="muted">Loading...</p>}
        </section>
      )}

      <section className="card">
        <h3>Inventory ({fromDate} to {toDate})</h3>
        {inventory ? (
          <>
            <div className="stat-grid">
              <div className="stat-tile">
                <div className="stat-value">{money(inventory.purchase_cost)}</div>
                <div className="stat-label">Purchase cost in range</div>
              </div>
              <div className="stat-tile">
                <div className="stat-value">{money(inventory.consumption_cost)}</div>
                <div className="stat-label">Consumption cost in range</div>
              </div>
              <div className="stat-tile">
                <div className="stat-value">{money(inventory.expense_cost)}</div>
                <div className="stat-label">General expenses in range</div>
              </div>
            </div>
            <div className="scroll-card-body">
            <table className="simple-table">
              <thead><tr><th>Item</th><th>Current stock</th><th>Min threshold</th></tr></thead>
              <tbody>
                {inventory.low_stock_items.map((i) => (
                  <tr key={i.id} className="low-stock-row">
                    <td>{i.name} <span className="low-stock-badge">LOW</span></td>
                    <td>{i.current_stock} {i.unit}</td>
                    <td>{i.min_threshold} {i.unit}</td>
                  </tr>
                ))}
                {inventory.low_stock_items.length === 0 && <tr><td colSpan={3} className="muted">No low-stock items.</td></tr>}
              </tbody>
            </table>
            </div>
          </>
        ) : <p className="muted">Loading...</p>}
      </section>
      </div>
    </div>
  );
}
