import { Fragment, useEffect, useState } from "react";
import client from "../api/client";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";
import StatusBadge from "../components/StatusBadge";
import useEscapeKey from "../hooks/useEscapeKey";
import { money } from "../utils/format";
import { errorMessage } from "../utils/errors";

const NEW_PRODUCT = "__new__";
const EXPENSE = "__expense__";

const VIEW_TABS = [
  { key: "inventory", label: "Inventory" },
  { key: "transactions", label: "Transactions" },
];

const PRODUCT_FILTER_OPTIONS = [
  { value: "all", label: "All products" },
  { value: "low", label: "Low stock" },
  { value: "in", label: "In stock" },
];

const TXN_FILTER_OPTIONS = [
  { value: "all", label: "All types" },
  { value: "purchase", label: "Purchase" },
  { value: "consumption", label: "Usage / consumption" },
  { value: "expense", label: "General expense" },
];

const TXN_TYPE_OPTIONS = [
  { value: "purchase", label: "Purchase (stock in)" },
  { value: "consumption", label: "Consumption (stock out)" },
];

const EMPTY_PRODUCT = { name: "", unit: "", min_threshold: "" };
const EMPTY_TXN = {
  item_id: "",
  txn_type: "purchase",
  qty: "",
  cost: "",
  space_id: "",
  note: "",
  new_product: { ...EMPTY_PRODUCT },
};

export default function Inventory() {
  const [view, setView] = useState("inventory");
  const [items, setItems] = useState([]);
  const [houses, setHouses] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null); // "product" | "transaction" | null
  const [productForm, setProductForm] = useState({ ...EMPTY_PRODUCT });
  const [editingProductId, setEditingProductId] = useState(null);
  const [usageItem, setUsageItem] = useState(null);
  const [usageForm, setUsageForm] = useState({ qty: "", space_id: "", note: "" });
  const [expandedItemId, setExpandedItemId] = useState(null);
  const [productSearch, setProductSearch] = useState("");
  const [productFilter, setProductFilter] = useState("all");
  const [txnSearch, setTxnSearch] = useState("");
  const [txnFilter, setTxnFilter] = useState("all");
  const [txnForm, setTxnForm] = useState({ ...EMPTY_TXN, new_product: { ...EMPTY_PRODUCT } });
  const [saving, setSaving] = useState(false);

  useEscapeKey(() => setModal(null), modal !== null);

  async function loadItems() {
    const res = await client.get("/api/inventory/items");
    setItems(res.data);
  }

  async function loadHouses() {
    const res = await client.get("/api/houses");
    setHouses(res.data);
  }

  async function loadTransactions() {
    const res = await client.get("/api/inventory/transactions");
    setTransactions(res.data);
  }

  useEffect(() => { loadItems(); loadHouses(); loadTransactions(); }, []);

  function openProductModal(product = null) {
    setError("");
    setEditingProductId(product ? product.id : null);
    setProductForm(product
      ? { name: product.name, unit: product.unit || "", min_threshold: String(product.min_threshold ?? "") }
      : { ...EMPTY_PRODUCT });
    setModal("product");
  }

  function openTransactionModal() {
    setError("");
    setTxnForm({ ...EMPTY_TXN, new_product: { ...EMPTY_PRODUCT } });
    setModal("transaction");
  }

  async function saveProduct(e) {
    e.preventDefault();
    setError("");
    if (!productForm.name.trim()) {
      setError("Enter the product name");
      return;
    }
    setSaving(true);
    const body = {
      name: productForm.name.trim(),
      unit: productForm.unit.trim() || null,
      min_threshold: Number(productForm.min_threshold) || 0,
    };
    try {
      if (editingProductId) {
        await client.put(`/api/inventory/items/${editingProductId}`, body);
      } else {
        await client.post("/api/inventory/items", body);
      }
      setModal(null);
      loadItems();
      loadTransactions();
    } catch (err) {
      setError(errorMessage(err, "Could not add product"));
    } finally {
      setSaving(false);
    }
  }

  function openUsage(item) {
    setError("");
    setUsageItem(item);
    setUsageForm({ qty: "", space_id: "", note: "" });
    setModal("usage");
  }

  async function saveUsage(e) {
    e.preventDefault();
    setError("");
    const qty = Number(usageForm.qty);
    if (!qty || qty <= 0) {
      setError("Enter the quantity used");
      return;
    }
    if (qty > usageItem.current_stock) {
      setError(`Only ${usageItem.current_stock} ${usageItem.unit || "units"} in stock`);
      return;
    }
    setSaving(true);
    try {
      await client.post("/api/inventory/transactions", {
        item_id: usageItem.id,
        space_id: usageForm.space_id ? Number(usageForm.space_id) : null,
        txn_type: "consumption",
        qty,
        note: usageForm.note.trim() || null,
      });
      setModal(null);
      setExpandedItemId(usageItem.id);
      loadItems();
      loadTransactions();
    } catch (err) {
      setError(errorMessage(err, "Could not record usage"));
    } finally {
      setSaving(false);
    }
  }

  function usageHistory(itemId) {
    return transactions.filter((t) => t.item_id === itemId && t.txn_type === "consumption");
  }

  function txnProblem() {
    const isNew = txnForm.item_id === NEW_PRODUCT;
    if (!txnForm.item_id) return "Choose a product, add a new one, or pick a general expense";
    if (txnForm.item_id === EXPENSE) {
      if (!txnForm.cost || Number(txnForm.cost) <= 0) return "Enter the expense amount";
      if (!txnForm.note.trim()) return "Describe what this expense was for";
      return "";
    }
    if (isNew && !txnForm.new_product.name.trim()) return "Enter the new product's name";
    if (!txnForm.qty || Number(txnForm.qty) <= 0) return "Enter a quantity greater than zero";
    return "";
  }

  async function saveTransaction(e) {
    e.preventDefault();
    setError("");
    const problem = txnProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    try {
      if (txnForm.item_id === EXPENSE) {
        await client.post("/api/inventory/transactions", {
          item_id: null,
          space_id: txnForm.space_id ? Number(txnForm.space_id) : null,
          txn_type: "expense",
          cost: Number(txnForm.cost),
          note: txnForm.note.trim(),
        });
        setModal(null);
        loadTransactions();
        return;
      }
      let itemId = Number(txnForm.item_id);
      if (txnForm.item_id === NEW_PRODUCT) {
        const np = txnForm.new_product;
        const res = await client.post("/api/inventory/items", {
          name: np.name.trim(),
          unit: np.unit.trim() || null,
          min_threshold: Number(np.min_threshold) || 0,
        });
        itemId = res.data.id;
        // Point the form at the saved product so a retry does not create it twice.
        setTxnForm((f) => ({ ...f, item_id: String(itemId) }));
        loadItems();
      }
      await client.post("/api/inventory/transactions", {
        item_id: itemId,
        space_id: txnForm.space_id ? Number(txnForm.space_id) : null,
        txn_type: txnForm.txn_type,
        qty: Number(txnForm.qty),
        cost: txnForm.txn_type === "purchase" && txnForm.cost ? Number(txnForm.cost) : null,
        note: txnForm.note.trim() || null,
      });
      setModal(null);
      loadItems();
      loadTransactions();
    } catch (err) {
      setError(errorMessage(err, "Could not record transaction"));
    } finally {
      setSaving(false);
    }
  }

  const allSpaces = houses.flatMap((h) => h.spaces.map((s) => ({ ...s, house_name: h.name })));
  const productOptions = [
    ...items.map((i) => ({ value: String(i.id), label: i.name })),
    { value: NEW_PRODUCT, label: "+ New product" },
    { value: EXPENSE, label: "No product (general expense)" },
  ];
  const spaceOptions = [
    { value: "", label: "Common store (no specific room)" },
    ...allSpaces.map((s) => ({ value: String(s.id), label: `${s.house_name} · ${s.name}` })),
  ];
  const isNewProduct = txnForm.item_id === NEW_PRODUCT;
  const isExpense = txnForm.item_id === EXPENSE;

  const productQuery = productSearch.trim().toLowerCase();
  const visibleItems = items.filter((i) => {
    if (productFilter === "low" && !i.low_stock) return false;
    if (productFilter === "in" && i.low_stock) return false;
    if (!productQuery) return true;
    return [i.name, i.unit].some((v) => (v || "").toLowerCase().includes(productQuery));
  });

  const txnQuery = txnSearch.trim().toLowerCase();
  const visibleTransactions = transactions.filter((t) => {
    if (txnFilter !== "all" && t.txn_type !== txnFilter) return false;
    if (!txnQuery) return true;
    return [t.item_name, t.space_name, t.house_name, t.note, t.txn_type].some((v) => (v || "").toLowerCase().includes(txnQuery));
  });

  return (
    <div>
      <PageTitle title="Inventory / Stores" />

      <div className="tab-bar" role="tablist">
        {VIEW_TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={view === t.key}
            className={`tab-btn${view === t.key ? " active" : ""}`}
            onClick={() => setView(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {view === "inventory" && (
        <section className="card">
          <div className="inv-card-head">
            <h3>Products <span className="muted">({items.length})</span></h3>
            <button type="button" onClick={() => openProductModal()}>+ Add product</button>
          </div>
          <div className="staff-toolbar">
            <input className="staff-search" placeholder="Search product or unit..."
              value={productSearch} onChange={(e) => setProductSearch(e.target.value)} />
            <CustomDropdown allowCustom={false} value={productFilter}
              options={PRODUCT_FILTER_OPTIONS} onChange={(v) => setProductFilter(v)} />
          </div>
          <div className="scroll-card-body">
          <table className="staff-table">
            <thead>
              <tr><th>Name</th><th>Unit</th><th className="num">Current stock</th><th className="num">Threshold</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {visibleItems.map((i) => (
                <Fragment key={i.id}>
                  <tr className={i.low_stock ? "low-stock-row" : ""}>
                    <td>{i.name}</td>
                    <td>{i.unit || "-"}</td>
                    <td className="num">{i.current_stock}</td>
                    <td className="num">{i.min_threshold}</td>
                    <td>{i.low_stock ? <span className="low-stock-badge">LOW STOCK</span> : <span className="muted">In stock</span>}</td>
                    <td className="staff-actions">
                      <button type="button" className="secondary-btn row-btn" onClick={() => openUsage(i)}>Usage</button>
                      <button type="button" className="secondary-btn row-btn" onClick={() => openProductModal(i)}>Edit</button>
                      <button type="button"
                        className={`secondary-btn row-btn${expandedItemId === i.id ? " is-open" : ""}`}
                        aria-expanded={expandedItemId === i.id} title="Usage history"
                        onClick={() => setExpandedItemId(expandedItemId === i.id ? null : i.id)}>
                        {expandedItemId === i.id ? "▴" : "▾"}
                      </button>
                    </td>
                  </tr>
                  {expandedItemId === i.id && (
                    <tr className="staff-detail-row">
                      <td colSpan={6}>
                        <div className="bill-detail">
                          <div className="staff-summary"><strong>{i.name}: usage history</strong></div>
                          <table className="staff-table staff-history">
                            <thead>
                              <tr><th>Date &amp; time</th><th>Room / location</th><th className="num">Used</th><th>Note</th></tr>
                            </thead>
                            <tbody>
                              {usageHistory(i.id).map((t) => (
                                <tr key={t.id}>
                                  <td>{new Date(t.created_at).toLocaleString()}</td>
                                  <td>{t.space_name ? `${t.house_name} · ${t.space_name}` : "Common store"}</td>
                                  <td className="num">{t.qty} {i.unit || ""}</td>
                                  <td>{t.note || "-"}</td>
                                </tr>
                              ))}
                              {usageHistory(i.id).length === 0 && (
                                <tr><td colSpan={4} className="muted">No usage recorded for this product yet.</td></tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {visibleItems.length === 0 && (
                <tr><td colSpan={6} className="muted">
                  {items.length === 0 ? "No products yet. Click “+ Add product” to create one." : "No products match your search or filter."}
                </td></tr>
              )}
            </tbody>
          </table>
          </div>
        </section>
      )}

      {view === "transactions" && (
        <section className="card">
          <div className="inv-card-head">
            <h3>Transactions <span className="muted">({transactions.length})</span></h3>
            <button type="button" onClick={openTransactionModal}>+ Record transaction</button>
          </div>
          <div className="staff-toolbar">
            <input className="staff-search" placeholder="Search product, room or note..."
              value={txnSearch} onChange={(e) => setTxnSearch(e.target.value)} />
            <CustomDropdown allowCustom={false} value={txnFilter}
              options={TXN_FILTER_OPTIONS} onChange={(v) => setTxnFilter(v)} />
          </div>
          <div className="scroll-card-body">
          <table className="staff-table">
            <thead>
              <tr><th>Product</th><th>Type</th><th className="num">Qty</th><th className="num">Cost</th><th>Location</th><th>Note</th><th>Date</th></tr>
            </thead>
            <tbody>
              {visibleTransactions.map((t) => (
                <tr key={t.id}>
                  <td>{t.item_name || <span className="muted">General expense</span>}</td>
                  <td><StatusBadge status={t.txn_type} /></td>
                  <td className="num">{t.qty ?? "—"}</td>
                  <td className="num" style={{ fontWeight: 600 }}>{t.cost != null ? money(t.cost) : "—"}</td>
                  <td>{t.space_name ? `${t.house_name} · ${t.space_name}` : "Common store"}</td>
                  <td>{t.note || "-"}</td>
                  <td>{new Date(t.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
              {visibleTransactions.length === 0 && (
                <tr><td colSpan={7} className="muted">
                  {transactions.length === 0 ? "No transactions recorded yet." : "No transactions match your search or filter."}
                </td></tr>
              )}
            </tbody>
          </table>
          </div>
        </section>
      )}

      {modal === "usage" && usageItem && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal-box form-modal inv-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Record usage</h3>
              <div className="modal-header-actions">
                <button type="button" className="secondary-btn" onClick={() => setModal(null)}>Close</button>
              </div>
            </div>
            <p className="muted inv-usage-hint">
              {usageItem.name} · {usageItem.current_stock} {usageItem.unit || "units"} in stock
            </p>
            {error && <div className="error-box">{error}</div>}
            <form className="modal-form" onSubmit={saveUsage}>
              <label>Quantity used ({usageItem.unit || "units"}) *
                <input type="number" min="0" step="any" value={usageForm.qty}
                  onChange={(e) => setUsageForm({ ...usageForm, qty: e.target.value })} />
              </label>
              <label>Room / location
                <CustomDropdown allowCustom={false} placeholder="Common store (no specific room)"
                  value={usageForm.space_id || null} options={spaceOptions}
                  onChange={(v) => setUsageForm({ ...usageForm, space_id: v })} />
              </label>
              <label className="modal-form-full">Note
                <input placeholder="Optional" value={usageForm.note}
                  onChange={(e) => setUsageForm({ ...usageForm, note: e.target.value })} />
              </label>
              <div className="modal-form-full modal-actions">
                <button type="button" className="secondary-btn" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" disabled={saving}>Record usage</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal === "product" && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal-box form-modal inv-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editingProductId ? "Edit product" : "Add product"}</h3>
              <div className="modal-header-actions">
                <button type="button" className="secondary-btn" onClick={() => setModal(null)}>Close</button>
              </div>
            </div>
            {error && <div className="error-box">{error}</div>}
            <form className="modal-form" onSubmit={saveProduct}>
              <label className="modal-form-full">Product name *
                <input placeholder="e.g. Bath soap" value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} />
              </label>
              <label>Unit
                <input placeholder="pcs / ltr / kg" value={productForm.unit}
                  onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })} />
              </label>
              <label>Low-stock threshold
                <input type="number" min="0" value={productForm.min_threshold}
                  onChange={(e) => setProductForm({ ...productForm, min_threshold: e.target.value })} />
              </label>
              <div className="modal-form-full modal-actions">
                <button type="button" className="secondary-btn" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" disabled={saving}>{editingProductId ? "Save changes" : "Add product"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal === "transaction" && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal-box form-modal inv-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Record transaction</h3>
              <div className="modal-header-actions">
                <button type="button" className="secondary-btn" onClick={() => setModal(null)}>Close</button>
              </div>
            </div>
            {error && <div className="error-box">{error}</div>}
            <form className="modal-form" onSubmit={saveTransaction}>
              <label className="modal-form-full">Product *
                <CustomDropdown allowCustom={false} placeholder="Select product"
                  value={txnForm.item_id || null} options={productOptions}
                  onChange={(v) => setTxnForm({ ...txnForm, item_id: v })} />
              </label>

              {isNewProduct && (
                <>
                  <label className="modal-form-full">New product name *
                    <input placeholder="e.g. Bath soap" value={txnForm.new_product.name}
                      onChange={(e) => setTxnForm({ ...txnForm, new_product: { ...txnForm.new_product, name: e.target.value } })} />
                  </label>
                  <label>Unit
                    <input placeholder="pcs / ltr / kg" value={txnForm.new_product.unit}
                      onChange={(e) => setTxnForm({ ...txnForm, new_product: { ...txnForm.new_product, unit: e.target.value } })} />
                  </label>
                  <label>Low-stock threshold
                    <input type="number" min="0" value={txnForm.new_product.min_threshold}
                      onChange={(e) => setTxnForm({ ...txnForm, new_product: { ...txnForm.new_product, min_threshold: e.target.value } })} />
                  </label>
                </>
              )}

              {!isExpense && (
                <label>Type *
                  <CustomDropdown allowCustom={false} placeholder="Select type"
                    value={txnForm.txn_type} options={TXN_TYPE_OPTIONS}
                    onChange={(v) => setTxnForm({ ...txnForm, txn_type: v })} />
                </label>
              )}
              {!isExpense && (
                <label>Quantity *
                  <input type="number" min="0" value={txnForm.qty}
                    onChange={(e) => setTxnForm({ ...txnForm, qty: e.target.value })} />
                </label>
              )}
              {isExpense && (
                <label>Amount (₹) *
                  <input type="number" min="0" step="0.01" value={txnForm.cost}
                    onChange={(e) => setTxnForm({ ...txnForm, cost: e.target.value })} />
                </label>
              )}
              {!isExpense && txnForm.txn_type === "purchase" && (
                <label>Cost (₹)
                  <input type="number" min="0" step="0.01" value={txnForm.cost}
                    onChange={(e) => setTxnForm({ ...txnForm, cost: e.target.value })} />
                </label>
              )}
              <label>Location
                <CustomDropdown allowCustom={false} placeholder="Common store (no specific room)"
                  value={txnForm.space_id || null} options={spaceOptions}
                  onChange={(v) => setTxnForm({ ...txnForm, space_id: v })} />
              </label>
              <label className="modal-form-full">{isExpense ? "Description *" : "Note"}
                <input placeholder={isExpense ? "What was this expense for?" : "Optional"} value={txnForm.note}
                  onChange={(e) => setTxnForm({ ...txnForm, note: e.target.value })} />
              </label>

              <div className="modal-form-full modal-actions">
                <button type="button" className="secondary-btn" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" disabled={saving}>Record</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
