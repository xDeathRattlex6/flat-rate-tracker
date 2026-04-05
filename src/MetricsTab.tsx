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
import type { MetricsDetail, MetricsFilter } from "./types";

function todayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function MetricsTab() {
  const [filter, setFilter] = useState<MetricsFilter>("week");
  const [metrics, setMetrics] = useState<MetricsDetail | null>(null);
  const [showJobsModal, setShowJobsModal] = useState(false);
  const [showModelsModal, setShowModelsModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const today = todayLocal();

  const refresh = useCallback(async () => {
    try {
      setMetrics(await api.getMetrics(filter, today));
    } catch (e) {
      console.error(e);
      setToast(String(e));
      setTimeout(() => setToast(null), 3000);
    }
  }, [filter, today]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const chartData =
    metrics?.modelCounts.map((m) => ({
      label: m.label.length > 28 ? `${m.label.slice(0, 26)}…` : m.label,
      fullLabel: m.label,
      count: m.count,
    })) ?? [];

  return (
    <div>
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Metrics</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Week = Sunday–Saturday (local). Uses work dates on each RO. Efficiency = flagged flat hours ÷
          punched actual hours (when you use Advanced Tracking).
        </p>
        <div className="metric-pills">
          {(
            [
              ["day", "Day"],
              ["week", "Week"],
              ["month", "Month"],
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

        {metrics && (
          <>
            <div className="metrics-summary">
              <div className="metrics-card">
                <span className="hint">Avg hours / RO</span>
                <strong>{metrics.avgHoursPerRo.toFixed(2)}</strong>
              </div>
              <div className="metrics-card">
                <span className="hint">Paid lines / RO</span>
                <strong>{metrics.avgPaidLinesPerRo.toFixed(2)}</strong>
              </div>
              <div className="metrics-card">
                <span className="hint">Avg efficiency</span>
                <strong>
                  {metrics.actualHours > 0 ? `${metrics.avgEfficiencyPct.toFixed(0)}%` : "—"}
                </strong>
              </div>
              <div className="metrics-card">
                <span className="hint">ROs (with lines)</span>
                <strong>{metrics.roCount}</strong>
              </div>
              <div className="metrics-card">
                <span className="hint">Total flagged h</span>
                <strong>{metrics.totalHours.toFixed(2)}</strong>
              </div>
              <div className="metrics-card">
                <span className="hint">Actual punched h</span>
                <strong>{metrics.actualHours.toFixed(2)}</strong>
              </div>
            </div>

            <h3>Top 10 jobs (line count)</h3>
            <div className="job-counts panel" style={{ padding: "0.5rem", marginBottom: "0.75rem" }}>
              <table className="lines-table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Count</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.jobCountsTop10.map((r, i) => (
                    <tr key={`${r.label}-${i}`}>
                      <td>{r.label}</td>
                      <td>{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ gap: "0.5rem", marginBottom: "1rem" }}>
              <button type="button" className="btn btn-primary" onClick={() => setShowJobsModal(true)}>
                View all jobs (table)
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setShowModelsModal(true)}>
                View models (chart)
              </button>
            </div>

            <h3>Vehicle models (counts)</h3>
            <div className="job-counts panel" style={{ padding: "0.5rem" }}>
              <table className="lines-table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Count</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.modelCounts.map((r, i) => (
                    <tr key={`${r.label}-${i}`}>
                      <td>{r.label}</td>
                      <td>{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {showJobsModal && metrics && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setShowJobsModal(false)}
        >
          <div
            className="modal-panel"
            role="dialog"
            aria-labelledby="jobs-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-panel__head">
              <h2 id="jobs-modal-title" style={{ margin: 0, fontSize: "1.1rem" }}>
                All jobs
              </h2>
              <button type="button" className="btn" onClick={() => setShowJobsModal(false)}>
                Close
              </button>
            </div>
            <div className="modal-panel__body">
              <table className="lines-table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Count</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.jobCountsAll.map((r, i) => (
                    <tr key={`${r.label}-${i}`}>
                      <td>{r.label}</td>
                      <td>{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {showModelsModal && metrics && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setShowModelsModal(false)}
        >
          <div
            className="modal-panel"
            role="dialog"
            aria-labelledby="models-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-panel__head">
              <h2 id="models-modal-title" style={{ margin: 0, fontSize: "1.1rem" }}>
                Models worked on
              </h2>
              <button type="button" className="btn" onClick={() => setShowModelsModal(false)}>
                Close
              </button>
            </div>
            <div className="modal-panel__body">
              {chartData.length === 0 ? (
                <p className="hint">No vehicle data in this range.</p>
              ) : (
                <ResponsiveContainer width="100%" height={360}>
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 8, right: 24, left: 8, bottom: 8 }}
                  >
                    <XAxis type="number" tick={{ fill: "#64748b", fontSize: 12 }} />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={200}
                      tick={{ fill: "#334155", fontSize: 11 }}
                    />
                    <Tooltip
                      formatter={(value: number) => [value, "ROs"]}
                      labelFormatter={(_, payload) =>
                        (payload?.[0]?.payload as { fullLabel?: string } | undefined)
                          ?.fullLabel ?? ""
                      }
                    />
                    <Bar dataKey="count" fill="#3b82f6" name="Count" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
