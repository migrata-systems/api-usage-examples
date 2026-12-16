//! A small Migrata Systems API client on reqwest.
//! Keep the API key on the server. Never ship it to a browser or mobile app.
use serde_json::{json, Map, Value};
use std::time::Duration;

/// Create and validate paths for each kind of job.
pub fn kind_paths(kind: &str) -> Option<(&'static str, &'static str)> {
    match kind {
        "mail" => Some(("/v1", "/v1/validate-credentials")),
        "files" => Some(("/v1/files", "/v1/files/validate")),
        "calendars" => Some(("/v1/calendars", "/v1/calendars/validate")),
        "contacts" => Some(("/v1/contacts", "/v1/contacts/validate")),
        _ => None,
    }
}

/// Statuses after which a job will not change again.
pub fn is_terminal(status: &str) -> bool {
    matches!(status, "Completed" | "CompletedWithErrors" | "Failed" | "Cancelled")
}

#[derive(Debug)]
pub enum Error {
    Http(reqwest::Error),
    /// The API's status and {code, message, details} body.
    Api(u16, Value),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Http(e) => write!(f, "could not reach the Migrata API: {e}"),
            Error::Api(status, body) => write!(f, "Migrata API {status}: {body}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        Error::Http(e)
    }
}

#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    base: String,
    key: String,
}

impl Client {
    /// Reads MIGRATA_API_KEY and MIGRATA_API_BASE.
    pub fn from_env() -> Result<Self, String> {
        let key = std::env::var("MIGRATA_API_KEY").map_err(|_| "Set MIGRATA_API_KEY.".to_string())?;
        let base = std::env::var("MIGRATA_API_BASE").unwrap_or_else(|_| "https://api.migrata.systems".into());
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self { http, base: base.trim_end_matches('/').to_string(), key })
    }

    /// One request. Returns status and raw body without treating HTTP errors as failures.
    pub async fn raw(&self, method: reqwest::Method, path: &str, body: Option<&Value>) -> Result<(u16, String), Error> {
        let mut req = self
            .http
            .request(method, format!("{}{}", self.base, path))
            .header("X-Api-Key", &self.key);
        if let Some(b) = body {
            req = req.json(b);
        }
        let res = req.send().await?;
        let status = res.status().as_u16();
        Ok((status, res.text().await?))
    }

    /// Retries 429 and 5xx with exponential backoff, returns Error::Api on other errors.
    pub async fn call(&self, method: reqwest::Method, path: &str, body: Option<&Value>) -> Result<Value, Error> {
        let mut attempt = 0u32;
        loop {
            let (status, text) = self.raw(method.clone(), path, body).await?;
            let data: Value = if text.is_empty() { json!({}) } else { serde_json::from_str(&text).unwrap_or(json!({ "message": text })) };
            if status < 400 {
                return Ok(data);
            }
            if (status == 429 || status >= 500) && attempt < 4 {
                tokio::time::sleep(Duration::from_secs(1 << attempt)).await;
                attempt += 1;
                continue;
            }
            return Err(Error::Api(status, data));
        }
    }

    pub async fn validate(&self, kind: &str, request: &Value) -> Result<Value, Error> {
        let mut sides = Map::new();
        for side in ["source", "destination"] {
            if let Some(v) = request.get(side) {
                sides.insert(side.into(), v.clone());
            }
        }
        let (_, validate_path) = kind_paths(kind).expect("known kind");
        self.call(reqwest::Method::POST, validate_path, Some(&Value::Object(sides))).await
    }

    pub async fn create(&self, kind: &str, request: &Value) -> Result<Value, Error> {
        let (path, _) = kind_paths(kind).expect("known kind");
        self.call(reqwest::Method::POST, path, Some(request)).await
    }

    /// `id` must already be URL-safe (the API's ids are letters, digits, _ and -).
    pub async fn get(&self, id: &str) -> Result<Value, Error> {
        self.call(reqwest::Method::GET, &format!("/v1/{id}"), None).await
    }
}
