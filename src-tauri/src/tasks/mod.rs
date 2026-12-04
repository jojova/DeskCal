use crate::auth::AuthManager;
use crate::db::{CachedTask, Database, TaskListInfo};
use chrono::Utc;
use serde::{Deserialize, Serialize};

const TASKS_API_BASE: &str = "https://tasks.googleapis.com/tasks/v1";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskInput {
    pub task_list_id: String,
    pub title: String,
    pub notes: Option<String>,
    pub due_date: Option<String>, // YYYY-MM-DD
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskSyncSummary {
    pub synced_lists: usize,
    pub synced_tasks: usize,
}

#[derive(Deserialize)]
struct TaskListsResponse {
    items: Option<Vec<GoogleTaskList>>,
}

#[derive(Deserialize)]
struct GoogleTaskList {
    id: String,
    title: Option<String>,
}

#[derive(Deserialize)]
struct TasksListResponse {
    items: Option<Vec<GoogleTaskItem>>,
    #[serde(rename = "nextPageToken")]
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
struct GoogleTaskItem {
    id: String,
    title: Option<String>,
    notes: Option<String>,
    due: Option<String>,
    status: Option<String>,
    updated: Option<String>,
    deleted: Option<bool>,
    hidden: Option<bool>,
}

fn parse_due_date(due: Option<&str>) -> Option<String> {
    due.and_then(|s| s.get(..10))
        .filter(|d| d.len() == 10 && d.as_bytes()[4] == b'-' && d.as_bytes()[7] == b'-')
        .map(ToString::to_string)
}

fn format_due_rfc3339(due_date: Option<&str>) -> Option<String> {
    due_date
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|d| format!("{d}T00:00:00.000Z"))
}

fn to_cached_task(task_list_id: &str, item: GoogleTaskItem) -> CachedTask {
    CachedTask {
        id: item.id,
        task_list_id: task_list_id.to_string(),
        title: item
            .title
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| "(Untitled task)".to_string()),
        notes: item.notes,
        due_date: parse_due_date(item.due.as_deref()),
        completed: item.status.as_deref() == Some("completed"),
        updated_at: item.updated,
    }
}

pub async fn sync_all_tasks(auth: &AuthManager, db: &Database) -> Result<TaskSyncSummary, String> {
    let token = auth.get_valid_access_token(db).await?;
    let client = auth.http_client();

    let resp = client
        .get(format!("{TASKS_API_BASE}/users/@me/lists"))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Failed to reach Google Tasks API: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        if status.as_u16() == 403 {
            return Err("Google Tasks permission required. Sign out and sign back in via Settings.".to_string());
        }
        return Err(format!("Google Tasks lists error ({status}): {body}"));
    }

    let list_data: TaskListsResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse task lists response: {e}"))?;

    let lists: Vec<TaskListInfo> = list_data
        .items
        .unwrap_or_default()
        .into_iter()
        .map(|l| TaskListInfo {
            id: l.id,
            title: l.title.unwrap_or_else(|| "My Tasks".to_string()),
            selected: true,
        })
        .collect();

    db.upsert_task_lists(&lists)?;

    let mut synced_tasks = 0usize;
    let stored_lists = db.list_task_lists()?;

    for list in stored_lists.iter().filter(|l| l.selected) {
        let mut page_token: Option<String> = None;
        let mut fetched: Vec<CachedTask> = Vec::new();

        loop {
            let mut req = client
                .get(format!("{TASKS_API_BASE}/lists/{}/tasks", list.id))
                .bearer_auth(&token)
                .query(&[
                    ("showCompleted", "true"),
                    ("showHidden", "true"),
                    ("maxResults", "100"),
                ]);
            if let Some(ref pt) = page_token {
                req = req.query(&[("pageToken", pt.as_str())]);
            }

            let t_resp = req
                .send()
                .await
                .map_err(|e| format!("Tasks fetch failed for '{}': {e}", list.title))?;
            if !t_resp.status().is_success() {
                break;
            }
            let data: TasksListResponse = t_resp
                .json()
                .await
                .map_err(|e| format!("Tasks parse failed for '{}': {e}", list.title))?;

            for item in data.items.unwrap_or_default() {
                if item.deleted.unwrap_or(false) || item.hidden.unwrap_or(false) {
                    continue;
                }
                fetched.push(to_cached_task(&list.id, item));
            }

            match data.next_page_token {
                Some(pt) if !pt.is_empty() => page_token = Some(pt),
                _ => break,
            }
        }

        db.clear_task_list_tasks(&list.id)?;
        for task in &fetched {
            db.upsert_task(task)?;
            synced_tasks += 1;
        }
    }

    Ok(TaskSyncSummary {
        synced_lists: lists.len(),
        synced_tasks,
    })
}

pub async fn create_task(
    auth: &AuthManager,
    db: &Database,
    input: TaskInput,
) -> Result<CachedTask, String> {
    if input.task_list_id == "local" {
        let task = CachedTask {
            id: format!("local-task-{}", Utc::now().timestamp_millis()),
            task_list_id: "local".to_string(),
            title: input.title.trim().to_string(),
            notes: input.notes,
            due_date: input.due_date.filter(|d| !d.trim().is_empty()),
            completed: false,
            updated_at: Some(Utc::now().to_rfc3339()),
        };
        db.upsert_task(&task)?;
        return Ok(task);
    }

    let token = auth.get_valid_access_token(db).await?;
    let mut payload = serde_json::json!({
        "title": input.title.trim(),
        "status": "needsAction"
    });
    if let Some(ref notes) = input.notes {
        if !notes.trim().is_empty() {
            payload["notes"] = serde_json::Value::String(notes.clone());
        }
    }
    if let Some(due_rfc) = format_due_rfc3339(input.due_date.as_deref()) {
        payload["due"] = serde_json::Value::String(due_rfc);
    }

    let resp = auth
        .http_client()
        .post(format!("{TASKS_API_BASE}/lists/{}/tasks", input.task_list_id))
        .bearer_auth(&token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Failed to create Google task: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Google Tasks create failed ({status}): {text}"));
    }

    let created: GoogleTaskItem = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse created task: {e}"))?;
    let cached = to_cached_task(&input.task_list_id, created);
    db.upsert_task(&cached)?;
    Ok(cached)
}

pub async fn toggle_task(
    auth: &AuthManager,
    db: &Database,
    task_list_id: &str,
    task_id: &str,
    completed: bool,
) -> Result<(), String> {
    if task_list_id != "local" {
        let token = auth.get_valid_access_token(db).await?;
        let payload = serde_json::json!({
            "status": if completed { "completed" } else { "needsAction" }
        });
        let resp = auth
            .http_client()
            .patch(format!("{TASKS_API_BASE}/lists/{task_list_id}/tasks/{task_id}"))
            .bearer_auth(&token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Failed to update Google task: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Google Tasks update failed ({status}): {text}"));
        }
    }

    db.set_task_completed(task_list_id, task_id, completed)?;
    Ok(())
}

pub async fn delete_task(
    auth: &AuthManager,
    db: &Database,
    task_list_id: &str,
    task_id: &str,
) -> Result<(), String> {
    if task_list_id != "local" {
        let token = auth.get_valid_access_token(db).await?;
        let resp = auth
            .http_client()
            .delete(format!("{TASKS_API_BASE}/lists/{task_list_id}/tasks/{task_id}"))
            .bearer_auth(&token)
            .send()
            .await
            .map_err(|e| format!("Failed to delete Google task: {e}"))?;

        if !resp.status().is_success() && resp.status().as_u16() != 404 {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Google Tasks delete failed ({status}): {text}"));
        }
    }

    db.delete_task(task_list_id, task_id)?;
    Ok(())
}
