import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "./api";
import { RoDetailEditor } from "./RoDetailEditor";
import { groupRosByDate, resolveVehicle, todayLocal } from "./roUtils";
import type {
  JobType,
  PayPeriod,
  RoDetail,
  RoLine,
  RoSearchHit,
  RoSummary,
  VehicleModel,
} from "./types";

function periodLabel(p: PayPeriod): string {
  return `P${p.periodIndex} · ${p.startDate} → ${p.endDate}`;
}

export function HistoryTab() {
  const [periods, setPeriods] = useState<PayPeriod[]>([]);
  const [currentPeriod, setCurrentPeriod] = useState<PayPeriod | null>(null);
  const [openPeriodIds, setOpenPeriodIds] = useState<Set<number>>(() => new Set());
  const [rosByPeriod, setRosByPeriod] = useState<Record<number, RoSummary[]>>({});
  const [loadingPeriodId, setLoadingPeriodId] = useState<number | null>(null);
  const [editorPeriodId, setEditorPeriodId] = useState<number | null>(null);
  const [selectedRoId, setSelectedRoId] = useState<number | null>(null);
  const [roDetail, setRoDetail] = useState<RoDetail | null>(null);
  const [historyEditing, setHistoryEditing] = useState(false);
  const [jobTypes, setJobTypes] = useState<JobType[]>([]);
  const [vehicleModels, setVehicleModels] = useState<VehicleModel[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [roSearchQuery, setRoSearchQuery] = useState("");
  const [roSearchHits, setRoSearchHits] = useState<RoSearchHit[]>([]);
  const [roSearchLoading, setRoSearchLoading] = useState(false);
  const [roSearchHadNoMatches, setRoSearchHadNoMatches] = useState(false);

  const today = useMemo(() => todayLocal(), []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  useEffect(() => {
    api
      .listPayPeriods()
      .then((list) =>
        setPeriods([...list].sort((a, b) => a.periodIndex - b.periodIndex)),
      )
      .catch(console.error);
    api.listJobTypes().then(setJobTypes).catch(console.error);
    api.listVehicleModels().then(setVehicleModels).catch(console.error);
    api.getCurrentPeriod(today).then(setCurrentPeriod).catch(console.error);
  }, [today]);

  const loadPeriodRos = useCallback(async (periodId: number) => {
    setLoadingPeriodId(periodId);
    try {
      const ros = await api.listRosInPeriod(periodId);
      setRosByPeriod((prev) => ({ ...prev, [periodId]: ros }));
    } catch (e) {
      showToast(String(e));
    } finally {
      setLoadingPeriodId(null);
    }
  }, []);

  const togglePeriodOpen = (p: PayPeriod) => {
    setOpenPeriodIds((prev) => {
      const next = new Set(prev);
      if (next.has(p.id)) {
        next.delete(p.id);
      } else {
        next.add(p.id);
        if (!rosByPeriod[p.id]) {
          void loadPeriodRos(p.id);
        }
      }
      return next;
    });
  };

  useEffect(() => {
    if (selectedRoId == null) {
      setRoDetail(null);
      return;
    }
    api
      .getRo(selectedRoId)
      .then(setRoDetail)
      .catch((e) => {
        console.error(e);
        showToast(String(e));
      });
  }, [selectedRoId]);

  const refreshEditorPeriod = useCallback(async () => {
    if (editorPeriodId == null) return;
    try {
      const ros = await api.listRosInPeriod(editorPeriodId);
      setRosByPeriod((prev) => ({ ...prev, [editorPeriodId]: ros }));
    } catch (e) {
      showToast(String(e));
    }
  }, [editorPeriodId]);

  const selectRo = (periodId: number, roId: number) => {
    setEditorPeriodId(periodId);
    setSelectedRoId(roId);
    setPasteError(null);
    setHistoryEditing(false);
  };

  const pickSearchHit = (hit: RoSearchHit) => {
    setSelectedRoId(hit.id);
    setPasteError(null);
    setHistoryEditing(false);
    setRoSearchHits([]);
    setRoSearchHadNoMatches(false);
    setRoSearchQuery(hit.roNumber);
    const pid = hit.payPeriodId;
    setEditorPeriodId(pid ?? null);
    if (pid != null) {
      setOpenPeriodIds((prev) => new Set([...prev, pid]));
      if (!rosByPeriod[pid]) {
        void loadPeriodRos(pid);
      }
    }
  };

  const runRoSearch = async () => {
    setRoSearchLoading(true);
    setRoSearchHadNoMatches(false);
    try {
      const hits = await api.searchRos(roSearchQuery);
      setRoSearchHits(hits);
      setRoSearchHadNoMatches(hits.length === 0 && roSearchQuery.trim().length > 0);
    } catch (e) {
      showToast(String(e));
      setRoSearchHits([]);
      setRoSearchHadNoMatches(false);
    } finally {
      setRoSearchLoading(false);
    }
  };

  const pasteRo = async () => {
    setPasteError(null);
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!roDetail) return;
      await api.updateRo(api.roDetailToUpdatePayload(roDetail, { roNumber: text }));
      setRoDetail({ ...roDetail, roNumber: text });
      await refreshEditorPeriod();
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
        api.roDetailToUpdatePayload(roDetail, { roNumber: roDetail.roNumber.trim() }),
      );
      const next = await api.getRo(roDetail.id);
      setRoDetail(next);
      await refreshEditorPeriod();
      setHistoryEditing(false);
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
        api.roDetailToUpdatePayload(next, { vehicleModelId, vehicleCustom }),
      );
      setRoDetail(await api.getRo(next.id));
      await refreshEditorPeriod();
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
      setHistoryEditing(false);
      await refreshEditorPeriod();
    } catch (e) {
      showToast(String(e));
    }
  };

  const addLine = async () => {
    if (!roDetail) return;
    try {
      await api.addRoLine(roDetail.id, null, "", 0);
      setRoDetail(await api.getRo(roDetail.id));
      await refreshEditorPeriod();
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
    await refreshEditorPeriod();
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
      await refreshEditorPeriod();
    } catch (e) {
      showToast(String(e));
    }
  };

  const removeLine = async (lineId: number) => {
    if (!roDetail) return;
    try {
      await api.deleteRoLine(lineId);
      setRoDetail(await api.getRo(roDetail.id));
      await refreshEditorPeriod();
    } catch (e) {
      showToast(String(e));
    }
  };

  return (
    <div>
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>History</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Pay periods P1–P24 (oldest at top). Search by RO number, or expand a period and select an
          RO. Press <strong>Edit RO</strong> to change fields.
        </p>
      </div>

      <div className="panel history-search-bar">
        <label style={{ flex: 1, marginBottom: 0, minWidth: "160px" }}>
          Search RO number
          <input
            type="search"
            value={roSearchQuery}
            onChange={(e) => setRoSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void runRoSearch();
            }}
            placeholder="Digits or partial RO…"
          />
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={roSearchLoading}
          onClick={() => void runRoSearch()}
        >
          {roSearchLoading ? "Searching…" : "Search"}
        </button>
      </div>

      {roSearchHadNoMatches && (
        <p className="hint" style={{ marginBottom: "0.65rem" }}>
          No RO numbers matched that search.
        </p>
      )}

      {roSearchHits.length > 0 && (
        <div className="panel history-search-results">
          <div className="hint" style={{ marginBottom: "0.5rem" }}>
            Matches — click to open in the editor
          </div>
          <ul className="history-search-hit-list">
            {roSearchHits.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => pickSearchHit(h)}>
                  <strong>{h.roNumber || "(no number)"}</strong>
                  <span className="ro-meta">
                    {" "}
                    · {h.workDate}
                    {h.periodIndex != null ? ` · P${h.periodIndex}` : ""} ·{" "}
                    {h.totalHours.toFixed(2)} h
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="history-layout">
        <div className="history-layout__sidebar">
          {periods.map((p) => {
            const open = openPeriodIds.has(p.id);
            const ros = rosByPeriod[p.id];
            const byDate = ros ? groupRosByDate(ros) : [];
            const isCurrent = currentPeriod?.id === p.id;
            return (
              <div
                key={p.id}
                className={`panel history-period-block${isCurrent ? " history-period-block--current" : ""}`}
              >
                <button
                  type="button"
                  className="history-period-toggle"
                  onClick={() => togglePeriodOpen(p)}
                  aria-expanded={open}
                >
                  <span>{open ? "▼" : "▶"}</span>
                  <span>{periodLabel(p)}</span>
                </button>
                {open && (
                  <div className="history-period-body">
                    {loadingPeriodId === p.id && ros === undefined ? (
                      <p className="hint">Loading…</p>
                    ) : ros && byDate.length === 0 ? (
                      <p className="hint">No ROs in this period.</p>
                    ) : ros ? (
                      byDate.map(([date, items]) => (
                        <div key={date} className="history-day-block">
                          <div className="history-day-label">{date}</div>
                          <ul className="history-ro-chips">
                            {items.map((r) => (
                              <li key={r.id}>
                                <button
                                  type="button"
                                  className={selectedRoId === r.id ? "active" : ""}
                                  onClick={() => selectRo(p.id, r.id)}
                                >
                                  {r.roNumber || "(no number)"}
                                  <span className="ro-meta">
                                    {" "}
                                    · {r.totalHours.toFixed(2)} h
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="history-layout__editor panel">
          {roDetail ? (
            <>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                <h3 style={{ margin: 0 }}>RO</h3>
                {!historyEditing ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setHistoryEditing(true)}
                  >
                    Edit RO
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={() => setHistoryEditing(false)}>
                    Cancel edit
                  </button>
                )}
              </div>
              <RoDetailEditor
                roDetail={roDetail}
                setRoDetail={setRoDetail}
                jobTypes={jobTypes}
                vehicleModels={vehicleModels}
                showWorkDate
                showSavedTimestamp
                readOnly={!historyEditing}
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
            </>
          ) : (
            <p className="hint" style={{ margin: 0 }}>
              Select an RO from the list or search above.
            </p>
          )}
        </div>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
