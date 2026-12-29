import { useEffect, useState } from "react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import { money, localMonthISO, statusLabel } from "../utils/format";
import { errorMessage } from "../utils/errors";

const day = (value) => new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", weekday: "short" });

// An employee's own attendance, salary and advances. View only.
export default function MyProfile() {
  const [month, setMonth] = useState(localMonthISO());
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false;
    setError("");
    setData(null);
    client.get("/api/me/summary", { params: { month } })
      .then((res) => { if (!stale) setData(res.data); })
      .catch((err) => { if (!stale) setError(errorMessage(err, "Could not load your details")); });
    return () => { stale = true; };
  }, [month]);

  const pay = data?.payroll;

  return (
    <div>
      <PageTitle title="My Attendance & Salary" />
      <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 200, maxWidth: '100%' }} />
      {error && <div className="error-box">{error}</div>}
      {data && !data.linked && (
        <div className="error-box">
          Your login is not linked to an employee profile yet. Ask the owner to link it in Staff &amp; Payroll.
        </div>
      )}
      {pay && (
        <>
          <div className="stat-grid">
            {[
              ["Monthly salary", pay.salary != null ? money(pay.salary) : "-"],
              ["Earned this month", money(pay.calculated_amount)],
              ["Paid / adjusted", money(pay.paid_this_month)],
              ["Balance", money(pay.balance)],
              ["Advance pending", money(data.advance.pending)],
            ].map(([label, value]) => (
              <div className="stat-tile" key={label}>
                <div className="stat-value" style={{ fontSize: 20 }}>{value}</div>
                <div className="muted">{label}</div>
              </div>
            ))}
          </div>

          <section className="card">
            <h3>Attendance</h3>
            <p className="muted">
              Present {pay.days_present} · Half day {pay.days_half_day} · Off {pay.days_off} · Absent {pay.days_absent}
              {pay.days_hourly ? ` · Hourly ${pay.days_hourly} (${pay.hours_worked_total} h)` : ""}
            </p>
            <table className="staff-table">
              <tbody>
                {data.attendance.map((a) => (
                  <tr key={a.id}>
                    <td>{day(a.date)}</td>
                    <td>{a.status === "off" ? "Off (paid)" : statusLabel(a.status)}{a.hours_worked ? ` · ${a.hours_worked} h` : ""}</td>
                  </tr>
                ))}
                {data.attendance.length === 0 && <tr><td className="muted">Nothing marked for this month.</td></tr>}
              </tbody>
            </table>
          </section>

          <section className="card">
            <h3>Salary payments</h3>
            <table className="staff-table">
              <thead><tr><th>Date</th><th className="num">Paid</th><th className="num">Advance cut</th></tr></thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{day(p.paid_at)}</td>
                    <td className="num">{money(p.amount)}</td>
                    <td className="num">{money(p.advance_deducted)}</td>
                  </tr>
                ))}
                {data.payments.length === 0 && <tr><td colSpan={3} className="muted">No payments for this month.</td></tr>}
              </tbody>
            </table>
          </section>

          <section className="card">
            <h3>Advances received</h3>
            <table className="staff-table">
              <thead><tr><th>Date</th><th className="num">Amount</th><th>Note</th></tr></thead>
              <tbody>
                {data.advances.map((a) => (
                  <tr key={a.id}>
                    <td>{day(a.given_at)}</td>
                    <td className="num">{money(a.amount)}</td>
                    <td>{a.note || "—"}</td>
                  </tr>
                ))}
                {data.advances.length === 0 && <tr><td colSpan={3} className="muted">No advances.</td></tr>}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
