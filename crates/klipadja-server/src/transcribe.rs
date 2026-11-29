use crate::config::resolve_tool;
use crate::routes::AppState;
use chrono::Utc;
use klipadja_core::models::JobEvent;
use klipadja_core::transcript::{parse_whisper_cpp_json, parse_whisper_progress_line};
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone, Deserialize)]
pub struct TranscribeRequest {
    pub model: Option<String>,
    pub language: Option<String>,
    #[serde(default = "default_use_gpu")]
    pub use_gpu: bool,
}

fn default_use_gpu() -> bool {
    true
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
        job_type: "transcribe".to_string(),
        status: status.to_string(),
        progress,
        message: message.map(ToOwned::to_owned),
        error: error.map(ToOwned::to_owned),
    });
}

fn resolve_model_path(models_dir: &Path, requested: &str) -> Option<PathBuf> {
    let trimmed = requested.trim();
    if trimmed.is_empty() {
        return None;
    }
    let direct = PathBuf::from(trimmed);
    if direct.is_file() {
        return Some(direct);
    }
    let in_models = models_dir.join(trimmed);
    if in_models.is_file() {
        return Some(in_models);
    }
    None
}

pub async fn run_transcription(
    state: AppState,
    project_id: String,
    job_id: String,
    req: TranscribeRequest,
) {
    let project = match state.db.get_project(&project_id) {
        Ok(Some(p)) => p,
        Ok(None) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some("Project not found"),
            );
            return;
        }
        Err(err) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some(&err.to_string()),
            );
            return;
        }
    };

    let media_path = PathBuf::from(&project.media_path);
    if project.media_path.trim().is_empty() || !media_path.is_file() {
        emit_job(
            &state,
            &job_id,
            &project_id,
            "error",
            0.0,
            None,
            Some("Project media file is missing on disk"),
        );
        return;
    }

    let settings = state.settings.read().await.clone();

    let Some((ffmpeg_exe, _)) =
        resolve_tool(&settings.ffmpeg_path, &state.paths.bin_dir, "ffmpeg.exe")
    else {
        let msg = format!(
            "ffmpeg.exe not found. Place ffmpeg.exe in {} or set its path in Settings.",
            state.paths.bin_dir.display()
        );
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    };

    let Some((whisper_exe, _)) = resolve_tool(
        &settings.whisper_cli_path,
        &state.paths.bin_dir,
        "whisper-cli.exe",
    ) else {
        let msg = format!(
            "whisper-cli.exe not found. Place GPU whisper-cli.exe (+ CUDA/Vulkan DLLs) in {} or configure Settings.",
            state.paths.bin_dir.display()
        );
        emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
        return;
    };

    let explicit_model = req
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut chosen_model = explicit_model
        .unwrap_or(&settings.whisper_model)
        .to_string();

    let model_path = match resolve_model_path(&state.paths.models_dir, &chosen_model) {
        Some(p) => p,
        None if explicit_model.is_none() => {
            let fallback = std::fs::read_dir(&state.paths.models_dir)
                .ok()
                .and_then(|entries| {
                    entries
                        .flatten()
                        .map(|e| e.path())
                        .find(|p| p.is_file() && p.extension().and_then(|x| x.to_str()) == Some("bin"))
                });
            match fallback {
                Some(p) => {
                    if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                        chosen_model = name.to_string();
                    }
                    p
                }
                None => {
                    let msg = format!(
                        "GGML model '{}' not found in {}. Download a whisper.cpp GGML .bin model into data/models/.",
                        chosen_model,
                        state.paths.models_dir.display()
                    );
                    emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
                    return;
                }
            }
        }
        None => {
            let msg = format!(
                "GGML model '{}' not found in {}. Download a whisper.cpp GGML .bin model into data/models/.",
                chosen_model,
                state.paths.models_dir.display()
            );
            emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
            return;
        }
    };

    let project_dir = state.paths.projects_dir.join(&project_id);
    if let Err(err) = std::fs::create_dir_all(&project_dir) {
        emit_job(
            &state,
            &job_id,
            &project_id,
            "error",
            0.0,
            None,
            Some(&format!("Failed to create project directory: {err}")),
        );
        return;
    }

    emit_job(
        &state,
        &job_id,
        &project_id,
        "running",
        0.05,
        Some("Extracting 16kHz mono WAV for Whisper"),
        None,
    );

    let wav_path = project_dir.join("audio_16k.wav");
    let ffmpeg_out = Command::new(&ffmpeg_exe)
        .args(["-y", "-i"])
        .arg(&media_path)
        .args(["-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1"])
        .arg(&wav_path)
        .output()
        .await;

    match ffmpeg_out {
        Ok(o) if o.status.success() => {}
        Ok(o) => {
            let stderr = String::from_utf8_lossy(&o.stderr);
            let msg = format!("FFmpeg audio extraction failed: {}", stderr.trim());
            emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
            return;
        }
        Err(err) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some(&format!("Failed to run ffmpeg.exe: {err}")),
            );
            return;
        }
    }

    let lang_arg = req
        .language
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_else(|| "auto".to_string());

    let has_cuda = whisper_exe
        .parent()
        .is_some_and(|dir| dir.join("ggml-cuda.dll").is_file());
    let mode_label = if !req.use_gpu {
        "CPU"
    } else if has_cuda {
        "CUDA GPU"
    } else {
        "GPU"
    };
    emit_job(
        &state,
        &job_id,
        &project_id,
        "running",
        0.18,
        Some(&format!(
            "Running whisper-cli ({mode_label}) on {chosen_model} [lang: {lang_arg}]"
        )),
        None,
    );

    let out_prefix = project_dir.join("whisper_raw");
    let raw_json_path = project_dir.join("whisper_raw.json");
    let _ = std::fs::remove_file(&raw_json_path);

    let mut cmd = Command::new(&whisper_exe);
    if let Some(whisper_dir) = whisper_exe.parent() {
        cmd.current_dir(whisper_dir);
    }
    cmd.arg("-m")
        .arg(&model_path)
        .arg("-f")
        .arg(&wav_path)
        .arg("-l")
        .arg(&lang_arg)
        .arg("-ojf")
        .arg("-of")
        .arg(&out_prefix)
        .arg("-pp");

    if !req.use_gpu {
        cmd.arg("-ng");
    }

    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            let _ = std::fs::remove_file(&wav_path);
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some(&format!("Failed to spawn whisper-cli.exe: {err}")),
            );
            return;
        }
    };

    // whisper.cpp prints progress on stderr; stream stderr lines concurrently.
    let stderr_handle = child.stderr.take().map(|stderr| {
        let state_c = state.clone();
        let job_id_c = job_id.clone();
        let proj_id_c = project_id.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if let Some(p) = parse_whisper_progress_line(&line) {
                    let scaled = 0.18 + p * 0.77;
                    emit_job(
                        &state_c,
                        &job_id_c,
                        &proj_id_c,
                        "running",
                        scaled,
                        Some(&format!("Transcribing ({:.0}%)", p * 100.0)),
                        None,
                    );
                }
            }
        })
    });

    let status_res = child.wait_with_output().await;
    if let Some(handle) = stderr_handle {
        let _ = handle.await;
    }
    let _ = std::fs::remove_file(&wav_path);

    match status_res {
        Ok(out) if out.status.success() => {}
        Ok(out) => {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let msg = if stderr.is_empty() {
                format!("whisper-cli exited with {}", out.status)
            } else {
                stderr
            };
            emit_job(&state, &job_id, &project_id, "error", 0.0, None, Some(&msg));
            return;
        }
        Err(err) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some(&format!("whisper-cli wait failed: {err}")),
            );
            return;
        }
    }

    let raw_json = match std::fs::read_to_string(&raw_json_path) {
        Ok(s) => s,
        Err(err) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some(&format!("whisper-cli finished but whisper_raw.json missing: {err}")),
            );
            return;
        }
    };
    let _ = std::fs::remove_file(&raw_json_path);

    let transcript = match parse_whisper_cpp_json(&raw_json) {
        Ok(t) => t,
        Err(err) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some(&err.to_string()),
            );
            return;
        }
    };

    let transcript_path = project_dir.join("transcript.json");
    match serde_json::to_string_pretty(&transcript) {
        Ok(pretty) => {
            if let Err(err) = std::fs::write(&transcript_path, pretty) {
                emit_job(
                    &state,
                    &job_id,
                    &project_id,
                    "error",
                    0.0,
                    None,
                    Some(&format!("Failed to write transcript.json: {err}")),
                );
                return;
            }
        }
        Err(err) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some(&err.to_string()),
            );
            return;
        }
    }

    let t_str = transcript_path.to_string_lossy().into_owned();
    let _ = state.db.update_project_transcript_path(&project_id, &t_str);

    emit_job(
        &state,
        &job_id,
        &project_id,
        "done",
        1.0,
        Some(&format!(
            "Transcribed {} segments ({} mode)",
            transcript.segments.len(),
            mode_label
        )),
        None,
    );
}
