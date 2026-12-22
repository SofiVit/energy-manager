
import { useEffect, useMemo, useRef, useState } from "react";
import { devicesApi, type UserDevice } from "../api/devicesApi";
import { planningApi, type PlanningPreferences, type OutageInterval } from "../api/planningApi";
import {
  calculateBackendPlanning,
  type BackendPlanningInput,
  type BackendPlanningResult,
  toBackendStrategy,
} from "../api/planningCalculationApi";
import { applyServerProfile, settingsApi } from "../api/settingsApi";
import type { PlanningScenario } from "./planningSchedule";
import type { OptimizationMetrics } from "./optimizationData";
import {
  isTariffConfigured,
  tariffRateForHour,
  type TariffMode,
} from "./energyTariffs";
import {
  loadSettings,
  formatCurrencyFromUah,
  formattedPower,
  type SettingsData,
} from "./userPreferences";
import "../styles/planning.css";

type PlanningTab = "optimization" | "schedule" | "parameters";

const SCENARIO_TITLES: Record<PlanningScenario, string> = {
  cost: "Cost Minimization",
  peak: "Peak Load Reduction",
  balanced: "Balanced Load Distribution",
};

const HOURS = Array.from({ length: 24 }, (_, i) => i);

const CHART_LABELS = [
  "00:00", "02:00", "04:00", "06:00",
  "08:00", "10:00", "12:00", "14:00",
  "16:00", "18:00", "20:00", "22:00",
  "24:00",
];

function parseTariff(value: string): number | null {
  if (value.trim() === "") return null;

  const number = Number(value);

  return Number.isFinite(number) && number >= 0
    ? number
    : null;
}

function createProfilePaths(
  values: number[],
  maximum: number
) {
  const left = 36;
  const right = 724;
  const bottom = 214;
  const chartHeight = 196;

  const points = values.flatMap((value, hour) => {
    const x1 = left + ((right - left) * hour) / 24;
    const x2 = left + ((right - left) * (hour + 1)) / 24;

    const y =
      bottom -
      (Math.max(0, value) / maximum) * chartHeight;

    return [
      [x1, y],
      [x2, y],
    ];
  });

  if (points.length === 0) {
    return { line: "", area: "" };
  }

  const line = points
    .map(
      ([x, y], i) =>
        `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`
    )
    .join(" ");

  return {
    line,
    area: `${line} L${right},${bottom} L${left},${bottom} Z`,
  };
}

// Energy by tariff zone and source is derived ONLY from Backend slots.
// A device may have both grid and battery minutes in the same hour.
function supplyConsumption(result: BackendPlanningResult | null) {
  let dayKwh = 0;
  let nightKwh = 0;
  let backupKwh = 0;
  for (const device of result?.schedule.devices ?? []) {
    for (const slot of device.slots) {
      if (slot.minutes <= 0 || slot.powerSourceType === "unscheduled") continue;
      const kwh = device.powerWatts * slot.minutes / 60000;
      if (slot.powerSourceType === "battery") backupKwh += kwh;
      else if (slot.hour >= 23 || slot.hour < 7) nightKwh += kwh;
      else dayKwh += kwh;
    }
  }
  return { dayKwh, nightKwh, backupKwh };
}

// A minute-based interval occupies every hour it intersects. The Backend
// currently uses an hourly approximation too; the UI labels this explicitly.
function coveredOutageHours(hours: number[], intervals: OutageInterval[]): number[] {
  const result = new Set(hours);
  for (const interval of intervals) {
    const parse = (value: string) => {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
      const [h, m] = value.split(":").map(Number);
      return h * 60 + m;
    };
    const start = parse(interval.start);
    const end = parse(interval.end);
    if (start === null || end === null || start === end) continue;
    const last = end <= start ? end + 1440 : end;
    for (let h = Math.floor(start / 60); h * 60 < last; h++) {
      result.add(h % 24);
    }
  }
  return [...result].sort((a, b) => a - b);
}

const EMPTY_SCHEDULE: BackendPlanningResult["schedule"] = {
  devices: [], hourly: [], unmetMinutes: 0, warnings: [],
};
const EMPTY_METRICS: OptimizationMetrics = {
  costBefore: null, costAfter: null, peakBefore: null, peakAfter: null,
  savings30Days: null, beforeLoad: [], afterLoad: [], warning: null,
};

function OptimizationPreview({
  metrics,
  schedule,
  devices,
  dayTariff,
  nightTariff,
  tariffType,
  maxGridPowerKw,
  preferences,
  loading,
  loadError,
}: {
  metrics: OptimizationMetrics;
  schedule: BackendPlanningResult | null;
  devices: UserDevice[];
  dayTariff: number | null;
  nightTariff: number | null;
  tariffType: TariffMode;
  maxGridPowerKw: number;
  preferences: SettingsData;
  loading: boolean;
  loadError: string;
}) {
  const showData =
    !loading &&
    !loadError &&
    devices.some(device => device.is_active);

  const formatMoney = (value: number | null) =>
    showData ? formatCurrencyFromUah(value, preferences, false) : "—";

  const formatPeak = (value: number | null) =>
    showData && value !== null
      ? formattedPower(value, preferences.powerUnit)
      : "—";

  const powerFactor = preferences.powerUnit === "W" ? 1000 : 1;
  const greatestLoad = Math.max(
    0,
    ...metrics.beforeLoad.map(value => value * powerFactor),
    ...metrics.afterLoad.map(value => value * powerFactor),
    maxGridPowerKw * powerFactor
  );

  const chartMax = Math.max(
    0.1,
    Math.ceil(greatestLoad * 10) / 10
  );

  const before = createProfilePaths(
    showData ? metrics.beforeLoad.map(value => value * powerFactor) : [],
    chartMax
  );

  const after = createProfilePaths(
    showData ? metrics.afterLoad.map(value => value * powerFactor) : [],
    chartMax
  );

  const supply = supplyConsumption(schedule);

  const totalKwh =
    supply.dayKwh +
    supply.nightKwh +
    supply.backupKwh;

  const nightDegrees = totalKwh > 0
    ? (360 * supply.nightKwh) / totalKwh
    : 0;

  const dayEndDegrees = totalKwh > 0
    ? (
        360 *
        (supply.nightKwh + supply.dayKwh)
      ) / totalKwh
    : 0;

  const supplyGradient =
    showData && totalKwh > 0
      ? `conic-gradient(
          #73df58 0deg ${nightDegrees}deg,
          #2962ff ${nightDegrees}deg ${dayEndDegrees}deg,
          #fad703 ${dayEndDegrees}deg 360deg
        )`
      : "#252323";

  return (
    <div className="planning-optimization">
      <div className="kpi-grid">
        <div className="card-box kpi-card">
          <span className="kpi-label">
            Cost Before Optimization
          </span>
          <div className="kpi-value text-yellow">
            {formatMoney(metrics.costBefore)}{" "}
            <span className="kpi-unit">{preferences.currency}/day</span>
          </div>
        </div>

        <div className="card-box kpi-card">
          <span className="kpi-label">
            Cost After Optimization
          </span>
          <div className="kpi-value text-green">
            {formatMoney(metrics.costAfter)}{" "}
            <span className="kpi-unit">{preferences.currency}/day</span>
          </div>
        </div>

        <div className="card-box kpi-card">
          <span className="kpi-label">
            Peak Load Reduction
          </span>
          <div className="kpi-value text-yellow">
            {formatPeak(metrics.peakBefore)}{" "}
            <span className="kpi-arrow">→</span>{" "}
            {formatPeak(metrics.peakAfter)}{" "}
            <span className="kpi-unit">{preferences.powerUnit}</span>
          </div>
        </div>

        <div className="card-box kpi-card">
          <span className="kpi-label">
            Estimated Savings Over 30 Days
          </span>
          <div className="kpi-value text-blue">
            {formatMoney(metrics.savings30Days)}{" "}
            <span className="kpi-unit">{preferences.currency}/month</span>
          </div>
        </div>
      </div>

      <div className="optimization-main-grid">
        <div className="card-box wave-card">
          <div className="wave-header">
            <h2 className="card-heading">
              Original vs. Optimized Load Profiles ({preferences.powerUnit})
            </h2>
            <span className="muted-caption">
              24 Hours
            </span>
          </div>

          <div className="wave-legend">
            <span className="wave-legend-item">
              <span className="legend-limit-line" />
              Power Limit
            </span>

            <span className="wave-legend-item">
              <span className="legend-before-box" />
              Before Optimization
            </span>

            <span className="wave-legend-item">
              <span className="legend-after-box" />
              After Optimization
            </span>
          </div>

          <div className="chart-placeholder">
            <svg
              className="load-chart-svg"
              viewBox="0 -12 740 285"
              role="img"
              aria-label={`Original and optimized hourly power load in ${preferences.powerUnit}`}
            >
              <text
                x="36"
                y="0"
                fill="#C6C6C6"
                fontSize="11"
              >
                {preferences.powerUnit}
              </text>
              <g className="chart-grid">
                {Array.from(
                  { length: 8 },
                  (_, index) => {
                    const y = 214 - index * 28;
                    const tick =
                      (chartMax * index) / 7;

                    return (
                      <g key={index}>
                        <line
                          x1="36"
                          y1={y}
                          x2="724"
                          y2={y}
                        />
                        <text
                          x="22"
                          y={y + 3}
                          className="chart-y-label"
                        >
                          {Number(tick.toFixed(2))}
                        </text>
                      </g>
                    );
                  }
                )}
              </g>

              {Number.isFinite(maxGridPowerKw) && (
                <line
                  className="chart-limit-line"
                  x1="36"
                  x2="724"
                  y1={214 - ((maxGridPowerKw * powerFactor) / chartMax) * 196}
                  y2={214 - ((maxGridPowerKw * powerFactor) / chartMax) * 196}
                />
              )}

              <path
                className="chart-area-before"
                d={before.area}
              />

              <path
                className="chart-line-before"
                d={before.line}
              />

              <path
                className="chart-area-after"
                d={after.area}
              />

              <path
                className="chart-line-after"
                d={after.line}
              />

              <g className="chart-x-labels">
                {CHART_LABELS.map((label, index) => (
                  <text
                    key={label}
                    x={36 + (688 / 12) * index}
                    y="236"
                  >
                    {label}
                  </text>
                ))}
              </g>

              <text
                x="380"
                y="264"
                fill="#C6C6C6"
                fontSize="11"
                textAnchor="middle"
              >
                Time (hours)
              </text>
            </svg>
          </div>
        </div>

        <div className="card-box supply-card">
          <h2 className="card-heading centered">
            Scheduled Device Energy by Time & Source 
          </h2>

          <div
            className="donut-placeholder"
            style={{ background: supplyGradient }}
          >
            <div className="donut-hole" />
          </div>

          <div className="supply-list">
            <div className="subcard-box supply-row">
              <span className="supply-label">
                <span className="dot dot-green" />
                Night Tariff (
                {nightTariff === null
                  ? "—"
                  : nightTariff.toFixed(2)}{" "}
                UAH):
              </span>

              <strong className="supply-val">
                {showData
                  ? supply.nightKwh.toFixed(2)
                  : "—"}{" "}
                kWh
              </strong>
            </div>

            <div className="subcard-box supply-row">
              <span className="supply-label">
                <span className="dot dot-blue" />
                {tariffType === "triple"
                  ? "Daytime (includes peak hours):"
                  : `Day Tariff (${dayTariff === null
                      ? "—"
                      : dayTariff.toFixed(2)} UAH/kWh):`}
              </span>

              <strong className="supply-val">
                {showData
                  ? supply.dayKwh.toFixed(2)
                  : "—"}{" "}
                kWh
              </strong>
            </div>

            <div className="subcard-box supply-row">
              <span className="supply-label">
                <span className="dot dot-yellow" />
                Backup Power (Battery):
              </span>

              <strong className="supply-val">
                {showData
                  ? supply.backupKwh.toFixed(2)
                  : "—"}{" "}
                kWh
              </strong>
            </div>
          </div>
        </div>
      </div>

      {(loading || loadError || metrics.warning) && (
        <p
          role="status"
          style={{
            marginTop: 12,
            fontSize: 12,
            color: "#fad703",
          }}
        >
          {loading
            ? "Loading devices..."
            : loadError || metrics.warning}
        </p>
      )}
    </div>
  );
}

function SchedulePreview({
  result,
  outageHours,
  loading,
  loadError,
  scenario,
  onScenarioChange,
  powerUnit,
}: {
  result: BackendPlanningResult["schedule"];
  outageHours: number[];
  loading: boolean;
  loadError: string;
  scenario: PlanningScenario;
  onScenarioChange: (scenario: PlanningScenario) => void;
  powerUnit: SettingsData["powerUnit"];
}) {
  return (
    <>
      <div className="scenarios-grid">
        <button
          type="button"
          className={`card-box scenario-card ${scenario === "cost" ? "is-selected" : ""}`}
          onClick={() => onScenarioChange("cost")}
          aria-pressed={scenario === "cost"}
        >
          <span className="scenario-label">
            Optimization Scenario #1
          </span>

          <span className="scenario-title text-yellow">
            Cost Minimization
          </span>

          <span className="scenario-desc">
            Shift flexible, high-energy appliances to
            off-peak hours (23:00–07:00) while respecting
            power limits.
          </span>
        </button>

        <button
          type="button"
          className={`card-box scenario-card ${scenario === "peak" ? "is-selected" : ""}`}
          onClick={() => onScenarioChange("peak")}
          aria-pressed={scenario === "peak"}
        >
          <span className="scenario-label">
            Optimization Scenario #2
          </span>

          <span className="scenario-title text-blue">
            Peak Load Reduction
          </span>

          <span className="scenario-desc">
            Distribute high-power appliance usage across
            different hours to avoid exceeding the grid
            power limit.
          </span>
        </button>

        <button
          type="button"
          className={`card-box scenario-card ${scenario === "balanced" ? "is-selected" : ""}`}
          onClick={() => onScenarioChange("balanced")}
          aria-pressed={scenario === "balanced"}
        >
          <span className="scenario-label">
            Optimization Scenario #3
          </span>

          <span className="scenario-title text-green">
            Balanced Load Distribution
          </span>

          <span className="scenario-desc">
            Smooth the daily energy load curve to avoid
            sudden drops and spikes in power demand.
          </span>
        </button>
      </div>

      <div className="card-box schedule-card">
        <div className="schedule-header">
          <h2 className="card-heading">
            Hourly Appliance Schedule
            <br />
            (24 Hours)
          </h2>

          <div className="legend-row">
            <span className="legend-item">
              <span className="legend-swatch swatch-green" />
              Night Tariff
            </span>

            <span className="legend-item">
              <span className="legend-swatch swatch-blue" />
              Day Tariff
            </span>

            <span className="legend-item">
              <span className="legend-swatch swatch-yellow" />
              Battery Backup Power
            </span>

            <span className="legend-item">
              <span className="legend-swatch swatch-outage" />
              Power Outage
            </span>
          </div>
        </div>

        {loading && <p>Loading devices...</p>}

        {loadError && (
          <p role="alert">{loadError}</p>
        )}

        {!loading &&
          !loadError &&
          result.devices.length === 0 && (
            <p>
              No active devices yet. Add a device on
              the Devices page.
            </p>
          )}

        <div className="schedule-matrix-scroller">
          <div className="schedule-matrix">
            <div className="matrix-corner">
              Appliance / Hour
            </div>

            {HOURS.map(hour => (
              <div
                key={`header-${hour}`}
                className={`hour-cell ${
                  outageHours.includes(hour)
                    ? "is-outage"
                    : ""
                }`}
              >
                {String(hour).padStart(2, "0")}
              </div>
            ))}

            {result.devices.map((device, index) => (
              <div
                key={device.id}
                className="schedule-row"
              >
                <div
                  className={`appliance-name ${
                    index === result.devices.length - 1
                      ? "is-last"
                      : ""
                  }`}
                >
                  {device.title}
                </div>

                {HOURS.map(hour => {
                  const slots = device.slots.filter(slot =>
                    slot.hour === hour && slot.minutes > 0 &&
                    slot.powerSourceType !== "unscheduled"
                  );
                  const gridMinutes = slots.filter(slot =>
                    slot.powerSourceType === "grid"
                  ).reduce((sum, slot) => sum + slot.minutes, 0);
                  const batteryMinutes = slots.filter(slot =>
                    slot.powerSourceType === "battery"
                  ).reduce((sum, slot) => sum + slot.minutes, 0);
                  const both = gridMinutes > 0 && batteryMinutes > 0;
                  const slotKind = batteryMinutes > 0 ? "bat" :
                    gridMinutes > 0 ? (hour >= 23 || hour < 7 ? "night" : "day") : "idle";
                  const className = slotKind !== "idle" ? `slot-cell slot-${slotKind}` :
                    outageHours.includes(hour) ? "slot-cell slot-outage-idle" : "slot-cell slot-idle";
                  return (
                    <div
                      key={`${device.id}-${hour}`}
                      className={className}
                      title={`${device.title}, ${String(hour).padStart(2, "0")}:00 — Grid: ${gridMinutes} min; Battery: ${batteryMinutes} min`}
                    >
                      {both ? "MIX" : batteryMinutes > 0 ? "BAT" : gridMinutes > 0 ? "ON" : ""}
                    </div>
                  );
                })}
              </div>
            ))}

            <div className="matrix-footer-label">
              Total Grid Load ({powerUnit})
            </div>

            {HOURS.map(hour => {
              const load =
                result.hourly[hour]?.gridLoadKw ?? 0;

              return (
                <div
                  className="footer-hour"
                  key={`footer-${hour}`}
                >
                  {load > 0
                    ? formattedPower(load, powerUnit)
                    : "—"}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {!loading &&
        !loadError &&
        result.warnings.length > 0 && (
          <div
            role="status"
            style={{
              marginTop: 12,
              color: "#fad703",
              fontSize: 12,
            }}
          >
            {result.warnings.map(
              (warning, index) => (
                <p key={index}>{warning.message}</p>
              )
            )}
          </div>
        )}
    </>
  );
}

export default function Planning() {
  const [userDevices, setUserDevices] =
    useState<UserDevice[]>([]);

  const [devicesLoading, setDevicesLoading] =
    useState(true);

  const [devicesError, setDevicesError] =
    useState("");

  const [activeTab, setActiveTab] =
    useState<PlanningTab>("optimization");

  const [scenario, setScenario] = useState<PlanningScenario>("cost");
  const [preferences, setPreferences] = useState<SettingsData>(loadSettings);
  const [maxGridPowerKw, setMaxGridPowerKw] = useState(3.5);
  const [dayTariff, setDayTariff] = useState("");
  const [nightTariff, setNightTariff] = useState("");
  const [tariffType, setTariffType] = useState<TariffMode>("custom");
  const [baseRate, setBaseRate] = useState("");
  const [outageHours, setOutageHours] = useState<number[]>([]);
  const [outageIntervals, setOutageIntervals] = useState<OutageInterval[]>([]);

  const [planningReady, setPlanningReady] = useState(false);
  const [planningError, setPlanningError] = useState("");
  const [planningSaving, setPlanningSaving] = useState(false);
  const lastSubmittedRef = useRef("");
  // Track actual user edits: tariff changes must not rewrite outage_schedule.
  const hourlyOutagesEditedRef = useRef(false);
  const saveVersionRef = useRef(0);
  const mountedRef = useRef(true);
  const [backendSnapshot, setBackendSnapshot] = useState<{
    key: string;
    response: BackendPlanningResult;
  } | null>(null);
  const [backendLoading, setBackendLoading] = useState(false);
  const [backendError, setBackendError] = useState("");


  useEffect(() => {
    mountedRef.current = true;
    let active = true;

    void Promise.all([planningApi.getPreferences(), settingsApi.getProfile()])
      .then(([saved, profile]) => {
        if (!active) return;
        const serverPower = Number(profile.max_power_limit_kw);
        if (!Number.isFinite(serverPower) || serverPower <= 0) {
          throw new Error("Invalid maximum grid power returned by the backend.");
        }
        setPreferences(applyServerProfile(profile));
        setMaxGridPowerKw(serverPower);
        lastSubmittedRef.current = JSON.stringify({
          dayTariff: saved.dayTariff,
          nightTariff: saved.nightTariff,
          tariffType: saved.tariffType,
          baseRateUah: saved.baseRateUah,
          outageHours: saved.outageHours,
          outageIntervals: saved.outageIntervals ?? [],
          scenario: saved.scenario,
        });
        setDayTariff(saved.dayTariff?.toString() ?? "");
        setNightTariff(saved.nightTariff?.toString() ?? "");
        setTariffType(saved.tariffType);
        setBaseRate(saved.baseRateUah?.toString() ?? "");
        setOutageHours(saved.outageHours);
        setOutageIntervals(saved.outageIntervals ?? []);
        hourlyOutagesEditedRef.current = false;
        setScenario(saved.scenario);
        setPlanningReady(true);
      })
      .catch(error => {
        if (active) setPlanningError(error instanceof Error
          ? error.message : "Unable to load planning settings.");
      });

    return () => { active = false; mountedRef.current = false; };
  }, []);

  useEffect(() => {
    let mounted = true;

    async function loadDevices() {
      try {
        const result = await devicesApi.getDevices();

        if (mounted) {
          setUserDevices(result);
          setDevicesError("");
        }
      } catch (error) {
        if (mounted) {
          setDevicesError(
            error instanceof Error
              ? error.message
              : "Failed to load devices."
          );
        }
      } finally {
        if (mounted) {
          setDevicesLoading(false);
        }
      }
    }

    void loadDevices();

    return () => {
      mounted = false;
    };
  }, []);

  // Persist changes in the authenticated user's PostgreSQL row.
  // The API serializes updates to prevent older writes from overwriting newer ones.
  useEffect(() => {
    if (!planningReady) return;
    const current: PlanningPreferences = {
      dayTariff: parseTariff(dayTariff),
      nightTariff: parseTariff(nightTariff),
      tariffType,
      baseRateUah: parseTariff(baseRate),
      outageHours,
      outageIntervals,
      scenario,
    };
    const serialized = JSON.stringify(current);
    if (serialized === lastSubmittedRef.current) return;
    lastSubmittedRef.current = serialized;
    const version = ++saveVersionRef.current;
    setPlanningSaving(true);
    setPlanningError("");

    void planningApi.updatePreferences(current, {
      includeOutageSchedule: hourlyOutagesEditedRef.current,
    })
      .then(() => {
        if (!mountedRef.current || version !== saveVersionRef.current) return;
        setPlanningSaving(false);
      })
      .catch(error => {
        if (!mountedRef.current || version !== saveVersionRef.current) return;
        setPlanningError(error instanceof Error
          ? error.message : "Unable to save planning settings.");
        setPlanningSaving(false);
      });
  }, [planningReady, dayTariff, nightTariff, tariffType, baseRate, outageHours, outageIntervals, scenario]);

  const parsedDayTariff =
    parseTariff(dayTariff);

  const parsedNightTariff =
    parseTariff(nightTariff);

  const parsedBaseRate = parseTariff(baseRate);
  const tariffConfig = {
    dayTariff: parsedDayTariff,
    nightTariff: parsedNightTariff,
    tariffType,
    baseRateUah: parsedBaseRate,
  };
  const effectiveDayTariff = tariffRateForHour(12, tariffConfig);
  const effectiveNightTariff = tariffRateForHour(1, tariffConfig);
  const tariffReady = isTariffConfigured(tariffConfig);

  // The backend owns all scheduling and optimization decisions. No local
  // algorithm is used for Schedule, Optimization or the energy breakdown.
  const backendInput = useMemo<BackendPlanningInput>(() => ({
    strategy: toBackendStrategy(scenario),
    gridLimitKw: maxGridPowerKw,
    tariffMode: tariffType,
    ...(parsedBaseRate !== null ? { baseTariffUahPerKwh: parsedBaseRate } : {}),
    ...(parsedDayTariff !== null ? { dayTariffUahPerKwh: parsedDayTariff } : {}),
    ...(parsedNightTariff !== null ? { nightTariffUahPerKwh: parsedNightTariff } : {}),
    daysHorizon: 30,
    persistSchedule: false,
  }), [scenario, maxGridPowerKw, tariffType,
    parsedBaseRate, parsedDayTariff, parsedNightTariff]);

  const backendRequestKey = JSON.stringify({
    ...backendInput,
    // Recalculate after devices/outages/sources change too.
    devices: userDevices,
    outageHours,
    outageIntervals,
  });

  useEffect(() => {
    if (!planningReady || devicesLoading || devicesError || planningSaving) {
      return;
    }

    const controller = new AbortController();

    const timer = setTimeout(() => {
      setBackendLoading(true);
      setBackendError("");
      void planningApi.waitForPendingWrites()
        .then(() => {
          if (controller.signal.aborted) return null;
          return calculateBackendPlanning(backendInput, controller.signal);
        })
        .then(response => {
          if (!response) return;
          if (controller.signal.aborted) return;
          const hours = response.schedule?.hourly;
          if (!response.mathEngineReady || !Array.isArray(hours) ||
              hours.length !== 24 ||
              hours.some((point, index) =>
                point.hour !== index ||
                !Number.isFinite(point.gridLoadKw) ||
                !Number.isFinite(point.baselineGridLoadKw))) {
            throw new Error("Backend returned incomplete hourly profiles.");
          }
          setBackendSnapshot({ key: backendRequestKey, response });
        })
        .catch(error => {
          if (controller.signal.aborted) return;
          setBackendError(error instanceof Error
            ? error.message : "Unable to calculate with the backend.");
          setBackendSnapshot(null);
        })
        .finally(() => {
          if (!controller.signal.aborted) setBackendLoading(false);
        });
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [planningReady, devicesLoading, planningSaving,
      devicesError, backendRequestKey, backendInput]);

  const serverResponse = backendSnapshot?.key === backendRequestKey
    ? backendSnapshot.response : null;

  const financialScheduleComplete = serverResponse !== null &&
    serverResponse.schedule.unmetMinutes === 0 &&
    !serverResponse.optimization.reason?.startsWith('At least one device');

  const serverOptimization: OptimizationMetrics = serverResponse ? {
    beforeLoad: serverResponse.schedule.hourly.map(hour => hour.baselineGridLoadKw),
    afterLoad: serverResponse.schedule.hourly.map(hour => hour.gridLoadKw),
    // A partially unserved plan is not a valid quote for complete usage.
    costBefore: financialScheduleComplete
      ? serverResponse.optimization.effectiveCostBeforeUah : null,
    costAfter: financialScheduleComplete
      ? serverResponse.optimization.effectiveCostAfterUah : null,
    peakBefore: serverResponse.optimization.peakKwBefore,
    peakAfter: serverResponse.optimization.peakKwAfter,
    savings30Days: serverResponse.optimization.savings30DaysUah,
    warning: serverResponse.optimization.reason
      ? `Savings estimate unavailable: ${serverResponse.optimization.reason}` : null,
  } : EMPTY_METRICS;

  const displayedOutageHours = coveredOutageHours(outageHours, outageIntervals);
  const schedule = serverResponse?.schedule ?? EMPTY_SCHEDULE;
  const overloadedHours = schedule.hourly.filter(point =>
    point.gridLoadKw > maxGridPowerKw + 0.000001
  ).map(point => ({ hour: point.hour, load: point.gridLoadKw }));

  function toggleOutage(hour: number) {
    hourlyOutagesEditedRef.current = true;
    setOutageHours(current =>
      current.includes(hour)
        ? current.filter(
            item => item !== hour
          )
        : [...current, hour].sort(
            (a, b) => a - b
          )
    );
  }

  if (!planningReady) {
    return (
      <div className="planning-page" role="status" style={{ padding: 28 }}>
        {planningError || "Loading your planning settings..."}
      </div>
    );
  }

  return (
    <div className="planning-page">
      <div className="canvas-1440">
        <header className="top-bar">
          <div className="algo-badge">
            <span className="dot dot-yellow" />

            <span className="algo-text">
              Active Algorithm:{" "}
              <strong className="algo-name">
                {SCENARIO_TITLES[scenario]}
              </strong>
            </span>
          </div>
        </header>

        <section className="page-view view-planning">
          <div className="page-header">
            <div>
              <h1 className="page-title">
                Scheduling &amp; Optimization
              </h1>

              <p className="page-subtitle">
                Manage appliance schedules, compare
                optimization scenarios, and configure
                <br />
                electricity tariffs and power outages.
              </p>
            </div>

            <div className="pill-switch">
              {(
                [
                  ["optimization", "Optimization"],
                  ["schedule", "Schedule"],
                  ["parameters", "Parameters"],
                ] as const
              ).map(([tab, title]) => (
                <button
                  key={tab}
                  type="button"
                  className={`pill-btn ${
                    activeTab === tab
                      ? "is-selected"
                      : ""
                  }`}
                  onClick={() =>
                    setActiveTab(tab)
                  }
                  aria-pressed={
                    activeTab === tab
                  }
                >
                  {title}
                </button>
              ))}
            </div>
          </div>

          <div
            role="status"
            style={{
              margin: "12px 0 16px",
              padding: "12px 16px",
              background: "#252323",
              borderRadius: "12px",
              color: "#ffffff",
              fontSize: "13px",
            }}
          >
            Maximum Grid Power: {" "}
            <strong style={{ color: "#FAD703" }}>
              {formattedPower(maxGridPowerKw, preferences.powerUnit)} {preferences.powerUnit}
            </strong>

            {planningSaving && (
              <span role="status" style={{ marginLeft: 12, color: "#bfbaba" }}>
                Saving parameters...
              </span>
            )}
            {planningError && (
              <p role="alert" style={{ color: "#fad703", marginTop: 8 }}>
                Could not save planning parameters: {planningError}
              </p>
            )}

            {overloadedHours.length > 0 && (
              <p style={{ color: "#FAD703", marginTop: 8 }}>
                Grid limit exceeded at: {" "}
                {overloadedHours
                  .map(
                    ({ hour, load }) =>
                      `${String(hour).padStart(2, "0")}:00 (${formattedPower(load, preferences.powerUnit)} ${preferences.powerUnit})`
                  )
                  .join(", ")}
              </p>
            )}

            {schedule.warnings.length > 0 && activeTab !== "schedule" && (
              <div style={{ color: "#FAD703", marginTop: 8 }}>
                {schedule.warnings.map((warning, index) => (
                  <p key={index} style={{ margin: "4px 0" }}>
                    {warning.message}
                  </p>
                ))}
              </div>
            )}
          </div>

          {activeTab === "optimization" && (
            <div className="plan-subview is-active">
              {(backendLoading || planningSaving || backendError) && (
                <p role="status" style={{
                  color: "#C6C6C6", fontSize: 12, margin: "0 0 12px 0",
                }}>
                  {backendLoading || planningSaving
                    ? "Calculating schedule..."
                    : `Unable to calculate schedule: ${backendError}`}
                </p>
              )}
              <OptimizationPreview
                metrics={serverOptimization}
                schedule={serverResponse}
                devices={userDevices}
                dayTariff={effectiveDayTariff}
                nightTariff={effectiveNightTariff}
                tariffType={tariffType}
                maxGridPowerKw={maxGridPowerKw}
                preferences={preferences}
                loading={devicesLoading || planningSaving || backendLoading}
                loadError={devicesError || backendError || (!serverResponse ? "No backend plan available." : "")}
              />
            </div>
          )}

          {activeTab === "schedule" && (
            <div className="plan-subview is-active">
              <SchedulePreview
                result={schedule}
                outageHours={displayedOutageHours}
                loading={devicesLoading || planningSaving || backendLoading}
                loadError={devicesError || backendError || (!serverResponse ? "No backend plan available." : "")}
                scenario={scenario}
                onScenarioChange={setScenario}
                powerUnit={preferences.powerUnit}
              />
            </div>
          )}

          {activeTab === "parameters" && (
            <div className="plan-subview is-active">
              <div className="params-grid">
                <div className="card-box tariffs-card">
                  <div>
                    <h2 className="card-heading">
                      Tariffs
                    </h2>

                    <p className="card-subcaption">
                      Configure electricity rates by time of day
                    </p>

                    <div className="subcard-box tariff-item" style={{ marginTop: 16, gap: 12 }}>
                      <div>
                        <p className="tariff-name">Tariff mode</p>
                        <p className="tariff-desc">Choose how electricity is priced</p>
                      </div>
                      <select
                        aria-label="Electricity tariff mode"
                        value={tariffType}
                        onChange={(event) => setTariffType(event.target.value as TariffMode)}
                        style={{
                          maxWidth: "185px",
                          minWidth: 0,
                          padding: "10px 8px",
                          border: 0,
                          borderRadius: 8,
                          background: "#3B3838",
                          color: "#FAD703",
                          fontSize: 12,
                          fontFamily: "inherit",
                        }}
                      >
                        <option value="custom">Custom day / night</option>
                        <option value="single">Single-zone</option>
                        <option value="dual">Dual-zone</option>
                        <option value="triple">Triple-zone</option>
                      </select>
                    </div>

                    {tariffType !== "custom" && (
                      <div className="subcard-box tariff-item" style={{ marginTop: 12 }}>
                        <div>
                          <p className="tariff-name">Base rate (UAH/kWh)</p>
                          <p className="tariff-desc">
                            {tariffType === "single" ? "Same rate at every hour" :
                              tariffType === "dual" ? "Night × 0.5; daytime × 1.0" :
                              "Night × 0.4; peak × 1.5; other × 1.0"}
                          </p>
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className="tariff-input"
                          value={baseRate}
                          onChange={(event) => setBaseRate(event.target.value)}
                          aria-label="Base tariff rate in UAH per kWh"
                        />
                      </div>
                    )}

                    {tariffType === "custom" && (
                    <div className="tariff-stack" style={{ marginTop: 14 }}>
                      <div className="subcard-box tariff-item">
                        <div>
                          <p className="tariff-name">
                            Day Tariff (07:00–23:00)
                          </p>

                          <p className="tariff-desc">
                            Standard electricity rate per kWh
                          </p>
                        </div>

                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          placeholder="4.0"
                          className="tariff-input"
                          value={dayTariff}
                          onChange={event =>
                            setDayTariff(
                              event.target.value
                            )
                          }
                          aria-label="Day tariff (UAH per kWh)"
                        />
                      </div>

                      <div className="subcard-box tariff-item">
                        <div>
                          <p className="tariff-name text-yellow">
                            Night Tariff (23:00–07:00)
                          </p>

                          <p className="tariff-desc">
                            Custom nighttime electricity rate
                          </p>
                        </div>

                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          placeholder="2.0"
                          className="tariff-input"
                          value={nightTariff}
                          onChange={event =>
                            setNightTariff(
                              event.target.value
                            )
                          }
                          aria-label="Night tariff (UAH per kWh)"
                        />
                      </div>
                    </div>
                    )}
                    {tariffReady && tariffType !== "custom" && (
                      <p className="card-subcaption" style={{ marginTop: 12 }}>
                        Day: {effectiveDayTariff?.toFixed(2)} UAH/kWh ·
                        Night: {effectiveNightTariff?.toFixed(2)} UAH/kWh
                        {tariffType === "triple" &&
                          ` · Peak: ${(parsedBaseRate! * 1.5).toFixed(2)} UAH/kWh`}
                      </p>
                    )}
                  </div>

                  <div className="subcard-box tariff-note">
                    Backend calculates the plan from your saved outage schedule and tariffs.
                    Minute-based intervals are conservatively approximated to hours.
                  </div>
                </div>

                <div className="card-box outages-card">
                  <div>
                    <h2 className="card-heading">
                      Scheduled Power Outages (24 Hours)
                    </h2>

                    <p className="card-subcaption">
                      Click on time slots to add or edit
                      power outage periods
                    </p>
                    {outageIntervals.length > 0 && (
                      <p role="note" style={{
                        marginTop: 12,
                        padding: "10px 12px",
                        borderRadius: 8,
                        background: "#3B3838",
                        color: "#FAD703",
                        fontSize: 12,
                      }}>
                        Saved minute-level outages (read-only):{" "}
                        {outageIntervals.map(interval =>
                          `${interval.start}–${interval.end}`
                        ).join(", ")}. They are preserved but cannot be edited in the hourly grid.
                        The calculation currently treats any affected hour as an outage.
                      </p>
                    )}
                  </div>

                  <div className="outages-grid">
                    {HOURS.map(hour => {
                      const selected =
                        outageHours.includes(hour);

                      return (
                        <button
                          type="button"
                          key={hour}
                          className={`outage-slot ${
                            selected
                              ? "is-outage"
                              : ""
                          }`}
                          onClick={() =>
                            toggleOutage(hour)
                          }
                          aria-pressed={selected}
                          aria-label={`${String(
                            hour
                          ).padStart(2, "0")}:00 — ${
                            selected
                              ? "Outage"
                              : "Available"
                          }`}
                        >
                          <span>
                            {String(hour).padStart(
                              2,
                              "0"
                            )}:00
                          </span>

                          {selected && (
                            <small>Outage</small>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
