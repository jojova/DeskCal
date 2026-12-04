use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInfo {
    pub id: String,
    pub email: String,
    pub name: Option<String>,
    pub picture: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarInfo {
    pub id: String,
    pub account_id: String,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskListInfo {
    pub id: String,
    pub account_id: String,
    pub title: String,
    pub selected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedTask {
    pub id: String,
    pub task_list_id: String,
    pub title: String,
    pub notes: Option<String>,
    pub due_date: Option<String>,
    pub completed: bool,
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
            CREATE TABLE IF NOT EXISTS google_accounts (
                id TEXT PRIMARY KEY,
                email TEXT NOT NULL,
                name TEXT,
                picture TEXT
            );
            CREATE TABLE IF NOT EXISTS calendars (
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL DEFAULT 'default',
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
            CREATE TABLE IF NOT EXISTS task_lists (
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL DEFAULT 'default',
                title TEXT NOT NULL,
                selected INTEGER NOT NULL DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT NOT NULL,
                task_list_id TEXT NOT NULL,
                title TEXT NOT NULL,
                notes TEXT,
                due_date TEXT,
                completed INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT,
                PRIMARY KEY (id, task_list_id)
            );
            CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
            CREATE TABLE IF NOT EXISTS app_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| format!("Failed to initialize SQLite schema: {e}"))?;

        let _ = conn.execute(
            "ALTER TABLE google_accounts ADD COLUMN picture TEXT",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE calendars ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default'",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE task_lists ADD COLUMN account_id TEXT NOT NULL DEFAULT 'default'",
            [],
        );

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
                "SELECT id, account_id, summary, background_color, primary_cal, selected, sync_token
                 FROM calendars ORDER BY account_id ASC, primary_cal DESC, summary ASC",
            )
            .map_err(|e| format!("Failed to prepare calendar query: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                Ok(CalendarInfo {
                    id: row.get(0)?,
                    account_id: row.get(1)?,
                    summary: row.get(2)?,
                    background_color: row.get(3)?,
                    primary_cal: row.get::<_, i32>(4)? != 0,
                    selected: row.get::<_, i32>(5)? != 0,
                    sync_token: row.get(6)?,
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
                "INSERT INTO calendars (id, account_id, summary, background_color, primary_cal, selected, sync_token)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(id) DO UPDATE SET
                   account_id = excluded.account_id,
                   summary = excluded.summary,
                   background_color = excluded.background_color,
                   primary_cal = excluded.primary_cal",
                params![
                    cal.id,
                    cal.account_id,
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

    pub fn get_calendar_account(&self, calendar_id: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT account_id FROM calendars WHERE id = ?1",
            params![calendar_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed to lookup calendar account: {e}"))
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
             DELETE FROM calendars;
             DELETE FROM tasks WHERE task_list_id != 'local';
             DELETE FROM task_lists;
             DELETE FROM google_accounts;",
        )
        .map_err(|e| format!("Failed to clear Google data: {e}"))?;
        Ok(())
    }

    pub fn list_accounts(&self) -> Result<Vec<AccountInfo>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, email, name, picture FROM google_accounts ORDER BY email ASC")
            .map_err(|e| format!("Failed to prepare accounts query: {e}"))?;
        let rows = stmt
            .query_map([], |row| {
                Ok(AccountInfo {
                    id: row.get(0)?,
                    email: row.get(1)?,
                    name: row.get(2)?,
                    picture: row.get(3)?,
                })
            })
            .map_err(|e| format!("Failed to query accounts: {e}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Failed to collect accounts: {e}"))
    }

    pub fn upsert_account(&self, acc: &AccountInfo) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO google_accounts (id, email, name, picture)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET
               email = excluded.email,
               name = COALESCE(excluded.name, google_accounts.name),
               picture = COALESCE(excluded.picture, google_accounts.picture)",
            params![acc.id, acc.email, acc.name, acc.picture],
        )
        .map_err(|e| format!("Failed to upsert account '{}': {e}", acc.email))?;
        Ok(())
    }

    pub fn delete_account(&self, account_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "DELETE FROM events WHERE calendar_id IN (SELECT id FROM calendars WHERE account_id = ?1)",
            params![account_id],
        )
        .map_err(|e| format!("Failed to delete account events: {e}"))?;
        conn.execute(
            "DELETE FROM calendars WHERE account_id = ?1",
            params![account_id],
        )
        .map_err(|e| format!("Failed to delete account calendars: {e}"))?;
        conn.execute(
            "DELETE FROM tasks WHERE task_list_id IN (SELECT id FROM task_lists WHERE account_id = ?1)",
            params![account_id],
        )
        .map_err(|e| format!("Failed to delete account tasks: {e}"))?;
        conn.execute(
            "DELETE FROM task_lists WHERE account_id = ?1",
            params![account_id],
        )
        .map_err(|e| format!("Failed to delete account task lists: {e}"))?;
        conn.execute(
            "DELETE FROM google_accounts WHERE id = ?1",
            params![account_id],
        )
        .map_err(|e| format!("Failed to delete account: {e}"))?;
        Ok(())
    }

    pub fn list_task_lists(&self) -> Result<Vec<TaskListInfo>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, account_id, title, selected FROM task_lists ORDER BY account_id ASC, title ASC")
            .map_err(|e| format!("Failed to prepare task_lists query: {e}"))?;
        let rows = stmt
            .query_map([], |row| {
                Ok(TaskListInfo {
                    id: row.get(0)?,
                    account_id: row.get(1)?,
                    title: row.get(2)?,
                    selected: row.get::<_, i32>(3)? != 0,
                })
            })
            .map_err(|e| format!("Failed to query task_lists: {e}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Failed to collect task_lists: {e}"))
    }

    pub fn upsert_task_lists(&self, lists: &[TaskListInfo]) -> Result<(), String> {
        let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for l in lists {
            tx.execute(
                "INSERT INTO task_lists (id, account_id, title, selected)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(id) DO UPDATE SET
                   account_id = excluded.account_id,
                   title = excluded.title",
                params![l.id, l.account_id, l.title, if l.selected { 1 } else { 0 }],
            )
            .map_err(|e| format!("Failed to upsert task list '{}': {e}", l.id))?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_task_list_account(&self, task_list_id: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT account_id FROM task_lists WHERE id = ?1",
            params![task_list_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed to lookup task list account: {e}"))
    }

    pub fn list_tasks(&self) -> Result<Vec<CachedTask>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT t.id, t.task_list_id, t.title, t.notes, t.due_date, t.completed, t.updated_at
                 FROM tasks t
                 LEFT JOIN task_lists l ON t.task_list_id = l.id
                 WHERE t.task_list_id = 'local' OR COALESCE(l.selected, 1) = 1
                 ORDER BY t.completed ASC, COALESCE(t.due_date, '9999-99-99') ASC, t.title ASC",
            )
            .map_err(|e| format!("Failed to prepare tasks query: {e}"))?;
        let rows = stmt
            .query_map([], |row| {
                Ok(CachedTask {
                    id: row.get(0)?,
                    task_list_id: row.get(1)?,
                    title: row.get(2)?,
                    notes: row.get(3)?,
                    due_date: row.get(4)?,
                    completed: row.get::<_, i32>(5)? != 0,
                    updated_at: row.get(6)?,
                })
            })
            .map_err(|e| format!("Failed to query tasks: {e}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Failed to collect tasks: {e}"))
    }

    pub fn upsert_task(&self, task: &CachedTask) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO tasks (id, task_list_id, title, notes, due_date, completed, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id, task_list_id) DO UPDATE SET
               title = excluded.title,
               notes = excluded.notes,
               due_date = excluded.due_date,
               completed = excluded.completed,
               updated_at = excluded.updated_at",
            params![
                task.id,
                task.task_list_id,
                task.title,
                task.notes,
                task.due_date,
                if task.completed { 1 } else { 0 },
                task.updated_at,
            ],
        )
        .map_err(|e| format!("Failed to upsert task '{}': {e}", task.id))?;
        Ok(())
    }

    pub fn set_task_completed(
        &self,
        task_list_id: &str,
        task_id: &str,
        completed: bool,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "UPDATE tasks SET completed = ?1 WHERE id = ?2 AND task_list_id = ?3",
            params![if completed { 1 } else { 0 }, task_id, task_list_id],
        )
        .map_err(|e| format!("Failed to update task '{}': {e}", task_id))?;
        Ok(())
    }

    pub fn delete_task(&self, task_list_id: &str, task_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "DELETE FROM tasks WHERE id = ?1 AND task_list_id = ?2",
            params![task_id, task_list_id],
        )
        .map_err(|e| format!("Failed to delete task '{}': {e}", task_id))?;
        Ok(())
    }

    pub fn clear_task_list_tasks(&self, task_list_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "DELETE FROM tasks WHERE task_list_id = ?1",
            params![task_list_id],
        )
        .map_err(|e| format!("Failed to clear tasks for '{task_list_id}': {e}"))?;
        Ok(())
    }
}
