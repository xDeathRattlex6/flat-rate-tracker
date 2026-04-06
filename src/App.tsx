import { useState } from "react";
import { HistoryTab } from "./HistoryTab";
import { HoursTab } from "./HoursTab";
import { MetricsTab } from "./MetricsTab";
import { StoriesTab } from "./StoriesTab";

type Tab = "hours" | "history" | "metrics" | "stories";

export default function App() {
  const [tab, setTab] = useState<Tab>("hours");

  return (
    <div className="app">
      <header className="app-header">
        <h1 style={{ margin: 0, fontSize: "1.35rem" }}>Flat Rate Tracker</h1>
        <nav className="tabs" aria-label="Main">
          <button
            type="button"
            className={tab === "hours" ? "active" : ""}
            onClick={() => setTab("hours")}
          >
            Hours
          </button>
          <button
            type="button"
            className={tab === "history" ? "active" : ""}
            onClick={() => setTab("history")}
          >
            History
          </button>
          <button
            type="button"
            className={tab === "metrics" ? "active" : ""}
            onClick={() => setTab("metrics")}
          >
            Metrics
          </button>
          <button
            type="button"
            className={tab === "stories" ? "active" : ""}
            onClick={() => setTab("stories")}
          >
            CDK stories
          </button>
        </nav>
      </header>

      {tab === "hours" ? (
        <HoursTab />
      ) : tab === "history" ? (
        <HistoryTab />
      ) : tab === "metrics" ? (
        <MetricsTab />
      ) : (
        <StoriesTab />
      )}
    </div>
  );
}
