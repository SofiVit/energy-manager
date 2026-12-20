import { useEffect, useMemo, useState } from "react";
import { Lightbulb, Zap } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { devicesApi, type UserDevice } from "../api/devicesApi";
import {
  dashboardApi,
  type DashboardSummary,
  type DashboardNotifications,
} from "../api/dashboardApi";
import { planningApi } from "../api/planningApi";
import {
  calculateBackendPlanning,
  toBackendStrategy,
  type BackendPlanningResult,
} from "../api/planningCalculationApi";
import "../styles/dashboard.css";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CATEGORY_COLORS = [
  "#60D94F", "#3978FF", "#FFD600", "#AE80FF", "#F5F5F5", "#B5B5B5",
];

export default function Dashboard() {
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [notifications, setNotifications] = useState<DashboardNotifications | null>(null);
  const [plan, setPlan] = useState<BackendPlanningResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [planningError, setPlanningError] = useState("");
  const [infoMode, setInfoMode] = useState<"tip" | "device">("tip");

  useEffect(() => {
    let controller: AbortController | null = null;

    async function refresh() {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const { signal } = current;

      setLoading(true);
      setError("");
      setPlanningError("");
      setPlan(null);

      try {
        // Devices are used only for category names. All energy results
        // come from the backend planning and dashboard endpoints.
        const [deviceList, dashboard, notices, prefs] = await Promise.all([
          devicesApi.getDevices(),
          dashboardApi.getSummary(signal),
          dashboardApi.getNotifications(signal),
          planningApi.getPreferences(),
        ]);
        if (signal.aborted) return;

        setDevices(deviceList);
        setSummary(dashboard);
        setNotifications(notices);

        try {
          // Read-only preview: visiting Dashboard must never save a schedule.
          const calculated = await calculateBackendPlanning({
            strategy: toBackendStrategy(prefs.scenario),
            daysHorizon: 30,
            persistSchedule: false,
          }, signal);
          if (!signal.aborted) {
            if (!calculated.mathEngineReady) {
              throw new Error("The planning engine is not ready.");
            }
            setPlan(calculated);
          }
        } catch (err) {
          if (!signal.aborted) {
            setPlanningError(err instanceof Error
              ? err.message : "Unable to calculate the backend forecast.");
          }
        }
      } catch (err) {
        if (!signal.aborted) {
          setError(err instanceof Error
            ? err.message : "Unable to load Dashboard data.");
          setSummary(null);
          setNotifications(null);
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }

    void refresh();
    // Refresh when returning to the page after editing devices or tariffs.
    window.addEventListener("focus", refresh);
    const noticeTimer = window.setInterval(() => {
      if (!controller || controller.signal.aborted) return;
      void dashboardApi.getNotifications(controller.signal)
        .then(value => {
          if (!controller?.signal.aborted) setNotifications(value);
        })
        .catch(() => { /* Keep the last known notification. */ });
    }, 60_000);

    return () => {
      controller?.abort();
      window.removeEventListener("focus", refresh);
      window.clearInterval(noticeTimer);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setInfoMode(current => current === "tip" ? "device" : "tip");
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [infoMode]);

  function switchInfo() {
    setInfoMode(current => current === "tip" ? "device" : "tip");
  }

  const data = useMemo(() => {
    const dailyKwh = plan?.summary.scheduledKwh ?? null;
    const totalConsumption = plan?.summary.weeklyKwh ?? null;
    const scheduleComplete = plan !== null && plan.schedule.unmetMinutes === 0;
    const totalCost = scheduleComplete && plan && summary && summary.active_devices > 0
      ? plan.summary.weeklyCostUah
      : null;

    // Seven equal days are a projection, not historical meter readings.
    const weeklyData = DAYS.map(day => ({
      day,
      kwh: dailyKwh === null ? 0 : Number(dailyKwh.toFixed(4)),
    }));

    const categoryNames = new Map<string, string>();
    for (const device of devices) {
      categoryNames.set(String(device.category_id),
        device.category_name ?? `Category ${device.category_id}`);
    }

    const categoryData = Object.entries(plan?.summary.byCategory ?? {})
      .filter(([, value]) => Number(value) > 0)
      .map(([id, value], index) => ({
        name: categoryNames.get(id) ?? "Other",
        value: Number(value),
        percentage: dailyKwh && dailyKwh > 0
          ? (Number(value) / dailyKwh) * 100 : 0,
        color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
      }));

    const topDevice = plan?.summary.byDevice
      .slice()
      .sort((a, b) => b.scheduledKwh - a.scheduledKwh)[0];

    return {
      weeklyData,
      totalConsumption,
      totalCost,
      activeDevicesCount: summary?.active_devices ?? null,
      categoryData,
      topDevice: topDevice?.scheduledKwh ? topDevice.title : null,
    };
  }, [devices, plan, summary]);

  const weeklySavings = plan && plan.schedule.unmetMinutes === 0 &&
    plan.optimization.reason === null &&
    plan.optimization.savings30DaysUah !== null
      ? Number((plan.optimization.savings30DaysUah * 7 / 30).toFixed(2))
      : null;

  const upcomingOutage = notifications?.next_outage ?? summary?.next_outage;

  const maxConsumption = Math.max(0, ...data.weeklyData.map(item => item.kwh));
  const rawStep = maxConsumption > 0 ? maxConsumption / 9 : 0.1;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = Math.ceil(rawStep / magnitude) * magnitude;
  const ticks = Array.from({ length: 10 },
    (_, index) => Number((index * step).toFixed(6)));

  return (
    <div className="dashboard">
      <main className="dashboard-main">
        <section className="dashboard-content">

          <div className="dashboard-page-title">
            <h1>Energy Overview</h1>
            <p>
              Monitor your energy consumption, track costs,
              manage devices, and discover ways to save.
            </p>
          </div>

          {error && (
            <p role="alert" style={{ color: "#ff9797" }}>
              {error}
            </p>
          )}

          {planningError && (
            <p role="status" style={{ color: "#fad703" }}>
              Backend planning: {planningError}
            </p>
          )}

          {!loading && upcomingOutage &&
            (upcomingOutage.is_active || notifications?.should_warn === true) && (
              <div
                role="alert"
                style={{
                  marginBottom: 16,
                  padding: "12px 16px",
                  borderRadius: 10,
                  border: "1px solid rgba(250, 215, 3, 0.4)",
                  backgroundColor: "rgba(250, 215, 3, 0.08)",
                  color: "#fad703",
                }}
              >
                {upcomingOutage.is_active
                  ? `Power outage is active (${upcomingOutage.start}–${upcomingOutage.end}).`
                  : `Power outage in ${Math.max(0, upcomingOutage.starts_in_minutes)} minutes (${upcomingOutage.start}–${upcomingOutage.end}).`}
                {(notifications?.critical_devices?.length ?? 0) > 0 && (
                  <span>
                    {" "}Devices without backup:{" "}
                    {notifications?.critical_devices
                      .map(device => device.title)
                      .join(", ")}.
                  </span>
                )}
              </div>
            )}
          {plan && plan.schedule.unmetMinutes > 0 && (
            <p role="status" style={{ color: "#fad703" }}>
              {plan.schedule.unmetMinutes} minutes could not be scheduled.
              Weekly cost and potential savings are unavailable for this incomplete plan.
            </p>
          )}

          <div className="statistics">
            <div className="stat-item">
              <p>Planned Weekly Consumption</p>
              <h2>
                {loading
                  ? "..."
                  : data.totalConsumption === null
                    ? "—"
                    : data.totalConsumption.toFixed(2)}
                {!loading && data.totalConsumption !== null && <span> kWh</span>}
              </h2>
            </div>

            <div className="stat-item">
              <p>Estimated Weekly Cost</p>
              <h2>
                {loading
                  ? "..."
                  : data.totalCost === null
                    ? "—"
                    : data.totalCost.toFixed(2)}
                {!loading && data.totalCost !== null && (
                  <span> UAH</span>
                )}
              </h2>
            </div>

            <div className="stat-item">
              <p>Active Devices</p>
              <h2>
                {loading
                  ? "..."
                  : data.activeDevicesCount ?? "—"}
              </h2>
            </div>

            <div className="stat-item">
              <p>Potential Savings</p>
              <h2>
                {loading ? "..." : weeklySavings === null ? "—" : weeklySavings.toFixed(2)}
                {!loading && weeklySavings !== null && <span> UAH/week</span>}
              </h2>
            </div>
          </div>

          <div className="dashboard-grid">
            <section className="chart-card">
              <div className="chart-header">
                <div>
                  <h3>Energy Consumption</h3>
                  <p>Projected daily plan repeated for 7 days · kWh</p>
                </div>

                <span className="weekly-badge">
                  Weekly
                </span>
              </div>

              <div className="bar-chart-container" style={{ position: "relative" }}>
                {loading ? (
                  <p>Loading backend plan...</p>
                ) : !plan ? (
                  <p>Backend forecast unavailable.</p>
                ) : data.totalConsumption === 0 ? (
                  <p>No active device consumption yet.</p>
                ) : (
                  <>
                    
                    <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.weeklyData}
                      margin={{
                        top: 10,
                        right: 8,
                        left: 4,
                        bottom: 4,
                      }}
                    >
                      <CartesianGrid
                        vertical={false}
                        stroke="#666060"
                      />

                      <XAxis
                        dataKey="day"
                        axisLine={false}
                        tickLine={false}
                        tick={{
                          fill: "#C6C6C6",
                          fontSize: 12,
                        }}
                      />

                      <YAxis
                        domain={[0, ticks[9]]}
                        ticks={ticks}
                        axisLine={false}
                        tickLine={false}
                        width={44}
                        tick={{
                          fill: "#C6C6C6",
                          fontSize: 11,
                        }}
                        tickFormatter={value =>
                          Number(value).toFixed(2)
                        }
                      />

                      <Tooltip
                        formatter={value => [
                          `${Number(value).toFixed(4)} kWh`,
                          "Planned energy",
                        ]}
                      />

                      <Bar
                        dataKey="kwh"
                        fill="#3978FF"
                        radius={[8, 8, 0, 0]}
                        maxBarSize={48}
                      />
                    </BarChart>
                    </ResponsiveContainer>
                  </>
                )}
              </div>
            </section>

            <div className="right-column">
              <section className="rotating-info-card">
                <div className="rotating-info-text">
                  <div className="rotating-info-heading">
                    <h3>
                      {infoMode === "tip"
                        ? "Energy saving tip"
                        : "Highest Consumption"}
                    </h3>

                    <div className="rotating-info-actions">
                      <button
                        type="button"
                        className="rotating-info-button"
                        onClick={switchInfo}
                        aria-label="Switch information card"
                        title="Switch information"
                      >
                        {infoMode === "tip" ? (
                          <Lightbulb size={17} />
                        ) : (
                          <Zap size={17} />
                        )}
                      </button>
                    </div>
                  </div>

                  {infoMode === "tip" ? (
                    <p>
                      Review the operating hours of your devices
                      to find opportunities to reduce energy
                      consumption.
                    </p>
                  ) : loading ? (
                    <p>Loading device data...</p>
                  ) : error ? (
                    <p>Device data unavailable.</p>
                  ) : data.topDevice ? (
                    <>
                      <p>{data.topDevice}</p>
                      <small>
                        Device with the highest estimated
                        daily energy consumption.
                      </small>
                    </>
                  ) : (
                    <p>No active devices to analyze.</p>
                  )}
                </div>
              </section>

              <section className="donut-card">
                <h3>
                  Energy Usage
                  <br />
                  by Category
                </h3>

                <div className="donut-chart">
                  {loading ? (
                    <p>Loading...</p>
                  ) : !plan ? (
                    <p>Category forecast unavailable.</p>
                  ) : data.categoryData.length === 0 ? (
                    <p>No category data yet.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.categoryData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius="60%"
                          outerRadius="83%"
                          paddingAngle={3}
                          cornerRadius={5}
                          stroke="none"
                        >
                          {data.categoryData.map((item, index) => (
                            <Cell
                              key={`${item.name}-${index}`}
                              fill={item.color}
                            />
                          ))}
                        </Pie>

                        <Tooltip
                          formatter={value => [
                            `${Number(value).toFixed(4)} kWh`,
                            "Planned energy",
                          ]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="chart-legend">
                  {!loading && !!plan &&
                    data.categoryData.map((item, index) => (
                      <div
                        key={`${item.name}-${index}`}
                        className="legend-item"
                      >
                        <span
                          className="legend-dot"
                          style={{
                            backgroundColor: item.color,
                          }}
                        />
                        <span>
                          {item.name} —{" "}
                          {item.percentage.toFixed(0)}%
                        </span>
                      </div>
                    ))}
                </div>
              </section>
            </div>
          </div>

        </section>
      </main>
    </div>
  );
}
