//! cargo run -- quickstart <mail|files|calendars|contacts> <request.json>
//! cargo run -- serve
mod migrata;
mod webhook;

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Router,
};
use migrata::{is_terminal, kind_paths, Client};
use serde_json::Value;
use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["quickstart", kind, file] => quickstart(kind, file).await,
        ["serve"] => serve().await,
        _ => {
            eprintln!("Usage: cargo run -- quickstart <mail|files|calendars|contacts> <request.json>\n       cargo run -- serve");
            std::process::exit(2);
        }
    }
}

fn s(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

async fn quickstart(kind: &str, file: &str) -> Result<(), Box<dyn std::error::Error>> {
    if kind_paths(kind).is_none() {
        return Err(format!("unknown kind {kind}").into());
    }
    let request: Value = serde_json::from_str(&std::fs::read_to_string(file)?)?;
    let api = Client::from_env()?;

    // 1. Pre-flight. Wrong credentials are the most common reason a job fails.
    let check = api.validate(kind, &request).await?;
    for side in ["source", "destination"] {
        if let Some(r) = check.get(side).filter(|r| r.is_object()) {
            let ok = r.get("verified").and_then(Value::as_bool).unwrap_or(false);
            let state = if ok { "OK".to_string() } else { format!("FAILED ({})", s(r, "failureReason")) };
            println!("{side}: {state} {}", s(r, "message"));
        }
    }

    // 2. Create the job.
    let mut job = api.create(kind, &request).await?;
    println!("Created {} ({})", s(&job, "id"), s(&job, "status"));

    // 3. OAuth accounts must consent in a browser. Never send the API key on these links.
    if s(&job, "status") == "awaiting_authorization" {
        for side in ["source", "destination"] {
            let url = s(&job, &format!("{side}AuthorizationUrl"));
            if !url.is_empty() {
                println!("Open to authorize the {side}: {url}");
            }
        }
    }

    // 4. Poll (or use webhooks instead, see serve below).
    let secs: f64 = std::env::var("POLL_SECONDS").ok().and_then(|v| v.parse().ok()).unwrap_or(10.0);
    while !is_terminal(&s(&job, "status")) {
        tokio::time::sleep(Duration::from_secs_f64(secs)).await;
        job = api.get(&s(&job, "id")).await?;
        let total = job.get("totalMessages").and_then(Value::as_i64).unwrap_or(0);
        let progress = if total > 0 { format!(" {}/{}", job["messagesCopied"], total) } else { String::new() };
        println!("{} {}{}", now(), s(&job, "status"), progress);
    }
    if s(&job, "status") == "Completed" {
        println!("Done.");
    } else {
        println!("Ended: {} {}", s(&job, "status"), s(&job, "error"));
    }
    Ok(())
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

#[derive(Clone)]
struct AppState {
    api: Client,
    secret: Arc<String>,
    seen: Arc<Mutex<HashSet<String>>>, // use a database or cache in production
}

// axum server with:
//   POST /api/migrations       browser -> your server -> Migrata (the key stays here)
//   GET  /api/migrations/{id}  status for the browser
//   POST /webhooks/migrata     signed webhook receiver
// IMPORTANT: in a real app, authenticate your own user on the /api routes and
// check that they may start a migration. This example leaves that out.
async fn serve() -> Result<(), Box<dyn std::error::Error>> {
    let state = AppState {
        api: Client::from_env()?,
        secret: Arc::new(std::env::var("MIGRATA_WEBHOOK_SECRET").unwrap_or_default()),
        seen: Arc::new(Mutex::new(HashSet::new())),
    };
    let app = Router::new()
        .route("/api/migrations", post(create_migration))
        .route("/api/migrations/{id}", get(get_migration))
        .route("/webhooks/migrata", post(webhook))
        .with_state(state);
    let port = std::env::var("PORT").unwrap_or_else(|_| "3000".into());
    let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{port}")).await?;
    println!("Listening on http://127.0.0.1:{port}");
    axum::serve(listener, app).await?;
    Ok(())
}

fn json_response(status: u16, body: String) -> Response {
    let code = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
    (code, [("content-type", "application/json")], body).into_response()
}

async fn proxy(api: &Client, method: reqwest::Method, path: &str, body: Option<&Value>) -> Response {
    match api.raw(method, path, body).await {
        Ok((status, text)) => json_response(status, text),
        Err(e) => {
            eprintln!("{e}");
            json_response(502, r#"{"code":"upstream_error","message":"Could not reach the Migrata API."}"#.into())
        }
    }
}

async fn create_migration(State(st): State<AppState>, body: Bytes) -> Response {
    let input: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    let kind = input.get("kind").and_then(Value::as_str).and_then(kind_paths);
    match (kind, input.get("request").filter(|r| r.is_object())) {
        (Some((path, _)), Some(request)) => proxy(&st.api, reqwest::Method::POST, path, Some(request)).await,
        _ => json_response(400, r#"{"code":"invalid_body","message":"kind must be mail, files, calendars or contacts."}"#.into()),
    }
}

async fn get_migration(State(st): State<AppState>, Path(id): Path<String>) -> Response {
    let valid = !id.is_empty() && id.len() <= 100 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    if !valid {
        return json_response(400, r#"{"code":"invalid_id","message":"Bad id."}"#.into());
    }
    proxy(&st.api, reqwest::Method::GET, &format!("/v1/{id}"), None).await
}

async fn webhook(State(st): State<AppState>, headers: HeaderMap, body: Bytes) -> StatusCode {
    let h = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
    // Verify the raw bytes, before any JSON parsing.
    if !webhook::verify_signature(&body, h("X-MailMigrata-Timestamp"), h("X-MailMigrata-Signature"), &st.secret, now()) {
        return StatusCode::UNAUTHORIZED;
    }
    if let Some(delivery) = h("X-MailMigrata-Delivery") {
        if !st.seen.lock().unwrap().insert(delivery.to_string()) {
            return StatusCode::OK; // retries can repeat a delivery
        }
    }
    tokio::spawn(async move {
        // answer fast; work after
        if let Ok(event) = serde_json::from_slice::<Value>(&body) {
            let data = &event["data"];
            println!("{} for {}: {}", s(&event, "event"), s(data, "id"), s(data, "status"));
        }
    });
    StatusCode::OK
}
