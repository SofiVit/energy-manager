
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Zap, ArrowLeft } from "lucide-react";

import {
  devicesApi,
  type Category,
  type DevicePreset,
  type OperatingMode,
  type Priority,
} from "../api/devicesApi";

import {
  sourcesApi,
  type SourceType,
} from "../api/sourcesApi";

import { markOnboardingComplete } from "../api/authApi";
import "../styles/onboarding.css";

type DeviceChoice = "catalog" | "custom";

export default function Onboarding() {
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [categories, setCategories] = useState<Category[]>([]);
  const [presets, setPresets] = useState<DevicePreset[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(true);
  const [presetsError, setPresetsError] = useState("");
  const [deviceChoice, setDeviceChoice] = useState<DeviceChoice>("catalog");
  const [presetSearch, setPresetSearch] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null);
  const [showPresetSuggestions, setShowPresetSuggestions] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const deviceSaved = useRef(false);
  const [deviceSavedToBackend, setDeviceSavedToBackend] = useState(false);

  // DEVICE FORM
  const [device, setDevice] = useState({
    title: "",
    category_id: "",
    power_watts: "",
    hours: "2",
    priority: "low" as Priority,
    operating_mode: "scheduled" as OperatingMode,
    allow_backup_power: false,
  });

  // SOURCE FORM
  const [source, setSource] = useState({
    title: "",
    type: "station" as SourceType,
    capacity_wh: "0",
    max_output_watts: "",
    charge_time_minutes: "",
  });

  // LOAD CATEGORIES
  useEffect(() => {
    devicesApi.getCategories()
      .then(items => {
        setCategories(items);
        setDevice(current => ({
          ...current,
          category_id: String(items[0]?.id ?? ""),
        }));
      })
      .catch(() => {
        setError("Could not load device categories.");
      })
      .finally(() => setLoading(false));
  }, []);

  // The same catalog is used by the Devices page and the initial setup.
  useEffect(() => {
    let active = true;
    void devicesApi.getPresets()
      .then(items => {
        if (active) setPresets(items);
      })
      .catch(err => {
        if (active) {
          setPresetsError(err instanceof Error
            ? err.message : "Unable to load device catalog.");
        }
      })
      .finally(() => {
        if (active) setPresetsLoading(false);
      });
    return () => { active = false; };
  }, []);

  function choosePreset(preset: DevicePreset) {
    setSelectedPresetId(preset.id);
    setPresetSearch(preset.title);
    setShowPresetSuggestions(false);
    setDevice({
      title: preset.title,
      category_id: String(preset.category_id),
      power_watts: String(preset.power_watts),
      hours: String(preset.avg_duration_minutes / 60),
      priority: preset.priority,
      operating_mode: preset.operating_mode,
      allow_backup_power: preset.allow_backup_power,
    });
    setError("");
  }

  function switchDeviceChoice(choice: DeviceChoice) {
    if (choice === deviceChoice) return;
    setDeviceChoice(choice);
    setSelectedPresetId(null);
    setShowPresetSuggestions(choice === "catalog");
    setError("");
    setDevice({
      title: choice === "custom" ? presetSearch.trim() : "",
      category_id: String(categories[0]?.id ?? ""),
      power_watts: "",
      hours: "2",
      priority: "low",
      operating_mode: "scheduled",
      allow_backup_power: false,
    });
    if (choice === "catalog") setPresetSearch("");
  }

  const filteredPresets = presets
    .filter(preset => {
      const query = presetSearch.trim().toLocaleLowerCase();
      return !query ||
        preset.title.toLocaleLowerCase().includes(query) ||
        preset.category_name.toLocaleLowerCase().includes(query);
    });

  // STEP 1: VALIDATE DEVICE
  function nextStep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (deviceChoice === "catalog" && selectedPresetId === null) {
      setError("Choose a device from the catalog or select Custom device.");
      return;
    }

    const power = Number(device.power_watts);
    const hours = Number(device.hours);
    const categoryId = Number(device.category_id);

    if (
      !device.title.trim() ||
      !categories.some(item => item.id === categoryId) ||
      !Number.isInteger(power) ||
      power < 1 ||
      power > 100000 ||
      !Number.isFinite(hours) ||
      hours <= 0 ||
      hours > 24 ||
      Math.round(hours * 60) < 1
    ) {
      setError("Please enter valid device information.");
      return;
    }

    setStep(2);
  }

  // STEP 2: SAVE DEVICE AND SOURCE
  async function completeSetup(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    if (saving) return;

    setError("");

    const capacity = Number(source.capacity_wh);
    const maxOutput = Number(source.max_output_watts);

    const chargingTime =
      source.charge_time_minutes.trim() === ""
        ? null
        : Number(source.charge_time_minutes);

    const validInteger = (value: number) =>
      Number.isInteger(value) &&
      value >= 0 &&
      value <= 2147483647;

    if (
      !source.title.trim() ||
      source.title.trim().length > 100 ||
      source.capacity_wh.trim() === "" ||
      source.max_output_watts.trim() === "" ||
      !validInteger(capacity) ||
      !validInteger(maxOutput) ||
      maxOutput === 0 ||
      (chargingTime !== null &&
        !validInteger(chargingTime))
    ) {
      setError("Please enter valid power source information.");
      return;
    }

    setSaving(true);

    try {
      // Avoid creating the same device twice when saving the source fails.
      if (!deviceSaved.current) {
        await devicesApi.addDevice({
          ...(deviceChoice === "catalog" && selectedPresetId !== null
            ? { preset_id: selectedPresetId }
            : {}),
          title: device.title.trim(),
          category_id: Number(device.category_id),
          power_watts: Number(device.power_watts),
          avg_duration_minutes: Math.round(Number(device.hours) * 60),
          priority: device.priority,
          operating_mode: device.operating_mode,
          allow_backup_power: device.allow_backup_power,
        });
        deviceSaved.current = true;
        setDeviceSavedToBackend(true);
      }

      // Save first source
      await sourcesApi.addSource({
        title: source.title.trim(),
        type: source.type,
        capacity_wh: capacity,
        max_output_watts: maxOutput,
        charge_time_minutes: chargingTime,
      });

      // Mark setup complete only after both API requests succeeded.
      markOnboardingComplete();

      // Open Dashboard
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save your setup."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="onboarding-page">
      <section className="onboarding-card">

        {/* LOGO */}
        <div className="onboarding-icon">
          <Zap size={24} fill="currentColor" />
        </div>

        {/* WELCOME */}
        <h1>Welcome to Energy Manager!</h1>

        <p className="onboarding-description">
          Let's set up your energy dashboard
          in two simple steps.
        </p>

        {/* PROGRESS */}
        <div className="onboarding-progress">
          <span className="active" />
          <span className={step === 2 ? "active" : ""} />
        </div>

        {/* STEP 1: DEVICE */}
        {step === 1 ? (
          <form onSubmit={nextStep}>
            <div className="onboarding-step-title">
              <h2>Add your first device</h2>
              <p>Step 1 of 2</p>
            </div>

            <div className="onboarding-device-choice" role="group" aria-label="Device selection method">
              <button
                type="button"
                className={deviceChoice === "catalog" ? "is-selected" : ""}
                aria-pressed={deviceChoice === "catalog"}
                onClick={() => switchDeviceChoice("catalog")}
              >
                From catalog
              </button>
              <button
                type="button"
                className={deviceChoice === "custom" ? "is-selected" : ""}
                aria-pressed={deviceChoice === "custom"}
                onClick={() => switchDeviceChoice("custom")}
              >
                Custom device
              </button>
            </div>

            {deviceChoice === "catalog" && (
              <div className="onboarding-catalog-search">
                <label className="onboarding-field">
                  Search suggested devices
                  <input
                    type="search"
                    autoComplete="off"
                    placeholder="e.g. washing machine"
                    value={presetSearch}
                    onFocus={() => setShowPresetSuggestions(true)}
                    onChange={event => {
                      setPresetSearch(event.target.value);
                      setSelectedPresetId(null);
                      setShowPresetSuggestions(true);
                      setDevice(current => ({
                        ...current,
                        title: "",
                        power_watts: "",
                      }));
                    }}
                  />
                </label>
                {presetsLoading && (
                  <p className="onboarding-catalog-note">Loading device catalog...</p>
                )}
                {presetsError && (
                  <p className="onboarding-error" role="alert">
                    Catalog unavailable: {presetsError}. You can still add a Custom device.
                  </p>
                )}
                {!presetsLoading && !presetsError && showPresetSuggestions && (
                  <div className="onboarding-preset-list" aria-label="Suggested devices">
                    {filteredPresets.map(preset => (
                      <button
                        key={preset.id}
                        type="button"
                        className="onboarding-preset-option"
                        onClick={() => choosePreset(preset)}
                      >
                        {preset.title} — {preset.power_watts} W ({preset.category_name})
                      </button>
                    ))}
                    {filteredPresets.length === 0 && (
                      <p className="onboarding-catalog-note">
                        No matches. Select Custom device to add your own.
                      </p>
                    )}
                  </div>
                )}
                {selectedPresetId !== null && (
                  <p className="onboarding-catalog-note">
                    Preset selected. You can adjust the fields below.
                  </p>
                )}
              </div>
            )}

            <label className="onboarding-field">
              Device name
              <input
                required
                maxLength={150}
                placeholder="e.g. Laptop"
                value={device.title}
                onChange={event =>
                  setDevice({
                    ...device,
                    title: event.target.value,
                  })
                }
              />
            </label>

            <label className="onboarding-field">
              Category
              <select
                required
                value={device.category_id}
                onChange={event =>
                  setDevice({
                    ...device,
                    category_id: event.target.value,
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
                    {category.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="onboarding-fields-row">
              <label className="onboarding-field">
                Power (W)
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  placeholder="65"
                  value={device.power_watts}
                  onChange={event =>
                    setDevice({
                      ...device,
                      power_watts: event.target.value,
                    })
                  }
                />
              </label>

              <label className="onboarding-field">
                Hours per day
                <input
                  required
                  type="number"
                  min="0.02"
                  max="24"
                  step="any"
                  value={device.hours}
                  onChange={event =>
                    setDevice({
                      ...device,
                      hours: event.target.value,
                    })
                  }
                />
              </label>
            </div>

            <div className="onboarding-fields-row">
              <label className="onboarding-field">
                Operating mode
                <select
                  value={device.operating_mode}
                  onChange={event =>
                    setDevice({
                      ...device,
                      operating_mode:
                        event.target.value as OperatingMode,
                    })
                  }
                >
                  <option value="continuous">
                    Continuous
                  </option>
                  <option value="scheduled">
                    Scheduled
                  </option>
                  <option value="flexible">
                    Flexible
                  </option>
                </select>
              </label>

              <label className="onboarding-field">
                Priority
                <select
                  value={device.priority}
                  onChange={event =>
                    setDevice({
                      ...device,
                      priority: event.target.value as Priority,
                    })
                  }
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </label>
            </div>

            <label className="onboarding-checkbox">
              <input
                type="checkbox"
                checked={device.allow_backup_power}
                onChange={event =>
                  setDevice({
                    ...device,
                    allow_backup_power: event.target.checked,
                  })
                }
              />
              Allow backup power
            </label>

            {error && (
              <p className="onboarding-error" role="alert">
                {error}
              </p>
            )}

            <button
              className="onboarding-primary"
              type="submit"
              disabled={loading || categories.length === 0 || saving}
            >
              Continue to Power Source
            </button>
          </form>
        ) : (

          /* STEP 2: POWER SOURCE */
          <form onSubmit={completeSetup}>
            <div className="onboarding-step-title">
              <h2>Add your first power source</h2>
              <p>Step 2 of 2</p>
            </div>

            <label className="onboarding-field">
              Source name
              <input
                required
                maxLength={100}
                placeholder="e.g. EcoFlow"
                value={source.title}
                onChange={event =>
                  setSource({
                    ...source,
                    title: event.target.value,
                  })
                }
              />
            </label>

            <label className="onboarding-field">
              Source type
              <select
                value={source.type}
                onChange={event =>
                  setSource({
                    ...source,
                    type: event.target.value as SourceType,
                  })
                }
              >
                <option value="station">
                  Power Station
                </option>
                <option value="inverter_battery">
                  Inverter + Battery
                </option>
                <option value="generator">
                  Generator
                </option>
              </select>
            </label>

            <label className="onboarding-field">
              Capacity (Wh)
              <input
                required
                type="number"
                min="0"
                max="2147483647"
                step="1"
                value={source.capacity_wh}
                onChange={event =>
                  setSource({
                    ...source,
                    capacity_wh: event.target.value,
                  })
                }
              />
            </label>

            <label className="onboarding-field">
              Maximum output (W)
              <input
                required
                type="number"
                min="1"
                max="2147483647"
                step="1"
                placeholder="1800"
                value={source.max_output_watts}
                onChange={event =>
                  setSource({
                    ...source,
                    max_output_watts: event.target.value,
                  })
                }
              />
            </label>

            <label className="onboarding-field">
              Charging time (minutes)
              <input
                type="number"
                min="0"
                max="2147483647"
                step="1"
                placeholder="Optional"
                value={source.charge_time_minutes}
                onChange={event =>
                  setSource({
                    ...source,
                    charge_time_minutes: event.target.value,
                  })
                }
              />
            </label>

            {error && (
              <p className="onboarding-error" role="alert">
                {error}
              </p>
            )}

            <div className="onboarding-actions">
              <button
                type="button"
                className="onboarding-back"
                disabled={saving || deviceSavedToBackend}
                onClick={() => {
                  setError("");
                  setStep(1);
                }}
              >
                <ArrowLeft size={16} />
                Back
              </button>

              <button
                className="onboarding-primary"
                type="submit"
                disabled={saving}
              >
                {saving
                  ? "Saving..."
                  : "Go to Dashboard"}
              </button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
