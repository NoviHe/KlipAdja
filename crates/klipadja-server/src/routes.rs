use crate::config::{probe_system, save_settings, AppPaths};
use crate::db::{ClipPatch, Db};
use crate::facetrack_worker::{
    analyze_clip_speaker, detect_project_facecam, AnalyzeSpeakerRequest, DetectFacecamRequest,
};
use crate::highlights_worker::{
    build_anthropic_messages_url, extract_anthropic_text, run_highlight_discovery,
};
use crate::ingest::{run_local_ingest, run_youtube_ingest};
use crate::render::{RenderQueue, RenderTask};
use crate::tools_manager::{
    check_tools_updates, is_supported_tool_id, start_tool_install, InstallToolRequest,
    ToolDownloadProgress,
};
use crate::transcribe::{run_transcription, TranscribeRequest};
use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Multipart, Path as AxumPath, Request, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post};
use axum::{Json, Router};
use chrono::Utc;
use klipadja_core::models::{
    AppSettings, CaptionConfig, CaptionPreset, Clip, HighlightOptions, Job, JobEvent, LayoutConfig,
    LayoutPreset, Project, Transcript,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::io::AsyncWriteExt;
use tokio::sync::{broadcast, RwLock};
use tower::ServiceExt;
use tower_http::services::ServeFile;
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub paths: AppPaths,
    pub db: Db,
    pub settings: Arc<RwLock<AppSettings>>,
    pub ws_tx: broadcast::Sender<JobEvent>,
    pub render_queue: RenderQueue,
    pub tool_downloads: Arc<RwLock<HashMap<String, ToolDownloadProgress>>>,
}

#[derive(Debug, Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub version: &'static str,
}

#[derive(Debug, Deserialize)]
pub struct CreateProjectRequest {
    pub source_type: String,
    pub source_url: Option<String>,
    pub local_path: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CreateProjectResponse {
    pub project: Project,
    pub job: Job,
}

#[derive(Debug, Serialize)]
pub struct ProjectDetailResponse {
    pub project: Project,
    pub clips: Vec<Clip>,
}

#[derive(Debug, Deserialize)]
pub struct CreateClipRequest {
    pub title: Option<String>,
    pub description: Option<String>,
    pub start_sec: f64,
    pub end_sec: f64,
}

#[derive(Debug, Deserialize)]
pub struct UpdateClipRequest {
    pub title: Option<String>,
    pub description: Option<String>,
    pub start_sec: Option<f64>,
    pub end_sec: Option<f64>,
    pub layout_config: Option<LayoutConfig>,
    pub caption_config: Option<CaptionConfig>,
    pub words_override_json: Option<Option<String>>,
}

#[derive(Debug, Deserialize)]
pub struct ApplyLayoutRequest {
    pub clip_ids: Option<Vec<String>>,
    pub layout_config: Option<LayoutConfig>,
    pub caption_config: Option<CaptionConfig>,
}

#[derive(Debug, Serialize)]
pub struct ApplyLayoutResponse {
    pub updated: usize,
}

#[derive(Debug, Deserialize)]
pub struct CreateLayoutPresetRequest {
    pub name: String,
    pub layout_config: LayoutConfig,
}

#[derive(Debug, Deserialize)]
pub struct CreateCaptionPresetRequest {
    pub name: String,
    pub caption_config: CaptionConfig,
}

#[derive(Debug, Serialize)]
pub struct JobStartedResponse {
    pub job: Job,
}

#[derive(Debug, Deserialize)]
pub struct RenderEnqueueRequest {
    pub project_id: String,
    pub clip_ids: Option<Vec<String>>,
}

#[derive(Debug, Serialize)]
pub struct RenderEnqueueResponse {
    pub jobs: Vec<Job>,
}

#[derive(Debug, Serialize)]
pub struct CancelJobResponse {
    pub cancelled: bool,
}

#[derive(Debug, Deserialize)]
pub struct BulkDeleteClipsRequest {
    pub clip_ids: Option<Vec<String>>,
}

#[derive(Debug, Serialize)]
pub struct BulkDeleteClipsResponse {
    pub deleted: usize,
}

#[derive(Debug, Default, Deserialize)]
pub struct ClearJobsRequest {
    pub job_type: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ClearJobsResponse {
    pub deleted: usize,
    pub jobs: Vec<Job>,
}

#[derive(Debug, Deserialize)]
pub struct TestLlmRequest {
    pub llm_provider: String,
    pub llm_base_url: String,
    pub llm_model: String,
    pub llm_api_key: String,
}

#[derive(Debug, Serialize)]
pub struct TestLlmResponse {
    pub ok: bool,
    pub status_code: Option<u16>,
    pub latency_ms: u128,
    pub reply_preview: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ErrorBody {
    pub error: String,
}

fn json_err(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(ErrorBody { error: msg.into() })).into_response()
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/system/probe", get(system_probe))
        .route("/api/system/pick-video", post(pick_local_video))
        .route("/api/system/pick-file", post(pick_file))
        .route("/api/system/open-folder", post(open_folder))
        .route("/api/system/tools/check-updates", get(check_tool_updates_route))
        .route("/api/system/tools/install", post(install_tool_route))
        .route("/api/system/tools/downloads", get(list_tool_downloads_route))
        .route("/api/settings", get(get_settings).put(update_settings))
        .route("/api/settings/test-llm", post(test_llm_connection))
        .route(
            "/api/settings/watermark-upload",
            post(upload_watermark_image).layer(DefaultBodyLimit::max(16 * 1024 * 1024)),
        )
        .route("/api/settings/watermark-image", get(get_watermark_image))
        .route("/api/projects", get(list_projects).post(create_project))
        .route(
            "/api/projects/upload",
            post(upload_project_file).layer(DefaultBodyLimit::disable()),
        )
        .route(
            "/api/projects/{id}",
            get(get_project).delete(delete_project),
        )
        .route("/api/projects/{id}/media", get(stream_project_media))
        .route("/api/projects/{id}/transcribe", post(start_transcribe))
        .route(
            "/api/projects/{id}/transcript",
            get(get_transcript).put(save_transcript),
        )
        .route("/api/projects/{id}/highlights", post(start_highlights))
        .route(
            "/api/projects/{id}/detect-facecam",
            post(detect_facecam),
        )
        .route(
            "/api/projects/{id}/clips",
            get(list_clips).post(create_clip),
        )
        .route(
            "/api/projects/{id}/clips/apply-layout",
            post(apply_layout_bulk),
        )
        .route(
            "/api/projects/{id}/clips/delete-bulk",
            post(delete_clips_bulk_route),
        )
        .route("/api/clips/{clip_id}", patch(update_clip).delete(delete_clip))
        .route(
            "/api/clips/{clip_id}/analyze-speaker",
            post(analyze_speaker_route),
        )
        .route(
            "/api/presets/layouts",
            get(list_layout_presets).post(create_layout_preset),
        )
        .route("/api/presets/layouts/{id}", delete(delete_layout_preset))
        .route(
            "/api/presets/captions",
            get(list_caption_presets).post(create_caption_preset),
        )
        .route("/api/presets/captions/{id}", delete(delete_caption_preset))
        .route("/api/render/enqueue", post(enqueue_render))
        .route("/api/jobs/{job_id}/cancel", post(cancel_job))
        .route("/api/clips/{clip_id}/render-file", get(stream_rendered_clip))
        .route("/api/jobs", get(list_jobs))
        .route("/api/jobs/clear", post(clear_jobs_route))
        .route("/ws/jobs", get(ws_jobs))
        .with_state(state)
}

async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
    })
}

async fn system_probe(State(state): State<AppState>) -> Json<klipadja_core::models::SystemProbe> {
    let settings = state.settings.read().await.clone();
    let paths = state.paths.clone();
    let probe = tokio::task::spawn_blocking(move || probe_system(&paths, &settings))
        .await
        .expect("probe task panicked");
    Json(probe)
}

async fn get_settings(State(state): State<AppState>) -> Json<AppSettings> {
    Json(state.settings.read().await.clone())
}

async fn update_settings(
    State(state): State<AppState>,
    Json(next): Json<AppSettings>,
) -> Response {
    if let Err(err) = save_settings(&state.paths.settings_path, &next) {
        return json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to save settings: {err}"),
        );
    }
    *state.settings.write().await = next.clone();
    Json(next).into_response()
}

async fn list_projects(State(state): State<AppState>) -> Response {
    match state.db.list_projects() {
        Ok(list) => Json(list).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn create_project(
    State(state): State<AppState>,
    Json(req): Json<CreateProjectRequest>,
) -> Response {
    let source_type = req.source_type.trim().to_lowercase();
    if source_type != "local" && source_type != "youtube" {
        return json_err(
            StatusCode::BAD_REQUEST,
            "source_type must be 'local' or 'youtube'",
        );
    }

    let now = Utc::now().to_rfc3339();
    let project_id = Uuid::new_v4().to_string();
    let job_id = Uuid::new_v4().to_string();

    let (title, source_url, media_path, custom_title) = if source_type == "local" {
        let Some(raw_path) = req.local_path.as_deref().map(str::trim).filter(|s| !s.is_empty())
        else {
            return json_err(
                StatusCode::BAD_REQUEST,
                "local_path is required when source_type is 'local'",
            );
        };
        let pb = PathBuf::from(raw_path);
        if !pb.is_file() {
            return json_err(
                StatusCode::BAD_REQUEST,
                format!("Local file does not exist: {}", pb.display()),
            );
        }
        let default_title = pb
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Local Video")
            .to_string();
        let chosen_title = req
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or(default_title);
        (chosen_title, None, raw_path.to_string(), None)
    } else {
        let Some(url) = req
            .source_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return json_err(
                StatusCode::BAD_REQUEST,
                "source_url is required when source_type is 'youtube'",
            );
        };
        let custom = req
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let title = custom
            .clone()
            .unwrap_or_else(|| "YouTube Video (Ingesting...)".to_string());
        (title, Some(url.to_string()), String::new(), custom)
    };

    let project = Project {
        id: project_id.clone(),
        title,
        source_type: source_type.clone(),
        source_url: source_url.clone(),
        media_path: media_path.clone(),
        width: 0,
        height: 0,
        fps: 0.0,
        duration_sec: 0.0,
        heatmap_json: None,
        transcript_path: None,
        status: "ingesting".to_string(),
        created_at: now.clone(),
    };

    let job = Job {
        id: job_id.clone(),
        project_id: project_id.clone(),
        clip_id: None,
        job_type: "ingest".to_string(),
        status: "queued".to_string(),
        progress: 0.0,
        message: Some("Queued for ingest".to_string()),
        error: None,
        created_at: now.clone(),
        updated_at: now,
    };

    if let Err(err) = state.db.insert_project(&project) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }
    if let Err(err) = state.db.insert_job(&job) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }

    let _ = state.ws_tx.send(JobEvent {
        job_id: job.id.clone(),
        project_id: project.id.clone(),
        clip_id: None,
        job_type: "ingest".to_string(),
        status: "queued".to_string(),
        progress: 0.0,
        message: job.message.clone(),
        error: None,
    });

    let bg_state = state.clone();
    if source_type == "local" {
        let local_pb = PathBuf::from(media_path);
        tokio::spawn(async move {
            run_local_ingest(bg_state, project_id, job_id, local_pb).await;
        });
    } else {
        let url = source_url.expect("validated url");
        tokio::spawn(async move {
            run_youtube_ingest(bg_state, project_id, job_id, url, custom_title).await;
        });
    }

    (StatusCode::ACCEPTED, Json(CreateProjectResponse { project, job })).into_response()
}

async fn upload_project_file(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Response {
    let project_id = Uuid::new_v4().to_string();
    let project_dir = state.paths.projects_dir.join(&project_id);
    if let Err(err) = tokio::fs::create_dir_all(&project_dir).await {
        return json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to create project directory: {err}"),
        );
    }

    let mut title_field: Option<String> = None;
    let mut saved_path: Option<PathBuf> = None;
    let mut orig_filename: Option<String> = None;

    loop {
        let field_res = multipart.next_field().await;
        let field = match field_res {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(err) => {
                let _ = tokio::fs::remove_dir_all(&project_dir).await;
                return json_err(
                    StatusCode::BAD_REQUEST,
                    format!("Invalid multipart upload: {err}"),
                );
            }
        };

        let name = field.name().unwrap_or("").to_string();
        if name == "title" {
            if let Ok(text) = field.text().await {
                let trimmed = text.trim();
                if !trimmed.is_empty() {
                    title_field = Some(trimmed.to_string());
                }
            }
        } else if name == "file" {
            let fname = field.file_name().unwrap_or("video.mp4").to_string();
            orig_filename = Some(fname.clone());
            let ext = PathBuf::from(&fname)
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .filter(|s| matches!(s.as_str(), "mp4" | "mkv" | "mov" | "webm" | "avi" | "m4v"))
                .unwrap_or_else(|| "mp4".to_string());
            let dest = project_dir.join(format!("source.{ext}"));
            let mut file = match tokio::fs::File::create(&dest).await {
                Ok(f) => f,
                Err(err) => {
                    let _ = tokio::fs::remove_dir_all(&project_dir).await;
                    return json_err(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        format!("Failed to create upload file: {err}"),
                    );
                }
            };

            let mut field_stream = field;
            loop {
                match field_stream.chunk().await {
                    Ok(Some(chunk)) => {
                        if let Err(err) = file.write_all(&chunk).await {
                            let _ = tokio::fs::remove_dir_all(&project_dir).await;
                            return json_err(
                                StatusCode::INTERNAL_SERVER_ERROR,
                                format!("Failed writing uploaded video: {err}"),
                            );
                        }
                    }
                    Ok(None) => break,
                    Err(err) => {
                        let _ = tokio::fs::remove_dir_all(&project_dir).await;
                        return json_err(
                            StatusCode::BAD_REQUEST,
                            format!("Upload stream interrupted: {err}"),
                        );
                    }
                }
            }
            if let Err(err) = file.flush().await {
                let _ = tokio::fs::remove_dir_all(&project_dir).await;
                return json_err(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("Failed flushing uploaded video: {err}"),
                );
            }
            saved_path = Some(dest);
        }
    }

    let Some(local_pb) = saved_path else {
        let _ = tokio::fs::remove_dir_all(&project_dir).await;
        return json_err(StatusCode::BAD_REQUEST, "Missing 'file' field in upload");
    };

    let default_title = orig_filename
        .as_deref()
        .and_then(|f| PathBuf::from(f).file_stem().map(|s| s.to_string_lossy().into_owned()))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Uploaded Video".to_string());
    let title = title_field.unwrap_or(default_title);
    let media_path = local_pb.to_string_lossy().into_owned();

    let now = Utc::now().to_rfc3339();
    let job_id = Uuid::new_v4().to_string();
    let project = Project {
        id: project_id.clone(),
        title,
        source_type: "local".to_string(),
        source_url: None,
        media_path,
        width: 0,
        height: 0,
        fps: 0.0,
        duration_sec: 0.0,
        heatmap_json: None,
        transcript_path: None,
        status: "ingesting".to_string(),
        created_at: now.clone(),
    };
    let job = Job {
        id: job_id.clone(),
        project_id: project_id.clone(),
        clip_id: None,
        job_type: "ingest".to_string(),
        status: "queued".to_string(),
        progress: 0.0,
        message: Some("Video uploaded, probing metadata".to_string()),
        error: None,
        created_at: now.clone(),
        updated_at: now,
    };

    if let Err(err) = state.db.insert_project(&project) {
        let _ = tokio::fs::remove_dir_all(&project_dir).await;
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }
    if let Err(err) = state.db.insert_job(&job) {
        let _ = state.db.delete_project(&project_id);
        let _ = tokio::fs::remove_dir_all(&project_dir).await;
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }

    let bg_state = state.clone();
    tokio::spawn(async move {
        run_local_ingest(bg_state, project_id, job_id, local_pb).await;
    });

    (StatusCode::ACCEPTED, Json(CreateProjectResponse { project, job })).into_response()
}

async fn get_project(State(state): State<AppState>, AxumPath(id): AxumPath<String>) -> Response {
    let project = match state.db.get_project(&id) {
        Ok(Some(p)) => p,
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };
    let clips = match state.db.list_clips(&id) {
        Ok(c) => c,
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };
    Json(ProjectDetailResponse { project, clips }).into_response()
}

async fn delete_project(State(state): State<AppState>, AxumPath(id): AxumPath<String>) -> Response {
    let deleted = match state.db.delete_project(&id) {
        Ok(d) => d,
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };
    if !deleted {
        return json_err(StatusCode::NOT_FOUND, "Project not found");
    }
    let project_dir = state.paths.projects_dir.join(&id);
    if project_dir.is_dir() {
        let _ = std::fs::remove_dir_all(&project_dir);
    }
    StatusCode::NO_CONTENT.into_response()
}

async fn stream_project_media(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    req: Request<Body>,
) -> Response {
    let project = match state.db.get_project(&id) {
        Ok(Some(p)) => p,
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };

    if project.media_path.trim().is_empty() {
        return json_err(
            StatusCode::CONFLICT,
            "Project media is not ready yet",
        );
    }

    let media_path = PathBuf::from(&project.media_path);
    if !media_path.is_file() {
        return json_err(
            StatusCode::NOT_FOUND,
            format!("Media file missing on disk: {}", media_path.display()),
        );
    }

    match ServeFile::new(&media_path).oneshot(req).await {
        Ok(resp) => resp.into_response(),
        Err(infallible) => match infallible {},
    }
}

async fn list_jobs(State(state): State<AppState>) -> Response {
    match state.db.list_jobs(200) {
        Ok(jobs) => Json(jobs).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn start_transcribe(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<TranscribeRequest>,
) -> Response {
    match state.db.get_project(&id) {
        Ok(Some(_)) => {}
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }

    match state.db.find_active_project_job(&id, "transcribe") {
        Ok(Some(existing)) => {
            return (StatusCode::ACCEPTED, Json(JobStartedResponse { job: existing })).into_response();
        }
        Ok(None) => {}
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }

    let now = Utc::now().to_rfc3339();
    let job_id = Uuid::new_v4().to_string();
    let job = Job {
        id: job_id.clone(),
        project_id: id.clone(),
        clip_id: None,
        job_type: "transcribe".to_string(),
        status: "queued".to_string(),
        progress: 0.0,
        message: Some("Queued for Whisper transcription".to_string()),
        error: None,
        created_at: now.clone(),
        updated_at: now,
    };

    if let Err(err) = state.db.insert_job(&job) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }

    let bg = state.clone();
    tokio::spawn(async move {
        run_transcription(bg, id, job_id, req).await;
    });

    (StatusCode::ACCEPTED, Json(JobStartedResponse { job })).into_response()
}

async fn get_transcript(State(state): State<AppState>, AxumPath(id): AxumPath<String>) -> Response {
    let project = match state.db.get_project(&id) {
        Ok(Some(p)) => p,
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };

    let path = project
        .transcript_path
        .as_deref()
        .map(PathBuf::from)
        .unwrap_or_else(|| state.paths.projects_dir.join(&id).join("transcript.json"));

    let Ok(raw) = std::fs::read_to_string(&path) else {
        return json_err(StatusCode::NOT_FOUND, "Transcript not found");
    };
    match serde_json::from_str::<Transcript>(&raw) {
        Ok(t) => Json(t).into_response(),
        Err(err) => json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Invalid transcript JSON: {err}"),
        ),
    }
}

async fn save_transcript(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    Json(transcript): Json<Transcript>,
) -> Response {
    match state.db.get_project(&id) {
        Ok(Some(_)) => {}
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }

    let project_dir = state.paths.projects_dir.join(&id);
    if let Err(err) = std::fs::create_dir_all(&project_dir) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }
    let transcript_path = project_dir.join("transcript.json");
    let pretty = match serde_json::to_string_pretty(&transcript) {
        Ok(s) => s,
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };
    if let Err(err) = std::fs::write(&transcript_path, pretty) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }
    let path_str = transcript_path.to_string_lossy().into_owned();
    if let Err(err) = state.db.update_project_transcript_path(&id, &path_str) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }
    Json(transcript).into_response()
}

async fn start_highlights(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    Json(opts): Json<HighlightOptions>,
) -> Response {
    match state.db.get_project(&id) {
        Ok(Some(_)) => {}
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }

    match state.db.find_active_project_job(&id, "highlights") {
        Ok(Some(existing)) => {
            return (StatusCode::ACCEPTED, Json(JobStartedResponse { job: existing })).into_response();
        }
        Ok(None) => {}
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }

    let now = Utc::now().to_rfc3339();
    let job_id = Uuid::new_v4().to_string();
    let job = Job {
        id: job_id.clone(),
        project_id: id.clone(),
        clip_id: None,
        job_type: "highlights".to_string(),
        status: "queued".to_string(),
        progress: 0.0,
        message: Some("Queued for highlight discovery".to_string()),
        error: None,
        created_at: now.clone(),
        updated_at: now,
    };

    if let Err(err) = state.db.insert_job(&job) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }

    let bg = state.clone();
    tokio::spawn(async move {
        run_highlight_discovery(bg, id, job_id, opts).await;
    });

    (StatusCode::ACCEPTED, Json(JobStartedResponse { job })).into_response()
}

async fn list_clips(State(state): State<AppState>, AxumPath(id): AxumPath<String>) -> Response {
    match state.db.list_clips(&id) {
        Ok(clips) => Json(clips).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn create_clip(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<CreateClipRequest>,
) -> Response {
    match state.db.get_project(&id) {
        Ok(Some(_)) => {}
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }

    if !req.start_sec.is_finite() || !req.end_sec.is_finite() || req.end_sec <= req.start_sec {
        return json_err(
            StatusCode::BAD_REQUEST,
            "end_sec must be finite and greater than start_sec",
        );
    }

    let order_index = state.db.next_clip_order_index(&id).unwrap_or(0);
    let title = req
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| format!("Manual Clip #{}", order_index + 1));

    let default_wm = state.settings.read().await.default_watermark.clone();
    let mut layout_cfg = LayoutConfig::default();
    layout_cfg.watermark = default_wm;

    let clip = Clip {
        id: Uuid::new_v4().to_string(),
        project_id: id,
        order_index,
        title,
        description: req
            .description
            .map(|d| d.trim().to_string())
            .filter(|s| !s.is_empty()),
        start_sec: req.start_sec.max(0.0),
        end_sec: req.end_sec,
        hook_score: None,
        reason: Some("Manual selection".to_string()),
        source: "manual".to_string(),
        layout_config: layout_cfg,
        caption_config: CaptionConfig::default(),
        words_override_json: None,
        render_status: "idle".to_string(),
        render_path: None,
        created_at: Utc::now().to_rfc3339(),
    };

    if let Err(err) = state.db.insert_clip(&clip) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }

    (StatusCode::CREATED, Json(clip)).into_response()
}

async fn update_clip(
    State(state): State<AppState>,
    AxumPath(clip_id): AxumPath<String>,
    Json(req): Json<UpdateClipRequest>,
) -> Response {
    let patch = ClipPatch {
        title: req.title,
        description: req.description,
        start_sec: req.start_sec,
        end_sec: req.end_sec,
        layout_config: req.layout_config,
        caption_config: req.caption_config,
        words_override_json: req.words_override_json,
    };
    match state.db.update_clip(&clip_id, &patch) {
        Ok(Some(c)) => Json(c).into_response(),
        Ok(None) => json_err(StatusCode::NOT_FOUND, "Clip not found"),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn delete_clip(
    State(state): State<AppState>,
    AxumPath(clip_id): AxumPath<String>,
) -> Response {
    match state.db.delete_clip(&clip_id) {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => json_err(StatusCode::NOT_FOUND, "Clip not found"),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

fn format_reqwest_error(err: &reqwest::Error) -> String {
    use std::error::Error;
    let mut parts = vec![err.to_string()];
    let mut cur: Option<&(dyn Error + 'static)> = err.source();
    while let Some(src) = cur {
        let msg = src.to_string();
        if parts.last().map(String::as_str) != Some(msg.as_str()) {
            parts.push(msg);
        }
        cur = src.source();
    }
    let joined = parts.join(": ");
    if err.is_timeout() {
        format!("Request timed out after 90s ({joined})")
    } else {
        joined
    }
}

async fn apply_layout_bulk(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<ApplyLayoutRequest>,
) -> Response {
    match state.db.bulk_apply_layout(
        &id,
        req.clip_ids.as_deref(),
        req.layout_config.as_ref(),
        req.caption_config.as_ref(),
    ) {
        Ok(updated) => Json(ApplyLayoutResponse { updated }).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn delete_clips_bulk_route(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    Json(req): Json<BulkDeleteClipsRequest>,
) -> Response {
    match state.db.delete_clips_bulk(&id, req.clip_ids.as_deref()) {
        Ok((deleted, render_paths)) => {
            for raw in render_paths {
                let p = PathBuf::from(&raw);
                if p.is_file() {
                    let _ = std::fs::remove_file(p);
                }
            }
            Json(BulkDeleteClipsResponse { deleted }).into_response()
        }
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn clear_jobs_route(
    State(state): State<AppState>,
    body: Option<Json<ClearJobsRequest>>,
) -> Response {
    let req = body.map(|b| b.0).unwrap_or_default();
    match state.db.clear_finished_jobs(req.job_type.as_deref()) {
        Ok(deleted) => match state.db.list_jobs(200) {
            Ok(jobs) => Json(ClearJobsResponse { deleted, jobs }).into_response(),
            Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
        },
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn test_llm_connection(Json(req): Json<TestLlmRequest>) -> Response {
    let provider = req.llm_provider.trim().to_ascii_lowercase();
    if provider == "heuristic" {
        return Json(TestLlmResponse {
            ok: true,
            status_code: None,
            latency_ms: 0,
            reply_preview: Some("Offline heuristic mode requires no API connection".to_string()),
            error: None,
        })
        .into_response();
    }

    let is_anthropic = provider == "anthropic";
    let base_url = {
        let trimmed = req.llm_base_url.trim().trim_end_matches('/');
        if trimmed.is_empty() && is_anthropic {
            "https://api.anthropic.com/v1"
        } else {
            trimmed
        }
    };
    let model = req.llm_model.trim();
    if base_url.is_empty() {
        return Json(TestLlmResponse {
            ok: false,
            status_code: None,
            latency_ms: 0,
            reply_preview: None,
            error: Some("LLM Base URL is required".to_string()),
        })
        .into_response();
    }
    if model.is_empty() {
        return Json(TestLlmResponse {
            ok: false,
            status_code: None,
            latency_ms: 0,
            reply_preview: None,
            error: Some("LLM Model is required".to_string()),
        })
        .into_response();
    }

    let client = match reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .timeout(std::time::Duration::from_secs(90))
        .build()
    {
        Ok(c) => c,
        Err(err) => {
            return Json(TestLlmResponse {
                ok: false,
                status_code: None,
                latency_ms: 0,
                reply_preview: None,
                error: Some(format!("HTTP client init failed: {err}")),
            })
            .into_response();
        }
    };

    let mut builder = if is_anthropic {
        let url = build_anthropic_messages_url(base_url);
        let payload = serde_json::json!({
            "model": model,
            "max_tokens": 128,
            "temperature": 0.0,
            "messages": [
                { "role": "user", "content": "Reply with OK" }
            ]
        });
        let mut r = client
            .post(url)
            .header("anthropic-version", "2023-06-01")
            .json(&payload);
        if !req.llm_api_key.trim().is_empty() {
            r = r.header("x-api-key", req.llm_api_key.trim());
        }
        r
    } else {
        let url = format!("{base_url}/chat/completions");
        let mut payload = serde_json::json!({
            "model": model,
            "max_tokens": 256,
            "temperature": 0.0,
            "messages": [
                { "role": "user", "content": "Reply with OK" }
            ]
        });
        if base_url.to_ascii_lowercase().contains("generativelanguage.googleapis.com")
            || model.to_ascii_lowercase().starts_with("gemini-")
        {
            payload["reasoning_effort"] = serde_json::json!("low");
        }

        let mut r = client.post(url).json(&payload);
        if !req.llm_api_key.trim().is_empty() {
            r = r.bearer_auth(req.llm_api_key.trim());
        }
        r
    };

    let _ = &mut builder;
    let started = std::time::Instant::now();
    match builder.send().await {
        Ok(resp) => {
            let latency_ms = started.elapsed().as_millis();
            let status = resp.status();
            let code = status.as_u16();
            let raw_body = resp.text().await.unwrap_or_default();
            if status.is_success() {
                let preview = serde_json::from_str::<serde_json::Value>(&raw_body)
                    .ok()
                    .and_then(|v| {
                        if is_anthropic {
                            extract_anthropic_text(&v)
                                .map(|s| s.trim().chars().take(120).collect::<String>())
                        } else {
                            let msg = &v["choices"][0]["message"];
                            msg["content"]
                                .as_str()
                                .or_else(|| msg["reasoning_content"].as_str())
                                .map(|s| s.trim().chars().take(120).collect::<String>())
                        }
                    })
                    .filter(|s| !s.is_empty())
                    .or_else(|| Some("Connected (HTTP 200)".to_string()));
                Json(TestLlmResponse {
                    ok: true,
                    status_code: Some(code),
                    latency_ms,
                    reply_preview: preview,
                    error: None,
                })
                .into_response()
            } else {
                let snippet: String = raw_body.trim().chars().take(240).collect();
                let msg = if snippet.is_empty() {
                    format!("HTTP {code}")
                } else {
                    format!("HTTP {code}: {snippet}")
                };
                Json(TestLlmResponse {
                    ok: false,
                    status_code: Some(code),
                    latency_ms,
                    reply_preview: None,
                    error: Some(msg),
                })
                .into_response()
            }
        }
        Err(err) => {
            let latency_ms = started.elapsed().as_millis();
            Json(TestLlmResponse {
                ok: false,
                status_code: None,
                latency_ms,
                reply_preview: None,
                error: Some(format_reqwest_error(&err)),
            })
            .into_response()
        }
    }
}

async fn list_layout_presets(State(state): State<AppState>) -> Response {
    match state.db.list_layout_presets() {
        Ok(list) => Json(list).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn create_layout_preset(
    State(state): State<AppState>,
    Json(req): Json<CreateLayoutPresetRequest>,
) -> Response {
    let name = req.name.trim();
    if name.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "Preset name cannot be empty");
    }
    let preset = LayoutPreset {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        layout_config: req.layout_config,
        created_at: Utc::now().to_rfc3339(),
    };
    if let Err(err) = state.db.insert_layout_preset(&preset) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }
    (StatusCode::CREATED, Json(preset)).into_response()
}

async fn delete_layout_preset(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.db.delete_layout_preset(&id) {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => json_err(StatusCode::NOT_FOUND, "Layout preset not found"),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn list_caption_presets(State(state): State<AppState>) -> Response {
    match state.db.list_caption_presets() {
        Ok(list) => Json(list).into_response(),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn create_caption_preset(
    State(state): State<AppState>,
    Json(req): Json<CreateCaptionPresetRequest>,
) -> Response {
    let name = req.name.trim();
    if name.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "Preset name cannot be empty");
    }
    let preset = CaptionPreset {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        caption_config: req.caption_config,
        created_at: Utc::now().to_rfc3339(),
    };
    if let Err(err) = state.db.insert_caption_preset(&preset) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }
    (StatusCode::CREATED, Json(preset)).into_response()
}

async fn delete_caption_preset(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.db.delete_caption_preset(&id) {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => json_err(StatusCode::NOT_FOUND, "Caption preset not found"),
        Err(err) => json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn enqueue_render(
    State(state): State<AppState>,
    Json(req): Json<RenderEnqueueRequest>,
) -> Response {
    match state.db.get_project(&req.project_id) {
        Ok(Some(_)) => {}
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }

    let all_clips = match state.db.list_clips(&req.project_id) {
        Ok(c) => c,
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };

    let target_clips: Vec<Clip> = match req.clip_ids {
        Some(ref ids) if !ids.is_empty() => all_clips
            .into_iter()
            .filter(|c| ids.contains(&c.id))
            .collect(),
        _ => all_clips,
    };

    if target_clips.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "No clips selected to render");
    }

    let now = Utc::now().to_rfc3339();
    let mut jobs = Vec::with_capacity(target_clips.len());

    for clip in target_clips {
        match state.db.find_active_clip_render_job(&req.project_id, &clip.id) {
            Ok(Some(existing)) => {
                jobs.push(existing);
                continue;
            }
            Ok(None) => {}
            Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
        }

        let job_id = Uuid::new_v4().to_string();
        let job = Job {
            id: job_id.clone(),
            project_id: req.project_id.clone(),
            clip_id: Some(clip.id.clone()),
            job_type: "render".to_string(),
            status: "queued".to_string(),
            progress: 0.0,
            message: Some(format!("Queued '{}'", clip.title)),
            error: None,
            created_at: now.clone(),
            updated_at: now.clone(),
        };
        if let Err(err) = state.db.insert_job(&job) {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
        }
        let _ = state.db.update_clip_render_state(&clip.id, "queued", None);
        let _ = state.ws_tx.send(JobEvent {
            job_id: job.id.clone(),
            project_id: job.project_id.clone(),
            clip_id: job.clip_id.clone(),
            job_type: "render".to_string(),
            status: "queued".to_string(),
            progress: 0.0,
            message: job.message.clone(),
            error: None,
        });
        state.render_queue.enqueue(RenderTask {
            job_id,
            project_id: req.project_id.clone(),
            clip_id: clip.id,
        });
        jobs.push(job);
    }

    (StatusCode::ACCEPTED, Json(RenderEnqueueResponse { jobs })).into_response()
}

async fn cancel_job(
    State(state): State<AppState>,
    AxumPath(job_id): AxumPath<String>,
) -> Response {
    let job = match state.db.get_job(&job_id) {
        Ok(Some(j)) => j,
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Job not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };

    state.render_queue.cancel(&job_id);
    if job.status == "queued" || job.status == "running" {
        let now = Utc::now().to_rfc3339();
        let _ = state
            .db
            .update_job(&job_id, "cancelled", job.progress, Some("Cancelled"), None, &now);
        if let Some(ref cid) = job.clip_id {
            let _ = state.db.update_clip_render_state(cid, "idle", None);
        }
        let _ = state.ws_tx.send(JobEvent {
            job_id,
            project_id: job.project_id,
            clip_id: job.clip_id,
            job_type: job.job_type,
            status: "cancelled".to_string(),
            progress: 0.0,
            message: Some("Cancelled".to_string()),
            error: None,
        });
    }
    Json(CancelJobResponse { cancelled: true }).into_response()
}

async fn stream_rendered_clip(
    State(state): State<AppState>,
    AxumPath(clip_id): AxumPath<String>,
    req: Request<Body>,
) -> Response {
    let clip = match state.db.get_clip(&clip_id) {
        Ok(Some(c)) => c,
        Ok(None) => return json_err(StatusCode::NOT_FOUND, "Clip not found"),
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };

    let Some(raw_path) = clip.render_path.as_deref() else {
        return json_err(StatusCode::NOT_FOUND, "Clip has not been rendered yet");
    };
    let pb = PathBuf::from(raw_path);
    if !pb.is_file() {
        return json_err(StatusCode::NOT_FOUND, "Rendered file missing on disk");
    }

    match ServeFile::new(&pb).oneshot(req).await {
        Ok(resp) => {
            let mut resp = resp.into_response();
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("no-store, no-cache, must-revalidate"),
            );
            resp
        }
        Err(infallible) => match infallible {},
    }
}

async fn detect_facecam(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    body: Option<Json<DetectFacecamRequest>>,
) -> Response {
    let req = body.map(|b| b.0).unwrap_or_default();
    match detect_project_facecam(&state, &id, req).await {
        Ok(res) => Json(res).into_response(),
        Err((status, msg)) => json_err(status, msg),
    }
}

async fn analyze_speaker_route(
    State(state): State<AppState>,
    AxumPath(clip_id): AxumPath<String>,
    body: Option<Json<AnalyzeSpeakerRequest>>,
) -> Response {
    let req = body.map(|b| b.0).unwrap_or_default();
    match analyze_clip_speaker(&state, &clip_id, req).await {
        Ok(res) => Json(res).into_response(),
        Err((status, msg)) => json_err(status, msg),
    }
}

#[derive(Debug, Serialize)]
struct WatermarkUploadResponse {
    image_path: String,
    settings: AppSettings,
}

async fn upload_watermark_image(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Response {
    while let Ok(Some(field)) = multipart.next_field().await {
        if field.name() != Some("file") {
            continue;
        }
        let fname = field.file_name().unwrap_or("watermark.png").to_string();
        let ext = PathBuf::from(&fname)
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .filter(|s| matches!(s.as_str(), "png" | "jpg" | "jpeg" | "webp"))
            .unwrap_or_else(|| "png".to_string());
        let bytes = match field.bytes().await {
            Ok(b) if !b.is_empty() => b,
            Ok(_) => return json_err(StatusCode::BAD_REQUEST, "Uploaded watermark file is empty"),
            Err(err) => return json_err(StatusCode::BAD_REQUEST, format!("Upload failed: {err}")),
        };
        let dest = state
            .paths
            .data_dir
            .join(format!("watermark_{}.{ext}", Utc::now().timestamp_millis()));
        if let Err(err) = tokio::fs::write(&dest, &bytes).await {
            return json_err(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed to save watermark image: {err}"),
            );
        }
        let path_str = dest.to_string_lossy().into_owned();
        let mut settings = state.settings.write().await;
        settings.default_watermark.enabled = true;
        settings.default_watermark.kind = "image".to_string();
        settings.default_watermark.image_path = path_str.clone();
        if let Err(err) = save_settings(&state.paths.settings_path, &settings) {
            return json_err(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed saving settings: {err}"),
            );
        }
        return Json(WatermarkUploadResponse {
            image_path: path_str,
            settings: settings.clone(),
        })
        .into_response();
    }
    json_err(StatusCode::BAD_REQUEST, "Missing 'file' field in watermark upload")
}

async fn get_watermark_image(State(state): State<AppState>, req: Request<Body>) -> Response {
    let raw_path = state
        .settings
        .read()
        .await
        .default_watermark
        .image_path
        .clone();
    if raw_path.trim().is_empty() {
        return json_err(StatusCode::NOT_FOUND, "No watermark image uploaded");
    }
    let pb = PathBuf::from(&raw_path);
    if !pb.is_file() {
        return json_err(StatusCode::NOT_FOUND, "Watermark image missing on disk");
    }
    match ServeFile::new(&pb).oneshot(req).await {
        Ok(resp) => {
            let mut resp = resp.into_response();
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("no-store, no-cache, must-revalidate"),
            );
            resp
        }
        Err(infallible) => match infallible {},
    }
}

#[derive(Debug, Default, Deserialize)]
struct PickFileRequest {
    title: Option<String>,
    filter: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OpenFolderRequest {
    target: String,
    #[serde(default)]
    project_id: Option<String>,
}

#[cfg(target_os = "windows")]
async fn open_windows_file_dialog(title: String, filter: String) -> Response {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let res = tokio::task::spawn_blocking(move || -> Result<Option<String>, String> {
        let safe_title = title.replace('\'', "''");
        let safe_filter = filter.replace('\'', "''");
        let ps_script = format!(
            r#"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = 'Manual'
$owner.Location = New-Object System.Drawing.Point(-32000, -32000)
$owner.ShowInTaskbar = $false
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = '{safe_title}'
$dlg.Filter = '{safe_filter}'
$dlg.Multiselect = $false
if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {{
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    Write-Output $dlg.FileName
}}
$owner.Dispose()
"#
        );
        let output = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to launch Windows file dialog: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("File dialog failed: {stderr}"));
        }
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if stdout.is_empty() {
            Ok(None)
        } else {
            Ok(Some(stdout))
        }
    })
    .await;

    match res {
        Ok(Ok(path)) => Json(serde_json::json!({ "path": path })).into_response(),
        Ok(Err(msg)) => json_err(StatusCode::INTERNAL_SERVER_ERROR, msg),
        Err(err) => json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("File picker task failed: {err}"),
        ),
    }
}

#[cfg(not(target_os = "windows"))]
async fn open_windows_file_dialog(_title: String, _filter: String) -> Response {
    json_err(
        StatusCode::NOT_IMPLEMENTED,
        "Native file picker is only supported on Windows",
    )
}

async fn pick_local_video() -> Response {
    open_windows_file_dialog(
        "Select Local Video (No Copy)".to_string(),
        "Video Files (*.mp4;*.mkv;*.mov;*.webm;*.avi;*.m4v)|*.mp4;*.mkv;*.mov;*.webm;*.avi;*.m4v|All Files (*.*)|*.*".to_string(),
    )
    .await
}

async fn pick_file(body: Option<Json<PickFileRequest>>) -> Response {
    let req = body.map(|Json(v)| v).unwrap_or_default();
    let title = req
        .title
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Select Executable File".to_string());
    let filter = req
        .filter
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Executable (*.exe)|*.exe|All Files (*.*)|*.*".to_string());
    open_windows_file_dialog(title, filter).await
}

async fn open_folder(
    State(state): State<AppState>,
    Json(req): Json<OpenFolderRequest>,
) -> Response {
    let target_dir = match req.target.trim().to_ascii_lowercase().as_str() {
        "bin" => state.paths.bin_dir.clone(),
        "models" => state.paths.models_dir.clone(),
        "data" => state.paths.data_dir.clone(),
        "projects" => state.paths.projects_dir.clone(),
        "renders" => {
            if let Some(raw_id) = req.project_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                match state.db.get_project(raw_id) {
                    Ok(Some(project)) => state.paths.projects_dir.join(&project.id).join("renders"),
                    Ok(None) => return json_err(StatusCode::NOT_FOUND, "Project not found"),
                    Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
                }
            } else {
                state.paths.projects_dir.clone()
            }
        }
        other => {
            return json_err(
                StatusCode::BAD_REQUEST,
                format!("Unsupported folder target: {other}"),
            )
        }
    };

    if let Err(err) = std::fs::create_dir_all(&target_dir) {
        return json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to prepare folder: {err}"),
        );
    }

    #[cfg(target_os = "windows")]
    {
        if let Err(err) = std::process::Command::new("explorer.exe")
            .arg(&target_dir)
            .spawn()
        {
            return json_err(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed to open Explorer: {err}"),
            );
        }
    }

    Json(serde_json::json!({ "opened": target_dir.to_string_lossy().into_owned() })).into_response()
}

async fn check_tool_updates_route(State(state): State<AppState>) -> Response {
    let settings = state.settings.read().await.clone();
    let res = check_tools_updates(&state.paths, &settings).await;
    Json(res).into_response()
}

async fn install_tool_route(
    State(state): State<AppState>,
    Json(req): Json<InstallToolRequest>,
) -> Response {
    let id = req.id.trim().to_string();
    if !is_supported_tool_id(&id) {
        return json_err(
            StatusCode::BAD_REQUEST,
            format!("Unsupported tool or model id: {id}"),
        );
    }
    let progress = start_tool_install(id, state.paths.clone(), state.tool_downloads.clone()).await;
    Json(progress).into_response()
}

async fn list_tool_downloads_route(State(state): State<AppState>) -> Response {
    let snapshot = state.tool_downloads.read().await.clone();
    Json(snapshot).into_response()
}

async fn ws_jobs(ws: WebSocketUpgrade, State(state): State<AppState>) -> Response {
    ws.on_upgrade(move |socket| handle_ws(socket, state))
}

async fn handle_ws(mut socket: WebSocket, state: AppState) {
    let mut rx = state.ws_tx.subscribe();
    loop {
        match rx.recv().await {
            Ok(ev) => {
                if let Ok(json) = serde_json::to_string(&ev) {
                    if socket.send(Message::Text(json.into())).await.is_err() {
                        break;
                    }
                }
            }
            Err(broadcast::error::RecvError::Lagged(_)) => continue,
            Err(broadcast::error::RecvError::Closed) => break,
        }
    }
}
