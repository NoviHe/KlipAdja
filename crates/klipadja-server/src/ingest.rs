use crate::config::resolve_tool;
use crate::routes::AppState;
use chrono::Utc;
use klipadja_core::models::JobEvent;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone, Default)]
pub struct MediaMeta {
    pub width: i64,
    pub height: i64,
    pub fps: f64,
    pub duration_sec: f64,
}

fn parse_fps(raw: &str) -> f64 {
    if let Some((num_s, den_s)) = raw.split_once('/') {
        let num = num_s.trim().parse::<f64>().unwrap_or(0.0);
        let den = den_s.trim().parse::<f64>().unwrap_or(1.0);
        if den > 0.0 {
            return (num / den * 1000.0).round() / 1000.0;
        }
    }
    raw.trim().parse::<f64>().unwrap_or(0.0)
}

pub async fn probe_media(ffprobe_exe: &Path, media_path: &Path) -> anyhow::Result<MediaMeta> {
    let output = Command::new(ffprobe_exe)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(media_path)
        .output()
        .await?;

    if !output.status.success() {
        anyhow::bail!("ffprobe exited with status {}", output.status);
    }

    let doc: Value = serde_json::from_slice(&output.stdout)?;
    let mut meta = MediaMeta::default();

    if let Some(dur) = doc["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
    {
        meta.duration_sec = dur;
    }

    if let Some(streams) = doc["streams"].as_array() {
        for s in streams {
            if s["codec_type"].as_str() == Some("video") {
                meta.width = s["width"].as_i64().unwrap_or(0);
                meta.height = s["height"].as_i64().unwrap_or(0);
                let fps_str = s["avg_frame_rate"]
                    .as_str()
                    .filter(|v| *v != "0/0")
                    .or_else(|| s["r_frame_rate"].as_str())
                    .unwrap_or("0");
                meta.fps = parse_fps(fps_str);
                if meta.duration_sec == 0.0 {
                    if let Some(d) = s["duration"].as_str().and_then(|v| v.parse::<f64>().ok()) {
                        meta.duration_sec = d;
                    }
                }
                break;
            }
        }
    }

    Ok(meta)
}

fn emit_job(
    state: &AppState,
    job_id: &str,
    project_id: &str,
    status: &str,
    progress: f64,
    message: Option<&str>,
    error: Option<&str>,
) {
    let now = Utc::now().to_rfc3339();
    let _ = state
        .db
        .update_job(job_id, status, progress, message, error, &now);
    let _ = state.ws_tx.send(JobEvent {
        job_id: job_id.to_string(),
        project_id: project_id.to_string(),
        clip_id: None,
        job_type: "ingest".to_string(),
        status: status.to_string(),
        progress,
        message: message.map(ToOwned::to_owned),
        error: error.map(ToOwned::to_owned),
    });
}

pub async fn run_local_ingest(
    state: AppState,
    project_id: String,
    job_id: String,
    source_path: PathBuf,
) {
    emit_job(
        &state,
        &job_id,
        &project_id,
        "running",
        0.2,
        Some("Validating local media file"),
        None,
    );

    if !source_path.is_file() {
        let msg = format!("Local file not found: {}", source_path.display());
        let _ = state.db.update_project_status(&project_id, "error");
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    }

    let settings = state.settings.read().await.clone();
    let ffprobe_tool = resolve_tool(&settings.ffprobe_path, &state.paths.bin_dir, "ffprobe.exe");

    let (meta, note) = match ffprobe_tool {
        Some((ffprobe_exe, _)) => match probe_media(&ffprobe_exe, &source_path).await {
            Ok(m) => (m, "Local file ready".to_string()),
            Err(err) => (
                MediaMeta::default(),
                format!("Local file ready (ffprobe failed: {err})"),
            ),
        },
        None => (
            MediaMeta::default(),
            "Local file ready (ffprobe.exe not installed yet; dimensions unprobed)".to_string(),
        ),
    };

    let media_str = source_path.to_string_lossy().into_owned();
    if let Err(err) = state.db.update_project_ingest_result(
        &project_id,
        None,
        &media_str,
        meta.width,
        meta.height,
        meta.fps,
        meta.duration_sec,
        None,
        "ready",
    ) {
        let msg = format!("Failed to update project in DB: {err}");
        let _ = state.db.update_project_status(&project_id, "error");
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    }

    emit_job(&state, &job_id, &project_id, "done", 1.0, Some(&note), None);
}

fn parse_yt_dlp_progress(line: &str) -> Option<f64> {
    if !line.contains("[download]") {
        return None;
    }
    let pct_idx = line.find('%')?;
    let before = &line[..pct_idx];
    let token = before.split_whitespace().last()?;
    let val = token.parse::<f64>().ok()?;
    Some((val / 100.0).clamp(0.0, 0.95))
}

pub async fn run_youtube_ingest(
    state: AppState,
    project_id: String,
    job_id: String,
    url: String,
    custom_title: Option<String>,
) {
    let settings = state.settings.read().await.clone();
    let Some((yt_dlp_exe, _)) =
        resolve_tool(&settings.yt_dlp_path, &state.paths.bin_dir, "yt-dlp.exe")
    else {
        let msg = format!(
            "yt-dlp.exe not found. Place yt-dlp.exe in {} or set its path in Settings.",
            state.paths.bin_dir.display()
        );
        let _ = state.db.update_project_status(&project_id, "error");
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    };

    let project_dir = state.paths.projects_dir.join(&project_id);
    if let Err(err) = std::fs::create_dir_all(&project_dir) {
        let msg = format!("Failed to create project directory: {err}");
        let _ = state.db.update_project_status(&project_id, "error");
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    }

    emit_job(
        &state,
        &job_id,
        &project_id,
        "running",
        0.05,
        Some("Starting yt-dlp download"),
        None,
    );

    let output_tmpl = project_dir.join("source.%(ext)s");
    let mut cmd = Command::new(&yt_dlp_exe);
    cmd.args([
        "--newline",
        "--progress",
        "--write-info-json",
        "-f",
        "bv*[ext=mp4][vcodec^=avc1]+ba[ext=m4a]/b[ext=mp4]/b",
        "--merge-output-format",
        "mp4",
        "-o",
    ])
    .arg(&output_tmpl);

    if let Some((ffmpeg_exe, _)) =
        resolve_tool(&settings.ffmpeg_path, &state.paths.bin_dir, "ffmpeg.exe")
    {
        if let Some(parent) = ffmpeg_exe.parent() {
            cmd.arg("--ffmpeg-location").arg(parent);
        }
    }

    cmd.arg("--").arg(&url);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            let msg = format!("Failed to spawn yt-dlp.exe: {err}");
            let _ = state.db.update_project_status(&project_id, "error");
            emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
            return;
        }
    };

    if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = reader.next_line().await {
            if let Some(prog) = parse_yt_dlp_progress(&line) {
                emit_job(
                    &state,
                    &job_id,
                    &project_id,
                    "running",
                    prog,
                    Some("Downloading YouTube video"),
                    None,
                );
            }
        }
    }

    let output = match child.wait_with_output().await {
        Ok(o) => o,
        Err(err) => {
            let msg = format!("yt-dlp wait failed: {err}");
            let _ = state.db.update_project_status(&project_id, "error");
            emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
            return;
        }
    };

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let msg = if stderr.is_empty() {
            format!("yt-dlp exited with {}", output.status)
        } else {
            stderr
        };
        let _ = state.db.update_project_status(&project_id, "error");
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    }

    let info_path = project_dir.join("source.info.json");
    let mut yt_title: Option<String> = None;
    let mut heatmap_json: Option<String> = None;
    let mut was_live_vod = false;
    if let Ok(raw_info) = std::fs::read_to_string(&info_path) {
        if let Ok(info) = serde_json::from_str::<Value>(&raw_info) {
            if custom_title.is_none() {
                yt_title = info["title"].as_str().map(ToOwned::to_owned);
            }
            if !info["heatmap"].is_null() {
                heatmap_json = Some(info["heatmap"].to_string());
            }
            was_live_vod =
                info["was_live"].as_bool().unwrap_or(false) || info["is_live"].as_bool().unwrap_or(false);
        }
    }

    if was_live_vod {
        emit_job(
            &state,
            &job_id,
            &project_id,
            "running",
            0.96,
            Some("Fetching YouTube live chat replay..."),
            None,
        );
        let chat_tmpl = project_dir.join("live_chat");
        let mut chat_cmd = Command::new(&yt_dlp_exe);
        chat_cmd
            .args(["--skip-download", "--write-subs", "--sub-langs", "live_chat", "-o"])
            .arg(&chat_tmpl)
            .arg("--")
            .arg(&url)
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let _ = tokio::time::timeout(std::time::Duration::from_secs(60), chat_cmd.output()).await;
    }

    let media_file = find_downloaded_media(&project_dir);
    let Some(media_path) = media_file else {
        let msg = "yt-dlp finished but downloaded media file was not found".to_string();
        let _ = state.db.update_project_status(&project_id, "error");
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    };

    let meta = match resolve_tool(&settings.ffprobe_path, &state.paths.bin_dir, "ffprobe.exe") {
        Some((ffprobe_exe, _)) => probe_media(&ffprobe_exe, &media_path)
            .await
            .unwrap_or_default(),
        None => MediaMeta::default(),
    };

    let media_str = media_path.to_string_lossy().into_owned();
    if let Err(err) = state.db.update_project_ingest_result(
        &project_id,
        yt_title.as_deref(),
        &media_str,
        meta.width,
        meta.height,
        meta.fps,
        meta.duration_sec,
        heatmap_json.as_deref(),
        "ready",
    ) {
        let msg = format!("Failed to save ingested project: {err}");
        let _ = state.db.update_project_status(&project_id, "error");
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    }

    emit_job(
        &state,
        &job_id,
        &project_id,
        "done",
        1.0,
        Some("YouTube ingest complete"),
        None,
    );
}

fn find_downloaded_media(project_dir: &Path) -> Option<PathBuf> {
    let mp4 = project_dir.join("source.mp4");
    if mp4.is_file() {
        return Some(mp4);
    }
    let entries = std::fs::read_dir(project_dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        if matches!(ext, "mp4" | "mkv" | "webm" | "mov") {
            return Some(path);
        }
    }
    None
}
