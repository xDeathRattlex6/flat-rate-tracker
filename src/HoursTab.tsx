import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import type {
  ClockStatus,
  JobType,
  PayPeriod,
  RoDetail,
  RoLine,
  RoSummary,
  SettingsDto,
  VehicleModel,
} from "./types";

const CUSTOM_VEHICLE = "Custom (type below)";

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

function periodTone(p: PayPeriod, today: string): "current" | "past" | "future" {
  if (p.startDate <= today && p.endDate >= today) return "current";
  if (p.endDate < today) return "past";
  return "future";
}

function resolveVehicle(
  value: string,
  models: VehicleModel[],
): { vehicleModelId: number | null; vehicleCustom: string } {
  const t = value.trim();
  const exact = models.find((m) => m.label === t);
  if (exact) {
    if (exact.label === CUSTOM_VEHICLE) {
      return { vehicleModelId: exact.id, vehicleCustom: "" };
    }
    return { vehicleModelId: exact.id, vehicleCustom: "" };
  }
  return { vehicleModelId: null, vehicleCustom: t };
}

function vehicleInputValue(d: RoDetail, models: VehicleModel[]): string {
  const customRow = models.find((m) => m.label === CUSTOM_VEHICLE);
  if (customRow && d.vehicleModelId === customRow.id) {
    return d.vehicleCustom || CUSTOM_VEHICLE;
  }
  if (d.vehicleModelId != null) {
    const m = models.find((x) => x.id === d.vehicleModelId);
    if (m) return m.label;
  }
  return d.vehicleCustom || d.vehicleDisplay || "";
}

export function HoursTab() {
  const [now, setNow] = useState(() => new Date());
  const [periods, setPeriods] = useState<PayPeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<number | null>(null);
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const periodMenuRef = useRef<HTMLDivElement>(null);
  const [ros, setRos] = useState<RoSummary[]>([]);
  const [selectedRoId, setSelectedRoId] = useState<number | null>(null);
  const [roDetail, setRoDetail] = useState<RoDetail | null>(null);
  const [jobTypes, setJobTypes] = useState<JobType[]>([]);
  const [vehicleModels, setVehicleModels] = useState<VehicleModel[]>([]);
  const [totals, setTotals] = useState({
    dailyHours: 0,
    periodHours: 0,
    todayActualHours: 0,
    periodActualHours: 0,
    todayEfficiencyPct: 0,
    periodEfficiencyPct: 0,
  });
  const [settings, setSettings] = useState<SettingsDto>({
    hourlyRate: 0,
    advancedTracking: false,
  });
  const [clockStatus, setClockStatus] = useState<ClockStatus | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);

  const today = useMemo(() => todayLocal(), [now.getDate()]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const refreshRos = useCallback(async () => {
    if (selectedPeriodId == null) return;
    setRos(await api.listRosInPeriod(selectedPeriodId));
  }, [selectedPeriodId]);

  const refreshTotals = useCallback(async () => {
    if (selectedPeriodId == null) return;
    setTotals(await api.getTotals(selectedPeriodId, today));
  }, [selectedPeriodId, today]);

  const refreshClock = useCallback(async () => {
    try {
      setClockStatus(await api.getClockStatus());
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await api.listPayPeriods();
        if (cancelled) return;
        setPeriods(list);
        const t = todayLocal();
        const current = await api.getCurrentPeriod(t);
        if (cancelled) return;
        if (current) {
          setSelectedPeriodId((prev) => prev ?? current.id);
        }
        setJobTypes(await api.listJobTypes());
        setVehicleModels(await api.listVehicleModels());
        if (cancelled) return;
        setSettings(await api.getSettings());
        await refreshClock();
      } catch (e) {
        console.error(e);
        showToast(String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshClock]);

  useEffect(() => {
    if (!settings.advancedTracking) return;
    const id = setInterval(() => {
      refreshClock();
    }, 15000);
    return () => clearInterval(id);
  }, [settings.advancedTracking, refreshClock]);

  useEffect(() => {
    if (selectedPeriodId != null) {
      refreshRos().catch(console.error);
      refreshTotals().catch(console.error);
    }
  }, [selectedPeriodId, refreshRos, refreshTotals]);

  useEffect(() => {
    if (selectedRoId == null) {
      setRoDetail(null);
      return;
    }
    (async () => {
      try {
        setRoDetail(await api.getRo(selectedRoId));
      } catch (e) {
        console.error(e);
        showToast(String(e));
      }
    })();
  }, [selectedRoId]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!periodMenuRef.current?.contains(e.target as Node)) {
        setPeriodMenuOpen(false);
      }
    };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, []);

  const currentPeriod = useMemo(() => {
    return periods.find((p) => p.startDate <= today && p.endDate >= today);
  }, [periods, today]);

  const selectedPeriod = periods.find((p) => p.id === selectedPeriodId);

  const saveSettings = async () => {
    try {
      await api.saveSettings(settings);
      showToast("Settings saved");
    } catch (e) {
      showToast(String(e));
    }
  };

  const pasteRo = async () => {
    setPasteError(null);
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!roDetail) return;
      await api.updateRo(
        roDetail.id,
        text,
        roDetail.workDate,
        roDetail.notes,
        roDetail.vehicleModelId,
        roDetail.vehicleCustom,
      );
      setRoDetail({ ...roDetail, roNumber: text });
      await refreshRos();
      showToast("Pasted RO number");
    } catch {
      setPasteError("Could not read clipboard. Paste manually (Ctrl+V).");
    }
  };

  const saveRoDetails = async () => {
    if (!roDetail) return;
    if (!roDetail.roNumber.trim()) {
      showToast("RO number is required");
      return;
    }
    try {
      await api.updateRo(
        roDetail.id,
        roDetail.roNumber.trim(),
        roDetail.workDate,
        roDetail.notes,
        roDetail.vehicleModelId,
        roDetail.vehicleCustom,
      );
      await refreshRos();
      showToast("RO saved");
    } catch (e) {
      showToast(String(e));
    }
  };

  const saveVehicleField = async (value: string) => {
    if (!roDetail) return;
    const { vehicleModelId, vehicleCustom } = resolveVehicle(value, vehicleModels);
    const next = { ...roDetail, vehicleModelId, vehicleCustom };
    setRoDetail(next);
    try {
      await api.updateRo(
        next.id,
        next.roNumber,
        next.workDate,
        next.notes,
        vehicleModelId,
        vehicleCustom,
      );
      await refreshRos();
    } catch (e) {
      showToast(String(e));
    }
  };

  const addRo = async () => {
    if (selectedPeriodId == null) return;
    try {
      const id = await api.createRo("", today, "", null, "");
      setSelectedRoId(id);
      await refreshRos();
      setRoDetail(await api.getRo(id));
      showToast("New RO — enter number and save");
    } catch (e) {
      showToast(String(e));
    }
  };

  const deleteRo = async () => {
    if (!roDetail || !confirm("Delete this RO and all its lines?")) return;
    try {
      await api.deleteRo(roDetail.id);
      setSelectedRoId(null);
      setRoDetail(null);
      await refreshRos();
      await refreshTotals();
    } catch (e) {
      showToast(String(e));
    }
  };

  const addLine = async () => {
    if (!roDetail) return;
    try {
      await api.addRoLine(roDetail.id, null, "— pick job —", 0);
      setRoDetail(await api.getRo(roDetail.id));
      await refreshTotals();
    } catch (e) {
      showToast(String(e));
    }
  };

  const applyJobInput = async (line: RoLine, text: string) => {
    if (!roDetail) return;
    const t = text.trim();
    const jt = jobTypes.find((j) => j.label === t);
    if (jt) {
      await api.updateRoLine(line.id, jt.id, jt.label, jt.defaultHours, line.sortOrder);
    } else {
      await api.updateRoLine(line.id, null, t, line.hours, line.sortOrder);
    }
    setRoDetail(await api.getRo(roDetail.id));
    await refreshTotals();
  };

  const onLineHours = async (line: RoLine, hours: number) => {
    if (!roDetail || Number.isNaN(hours) || hours < 0) return;
    try {
      await api.updateRoLine(
        line.id,
        line.jobTypeId,
        line.description,
        hours,
        line.sortOrder,
      );
      setRoDetail(await api.getRo(roDetail.id));
      await refreshTotals();
    } catch (e) {
      showToast(String(e));
    }
  };

  const removeLine = async (lineId: number) => {
    if (!roDetail) return;
    try {
      await api.deleteRoLine(lineId);
      setRoDetail(await api.getRo(roDetail.id));
      await refreshRos();
      await refreshTotals();
    } catch (e) {
      showToast(String(e));
    }
  };

  const onPunchIn = async () => {
    try {
      await api.punchIn();
      showToast("Clocked in");
      await refreshClock();
      await refreshTotals();
    } catch (e) {
      showToast(String(e));
    }
  };

  const onPunchOut = async () => {
    try {
      await api.punchOut();
      showToast("Clocked out");
      await refreshClock();
      await refreshTotals();
    } catch (e) {
      showToast(String(e));
    }
  };

  const clockStr = now.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });

  const periodLabel = (p: PayPeriod) =>
    `P${p.periodIndex} · ${p.startDate} → ${p.endDate}`;

  return (
    <div>
      <div className="panel">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
          <div className="clock">{clockStr}</div>
          {currentPeriod ? (
            <span className="hint">
              Today is in <strong>Period {currentPeriod.periodIndex}</strong>
            </span>
          ) : periods.length > 0 ? (
            <span className="hint">
              No pay period covers today in the database — choose one below.
            </span>
          ) : null}
        </div>
        <div className="row" style={{ flexWrap: "wrap", gap: "1rem", alignItems: "flex-start" }}>
          <div className="period-dropdown" ref={periodMenuRef}>
            <span className="hint" style={{ display: "block", marginBottom: "0.25rem" }}>
              Pay period (2026 P1–P24)
            </span>
            <button
              type="button"
              className="period-dropdown__trigger"
              onClick={(e) => {
                e.stopPropagation();
                setPeriodMenuOpen((o) => !o);
              }}
            >
              {selectedPeriod ? periodLabel(selectedPeriod) : "Select period…"}
            </button>
            {periodMenuOpen && (
              <ul className="period-dropdown__list">
                {periods.map((p) => {
                  const tone = periodTone(p, today);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        className={`period-dropdown__option period-dropdown__option--${tone}`}
                        onClick={() => {
                          setSelectedPeriodId(p.id);
                          setSelectedRoId(null);
                          setPeriodMenuOpen(false);
                        }}
                      >
                        {periodLabel(p)}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div>
            <div className="hint" style={{ marginBottom: "0.25rem" }}>
              Totals (all ROs in selected period)
            </div>
            <strong>Today: {totals.dailyHours.toFixed(2)} h</strong>
            {" · "}
            <strong>Period: {totals.periodHours.toFixed(2)} h</strong>
          </div>
        </div>

        <div style={{ marginTop: "1rem", paddingTop: "1rem", borderTop: "1px solid var(--border)" }}>
          <label style={{ flexDirection: "row", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={settings.advancedTracking}
              onChange={(e) =>
                setSettings({ ...settings, advancedTracking: e.target.checked })
              }
            />
            Advanced Tracking
          </label>
          {settings.advancedTracking && (
            <div className="advanced-tracking-row">
              <div className="advanced-tracking-row__punch">
                <div className="row" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                  <button type="button" className="btn btn-primary" onClick={onPunchIn}>
                    Clock in
                  </button>
                  <button type="button" className="btn" onClick={onPunchOut}>
                    Clock out
                  </button>
                </div>
                {clockStatus && (
                  <p className="hint" style={{ marginTop: "0.5rem", marginBottom: 0 }}>
                    {clockStatus.isOpen
                      ? `On clock since ${clockStatus.openSince ?? "—"}`
                      : "Not clocked in"}
                    {" · "}
                    Today actual: {totals.todayActualHours.toFixed(2)} h · Efficiency:{" "}
                    {totals.todayEfficiencyPct.toFixed(0)}%
                    {" · "}
                    Period actual: {totals.periodActualHours.toFixed(2)} h · Period eff.:{" "}
                    {totals.periodEfficiencyPct.toFixed(0)}%
                  </p>
                )}
              </div>
              <div className="advanced-tracking-row__pay">
                <label>
                  Hourly rate (CAD)
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={settings.hourlyRate || ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        hourlyRate: parseFloat(e.target.value) || 0,
                      })
                    }
                    style={{ width: "120px" }}
                  />
                </label>
                <button type="button" className="btn btn-primary btn-small" onClick={saveSettings}>
                  Save settings
                </button>
                <div className="hint" style={{ marginTop: "0.35rem" }}>
                  Today est.: {formatCad(totals.dailyHours * settings.hourlyRate)} · Period est.:{" "}
                  {formatCad(totals.periodHours * settings.hourlyRate)}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
            <h2 style={{ margin: 0 }}>ROs</h2>
            <button type="button" className="btn btn-primary btn-small" onClick={addRo}>
              + New RO
            </button>
          </div>
          {selectedPeriod && (
            <p className="hint" style={{ marginTop: 0 }}>
              {selectedPeriod.startDate} → {selectedPeriod.endDate}
            </p>
          )}
          <ul className="ro-list">
            {ros.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className={selectedRoId === r.id ? "active" : ""}
                  onClick={() => setSelectedRoId(r.id)}
                >
                  <div>{r.roNumber || "(no number)"}</div>
                  <div className="ro-meta">
                    {r.workDate} ·{" "}
                    <span className="ro-hours-total">{r.totalHours.toFixed(2)} h</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="panel">
          {!roDetail ? (
            <p className="hint">Select an RO or create a new one.</p>
          ) : (
            <>
              <div className="row" style={{ marginBottom: "0.75rem" }}>
                <label style={{ flex: 1 }}>
                  RO number
                  <input
                    type="text"
                    value={roDetail.roNumber}
                    onChange={(e) =>
                      setRoDetail({ ...roDetail, roNumber: e.target.value })
                    }
                    placeholder="From CDK"
                  />
                </label>
                <button type="button" className="btn btn-primary" onClick={pasteRo}>
                  Paste RO
                </button>
                <button type="button" className="btn btn-primary" onClick={saveRoDetails}>
                  Save RO
                </button>
                <button type="button" className="btn btn-danger" onClick={deleteRo}>
                  Delete RO
                </button>
              </div>
              {pasteError && <p className="hint" style={{ color: "var(--danger)" }}>{pasteError}</p>}
              <div className="row">
                <label>
                  Work date
                  <input
                    type="date"
                    value={roDetail.workDate}
                    onChange={(e) =>
                      setRoDetail({ ...roDetail, workDate: e.target.value })
                    }
                  />
                </label>
                <label style={{ flex: 1 }}>
                  Vehicle
                  <input
                    key={`veh-${roDetail.id}-${roDetail.vehicleModelId}-${roDetail.vehicleCustom}`}
                    type="text"
                    list={`veh-dl-${roDetail.id}`}
                    defaultValue={vehicleInputValue(roDetail, vehicleModels)}
                    onBlur={(e) => saveVehicleField(e.target.value)}
                  />
                  <datalist id={`veh-dl-${roDetail.id}`}>
                    {vehicleModels.map((m) => (
                      <option key={m.id} value={m.label} />
                    ))}
                  </datalist>
                </label>
              </div>
              <label style={{ marginTop: "0.5rem" }}>
                Notes
                <input
                  type="text"
                  value={roDetail.notes}
                  onChange={(e) =>
                    setRoDetail({ ...roDetail, notes: e.target.value })
                  }
                />
              </label>

              <h3 style={{ marginTop: "1.25rem" }}>Jobs on this RO</h3>
              <button type="button" className="btn btn-small" style={{ marginBottom: "0.5rem" }} onClick={addLine}>
                + Add job line
              </button>
              <table className="lines-table">
                <thead>
                  <tr>
                    <th>Job (pick or type)</th>
                    <th style={{ width: "88px" }}>Hours</th>
                    <th style={{ width: "72px" }} />
                  </tr>
                </thead>
                <tbody>
                  {roDetail.lines.map((line) => (
                    <tr key={line.id}>
                      <td>
                        <input
                          type="text"
                          list={`job-dl-${line.id}`}
                          defaultValue={line.description}
                          onBlur={(e) => applyJobInput(line, e.target.value)}
                        />
                        <datalist id={`job-dl-${line.id}`}>
                          {jobTypes.map((j) => (
                            <option key={j.id} value={j.label} />
                          ))}
                        </datalist>
                      </td>
                      <td>
                        <input
                          key={`${line.id}-${line.hours}`}
                          type="number"
                          min={0}
                          step={0.1}
                          defaultValue={line.hours}
                          onBlur={(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isNaN(v) && v >= 0) {
                              onLineHours(line, v);
                            }
                          }}
                          style={{ width: "100%" }}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-danger btn-small"
                          onClick={() => removeLine(line.id)}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
