import { Fragment, useEffect, useState } from "react";
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import client from "../api/client";
import CustomDropdown from "../components/CustomDropdown";
import PageTitle from "../components/PageTitle";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { errorMessage } from "../utils/errors";

const KIND_OPTIONS = [
  { value: "room", label: "Room" },
  { value: "hall", label: "Hall" },
  { value: "bathroom", label: "Bathroom" },
];
const BATHROOM_OPTIONS = [
  { value: "attached", label: "Attached bathroom" },
  { value: "common", label: "Common bathroom" },
  { value: "none", label: "No bathroom" },
];
const ROOM_TYPE_PRESETS = ["Single", "Double", "Triple", "Deluxe"];
const SERVICE_OPTIONS = ["Daily laundry", "Housekeeping", "Checkout housekeeping"];

function bathroomLabel(type) {
  if (type === "attached") return "Attached bath";
  if (type === "common") return "Common bath";
  return "No bathroom";
}

function emptySpace() {
  return { kind: "room", name: "", room_type: "", bathroom_type: "none", bathroom_name: "", service_types: [] };
}

function emptyHouse() {
  return { name: "", building: "", floor: "", address: "" };
}

function isAttachedBath(s) {
  return s.kind === "bathroom" && s.bathroom_type === "attached";
}

function validateSpace(s) {
  if (!s.name.trim()) return "Enter a name for this space";
  if (s.kind === "room" && s.bathroom_type === "common" && !s.bathroom_name.trim()) {
    return "Choose or add the common bathroom this room shares";
  }
  return "";
}

function toSpacePayload(s) {
  const isRoom = s.kind === "room";
  return {
    kind: s.kind,
    name: s.name.trim(),
    room_type: isRoom && s.room_type ? s.room_type : null,
    bathroom_type: isRoom ? s.bathroom_type : "none",
    bathroom_name: isRoom && s.bathroom_type !== "none" ? s.bathroom_name.trim() : null,
    is_bookable: isRoom,
    service_types: isRoom ? s.service_types : [],
  };
}

function toSpaceUpdate(s) {
  if (s.kind !== "room") return { name: s.name.trim() };
  return {
    name: s.name.trim(),
    room_type: s.room_type || null,
    bathroom_type: s.bathroom_type,
    bathroom_name: s.bathroom_type === "none" ? null : s.bathroom_name.trim(),
    service_types: s.service_types,
  };
}

function commonBathOptions(spaces) {
  const names = spaces.flatMap((s) => {
    if (s.kind === "bathroom" && s.bathroom_type !== "attached") return [s.name];
    if (s.kind === "room" && s.bathroom_type === "common") return [s.bathroom_name];
    return [];
  });
  return [...new Set(names.filter(Boolean))];
}

function bathNameOf(house, space) {
  if (space.kind !== "room" || !space.parent_space_id) return "";
  return house.spaces.find((x) => x.id === space.parent_space_id)?.name || "";
}

function servicesOf(space) {
  return (space.service_types || "").split(",").filter(Boolean);
}

function SpaceFields({ space, setSpace, roomTypeOptions, bathOptions, mode = "add" }) {
  const isRoom = space.kind === "room";
  return (
    <div className="ui-form-grid">
      {mode === "add" && (
        <div className="ui-field">
          <label>Space Kind</label>
          <CustomDropdown value={space.kind} options={KIND_OPTIONS} allowCustom={false} onChange={(v) => setSpace({ ...space, kind: v })} />
        </div>
      )}
      <div className={`ui-field${mode === "edit" ? " span-2" : ""}`}>
        <label>Name *</label>
        <input placeholder="e.g. Room 101" value={space.name} onChange={(e) => setSpace({ ...space, name: e.target.value })} />
      </div>
      {isRoom && (
        <>
          <div className="ui-field">
            <label>Room Type</label>
            <CustomDropdown placeholder="Room type" value={space.room_type} options={roomTypeOptions} onChange={(v) => setSpace({ ...space, room_type: v })} />
          </div>
          <div className="ui-field">
            <label>Bathroom</label>
            <CustomDropdown value={space.bathroom_type} options={BATHROOM_OPTIONS} allowCustom={false} onChange={(v) => setSpace({ ...space, bathroom_type: v, bathroom_name: "" })} />
          </div>
          {space.bathroom_type === "attached" && (
            <div className="ui-field span-2">
              <label>Attached Bathroom Name (optional)</label>
              <input placeholder={`e.g. ${space.name || "Room 101"} Bath`} value={space.bathroom_name} onChange={(e) => setSpace({ ...space, bathroom_name: e.target.value })} />
            </div>
          )}
          {space.bathroom_type === "common" && (
            <div className="ui-field span-2">
              <label>Shared Common Bathroom *</label>
              <CustomDropdown placeholder="Pick or add a common bathroom" value={space.bathroom_name} options={bathOptions} onChange={(v) => setSpace({ ...space, bathroom_name: v })} />
            </div>
          )}
          <div className="ui-field span-2">
            <label>Recurring Services</label>
            <CustomDropdown multi allowCustom={false} placeholder="Pick services for this room" value={space.service_types} options={SERVICE_OPTIONS} onChange={(v) => setSpace({ ...space, service_types: v })} />
          </div>
        </>
      )}
    </div>
  );
}

export default function Houses() {
  const [houses, setHouses] = useState([]);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [error, setError] = useState("");

  const [showAddHouse, setShowAddHouse] = useState(false);
  const [newHouse, setNewHouse] = useState(emptyHouse());
  const [pendingSpaces, setPendingSpaces] = useState([]);
  const [draftSpace, setDraftSpace] = useState(emptySpace());
  const [draftError, setDraftError] = useState("");

  const [spaceModal, setSpaceModal] = useState(null); // { mode: "add"|"edit", house, spaceId?, form }
  const [spaceError, setSpaceError] = useState("");

  const [confirmState, setConfirmState] = useState(null); // { kind: "house"|"houseForce"|"space", id, name, msg }
  const [busy, setBusy] = useState(false);

  async function loadHouses() {
    try {
      const res = await client.get("/api/houses");
      setHouses(res.data);
      if (res.data.length && expanded === null) setExpanded(res.data[0].id);
    } catch (err) {
      setError(errorMessage(err, "Could not load properties"));
    }
  }

  useEffect(() => { loadHouses(); }, []);

  const q = search.trim().toLowerCase();
  const visibleHouses = houses.filter((h) => !q || h.name.toLowerCase().includes(q) || (h.building || "").toLowerCase().includes(q));
  const buildingOptions = [...new Set(houses.map((h) => h.building).filter(Boolean))];
  const roomTypeOptions = [...new Set([...ROOM_TYPE_PRESETS, ...houses.flatMap((h) => h.spaces.map((s) => s.room_type)).filter(Boolean)])];

  function addDraft() {
    const err = validateSpace(draftSpace);
    if (err) return setDraftError(err);
    setDraftError("");
    setPendingSpaces((prev) => [...prev, { ...draftSpace, _tempId: `${Date.now()}-${Math.random()}` }]);
    setDraftSpace(emptySpace());
  }

  async function createHouse(e) {
    e.preventDefault();
    setError("");
    if (!newHouse.name.trim()) return setDraftError("Enter a property name");
    try {
      const res = await client.post("/api/houses", {
        name: newHouse.name.trim(),
        building: newHouse.building.trim() || null,
        floor: newHouse.floor.trim() || null,
        address: newHouse.address.trim() || null,
        spaces: pendingSpaces.map(({ _tempId, ...s }) => toSpacePayload(s)),
      });
      setShowAddHouse(false);
      setNewHouse(emptyHouse());
      setPendingSpaces([]);
      setDraftSpace(emptySpace());
      setDraftError("");
      await loadHouses();
      setExpanded(res.data.id);
    } catch (err) {
      setDraftError(errorMessage(err, "Could not create property"));
    }
  }

  async function saveSpaceModal(e) {
    e.preventDefault();
    if (!spaceModal) return;
    const err = validateSpace(spaceModal.form);
    if (err) return setSpaceError(err);
    setSpaceError("");
    try {
      if (spaceModal.mode === "add") {
        await client.post(`/api/houses/${spaceModal.house.id}/spaces`, toSpacePayload(spaceModal.form));
      } else {
        await client.put(`/api/houses/spaces/${spaceModal.spaceId}`, toSpaceUpdate(spaceModal.form));
      }
      setSpaceModal(null);
      await loadHouses();
    } catch (err2) {
      setSpaceError(errorMessage(err2, "Could not save space"));
    }
  }

  async function handleConfirm() {
    if (!confirmState) return;
    setBusy(true);
    setError("");
    try {
      if (confirmState.kind === "space") {
        await client.delete(`/api/houses/spaces/${confirmState.id}`);
        setConfirmState(null);
        await loadHouses();
      } else if (confirmState.kind === "houseForce") {
        await client.delete(`/api/houses/${confirmState.id}?force=true`);
        if (expanded === confirmState.id) setExpanded(null);
        setConfirmState(null);
        await loadHouses();
      } else {
        await client.delete(`/api/houses/${confirmState.id}`);
        if (expanded === confirmState.id) setExpanded(null);
        setConfirmState(null);
        await loadHouses();
      }
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (confirmState.kind === "house" && err.response?.status === 400 && detail) {
        setConfirmState({
          kind: "houseForce",
          id: confirmState.id,
          name: confirmState.name,
          msg: `${detail} Delete "${confirmState.name}" anyway along with its booking history?`,
        });
      } else {
        setConfirmState(null);
        setError(errorMessage(err, "Delete failed"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageTitle title="Houses & Rooms">
        <button type="button" onClick={() => { setDraftError(""); setShowAddHouse(true); }}>
          <Plus size={15} /> Add House
        </button>
      </PageTitle>

      {error && <div className="error-box">{error}</div>}

      <section className="ui-card ui-card-fill">
        <div className="ui-toolbar">
          <div className="ui-toolbar-left">
            <div className="ui-search-wrap">
              <span className="ui-search-icon"><Search size={15} /></span>
              <input placeholder="Search houses by name or building…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          <div className="ui-toolbar-right">
            <span className="ui-card-count">{visibleHouses.length} propert{visibleHouses.length === 1 ? "y" : "ies"}</span>
          </div>
        </div>

        <div className="ui-card-body">
          {visibleHouses.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No properties yet"
              description="Add a house or building to start configuring rooms and amenities."
              action={<button type="button" onClick={() => setShowAddHouse(true)}><Plus size={14} /> Add House</button>}
            />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Building</th>
                  <th>Floor</th>
                  <th className="num">Rooms</th>
                  <th className="actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleHouses.map((house) => {
                  const isOpen = expanded === house.id;
                  const rooms = house.spaces.filter((s) => !isAttachedBath(s));
                  const roomCount = house.spaces.filter((s) => s.kind === "room").length;
                  return (
                    <Fragment key={house.id}>
                      <tr className={`clickable${isOpen ? " selected" : ""}`} onClick={() => setExpanded(isOpen ? null : house.id)}>
                        <td><strong>{house.name}</strong>{house.address ? <div className="muted" style={{ fontSize: 12 }}>{house.address}</div> : null}</td>
                        <td>{house.building ? <span className="building-badge">{house.building}</span> : <span className="muted">—</span>}</td>
                        <td>{house.floor ? `Floor ${house.floor}` : <span className="muted">—</span>}</td>
                        <td className="num" style={{ fontWeight: 700 }}>{roomCount}</td>
                        <td className="actions">
                          <div className="ui-row-actions" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              className="ui-btn-sm ui-btn-ghost"
                              onClick={() => { setSpaceError(""); setSpaceModal({ mode: "add", house, form: emptySpace() }); }}
                            >
                              <Plus size={13} /> Add Room
                            </button>
                            <button
                              type="button"
                              className="ui-btn-sm ui-btn-ghost"
                              style={{ color: "var(--danger-solid)" }}
                              onClick={() => setConfirmState({ kind: "house", id: house.id, name: house.name, msg: `Delete "${house.name}" and all its rooms? This cannot be undone.` })}
                            >
                              <Trash2 size={13} />
                            </button>
                            <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => setExpanded(isOpen ? null : house.id)} aria-label="Toggle rooms">
                              {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={5} style={{ padding: 14, background: "var(--bg-subtle)" }}>
                            {rooms.length === 0 ? (
                              <p className="muted" style={{ margin: 0 }}>No spaces added to this property yet.</p>
                            ) : (
                              <div className="ui-card">
                                <table className="ui-table">
                                  <thead>
                                    <tr><th>Space Name</th><th>Kind / Type</th><th>Bathroom</th><th>Services</th><th className="actions">Actions</th></tr>
                                  </thead>
                                  <tbody>
                                    {rooms.map((s) => (
                                      <tr key={s.id}>
                                        <td style={{ fontWeight: 600 }}>{s.name}</td>
                                        <td>{s.kind === "room" ? (s.room_type || "Room") : s.kind}</td>
                                        <td>
                                          {s.kind === "room" ? (
                                            <span className="status-badge status-clean">
                                              {bathroomLabel(s.bathroom_type)}{bathNameOf(house, s) ? `: ${bathNameOf(house, s)}` : ""}
                                            </span>
                                          ) : "—"}
                                        </td>
                                        <td className="muted" style={{ fontSize: 12.5 }}>{servicesOf(s).join(" · ") || "—"}</td>
                                        <td className="actions">
                                          <div className="ui-row-actions">
                                            <button
                                              type="button"
                                              className="ui-btn-sm ui-btn-ghost"
                                              onClick={() => {
                                                setSpaceError("");
                                                setSpaceModal({
                                                  mode: "edit", house, spaceId: s.id,
                                                  form: {
                                                    kind: s.kind, name: s.name, room_type: s.room_type || "",
                                                    bathroom_type: s.bathroom_type || "none",
                                                    bathroom_name: bathNameOf(house, s),
                                                    service_types: servicesOf(s),
                                                  },
                                                });
                                              }}
                                            >
                                              <Pencil size={13} /> Edit
                                            </button>
                                            <button
                                              type="button"
                                              className="ui-btn-sm ui-btn-ghost"
                                              style={{ color: "var(--danger-solid)" }}
                                              onClick={() => setConfirmState({ kind: "space", id: s.id, name: s.name, msg: `Remove "${s.name}" from ${house.name}?` })}
                                            >
                                              <Trash2 size={13} />
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <Modal
        open={showAddHouse}
        onClose={() => setShowAddHouse(false)}
        title="Add New Property"
        size="wide"
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setShowAddHouse(false)}>Cancel</button>
            <button type="submit" form="add-house-form">
              Create House{pendingSpaces.length ? ` (${pendingSpaces.length} spaces)` : ""}
            </button>
          </>
        }
      >
        <form id="add-house-form" onSubmit={createHouse} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {draftError && <div className="error-box">{draftError}</div>}
          <div className="ui-form-grid cols-3">
            <div className="ui-field">
              <label>Building</label>
              <CustomDropdown placeholder="Select or add" value={newHouse.building} options={buildingOptions} onChange={(v) => setNewHouse({ ...newHouse, building: v })} />
            </div>
            <div className="ui-field">
              <label>House Name *</label>
              <input placeholder="e.g. Rockfort Villa" value={newHouse.name} onChange={(e) => setNewHouse({ ...newHouse, name: e.target.value })} />
            </div>
            <div className="ui-field">
              <label>Floor</label>
              <input type="number" placeholder="e.g. 2" value={newHouse.floor} onChange={(e) => setNewHouse({ ...newHouse, floor: e.target.value })} />
            </div>
            <div className="ui-field span-3">
              <label>Address / Location</label>
              <textarea rows={2} placeholder="Street address, city" value={newHouse.address} onChange={(e) => setNewHouse({ ...newHouse, address: e.target.value })} style={{ minHeight: 54 }} />
            </div>
          </div>

          <div className="inline-panel" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 13 }}>Pre-add Rooms / Spaces</strong>
              <span className="muted" style={{ fontSize: 12 }}>{pendingSpaces.length} queued</span>
            </div>
            {pendingSpaces.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {pendingSpaces.map((s) => (
                  <span key={s._tempId} className="status-badge status-active" style={{ padding: "5px 10px" }}>
                    {s.name} ({s.kind})
                    <button type="button" className="link-btn danger" style={{ padding: "0 0 0 4px" }} onClick={() => setPendingSpaces((p) => p.filter((x) => x._tempId !== s._tempId))}>×</button>
                  </span>
                ))}
              </div>
            )}
            <SpaceFields space={draftSpace} setSpace={setDraftSpace} roomTypeOptions={roomTypeOptions} bathOptions={commonBathOptions(pendingSpaces)} />
            <div>
              <button type="button" className="ui-btn-sm ui-btn-ghost" onClick={addDraft}>
                <Plus size={14} /> Add space to queue
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(spaceModal)}
        onClose={() => setSpaceModal(null)}
        title={spaceModal?.mode === "edit" ? `Edit ${spaceModal.form.name}` : `Add Room / Space — ${spaceModal?.house?.name || ""}`}
        footer={
          <>
            <button type="button" className="ui-btn-ghost" onClick={() => setSpaceModal(null)}>Cancel</button>
            <button type="submit" form="space-modal-form">{spaceModal?.mode === "edit" ? "Save Changes" : "Add Space"}</button>
          </>
        }
      >
        {spaceModal && (
          <form id="space-modal-form" onSubmit={saveSpaceModal} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {spaceError && <div className="error-box">{spaceError}</div>}
            <SpaceFields
              mode={spaceModal.mode}
              space={spaceModal.form}
              setSpace={(f) => setSpaceModal({ ...spaceModal, form: f })}
              roomTypeOptions={roomTypeOptions}
              bathOptions={commonBathOptions(spaceModal.house.spaces)}
            />
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.kind === "space" ? "Remove Space" : "Delete Property"}
        message={confirmState?.msg}
        confirmLabel={confirmState?.kind === "houseForce" ? "Delete Everything" : "Delete"}
        danger
        busy={busy}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
