import { Fragment, useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import client from "../api/client";
import { useAuth } from "../context/AuthContext";
import PageTitle from "../components/PageTitle";
import CustomDropdown from "../components/CustomDropdown";
import StatusBadge from "../components/StatusBadge";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { toastError, toastSuccess } from "../components/ErrorToast";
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

const EMPTY_PRODUCT = { name: "", unit: "", min_threshold: "", is_active: true };
const EMPTY_TXN = {
  item_id: "",
  txn_type: "purchase",
  qty: "",
  cost: "",
  space_id: "",
  vendor_name: "",
  reference: "",
  note: "",
  new_product: { ...EMPTY_PRODUCT },
};

export default function Inventory() {
  const { user } = useAuth();
  const canManage = ["admin", "manager", "receptionist"].includes(user?.role);
  const canDelete = ["admin", "manager"].includes(user?.role);

  const [view, setView] = useState("inventory");
  const [items, setItems] = useState([]);
  const [houses, setHouses] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [pageError, setPageError] = useState("");
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null); // "product" | "transaction" | "usage" | "editTxn" | null
  const [productForm, setProductForm] = useState({ ...EMPTY_PRODUCT });
  const [editingProductId, setEditingProductId] = useState(null);
  const [editingTxnId, setEditingTxnId] = useState(null);
  const [usageItem, setUsageItem] = useState(null);
  const [usageForm, setUsageForm] = useState({ qty: "", space_id: "", note: "" });
  const [expandedItemId, setExpandedItemId] = useState(null);
  const [productSearch, setProductSearch] = useState("");
  const [productFilter, setProductFilter] = useState("all");
  const [txnSearch, setTxnSearch] = useState("");
  const [txnFilter, setTxnFilter] = useState("all");
  const [txnForm, setTxnForm] = useState({ ...EMPTY_TXN, new_product: { ...EMPTY_PRODUCT } });
  const [deleteTarget, setDeleteTarget] = useState(null); // { kind: "item"|"txn", row }
  const [saving, setSaving] = useState(false);

  async function loadItems() {
    try { setItems((await client.get("/api/inventory/items")).data); }
    catch (err) { setPageError(errorMessage(err, "Could not load inventory items")); }
  }
  async function loadHouses() {
    try { setHouses((await client.get("/api/houses")).data); }
    catch (err) { toastError(err, "Could not load houses"); }
  }
  async function loadTransactions() {
    try { setTransactions((await client.get("/api/inventory/transactions")).data); }
    catch (err) { setPageError(errorMessage(err, "Could not load transactions")); }
  }

  useEffect(() => { loadItems(); loadHouses(); loadTransactions(); }, []);

  function openProductModal(product = null) {
    setError("");
    setEditingProductId(product ? product.id : null);
    setProductForm(product
      ? { name: product.name, unit: product.unit || "", min_threshold: String(product.min_threshold ?? ""), is_active: product.is_active !== false }
      : { ...EMPTY_PRODUCT });
    setModal("product");
  }

  function openTransactionModal() {
    setError("");
    setEditingTxnId(null);
    setTxnForm({ ...EMPTY_TXN, new_product: { ...EMPTY_PRODUCT } });
    setModal("transaction");
  }

  function openEditTxnModal(t) {
    setError("");
    setEditingTxnId(t.id);
    setTxnForm({
      item_id: t.txn_type === "expense" ? EXPENSE : String(t.item_id || ""),
      txn_type: t.txn_type === "expense" ? "purchase" : t.txn_type,
      qty: t.qty != null ? String(t.qty) : "",
      cost: t.cost != null ? String(t.cost) : "",
      space_id: t.space_id ? String(t.space_id) : "",
      vendor_name: t.vendor_name || "",
      reference: t.reference || "",
      note: t.note || "",
      new_product: { ...EMPTY_PRODUCT },
    });
    setModal("editTxn");
  }

  async function saveProduct(e) {
    e.preventDefault();
    setError("");
    if (!productForm.name.trim()) return setError("Enter the product name");
    setSaving(true);
    const body = {
      name: productForm.name.trim(),
      unit: productForm.unit.trim() || null,
      min_threshold: Number(productForm.min_threshold) || 0,
      is_active: Boolean(productForm.is_active),
    };
    try {
      if (editingProductId) {
        await client.put(`/api/inventory/items/${editingProductId}`, body);
        toastSuccess("Product updated");
      } else {
        await client.post("/api/inventory/items", body);
        toastSuccess("Product added");
      }
      setModal(null);
      await Promise.all([loadItems(), loadTransactions()]);
    } catch (err) {
      setError(errorMessage(err, editingProductId ? "Could not update product" : "Could not add product"));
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
    if (!qty || qty <= 0) return setError("Enter the quantity used");
    if (qty > usageItem.current_stock) return setError(`Only ${usageItem.current_stock} ${usageItem.unit || "units"} in stock`);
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
      toastSuccess("Usage recorded");
      await Promise.all([loadItems(), loadTransactions()]);
    } catch (err) {
      setError(errorMessage(err, "Could not record usage"));
    } finally {
      setSaving(false);
    }
  }

  function itemHistory(itemId) {
    return transactions.filter((t) => t.item_id === itemId);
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
    if (modal === "transaction" && !isNew && txnForm.txn_type === "consumption") {
      const target = items.find((i) => String(i.id) === String(txnForm.item_id));
      if (target && Number(txnForm.qty) > target.current_stock) {
        return `Only ${target.current_stock} ${target.unit || "units"} available in stock`;
      }
    }
    return "";
  }

  async function saveTransaction(e) {
    e.preventDefault();
    setError("");
    const problem = txnProblem();
    if (problem) return setError(problem);
    setSaving(true);
    try {
      const isExp = txnForm.item_id === EXPENSE;
      const isEdit = modal === "editTxn";
      if (isEdit) {
        await client.put(`/api/inventory/transactions/${editingTxnId}`, {
          item_id: isExp ? null : Number(txnForm.item_id),
          space_id: txnForm.space_id ? Number(txnForm.space_id) : null,
          txn_type: isExp ? "expense" : txnForm.txn_type,
          qty: isExp ? null : Number(txnForm.qty),
          cost: isExp || txnForm.txn_type === "purchase" ? (txnForm.cost !== "" ? Number(txnForm.cost) : null) : null,
          vendor_name: txnForm.vendor_name.trim() || null,
          reference: txnForm.reference.trim() || null,
          note: txnForm.note.trim() || null,
        });
        toastSuccess("Transaction updated");
      } else if (isExp) {
        await client.post("/api/inventory/transactions", {
          item_id: null,
          space_id: txnForm.space_id ? Number(txnForm.space_id) : null,
          txn_type: "expense",
          cost: Number(txnForm.cost),
          vendor_name: txnForm.vendor_name.trim() || null,
          reference: txnForm.reference.trim() || null,
          note: txnForm.note.trim(),
        });
        toastSuccess("Expense recorded");
      } else {
        let itemId = Number(txnForm.item_id);
        if (txnForm.item_id === NEW_PRODUCT) {
          const np = txnForm.new_product;
          const res = await client.post("/api/inventory/items", {
            name: np.name.trim(),
            unit: np.unit.trim() || null,
            min_threshold: Number(np.min_threshold) || 0,
          });
          itemId = res.data.id;
          setTxnForm((f) => ({ ...f, item_id: String(itemId) }));
        }
        await client.post("/api/inventory/transactions", {
          item_id: itemId,
          space_id: txnForm.space_id ? Number(txnForm.space_id) : null,
          txn_type: txnForm.txn_type,
          qty: Number(txnForm.qty),
          cost: txnForm.txn_type === "purchase" && txnForm.cost !== "" ? Number(txnForm.cost) : null,
          vendor_name: txnForm.vendor_name.trim() || null,
          reference: txnForm.reference.trim() || null,
          note: txnForm.note.trim() || null,
        });
        toastSuccess("Transaction recorded");
      }
      setModal(null);
      await Promise.all([loadItems(), loadTransactions()]);
    } catch (err) {
      setError(errorMessage(err, "Could not save transaction"));
    } finally {
      setSaving(false);
    }
  }

  async function performDelete() {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.kind === "item") {
        const res = await client.delete(`/api/inventory/items/${deleteTarget.row.id}`);
        toastSuccess(res.data?.archived ? res.data.detail : "Product deleted");
      } else {
        await client.delete(`/api/inventory/transactions/${deleteTarget.row.id}`);
        toastSuccess("Transaction deleted");
      }
      setDeleteTarget(null);
      await Promise.all([loadItems(), loadTransactions()]);
    } catch (err) {
      toastError(err, "Delete failed");
      setDeleteTarget(null);
    }
  }

  const allSpaces = houses.flatMap((h) => h.spaces.map((s) => ({ ...s, house_name: h.name })));
  const productOptions = [
    ...items.map((i) => ({ value: String(i.id), label: i.name })),
    ...(modal === "transaction" ? [{ value: NEW_PRODUCT, label: "+ New product" }] : []),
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
    return [t.item_name, t.space_name, t.house_name, t.note, t.txn_type, t.vendor_name, t.reference]
      .some((v) => (v || "").toLowerCase().includes(txnQuery));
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

      {pageError && <div className="error-box">{pageError}</div>}

      {view === "inventory" && (
        <section className="card">
          <div className="inv-card-head">
            <h3>Products <span className="muted">({items.length})</span></h3>
            {canManage && <button type="button" onClick={() => openProductModal()}>+ Add product</button>}
          </div>
          <div className="staff-toolbar">
            <input className="staff-search" placeholder="Search product or unit..." value={productSearch} onChange={(e) => setProductSearch(e.target.value)} />
            <CustomDropdown allowCustom={false} value={productFilter} options={PRODUCT_FILTER_OPTIONS} onChange={(v) => setProductFilter(v)} />
          </div>
          <div className="scroll-card-body">
            <table className="staff-table">
              <thead>
                <tr><th>Name</th><th>Unit</th><th className="num">Current stock</th><th className="num">Threshold</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {visibleItems.map((i) => (
                  <Fragment key={i.id}>
                    <tr className={i.low_stock ? "low-stock-row" : ""} style={i.is_active === false ? { opacity: 0.55 } : undefined}>
                      <td>{i.name}{i.is_active === false ? " (archived)" : ""}</td>
                      <td>{i.unit || "-"}</td>
                      <td className="num">{i.current_stock}</td>
                      <td className="num">{i.min_threshold}</td>
                      <td>{i.low_stock ? <span className="low-stock-badge">LOW STOCK</span> : <span className="muted">In stock</span>}</td>
                      <td className="staff-actions">
                        {canManage && (
                          <>
                            <button type="button" className="secondary-btn row-btn" onClick={() => openUsage(i)}>Usage</button>
                            <button type="button" className="secondary-btn row-btn" onClick={() => openProductModal(i)}>
                              <Pencil size={12} /> Edit
                            </button>
                          </>
                        )}
                        {canDelete && (
                          <button type="button" className="secondary-btn row-btn" style={{ color: "var(--danger-solid)" }} onClick={() => setDeleteTarget({ kind: "item", row: i })} title="Delete / archive">
                            <Trash2 size={12} />
                          </button>
                        )}
                        <button type="button"
                          className={`secondary-btn row-btn${expandedItemId === i.id ? " is-open" : ""}`}
                          aria-expanded={expandedItemId === i.id} title="Stock history"
                          onClick={() => setExpandedItemId(expandedItemId === i.id ? null : i.id)}>
                          {expandedItemId === i.id ? "▴" : "▾"}
                        </button>
                      </td>
                    </tr>
                    {expandedItemId === i.id && (
                      <tr className="staff-detail-row">
                        <td colSpan={6}>
                          <div className="bill-detail">
                            <div className="staff-summary"><strong>{i.name}: full stock history</strong></div>
                            <table className="staff-table staff-history">
                              <thead>
                                <tr><th>Date &amp; time</th><th>Type</th><th>Room / location</th><th className="num">Qty</th><th className="num">Cost</th><th>Note</th></tr>
                              </thead>
                              <tbody>
                                {itemHistory(i.id).map((t) => (
                                  <tr key={t.id}>
                                    <td>{new Date(t.created_at).toLocaleString()}</td>
                                    <td><StatusBadge status={t.txn_type} /></td>
                                    <td>{t.space_name ? `${t.house_name} · ${t.space_name}` : "Common store"}</td>
                                    <td className="num">{t.txn_type === "purchase" ? `+${t.qty}` : `-${t.qty}`} {i.unit || ""}</td>
                                    <td className="num">{t.cost != null ? money(t.cost) : "—"}</td>
                                    <td>{[t.vendor_name, t.reference, t.note].filter(Boolean).join(" · ") || "-"}</td>
                                  </tr>
                                ))}
                                {itemHistory(i.id).length === 0 && (
                                  <tr><td colSpan={6} className="muted">No stock movements recorded for this product yet.</td></tr>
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
                    {items.length === 0 ? "No products yet." : "No products match your search or filter."}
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
            {canManage && <button type="button" onClick={openTransactionModal}>+ Record transaction</button>}
          </div>
          <div className="staff-toolbar">
            <input className="staff-search" placeholder="Search product, vendor, ref, room or note..." value={txnSearch} onChange={(e) => setTxnSearch(e.target.value)} />
            <CustomDropdown allowCustom={false} value={txnFilter} options={TXN_FILTER_OPTIONS} onChange={(v) => setTxnFilter(v)} />
          </div>
          <div className="scroll-card-body">
            <table className="staff-table">
              <thead>
                <tr><th>Product</th><th>Type</th><th className="num">Qty</th><th className="num">Cost</th><th>Location</th><th>Note / Ref</th><th>Date</th>{canManage && <th></th>}</tr>
              </thead>
              <tbody>
                {visibleTransactions.map((t) => (
                  <tr key={t.id}>
                    <td>{t.item_name || <span className="muted">General expense</span>}</td>
                    <td><StatusBadge status={t.txn_type} /></td>
                    <td className="num">{t.qty ?? "—"}</td>
                    <td className="num" style={{ fontWeight: 600 }}>{t.cost != null ? money(t.cost) : "—"}</td>
                    <td>{t.space_name ? `${t.house_name} · ${t.space_name}` : "Common store"}</td>
                    <td>{[t.vendor_name, t.reference, t.note].filter(Boolean).join(" · ") || "-"}</td>
                    <td>{new Date(t.created_at).toLocaleDateString()}</td>
                    {canManage && (
                      <td className="staff-actions">
                        <button type="button" className="secondary-btn row-btn" onClick={() => openEditTxnModal(t)} title="Edit">
                          <Pencil size={12} />
                        </button>
                        {canDelete && (
                          <button type="button" className="secondary-btn row-btn" style={{ color: "var(--danger-solid)" }} onClick={() => setDeleteTarget({ kind: "txn", row: t })} title="Delete">
                            <Trash2 size={12} />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {visibleTransactions.length === 0 && (
                  <tr><td colSpan={canManage ? 8 : 7} className="muted">
                    {transactions.length === 0 ? "No transactions recorded yet." : "No transactions match your search or filter."}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Modal
        open={modal === "usage" && Boolean(usageItem)}
        onClose={() => setModal(null)}
        title="Record Usage"
        size="sm"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" form="inv-usage-form" disabled={saving}>Record Usage</button>
          </>
        }
      >
        {usageItem && (
          <form id="inv-usage-form" onSubmit={saveUsage} className="ui-form-grid">
            {error && <div className="error-box full">{error}</div>}
            <p className="muted full" style={{ margin: 0 }}>{usageItem.name} · {usageItem.current_stock} {usageItem.unit || "units"} in stock</p>
            <div className="ui-field">
              <label>Quantity Used ({usageItem.unit || "units"}) *</label>
              <input type="number" min="0" step="any" value={usageForm.qty} onChange={(e) => setUsageForm({ ...usageForm, qty: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Room / Location</label>
              <CustomDropdown allowCustom={false} placeholder="Common store" value={usageForm.space_id} options={spaceOptions} onChange={(v) => setUsageForm({ ...usageForm, space_id: v || "" })} />
            </div>
            <div className="ui-field span-2">
              <label>Note</label>
              <input placeholder="Optional" value={usageForm.note} onChange={(e) => setUsageForm({ ...usageForm, note: e.target.value })} />
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={modal === "product"}
        onClose={() => setModal(null)}
        title={editingProductId ? "Edit Product" : "Add Product"}
        size="sm"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" form="inv-prod-form" disabled={saving}>{editingProductId ? "Save Changes" : "Add Product"}</button>
          </>
        }
      >
        <form id="inv-prod-form" onSubmit={saveProduct} className="ui-form-grid">
          {error && <div className="error-box full">{error}</div>}
          <div className="ui-field span-2">
            <label>Product Name *</label>
            <input placeholder="e.g. Bath soap" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Unit</label>
            <input placeholder="pcs / ltr / kg" value={productForm.unit} onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Low-stock Threshold</label>
            <input type="number" min="0" step="any" value={productForm.min_threshold} onChange={(e) => setProductForm({ ...productForm, min_threshold: e.target.value })} />
          </div>
          {editingProductId && (
            <div className="ui-field span-2">
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input type="checkbox" checked={productForm.is_active !== false} onChange={(e) => setProductForm({ ...productForm, is_active: e.target.checked })} style={{ width: "auto" }} />
                Active product
              </label>
            </div>
          )}
        </form>
      </Modal>

      <Modal
        open={modal === "transaction" || modal === "editTxn"}
        onClose={() => setModal(null)}
        title={modal === "editTxn" ? "Edit Transaction" : "Record Transaction"}
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setModal(null)}>Cancel</button>
            <button type="submit" form="inv-txn-form" disabled={saving}>{modal === "editTxn" ? "Save Changes" : "Record"}</button>
          </>
        }
      >
        <form id="inv-txn-form" onSubmit={saveTransaction} className="ui-form-grid">
          {error && <div className="error-box full">{error}</div>}
          <div className="ui-field span-2">
            <label>Product *</label>
            <CustomDropdown allowCustom={false} placeholder="Select product" value={txnForm.item_id || null} options={productOptions} onChange={(v) => setTxnForm({ ...txnForm, item_id: v })} />
          </div>
          {isNewProduct && (
            <>
              <div className="ui-field span-2">
                <label>New Product Name *</label>
                <input value={txnForm.new_product.name} onChange={(e) => setTxnForm({ ...txnForm, new_product: { ...txnForm.new_product, name: e.target.value } })} />
              </div>
              <div className="ui-field">
                <label>Unit</label>
                <input value={txnForm.new_product.unit} onChange={(e) => setTxnForm({ ...txnForm, new_product: { ...txnForm.new_product, unit: e.target.value } })} />
              </div>
              <div className="ui-field">
                <label>Low-stock Threshold</label>
                <input type="number" min="0" step="any" value={txnForm.new_product.min_threshold} onChange={(e) => setTxnForm({ ...txnForm, new_product: { ...txnForm.new_product, min_threshold: e.target.value } })} />
              </div>
            </>
          )}
          {!isExpense && (
            <>
              <div className="ui-field">
                <label>Type *</label>
                <CustomDropdown allowCustom={false} value={txnForm.txn_type} options={TXN_TYPE_OPTIONS} onChange={(v) => setTxnForm({ ...txnForm, txn_type: v })} />
              </div>
              <div className="ui-field">
                <label>Quantity *</label>
                <input type="number" min="0" step="any" value={txnForm.qty} onChange={(e) => setTxnForm({ ...txnForm, qty: e.target.value })} />
              </div>
            </>
          )}
          {(isExpense || txnForm.txn_type === "purchase") && (
            <div className="ui-field">
              <label>{isExpense ? "Amount (₹) *" : "Cost (₹)"}</label>
              <input type="number" min="0" step="0.01" value={txnForm.cost} onChange={(e) => setTxnForm({ ...txnForm, cost: e.target.value })} />
            </div>
          )}
          <div className="ui-field">
            <label>Location</label>
            <CustomDropdown allowCustom={false} placeholder="Common store" value={txnForm.space_id} options={spaceOptions} onChange={(v) => setTxnForm({ ...txnForm, space_id: v || "" })} />
          </div>
          <div className="ui-field">
            <label>Vendor (optional)</label>
            <input value={txnForm.vendor_name} onChange={(e) => setTxnForm({ ...txnForm, vendor_name: e.target.value })} />
          </div>
          <div className="ui-field">
            <label>Invoice / Ref (optional)</label>
            <input value={txnForm.reference} onChange={(e) => setTxnForm({ ...txnForm, reference: e.target.value })} />
          </div>
          <div className="ui-field span-2">
            <label>{isExpense ? "Description *" : "Note"}</label>
            <input placeholder={isExpense ? "What was this expense for?" : "Optional"} value={txnForm.note} onChange={(e) => setTxnForm({ ...txnForm, note: e.target.value })} />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === "item" ? "Delete / Archive Product" : "Delete Transaction"}
        message={deleteTarget?.kind === "item"
          ? `Delete "${deleteTarget.row.name}"? Products with transaction history will be archived instead.`
          : `Delete this ${deleteTarget?.row?.txn_type} transaction? Stock will be recalculated.`}
        confirmLabel="Delete"
        danger
        onConfirm={performDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
