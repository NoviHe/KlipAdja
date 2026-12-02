use crate::config::resolve_tool;
use crate::facetrack_worker::{
    compute_clip_speaker_track, detect_project_facecam, DetectFacecamRequest,
};
use crate::routes::AppState;
use chrono::Utc;
use klipadja_core::audio_signals::{
    compute_loudness_spikes_from_db, parse_live_chat_spikes, pcm_chunk_db_i16, EngagementSignals,
};
use klipadja_core::highlights::{
    build_sliding_windows, build_viral_system_prompt_for_preset,
    build_viral_window_user_prompt_with_signals, deduplicate_candidates,
    discover_heuristic_highlights_with_signals, parse_llm_highlights_json,
    snap_candidate_to_transcript,
};
use klipadja_core::models::{
    CaptionConfig, Clip, HeatmapPoint, HighlightCandidate, HighlightOptions, JobEvent,
    LayoutConfig, LayoutMode, NormalizedRect, Transcript,
};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::AsyncReadExt;
use uuid::Uuid;

async fn sample_audio_loudness_spikes(ffmpeg_exe: &Path, media_path: &Path) -> Vec<f64> {
    const CHUNK_BYTES: usize = 32_000; // 16kHz * 16-bit mono = 1 second
    const MAX_SECONDS: usize = 43_200; // cap at 12 hours

    let mut cmd = tokio::process::Command::new(ffmpeg_exe);
    cmd.args(["-v", "error", "-i"])
        .arg(media_path)
        .args(["-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    let Ok(mut child) = cmd.spawn() else {
        return Vec::new();
    };
    let Some(mut stdout) = child.stdout.take() else {
        let _ = child.kill().await;
        return Vec::new();
    };

    let read_fut = async {
        let mut db_per_sec = Vec::new();
        let mut pending: Vec<u8> = Vec::with_capacity(CHUNK_BYTES * 2);
        let mut buf = [0u8; 16_384];
        loop {
            match stdout.read(&mut buf).await {
                Ok(0) => break,
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);
                    while pending.len() >= CHUNK_BYTES {
                        let samples: Vec<i16> = pending[..CHUNK_BYTES]
                            .chunks_exact(2)
                            .map(|b| i16::from_le_bytes([b[0], b[1]]))
                            .collect();
                        db_per_sec.push(pcm_chunk_db_i16(&samples));
                        pending.drain(..CHUNK_BYTES);
                        if db_per_sec.len() >= MAX_SECONDS {
                            return db_per_sec;
                        }
                    }
                }
                Err(_) => break,
            }
        }
        if pending.len() >= 2 {
            let even = pending.len() & !1;
            let samples: Vec<i16> = pending[..even]
                .chunks_exact(2)
                .map(|b| i16::from_le_bytes([b[0], b[1]]))
                .collect();
            db_per_sec.push(pcm_chunk_db_i16(&samples));
        }
        db_per_sec
    };

    let db_per_sec =
        match tokio::time::timeout(std::time::Duration::from_secs(90), read_fut).await {
            Ok(vals) => vals,
            Err(_) => {
                let _ = child.kill().await;
                return Vec::new();
            }
        };
    let _ = child.wait().await;
    compute_loudness_spikes_from_db(&db_per_sec)
}

fn load_project_live_chat_spikes(project_dir: &Path, duration_sec: usize) -> Vec<f64> {
    const MAX_CHAT_BYTES: u64 = 64 * 1024 * 1024;
    let Ok(entries) = std::fs::read_dir(project_dir) else {
        return Vec::new();
    };
    let mut candidate: Option<PathBuf> = None;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let name = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if name.ends_with(".live_chat.json") || name == "chat.json" || name == "live_chat.json" {
            if let Ok(meta) = std::fs::metadata(&p) {
                if meta.len() <= MAX_CHAT_BYTES {
                    candidate = Some(p);
                    break;
                }
            }
        }
    }
    let Some(chat_path) = candidate else {
        return Vec::new();
    };
    let Ok(raw) = std::fs::read_to_string(&chat_path) else {
        return Vec::new();
    };
    parse_live_chat_spikes(&raw, duration_sec.max(1))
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
        job_type: "highlights".to_string(),
        status: status.to_string(),
        progress,
        message: message.map(ToOwned::to_owned),
        error: error.map(ToOwned::to_owned),
    });
}

pub(crate) fn build_anthropic_messages_url(base_url: &str) -> String {
    let clean = base_url.trim().trim_end_matches('/');
    if clean.is_empty() {
        "https://api.anthropic.com/v1/messages".to_string()
    } else if clean.ends_with("/messages") {
        clean.to_string()
    } else if clean.ends_with("/v1") {
        format!("{clean}/messages")
    } else {
        format!("{clean}/v1/messages")
    }
}

pub(crate) fn extract_anthropic_text(body: &Value) -> Option<String> {
    let parts = body["content"].as_array()?;
    let joined: String = parts
        .iter()
        .filter(|p| {
            p["type"]
                .as_str()
                .is_none_or(|t| t.eq_ignore_ascii_case("text"))
        })
        .filter_map(|p| p["text"].as_str())
        .collect::<Vec<_>>()
        .join("\n");
    let trimmed = joined.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn extract_choice_text(body: &Value) -> Option<String> {
    let msg = &body["choices"][0]["message"];
    if let Some(s) = msg["content"].as_str() {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    if let Some(parts) = msg["content"].as_array() {
        let joined: String = parts
            .iter()
            .filter_map(|p| p["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n");
        let trimmed = joined.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    msg["reasoning_content"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

async fn query_llm_window(
    client: &reqwest::Client,
    provider: &str,
    base_url: &str,
    model: &str,
    api_key: &str,
    system_prompt: &str,
    user_prompt: &str,
) -> anyhow::Result<String> {
    let is_anthropic = provider.trim().eq_ignore_ascii_case("anthropic");

    let req = if is_anthropic {
        let url = build_anthropic_messages_url(base_url);
        let payload = json!({
            "model": model,
            "max_tokens": 4096,
            "temperature": 0.35,
            "system": system_prompt,
            "messages": [
                { "role": "user", "content": user_prompt }
            ]
        });
        let mut r = client
            .post(url)
            .header("anthropic-version", "2023-06-01")
            .json(&payload);
        if !api_key.trim().is_empty() {
            r = r.header("x-api-key", api_key.trim());
        }
        r
    } else {
        let clean_base = base_url.trim().trim_end_matches('/');
        let url = format!("{clean_base}/chat/completions");

        let mut payload = json!({
            "model": model,
            "temperature": 0.35,
            "messages": [
                { "role": "system", "content": system_prompt },
                { "role": "user", "content": user_prompt }
            ]
        });
        if clean_base
            .to_ascii_lowercase()
            .contains("generativelanguage.googleapis.com")
            || model.trim().to_ascii_lowercase().starts_with("gemini-")
        {
            payload["reasoning_effort"] = json!("low");
        }

        let mut r = client.post(url).json(&payload);
        if !api_key.trim().is_empty() {
            r = r.bearer_auth(api_key.trim());
        }
        r
    };

    let resp = req.send().await.map_err(|e| anyhow::anyhow!("{e:#}"))?;
    let status = resp.status();
    let raw_body = resp.text().await.map_err(|e| anyhow::anyhow!("{e:#}"))?;
    if !status.is_success() {
        let snippet: String = raw_body.trim().chars().take(300).collect();
        anyhow::bail!("LLM HTTP {status}: {snippet}");
    }
    let body: Value = serde_json::from_str(&raw_body)
        .map_err(|e| anyhow::anyhow!("Invalid JSON envelope from LLM: {e}"))?;
    if is_anthropic {
        extract_anthropic_text(&body)
            .or_else(|| extract_choice_text(&body))
            .ok_or_else(|| anyhow::anyhow!("Missing content text in Anthropic response"))
    } else {
        extract_choice_text(&body)
            .ok_or_else(|| anyhow::anyhow!("Missing choices[0].message.content in LLM response"))
    }
}

pub async fn run_highlight_discovery(
    state: AppState,
    project_id: String,
    job_id: String,
    opts: HighlightOptions,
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

    let transcript_path = project
        .transcript_path
        .as_deref()
        .map(PathBuf::from)
        .unwrap_or_else(|| state.paths.projects_dir.join(&project_id).join("transcript.json"));

    let raw_transcript = match std::fs::read_to_string(&transcript_path) {
        Ok(s) => s,
        Err(_) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some("No transcript found. Run transcription first."),
            );
            return;
        }
    };

    let transcript: Transcript = match serde_json::from_str(&raw_transcript) {
        Ok(t) => t,
        Err(err) => {
            emit_job(
                &state,
                &job_id,
                &project_id,
                "error",
                0.0,
                None,
                Some(&format!("Invalid transcript.json: {err}")),
            );
            return;
        }
    };

    let heatmap: Vec<HeatmapPoint> = project
        .heatmap_json
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<HeatmapPoint>>(s).ok())
        .unwrap_or_default();

    let chosen_layout = opts.layout_mode.unwrap_or_else(|| {
        if opts.auto_facetrack {
            LayoutMode::AutoFacetrack
        } else {
            LayoutConfig::default().mode
        }
    });
    let run_speaker_track = opts.auto_facetrack && chosen_layout == LayoutMode::AutoFacetrack;
    let run_facecam_detect = opts.auto_facetrack && chosen_layout == LayoutMode::FacecamTop;

    let settings_snapshot = state.settings.read().await.clone();
    let default_wm = settings_snapshot.default_watermark.clone();
    let media_path = PathBuf::from(&project.media_path);
    let media_exists = !project.media_path.trim().is_empty() && media_path.is_file();
    let ffmpeg_resolved = if media_exists {
        resolve_tool(&settings_snapshot.ffmpeg_path, &state.paths.bin_dir, "ffmpeg.exe").map(|(p, _)| p)
    } else {
        None
    };

    emit_job(
        &state,
        &job_id,
        &project_id,
        "running",
        0.10,
        Some("Analyzing audio spikes & live chat..."),
        None,
    );

    let project_dir = state.paths.projects_dir.join(&project_id);
    let signal_dur_sec = transcript
        .duration_sec
        .max(project.duration_sec)
        .max(transcript.segments.last().map_or(1.0, |s| s.end))
        .ceil() as usize;
    let loudness_z = match ffmpeg_resolved.as_deref() {
        Some(ff) => sample_audio_loudness_spikes(ff, &media_path).await,
        None => Vec::new(),
    };
    let chat_z = load_project_live_chat_spikes(&project_dir, signal_dur_sec);
    let signals = EngagementSignals { loudness_z, chat_z };

    emit_job(
        &state,
        &job_id,
        &project_id,
        "running",
        0.15,
        Some(&format!("Discovering highlights ({})", opts.provider)),
        None,
    );

    let candidates: Vec<HighlightCandidate> = if opts.provider == "heuristic" {
        discover_heuristic_highlights_with_signals(&transcript, &heatmap, &signals, &opts)
    } else {
        let windows = build_sliding_windows(&transcript, 600.0, 60.0);
        if windows.is_empty() {
            Vec::new()
        } else {
            let client = reqwest::Client::builder()
                .connect_timeout(std::time::Duration::from_secs(15))
                .timeout(std::time::Duration::from_secs(120))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new());
            let mut all_raw = Vec::new();
            let total = windows.len();
            let system_prompt = build_viral_system_prompt_for_preset(
                opts.min_sec,
                opts.max_sec,
                opts.min_score,
                &transcript.language,
                &opts.content_preset,
            );
            for (idx, win) in windows.iter().enumerate() {
                let llm_span = if run_speaker_track { 0.50 } else { 0.70 };
                let frac = 0.15 + ((idx as f64) / (total as f64)) * llm_span;
                emit_job(
                    &state,
                    &job_id,
                    &project_id,
                    "running",
                    frac,
                    Some(&format!(
                        "Scanning viral moments (window {}/{})",
                        idx + 1,
                        total
                    )),
                    None,
                );
                let user_prompt = build_viral_window_user_prompt_with_signals(
                    win,
                    &project.title,
                    &transcript.language,
                    &heatmap,
                    &signals,
                    &opts,
                );
                match query_llm_window(
                    &client,
                    &opts.provider,
                    &settings_snapshot.llm_base_url,
                    &settings_snapshot.llm_model,
                    &settings_snapshot.llm_api_key,
                    &system_prompt,
                    &user_prompt,
                )
                .await
                {
                    Ok(content) => {
                        match parse_llm_highlights_json(
                            &content,
                            opts.min_sec,
                            opts.max_sec,
                            transcript.duration_sec,
                        ) {
                            Ok(parsed) => {
                                for mut cand in parsed {
                                    snap_candidate_to_transcript(
                                        &mut cand,
                                        &transcript,
                                        opts.min_sec,
                                        opts.max_sec,
                                    );
                                    if cand.hook_score >= opts.min_score {
                                        all_raw.push(cand);
                                    }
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
                                    Some(&err),
                                );
                                return;
                            }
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
            }
            deduplicate_candidates(all_raw, 0.45, opts.max_clips)
        }
    };

    let facetrack_ffmpeg = if run_speaker_track {
        ffmpeg_resolved
    } else {
        None
    };
    let switch_mode = if opts.speaker_switch_mode.trim() == "cut" {
        "cut"
    } else {
        "smooth"
    };

    let mut next_idx = state.db.next_clip_order_index(&project_id).unwrap_or(0);
    let now = Utc::now().to_rfc3339();
    let mut inserted = 0usize;
    let mut tracked_count = 0usize;
    let mut detector_used: Option<String> = None;
    let mut detected_facecam_crop: Option<NormalizedRect> = None;

    if run_facecam_detect && !candidates.is_empty() && media_exists {
        emit_job(
            &state,
            &job_id,
            &project_id,
            "running",
            0.78,
            Some("AI Facecam Detection..."),
            None,
        );
        if let Ok(facecam_res) =
            detect_project_facecam(&state, &project_id, DetectFacecamRequest::default()).await
        {
            detected_facecam_crop = Some(facecam_res.top_crop);
            detector_used.get_or_insert(facecam_res.detector);
        }
    }

    let total_cands = candidates.len().max(1);

    for (idx, cand) in candidates.iter().enumerate() {
        let mut layout_cfg = LayoutConfig::default();
        layout_cfg.mode = chosen_layout;
        layout_cfg.speaker_switch_mode = switch_mode.to_string();
        layout_cfg.normalize_audio_lufs = opts.normalize_audio_lufs;
        layout_cfg.watermark = default_wm.clone();

        if chosen_layout == LayoutMode::FacecamTop {
            if let Some(crop) = detected_facecam_crop {
                layout_cfg.top_crop = crop;
            }
        }

        if run_speaker_track {
            if let Some(ref ffmpeg_exe) = facetrack_ffmpeg {
                let frac = 0.66 + ((idx as f64) / (total_cands as f64)) * 0.32;
                emit_job(
                    &state,
                    &job_id,
                    &project_id,
                    "running",
                    frac,
                    Some(&format!(
                        "AI Face-Tracking clip {}/{}: {}",
                        idx + 1,
                        candidates.len(),
                        cand.title
                    )),
                    None,
                );
                if let Ok((track, _, _, detector)) = compute_clip_speaker_track(
                    ffmpeg_exe,
                    &state.paths.models_dir,
                    &media_path,
                    cand.start_sec,
                    cand.end_sec,
                    switch_mode,
                )
                .await
                {
                    if !track.is_empty() {
                        layout_cfg.speaker_track = track;
                        tracked_count += 1;
                        detector_used.get_or_insert(detector);
                    }
                }
            }
        }

        let mut caption_cfg = CaptionConfig::default();
        caption_cfg.hook.kicker = cand.hook_kicker.clone();
        caption_cfg.hook.tag = cand.hook_tag.clone();
        let desc_opt = Some(cand.description.trim().to_string()).filter(|s| !s.is_empty());
        let clip = Clip {
            id: Uuid::new_v4().to_string(),
            project_id: project_id.clone(),
            order_index: next_idx,
            title: cand.title.clone(),
            description: desc_opt,
            start_sec: cand.start_sec,
            end_sec: cand.end_sec,
            hook_score: Some(cand.hook_score),
            reason: Some(cand.reason.clone()),
            source: cand.source.clone(),
            layout_config: layout_cfg,
            caption_config: caption_cfg,
            words_override_json: None,
            render_status: "idle".to_string(),
            render_path: None,
            created_at: now.clone(),
        };
        if state.db.insert_clip(&clip).is_ok() {
            next_idx += 1;
            inserted += 1;
        }
    }

    let mut extras = Vec::new();
    if signals.has_loudness() {
        extras.push("audio spikes");
    }
    if signals.has_chat() {
        extras.push("live chat");
    }
    if tracked_count > 0 {
        extras.push("AI face-track");
    } else if detected_facecam_crop.is_some() {
        extras.push("AI facecam");
    }
    let summary_msg = if tracked_count > 0 {
        format!(
            "Added {} viral clips ({} • {}/{} tracked via {} • signals: {})",
            inserted,
            opts.provider,
            tracked_count,
            inserted,
            detector_used.as_deref().unwrap_or("ai"),
            if extras.is_empty() {
                "text".to_string()
            } else {
                extras.join("+")
            }
        )
    } else if detected_facecam_crop.is_some() {
        format!(
            "Added {} viral clips ({} • facecam via {} • signals: {})",
            inserted,
            opts.provider,
            detector_used.as_deref().unwrap_or("ai"),
            extras.join("+")
        )
    } else if !extras.is_empty() {
        format!(
            "Added {} viral clips ({} • {})",
            inserted,
            opts.provider,
            extras.join("+")
        )
    } else {
        format!("Added {} viral clips ({})", inserted, opts.provider)
    };

    emit_job(
        &state,
        &job_id,
        &project_id,
        "done",
        1.0,
        Some(&summary_msg),
        None,
    );
}

#[cfg(test)]
mod tests {
    use super::{build_anthropic_messages_url, extract_anthropic_text};
    use serde_json::json;

    #[test]
    fn builds_anthropic_messages_urls() {
        assert_eq!(
            build_anthropic_messages_url(""),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            build_anthropic_messages_url("https://api.anthropic.com"),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            build_anthropic_messages_url("https://api.anthropic.com/v1/"),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            build_anthropic_messages_url("https://api.anthropic.com/v1/messages"),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            build_anthropic_messages_url("https://proxy.example.com/anthropic"),
            "https://proxy.example.com/anthropic/v1/messages"
        );
    }

    #[test]
    fn extracts_anthropic_text_blocks_and_skips_thinking() {
        let body = json!({
            "content": [
                { "type": "thinking", "thinking": "internal trace" },
                { "type": "text", "text": "{\"clips\":[]}" }
            ]
        });
        assert_eq!(
            extract_anthropic_text(&body),
            Some("{\"clips\":[]}".to_string())
        );
    }
}
