import { useEffect, useState } from "react";
import client from "../api/client";
import CustomDropdown from "../components/CustomDropdown";
import PageTitle from "../components/PageTitle";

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
const ROOM_TYPE_PRESETS = ["Single", "Double", "Triple"];
const SERVICE_OPTIONS = ["Daily laundry", "Housekeeping", "Checkout housekeeping"];

function bathroomLabel(type) {
  if (type === "attached") return "Attached bath";
  if (type === "common") return "Common bath";
  return "No bathroom";
}

function bathSummary(type, name) {
  const label = bathroomLabel(type);
  return type === "none" || !name ? label : `${label}: ${name}`;
}

function emptySpace() {
  return {
    kind: "room",
    name: "",
    room_type: "",
    bathroom_type: "none",
    bathroom_name: "",
    service_types: [],
  };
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

function SpaceForm({ space, setSpace, roomTypeOptions, bathOptions, mode = "add" }) {
  const isAdd = mode === "add";
  const isRoom = space.kind === "room";
  return (
    <div className="space-form">
      <div className={isAdd ? "space-form-row" : "space-form-row single"}>
        {isAdd && (
          <CustomDropdown value={space.kind} options={KIND_OPTIONS} allowCustom={false}
            onChange={(v) => setSpace({ ...space, kind: v })} />
        )}
        <input placeholder="Name (e.g. Room 1)" value={space.name}
          onChange={(e) => setSpace({ ...space, name: e.target.value })} />
      </div>

      {isRoom && (
        <>
          <div className="space-form-row">
            <CustomDropdown placeholder="Room type" value={space.room_type} options={roomTypeOptions}
              onChange={(v) => setSpace({ ...space, room_type: v })} />
            <CustomDropdown value={space.bathroom_type} options={BATHROOM_OPTIONS} allowCustom={false}
              onChange={(v) => setSpace({ ...space, bathroom_type: v, bathroom_name: "" })} />
          </div>

          {space.bathroom_type === "attached" && (
            <div className="bath-detail">
              <span className="field-label">Attached bathroom details</span>
              <input placeholder={`Bathroom name (e.g. ${space.name || "Room 1"} Bath)`} value={space.bathroom_name}
                onChange={(e) => setSpace({ ...space, bathroom_name: e.target.value })} />
            </div>
          )}

          {space.bathroom_type === "common" && (
            <div className="bath-detail">
              <span className="field-label">Common bathroom this room shares</span>
              <CustomDropdown placeholder="Pick or add a common bathroom" value={space.bathroom_name}
                options={bathOptions} onChange={(v) => setSpace({ ...space, bathroom_name: v })} />
            </div>
          )}

          <div className="space-form-row single">
            <div className="bath-detail">
              <span className="field-label">Recurring services for this room</span>
              <CustomDropdown multi allowCustom={false} placeholder="Pick services for this room" value={space.service_types}
                options={SERVICE_OPTIONS} onChange={(v) => setSpace({ ...space, service_types: v })} />
              <span className="form-note">
                Daily laundry and Housekeeping start the day after check-in. Checkout housekeeping is created at checkout.
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function Houses() {
  const [houses, setHouses] = useState([]);
  const [houseSearch, setHouseSearch] = useState("");
  const [expanded, setExpanded] = useState(null);

  const [showAddHouse, setShowAddHouse] = useState(false);
  const [newHouse, setNewHouse] = useState(emptyHouse());
  const [pendingSpaces, setPendingSpaces] = useState([]);
  const [draftSpace, setDraftSpace] = useState(emptySpace());
  const [draftError, setDraftError] = useState("");
  const [editingTempId, setEditingTempId] = useState(null);

  const [showAddSpace, setShowAddSpace] = useState(false);
  const [newSpace, setNewSpace] = useState(emptySpace());
  const [newSpaceError, setNewSpaceError] = useState("");

  const [editing, setEditing] = useState(null);
  const [editError, setEditError] = useState("");

  async function loadHouses() {
    const res = await client.get("/api/houses");
    setHouses(res.data);
  }

  useEffect(() => { loadHouses(); }, []);

  const q = houseSearch.trim().toLowerCase();
  const visibleHouses = houses.filter((h) =>
    !q || h.name.toLowerCase().includes(q) || (h.building || "").toLowerCase().includes(q)
  );
  const buildingOptions = [...new Set(houses.map((h) => h.building).filter(Boolean))];
  const roomTypeOptions = [...new Set([
    ...ROOM_TYPE_PRESETS,
    ...houses.flatMap((h) => h.spaces.map((s) => s.room_type)).filter(Boolean),
  ])];

  function commitDraft() {
    const err = validateSpace(draftSpace);
    if (err) {
      setDraftError(err);
      return;
    }
    setDraftError("");
    if (editingTempId) {
      setPendingSpaces((prev) => prev.map((s) => (s._tempId === editingTempId ? { ...draftSpace, _tempId: editingTempId } : s)));
      setEditingTempId(null);
    } else {
      setPendingSpaces((prev) => [...prev, { ...draftSpace, _tempId: `${Date.now()}-${Math.random()}` }]);
    }
    setDraftSpace(emptySpace());
  }

  function editDraftSpace(s) {
    const { _tempId, ...rest } = s;
    setDraftSpace(rest);
    setEditingTempId(_tempId);
    setDraftError("");
  }

  function cancelDraftEdit() {
    setEditingTempId(null);
    setDraftSpace(emptySpace());
    setDraftError("");
  }

  function removeDraftSpace(tempId) {
    setPendingSpaces((prev) => prev.filter((s) => s._tempId !== tempId));
    if (editingTempId === tempId) cancelDraftEdit();
  }

  function resetAddHouseForm() {
    setNewHouse(emptyHouse());
    setPendingSpaces([]);
    cancelDraftEdit();
  }

  async function createHouse(e) {
    e.preventDefault();
    if (!newHouse.name.trim()) return;
    await client.post("/api/houses", {
      name: newHouse.name.trim(),
      building: newHouse.building.trim() || null,
      floor: newHouse.floor.trim() || null,
      address: newHouse.address.trim() || null,
      spaces: pendingSpaces.map(({ _tempId, ...s }) => toSpacePayload(s)),
    });
    resetAddHouseForm();
    setShowAddHouse(false);
    loadHouses();
  }

  function openHouse(houseId) {
    const next = expanded === houseId ? null : houseId;
    setExpanded(next);
    setShowAddSpace(false);
    setNewSpace(emptySpace());
    setNewSpaceError("");
    setEditing(null);
    setEditError("");
  }

  async function addSpace(houseId) {
    const err = validateSpace(newSpace);
    if (err) {
      setNewSpaceError(err);
      return;
    }
    setNewSpaceError("");
    await client.post(`/api/houses/${houseId}/spaces`, toSpacePayload(newSpace));
    setNewSpace(emptySpace());
    setShowAddSpace(false);
    loadHouses();
  }

  function startEditSpace(house, s) {
    setShowAddSpace(false);
    setEditError("");
    setEditing({
      id: s.id,
      houseId: house.id,
      form: {
        kind: s.kind,
        name: s.name,
        room_type: s.room_type || "",
        bathroom_type: s.bathroom_type || "none",
        bathroom_name: bathNameOf(house, s),
        service_types: servicesOf(s),
      },
    });
  }

  async function saveEditSpace() {
    const err = validateSpace(editing.form);
    if (err) {
      setEditError(err);
      return;
    }
    setEditError("");
    await client.put(`/api/houses/spaces/${editing.id}`, toSpaceUpdate(editing.form));
    setEditing(null);
    loadHouses();
  }

  async function deleteSpace(spaceId) {
    await client.delete(`/api/houses/spaces/${spaceId}`);
    if (editing?.id === spaceId) setEditing(null);
    loadHouses();
  }

  async function deleteHouse(houseId, houseName) {
    if (!window.confirm(`Delete "${houseName}" and all its rooms? This cannot be undone.`)) return;
    try {
      await client.delete(`/api/houses/${houseId}`);
      if (expanded === houseId) setExpanded(null);
      loadHouses();
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (err.response?.status === 400 && detail) {
        if (window.confirm(`${detail}\n\nDelete it anyway, along with that booking history?`)) {
          await client.delete(`/api/houses/${houseId}?force=true`);
          if (expanded === houseId) setExpanded(null);
          loadHouses();
        }
      } else {
        alert(detail || "Could not delete this house.");
      }
    }
  }

  return (
    <div>
      <PageTitle title="Houses & Room Setup">
        <button onClick={() => setShowAddHouse((v) => !v)}>
          {showAddHouse ? "Cancel" : "+ Add house"}
        </button>
      </PageTitle>

      <input className="house-search" placeholder="Search houses by name or building..."
        value={houseSearch} onChange={(e) => setHouseSearch(e.target.value)} />

      {showAddHouse && (
        <div className="inline-panel">
          <form className="house-form" onSubmit={createHouse}>
            <div className="house-form-row">
              <div className="field">
                <span className="field-label">Building</span>
                <CustomDropdown placeholder="Select or add building" value={newHouse.building}
                  options={buildingOptions} onChange={(v) => setNewHouse({ ...newHouse, building: v })} />
              </div>
              <div className="field">
                <span className="field-label">House name</span>
                <input placeholder="House 2" value={newHouse.name}
                  onChange={(e) => setNewHouse({ ...newHouse, name: e.target.value })} />
              </div>
              <div className="field">
                <span className="field-label">Floor</span>
                <input type="number" placeholder="e.g. 2" value={newHouse.floor}
                  onChange={(e) => setNewHouse({ ...newHouse, floor: e.target.value })} />
              </div>
            </div>

            <div className="field">
              <span className="field-label">Address / location</span>
              <input placeholder="12 Lake View Road, Ooty" value={newHouse.address}
                onChange={(e) => setNewHouse({ ...newHouse, address: e.target.value })} />
            </div>

            <div className="inline-panel-section">
              <h4>Set up its rooms now (add as many as you like, then create the house)</h4>

              {pendingSpaces.length > 0 && (
                <div className="pending-space-list">
                  {pendingSpaces.map((s) => (
                    <div className="pending-space-chip" key={s._tempId}>
                      <span>
                        <strong>{s.name}</strong> · {s.kind}
                        {s.kind === "room" && ` · ${bathSummary(s.bathroom_type, s.bathroom_name)}`}
                        {s.kind === "room" && s.service_types.length > 0 &&
                          ` · ${s.service_types.length} service(s)`}
                      </span>
                      <span className="tile-actions">
                        <button type="button" className="link-btn" onClick={() => editDraftSpace(s)}>Edit</button>
                        <button type="button" className="link-btn danger" onClick={() => removeDraftSpace(s._tempId)}>Remove</button>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {draftError && <div className="error-box" style={{ marginBottom: 10 }}>{draftError}</div>}

              <SpaceForm space={draftSpace} setSpace={setDraftSpace} roomTypeOptions={roomTypeOptions}
                bathOptions={commonBathOptions(pendingSpaces)} />

              <div className="tile-actions" style={{ marginTop: 10 }}>
                <button type="button" className="secondary-btn" onClick={commitDraft}>
                  {editingTempId ? "Save changes to this space" : "+ Add this to the house"}
                </button>
                {editingTempId && (
                  <button type="button" className="link-btn" onClick={cancelDraftEdit}>Cancel edit</button>
                )}
              </div>
            </div>

            <div className="modal-actions">
              <button type="button" className="link-btn" onClick={() => { setShowAddHouse(false); resetAddHouseForm(); }}>Cancel</button>
              <button type="submit">
                Create house{pendingSpaces.length > 0 ? ` with ${pendingSpaces.length} space(s)` : ""}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="house-list">
        {visibleHouses.length === 0 && (
          <p className="muted">{houses.length === 0 ? "No houses yet." : "No houses match that search."}</p>
        )}
        {visibleHouses.length > 0 && (
        <div className="scroll-card-body">
        <table className="house-table">
          <thead>
            <tr>
              <th>House</th>
              <th>Building</th>
              <th>Floor</th>
              <th className="num">Rooms</th>
              <th></th>
            </tr>
          </thead>
        {visibleHouses.map((house) => {
          const isOpen = expanded === house.id;
          const roomCount = house.spaces.filter((s) => s.kind === "room").length;
          return (
            <tbody key={house.id}>
              <tr className="house-row" onClick={() => openHouse(house.id)}>
                <td><strong>{house.name}</strong></td>
                <td>{house.building ? <span className="building-badge">{house.building}</span> : <span className="muted">—</span>}</td>
                <td>{house.floor ? <span className="floor-badge">Floor {house.floor}</span> : <span className="muted">—</span>}</td>
                <td className="num">{roomCount}</td>
                <td className="house-row-actions">
                  <button
                    type="button"
                    className="link-btn danger"
                    onClick={(e) => { e.stopPropagation(); deleteHouse(house.id, house.name); }}
                  >
                    Remove house
                  </button>
                  <button type="button" className="chevron-btn" aria-label={isOpen ? "Collapse" : "Expand"}>
                    {isOpen ? "▲" : "▼"}
                  </button>
                </td>
              </tr>

              {isOpen && (
              <tr className="house-body-row">
                <td colSpan={5}>
                <div className="house-body">
                  <div className="space-grid">
                    {house.spaces.filter((s) => !isAttachedBath(s)).map((s) => (
                      <div className="space-tile" key={s.id}>
                        <div className="space-tile-top">
                          <span className="space-name">{s.name}</span>
                          <span className="tile-actions">
                            <button type="button" className="link-btn" onClick={() => startEditSpace(house, s)}>Edit</button>
                            <button type="button" className="link-btn danger" onClick={() => deleteSpace(s.id)}>Remove</button>
                          </span>
                        </div>
                        <div className="space-meta">
                          {s.kind === "room" ? (s.room_type || "Room") : s.kind}
                        </div>
                        {s.kind === "room" && (
                          <>
                            <span className={`bathroom-tag ${s.bathroom_type}`}>{bathroomLabel(s.bathroom_type)}</span>
                            {bathNameOf(house, s) && <div className="space-meta">{bathNameOf(house, s)}</div>}
                            {servicesOf(s).length > 0 && (
                              <div className="space-meta">{servicesOf(s).join(" · ")}</div>
                            )}
                          </>
                        )}
                      </div>
                    ))}
                  </div>

                  {editing && editing.houseId === house.id && (
                    <div className="inline-panel" style={{ marginTop: 14 }}>
                      <h4 className="panel-title">Edit {editing.form.name}</h4>
                      {editError && <div className="error-box" style={{ marginBottom: 10 }}>{editError}</div>}
                      <SpaceForm mode="edit" space={editing.form}
                        setSpace={(f) => setEditing({ ...editing, form: f })}
                        roomTypeOptions={roomTypeOptions} bathOptions={commonBathOptions(house.spaces)} />
                      <div className="modal-actions">
                        <button type="button" className="link-btn" onClick={() => setEditing(null)}>Cancel</button>
                        <button type="button" onClick={saveEditSpace}>Save changes</button>
                      </div>
                    </div>
                  )}

                  <div className="page-header-row" style={{ marginTop: 14, justifyContent: "flex-end" }}>
                    <button onClick={() => { setShowAddSpace((v) => !v); setNewSpaceError(""); setEditing(null); }}>
                      {showAddSpace ? "Cancel" : "+ Add room"}
                    </button>
                  </div>

                  {showAddSpace && (
                    <div className="inline-panel">
                      {newSpaceError && <div className="error-box" style={{ marginBottom: 10 }}>{newSpaceError}</div>}
                      <SpaceForm space={newSpace} setSpace={setNewSpace} roomTypeOptions={roomTypeOptions}
                        bathOptions={commonBathOptions(house.spaces)} />
                      <div className="modal-actions">
                        <button type="button" className="link-btn" onClick={() => setShowAddSpace(false)}>Cancel</button>
                        <button type="button" onClick={() => addSpace(house.id)}>Add</button>
                      </div>
                    </div>
                  )}
                </div>
                </td>
              </tr>
              )}
            </tbody>
          );
        })}
        </table>
        </div>
        )}
      </div>
    </div>
  );
}
