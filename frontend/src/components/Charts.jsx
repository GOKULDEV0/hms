// Shared SVG charts. Values are numbers, scaled to the largest value (or maxValue).

export function shortDay(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

export function BarChart({ labels, values, maxValue, label, formatValue }) {
  const W = 600, H = 180, PAD = 24;
  const max = maxValue || Math.max(1, ...values);
  const slot = (W - PAD) / Math.max(values.length, 1);
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} width="100%" role="img" aria-label={label}>
      <line x1="0" y1={H} x2={W} y2={H} stroke="#d1d5db" strokeWidth="1" />
      {values.map((v, i) => {
        const h = (v / max) * (H - 10);
        const x = i * slot + 3;
        return (
          <g key={labels[i]}>
            <rect x={x} y={H - h} width={Math.max(slot - 6, 2)} height={h} rx="3" fill="#2563eb">
              <title>{`${shortDay(labels[i])}: ${formatValue(v)}`}</title>
            </rect>
            {values.length <= 16 && (
              <text x={x + (slot - 6) / 2} y={H + 16} textAnchor="middle" fontSize="11" fill="#6b7280">
                {Number(labels[i].slice(8))}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function LineChart({ labels, values, label, formatValue }) {
  const W = 600, H = 180;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? W / (values.length - 1) : W;
  const points = values.map((v, i) => `${i * step},${H - (v / max) * (H - 10)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} width="100%" role="img" aria-label={label}>
      <line x1="0" y1={H} x2={W} y2={H} stroke="#d1d5db" strokeWidth="1" />
      <polyline points={points} fill="none" stroke="#16a34a" strokeWidth="2" />
      {values.map((v, i) => (
        <circle key={labels[i]} cx={i * step} cy={H - (v / max) * (H - 10)} r="3" fill="#16a34a">
          <title>{`${shortDay(labels[i])}: ${formatValue(v)}`}</title>
        </circle>
      ))}
    </svg>
  );
}
