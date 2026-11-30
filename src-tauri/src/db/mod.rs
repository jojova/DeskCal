use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarInfo {
    pub id: String,
    pub summary: String,
    pub background_color: String,
    pub primary_cal: bool,
    pub selected: bool,
    #[serde(skip_serializing)]
    pub sync_token: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedEvent {
    pub id: String,
    pub calendar_id: String,
    pub title: String,
    pub date: String,
    pub end_date: Option<String>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub all_day: bool,
    pub color: String,
    pub location: Option<String>,
    pub notes: Option<String>,
    pub updated_at: Option<String>,
}

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(app_data_dir: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(app_data_dir)
            .map_err(|e| format!("Failed to create app data directory: {e}"))?;

        let db_path = app_data_dir.join("deskcal.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Failed to open SQLite database: {e}"))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS calendars (
                id TEXT PRIMARY KEY,
                summary TEXT NOT NULL,
                background_color TEXT NOT NULL,
                primary_cal INTEGER NOT NULL DEFAULT 0,
                selected INTEGER NOT NULL DEFAULT 1,
                sync_token TEXT
            );
            CREATE TABLE IF NOT EXISTS events (
                id TEXT NOT NULL,
                calendar_id TEXT NOT NULL,
                title TEXT NOT NULL,
                date TEXT NOT NULL,
                end_date TEXT,
                start_time TEXT,
                end_time TEXT,
                all_day INTEGER NOT NULL DEFAULT 0,
                color TEXT NOT NULL,
                location TEXT,
                notes TEXT,
                updated_at TEXT,
                PRIMARY KEY (id, calendar_id)
            );
            CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
            CREATE TABLE IF NOT EXISTS app_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| format!("Failed to initialize SQLite schema: {e}"))?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn get_config(&self, key: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT value FROM app_config WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed to read config '{key}': {e}"))
    }

    pub fn set_config(&self, key: &str, value: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO app_config (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|e| format!("Failed to write config '{key}': {e}"))?;
        Ok(())
    }

    pub fn delete_config(&self, key: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute("DELETE FROM app_config WHERE key = ?1", params![key])
            .map_err(|e| format!("Failed to delete config '{key}': {e}"))?;
        Ok(())
    }

    pub fn list_calendars(&self) -> Result<Vec<CalendarInfo>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, summary, background_color, primary_cal, selected, sync_token
                 FROM calendars ORDER BY primary_cal DESC, summary ASC",
            )
            .map_err(|e| format!("Failed to prepare calendar query: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                Ok(CalendarInfo {
                    id: row.get(0)?,
                    summary: row.get(1)?,
                    background_color: row.get(2)?,
                    primary_cal: row.get::<_, i32>(3)? != 0,
                    selected: row.get::<_, i32>(4)? != 0,
                    sync_token: row.get(5)?,
                })
            })
            .map_err(|e| format!("Failed to query calendars: {e}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Failed to collect calendars: {e}"))
    }

    pub fn upsert_calendars(&self, calendars: &[CalendarInfo]) -> Result<(), String> {
        let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to start transaction: {e}"))?;

        for cal in calendars {
            tx.execute(
                "INSERT INTO calendars (id, summary, background_color, primary_cal, selected, sync_token)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(id) DO UPDATE SET
                   summary = excluded.summary,
                   background_color = excluded.background_color,
                   primary_cal = excluded.primary_cal",
                params![
                    cal.id,
                    cal.summary,
                    cal.background_color,
                    if cal.primary_cal { 1 } else { 0 },
                    if cal.selected { 1 } else { 0 },
                    cal.sync_token,
                ],
            )
            .map_err(|e| format!("Failed to upsert calendar '{}': {e}", cal.id))?;
        }

        tx.commit()
            .map_err(|e| format!("Failed to commit calendars: {e}"))?;
        Ok(())
    }

    pub fn set_calendar_selected(&self, calendar_id: &str, selected: bool) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "UPDATE calendars SET selected = ?1 WHERE id = ?2",
            params![if selected { 1 } else { 0 }, calendar_id],
        )
        .map_err(|e| format!("Failed to update calendar visibility: {e}"))?;
        Ok(())
    }

    pub fn set_calendar_sync_token(
        &self,
        calendar_id: &str,
        sync_token: Option<&str>,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "UPDATE calendars SET sync_token = ?1 WHERE id = ?2",
            params![sync_token, calendar_id],
        )
        .map_err(|e| format!("Failed to update sync token: {e}"))?;
        Ok(())
    }

    pub fn list_events(&self) -> Result<Vec<CachedEvent>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT e.id, e.calendar_id, e.title, e.date, e.end_date, e.start_time,
                        e.end_time, e.all_day, e.color, e.location, e.notes, e.updated_at
                 FROM events e
                 LEFT JOIN calendars c ON e.calendar_id = c.id
                 WHERE e.calendar_id = 'local' OR COALESCE(c.selected, 1) = 1
                 ORDER BY e.date ASC, e.all_day DESC, e.start_time ASC",
            )
            .map_err(|e| format!("Failed to prepare events query: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                Ok(CachedEvent {
                    id: row.get(0)?,
                    calendar_id: row.get(1)?,
                    title: row.get(2)?,
                    date: row.get(3)?,
                    end_date: row.get(4)?,
                    start_time: row.get(5)?,
                    end_time: row.get(6)?,
                    all_day: row.get::<_, i32>(7)? != 0,
                    color: row.get(8)?,
                    location: row.get(9)?,
                    notes: row.get(10)?,
                    updated_at: row.get(11)?,
                })
            })
            .map_err(|e| format!("Failed to query events: {e}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Failed to collect events: {e}"))
    }

    pub fn upsert_event(&self, ev: &CachedEvent) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO events (id, calendar_id, title, date, end_date, start_time, end_time, all_day, color, location, notes, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(id, calendar_id) DO UPDATE SET
               title = excluded.title,
               date = excluded.date,
               end_date = excluded.end_date,
               start_time = excluded.start_time,
               end_time = excluded.end_time,
               all_day = excluded.all_day,
               color = excluded.color,
               location = excluded.location,
               notes = excluded.notes,
               updated_at = excluded.updated_at",
            params![
                ev.id,
                ev.calendar_id,
                ev.title,
                ev.date,
                ev.end_date,
                ev.start_time,
                ev.end_time,
                if ev.all_day { 1 } else { 0 },
                ev.color,
                ev.location,
                ev.notes,
                ev.updated_at,
            ],
        )
        .map_err(|e| format!("Failed to upsert event '{}': {e}", ev.id))?;
        Ok(())
    }

    pub fn delete_event(&self, calendar_id: &str, event_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "DELETE FROM events WHERE id = ?1 AND calendar_id = ?2",
            params![event_id, calendar_id],
        )
        .map_err(|e| format!("Failed to delete event '{}': {e}", event_id))?;
        Ok(())
    }

    pub fn clear_calendar_events(&self, calendar_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "DELETE FROM events WHERE calendar_id = ?1",
            params![calendar_id],
        )
        .map_err(|e| format!("Failed to clear events for '{calendar_id}': {e}"))?;
        Ok(())
    }

    pub fn clear_google_data(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute_batch(
            "DELETE FROM events WHERE calendar_id != 'local';
             DELETE FROM calendars;",
        )
        .map_err(|e| format!("Failed to clear Google data: {e}"))?;
        Ok(())
    }
}
