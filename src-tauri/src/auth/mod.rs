use crate::db::{AccountInfo, Database};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use keyring::Entry;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;

const KEYRING_SERVICE: &str = "com.deskcal.app";
const KEYRING_REFRESH_USER: &str = "google_refresh_token";
const KEYRING_SECRET_USER: &str = "google_client_secret";
const GOOGLE_AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL: &str = "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_SCOPES: &str = "openid email profile https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/tasks";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    pub signed_in: bool,
    pub has_client_id: bool,
    pub has_built_in_oauth: bool,
    pub client_id: Option<String>,
    pub accounts: Vec<AccountInfo>,
}

struct CachedAccessToken {
    token: String,
    expires_at: Instant,
}

pub struct AuthManager {
    access_tokens: Mutex<HashMap<String, CachedAccessToken>>,
    cancel_tx: Mutex<Option<tokio::sync::oneshot::Sender<()>>>,
    http: reqwest::Client,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: Option<u64>,
    refresh_token: Option<String>,
}

#[derive(Deserialize)]
struct TokenErrorResponse {
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Deserialize)]
struct UserInfoResponse {
    email: Option<String>,
    name: Option<String>,
    picture: Option<String>,
}

impl AuthManager {
    pub fn new() -> Self {
        Self {
            access_tokens: Mutex::new(HashMap::new()),
            cancel_tx: Mutex::new(None),
            http: reqwest::Client::new(),
        }
    }

    pub fn cancel_sign_in(&self) {
        if let Ok(mut guard) = self.cancel_tx.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(());
            }
        }
    }

    pub fn http_client(&self) -> &reqwest::Client {
        &self.http
    }

    pub fn list_effective_accounts(&self, db: &Database) -> Result<Vec<AccountInfo>, String> {
        let accounts = db.list_accounts()?;
        if accounts.is_empty() && get_keyring_secret(KEYRING_REFRESH_USER)?.is_some() {
            return Ok(vec![AccountInfo {
                id: "default".to_string(),
                email: "Primary Google Account".to_string(),
                name: None,
                picture: None,
            }]);
        }
        Ok(accounts)
    }

    pub fn get_status(&self, db: &Database) -> Result<AuthStatus, String> {
        let custom_id = db
            .get_config("google_client_id")?
            .filter(|s| !s.trim().is_empty());
        let built_in_id = built_in_client_id();
        let has_built_in_oauth = built_in_id.is_some();
        let has_client_id = custom_id.is_some() || has_built_in_oauth;
        let accounts = self.list_effective_accounts(db)?;
        let signed_in = !accounts.is_empty();

        Ok(AuthStatus {
            signed_in,
            has_client_id,
            has_built_in_oauth,
            client_id: custom_id,
            accounts,
        })
    }

    pub fn save_oauth_credentials(
        &self,
        db: &Database,
        client_id: &str,
        client_secret: Option<&str>,
    ) -> Result<(), String> {
        let trimmed_id = client_id.trim();
        if trimmed_id.is_empty() {
            return Err("Google OAuth Client ID cannot be empty.".to_string());
        }
        db.set_config("google_client_id", trimmed_id)?;

        if let Some(secret) = client_secret {
            let trimmed_secret = secret.trim();
            if trimmed_secret.is_empty() {
                delete_keyring_secret(KEYRING_SECRET_USER)?;
            } else {
                set_keyring_secret(KEYRING_SECRET_USER, trimmed_secret)?;
            }
        }
        Ok(())
    }

    pub fn sign_out(&self, db: &Database) -> Result<(), String> {
        for acc in self.list_effective_accounts(db)? {
            let _ = delete_account_refresh_token(&acc.id);
        }
        delete_keyring_secret(KEYRING_REFRESH_USER)?;
        if let Ok(mut guard) = self.access_tokens.lock() {
            guard.clear();
        }
        db.clear_google_data()?;
        db.delete_config("last_sync_at")?;
        Ok(())
    }

    pub fn sign_out_account(&self, db: &Database, account_id: &str) -> Result<(), String> {
        delete_account_refresh_token(account_id)?;
        if let Ok(mut guard) = self.access_tokens.lock() {
            guard.remove(account_id);
        }
        db.delete_account(account_id)?;
        if self.list_effective_accounts(db)?.is_empty() {
            db.delete_config("last_sync_at")?;
        }
        Ok(())
    }

    pub async fn sign_in_loopback<F>(&self, db: &Database, open_browser: F) -> Result<(), String>
    where
        F: FnOnce(&str) -> Result<(), String>,
    {
        let (client_id, client_secret) = resolve_oauth_credentials(db)?;

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind local OAuth callback port: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read callback port: {e}"))?
            .port();
        let redirect_uri = format!("http://127.0.0.1:{port}/callback");

        let code_verifier = random_base64url(32);
        let code_challenge = pkce_challenge(&code_verifier);
        let expected_state = random_base64url(16);

        let mut auth_url = Url::parse(GOOGLE_AUTH_URL).map_err(|e| e.to_string())?;
        auth_url
            .query_pairs_mut()
            .append_pair("client_id", &client_id)
            .append_pair("redirect_uri", &redirect_uri)
            .append_pair("response_type", "code")
            .append_pair("scope", GOOGLE_SCOPES)
            .append_pair("code_challenge", &code_challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("access_type", "offline")
            .append_pair("prompt", "consent")
            .append_pair("state", &expected_state);

        self.cancel_sign_in();
        let (tx, rx) = tokio::sync::oneshot::channel::<()>();
        if let Ok(mut guard) = self.cancel_tx.lock() {
            *guard = Some(tx);
        }

        open_browser(auth_url.as_str())?;

        // Wait up to 2 minutes for the browser redirect, or cancel immediately if requested
        let code = tokio::select! {
            res = accept_oauth_callback(&listener, &expected_state) => res,
            _ = rx => Err("Google sign-in was cancelled.".to_string()),
            _ = tokio::time::sleep(Duration::from_secs(120)) => {
                Err("Google sign-in timed out. Please try again.".to_string())
            }
        };

        if let Ok(mut guard) = self.cancel_tx.lock() {
            *guard = None;
        }
        let code = code?;

        // Exchange authorization code for tokens
        let mut form = vec![
            ("client_id", client_id.as_str()),
            ("code", code.as_str()),
            ("code_verifier", code_verifier.as_str()),
            ("grant_type", "authorization_code"),
            ("redirect_uri", redirect_uri.as_str()),
        ];
        if let Some(ref secret) = client_secret {
            form.push(("client_secret", secret.as_str()));
        }

        let resp = self
            .http
            .post(GOOGLE_TOKEN_URL)
            .form(&form)
            .send()
            .await
            .map_err(|e| format!("Failed to contact Google token endpoint: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_text = resp.text().await.unwrap_or_default();
            if let Ok(parsed) = serde_json::from_str::<TokenErrorResponse>(&err_text) {
                return Err(format!(
                    "Google OAuth error ({status}): {}",
                    parsed.error_description.or(parsed.error).unwrap_or(err_text)
                ));
            }
            return Err(format!("Google OAuth token exchange failed ({status}): {err_text}"));
        }

        let tokens: TokenResponse = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse token response: {e}"))?;

        let userinfo = self.fetch_userinfo(&tokens.access_token).await;
        let (account_id, email, name, picture) = match userinfo {
            Ok(info) => {
                let email = info
                    .email
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "default".to_string());
                let id = email.to_lowercase();
                let name = info.name.filter(|s| !s.trim().is_empty());
                let picture = info.picture.filter(|s| !s.trim().is_empty());
                (id, email, name, picture)
            }
            Err(_) => (
                "default".to_string(),
                "Primary Google Account".to_string(),
                None,
                None,
            ),
        };

        if let Some(refresh_token) = tokens.refresh_token {
            set_account_refresh_token(&account_id, &refresh_token)?;
        }

        db.upsert_account(&AccountInfo {
            id: account_id.clone(),
            email,
            name,
            picture,
        })?;

        let ttl = tokens.expires_in.unwrap_or(3600).saturating_sub(60);
        if let Ok(mut guard) = self.access_tokens.lock() {
            guard.insert(
                account_id,
                CachedAccessToken {
                    token: tokens.access_token,
                    expires_at: Instant::now() + Duration::from_secs(ttl),
                },
            );
        }

        Ok(())
    }

    async fn fetch_userinfo(&self, access_token: &str) -> Result<UserInfoResponse, String> {
        let resp = self
            .http
            .get(GOOGLE_USERINFO_URL)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed to fetch Google userinfo: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Userinfo request failed ({})", resp.status()));
        }
        resp.json::<UserInfoResponse>()
            .await
            .map_err(|e| format!("Failed to parse userinfo: {e}"))
    }

    pub async fn get_valid_access_token_for(
        &self,
        db: &Database,
        account_id: &str,
    ) -> Result<String, String> {
        if let Ok(guard) = self.access_tokens.lock() {
            if let Some(cached) = guard.get(account_id) {
                if Instant::now() < cached.expires_at {
                    return Ok(cached.token.clone());
                }
            }
        }

        let (client_id, client_secret) = resolve_oauth_credentials(db)?;
        let refresh_token = get_account_refresh_token(account_id)?
            .ok_or_else(|| format!("Not signed in to Google account ({account_id})."))?;

        let mut form = vec![
            ("client_id", client_id.as_str()),
            ("refresh_token", refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ];
        if let Some(ref secret) = client_secret {
            form.push(("client_secret", secret.as_str()));
        }

        let resp = self
            .http
            .post(GOOGLE_TOKEN_URL)
            .form(&form)
            .send()
            .await
            .map_err(|e| format!("Failed to refresh Google token: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Token refresh failed ({status}): {body}"));
        }

        let tokens: TokenResponse = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse refresh token response: {e}"))?;

        let ttl = tokens.expires_in.unwrap_or(3600).saturating_sub(60);
        if let Ok(mut guard) = self.access_tokens.lock() {
            guard.insert(
                account_id.to_string(),
                CachedAccessToken {
                    token: tokens.access_token.clone(),
                    expires_at: Instant::now() + Duration::from_secs(ttl),
                },
            );
        }

        // Lazily backfill profile picture for accounts signed in before `picture` existed
        if account_id != "default" {
            if let Ok(accs) = db.list_accounts() {
                if let Some(acc) = accs.into_iter().find(|a| a.id == account_id && a.picture.is_none()) {
                    if let Ok(info) = self.fetch_userinfo(&tokens.access_token).await {
                        let _ = db.upsert_account(&AccountInfo {
                            id: acc.id,
                            email: acc.email,
                            name: info.name.filter(|s| !s.trim().is_empty()).or(acc.name),
                            picture: info.picture.filter(|s| !s.trim().is_empty()),
                        });
                    }
                }
            }
        }

        Ok(tokens.access_token)
    }
}

fn account_keyring_key(account_id: &str) -> String {
    format!("{KEYRING_REFRESH_USER}::{account_id}")
}

fn get_account_refresh_token(account_id: &str) -> Result<Option<String>, String> {
    if let Some(tok) = get_keyring_secret(&account_keyring_key(account_id))? {
        return Ok(Some(tok));
    }
    if account_id == "default" {
        return get_keyring_secret(KEYRING_REFRESH_USER);
    }
    Ok(None)
}

fn set_account_refresh_token(account_id: &str, token: &str) -> Result<(), String> {
    set_keyring_secret(&account_keyring_key(account_id), token)
}

fn delete_account_refresh_token(account_id: &str) -> Result<(), String> {
    delete_keyring_secret(&account_keyring_key(account_id))?;
    if account_id == "default" {
        delete_keyring_secret(KEYRING_REFRESH_USER)?;
    }
    Ok(())
}

async fn accept_oauth_callback(
    listener: &TcpListener,
    expected_state: &str,
) -> Result<String, String> {
    loop {
        let (mut stream, _) = listener
            .accept()
            .await
            .map_err(|e| format!("Failed to accept OAuth callback: {e}"))?;

        let mut buf = [0u8; 4096];
        let n = stream
            .read(&mut buf)
            .await
            .map_err(|e| format!("Failed to read OAuth callback request: {e}"))?;
        let req_str = String::from_utf8_lossy(&buf[..n]);
        let first_line = req_str.lines().next().unwrap_or("");
        let path = first_line.split_whitespace().nth(1).unwrap_or("/");

        // Ignore browser preconnects or /favicon.ico requests
        if !path.starts_with("/callback") {
            let _ = stream
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await;
            let _ = stream.shutdown().await;
            continue;
        }

        let parsed = Url::parse(&format!("http://127.0.0.1{path}"))
            .map_err(|e| format!("Invalid callback URL: {e}"))?;

        let mut code: Option<String> = None;
        let mut state: Option<String> = None;
        let mut error: Option<String> = None;

        for (k, v) in parsed.query_pairs() {
            match k.as_ref() {
                "code" => code = Some(v.into_owned()),
                "state" => state = Some(v.into_owned()),
                "error" => error = Some(v.into_owned()),
                _ => {}
            }
        }

        let (status_line, body_html, result) = if let Some(err) = error {
            (
                "HTTP/1.1 400 Bad Request",
                callback_html(
                    "DeskCal — Sign-In Cancelled",
                    "Sign-in cancelled",
                    "No changes were made. You can close this tab and return to DeskCal.",
                    true,
                ),
                Err(format!("Google sign-in was cancelled or blocked ({err}).")),
            )
        } else if state.as_deref() != Some(expected_state) {
            (
                "HTTP/1.1 400 Bad Request",
                callback_html(
                    "DeskCal — Sign-In Error",
                    "Invalid OAuth state",
                    "Please close this tab and try signing in again from DeskCal.",
                    true,
                ),
                Err("OAuth state mismatch.".to_string()),
            )
        } else if let Some(c) = code {
            (
                "HTTP/1.1 200 OK",
                callback_html(
                    "DeskCal — Connected",
                    "DeskCal is connected",
                    "Your Google Calendar is syncing now. You can close this tab and return to your desktop.",
                    false,
                ),
                Ok(c),
            )
        } else {
            (
                "HTTP/1.1 400 Bad Request",
                callback_html(
                    "DeskCal — Sign-In Error",
                    "Missing authorization code",
                    "Please close this tab and try signing in again from DeskCal.",
                    true,
                ),
                Err("Missing authorization code in OAuth callback.".to_string()),
            )
        };

        let response = format!(
            "{status_line}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body_html}",
            body_html.len()
        );
        let _ = stream.write_all(response.as_bytes()).await;
        let _ = stream.shutdown().await;

        return result;
    }
}

fn callback_html(title: &str, heading: &str, message: &str, is_error: bool) -> String {
    let accent = if is_error { "#fb7185" } else { "#38bdf8" };
    let icon_bg = if is_error {
        "rgba(251, 113, 133, 0.14)"
    } else {
        "rgba(56, 189, 248, 0.14)"
    };
    let icon_svg = if is_error {
        "<svg width='26' height='26' viewBox='0 0 24 24' fill='none' stroke='#fb7185' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'><circle cx='12' cy='12' r='10'/><line x1='15' y1='9' x2='9' y2='15'/><line x1='9' y1='9' x2='15' y2='15'/></svg>"
    } else {
        "<svg width='26' height='26' viewBox='0 0 24 24' fill='none' stroke='#38bdf8' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'><path d='M22 11.08V12a10 10 0 1 1-5.93-9.14'/><polyline points='22 4 12 14.01 9 11.01'/></svg>"
    };

    format!(
        "<!doctype html><html lang='en'><head><meta charset='utf-8'/><meta name='viewport' content='width=device-width,initial-scale=1'/><title>{title}</title><style>*{{box-sizing:border-box;margin:0;padding:0}}body{{min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;background:radial-gradient(circle at top,#132238,#090d16 70%);color:#f8fafc;padding:24px}}.card{{width:100%;max-width:420px;background:rgba(15,23,42,.78);border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:32px 28px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.45);backdrop-filter:blur(16px)}}.badge{{width:52px;height:52px;margin:0 auto 18px;border-radius:14px;display:flex;align-items:center;justify-content:center;background:{icon_bg};border:1px solid {accent}33}}h1{{font-size:20px;font-weight:600;letter-spacing:-.01em;margin-bottom:8px}}p{{font-size:14px;line-height:1.55;color:rgba(248,250,252,.72)}}.brand{{margin-top:22px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:rgba(248,250,252,.38)}}</style></head><body><div class='card'><div class='badge'>{icon_svg}</div><h1>{heading}</h1><p>{message}</p><div class='brand'>DeskCal</div></div></body></html>"
    )
}

fn random_base64url(num_bytes: usize) -> String {
    let mut bytes = vec![0u8; num_bytes];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn pkce_challenge(verifier: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(hasher.finalize())
}

fn read_dotenv_var(key: &str) -> Option<String> {
    for path in [".env", "../.env"] {
        if let Ok(contents) = std::fs::read_to_string(path) {
            for line in contents.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') {
                    continue;
                }
                if let Some((k, v)) = trimmed.split_once('=') {
                    if k.trim() == key {
                        let val = v.trim().trim_matches('"').trim_matches('\'').trim();
                        if !val.is_empty() {
                            return Some(val.to_string());
                        }
                    }
                }
            }
        }
    }
    None
}

fn built_in_client_id() -> Option<String> {
    std::env::var("DESKCAL_GOOGLE_CLIENT_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            option_env!("DESKCAL_GOOGLE_CLIENT_ID")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| read_dotenv_var("DESKCAL_GOOGLE_CLIENT_ID"))
}

fn built_in_client_secret() -> Option<String> {
    std::env::var("DESKCAL_GOOGLE_CLIENT_SECRET")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            option_env!("DESKCAL_GOOGLE_CLIENT_SECRET")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| read_dotenv_var("DESKCAL_GOOGLE_CLIENT_SECRET"))
}

fn resolve_oauth_credentials(db: &Database) -> Result<(String, Option<String>), String> {
    if let Some(custom_id) = db
        .get_config("google_client_id")?
        .filter(|s| !s.trim().is_empty())
    {
        let custom_secret = get_keyring_secret(KEYRING_SECRET_USER)?;
        return Ok((custom_id, custom_secret));
    }

    if let Some(built_in_id) = built_in_client_id() {
        return Ok((built_in_id, built_in_client_secret()));
    }

    Err("No Google OAuth Client ID configured. Enter one under Custom OAuth in Settings, or use DeskCal locally.".to_string())
}

fn set_keyring_secret(account: &str, secret: &str) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, account)
        .map_err(|e| format!("Keyring entry error: {e}"))?;
    entry
        .set_password(secret)
        .map_err(|e| format!("Failed to save secret to Windows Credential Manager: {e}"))
}

fn get_keyring_secret(account: &str) -> Result<Option<String>, String> {
    let entry = Entry::new(KEYRING_SERVICE, account)
        .map_err(|e| format!("Keyring entry error: {e}"))?;
    match entry.get_password() {
        Ok(val) => Ok(Some(val)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Failed to read Windows Credential Manager: {e}")),
    }
}

fn delete_keyring_secret(account: &str) -> Result<(), String> {
    let entry = Entry::new(KEYRING_SERVICE, account)
        .map_err(|e| format!("Keyring entry error: {e}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Failed to remove secret from Windows Credential Manager: {e}")),
    }
}
