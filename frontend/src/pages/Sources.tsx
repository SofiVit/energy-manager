import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { sourcesApi, type SourceInput, type SourceType, type UserSource } from "../api/sourcesApi";
import "../styles/sources.css";

type SourceForm = {
  title: string;
  type: SourceType;
  capacity_wh: string;
  max_output_watts: string;
  charge_time_minutes: string;
};

const emptyForm: SourceForm = {
  title: "",
  type: "station",
  capacity_wh: "0",
  max_output_watts: "",
  charge_time_minutes: "",
};

const sourceTypes: Record<SourceType, string> = {
  station: "Power Station",
  inverter_battery: "Inverter + Battery",
  generator: "Generator",
};

function formatPower(watts: number) {
  return `${Number((watts / 1000).toFixed(2))} kW`;
}

function formatCapacity(wh: number) {
  return wh >= 1000
    ? `${Number((wh / 1000).toFixed(2))} kWh`
    : `${wh} Wh`;
}

export default function Sources() {
  const [sources, setSources] = useState<UserSource[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pageError, setPageError] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [createMode, setCreateMode] = useState<"saved" | "custom">("custom");
  const [sourceSearch, setSourceSearch] = useState("");
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [form, setForm] = useState<SourceForm>(emptyForm);
  const [error, setError] = useState("");

  const carouselRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let mounted = true;

    sourcesApi.getSources()
      .then(items => {
        if (mounted) setSources(items);
      })
      .catch(err => {
        if (mounted) {
          setPageError(err instanceof Error ? err.message : "Unable to load sources.");
        }
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!isModalOpen) return;

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSaving) {
        setIsModalOpen(false);
        setError("");
      }
    }

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isModalOpen, isSaving]);

  function scrollSources(direction: -1 | 1) {
    const carousel = carouselRef.current;
    if (!carousel) return;

    const card = carousel.querySelector<HTMLElement>(".source-card");
    if (!card) return;

    const gap =
      parseFloat(window.getComputedStyle(carousel).gap) || 0;

    carousel.scrollBy({
      left: direction * (card.offsetWidth + gap),
      behavior: "smooth",
    });
  }

  function openAddModal() {
    setEditingId(null);
    setCreateMode("custom");
    setSourceSearch("");
    setSelectedSourceId(null);
    setForm({ ...emptyForm });
    setError("");
    setIsModalOpen(true);
  }

  function openEditModal(source: UserSource) {
    setEditingId(source.id);
    setCreateMode("custom");
    setSelectedSourceId(null);
    setError("");

    setForm({
      title: source.title,
      type: source.type,
      capacity_wh: String(source.capacity_wh),
      max_output_watts: String(source.max_output_watts),
      charge_time_minutes:
        source.charge_time_minutes === null
          ? ""
          : String(source.charge_time_minutes),
    });

    setIsModalOpen(true);
  }

  function selectExisting(source: UserSource) {
    setSelectedSourceId(source.id);
    setSourceSearch(source.title);
    setForm({
      title: source.title,
      type: source.type,
      capacity_wh: String(source.capacity_wh),
      max_output_watts: String(source.max_output_watts),
      charge_time_minutes: source.charge_time_minutes == null
        ? "" : String(source.charge_time_minutes),
    });
    setError("");
  }

  const matchingSources = sources.filter(item =>
    item.title.toLocaleLowerCase().includes(sourceSearch.trim().toLocaleLowerCase())
  );

  function closeModal() {
    if (isSaving) return;
    setIsModalOpen(false);
    setError("");
  }

  function updateField<K extends keyof SourceForm>(
    field: K,
    value: SourceForm[K]
  ) {
    setForm(current => ({
      ...current,
      [field]: value,
    }));

    setError("");
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;

    if (editingId === null && createMode === "saved" && selectedSourceId === null) {
      setError("Select a saved source or choose Custom source.");
      return;
    }

    const title = form.title.trim();
    const capacity = Number(form.capacity_wh);
    const maxOutput = Number(form.max_output_watts);
    const chargeTime = form.charge_time_minutes.trim() === ""
      ? null
      : Number(form.charge_time_minutes);

    if (!title || title.length > 100) {
      setError("Source name must contain 1–100 characters.");
      return;
    }

    if (
      form.capacity_wh.trim() === "" ||
      !Number.isInteger(capacity) ||
      capacity < (form.type === "generator" ? 0 : 1) ||
      capacity > 1_000_000
    ) {
      setError(form.type === "generator"
        ? "Capacity must be between 0 and 1,000,000 Wh."
        : "Capacity must be between 1 and 1,000,000 Wh.");
      return;
    }

    if (
      form.max_output_watts.trim() === "" ||
      !Number.isInteger(maxOutput) ||
      maxOutput < 1 ||
      maxOutput > 100_000
    ) {
      setError("Maximum output must be between 1 and 100,000 W.");
      return;
    }

    if (
      chargeTime !== null &&
      (!Number.isInteger(chargeTime) || chargeTime < 1 || chargeTime > 10_080)
    ) {
      setError("Charging time must be between 1 and 10,080 minutes.");
      return;
    }

    const sourceData: SourceInput = {
      title,
      type: form.type,
      capacity_wh: capacity,
      max_output_watts: maxOutput,
      charge_time_minutes: chargeTime,
    };

    setIsSaving(true);
    setError("");
    setPageError("");

    try {
      if (editingId !== null) {
        const updated = await sourcesApi.updateSource(editingId, sourceData);
        setSources(current =>
          current.map(item => item.id === editingId ? updated : item)
        );
      } else {
        const created = await sourcesApi.addSource(sourceData);
        setSources(current => [created, ...current]);
      }
      setIsModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save the source.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(source: UserSource) {
    if (!window.confirm(`Delete "${source.title}"?`)) return;
    if (deletingId !== null) return;

    setDeletingId(source.id);
    setPageError("");

    try {
      await sourcesApi.deleteSource(source.id);
      setSources(current => current.filter(item => item.id !== source.id));
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Unable to delete the source.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="sources-page">
      <main className="sources-main">
        <section className="sources-content">
          <div className="sources-page-heading">
            <h1>Sources — Power Source Management</h1>
            <p>
              Manage your power sources, monitor their capacity,
              and organize backup power for your devices.
              Click the yellow button to add a new power source,
              or use the icons on each card to edit or delete it.
            </p>
          </div>

          <div className="sources-toolbar">
            <button
              type="button"
              className="sources-add-button"
              onClick={openAddModal}
              disabled={isLoading || deletingId !== null}
            >
              <Plus size={14} />
              Add Source
            </button>
          </div>

          {isLoading && <p>Loading sources...</p>}
          {pageError && (
            <p className="source-form-error" role="alert">{pageError}</p>
          )}

          <div className="sources-carousel">
            {sources.length > 2 && (
              <div className="sources-carousel-controls">
                <button
                  type="button"
                  onClick={() => scrollSources(-1)}
                  aria-label="Previous sources"
                  title="Previous"
                >
                  <ChevronLeft size={18} />
                </button>

                <button
                  type="button"
                  onClick={() => scrollSources(1)}
                  aria-label="Next sources"
                  title="Next"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            )}

            <div className="sources-grid" ref={carouselRef}>
              {sources.map(source => (
                <article
                  key={source.id}
                  className="source-card"
                >
                  <div className="source-card-header">
                    <div>
                      <h2>{source.title}</h2>
                      <p>{sourceTypes[source.type]}</p>
                    </div>

                    <span className="source-status">
                      {source.type === "generator"
                        ? "Standby"
                        : "Available"}
                    </span>
                  </div>

                  <div className="source-divider" />

                  <div className="source-card-bottom">
                    <div>
                      <span className="source-label">
                        Max output
                      </span>
                      <strong>
                        {formatPower(source.max_output_watts)}
                      </strong>
                    </div>

                    <div className="source-actions">
                      <button
                        type="button"
                        onClick={() => openEditModal(source)}
                        disabled={deletingId !== null}
                        title="Edit source"
                        aria-label={`Edit ${source.title}`}
                      >
                        <Pencil size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(source)}
                        disabled={deletingId !== null}
                        title="Delete source"
                        aria-label={`Delete ${source.title}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {source.capacity_wh > 0 && (
                    <p className="source-extra">
                      Capacity: {formatCapacity(source.capacity_wh)}
                    </p>
                  )}

                  {source.charge_time_minutes !== null && (
                    <p className="source-extra">
                      Charging time:{" "}
                      {source.charge_time_minutes} min
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>
      </main>

      {isModalOpen && (
        <div
          className="source-modal-backdrop"
          onMouseDown={event => {
            if (event.target === event.currentTarget) {
              closeModal();
            }
          }}
        >
          <section
            className="source-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="source-modal-title"
          >
            <div className="source-modal-header">
              <h2 id="source-modal-title">
                {editingId ? "Edit Source" : "Add Source"}
              </h2>

              <button
                type="button"
                className="source-close-button"
                onClick={closeModal}
                aria-label="Close dialog"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSave}>
              {editingId === null && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                    <button type="button" className="source-save-button"
                      aria-pressed={createMode === "custom"}
                      onClick={() => {
                        setCreateMode("custom");
                        setSelectedSourceId(null);
                        setForm({ ...emptyForm });
                      }}>Custom source</button>
                    <button type="button" className="source-cancel-button"
                      aria-pressed={createMode === "saved"}
                      onClick={() => {
                        setCreateMode("saved");
                        setSelectedSourceId(null);
                        setSourceSearch("");
                        setForm({ ...emptyForm });
                      }}>From saved sources</button>
                  </div>
                  {createMode === "saved" && (
                    <div className="source-field">
                      <label htmlFor="saved-source-search">Search existing sources</label>
                      <input id="saved-source-search" type="search"
                        value={sourceSearch} placeholder="e.g. EcoFlow"
                        onChange={event => {
                          setSourceSearch(event.target.value);
                          setSelectedSourceId(null);
                          setForm({ ...emptyForm });
                        }} />
                      <div style={{ maxHeight: 160, overflowY: "auto", marginTop: 6 }}>
                        {matchingSources.map(item => (
                          <button key={item.id} type="button"
                            className="source-cancel-button"
                            style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 4 }}
                            onClick={() => selectExisting(item)}>
                            {item.title} — {item.max_output_watts} W
                          </button>
                        ))}
                        {matchingSources.length === 0 && (
                          <p>No saved sources found. Choose Custom source instead.</p>
                        )}
                      </div>
                      {selectedSourceId !== null && (
                        <p>Source selected. You can edit the copied parameters below.</p>
                      )}
                    </div>
                  )}
                </div>
              )}
              <label className="source-field">
                <span>Source Name</span>
                <input
                  type="text"
                  placeholder="e.g. Portable Power Station"
                  maxLength={100}
                  required
                  value={form.title}
                  onChange={event =>
                    updateField("title", event.target.value)
                  }
                />
              </label>

              <label className="source-field">
                <span>Source Type</span>
                <select
                  value={form.type}
                  onChange={event =>
                    updateField(
                      "type",
                      event.target.value as SourceType
                    )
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

              <label className="source-field">
                <span>Capacity (Wh)</span>
                <input
                  type="number"
                  min={form.type === "generator" ? "0" : "1"}
                  max="1000000"
                  step="1"
                  required
                  value={form.capacity_wh}
                  onChange={event =>
                    updateField("capacity_wh", event.target.value)
                  }
                />
              </label>

              <label className="source-field">
                <span>Maximum Output (W)</span>
                <input
                  type="number"
                  min="1"
                  max="100000"
                  step="1"
                  placeholder="e.g. 2500"
                  required
                  value={form.max_output_watts}
                  onChange={event =>
                    updateField(
                      "max_output_watts",
                      event.target.value
                    )
                  }
                />
              </label>

              <label className="source-field">
                <span>Charging Time (minutes)</span>
                <input
                  type="number"
                  min="1"
                  max="10080"
                  step="1"
                  placeholder="Optional"
                  value={form.charge_time_minutes}
                  onChange={event =>
                    updateField(
                      "charge_time_minutes",
                      event.target.value
                    )
                  }
                />
              </label>

              {error && (
                <p className="source-form-error" role="alert">
                  {error}
                </p>
              )}

              <div className="source-modal-actions">
                <button
                  type="button"
                  className="source-cancel-button"
                  onClick={closeModal}
                  disabled={isSaving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="source-save-button"
                  disabled={isSaving}
                >
                  {isSaving ? "Saving..." : editingId ? "Save Changes" : "Add Source"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
