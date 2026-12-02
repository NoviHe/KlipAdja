pub mod ai_face;
pub mod config;
pub mod db;
pub mod facetrack_worker;
pub mod highlights_worker;
pub mod ingest;
pub mod render;
pub mod routes;
pub mod tools_manager;
pub mod transcribe;

use config::{load_settings, AppPaths};
use db::Db;
use render::RenderQueue;
use routes::{build_router, AppState};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::{broadcast, RwLock};
use tokio::task::JoinHandle;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

pub async fn start_server(port: u16) -> anyhow::Result<(SocketAddr, JoinHandle<anyhow::Result<()>>)> {
    let paths = AppPaths::discover()?;
    let settings = load_settings(&paths.settings_path);
    let db = Db::open(&paths.db_path)?;
    let _ = db.recover_interrupted_jobs();
    let (ws_tx, _) = broadcast::channel(256);
    let settings_lock = Arc::new(RwLock::new(settings));
    let render_queue = RenderQueue::spawn(
        paths.clone(),
        db.clone(),
        settings_lock.clone(),
        ws_tx.clone(),
    );

    let state = AppState {
        paths: paths.clone(),
        db,
        settings: settings_lock,
        ws_tx,
        render_queue,
        tool_downloads: Arc::new(RwLock::new(HashMap::new())),
    };

    let mut app = build_router(state);
    let dist_dir = paths.root_dir.join("frontend").join("dist");
    let index_html = dist_dir.join("index.html");
    if index_html.is_file() {
        let static_svc = ServeDir::new(&dist_dir).fallback(ServeFile::new(index_html));
        app = app.fallback_service(static_svc);
    }

    let app = app.layer(CorsLayer::permissive());
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    let bound = listener.local_addr()?;

    tracing::info!(
        "KlipAdja server listening on http://{bound} (root: {})",
        paths.root_dir.display()
    );

    let handle = tokio::spawn(async move {
        axum::serve(listener, app).await?;
        Ok(())
    });

    Ok((bound, handle))
}

pub async fn run_standalone() -> anyhow::Result<()> {
    let port: u16 = std::env::var("KLIPADJA_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8787);
    let (_addr, handle) = start_server(port).await?;
    handle.await??;
    Ok(())
}
