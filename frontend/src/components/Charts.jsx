import {
  Area,
  AreaChart,
  Bar,
  BarChart as ReBarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export function shortDay(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function ChartTooltip({ active, payload, label, formatValue }) {
  if (!active || !payload || !payload.length) return null;
  const val = payload[0].value;
  return (
    <div
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        padding: "8px 12px",
        boxShadow: "var(--shadow-md)",
        fontSize: 12.5,
      }}
    >
      <div style={{ color: "var(--text-muted)", marginBottom: 2 }}>{shortDay(label)}</div>
      <div style={{ fontWeight: 700, color: "var(--text-primary)", fontVariantNumeric: "tabular-nums" }}>
        {formatValue ? formatValue(val) : val}
      </div>
    </div>
  );
}

export function BarChart({ labels = [], values = [], maxValue, label, formatValue }) {
  const data = labels.map((date, i) => ({ date, value: values[i] ?? 0 }));
  return (
    <div className="chart-box" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <ReBarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(v) => shortDay(v)}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
            minTickGap={22}
          />
          <YAxis
            domain={maxValue ? [0, maxValue] : [0, "auto"]}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => (maxValue === 100 ? `${v}%` : v)}
          />
          <Tooltip content={<ChartTooltip formatValue={formatValue} />} cursor={{ fill: "var(--brand-soft)" }} />
          <Bar dataKey="value" fill="var(--brand)" radius={[6, 6, 0, 0]} maxBarSize={32} />
        </ReBarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LineChart({ labels = [], values = [], label, formatValue }) {
  const data = labels.map((date, i) => ({ date, value: values[i] ?? 0 }));
  return (
    <div className="chart-box" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="tealAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f766e" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#0f766e" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(v) => shortDay(v)}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
            minTickGap={22}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            axisLine={false}
            tickLine={false}
            width={48}
            tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v)}
          />
          <Tooltip content={<ChartTooltip formatValue={formatValue} />} />
          <Area
            type="monotone"
            dataKey="value"
            stroke="#0d9488"
            strokeWidth={2.4}
            fill="url(#tealAreaGrad)"
            activeDot={{ r: 5, fill: "#0f766e", stroke: "#fff", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
