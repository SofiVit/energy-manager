import { useEffect, useMemo, useState } from "react";
import { devicesApi, type UserDevice } from "../api/devicesApi";
import { sourcesApi, type UserSource } from "../api/sourcesApi";
import { planningApi, type PlanningPreferences } from "../api/planningApi";
import { settingsApi } from "../api/settingsApi";
import { generatePlanningSchedule } from "./planningSchedule";
import { isTariffConfigured, tariffRateForHour } from "./energyTariffs";
import "../styles/analytics.css";

type Period = "day" | "week" | "month" | "year";

type ChartData = {
  labels: string[];
  values: number[];
};

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];

const DEVICE_COLORS = [
  "#73DF58",
  "#2962FF",
  "#FAD703",
  "#B58DFF"
];

function formatEnergy(value: number): string {
  return value.toFixed(value >= 10 ? 1 : 2);
}

function formatMoney(value: number): string {
  return value.toFixed(2);
}

function EnergyLineChart({
  labels,
  values,
  xAxisLabel
}: ChartData & { xAxisLabel: string }) {
  const left = 54;
  const right = 692;
  const top = 14;
  const bottom = 148;

  const maximum = Math.max(0, ...values);
  const scaleMax = maximum > 0 ? maximum * 1.15 : 1;

  const x = (index: number) =>
    left +
    (index / Math.max(1, values.length - 1)) *
      (right - left);

  const y = (value: number) =>
    bottom - (value / scaleMax) * (bottom - top);

  const points = values.map((value, index) => ({
    x: x(index),
    y: y(value),
    value
  }));

  const line = points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${point.x},${point.y}`
    )
    .join(" ");

  const area = points.length
    ? `${line} L${points[points.length - 1].x},${bottom} L${left},${bottom} Z`
    : "";

  const labelStep =
    labels.length > 12
      ? 4
      : 1;

  return (
    <svg
      className="em-analytics-chart-svg"
      viewBox="0 -12 720 212"
      role="img"
      aria-label="Estimated energy consumption chart"
    >
      <text
        x="12"
        y="-1"
        fill="#C6C6C6"
        fontSize="11"
      >
        kWh
      </text>

      {[0, 0.25, 0.5, 0.75, 1].map((step) => {
        const value = scaleMax * step;
        const lineY = y(value);

        return (
          <g key={step}>
            <line
              x1={left}
              y1={lineY}
              x2={right}
              y2={lineY}
              className="em-analytics-grid-line"
            />
            <text
              x={left - 9}
              y={lineY + 4}
              textAnchor="end"
              className="em-analytics-axis-label"
            >
              {formatEnergy(value)}
            </text>
          </g>
        );
      })}

      <path
        d={area}
        className="em-analytics-area"
      />

      <path
        d={line}
        className="em-analytics-line"
      />

      {points.map((point, index) => (
        <circle
          key={index}
          cx={point.x}
          cy={point.y}
          r="2.5"
          className="em-analytics-point"
        >
          <title>
            {labels[index]}: {formatEnergy(point.value)} kWh
          </title>
        </circle>
      ))}

      {labels.map((label, index) => {
        const shouldShow =
          index % labelStep === 0 ||
          index === labels.length - 1;

        if (!shouldShow) return null;

        return (
          <text
            key={`${label}-${index}`}
            x={x(index)}
            y={174}
            textAnchor="middle"
            className="em-analytics-axis-label"
          >
            {label}
          </text>
        );
      })}

      <text
        x={(left + right) / 2}
        y="197"
        fill="#C6C6C6"
        fontSize="11"
        textAnchor="middle"
      >
        {xAxisLabel}
      </text>
    </svg>
  );
}

function CostBarChart({
  values,
  labels
}: ChartData) {
  const maxValue = Math.max(1, ...values);
  const bottom = 148;
  const top = 15;

  const barWidth = 19;
  const left = 55;
  const step = 52;

  return (
    <svg
      className="em-analytics-chart-svg"
      viewBox="0 -12 720 212"
      role="img"
      aria-label="Estimated monthly electricity costs"
    >
      <text
        x="12"
        y="-1"
        fill="#C6C6C6"
        fontSize="11"
      >
        UAH
      </text>

      {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
        const gridY =
          bottom - fraction * (bottom - top);

        return (
          <g key={fraction}>
            <line
              x1={left}
              y1={gridY}
              x2="700"
              y2={gridY}
              className="em-analytics-grid-line"
            />
            <text
              x="47"
              y={gridY + 4}
              textAnchor="end"
              className="em-analytics-axis-label"
            >
              {(maxValue * fraction).toFixed(0)}
            </text>
          </g>
        );
      })}

      {values.map((value, index) => {
        const height =
          (value / maxValue) * (bottom - top);

        const barX = left + 18 + index * step;

        return (
          <g key={labels[index]}>
            <rect
              x={barX}
              y={bottom - height}
              width={barWidth}
              height={Math.max(0, height)}
              rx="3"
              className="em-analytics-cost-bar"
            >
              <title>
                {labels[index]}: {formatMoney(value)} UAH
              </title>
            </rect>

            <text
              x={barX + barWidth / 2}
              y={174}
              textAnchor="middle"
              className="em-analytics-axis-label"
            >
              {labels[index]}
            </text>
          </g>
        );
      })}

      <text
        x="377"
        y="197"
        fill="#C6C6C6"
        fontSize="11"
        textAnchor="middle"
      >
        Months
      </text>
    </svg>
  );
}

export default function Analytics() {
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [sources, setSources] = useState<UserSource[]>([]);
  const [planningSettings, setPlanningSettings] = useState<PlanningPreferences>({
    dayTariff: null,
    nightTariff: null,
    tariffType: "custom",
    baseRateUah: null,
    outageHours: [],
    scenario: "cost",
  });
  const [maxGridPowerKw, setMaxGridPowerKw] = useState(3.7);
  const [period, setPeriod] = useState<Period>("day");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    Promise.all([
      devicesApi.getDevices(),
      sourcesApi.getSources(),
      planningApi.getPreferences(),
      settingsApi.getProfile(),
    ])
      .then(([deviceList, sourceList, planning, profile]) => {
        if (!mounted) return;
        const maxPower = Number(profile.max_power_limit_kw);
        if (!Number.isFinite(maxPower) || maxPower <= 0) {
          throw new Error("Invalid maximum grid power from backend.");
        }
        setDevices(deviceList);
        setSources(sourceList);
        setPlanningSettings(planning);
        setMaxGridPowerKw(maxPower);
      })
      .catch((err: unknown) => {
        if (mounted) setError(err instanceof Error ? err.message : "Unable to load analytics data.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => { mounted = false; };
  }, []);

  const activeDevices = useMemo(
    () => devices.filter((device) => device.is_active),
    [devices]
  );

  const schedule = useMemo(
    () =>
      generatePlanningSchedule(devices, {
        dayTariff: planningSettings.dayTariff,
        nightTariff: planningSettings.nightTariff,
        tariffType: planningSettings.tariffType,
        baseRateUah: planningSettings.baseRateUah,
        outageHours: planningSettings.outageHours,
        sources,
        maxPowerKw: maxGridPowerKw,
        scenario: planningSettings.scenario,
      }),
    [devices, planningSettings, sources, maxGridPowerKw]
  );

  const analytics = useMemo(() => {
    const plannedById = new Map(
      schedule.devices.map((item) => [item.id, item])
    );

    const consumptionByDevice = activeDevices
      .map((device) => {
        const planned = plannedById.get(device.id);

        const minutes = planned
          ? planned.slotMinutes.reduce(
              (sum, current) => sum + current,
              0
            )
          : 0;

        return {
          id: device.id,
          title: device.title,
          kwh:
            (device.power_watts * minutes) / 60000,
          powerWatts: device.power_watts
        };
      })
      .sort((a, b) => b.kwh - a.kwh);

    const dailyKwh = consumptionByDevice.reduce(
      (sum, device) => sum + device.kwh,
      0
    );

    const hourlyKwh = Array.from(
      { length: 24 },
      (_, hour) => {
        return activeDevices.reduce((sum, device) => {
          const planned = plannedById.get(device.id);

          const minutes =
            planned?.slotMinutes[hour] ?? 0;

          return (
            sum +
            (device.power_watts * minutes) / 60000
          );
        }, 0);
      }
    );

    const hasTariffs = isTariffConfigured(planningSettings);

    const scheduleComplete =
      activeDevices.length > 0 &&
      activeDevices.every((device) => {
        const planned = plannedById.get(device.id);
        return (
          planned !== undefined &&
          planned.scheduledMinutes >=
            planned.requestedMinutes - 0.01
        );
      });

    let dailyCost: number | null = null;

    if (
      activeDevices.length > 0 &&
      hasTariffs &&
      scheduleComplete &&
      schedule.backupEnergyWh === 0
    ) {
      let calculatedCost = 0;

      for (const device of activeDevices) {
        const planned = plannedById.get(device.id);

        if (!planned) continue;

        planned.slotMinutes.forEach((minutes, hour) => {
          const rate = tariffRateForHour(hour, planningSettings);
          const slot = planned.slots[hour];
          if (minutes <= 0 || slot === "idle" || slot === "bat" || rate === null) {
            return;
          }
          calculatedCost += (device.power_watts * minutes / 60000) * rate;
        });
      }

      dailyCost = calculatedCost;
    }

    return {
      consumptionByDevice,
      dailyKwh,
      hourlyKwh,
      dailyCost,
      scheduleComplete,
      forecast30Kwh: scheduleComplete
        ? dailyKwh * 30
        : null,
      forecast30Cost: dailyCost === null
        ? null
        : dailyCost * 30,
    };
  }, [
    activeDevices,
    schedule,
    planningSettings
  ]);

  const daysInMonths = useMemo(() => {
    const year = new Date().getFullYear();

    return MONTHS.map((_, month) =>
      new Date(year, month + 1, 0).getDate()
    );
  }, []);

  const chartData = useMemo<ChartData>(() => {
    if (period !== "day" && !analytics.scheduleComplete) {
      return { labels: [], values: [] };
    }

    if (period === "day") {
      return {
        labels: Array.from(
          { length: 24 },
          (_, hour) =>
            `${String(hour).padStart(2, "0")}:00`
        ),
        values: analytics.hourlyKwh
      };
    }

    if (period === "week") {
      return {
        labels: [
          "Mon", "Tue", "Wed", "Thu",
          "Fri", "Sat", "Sun"
        ],
        values: Array(7).fill(analytics.dailyKwh)
      };
    }

    if (period === "month") {
      const currentMonth = new Date().getMonth();
      const numberOfDays = daysInMonths[currentMonth] ?? 30;
      const weeks = Array.from(
        { length: Math.ceil(numberOfDays / 7) },
        (_, index) => {
          const firstDay = index * 7 + 1;
          const lastDay = Math.min(numberOfDays, firstDay + 6);
          return { firstDay, lastDay, days: lastDay - firstDay + 1 };
        }
      );

      return {
        labels: weeks.map(
          (week) => `${week.firstDay}–${week.lastDay}`
        ),
        values: weeks.map(
          (week) => analytics.dailyKwh * week.days
        ),
      };
    }

    return {
      labels: MONTHS,
      values: daysInMonths.map(
        (days) => analytics.dailyKwh * days
      )
    };
  }, [period, analytics, daysInMonths]);

  const monthlyCosts = useMemo(
    () =>
      daysInMonths.map((days) =>
        (analytics.dailyCost ?? 0) * days
      ),
    [daysInMonths, analytics.dailyCost]
  );

  const chartHasData =
    chartData.values.some((value) => value > 0);

  const donutItems = useMemo(() => {
    const all = analytics.consumptionByDevice.filter(
      (item) => item.kwh > 0
    );

    const items = all.slice(0, 3).map((item) => ({
      title: item.title,
      kwh: item.kwh
    }));

    if (all.length > 3) {
      items.push({
        title: "Other devices",
        kwh: all.slice(3).reduce(
          (sum, item) => sum + item.kwh,
          0
        )
      });
    }

    return items;
  }, [analytics.consumptionByDevice]);

  const donutBackground = useMemo(() => {
    if (analytics.dailyKwh <= 0) {
      return "#252323";
    }

    let currentDegree = 0;

    const segments = donutItems.map((item, index) => {
      const start = currentDegree;

      currentDegree +=
        (item.kwh / analytics.dailyKwh) * 360;

      return `${DEVICE_COLORS[index]} ${start}deg ${currentDegree}deg`;
    });

    return `conic-gradient(${segments.join(", ")})`;
  }, [donutItems, analytics.dailyKwh]);

  if (loading) {
    return (
      <main className="analytics-page">
        <p>Loading analytics...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="analytics-page">
        <p>{error}</p>
      </main>
    );
  }

  return (
    <main className="analytics-page">
      <header className="em-analytics-header">
        <h1>
          Energy Consumption &amp; Cost Analysis
        </h1>
        <p>
          Explore energy consumption estimates, device usage,
          costs, and future forecasts.
        </p>
      </header>

      <div className="em-analytics-grid">
        {/* ENERGY CONSUMPTION */}

        <section className="em-analytics-card em-history-card">
          <div className="em-history-header">
            <div>
              <h2>Energy Consumption Estimate</h2>
              <p>
                {analytics.scheduleComplete
                  ? "Projected consumption from your device schedules"
                  : "Partial planned consumption — check Planning"}
              </p>
            </div>

            <div className="em-period-switch">
              {(
                ["day", "week", "month", "year"] as Period[]
              ).map((item) => (
                <button
                  key={item}
                  type="button"
                  className={
                    period === item ? "active" : ""
                  }
                  onClick={() => setPeriod(item)}
                >
                  {item.charAt(0).toUpperCase() +
                    item.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="em-analytics-chart">
            {chartHasData ? (
              <EnergyLineChart
                labels={chartData.labels}
                values={chartData.values}
                xAxisLabel={
                  period === "day" ? "Time (hours)" :
                  period === "week" ? "Days of the week" :
                  period === "month" ? "Days of the month" :
                  "Months"
                }
              />
            ) : (
              <div className="em-analytics-empty">
                {period !== "day" && !analytics.scheduleComplete
                  ? "Forecast unavailable: schedule is incomplete."
                  : "No scheduled consumption to display."}
              </div>
            )}
          </div>
        </section>

        {/* CONSUMPTION BY DEVICE */}

        <section className="em-analytics-card em-device-card">
          <div className="em-center-heading">
            <h2>Consumption by Device</h2>
            <p>
              {analytics.scheduleComplete
                ? "Estimated daily energy consumption by appliance"
                : "Partial scheduled energy consumption by appliance"}
            </p>
          </div>

          <div
            className="em-device-donut"
            style={{
              background: donutBackground
            }}
            role="img"
            aria-label="Consumption distribution by device"
          >
            <div className="em-device-donut-hole">
              {analytics.dailyKwh > 0 && (
                <>
                  <strong>
                    {formatEnergy(analytics.dailyKwh)}
                  </strong>
                  <span>kWh/day</span>
                </>
              )}
            </div>
          </div>

          <div className="em-device-legend">
            {donutItems.length ? (
              donutItems.map((item, index) => (
                <div
                  className="em-device-legend-item"
                  key={item.title}
                >
                  <span
                    className="em-legend-dot"
                    style={{
                      background: DEVICE_COLORS[index]
                    }}
                  />
                  <span className="em-legend-name">
                    {item.title}
                  </span>
                  <strong>
                    {Math.round(
                      (item.kwh / analytics.dailyKwh) * 100
                    )}%
                  </strong>
                </div>
              ))
            ) : (
              <p className="em-no-devices">
                {activeDevices.length === 0
                  ? "No active devices."
                  : "No scheduled consumption."}
              </p>
            )}
          </div>
        </section>

        {/* COST ANALYSIS */}

        <section className="em-analytics-card em-cost-card">
          <div>
            <h2>Estimated Cost by Month</h2>
            <p>
              Projected costs if today's schedule repeats daily
              (UAH, not actual bills)
            </p>
          </div>

          <div className="em-analytics-chart">
            {analytics.dailyCost !== null ? (
              <CostBarChart
                labels={MONTHS}
                values={monthlyCosts}
              />
            ) : (
              <div className="em-analytics-empty">
                Cost estimate unavailable.
                <small>
                  Set tariffs in Planning and ensure the
                  schedule is complete without backup power.
                </small>
              </div>
            )}
          </div>
        </section>

        {/* ENERGY FORECAST */}

        <section className="em-analytics-card em-forecast-card">
          <div className="em-center-heading">
            <h2>Energy Forecast</h2>
            <p>
              Estimated consumption and cost
              for the next 30 days
            </p>
          </div>

          <div className="em-forecast-metric">
            <span>Predicted consumption</span>

            <div className="em-forecast-value">
              {analytics.forecast30Kwh === null
                ? "—"
                : formatEnergy(analytics.forecast30Kwh)}
              {analytics.forecast30Kwh !== null && (
                <small> kWh</small>
              )}
            </div>

          </div>

          <div className="em-forecast-metric">
            <span>Estimated cost</span>

            <div className="em-forecast-value">
              {analytics.forecast30Cost === null
                ? "—"
                : `₴${formatMoney(
                    analytics.forecast30Cost
                  )}`}
            </div>

          </div>

          <div className="em-forecast-note">
            {analytics.scheduleComplete
              ? "Daily schedule × 30 days"
              : "Schedule incomplete"}
            <strong>
              {analytics.scheduleComplete ? "Estimate" : "Unavailable"}
            </strong>
          </div>
        </section>
      </div>
    </main>
  );
}
