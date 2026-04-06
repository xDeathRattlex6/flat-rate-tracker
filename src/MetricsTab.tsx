import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import * as api from "./api";
import type { MetricsDetail, MetricsFilter, SettingsDto } from "./types";

function todayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatCad(n: number): string {
  return n.toLocaleString("en-CA", { style: "currency", currency: "CAD" });
}

export function MetricsTab() {
  const [filter, setFilter] = useState<MetricsFilter>("today");
  const [metrics, setMetrics] = useState<MetricsDetail | null>(null);
  const [settings, setSettings] = useState<SettingsDto>({
    hourlyRate: 0,
    advancedTracking: false,
  });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const today = todayLocal();

  const refresh = useCallback(async () => {
    try {
      setMetrics(await api.getMetrics(filter, today));
    } catch (e) {
      console.error(e);
      setToast(String(e));
      setTimeout(() => setToast(null), 4000);
    }
  }, [filter, today]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(console.error);
  }, [filter, showAdvanced]);

  const modelChartData =
    metrics?.modelCounts.map((m) => ({
      label: m.label.length > 28 ? `${m.label.slice(0, 26)}…` : m.label,
      fullLabel: m.label,
      count: m.count,
    })) ?? [];

  const jobsChartData =
    metrics?.jobCountsAll.map((m) => ({
      label: m.label.length > 28 ? `${m.label.slice(0, 26)}…` : m.label,
      fullLabel: m.label,
      count: m.count,
    })) ?? [];

  const estEarnings =
    metrics != null ? metrics.totalHours * (settings.hourlyRate || 0) : 0;

  return (
    <div>
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Metrics</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Ranges use work dates on each RO. <strong>Today</strong> is the current calendar day;{" "}
          <strong>Current period</strong> is the pay period that contains today;{" "}
          <strong>Year to date</strong> is Jan 1 through today. Charts and totals follow the
          selection. Efficiency uses punched time minus breaks when Advanced Tracking is enabled on
          the Hours tab.
        </p>
        <div className="metric-pills">
          {(
            [
              ["today", "Today"],
              ["period", "Current period"],
              ["ytd", "Year to date"],
            ] as const
          ).map(([k, lab]) => (
            <button
              key={k}
              type="button"
              className={filter === k ? "active" : ""}
              onClick={() => setFilter(k)}
            >
              {lab}
            </button>
          ))}
        </div>

        <label
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: "0.5rem",
            cursor: "pointer",
            marginTop: "0.75rem",
            marginBottom: "0.5rem",
          }}
        >
          <input
            type="checkbox"
            checked={showAdvanced}
            onChange={(e) => setShowAdvanced(e.target.checked)}
          />
          Advanced tracking (efficiency &amp; earnings)
        </label>

        {metrics && (
          <>
            <div className="metrics-summary">
              <div className="metrics-card">
                <span className="hint">Avg hours / RO</span>
                <strong>{metrics.avgHoursPerRo.toFixed(2)}</strong>
              </div>
              <div className="metrics-card">
                <span className="hint">Total RO&apos;s</span>
                <strong>{metrics.roCount}</strong>
              </div>
              <div className="metrics-card">
                <span className="hint">Total flagged h</span>
                <strong>{metrics.totalHours.toFixed(2)}</strong>
              </div>
            </div>

            {showAdvanced && (
              <div className="metrics-summary" style={{ marginTop: "0.5rem" }}>
                <div className="metrics-card">
                  <span className="hint">Actual punched h</span>
                  <strong>{metrics.actualHours.toFixed(2)}</strong>
                </div>
                <div className="metrics-card">
                  <span className="hint">Efficiency</span>
                  <strong>
                    {metrics.actualHours > 0 ? `${metrics.avgEfficiencyPct.toFixed(0)}%` : "—"}
                  </strong>
                </div>
                <div className="metrics-card">
                  <span className="hint">Est. earnings (CAD)</span>
                  <strong>{formatCad(estEarnings)}</strong>
                </div>
              </div>
            )}

            <p className="hint" style={{ marginTop: "0.65rem", marginBottom: "0.35rem" }}>
              Earnings use flagged flat hours × hourly rate from Hours → Advanced Tracking (save
              settings there to update the rate).
            </p>

            <div className="metrics-charts-grid">
              <div className="panel metrics-chart-panel">
                <h3 style={{ marginTop: 0 }}>Jobs (line counts)</h3>
                {jobsChartData.length === 0 ? (
                  <p className="hint">No job lines in this range.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={320}>
                    <BarChart
                      data={jobsChartData}
                      layout="vertical"
                      margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
                    >
                      <XAxis type="number" tick={{ fill: "#64748b", fontSize: 11 }} />
                      <YAxis
                        type="category"
                        dataKey="label"
                        width={180}
                        tick={{ fill: "#334155", fontSize: 10 }}
                      />
                      <Tooltip
                        formatter={(value: number) => [value, "Lines"]}
                        labelFormatter={(_, payload) =>
                          (payload?.[0]?.payload as { fullLabel?: string } | undefined)
                            ?.fullLabel ?? ""
                        }
                      />
                      <Bar dataKey="count" fill="#8b5cf6" name="Lines" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
              <div className="panel metrics-chart-panel">
                <h3 style={{ marginTop: 0 }}>Vehicle models (RO counts)</h3>
                {modelChartData.length === 0 ? (
                  <p className="hint">No vehicle data in this range.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={320}>
                    <BarChart
                      data={modelChartData}
                      layout="vertical"
                      margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
                    >
                      <XAxis type="number" tick={{ fill: "#64748b", fontSize: 11 }} />
                      <YAxis
                        type="category"
                        dataKey="label"
                        width={180}
                        tick={{ fill: "#334155", fontSize: 10 }}
                      />
                      <Tooltip
                        formatter={(value: number) => [value, "ROs"]}
                        labelFormatter={(_, payload) =>
                          (payload?.[0]?.payload as { fullLabel?: string } | undefined)
                            ?.fullLabel ?? ""
                        }
                      />
                      <Bar dataKey="count" fill="#3b82f6" name="ROs" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
