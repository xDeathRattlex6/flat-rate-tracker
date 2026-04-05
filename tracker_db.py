"""SQLite persistence for flat-rate job entries."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from typing import Generator, Iterable, Optional

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ro_number TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    hours REAL NOT NULL,
    worked_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_jobs_worked_date ON jobs(worked_date);
CREATE INDEX IF NOT EXISTS idx_jobs_ro ON jobs(ro_number);

CREATE TABLE IF NOT EXISTS pay_periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL UNIQUE,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL
);
"""


def default_db_path() -> Path:
    return Path(__file__).resolve().parent / "tracker.db"


@contextmanager
def connect(db_path: Path | None = None) -> Generator[sqlite3.Connection, None, None]:
    path = db_path or default_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        conn.executescript(SCHEMA)
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def add_job(
    conn: sqlite3.Connection,
    *,
    ro_number: str,
    hours: float,
    worked_date: date,
    description: str = "",
) -> int:
    cur = conn.execute(
        """
        INSERT INTO jobs (ro_number, description, hours, worked_date)
        VALUES (?, ?, ?, ?)
        """,
        (ro_number.strip(), description.strip(), float(hours), worked_date.isoformat()),
    )
    return int(cur.lastrowid)


def delete_job(conn: sqlite3.Connection, job_id: int) -> bool:
    cur = conn.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
    return cur.rowcount > 0


def update_job(
    conn: sqlite3.Connection,
    job_id: int,
    *,
    ro_number: str,
    hours: float,
    worked_date: date,
    description: str = "",
) -> bool:
    cur = conn.execute(
        """
        UPDATE jobs
        SET ro_number = ?, description = ?, hours = ?, worked_date = ?
        WHERE id = ?
        """,
        (
            ro_number.strip(),
            description.strip(),
            float(hours),
            worked_date.isoformat(),
            job_id,
        ),
    )
    return cur.rowcount > 0


def get_job(conn: sqlite3.Connection, job_id: int) -> Optional[sqlite3.Row]:
    return conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()


def list_jobs(
    conn: sqlite3.Connection,
    *,
    start: Optional[date] = None,
    end: Optional[date] = None,
    ro: Optional[str] = None,
    limit: int = 200,
) -> list[sqlite3.Row]:
    clauses: list[str] = []
    params: list[object] = []
    if start:
        clauses.append("worked_date >= ?")
        params.append(start.isoformat())
    if end:
        clauses.append("worked_date <= ?")
        params.append(end.isoformat())
    if ro:
        clauses.append("ro_number = ?")
        params.append(ro.strip())
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT id, ro_number, description, hours, worked_date, created_at
        FROM jobs
        {where}
        ORDER BY worked_date DESC, id DESC
        LIMIT ?
    """
    params.append(limit)
    return list(conn.execute(sql, params))


def add_pay_period(
    conn: sqlite3.Connection,
    *,
    label: str,
    start: date,
    end: date,
) -> int:
    cur = conn.execute(
        """
        INSERT INTO pay_periods (label, start_date, end_date)
        VALUES (?, ?, ?)
        """,
        (label.strip(), start.isoformat(), end.isoformat()),
    )
    return int(cur.lastrowid)


def list_pay_periods(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    return list(
        conn.execute(
            "SELECT id, label, start_date, end_date FROM pay_periods ORDER BY start_date DESC"
        )
    )


def delete_pay_period(conn: sqlite3.Connection, period_id: int) -> bool:
    cur = conn.execute("DELETE FROM pay_periods WHERE id = ?", (period_id,))
    return cur.rowcount > 0


def hours_by_day(conn: sqlite3.Connection, *, start: date, end: date) -> list[sqlite3.Row]:
    return list(
        conn.execute(
            """
            SELECT worked_date AS d, SUM(hours) AS total_hours, COUNT(*) AS job_count
            FROM jobs
            WHERE worked_date >= ? AND worked_date <= ?
            GROUP BY worked_date
            ORDER BY worked_date
            """,
            (start.isoformat(), end.isoformat()),
        )
    )


def hours_in_range(conn: sqlite3.Connection, *, start: date, end: date) -> float:
    row = conn.execute(
        """
        SELECT COALESCE(SUM(hours), 0) AS t
        FROM jobs
        WHERE worked_date >= ? AND worked_date <= ?
        """,
        (start.isoformat(), end.isoformat()),
    ).fetchone()
    return float(row["t"])


def stats_for_range(conn: sqlite3.Connection, *, start: date, end: date) -> dict:
    """Aggregate metrics for jobs with worked_date in [start, end]."""
    base = conn.execute(
        """
        SELECT
            COUNT(*) AS job_count,
            COALESCE(SUM(hours), 0) AS total_hours,
            COUNT(DISTINCT ro_number) AS ro_count,
            COUNT(DISTINCT worked_date) AS days_worked
        FROM jobs
        WHERE worked_date >= ? AND worked_date <= ?
        """,
        (start.isoformat(), end.isoformat()),
    ).fetchone()

    job_count = int(base["job_count"])
    total_hours = float(base["total_hours"])
    ro_count = int(base["ro_count"])
    days_worked = int(base["days_worked"])

    avg_hours_per_ro = total_hours / ro_count if ro_count else 0.0
    avg_jobs_per_ro = job_count / ro_count if ro_count else 0.0
    avg_hours_per_day = total_hours / days_worked if days_worked else 0.0

    max_day = conn.execute(
        """
        SELECT worked_date AS d, SUM(hours) AS h
        FROM jobs
        WHERE worked_date >= ? AND worked_date <= ?
        GROUP BY worked_date
        ORDER BY h DESC
        LIMIT 1
        """,
        (start.isoformat(), end.isoformat()),
    ).fetchone()

    top_ros = list(
        conn.execute(
            """
            SELECT ro_number, SUM(hours) AS h, COUNT(*) AS jobs
            FROM jobs
            WHERE worked_date >= ? AND worked_date <= ?
            GROUP BY ro_number
            ORDER BY h DESC
            LIMIT 10
            """,
            (start.isoformat(), end.isoformat()),
        )
    )

    return {
        "job_count": job_count,
        "total_hours": total_hours,
        "ro_count": ro_count,
        "days_worked": days_worked,
        "avg_hours_per_ro": avg_hours_per_ro,
        "avg_jobs_per_ro": avg_jobs_per_ro,
        "avg_hours_per_day": avg_hours_per_day,
        "best_day": (max_day["d"], float(max_day["h"])) if max_day and max_day["h"] else None,
        "top_ros": top_ros,
    }


def parse_iso_date(s: str) -> date:
    return date.fromisoformat(s.strip())
