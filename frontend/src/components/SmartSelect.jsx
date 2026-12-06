import { useState } from "react";

export default function SmartSelect({ value, onChange, options, placeholder }) {
  const [customMode, setCustomMode] = useState(false);

  if (customMode) {
    return (
      <div className="smart-select-custom">
        <input placeholder={`New ${placeholder.toLowerCase()}`} value={value}
          onChange={(e) => onChange(e.target.value)} autoFocus />
        <button type="button" className="link-btn" onClick={() => setCustomMode(false)}>Back to list</button>
      </div>
    );
  }

  return (
    <select value={options.includes(value) ? value : ""} onChange={(e) => {
      if (e.target.value === "__custom__") { setCustomMode(true); onChange(""); }
      else onChange(e.target.value);
    }}>
      <option value="">{placeholder}</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
      <option value="__custom__">+ Add new...</option>
    </select>
  );
}
