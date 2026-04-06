import type { Dispatch, SetStateAction } from "react";
import type { JobType, RoDetail, RoLine, VehicleModel } from "./types";
import {
  formatSavedAt,
  parseBrakeMmInput,
  parseTread32Input,
  vehicleInputValue,
} from "./roUtils";

type Props = {
  roDetail: RoDetail;
  setRoDetail: Dispatch<SetStateAction<RoDetail | null>>;
  jobTypes: JobType[];
  vehicleModels: VehicleModel[];
  showWorkDate: boolean;
  /** When true, show last-saved time under work date (uses updatedAt). */
  showSavedTimestamp?: boolean;
  readOnly?: boolean;
  linesTableClassName?: string;
  pasteError: string | null;
  onPasteRo: () => void;
  onSaveRo: () => void;
  onDeleteRo: () => void;
  onVehicleBlur: (value: string) => void;
  onAddLine: () => void;
  onApplyJobInput: (line: RoLine, text: string) => void;
  onLineHours: (line: RoLine, hours: number) => void;
  onRemoveLine: (lineId: number) => void;
};

export function RoDetailEditor({
  roDetail,
  setRoDetail,
  jobTypes,
  vehicleModels,
  showWorkDate,
  showSavedTimestamp = false,
  readOnly = false,
  linesTableClassName = "lines-table",
  pasteError,
  onPasteRo,
  onSaveRo,
  onDeleteRo,
  onVehicleBlur,
  onAddLine,
  onApplyJobInput,
  onLineHours,
  onRemoveLine,
}: Props) {
  const ro = readOnly;

  return (
    <>
      <div className="row" style={{ marginBottom: "0.75rem" }}>
        <label style={{ flex: 1 }}>
          RO number
          <input
            type="text"
            value={roDetail.roNumber}
            readOnly={ro}
            onChange={(e) =>
              setRoDetail({ ...roDetail, roNumber: e.target.value })
            }
            placeholder="From CDK"
          />
        </label>
        {!ro && (
          <>
            <button type="button" className="btn btn-primary" onClick={onPasteRo}>
              Paste RO
            </button>
            <button type="button" className="btn btn-primary" onClick={onSaveRo}>
              Save RO
            </button>
            <button type="button" className="btn btn-danger" onClick={onDeleteRo}>
              Delete RO
            </button>
          </>
        )}
      </div>
      {!ro && pasteError && (
        <p className="hint" style={{ color: "var(--danger)" }}>
          {pasteError}
        </p>
      )}
      <div className="row">
        {showWorkDate && (
          <label>
            Work date
            <input
              type="date"
              value={roDetail.workDate}
              readOnly={ro}
              onChange={(e) =>
                setRoDetail({ ...roDetail, workDate: e.target.value })
              }
            />
            {showSavedTimestamp && (
              <span className="hint" style={{ display: "block", marginTop: "0.35rem" }}>
                Last saved {formatSavedAt(roDetail.updatedAt)}
              </span>
            )}
          </label>
        )}
        <label style={{ flex: 1 }}>
          Vehicle
          {ro ? (
            <div
              className="ro-readonly-value"
              style={{
                padding: "0.45rem 0.5rem",
                border: "1px solid var(--border)",
                borderRadius: "8px",
                minHeight: "2.25rem",
              }}
            >
              {vehicleInputValue(roDetail, vehicleModels) || "—"}
            </div>
          ) : (
            <input
              key={`veh-${roDetail.id}-${roDetail.vehicleModelId}-${roDetail.vehicleCustom}`}
              type="text"
              list={`veh-dl-${roDetail.id}`}
              defaultValue={vehicleInputValue(roDetail, vehicleModels)}
              onBlur={(e) => onVehicleBlur(e.target.value)}
            />
          )}
          {!ro && (
            <datalist id={`veh-dl-${roDetail.id}`}>
              {vehicleModels.map((m) => (
                <option key={m.id} value={m.label} />
              ))}
            </datalist>
          )}
        </label>
      </div>

      <div className="ro-measurements-row">
        <div>
          <span className="hint ro-measurements-heading">Tread depth</span>
          <div className="ro-tread-grid" aria-label="Tread depths in thirty-seconds">
            {(
              [
                "treadDepth1",
                "treadDepth2",
                "treadDepth3",
                "treadDepth4",
              ] as const
            ).map((key) => (
              <div key={key} className="ro-measure-pair">
                {ro ? (
                  <>
                    <span className="ro-measure-readonly">
                      {roDetail[key] ?? "—"}
                    </span>
                    <span className="ro-measure-suffix">/32</span>
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      className="ro-measure-digit"
                      autoComplete="off"
                      value={
                        roDetail[key] === null || roDetail[key] === undefined
                          ? ""
                          : String(roDetail[key])
                      }
                      onChange={(e) =>
                        setRoDetail({
                          ...roDetail,
                          [key]: parseTread32Input(e.target.value),
                        })
                      }
                      aria-label={`Tread ${key.slice(-1)}`}
                    />
                    <span className="ro-measure-suffix">/32</span>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
        <div>
          <span className="hint ro-measurements-heading">Brake</span>
          <div className="ro-brake-stack" aria-label="Brake measurements mm">
            {(["brakeMm1", "brakeMm2"] as const).map((key) => (
              <div key={key} className="ro-measure-pair">
                {ro ? (
                  <>
                    <span className="ro-measure-readonly">
                      {roDetail[key] ?? "—"}
                    </span>
                    <span className="ro-measure-suffix">mm</span>
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      className="ro-measure-digit"
                      autoComplete="off"
                      value={
                        roDetail[key] === null || roDetail[key] === undefined
                          ? ""
                          : String(roDetail[key])
                      }
                      onChange={(e) =>
                        setRoDetail({
                          ...roDetail,
                          [key]: parseBrakeMmInput(e.target.value),
                        })
                      }
                      aria-label={`Brake ${key.slice(-1)}`}
                    />
                    <span className="ro-measure-suffix">mm</span>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <label style={{ marginTop: "0.5rem" }}>
        Notes
        <input
          type="text"
          value={roDetail.notes}
          readOnly={ro}
          onChange={(e) =>
            setRoDetail({ ...roDetail, notes: e.target.value })
          }
        />
      </label>

      <h3 style={{ marginTop: "1.25rem" }}>Lines</h3>
      {!ro && (
        <button
          type="button"
          className="btn btn-small"
          style={{ marginBottom: "0.5rem" }}
          onClick={onAddLine}
        >
          + Add line
        </button>
      )}
      <table className={linesTableClassName}>
        <thead>
          <tr>
            <th>Job (pick or type)</th>
            <th style={{ width: "88px" }}>Hours</th>
            {!ro && <th style={{ width: "72px" }} />}
          </tr>
        </thead>
        <tbody>
          {roDetail.lines.map((line) => (
            <tr key={line.id}>
              <td>
                {ro ? (
                  <span>{line.description || "—"}</span>
                ) : (
                  <>
                    <input
                      type="text"
                      list={`job-dl-${line.id}`}
                      defaultValue={line.description}
                      onBlur={(e) => onApplyJobInput(line, e.target.value)}
                    />
                    <datalist id={`job-dl-${line.id}`}>
                      {jobTypes.map((j) => (
                        <option key={j.id} value={j.label} />
                      ))}
                    </datalist>
                  </>
                )}
              </td>
              <td>
                {ro ? (
                  <span>{line.hours.toFixed(2)}</span>
                ) : (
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
                )}
              </td>
              {!ro && (
                <td>
                  <button
                    type="button"
                    className="btn btn-danger btn-small"
                    onClick={() => onRemoveLine(line.id)}
                  >
                    ✕
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
