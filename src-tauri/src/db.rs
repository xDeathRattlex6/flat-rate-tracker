use rusqlite::{params, Connection, OptionalExtension, Result as SqlResult};

pub fn init_schema(conn: &Connection) -> SqlResult<()> {
    conn.execute_batch(
        r"
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS pay_periods (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cycle INTEGER NOT NULL,
            period_index INTEGER NOT NULL,
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            UNIQUE(cycle, period_index)
        );

        CREATE TABLE IF NOT EXISTS job_types (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            label TEXT NOT NULL UNIQUE,
            default_hours REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS job_stories (
            job_type_id INTEGER PRIMARY KEY REFERENCES job_types(id) ON DELETE CASCADE,
            cause TEXT NOT NULL DEFAULT '',
            correction TEXT NOT NULL DEFAULT '',
            opcode TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS vehicle_models (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            label TEXT NOT NULL UNIQUE,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS ro_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ro_number TEXT NOT NULL,
            work_date TEXT NOT NULL,
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT '',
            vehicle_model_id INTEGER REFERENCES vehicle_models(id),
            vehicle_custom TEXT NOT NULL DEFAULT '',
            tread_depth_1 INTEGER,
            tread_depth_2 INTEGER,
            tread_depth_3 INTEGER,
            tread_depth_4 INTEGER,
            brake_mm_1 INTEGER,
            brake_mm_2 INTEGER
        );

        CREATE TABLE IF NOT EXISTS ro_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ro_id INTEGER NOT NULL REFERENCES ro_entries(id) ON DELETE CASCADE,
            job_type_id INTEGER REFERENCES job_types(id),
            description TEXT NOT NULL,
            hours REAL NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS work_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            clock_in TEXT NOT NULL,
            clock_out TEXT,
            work_date TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS work_breaks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
            break_start TEXT NOT NULL,
            break_end TEXT
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_ro_work_date ON ro_entries(work_date);
        CREATE INDEX IF NOT EXISTS idx_lines_ro ON ro_lines(ro_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_work_date ON work_sessions(work_date);
        CREATE INDEX IF NOT EXISTS idx_breaks_session ON work_breaks(session_id);
        ",
    )?;

    seed_if_empty(conn)?;
    migrate_existing_db(conn)?;
    Ok(())
}

fn table_has_column(conn: &Connection, table: &str, col: &str) -> SqlResult<bool> {
    let pragma = format!("PRAGMA table_info({})", table);
    let mut stmt = conn.prepare(&pragma)?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let name: String = row.get(1)?;
        if name.eq_ignore_ascii_case(col) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Upgrade DBs created before vehicle columns existed (older ro_entries definition).
fn migrate_existing_db(conn: &Connection) -> SqlResult<()> {
    if !table_has_column(conn, "ro_entries", "vehicle_model_id")? {
        conn.execute(
            "ALTER TABLE ro_entries ADD COLUMN vehicle_model_id INTEGER",
            [],
        )?;
    }
    if !table_has_column(conn, "ro_entries", "vehicle_custom")? {
        conn.execute(
            "ALTER TABLE ro_entries ADD COLUMN vehicle_custom TEXT NOT NULL DEFAULT ''",
            [],
        )?;
    }
    if !table_has_column(conn, "ro_entries", "updated_at")? {
        conn.execute(
            "ALTER TABLE ro_entries ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''",
            [],
        )?;
        conn.execute(
            "UPDATE ro_entries SET updated_at = created_at WHERE TRIM(COALESCE(updated_at, '')) = ''",
            [],
        )?;
    }
    for col in [
        "tread_depth_1",
        "tread_depth_2",
        "tread_depth_3",
        "tread_depth_4",
        "brake_mm_1",
        "brake_mm_2",
    ] {
        if !table_has_column(conn, "ro_entries", col)? {
            let sql = format!("ALTER TABLE ro_entries ADD COLUMN {} INTEGER", col);
            conn.execute(&sql, [])?;
        }
    }

    conn.execute("DELETE FROM pay_periods WHERE cycle != 1", [])?;

    let has_adv: i64 = conn.query_row(
        "SELECT COUNT(*) FROM settings WHERE key = 'advanced_tracking'",
        [],
        |r| r.get(0),
    )?;
    if has_adv == 0 {
        let legacy: Option<String> = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'show_pay_calc'",
                [],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        let v = legacy.unwrap_or_else(|| "false".into());
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('advanced_tracking', ?1)",
            params![v],
        )?;
    }

    seed_vehicle_models_if_empty(conn)?;
    ensure_extended_toyota_models(conn)?;
    ensure_work_breaks_table(conn)?;
    Ok(())
}

fn ensure_work_breaks_table(conn: &Connection) -> SqlResult<()> {
    conn.execute_batch(
        r"
        CREATE TABLE IF NOT EXISTS work_breaks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
            break_start TEXT NOT NULL,
            break_end TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_breaks_session ON work_breaks(session_id);
        ",
    )?;
    Ok(())
}

/// Adds Toyota generation labels (1990s–present) for any label not already in the DB.
fn ensure_extended_toyota_models(conn: &Connection) -> SqlResult<()> {
    const LABELS: &[&str] = &[
        "Custom (type below)",
        "4Runner (1990–1995)",
        "4Runner (1996–2002)",
        "4Runner (2003–2009)",
        "4Runner (2010–2023)",
        "4Runner (2024+)",
        "86 / GR86 (2012–2020)",
        "GR86 (2022+)",
        "Avalon (1995–1999)",
        "Avalon (2000–2004)",
        "Avalon (2005–2012)",
        "Avalon (2013–2022)",
        "bZ4X (2023+)",
        "C-HR (2018–2022)",
        "Camry (1992–1996)",
        "Camry (1997–2001)",
        "Camry (2002–2006)",
        "Camry (2007–2011)",
        "Camry (2012–2017)",
        "Camry (2018–2023)",
        "Camry (2024+)",
        "Celica (1990–1993)",
        "Celica (1994–1999)",
        "Celica (2000–2005)",
        "Corolla (1993–1997)",
        "Corolla (1998–2002)",
        "Corolla (2003–2008)",
        "Corolla (2009–2013)",
        "Corolla (2014–2019)",
        "Corolla (2020+)",
        "Corolla Cross (2022+)",
        "Corolla Hatch (2019+)",
        "Cressida (1990–1992)",
        "Crown (2023+)",
        "Echo (2000–2005)",
        "FJ Cruiser (2007–2014)",
        "GR Corolla (2023+)",
        "GR Supra (2020+)",
        "Highlander (2001–2007)",
        "Highlander (2008–2013)",
        "Highlander (2014–2019)",
        "Highlander (2020+)",
        "Land Cruiser (1990–1997)",
        "Land Cruiser (1998–2007)",
        "Land Cruiser (2008–2021)",
        "Land Cruiser (2024+)",
        "Matrix (2003–2008)",
        "Matrix (2009–2013)",
        "Mirai (2016+)",
        "MR2 (1990–1995)",
        "MR2 (2000–2005)",
        "Paseo (1992–1997)",
        "Pickup / Hilux (1990–1995)",
        "Previa (1991–1997)",
        "Prius (2001–2003)",
        "Prius (2004–2009)",
        "Prius (2010–2015)",
        "Prius (2016–2022)",
        "Prius (2023+)",
        "Prius c (2012–2019)",
        "Prius Prime (2017–2022)",
        "Prius Prime (2023+)",
        "Prius v / Prius+ (2012–2017)",
        "RAV4 (1996–2000)",
        "RAV4 (2001–2005)",
        "RAV4 (2006–2012)",
        "RAV4 (2013–2018)",
        "RAV4 (2019+)",
        "Sequoia (2001–2007)",
        "Sequoia (2008–2022)",
        "Sequoia (2023+)",
        "Sienna (1998–2003)",
        "Sienna (2004–2010)",
        "Sienna (2011–2020)",
        "Sienna (2021+)",
        "Solara (1999–2008)",
        "Supra (1993–1998)",
        "T100 (1993–1998)",
        "Tacoma (1995–2004)",
        "Tacoma (2005–2015)",
        "Tacoma (2016–2023)",
        "Tacoma (2024+)",
        "Tercel (1990–1994)",
        "Tercel (1995–1999)",
        "Tundra (2000–2006)",
        "Tundra (2007–2013)",
        "Tundra (2014–2021)",
        "Tundra (2022+)",
        "Venza (2009–2015)",
        "Venza (2021+)",
        "Yaris (2007–2011)",
        "Yaris (2012–2020)",
        "Yaris Hatch (2020+)",
    ];
    for label in LABELS {
        let n: i64 = conn.query_row(
            "SELECT COUNT(*) FROM vehicle_models WHERE label = ?1",
            params![*label],
            |r| r.get(0),
        )?;
        if n == 0 {
            let max_so: i32 = conn.query_row(
                "SELECT COALESCE(MAX(sort_order), 0) FROM vehicle_models",
                [],
                |r| r.get(0),
            )?;
            conn.execute(
                "INSERT INTO vehicle_models (label, sort_order) VALUES (?1, ?2)",
                params![*label, max_so + 1],
            )?;
        }
    }
    Ok(())
}

fn seed_vehicle_models_if_empty(conn: &Connection) -> SqlResult<()> {
    let n: i64 = conn.query_row("SELECT COUNT(*) FROM vehicle_models", [], |r| r.get(0))?;
    if n > 0 {
        return Ok(());
    }
    let models: &[&str] = &[
        "Custom (type below)",
        "4Runner (2010–2023)",
        "4Runner (2024+)",
        "86 / GR86 (2012–2020)",
        "GR86 (2022+)",
        "Avalon (2013–2022)",
        "bZ4X (2023+)",
        "C-HR (2018–2022)",
        "Camry (2012–2017)",
        "Camry (2018–2023)",
        "Camry (2024+)",
        "Corolla (2014–2019)",
        "Corolla (2020+)",
        "Corolla Cross (2022+)",
        "Crown (2023+)",
        "GR Corolla (2023+)",
        "GR Supra (2020+)",
        "Highlander (2014–2019)",
        "Highlander (2020+)",
        "Land Cruiser (2024+)",
        "Mirai (2016+)",
        "Prius (2016–2022)",
        "Prius (2023+)",
        "Prius Prime (2017–2022)",
        "Prius Prime (2023+)",
        "RAV4 (2013–2018)",
        "RAV4 (2019+)",
        "Sequoia (2023+)",
        "Sienna (2011–2020)",
        "Sienna (2021+)",
        "Tacoma (2016–2023)",
        "Tacoma (2024+)",
        "Tundra (2014–2021)",
        "Tundra (2022+)",
        "Venza (2021+)",
    ];
    let tx = conn.unchecked_transaction()?;
    for (i, label) in models.iter().enumerate() {
        tx.execute(
            "INSERT INTO vehicle_models (label, sort_order) VALUES (?1, ?2)",
            params![*label, i as i32],
        )?;
    }
    tx.commit()?;
    Ok(())
}

fn seed_if_empty(conn: &Connection) -> SqlResult<()> {
    let n: i64 = conn.query_row("SELECT COUNT(*) FROM pay_periods", [], |r| r.get(0))?;
    if n == 0 {
        let cycle1: [(&str, &str); 24] = [
            ("2025-12-22", "2026-01-05"),
            ("2026-01-06", "2026-01-20"),
            ("2026-01-21", "2026-02-04"),
            ("2026-02-05", "2026-02-19"),
            ("2026-02-20", "2026-03-05"),
            ("2026-03-06", "2026-03-22"),
            ("2026-03-23", "2026-04-06"),
            ("2026-04-07", "2026-04-21"),
            ("2026-04-22", "2026-05-06"),
            ("2026-05-07", "2026-05-21"),
            ("2026-05-22", "2026-06-07"),
            ("2026-06-08", "2026-06-22"),
            ("2026-06-23", "2026-07-07"),
            ("2026-07-08", "2026-07-22"),
            ("2026-07-23", "2026-08-06"),
            ("2026-08-07", "2026-08-23"),
            ("2026-08-24", "2026-09-07"),
            ("2026-09-08", "2026-09-21"),
            ("2026-09-22", "2026-10-06"),
            ("2026-10-07", "2026-10-21"),
            ("2026-10-22", "2026-11-05"),
            ("2026-11-06", "2026-11-22"),
            ("2026-11-23", "2026-12-07"),
            ("2026-12-08", "2026-12-21"),
        ];

        let tx = conn.unchecked_transaction()?;
        for (i, (s, e)) in cycle1.iter().enumerate() {
            let idx = (i + 1) as i32;
            tx.execute(
                "INSERT INTO pay_periods (cycle, period_index, start_date, end_date) VALUES (1, ?1, ?2, ?3)",
                params![idx, s, e],
            )?;
        }
        tx.commit()?;
    }

    let j: i64 = conn.query_row("SELECT COUNT(*) FROM job_types", [], |r| r.get(0))?;
    if j == 0 {
        let jobs: &[(&str, f64)] = &[
            ("Service 1 CP", 0.7),
            ("Service 1 ECP", 0.5),
            ("Service 2 CP", 1.0),
            ("Service 2 ECP", 0.8),
            ("Service 3 CP", 1.5),
            ("Service 3 ECP", 1.3),
            ("Oil and Filter", 0.4),
            ("Oil filter", 0.1),
            ("Maintenance", 1.5),
            ("Alignment", 1.0),
            ("Alignment Check", 0.5),
            ("TPMS programming", 0.5),
            ("Tire Repair", 0.5),
            ("Mount and Balance", 1.6),
            ("MOUNT AND BALANCE 4 RUNFLAT TIRES", 2.0),
            ("MOUNT AND BALANCE 2 TIRES", 0.8),
            ("MOUNT AND BALANCE 1 TIRE", 0.4),
            ("Brake Service", 0.8),
            ("Brake Fluid", 0.8),
            ("Front brake pads with new rotors", 1.4),
            ("Rear brake pads with new rotors", 1.4),
            ("Front brake pads with machining", 2.0),
            ("Rear brake pads with machining", 2.0),
            ("Transmission fluid", 1.0),
            ("Rear diff fluid", 0.3),
            ("Front diff fluid", 0.3),
            ("T\u{2011}case Fluid", 0.3),
            ("Front wiper blades", 0.2),
            ("Rear wiper blade", 0.1),
            ("Power steering fluid", 0.8),
            ("Engine coolant", 0.7),
            ("EFI Service", 1.0),
            ("Battery replacement", 0.5),
            ("Battery replacement (rear, hybrid)", 0.7),
            ("A/C recharge", 1.3),
            ("Tire balance", 1.0),
            ("2022+ TUN/SEQ SPARK PLUG REPLACEMENT", 1.5),
            ("2017+ TACOMA SPARK PLUG REPLACEMENT", 1.5),
            ("8CYL SPARK PLUG REPLACEMENT", 1.8),
            ("6CYL INTAKE OFF SPARK PLUG REPLACEMENT", 2.5),
            ("6CYL SPARK PLUG REPLACEMENT", 1.0),
            ("4CYL SPARK PLUG REPLACEMENT", 0.5),
            ("PEACE OF MIND INSPECTION", 0.4),
            ("PRE-PURCHASE INSPECTION", 1.0),
            ("CUSTOMER REQUESTED AMVIC INSPECTION", 1.5),
            ("BATTERY TEST", 0.5),
            ("Inverter coolant", 0.7),
            ("Premounted tires", 0.4),
        ];

        let tx = conn.unchecked_transaction()?;
        for (label, h) in jobs {
            tx.execute(
                "INSERT INTO job_types (label, default_hours) VALUES (?1, ?2)",
                params![label, h],
            )?;
        }
        tx.execute(
            "INSERT INTO job_stories (job_type_id, cause, correction, opcode)
             SELECT id, '', '', '' FROM job_types",
            [],
        )?;
        tx.commit()?;
    }

    conn.execute(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('hourly_rate', '0')",
        [],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO settings (key, value) VALUES ('advanced_tracking', 'false')",
        [],
    )?;

    Ok(())
}
