import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "./api";
import { RoDetailEditor } from "./RoDetailEditor";
import {
  formatShortTimeFromIso,
  groupRosByDate,
  resolveVehicle,
  todayLocal,
} from "./roUtils";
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

function formatCad(n: number): string {
  return n.toLocaleString("en-CA", { style: "currency", currency: "CAD" });
}

function periodLabel(p: PayPeriod): string {
  return `P${p.periodIndex} · ${p.startDate} → ${p.endDate}`;
}

export function HoursTab() {
  const [now, setNow] = useState(() => new Date());
  const [currentPeriod, setCurrentPeriod] = useState<PayPeriod | null>(null);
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
  const [totalsHoursVisible, setTotalsHoursVisible] = useState(true);

  const today = useMemo(() => todayLocal(), [now.getDate()]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const periodId = currentPeriod?.id ?? null;

  const refreshRos = useCallback(async () => {
    if (periodId == null) return;
    setRos(await api.listRosInPeriod(periodId));
  }, [periodId]);

  const refreshTotals = useCallback(async () => {
    if (periodId == null) return;
    setTotals(await api.getTotals(periodId, today));
  }, [periodId, today]);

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
        const current = await api.getCurrentPeriod(today);
        if (cancelled) return;
        setCurrentPeriod(current);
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
  }, [today, refreshClock]);

  useEffect(() => {
    if (!settings.advancedTracking) return;
    const id = setInterval(() => {
      refreshClock();
    }, 15000);
    return () => clearInterval(id);
  }, [settings.advancedTracking, refreshClock]);

  useEffect(() => {
    if (periodId != null) {
      refreshRos().catch(console.error);
      refreshTotals().catch(console.error);
    } else {
      setRos([]);
    }
  }, [periodId, refreshRos, refreshTotals]);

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

  const rosByDate = useMemo(() => groupRosByDate(ros), [ros]);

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
        api.roDetailToUpdatePayload(roDetail, { roNumber: text, workDate: today }),
      );
      setRoDetail({ ...roDetail, roNumber: text, workDate: today });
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
        api.roDetailToUpdatePayload(roDetail, {
          roNumber: roDetail.roNumber.trim(),
          workDate: today,
        }),
      );
      setRoDetail({ ...roDetail, workDate: today });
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
        api.roDetailToUpdatePayload(next, {
          workDate: today,
          vehicleModelId,
          vehicleCustom,
        }),
      );
      setRoDetail({ ...next, workDate: today });
      await refreshRos();
    } catch (e) {
      showToast(String(e));
    }
  };

  const addRo = async () => {
    if (periodId == null) return;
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
      await api.addRoLine(roDetail.id, null, "", 0);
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

  const onStartBreak = async () => {
    try {
      await api.startBreak();
      showToast("Break started");
      await refreshClock();
      await refreshTotals();
    } catch (e) {
      showToast(String(e));
    }
  };

  const onEndBreak = async () => {
    try {
      await api.endBreak();
      showToast("Break ended");
      await refreshClock();
      await refreshTotals();
    } catch (e) {
      showToast(String(e));
    }
  };

  const onResetTodayActualTime = async () => {
    const ok = window.confirm(
      "Reset today’s actual punched time to 0?\n\nThis deletes all clock in/out sessions for today (including breaks). This cannot be undone.",
    );
    if (!ok) return;
    try {
      await api.resetTodayActualTime();
      showToast("Today’s actual time reset");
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

  return (
    <div>
      <div className="panel">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
          <div className="clock">{clockStr}</div>
        </div>
        <div className="hours-top-grid">
          <div>
            <div className="hint" style={{ marginBottom: "0.25rem" }}>Current pay period</div>
            {currentPeriod ? (
              <strong>{periodLabel(currentPeriod)}</strong>
            ) : (
              <span className="hint">No pay period covers today.</span>
            )}
          </div>
          <div className="hours-totals-column">
            <div className="hours-totals-header row">
              <span className="hint" style={{ margin: 0 }}>
                Totals (current pay period)
              </span>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => setTotalsHoursVisible((v) => !v)}
              >
                {totalsHoursVisible ? "Hide hours" : "Show hours"}
              </button>
            </div>
            {totalsHoursVisible && (
              <div className="hours-totals-values">
                <div>
                  Today: {totals.dailyHours.toFixed(2)} h
                </div>
                <div>
                  Period: {totals.periodHours.toFixed(2)} h
                </div>
              </div>
            )}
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
                {clockStatus && (
                  <div
                    className={`clock-status-pill clock-status-pill--${
                      !clockStatus.isOpen
                        ? "out"
                        : clockStatus.isOnBreak
                          ? "break"
                          : "in"
                    }`}
                  >
                    {!clockStatus.isOpen && (
                      <span>
                        <strong>Clocked out</strong> — punch in when you start work.
                      </span>
                    )}
                    {clockStatus.isOpen && !clockStatus.isOnBreak && (
                      <span>
                        <strong>Clocked in</strong> — working since{" "}
                        <strong>{formatShortTimeFromIso(clockStatus.openSince)}</strong>
                      </span>
                    )}
                    {clockStatus.isOpen && clockStatus.isOnBreak && (
                      <span>
                        <strong>On break</strong> — break since{" "}
                        <strong>{formatShortTimeFromIso(clockStatus.breakSince)}</strong>
                        {" · "}
                        Day started{" "}
                        <strong>{formatShortTimeFromIso(clockStatus.openSince)}</strong>
                      </span>
                    )}
                  </div>
                )}
                <div className="row" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                  <button type="button" className="btn btn-primary" onClick={onPunchIn}>
                    Clock in
                  </button>
                  <button type="button" className="btn" onClick={onPunchOut}>
                    Clock out
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={onStartBreak}
                    disabled={!clockStatus?.isOpen || clockStatus.isOnBreak}
                  >
                    Start break
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={onEndBreak}
                    disabled={!clockStatus?.isOnBreak}
                  >
                    End break
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => void onResetTodayActualTime()}
                  >
                    Reset today’s actual time
                  </button>
                </div>
                {clockStatus && (
                  <p className="hint" style={{ marginTop: "0.5rem", marginBottom: 0 }}>
                    Today actual:{" "}
                    <strong>{totals.todayActualHours.toFixed(2)} h</strong>
                    {" · "}
                    Efficiency: <strong>{totals.todayEfficiencyPct.toFixed(0)}%</strong>
                    {" · "}
                    Period actual:{" "}
                    <strong>{totals.periodActualHours.toFixed(2)} h</strong>
                    {" · "}
                    Period eff.: <strong>{totals.periodEfficiencyPct.toFixed(0)}%</strong>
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
            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={addRo}
              disabled={periodId == null}
            >
              + New RO
            </button>
          </div>
          <ul className="ro-list ro-list-grouped">
            {rosByDate.map(([date, items]) => (
              <li key={date} className="ro-day-group">
                <div className="ro-day-heading">{date}</div>
                <ul className="ro-day-items">
                  {items.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        className={selectedRoId === r.id ? "active" : ""}
                        onClick={() => setSelectedRoId(r.id)}
                      >
                        <div>{r.roNumber || "(no number)"}</div>
                        <div className="ro-meta">
                          <span className="ro-hours-total">{r.totalHours.toFixed(2)} h</span>
                          {r.vehicleDisplay ? ` · ${r.vehicleDisplay}` : ""}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>

        <div className="panel">
          {!roDetail ? (
            <p className="hint">Select an RO or create a new one.</p>
          ) : (
            <RoDetailEditor
              roDetail={roDetail}
              setRoDetail={setRoDetail}
              jobTypes={jobTypes}
              vehicleModels={vehicleModels}
              showWorkDate={false}
              linesTableClassName="lines-table lines-table--wide"
              pasteError={pasteError}
              onPasteRo={pasteRo}
              onSaveRo={saveRoDetails}
              onDeleteRo={deleteRo}
              onVehicleBlur={saveVehicleField}
              onAddLine={addLine}
              onApplyJobInput={applyJobInput}
              onLineHours={onLineHours}
              onRemoveLine={removeLine}
            />
          )}
        </div>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
