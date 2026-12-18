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
import {
  devicesApi,
  type UserDevice,
} from "../api/devicesApi";
import { calculateDashboard } from "./dashboardData";
import { getAuthToken } from "../api/authApi";
import { sourcesApi, type UserSource } from "../api/sourcesApi";
import {
  calculateWeeklyPlanningMetrics,
  type ProfileTariff,
} from "./dashboardSavings";
import "../styles/dashboard.css";

export default function Dashboard() {
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [profileTariff, setProfileTariff] = useState<ProfileTariff | null>(null);
  const [tariffLoading, setTariffLoading] = useState(true);
  const [sources, setSources] = useState<UserSource[]>([]);
  const [sourcesReady, setSourcesReady] = useState(false);

  const [infoMode, setInfoMode] = useState<"tip" | "device">("tip");

  useEffect(() => {
    let mounted = true;

    async function loadDevices() {
      try {
        const deviceList = await devicesApi.getDevices();

        if (mounted) {
          setDevices(deviceList);
          setError("");
        }
      } catch (err) {
        if (mounted) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load devices."
          );
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadDevices();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const token = getAuthToken();

    async function loadTariff() {
      try {
        if (!token) throw new Error("Authentication required.");
        const apiBase = (
          import.meta.env.VITE_API_URL || "http://localhost:5000"
        ).replace(/\/$/, "");

        const response = await fetch(`${apiBase}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(`Failed to load profile (${response.status}).`);

        const user = (await response.json()) as ProfileTariff;
        if (mounted) setProfileTariff(user);
      } catch (err) {
        if (mounted) console.error("Tariff loading error:", err);
      } finally {
        if (mounted) setTariffLoading(false);
      }
    }

    void loadTariff();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    async function loadSources() {
      try {
        const list = await sourcesApi.getSources();
        if (mounted) {
          setSources(list);
          setSourcesReady(true);
        }
      } catch (err) {
        if (mounted) console.error("Sources loading error:", err);
      }
    }

    void loadSources();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setInfoMode(current =>
        current === "tip" ? "device" : "tip"
      );
    }, 8000);

    return () => window.clearTimeout(timer);
  }, [infoMode]);

  function switchInfo() {
    setInfoMode(current =>
      current === "tip" ? "device" : "tip"
    );
  }

  const weeklyMetrics = useMemo(() => {
    if (loading || error || tariffLoading || !sourcesReady || !profileTariff) {
      return null;
    }
    return calculateWeeklyPlanningMetrics(devices, sources, profileTariff);
  }, [loading, error, tariffLoading, sourcesReady, profileTariff, devices, sources]);

  const data = useMemo(
    () => calculateDashboard(devices, null, weeklyMetrics?.costUah ?? null),
    [devices, weeklyMetrics]
  );

  const weeklySavings = weeklyMetrics?.savingsUah ?? null;

  const maxConsumption = Math.max(
    0,
    ...data.weeklyData.map(item => item.kwh)
  );

  const rawStep = maxConsumption > 0
    ? maxConsumption / 9
    : 0.1;

  const magnitude = Math.pow(
    10,
    Math.floor(Math.log10(rawStep))
  );

  const step = Math.ceil(rawStep / magnitude) * magnitude;

  const ticks = Array.from(
    { length: 10 },
    (_, index) => Number((index * step).toFixed(6))
  );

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

          <div className="statistics">
            <div className="stat-item">
              <p>Estimated Requested Consumption</p>
              <h2>
                {loading
                  ? "..."
                  : error
                    ? "—"
                    : data.totalConsumption.toFixed(2)}
                {!loading && !error && <span> kWh</span>}
              </h2>
            </div>

            <div className="stat-item">
              <p>Energy Cost</p>
              <h2>
                {loading || tariffLoading
                  ? "..."
                  : error || data.totalCost === null
                    ? "—"
                    : data.totalCost.toFixed(2)}
                {!loading && !tariffLoading && !error && data.totalCost !== null && (
                  <span> UAH</span>
                )}
              </h2>
            </div>

            <div className="stat-item">
              <p>Active Devices</p>
              <h2>
                {loading
                  ? "..."
                  : error
                    ? "—"
                    : data.activeDevicesCount}
              </h2>
            </div>

            <div className="stat-item">
              <p>Potential Savings</p>
              <h2>
                {weeklySavings === null ? "—" : weeklySavings.toFixed(2)}
                {weeklySavings !== null && <span> UAH/week</span>}
              </h2>
            </div>
          </div>

          <div className="dashboard-grid">
            <section className="chart-card">
              <div className="chart-header">
                <div>
                  <h3>Energy Consumption</h3>
                  <p>Estimated consumption · kWh</p>
                </div>

                <span className="weekly-badge">
                  Weekly
                </span>
              </div>

              <div className="bar-chart-container" style={{ position: "relative" }}>
                {loading ? (
                  <p>Loading consumption data...</p>
                ) : error ? (
                  <p>Unable to calculate energy consumption.</p>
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
                          "Consumption",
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
                  ) : error ? (
                    <p>Category data unavailable.</p>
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
                          {data.categoryData.map(item => (
                            <Cell
                              key={item.name}
                              fill={item.color}
                            />
                          ))}
                        </Pie>

                        <Tooltip
                          formatter={value => [
                            `${Number(value).toFixed(4)} kWh`,
                            "Consumption",
                          ]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="chart-legend">
                  {!loading && !error &&
                    data.categoryData.map(item => (
                      <div
                        key={item.name}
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
