use crate::auth::AuthManager;
use crate::db::{CachedEvent, CalendarInfo, Database};
use chrono::{DateTime, Duration, Local, NaiveDate, NaiveTime, TimeZone, Utc};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};

const GCAL_BASE: &str = "https://www.googleapis.com/calendar/v3";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    pub calendar_id: String,
    pub title: String,
    pub date: String,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub all_day: bool,
    pub location: Option<String>,
    pub notes: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSummary {
    pub synced_calendars: usize,
    pub updated_events: usize,
    pub deleted_events: usize,
    pub last_sync_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleCalendarListResponse {
    items: Option<Vec<GoogleCalendarEntry>>,
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleCalendarEntry {
    id: String,
    summary: Option<String>,
    summary_override: Option<String>,
    background_color: Option<String>,
    primary: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleEventsResponse {
    items: Option<Vec<GoogleEvent>>,
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleEvent {
    id: String,
    status: Option<String>,
    summary: Option<String>,
    description: Option<String>,
    location: Option<String>,
    start: Option<GoogleEventTime>,
    end: Option<GoogleEventTime>,
    updated: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct GoogleEventTime {
    #[serde(skip_serializing_if = "Option::is_none")]
    date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    date_time: Option<String>,
}

#[derive(Serialize)]
struct GoogleEventPayload {
    summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    location: Option<String>,
    start: GoogleEventTime,
    end: GoogleEventTime,
}

pub async fn fetch_calendar_list_for_account(
    auth: &AuthManager,
    db: &Database,
    account_id: &str,
) -> Result<Vec<CalendarInfo>, String> {
    let token = auth.get_valid_access_token_for(db, account_id).await?;
    let mut all_calendars: Vec<CalendarInfo> = Vec::new();
    let mut page_token: Option<String> = None;

    loop {
        let mut req = auth
            .http_client()
            .get(format!("{GCAL_BASE}/users/me/calendarList"))
            .bearer_auth(&token);
        if let Some(ref pt) = page_token {
            req = req.query(&[("pageToken", pt.as_str())]);
        }

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Failed to fetch calendarList: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Google calendarList error ({status}): {text}"));
        }

        let parsed: GoogleCalendarListResponse = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse calendarList: {e}"))?;

        if let Some(items) = parsed.items {
            for item in items {
                all_calendars.push(CalendarInfo {
                    id: item.id,
                    account_id: account_id.to_string(),
                    summary: item
                        .summary_override
                        .or(item.summary)
                        .unwrap_or_else(|| "Untitled Calendar".to_string()),
                    background_color: item
                        .background_color
                        .unwrap_or_else(|| "#38bdf8".to_string()),
                    primary_cal: item.primary.unwrap_or(false),
                    selected: true,
                    sync_token: None,
                });
            }
        }

        if parsed.next_page_token.is_some() {
            page_token = parsed.next_page_token;
        } else {
            break;
        }
    }

    Ok(all_calendars)
}

pub async fn fetch_calendar_list(
    auth: &AuthManager,
    db: &Database,
) -> Result<Vec<CalendarInfo>, String> {
    let accounts = auth.list_effective_accounts(db)?;
    if accounts.is_empty() {
        return Err("Not signed in to any Google account.".to_string());
    }

    let mut combined: Vec<CalendarInfo> = Vec::new();
    let mut first_error: Option<String> = None;
    let mut any_ok = false;

    for acc in accounts {
        match fetch_calendar_list_for_account(auth, db, &acc.id).await {
            Ok(cals) => {
                any_ok = true;
                combined.extend(cals);
            }
            Err(err) => {
                eprintln!(
                    "Warning: failed fetching calendar list for '{}': {err}",
                    acc.email
                );
                if first_error.is_none() {
                    first_error = Some(err);
                }
            }
        }
    }

    if !any_ok {
        return Err(first_error.unwrap_or_else(|| "Failed to fetch calendar list.".to_string()));
    }

    db.upsert_calendars(&combined)?;
    db.list_calendars()
}

pub async fn sync_all_calendars(
    auth: &AuthManager,
    db: &Database,
) -> Result<SyncSummary, String> {
    let calendars = fetch_calendar_list(auth, db).await?;

    let mut synced_calendars = 0usize;
    let mut updated_events = 0usize;
    let deleted_events = 0usize;
    let mut first_error: Option<String> = None;

    for cal in calendars.into_iter().filter(|c| c.selected) {
        let token = match auth.get_valid_access_token_for(db, &cal.account_id).await {
            Ok(t) => t,
            Err(err) => {
                eprintln!("Warning: failed getting token for '{}': {err}", cal.summary);
                if first_error.is_none() {
                    first_error = Some(err);
                }
                continue;
            }
        };
        match run_events_sync(auth, db, &token, &cal).await {
            Ok(up) => {
                synced_calendars += 1;
                updated_events += up;
            }
            Err(err) => {
                eprintln!("Warning: failed syncing calendar '{}': {err}", cal.summary);
                if first_error.is_none() {
                    first_error = Some(err);
                }
            }
        }
    }

    if synced_calendars == 0 {
        if let Some(err) = first_error {
            return Err(err);
        }
    }

    let now = Utc::now().to_rfc3339();
    db.set_config("last_sync_at", &now)?;

    Ok(SyncSummary {
        synced_calendars,
        updated_events,
        deleted_events,
        last_sync_at: now,
    })
}

async fn run_events_sync(
    auth: &AuthManager,
    db: &Database,
    token: &str,
    cal: &CalendarInfo,
) -> Result<usize, String> {
    let encoded_cal_id = url::form_urlencoded::byte_serialize(cal.id.as_bytes()).collect::<String>();
    let endpoint = format!("{GCAL_BASE}/calendars/{encoded_cal_id}/events");

    let now = Local::now();
    let time_min = (now - Duration::days(30)).to_rfc3339();
    let time_max = (now + Duration::days(120)).to_rfc3339();

    let mut page_token: Option<String> = None;
    let mut fetched_events: Vec<CachedEvent> = Vec::new();

    loop {
        let mut query: Vec<(&str, String)> = vec![
            ("singleEvents", "true".to_string()),
            ("orderBy", "startTime".to_string()),
            ("timeMin", time_min.clone()),
            ("timeMax", time_max.clone()),
            ("maxResults", "2500".to_string()),
        ];

        if let Some(ref pt) = page_token {
            query.push(("pageToken", pt.clone()));
        }

        let resp = auth
            .http_client()
            .get(&endpoint)
            .bearer_auth(token)
            .query(&query)
            .send()
            .await
            .map_err(|e| format!("Network error syncing {}: {e}", cal.summary))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Google events.list error for {} ({status}): {text}",
                cal.summary
            ));
        }

        let parsed: GoogleEventsResponse = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse events response: {e}"))?;

        if let Some(items) = parsed.items {
            for item in items {
                if item.status.as_deref() == Some("cancelled") {
                    continue;
                }
                if let Some(cached) = google_event_to_cached(&item, &cal.id, &cal.background_color)
                {
                    fetched_events.push(cached);
                }
            }
        }

        if parsed.next_page_token.is_some() {
            page_token = parsed.next_page_token;
        } else {
            break;
        }
    }

    db.clear_calendar_events(&cal.id)?;
    for ev in &fetched_events {
        db.upsert_event(ev)?;
    }

    Ok(fetched_events.len())
}

pub async fn create_event(
    auth: &AuthManager,
    db: &Database,
    input: EventInput,
) -> Result<CachedEvent, String> {
    if input.calendar_id == "local" {
        let ev = CachedEvent {
            id: format!("local-{}", Utc::now().timestamp_millis()),
            calendar_id: "local".to_string(),
            title: input.title,
            date: input.date,
            end_date: None,
            start_time: if input.all_day { None } else { input.start_time },
            end_time: if input.all_day { None } else { input.end_time },
            all_day: input.all_day,
            color: input.color.unwrap_or_else(|| "#38bdf8".to_string()),
            location: input.location,
            notes: input.notes,
            updated_at: Some(Utc::now().to_rfc3339()),
        };
        db.upsert_event(&ev)?;
        return Ok(ev);
    }

    let account_id = db
        .get_calendar_account(&input.calendar_id)?
        .unwrap_or_else(|| "default".to_string());
    let token = auth.get_valid_access_token_for(db, &account_id).await?;
    let payload = build_google_payload(&input)?;
    let encoded_cal_id =
        url::form_urlencoded::byte_serialize(input.calendar_id.as_bytes()).collect::<String>();

    let resp = auth
        .http_client()
        .post(format!("{GCAL_BASE}/calendars/{encoded_cal_id}/events"))
        .bearer_auth(&token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Failed to create Google event: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Google create event error ({status}): {text}"));
    }

    let created: GoogleEvent = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse created event: {e}"))?;

    let color = find_calendar_color(db, &input.calendar_id, input.color);
    let cached = google_event_to_cached(&created, &input.calendar_id, &color)
        .ok_or_else(|| "Created event had no valid start date.".to_string())?;
    db.upsert_event(&cached)?;
    Ok(cached)
}

pub async fn update_event(
    auth: &AuthManager,
    db: &Database,
    event_id: &str,
    input: EventInput,
) -> Result<CachedEvent, String> {
    if input.calendar_id == "local" {
        let ev = CachedEvent {
            id: event_id.to_string(),
            calendar_id: "local".to_string(),
            title: input.title,
            date: input.date,
            end_date: None,
            start_time: if input.all_day { None } else { input.start_time },
            end_time: if input.all_day { None } else { input.end_time },
            all_day: input.all_day,
            color: input.color.unwrap_or_else(|| "#38bdf8".to_string()),
            location: input.location,
            notes: input.notes,
            updated_at: Some(Utc::now().to_rfc3339()),
        };
        db.upsert_event(&ev)?;
        return Ok(ev);
    }

    let account_id = db
        .get_calendar_account(&input.calendar_id)?
        .unwrap_or_else(|| "default".to_string());
    let token = auth.get_valid_access_token_for(db, &account_id).await?;
    let payload = build_google_payload(&input)?;
    let encoded_cal_id =
        url::form_urlencoded::byte_serialize(input.calendar_id.as_bytes()).collect::<String>();
    let encoded_ev_id =
        url::form_urlencoded::byte_serialize(event_id.as_bytes()).collect::<String>();

    let resp = auth
        .http_client()
        .patch(format!(
            "{GCAL_BASE}/calendars/{encoded_cal_id}/events/{encoded_ev_id}"
        ))
        .bearer_auth(&token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Failed to update Google event: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Google update event error ({status}): {text}"));
    }

    let updated: GoogleEvent = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse updated event: {e}"))?;

    let color = find_calendar_color(db, &input.calendar_id, input.color);
    let cached = google_event_to_cached(&updated, &input.calendar_id, &color)
        .ok_or_else(|| "Updated event had no valid start date.".to_string())?;
    db.upsert_event(&cached)?;
    Ok(cached)
}

pub async fn delete_event(
    auth: &AuthManager,
    db: &Database,
    calendar_id: &str,
    event_id: &str,
) -> Result<(), String> {
    if calendar_id == "local" {
        return db.delete_event(calendar_id, event_id);
    }

    let account_id = db
        .get_calendar_account(calendar_id)?
        .unwrap_or_else(|| "default".to_string());
    let token = auth.get_valid_access_token_for(db, &account_id).await?;
    let encoded_cal_id =
        url::form_urlencoded::byte_serialize(calendar_id.as_bytes()).collect::<String>();
    let encoded_ev_id =
        url::form_urlencoded::byte_serialize(event_id.as_bytes()).collect::<String>();

    let resp = auth
        .http_client()
        .delete(format!(
            "{GCAL_BASE}/calendars/{encoded_cal_id}/events/{encoded_ev_id}"
        ))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Failed to delete Google event: {e}"))?;

    if !resp.status().is_success() && resp.status() != StatusCode::GONE {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Google delete event error ({status}): {text}"));
    }

    db.delete_event(calendar_id, event_id)
}

fn find_calendar_color(db: &Database, calendar_id: &str, fallback: Option<String>) -> String {
    if let Ok(cals) = db.list_calendars() {
        if let Some(cal) = cals.into_iter().find(|c| c.id == calendar_id) {
            return cal.background_color;
        }
    }
    fallback.unwrap_or_else(|| "#38bdf8".to_string())
}

fn build_google_payload(input: &EventInput) -> Result<GoogleEventPayload, String> {
    let date = NaiveDate::parse_from_str(&input.date, "%Y-%m-%d")
        .map_err(|_| format!("Invalid date format '{}', expected YYYY-MM-DD.", input.date))?;

    let (start, end) = if input.all_day {
        let next_day = date
            .succ_opt()
            .ok_or_else(|| "Date overflow for all-day event.".to_string())?;
        (
            GoogleEventTime {
                date: Some(date.format("%Y-%m-%d").to_string()),
                date_time: None,
            },
            GoogleEventTime {
                date: Some(next_day.format("%Y-%m-%d").to_string()),
                date_time: None,
            },
        )
    } else {
        let start_t = NaiveTime::parse_from_str(
            input.start_time.as_deref().unwrap_or("09:00"),
            "%H:%M",
        )
        .map_err(|_| "Invalid start time format, expected HH:MM.".to_string())?;
        let end_t = NaiveTime::parse_from_str(
            input.end_time.as_deref().unwrap_or("10:00"),
            "%H:%M",
        )
        .map_err(|_| "Invalid end time format, expected HH:MM.".to_string())?;

        let start_dt = Local
            .from_local_datetime(&date.and_time(start_t))
            .single()
            .ok_or_else(|| "Ambiguous local start time.".to_string())?;
        let end_dt = Local
            .from_local_datetime(&date.and_time(end_t))
            .single()
            .ok_or_else(|| "Ambiguous local end time.".to_string())?;

        (
            GoogleEventTime {
                date: None,
                date_time: Some(start_dt.to_rfc3339()),
            },
            GoogleEventTime {
                date: None,
                date_time: Some(end_dt.to_rfc3339()),
            },
        )
    };

    Ok(GoogleEventPayload {
        summary: input.title.clone(),
        description: input.notes.clone(),
        location: input.location.clone(),
        start,
        end,
    })
}

fn google_event_to_cached(
    ev: &GoogleEvent,
    calendar_id: &str,
    color: &str,
) -> Option<CachedEvent> {
    let start = ev.start.as_ref()?;
    let (date, start_time, all_day) = parse_google_time(start)?;
    let (mut end_date, end_time, _) = ev
        .end
        .as_ref()
        .and_then(parse_google_time)
        .map(|(d, t, a)| (Some(d), t, a))
        .unwrap_or((None, None, all_day));

    // Google Calendar all-day end.date is exclusive; convert to inclusive last day
    if all_day {
        if let Some(ref ed) = end_date {
            if let (Ok(s), Ok(e)) = (
                NaiveDate::parse_from_str(&date, "%Y-%m-%d"),
                NaiveDate::parse_from_str(ed, "%Y-%m-%d"),
            ) {
                if let Some(prev) = e.pred_opt() {
                    if prev >= s {
                        end_date = Some(prev.format("%Y-%m-%d").to_string());
                    } else {
                        end_date = Some(date.clone());
                    }
                }
            }
        }
    }

    Some(CachedEvent {
        id: ev.id.clone(),
        calendar_id: calendar_id.to_string(),
        title: ev
            .summary
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "(No title)".to_string()),
        date,
        end_date,
        start_time,
        end_time,
        all_day,
        color: color.to_string(),
        location: ev.location.clone(),
        notes: ev.description.clone(),
        updated_at: ev.updated.clone(),
    })
}

fn parse_google_time(gt: &GoogleEventTime) -> Option<(String, Option<String>, bool)> {
    if let Some(ref d) = gt.date {
        return Some((d.clone(), None, true));
    }
    if let Some(ref dt_str) = gt.date_time {
        if let Ok(parsed) = DateTime::parse_from_rfc3339(dt_str) {
            let local_dt: DateTime<Local> = parsed.with_timezone(&Local);
            return Some((
                local_dt.format("%Y-%m-%d").to_string(),
                Some(local_dt.format("%H:%M").to_string()),
                false,
            ));
        }
    }
    None
}
