
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { X } from "lucide-react";

import {
  devicesApi,
  type Category,
  type DevicePreset,
  type UserDevice,
  type Priority,
  type OperatingMode,
  type DeviceInput,
} from "../api/devicesApi";

import "../styles/devices.css";

type AddMode = "catalog" | "custom";

type DeviceForm = {
  title: string;
  category_id: string;
  power_watts: string;
  hours: string;
  priority: Priority;
  operating_mode: OperatingMode;
  allow_backup_power: boolean;
};

function emptyForm(): DeviceForm {
  return {
    title: "",
    category_id: "",
    power_watts: "",
    hours: "2",
    priority: "low",
    operating_mode: "scheduled",
    allow_backup_power: false,
  };
}

function readableCategory(name: string | null): string {
  if (!name) return "Other";

  const shortNames: Record<string, string> = {
    "Electronics & Workspace": "Electronics",
    "Kitchen Appliances": "Kitchen",
    "Large Home Appliances": "Household",
    "Climate & Heating": "Climate",
    "Household Appliances": "Household",
  };

  return shortNames[name] ?? name;
}

export default function Devices() {
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [presets, setPresets] = useState<DevicePreset[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(true);
  const [presetsError, setPresetsError] = useState("");

  const [addMode, setAddMode] = useState<AddMode>("catalog");
  const [presetSearch, setPresetSearch] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null);
  const [showPresetSuggestions, setShowPresetSuggestions] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<DeviceForm>(emptyForm());

  useEffect(() => {
    let mounted = true;

    Promise.all([
      devicesApi.getCategories(),
      devicesApi.getDevices(),
    ])
      .then(([categoryList, deviceList]) => {
        if (!mounted) return;

        setCategories(categoryList);
        setDevices(deviceList);
      })
      .catch((err: unknown) => {
        if (mounted) {
          setError(
            err instanceof Error
              ? err.message
              : "Loading failed"
          );
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    // The catalog is optional for manually created devices.
    // A catalog API error must not block the rest of the Devices page.
    devicesApi.getPresets()
      .then(list => {
        if (mounted) {
          setPresets(list);
          setPresetsError("");
        }
      })
      .catch((err: unknown) => {
        if (mounted) {
          setPresetsError(
            err instanceof Error ? err.message : "Unable to load device catalog."
          );
        }
      })
      .finally(() => {
        if (mounted) setPresetsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!modalOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        setModalOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modalOpen, busy]);

  async function reloadDevices() {
    setDevices(await devicesApi.getDevices());
  }

  function openAddModal() {
    setEditingId(null);
    setAddMode("catalog");
    setPresetSearch("");
    setSelectedPresetId(null);
    setShowPresetSuggestions(false);

    setForm({
      ...emptyForm(),
      category_id: String(categories[0]?.id ?? ""),
    });

    setFormError("");
    setModalOpen(true);
  }

  function openEditModal(device: UserDevice) {
    setEditingId(device.id);
    setAddMode("custom");
    setPresetSearch("");
    setSelectedPresetId(null);
    setShowPresetSuggestions(false);

    setForm({
      title: device.title,
      category_id: String(device.category_id ?? ""),
      power_watts: String(device.power_watts),
      hours: String(device.avg_duration_minutes / 60),
      priority: device.priority,
      operating_mode: device.operating_mode,
      allow_backup_power: device.allow_backup_power,
    });

    setFormError("");
    setModalOpen(true);
  }

  function choosePreset(preset: DevicePreset) {
    setSelectedPresetId(preset.id);
    setPresetSearch(preset.title);
    setShowPresetSuggestions(false);
    setForm({
      title: preset.title,
      category_id: String(preset.category_id),
      power_watts: String(preset.power_watts),
      hours: String(preset.avg_duration_minutes / 60),
      priority: preset.priority,
      operating_mode: preset.operating_mode,
      allow_backup_power: preset.allow_backup_power,
    });
    setFormError("");
  }

  function switchAddMode(mode: AddMode) {
    setAddMode(mode);
    setSelectedPresetId(null);
    setShowPresetSuggestions(false);
    setFormError("");

    if (mode === "custom") {
      setForm({
        ...emptyForm(),
        title: presetSearch.trim(),
        category_id: String(categories[0]?.id ?? ""),
      });
    } else {
      setPresetSearch("");
      setForm({
        ...emptyForm(),
        category_id: String(categories[0]?.id ?? ""),
      });
    }
  }

  const filteredPresets = presets
    .filter(preset => {
      const query = presetSearch.trim().toLocaleLowerCase();
      return (
        !query ||
        preset.title.toLocaleLowerCase().includes(query) ||
        preset.category_name.toLocaleLowerCase().includes(query)
      );
    })
    .slice(0, 8);

  async function saveDevice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const power = Number(form.power_watts);
    const hours = Number(form.hours);
    const categoryId = Number(form.category_id);
    const minutes = Math.round(hours * 60);

    if (editingId === null && addMode === "catalog" && selectedPresetId === null) {
      setFormError("Choose a device from the catalog or select Custom device.");
      return;
    }

    if (
      !form.title.trim() ||
      !categories.some(c => c.id === categoryId) ||
      !Number.isInteger(power) ||
      power < 1 ||
      !Number.isFinite(hours) ||
      hours <= 0 ||
      hours > 24 ||
      minutes < 1
    ) {
      setFormError(
        "Enter a device name, category, power and duration (up to 24 hours)."
      );
      return;
    }

    const payload: DeviceInput = {
      ...(editingId === null && addMode === "catalog" && selectedPresetId !== null
        ? { preset_id: selectedPresetId }
        : {}),
      title: form.title.trim(),
      category_id: categoryId,
      power_watts: power,
      avg_duration_minutes: minutes,
      priority: form.priority,
      operating_mode: form.operating_mode,
      allow_backup_power: form.allow_backup_power,
    };

    setBusy(true);
    setFormError("");

    try {
      if (editingId !== null) {
        await devicesApi.updateDevice(editingId, payload);
      } else {
        await devicesApi.addDevice(payload);
      }

      await reloadDevices();

      setModalOpen(false);
      setError("");
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Saving failed"
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(device: UserDevice) {
    setBusy(true);
    setError("");

    try {
      await devicesApi.updateDevice(device.id, {
        is_active: !device.is_active,
      });

      await reloadDevices();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Update failed"
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeDevice(device: UserDevice) {
    if (!window.confirm(`Delete "${device.title}"?`)) {
      return;
    }

    setBusy(true);
    setError("");

    try {
      await devicesApi.deleteDevice(device.id);
      await reloadDevices();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Delete failed"
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="devices-page">
      <main className="devices-main">
        <section className="devices-content" aria-label="Devices">

          {/* PAGE TITLE */}

          <div className="devices-page-title">
            <h1>Devices — Device Management</h1>
            <p>
              Manage your devices, monitor their power consumption,
              and organize energy usage efficiently.
            </p>
          </div>

          {/* ADD DEVICE */}

          <div className="devices-toolbar">
            <button
              type="button"
              className="devices-yellow-button"
              onClick={openAddModal}
              disabled={
                loading ||
                busy ||
                categories.length === 0
              }
            >
              + Add Device
            </button>
          </div>

          {error && (
            <p className="devices-error" role="alert">
              {error}
            </p>
          )}

          {/* DEVICES TABLE */}

          {loading ? (
            <p className="devices-message">
              Loading devices...
            </p>
          ) : (
            <div className="devices-table-scroll">
              <table className="devices-table">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="devices-heading-pill">
                        Device
                      </span>
                    </th>
                    <th scope="col">
                      <span className="devices-heading-pill">
                        Category
                      </span>
                    </th>
                    <th scope="col">
                      <span className="devices-heading-pill">
                        Power
                      </span>
                    </th>
                    <th scope="col">
                      <span className="devices-heading-pill">
                        Mode
                      </span>
                    </th>
                    <th scope="col">
                      <span className="devices-heading-pill">
                        Priority
                      </span>
                    </th>
                    <th scope="col">
                      <span className="devices-heading-pill">
                        Status
                      </span>
                    </th>
                    <th scope="col">
                      <span className="devices-heading-pill">
                        Action
                      </span>
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {devices.map(device => (
                    <tr key={device.id}>
                      <td>
                        <button
                          type="button"
                          className="devices-name-button"
                          title="Edit device"
                          disabled={busy}
                          onClick={() => openEditModal(device)}
                        >
                          {device.title}
                        </button>
                      </td>

                      <td>
                        {readableCategory(device.category_name)}
                      </td>

                      <td>
                        {device.power_watts} W
                      </td>

                      <td className="devices-capitalize">
                        {device.operating_mode}
                      </td>

                      <td className="devices-capitalize">
                        {device.priority}
                      </td>

                      <td>
                        <button
                          type="button"
                          disabled={busy}
                          className={`devices-status ${
                            device.is_active
                              ? "is-active"
                              : "is-inactive"
                          }`}
                          onClick={() => void toggleActive(device)}
                        >
                          {device.is_active
                            ? "Active"
                            : "Inactive"}
                        </button>
                      </td>

                      <td>
                        <button
                          type="button"
                          className="devices-delete-button"
                          disabled={busy}
                          onClick={() => void removeDevice(device)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}

                  {devices.length === 0 && (
                    <tr>
                      <td className="devices-empty" colSpan={7}>
                        No devices yet. Click + Add Device.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {/* ADD / EDIT MODAL */}

      {modalOpen && (
        <div
          className="devices-overlay"
          onMouseDown={event => {
            if (
              event.target === event.currentTarget &&
              !busy
            ) {
              setModalOpen(false);
            }
          }}
        >
          <section
            className={`devices-modal${editingId === null ? " devices-modal--add" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="devices-modal-title"
          >
            <button
              type="button"
              className="devices-close"
              aria-label="Close dialog"
              disabled={busy}
              onClick={() => setModalOpen(false)}
            >
              <X size={16} />
            </button>

            <h2 id="devices-modal-title">
              {editingId
                ? "Edit device"
                : "Add new device"}
            </h2>

            <form onSubmit={saveDevice}>

              {/* Catalog / custom switch (new devices only) */}
              {editingId === null && (
                <div className="devices-catalog-section">
                  <div className="devices-add-method" role="group" aria-label="Device creation method">
                    <button
                      type="button"
                      className={`devices-add-method-button${addMode === "catalog" ? " is-selected" : ""}`}
                      onClick={() => switchAddMode("catalog")}
                      aria-pressed={addMode === "catalog"}
                    >
                      From catalog
                    </button>
                    <button
                      type="button"
                      className={`devices-add-method-button${addMode === "custom" ? " is-selected" : ""}`}
                      onClick={() => switchAddMode("custom")}
                      aria-pressed={addMode === "custom"}
                    >
                      Custom device
                    </button>
                  </div>

                  {addMode === "catalog" && (
                    <div className="devices-catalog-search">
                      <label className="devices-field">
                        Search existing devices
                        <input
                          type="search"
                          autoFocus
                          autoComplete="off"
                          placeholder="Start typing (e.g. washing machine)"
                          value={presetSearch}
                          onFocus={() => setShowPresetSuggestions(true)}
                          onChange={event => {
                            setPresetSearch(event.target.value);
                            setSelectedPresetId(null);
                            setShowPresetSuggestions(true);
                            setForm({
                              ...emptyForm(),
                              category_id: String(categories[0]?.id ?? ""),
                            });
                          }}
                        />
                      </label>
                      {presetsLoading && <p className="devices-message">Loading catalog...</p>}
                      {presetsError && (
                        <p className="devices-error" role="alert">
                          Catalog unavailable: {presetsError}. You can still add a Custom device.
                        </p>
                      )}
                      {!presetsLoading && !presetsError && showPresetSuggestions && (
                        <div
                          className="devices-preset-list"
                          role="listbox"
                          aria-label="Matching device presets"
                        >
                          {filteredPresets.map(preset => (
                            <button
                              key={preset.id}
                              type="button"
                              className="devices-preset-option"
                              role="option"
                              aria-selected={selectedPresetId === preset.id}
                              title={`${preset.title} — ${preset.power_watts} W (${preset.category_name})`}
                              onClick={() => choosePreset(preset)}
                            >
                              <span className="devices-preset-option-text">
                                {preset.title} — {preset.power_watts} W ({preset.category_name})
                              </span>
                            </button>
                          ))}
                          {filteredPresets.length === 0 && (
                            <p className="devices-preset-empty">
                              No matching presets. Choose Custom device to add your own.
                            </p>
                          )}
                        </div>
                      )}
                      {selectedPresetId !== null && (
                        <p className="devices-message devices-preset-selected">
                          Preset selected. You can adjust any field below before saving.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* DEVICE NAME */}

              <label className="devices-field">
                Device name

                <input
                  autoFocus={editingId !== null || addMode === "custom"}
                  required
                  maxLength={150}
                  placeholder="Washing machine"
                  value={form.title}
                  onChange={e =>
                    setForm({
                      ...form,
                      title: e.target.value,
                    })
                  }
                />
              </label>

              {/* CATEGORY */}

              <label className="devices-field">
                Category

                <select
                  required
                  value={form.category_id}
                  onChange={e =>
                    setForm({
                      ...form,
                      category_id: e.target.value,
                    })
                  }
                >
                  <option value="" disabled>
                    Select category
                  </option>

                  {categories.map(category => (
                    <option
                      key={category.id}
                      value={category.id}
                    >
                      {category.name === "Large Home Appliances"
                        ? "Home appliances"
                        : readableCategory(category.name)}
                    </option>
                  ))}
                </select>
              </label>

              {/* POWER & DURATION */}

              <div className="devices-form-row">
                <label className="devices-field">
                  Power (W)

                  <input
                    required
                    type="number"
                    min="1"
                    step="1"
                    placeholder="2000"
                    value={form.power_watts}
                    onChange={e =>
                      setForm({
                        ...form,
                        power_watts: e.target.value,
                      })
                    }
                  />
                </label>

                <label className="devices-field">
                  Duration (hours/day)

                  <input
                    required
                    type="number"
                    min="0.02"
                    max="24"
                    step="any"
                    value={form.hours}
                    onChange={e =>
                      setForm({
                        ...form,
                        hours: e.target.value,
                      })
                    }
                  />
                </label>
              </div>

              {/* OPERATING MODE */}

              <fieldset className="devices-mode-fieldset">
                <legend>Operating mode</legend>

                {(
                  [
                    "continuous",
                    "scheduled",
                    "flexible",
                  ] as OperatingMode[]
                ).map(mode => (
                  <label
                    className="devices-radio"
                    key={mode}
                  >
                    <input
                      type="radio"
                      name="operating-mode"
                      checked={form.operating_mode === mode}
                      onChange={() =>
                        setForm({
                          ...form,
                          operating_mode: mode,
                        })
                      }
                    />
                    <span className="devices-capitalize">
                      {mode}
                    </span>
                  </label>
                ))}
              </fieldset>

              {/* PRIORITY */}

              <fieldset className="devices-priority-fieldset">
                <legend>Priority</legend>

                <div className="devices-priorities">
                  {(
                    ["low", "medium", "high"] as Priority[]
                  ).map(priority => (
                    <label
                      key={priority}
                      className={
                        form.priority === priority
                          ? "selected"
                          : ""
                      }
                    >
                      <input
                        type="radio"
                        name="priority"
                        checked={form.priority === priority}
                        onChange={() =>
                          setForm({
                            ...form,
                            priority,
                          })
                        }
                      />
                      {priority}
                    </label>
                  ))}
                </div>
              </fieldset>
              {/* FORM ERROR */}
<fieldset className="devices-backup-fieldset">
  <legend>Backup power</legend>

  <label className="devices-radio">
    <input
      type="checkbox"
      checked={form.allow_backup_power}
      onChange={e =>
        setForm(current => ({
          ...current,
          allow_backup_power: e.target.checked,
        }))
      }
    />
    <span>Allow Backup Power</span>
  </label>
</fieldset>

              {formError && (
                <p className="devices-error" role="alert">
                  {formError}
                </p>
              )}

              {/* SAVE */}

              <button
                type="submit"
                className="devices-yellow-button devices-save"
                disabled={busy}
              >
                {busy
                  ? "Saving..."
                  : editingId
                    ? "Save changes"
                    : "Save device"}
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
