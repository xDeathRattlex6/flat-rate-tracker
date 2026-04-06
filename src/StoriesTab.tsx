import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "./api";
import type { JobType, StoryDto } from "./types";

export function StoriesTab() {
  const [jobs, setJobs] = useState<JobType[]>([]);
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [story, setStory] = useState<StoryDto | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [newJobLabel, setNewJobLabel] = useState("");
  const [newJobHours, setNewJobHours] = useState(1);
  const [defaultHoursDraft, setDefaultHoursDraft] = useState(0);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied ${label}`);
    } catch {
      showToast("Copy failed — select text manually");
    }
  };

  useEffect(() => {
    api.listJobTypes().then(setJobs).catch(console.error);
  }, []);

  useEffect(() => {
    if (selectedId == null) {
      setStory(null);
      return;
    }
    api
      .getStory(selectedId)
      .then(setStory)
      .catch((e) => {
        console.error(e);
        showToast(String(e));
      });
  }, [selectedId]);

  useEffect(() => {
    const j = jobs.find((x) => x.id === selectedId);
    if (j) setDefaultHoursDraft(j.defaultHours);
  }, [selectedId, jobs]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter((j) => j.label.toLowerCase().includes(q));
  }, [jobs, filter]);

  const saveStory = useCallback(async () => {
    if (!story) return;
    try {
      await api.saveStory(story);
      showToast("Story saved");
    } catch (e) {
      showToast(String(e));
    }
  }, [story]);

  const saveDefaultHours = async () => {
    if (selectedId == null) return;
    try {
      await api.updateJobTypeDefaultHours(selectedId, defaultHoursDraft);
      const list = await api.listJobTypes();
      setJobs(list);
      showToast("Default hours saved");
    } catch (e) {
      showToast(String(e));
    }
  };

  const addNewJob = async () => {
    const label = newJobLabel.trim();
    if (!label) {
      showToast("Enter a job description");
      return;
    }
    try {
      const id = await api.addJobType(label, newJobHours);
      const list = await api.listJobTypes();
      setJobs(list);
      setSelectedId(id);
      setNewJobLabel("");
      setNewJobHours(1);
      showToast("Job added");
    } catch (e) {
      showToast(String(e));
    }
  };

  return (
    <div className="stories-layout">
      <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <h2 style={{ padding: "0.75rem 1rem", margin: 0, borderBottom: "1px solid var(--border)" }}>
          Job descriptions
        </h2>
        <div className="stories-add-job" style={{ borderBottom: "1px solid var(--border)" }}>
          <label style={{ flex: 1, marginBottom: 0, minWidth: "140px" }}>
            New job description
            <input
              type="text"
              value={newJobLabel}
              onChange={(e) => setNewJobLabel(e.target.value)}
              placeholder="e.g. Brake pad replacement"
            />
          </label>
          <label style={{ width: "100px", marginBottom: 0 }}>
            Default h
            <input
              type="number"
              min={0}
              step={0.1}
              value={newJobHours}
              onChange={(e) => setNewJobHours(parseFloat(e.target.value) || 0)}
            />
          </label>
          <button type="button" className="btn btn-primary btn-small" onClick={addNewJob}>
            Add job
          </button>
        </div>
        <div className="job-picker">
          <input
            type="text"
            placeholder="Search jobs…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filter jobs"
          />
          {filtered.map((j) => (
            <button
              key={j.id}
              type="button"
              className={selectedId === j.id ? "active" : ""}
              onClick={() => setSelectedId(j.id)}
            >
              {j.label}
            </button>
          ))}
        </div>
      </div>

      <div className="panel">
        {!story ? (
          <p className="hint">Choose a job on the left to edit cause, correction, and op code.</p>
        ) : (
          <>
            <h3 style={{ marginTop: 0 }}>{jobs.find((j) => j.id === story.jobTypeId)?.label}</h3>
            <div className="row" style={{ marginBottom: "1rem", flexWrap: "wrap", gap: "0.65rem" }}>
              <label style={{ marginBottom: 0, width: "140px" }}>
                Default hours
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={defaultHoursDraft}
                  onChange={(e) => setDefaultHoursDraft(parseFloat(e.target.value) || 0)}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary btn-small"
                style={{ alignSelf: "flex-end" }}
                onClick={() => void saveDefaultHours()}
              >
                Save default hours
              </button>
            </div>
            <div className="copy-row">
              <label style={{ flex: 1 }}>
                Cause
                <textarea
                  value={story.cause}
                  onChange={(e) => setStory({ ...story, cause: e.target.value })}
                  placeholder="Paste your usual cause text…"
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                style={{ alignSelf: "flex-end" }}
                onClick={() => copy(story.cause, "cause")}
              >
                Copy
              </button>
            </div>
            <div className="copy-row">
              <label style={{ flex: 1 }}>
                Correction
                <textarea
                  value={story.correction}
                  onChange={(e) => setStory({ ...story, correction: e.target.value })}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                style={{ alignSelf: "flex-end" }}
                onClick={() => copy(story.correction, "correction")}
              >
                Copy
              </button>
            </div>
            <div className="copy-row">
              <label style={{ flex: 1 }}>
                Op code
                <textarea
                  value={story.opcode}
                  onChange={(e) => setStory({ ...story, opcode: e.target.value })}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                style={{ alignSelf: "flex-end" }}
                onClick={() => copy(story.opcode, "op code")}
              >
                Copy
              </button>
            </div>
            <button type="button" className="btn btn-primary" onClick={saveStory}>
              Save story text
            </button>
            <button
              type="button"
              className="btn btn-danger"
              style={{ marginLeft: "0.5rem" }}
              onClick={async () => {
                if (!story || !confirm("Delete this job from the list? RO lines will keep text but lose the job link.")) {
                  return;
                }
                try {
                  await api.deleteJobType(story.jobTypeId);
                  const list = await api.listJobTypes();
                  setJobs(list);
                  setSelectedId(null);
                  setStory(null);
                  showToast("Job deleted");
                } catch (e) {
                  showToast(String(e));
                }
              }}
            >
              Delete job from list
            </button>
          </>
        )}
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
