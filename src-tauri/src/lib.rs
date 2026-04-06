mod db;

use chrono::{Datelike, Local, NaiveDate};
use db::init_schema;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{Manager, State};

pub struct DbState(pub Mutex<Connection>);

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PayPeriod {
    pub id: i64,
    pub cycle: i32,
    pub period_index: i32,
    pub start_date: String,
    pub end_date: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct JobType {
    pub id: i64,
    pub label: String,
    pub default_hours: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RoLine {
    pub id: i64,
    pub ro_id: i64,
    pub job_type_id: Option<i64>,
    pub description: String,
    pub hours: f64,
    pub sort_order: i32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RoSummary {
    pub id: i64,
    pub ro_number: String,
    pub work_date: String,
    pub notes: String,
    pub created_at: String,
    pub updated_at: String,
    pub total_hours: f64,
    pub vehicle_model_id: Option<i64>,
    pub vehicle_custom: String,
    pub vehicle_display: String,
    pub tread_depth_1: Option<i32>,
    pub tread_depth_2: Option<i32>,
    pub tread_depth_3: Option<i32>,
    pub tread_depth_4: Option<i32>,
    pub brake_mm_1: Option<i32>,
    pub brake_mm_2: Option<i32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RoDetail {
    pub id: i64,
    pub ro_number: String,
    pub work_date: String,
    pub notes: String,
    pub created_at: String,
    pub updated_at: String,
    pub total_hours: f64,
    pub vehicle_model_id: Option<i64>,
    pub vehicle_custom: String,
    pub vehicle_display: String,
    pub tread_depth_1: Option<i32>,
    pub tread_depth_2: Option<i32>,
    pub tread_depth_3: Option<i32>,
    pub tread_depth_4: Option<i32>,
    pub brake_mm_1: Option<i32>,
    pub brake_mm_2: Option<i32>,
    pub lines: Vec<RoLine>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RoSearchHit {
    pub id: i64,
    pub ro_number: String,
    pub work_date: String,
    pub total_hours: f64,
    pub pay_period_id: Option<i64>,
    pub period_index: Option<i32>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Totals {
    pub daily_hours: f64,
    pub period_hours: f64,
    pub today_actual_hours: f64,
    pub period_actual_hours: f64,
    pub today_efficiency_pct: f64,
    pub period_efficiency_pct: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct JobCountRow {
    pub job_type_id: Option<i64>,
    pub label: String,
    pub count: i64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelCountRow {
    pub label: String,
    pub count: i64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricsDetail {
    pub avg_hours_per_ro: f64,
    pub ro_count: i64,
    pub total_hours: f64,
    pub total_line_count: i64,
    pub avg_paid_lines_per_ro: f64,
    pub actual_hours: f64,
    pub avg_efficiency_pct: f64,
    pub job_counts_top10: Vec<JobCountRow>,
    pub job_counts_all: Vec<JobCountRow>,
    pub model_counts: Vec<ModelCountRow>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VehicleModel {
    pub id: i64,
    pub label: String,
    pub sort_order: i32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WorkSessionDto {
    pub id: i64,
    pub clock_in: String,
    pub clock_out: Option<String>,
    pub work_date: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClockStatus {
    pub is_open: bool,
    pub open_since: Option<String>,
    pub is_on_break: bool,
    pub break_since: Option<String>,
    pub sessions_today: Vec<WorkSessionDto>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SettingsDto {
    pub hourly_rate: f64,
    pub advanced_tracking: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StoryDto {
    pub job_type_id: i64,
    pub cause: String,
    pub correction: String,
    pub opcode: String,
}

fn conn_lock<'a>(state: &'a State<'a, DbState>) -> Result<std::sync::MutexGuard<'a, Connection>, String> {
    state.0.lock().map_err(|e| e.to_string())
}

/// Vehicle label for SQL (aliases: r = ro_entries, v = vehicle_models).
fn sql_vehicle_display() -> &'static str {
    "CASE \
        WHEN v.label IS NOT NULL AND v.label = 'Custom (type below)' THEN COALESCE(NULLIF(TRIM(r.vehicle_custom), ''), 'Custom') \
        WHEN v.label IS NOT NULL THEN v.label \
        ELSE COALESCE(NULLIF(TRIM(r.vehicle_custom), ''), '') \
    END"
}

fn touch_ro_updated(conn: &Connection, ro_id: i64) -> Result<(), String> {
    let now = Local::now().to_rfc3339();
    conn.execute(
        "UPDATE ro_entries SET updated_at = ?1 WHERE id = ?2",
        params![now, ro_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn sum_break_overlap_seconds(
    conn: &Connection,
    session_id: i64,
    ci: chrono::DateTime<Local>,
    co: chrono::DateTime<Local>,
) -> Result<i64, String> {
    let mut stmt = conn
        .prepare("SELECT break_start, break_end FROM work_breaks WHERE session_id = ?1")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![session_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut break_secs: i64 = 0;
    for row in rows {
        let (bs_s, be_opt) = row.map_err(|e| e.to_string())?;
        let bs = chrono::DateTime::parse_from_rfc3339(&bs_s)
            .map_err(|e| e.to_string())?
            .with_timezone(&Local);
        let be = match be_opt {
            Some(s) => chrono::DateTime::parse_from_rfc3339(&s)
                .map_err(|e| e.to_string())?
                .with_timezone(&Local),
            None => co,
        };
        let seg_start = ci.max(bs);
        let seg_end = co.min(be);
        if seg_end > seg_start {
            break_secs += (seg_end - seg_start).num_seconds().max(0);
        }
    }
    Ok(break_secs)
}

fn sum_actual_hours(conn: &Connection, start: &str, end: &str) -> Result<f64, String> {
    let today = Local::now().format("%Y-%m-%d").to_string();
    let now = Local::now();
    let mut stmt = conn
        .prepare(
            "SELECT id, clock_in, clock_out, work_date FROM work_sessions
             WHERE work_date >= ?1 AND work_date <= ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![start, end], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut total_secs: i64 = 0;
    for row in rows {
        let (session_id, ci_s, co_opt, wd) = row.map_err(|e| e.to_string())?;
        let ci = chrono::DateTime::parse_from_rfc3339(&ci_s)
            .map_err(|e| e.to_string())?
            .with_timezone(&Local);
        let co = if let Some(co_s) = co_opt {
            chrono::DateTime::parse_from_rfc3339(&co_s)
                .map_err(|e| e.to_string())?
                .with_timezone(&Local)
        } else if wd == today {
            now
        } else {
            continue;
        };
        let gross = (co - ci).num_seconds().max(0);
        let br = sum_break_overlap_seconds(conn, session_id, ci, co)?;
        total_secs += (gross - br).max(0);
    }
    Ok(total_secs as f64 / 3600.0)
}

#[tauri::command]
fn get_current_period(state: State<'_, DbState>, today: String) -> Result<Option<PayPeriod>, String> {
    let conn = conn_lock(&state)?;
    let row = conn
        .query_row(
            "SELECT id, cycle, period_index, start_date, end_date FROM pay_periods
             WHERE cycle = 1 AND start_date <= ?1 AND end_date >= ?1
             ORDER BY start_date DESC LIMIT 1",
            params![today],
            |r| {
                Ok(PayPeriod {
                    id: r.get(0)?,
                    cycle: r.get(1)?,
                    period_index: r.get(2)?,
                    start_date: r.get(3)?,
                    end_date: r.get(4)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?;
    Ok(row)
}

#[tauri::command]
fn list_pay_periods(state: State<'_, DbState>) -> Result<Vec<PayPeriod>, String> {
    let conn = conn_lock(&state)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, cycle, period_index, start_date, end_date FROM pay_periods
             WHERE cycle = 1
             ORDER BY period_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(PayPeriod {
                id: r.get(0)?,
                cycle: r.get(1)?,
                period_index: r.get(2)?,
                start_date: r.get(3)?,
                end_date: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut v = Vec::new();
    for x in rows {
        v.push(x.map_err(|e| e.to_string())?);
    }
    Ok(v)
}

#[tauri::command]
fn list_job_types(state: State<'_, DbState>) -> Result<Vec<JobType>, String> {
    let conn = conn_lock(&state)?;
    let mut stmt = conn
        .prepare("SELECT id, label, default_hours FROM job_types ORDER BY label COLLATE NOCASE")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(JobType {
                id: r.get(0)?,
                label: r.get(1)?,
                default_hours: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut v = Vec::new();
    for x in rows {
        v.push(x.map_err(|e| e.to_string())?);
    }
    Ok(v)
}

#[tauri::command]
fn add_job_type(
    state: State<'_, DbState>,
    label: String,
    default_hours: f64,
) -> Result<i64, String> {
    let trimmed = label.trim();
    if trimmed.is_empty() {
        return Err("Job description cannot be empty.".into());
    }
    let conn = conn_lock(&state)?;
    conn.execute(
        "INSERT INTO job_types (label, default_hours) VALUES (?1, ?2)",
        params![trimmed, default_hours],
    )
    .map_err(|e| e.to_string())?;
    let id = conn.last_insert_rowid();
    conn
        .execute(
            "INSERT INTO job_stories (job_type_id, cause, correction, opcode) VALUES (?1, '', '', '')",
            params![id],
        )
        .map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
fn delete_job_type(state: State<'_, DbState>, id: i64) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    conn.execute(
        "UPDATE ro_lines SET job_type_id = NULL WHERE job_type_id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM job_types WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn update_job_type_default_hours(
    state: State<'_, DbState>,
    id: i64,
    default_hours: f64,
) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    conn.execute(
        "UPDATE job_types SET default_hours = ?1 WHERE id = ?2",
        params![default_hours, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn list_ros_in_period(state: State<'_, DbState>, period_id: i64) -> Result<Vec<RoSummary>, String> {
    let conn = conn_lock(&state)?;
    let (start, end): (String, String) = conn
        .query_row(
            "SELECT start_date, end_date FROM pay_periods WHERE id = ?1",
            params![period_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;

    let q = format!(
        "SELECT r.id, r.ro_number, r.work_date, r.notes, r.created_at, r.updated_at,
                COALESCE((SELECT SUM(hours) FROM ro_lines WHERE ro_id = r.id), 0),
                r.vehicle_model_id, r.vehicle_custom, {},
                r.tread_depth_1, r.tread_depth_2, r.tread_depth_3, r.tread_depth_4,
                r.brake_mm_1, r.brake_mm_2
         FROM ro_entries r
         LEFT JOIN vehicle_models v ON v.id = r.vehicle_model_id
         WHERE r.work_date >= ?1 AND r.work_date <= ?2
         ORDER BY r.work_date DESC, r.id DESC",
        sql_vehicle_display()
    );
    let mut stmt = conn.prepare(&q).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![start, end], |r| {
            Ok(RoSummary {
                id: r.get(0)?,
                ro_number: r.get(1)?,
                work_date: r.get(2)?,
                notes: r.get(3)?,
                created_at: r.get(4)?,
                updated_at: r.get(5)?,
                total_hours: r.get(6)?,
                vehicle_model_id: r.get(7)?,
                vehicle_custom: r.get(8)?,
                vehicle_display: r.get(9)?,
                tread_depth_1: r.get(10)?,
                tread_depth_2: r.get(11)?,
                tread_depth_3: r.get(12)?,
                tread_depth_4: r.get(13)?,
                brake_mm_1: r.get(14)?,
                brake_mm_2: r.get(15)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut v = Vec::new();
    for x in rows {
        v.push(x.map_err(|e| e.to_string())?);
    }
    Ok(v)
}

#[tauri::command]
fn search_ros(state: State<'_, DbState>, query: String) -> Result<Vec<RoSearchHit>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let conn = conn_lock(&state)?;
    let sql = "SELECT r.id, r.ro_number, r.work_date,
                COALESCE((SELECT SUM(hours) FROM ro_lines WHERE ro_id = r.id), 0),
                (SELECT p.id FROM pay_periods p WHERE p.cycle = 1
                   AND r.work_date >= p.start_date AND r.work_date <= p.end_date
                 ORDER BY p.start_date DESC LIMIT 1),
                (SELECT p.period_index FROM pay_periods p WHERE p.cycle = 1
                   AND r.work_date >= p.start_date AND r.work_date <= p.end_date
                 ORDER BY p.start_date DESC LIMIT 1)
         FROM ro_entries r
         WHERE INSTR(LOWER(r.ro_number), LOWER(?1)) > 0
         ORDER BY r.work_date DESC, r.id DESC
         LIMIT 80";
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![q], |r| {
            Ok(RoSearchHit {
                id: r.get(0)?,
                ro_number: r.get(1)?,
                work_date: r.get(2)?,
                total_hours: r.get(3)?,
                pay_period_id: r.get(4)?,
                period_index: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut v = Vec::new();
    for x in rows {
        v.push(x.map_err(|e| e.to_string())?);
    }
    Ok(v)
}

#[tauri::command]
fn get_ro(state: State<'_, DbState>, ro_id: i64) -> Result<RoDetail, String> {
    let conn = conn_lock(&state)?;
    let q = format!(
        "SELECT r.id, r.ro_number, r.work_date, r.notes, r.created_at, r.updated_at,
                COALESCE((SELECT SUM(hours) FROM ro_lines WHERE ro_id = r.id), 0),
                r.vehicle_model_id, r.vehicle_custom, {},
                r.tread_depth_1, r.tread_depth_2, r.tread_depth_3, r.tread_depth_4,
                r.brake_mm_1, r.brake_mm_2
         FROM ro_entries r
         LEFT JOIN vehicle_models v ON v.id = r.vehicle_model_id
         WHERE r.id = ?1",
        sql_vehicle_display()
    );
    let summary = conn
        .query_row(&q, params![ro_id], |r| {
            Ok(RoSummary {
                id: r.get(0)?,
                ro_number: r.get(1)?,
                work_date: r.get(2)?,
                notes: r.get(3)?,
                created_at: r.get(4)?,
                updated_at: r.get(5)?,
                total_hours: r.get(6)?,
                vehicle_model_id: r.get(7)?,
                vehicle_custom: r.get(8)?,
                vehicle_display: r.get(9)?,
                tread_depth_1: r.get(10)?,
                tread_depth_2: r.get(11)?,
                tread_depth_3: r.get(12)?,
                tread_depth_4: r.get(13)?,
                brake_mm_1: r.get(14)?,
                brake_mm_2: r.get(15)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, ro_id, job_type_id, description, hours, sort_order
             FROM ro_lines WHERE ro_id = ?1 ORDER BY sort_order ASC, id ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![ro_id], |r| {
            Ok(RoLine {
                id: r.get(0)?,
                ro_id: r.get(1)?,
                job_type_id: r.get(2)?,
                description: r.get(3)?,
                hours: r.get(4)?,
                sort_order: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut lines = Vec::new();
    for x in rows {
        lines.push(x.map_err(|e| e.to_string())?);
    }
    Ok(RoDetail {
        id: summary.id,
        ro_number: summary.ro_number,
        work_date: summary.work_date,
        notes: summary.notes,
        created_at: summary.created_at,
        updated_at: summary.updated_at,
        total_hours: summary.total_hours,
        vehicle_model_id: summary.vehicle_model_id,
        vehicle_custom: summary.vehicle_custom,
        vehicle_display: summary.vehicle_display,
        tread_depth_1: summary.tread_depth_1,
        tread_depth_2: summary.tread_depth_2,
        tread_depth_3: summary.tread_depth_3,
        tread_depth_4: summary.tread_depth_4,
        brake_mm_1: summary.brake_mm_1,
        brake_mm_2: summary.brake_mm_2,
        lines,
    })
}

#[tauri::command]
fn create_ro(
    state: State<'_, DbState>,
    ro_number: String,
    work_date: String,
    notes: String,
    vehicle_model_id: Option<i64>,
    vehicle_custom: String,
) -> Result<i64, String> {
    let conn = conn_lock(&state)?;
    let created = Local::now().to_rfc3339();
    conn.execute(
        "INSERT INTO ro_entries (ro_number, work_date, notes, created_at, updated_at, vehicle_model_id, vehicle_custom,
             tread_depth_1, tread_depth_2, tread_depth_3, tread_depth_4, brake_mm_1, brake_mm_2)
         VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, NULL, NULL, NULL, NULL, NULL, NULL)",
        params![
            ro_number,
            work_date,
            notes,
            created,
            vehicle_model_id,
            vehicle_custom
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
fn update_ro(
    state: State<'_, DbState>,
    id: i64,
    ro_number: String,
    work_date: String,
    notes: String,
    vehicle_model_id: Option<i64>,
    vehicle_custom: String,
    tread_depth_1: Option<i32>,
    tread_depth_2: Option<i32>,
    tread_depth_3: Option<i32>,
    tread_depth_4: Option<i32>,
    brake_mm_1: Option<i32>,
    brake_mm_2: Option<i32>,
) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    let now = Local::now().to_rfc3339();
    conn.execute(
        "UPDATE ro_entries SET ro_number = ?1, work_date = ?2, notes = ?3,
         vehicle_model_id = ?4, vehicle_custom = ?5, updated_at = ?6,
         tread_depth_1 = ?7, tread_depth_2 = ?8, tread_depth_3 = ?9, tread_depth_4 = ?10,
         brake_mm_1 = ?11, brake_mm_2 = ?12
         WHERE id = ?13",
        params![
            ro_number,
            work_date,
            notes,
            vehicle_model_id,
            vehicle_custom,
            now,
            tread_depth_1,
            tread_depth_2,
            tread_depth_3,
            tread_depth_4,
            brake_mm_1,
            brake_mm_2,
            id
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_ro(state: State<'_, DbState>, id: i64) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    conn.execute("DELETE FROM ro_entries WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn add_ro_line(
    state: State<'_, DbState>,
    ro_id: i64,
    job_type_id: Option<i64>,
    description: String,
    hours: f64,
) -> Result<i64, String> {
    let conn = conn_lock(&state)?;
    let max_so: i32 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM ro_lines WHERE ro_id = ?1",
            params![ro_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO ro_lines (ro_id, job_type_id, description, hours, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![ro_id, job_type_id, description, hours, max_so],
    )
    .map_err(|e| e.to_string())?;
    touch_ro_updated(&conn, ro_id)?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
fn update_ro_line(
    state: State<'_, DbState>,
    id: i64,
    job_type_id: Option<i64>,
    description: String,
    hours: f64,
    sort_order: i32,
) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    let ro_id: i64 = conn
        .query_row(
            "SELECT ro_id FROM ro_lines WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE ro_lines SET job_type_id = ?1, description = ?2, hours = ?3, sort_order = ?4 WHERE id = ?5",
        params![job_type_id, description, hours, sort_order, id],
    )
    .map_err(|e| e.to_string())?;
    touch_ro_updated(&conn, ro_id)?;
    Ok(())
}

#[tauri::command]
fn delete_ro_line(state: State<'_, DbState>, id: i64) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    let ro_id: i64 = conn
        .query_row(
            "SELECT ro_id FROM ro_lines WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM ro_lines WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    touch_ro_updated(&conn, ro_id)?;
    Ok(())
}

#[tauri::command]
fn get_totals(state: State<'_, DbState>, period_id: i64, today: String) -> Result<Totals, String> {
    let conn = conn_lock(&state)?;
    let (start, end): (String, String) = conn
        .query_row(
            "SELECT start_date, end_date FROM pay_periods WHERE id = ?1",
            params![period_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;

    let daily: f64 = conn
        .query_row(
            "SELECT COALESCE(SUM(l.hours), 0) FROM ro_lines l
             JOIN ro_entries r ON r.id = l.ro_id
             WHERE r.work_date = ?1",
            params![today],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let period: f64 = conn
        .query_row(
            "SELECT COALESCE(SUM(l.hours), 0) FROM ro_lines l
             JOIN ro_entries r ON r.id = l.ro_id
             WHERE r.work_date >= ?1 AND r.work_date <= ?2",
            params![start, end],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let today_actual = sum_actual_hours(&conn, &today, &today)?;
    let period_actual = sum_actual_hours(&conn, &start, &end)?;
    let today_eff = if today_actual > 0.0 {
        (daily / today_actual) * 100.0
    } else {
        0.0
    };
    let period_eff = if period_actual > 0.0 {
        (period / period_actual) * 100.0
    } else {
        0.0
    };

    Ok(Totals {
        daily_hours: daily,
        period_hours: period,
        today_actual_hours: today_actual,
        period_actual_hours: period_actual,
        today_efficiency_pct: today_eff,
        period_efficiency_pct: period_eff,
    })
}

fn parse_anchor(s: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|e| e.to_string())
}

fn metrics_range(filter: &str, anchor: NaiveDate, conn: &Connection) -> Result<(String, String), String> {
    let (from, to) = match filter {
        "today" | "day" => (anchor, anchor),
        "period" | "week" => {
            let anchor_s = anchor.format("%Y-%m-%d").to_string();
            let row: Option<(String, String)> = conn
                .query_row(
                    "SELECT start_date, end_date FROM pay_periods
                     WHERE cycle = 1 AND start_date <= ?1 AND end_date >= ?1
                     ORDER BY start_date DESC LIMIT 1",
                    params![anchor_s],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            let (s, e) = row.ok_or_else(|| {
                "No pay period covers the selected date.".to_string()
            })?;
            let start = NaiveDate::parse_from_str(&s, "%Y-%m-%d").map_err(|e| e.to_string())?;
            let end = NaiveDate::parse_from_str(&e, "%Y-%m-%d").map_err(|e| e.to_string())?;
            (start, end)
        }
        "ytd" => {
            let start = NaiveDate::from_ymd_opt(anchor.year(), 1, 1).ok_or("bad ytd")?;
            (start, anchor)
        }
        _ => return Err(format!("invalid metrics filter: {filter}")),
    };
    Ok((
        from.format("%Y-%m-%d").to_string(),
        to.format("%Y-%m-%d").to_string(),
    ))
}

#[tauri::command]
fn get_metrics(
    state: State<'_, DbState>,
    filter: String,
    anchor_date: String,
) -> Result<MetricsDetail, String> {
    let anchor = parse_anchor(&anchor_date)?;
    let conn = conn_lock(&state)?;
    let (start, end) = metrics_range(&filter, anchor, &conn)?;

    let total_hours: f64 = conn
        .query_row(
            "SELECT COALESCE(SUM(l.hours), 0) FROM ro_lines l
             JOIN ro_entries r ON r.id = l.ro_id
             WHERE r.work_date >= ?1 AND r.work_date <= ?2",
            params![start, end],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let ro_count: i64 = conn
        .query_row(
            "SELECT COUNT(DISTINCT r.id) FROM ro_entries r
             JOIN ro_lines l ON l.ro_id = r.id
             WHERE r.work_date >= ?1 AND r.work_date <= ?2",
            params![start, end],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let total_line_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM ro_lines l
             JOIN ro_entries r ON r.id = l.ro_id
             WHERE r.work_date >= ?1 AND r.work_date <= ?2",
            params![start, end],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let avg = if ro_count > 0 {
        total_hours / (ro_count as f64)
    } else {
        0.0
    };

    let avg_lines = if ro_count > 0 {
        (total_line_count as f64) / (ro_count as f64)
    } else {
        0.0
    };

    let actual_hours = sum_actual_hours(&conn, &start, &end)?;
    let avg_efficiency = if actual_hours > 0.0 {
        (total_hours / actual_hours) * 100.0
    } else {
        0.0
    };

    let mut stmt = conn
        .prepare(
            "SELECT l.job_type_id,
                    CASE WHEN l.job_type_id IS NULL THEN l.description ELSE j.label END,
                    COUNT(*)
             FROM ro_lines l
             JOIN ro_entries r ON r.id = l.ro_id
             LEFT JOIN job_types j ON j.id = l.job_type_id
             WHERE r.work_date >= ?1 AND r.work_date <= ?2
             GROUP BY l.job_type_id, CASE WHEN l.job_type_id IS NULL THEN l.description ELSE j.label END
             ORDER BY COUNT(*) DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![start, end], |r| {
            Ok(JobCountRow {
                job_type_id: r.get(0)?,
                label: r.get(1)?,
                count: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut job_counts_all = Vec::new();
    for x in rows {
        job_counts_all.push(x.map_err(|e| e.to_string())?);
    }

    let job_counts_top10: Vec<JobCountRow> = job_counts_all.iter().take(10).cloned().collect();

    let mq = format!(
        "SELECT ml, COUNT(*) AS c FROM (
            SELECT {} AS ml
            FROM ro_entries r
            LEFT JOIN vehicle_models v ON v.id = r.vehicle_model_id
            WHERE r.work_date >= ?1 AND r.work_date <= ?2
        ) sub
        WHERE LENGTH(TRIM(ml)) > 0
        GROUP BY ml
        ORDER BY c DESC",
        sql_vehicle_display()
    );
    let mut mstmt = conn.prepare(&mq).map_err(|e| e.to_string())?;
    let mrows = mstmt
        .query_map(params![start, end], |r| {
            Ok(ModelCountRow {
                label: r.get(0)?,
                count: r.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut model_counts = Vec::new();
    for x in mrows {
        model_counts.push(x.map_err(|e| e.to_string())?);
    }

    Ok(MetricsDetail {
        avg_hours_per_ro: avg,
        ro_count,
        total_hours,
        total_line_count,
        avg_paid_lines_per_ro: avg_lines,
        actual_hours,
        avg_efficiency_pct: avg_efficiency,
        job_counts_top10,
        job_counts_all,
        model_counts,
    })
}

#[tauri::command]
fn get_settings(state: State<'_, DbState>) -> Result<SettingsDto, String> {
    let conn = conn_lock(&state)?;
    let rate_s: String = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'hourly_rate'",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let adv_s: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'advanced_tracking'",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let advanced_tracking = if let Some(s) = adv_s {
        s == "true"
    } else {
        conn.query_row(
            "SELECT value FROM settings WHERE key = 'show_pay_calc'",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .ok()
        .flatten()
        .map(|s| s == "true")
        .unwrap_or(false)
    };
    let hourly_rate = rate_s.parse::<f64>().unwrap_or(0.0);
    Ok(SettingsDto {
        hourly_rate,
        advanced_tracking,
    })
}

#[tauri::command]
fn save_settings(state: State<'_, DbState>, s: SettingsDto) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('hourly_rate', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![s.hourly_rate.to_string()],
    )
    .map_err(|e| e.to_string())?;
    let b = if s.advanced_tracking { "true" } else { "false" };
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('advanced_tracking', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![b],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn list_vehicle_models(state: State<'_, DbState>) -> Result<Vec<VehicleModel>, String> {
    let conn = conn_lock(&state)?;
    let mut stmt = conn
        .prepare("SELECT id, label, sort_order FROM vehicle_models ORDER BY sort_order ASC, label COLLATE NOCASE")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(VehicleModel {
                id: r.get(0)?,
                label: r.get(1)?,
                sort_order: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut v = Vec::new();
    for x in rows {
        v.push(x.map_err(|e| e.to_string())?);
    }
    Ok(v)
}

#[tauri::command]
fn punch_in(state: State<'_, DbState>) -> Result<i64, String> {
    let conn = conn_lock(&state)?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    let open: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM work_sessions WHERE work_date = ?1 AND clock_out IS NULL",
            params![today],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if open > 0 {
        return Err("Already clocked in. Clock out first.".into());
    }
    let ci = Local::now().to_rfc3339();
    conn.execute(
        "INSERT INTO work_sessions (clock_in, clock_out, work_date) VALUES (?1, NULL, ?2)",
        params![ci, today],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
fn punch_out(state: State<'_, DbState>) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    let now = Local::now().to_rfc3339();
    let sid: Option<i64> = conn
        .query_row(
            "SELECT id FROM work_sessions WHERE work_date = ?1 AND clock_out IS NULL ORDER BY id DESC LIMIT 1",
            params![today],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(id) = sid {
        conn.execute(
            "UPDATE work_breaks SET break_end = ?1 WHERE session_id = ?2 AND break_end IS NULL",
            params![now, id],
        )
        .map_err(|e| e.to_string())?;
    }
    let n = conn
        .execute(
            "UPDATE work_sessions SET clock_out = ?1
             WHERE id = (SELECT id FROM work_sessions WHERE work_date = ?2 AND clock_out IS NULL ORDER BY id DESC LIMIT 1)",
            params![now, today],
        )
        .map_err(|e| e.to_string())?;
    if n == 0 {
        return Err("No open session to clock out.".into());
    }
    Ok(())
}

#[tauri::command]
fn start_break(state: State<'_, DbState>) -> Result<i64, String> {
    let conn = conn_lock(&state)?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    let sid: i64 = conn
        .query_row(
            "SELECT id FROM work_sessions WHERE work_date = ?1 AND clock_out IS NULL ORDER BY id DESC LIMIT 1",
            params![today],
            |r| r.get(0),
        )
        .map_err(|_| "Clock in before starting a break.".to_string())?;
    let open_breaks: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM work_breaks WHERE session_id = ?1 AND break_end IS NULL",
            params![sid],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if open_breaks > 0 {
        return Err("Already on a break. End break first.".into());
    }
    let bs = Local::now().to_rfc3339();
    conn.execute(
        "INSERT INTO work_breaks (session_id, break_start, break_end) VALUES (?1, ?2, NULL)",
        params![sid, bs],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
fn end_break(state: State<'_, DbState>) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    let now = Local::now().to_rfc3339();
    let n = conn
        .execute(
            "UPDATE work_breaks SET break_end = ?1
             WHERE id = (
               SELECT b.id FROM work_breaks b
               JOIN work_sessions s ON s.id = b.session_id
               WHERE s.work_date = ?2 AND s.clock_out IS NULL AND b.break_end IS NULL
               ORDER BY b.id DESC LIMIT 1
             )",
            params![now, today],
        )
        .map_err(|e| e.to_string())?;
    if n == 0 {
        return Err("No open break to end.".into());
    }
    Ok(())
}

#[tauri::command]
fn get_clock_status(state: State<'_, DbState>) -> Result<ClockStatus, String> {
    let conn = conn_lock(&state)?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    let open_row: Option<(i64, String)> = conn
        .query_row(
            "SELECT id, clock_in FROM work_sessions WHERE work_date = ?1 AND clock_out IS NULL ORDER BY id DESC LIMIT 1",
            params![today],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let (is_open, open_since, is_on_break, break_since) = match &open_row {
        Some((sid, ci)) => {
            let br: Option<String> = conn
                .query_row(
                    "SELECT break_start FROM work_breaks WHERE session_id = ?1 AND break_end IS NULL ORDER BY id DESC LIMIT 1",
                    params![sid],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            let ib = br.is_some();
            (true, Some(ci.clone()), ib, br)
        }
        None => (false, None, false, None),
    };
    let mut stmt = conn
        .prepare(
            "SELECT id, clock_in, clock_out, work_date FROM work_sessions WHERE work_date = ?1 ORDER BY id ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![today], |r| {
            Ok(WorkSessionDto {
                id: r.get(0)?,
                clock_in: r.get(1)?,
                clock_out: r.get(2)?,
                work_date: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut sessions_today = Vec::new();
    for x in rows {
        sessions_today.push(x.map_err(|e| e.to_string())?);
    }
    Ok(ClockStatus {
        is_open,
        open_since,
        is_on_break,
        break_since,
        sessions_today,
    })
}

/// Removes all punch sessions for today (local date). Associated breaks cascade-delete.
#[tauri::command]
fn reset_today_actual_time(state: State<'_, DbState>) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    conn.execute(
        "DELETE FROM work_sessions WHERE work_date = ?1",
        params![today],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_story(state: State<'_, DbState>, job_type_id: i64) -> Result<StoryDto, String> {
    let conn = conn_lock(&state)?;
    let row = conn
        .query_row(
            "SELECT job_type_id, cause, correction, opcode FROM job_stories WHERE job_type_id = ?1",
            params![job_type_id],
            |r| {
                Ok(StoryDto {
                    job_type_id: r.get(0)?,
                    cause: r.get(1)?,
                    correction: r.get(2)?,
                    opcode: r.get(3)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?;
    Ok(row.unwrap_or(StoryDto {
        job_type_id,
        cause: String::new(),
        correction: String::new(),
        opcode: String::new(),
    }))
}

#[tauri::command]
fn save_story(state: State<'_, DbState>, story: StoryDto) -> Result<(), String> {
    let conn = conn_lock(&state)?;
    conn.execute(
        "INSERT INTO job_stories (job_type_id, cause, correction, opcode) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(job_type_id) DO UPDATE SET
           cause = excluded.cause,
           correction = excluded.correction,
           opcode = excluded.opcode",
        params![
            story.job_type_id,
            story.cause,
            story.correction,
            story.opcode
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app
                .path()
                .app_local_data_dir()
                .map_err(|e| format!("app data dir: {e}"))?;
            std::fs::create_dir_all(&dir).map_err(|e| format!("mkdir: {e}"))?;
            let db_path = dir.join("flat_rate.db");
            let conn = Connection::open(db_path).map_err(|e| format!("db open: {e}"))?;
            init_schema(&conn).map_err(|e| format!("db init: {e}"))?;
            app.manage(DbState(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_current_period,
            list_pay_periods,
            list_job_types,
            add_job_type,
            delete_job_type,
            update_job_type_default_hours,
            list_vehicle_models,
            list_ros_in_period,
            search_ros,
            get_ro,
            create_ro,
            update_ro,
            delete_ro,
            add_ro_line,
            update_ro_line,
            delete_ro_line,
            get_totals,
            get_metrics,
            get_settings,
            save_settings,
            get_story,
            save_story,
            punch_in,
            punch_out,
            start_break,
            end_break,
            get_clock_status,
            reset_today_actual_time,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
