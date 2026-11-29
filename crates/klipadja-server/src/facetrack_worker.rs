use crate::ai_face::{
    detect_frames, detect_frames_with_threshold, FACECAM_INPUT_H, FACECAM_INPUT_W,
    FACECAM_SCORE_THRESHOLD, YUNET_INPUT_H, YUNET_INPUT_W,
};
use crate::config::resolve_tool;
use crate::db::ClipPatch;
use crate::routes::AppState;
use axum::http::StatusCode;
use klipadja_core::facetrack::{
    suggest_facecam_crop, track_active_speaker_with_detections, FaceDetection, FaceKeyframe,
};
use klipadja_core::models::{Clip, LayoutMode, NormalizedRect, SpeakerKeyframe};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tokio::process::Command;

#[derive(Debug, Clone, Serialize)]
pub struct DetectFacecamResponse {
    pub top_crop: NormalizedRect,
    pub frames_analyzed: usize,
    pub detections_found: usize,
    pub detector: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AnalyzeSpeakerResponse {
    pub clip: Clip,
    pub keyframes: usize,
    pub speaker_switches: usize,
    pub frames_analyzed: usize,
    pub detector: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct AnalyzeSpeakerRequest {
    pub switch_mode: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct DetectFacecamRequest {
    pub at_sec: Option<f64>,
}

pub async fn sample_rgb_frames(
    ffmpeg_exe: &Path,
    media_path: &Path,
    start_sec: f64,
    dur_sec: f64,
    sample_fps: f64,
    sample_w: u32,
    sample_h: u32,
) -> anyhow::Result<Vec<(f64, Vec<u8>)>> {
    let vf = format!("fps={sample_fps:.3},scale={sample_w}:{sample_h}");
    let out = Command::new(ffmpeg_exe)
        .args([
            "-v",
            "error",
            "-ss",
            &format!("{:.3}", start_sec.max(0.0)),
            "-t",
            &format!("{:.3}", dur_sec.max(0.5)),
            "-i",
        ])
        .arg(media_path)
        .args(["-vf", &vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"])
        .output()
        .await?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        anyhow::bail!("ffmpeg frame sampling failed: {}", stderr.trim());
    }

    let frame_bytes = (sample_w as usize) * (sample_h as usize) * 3;
    if frame_bytes == 0 {
        return Ok(Vec::new());
    }

    let mut frames = Vec::new();
    let step_sec = 1.0 / sample_fps.max(0.05);
    for (idx, chunk) in out.stdout.chunks_exact(frame_bytes).enumerate() {
        frames.push(((idx as f64) * step_sec, chunk.to_vec()));
    }
    Ok(frames)
}

pub async fn sample_frames_at_timestamps(
    ffmpeg_exe: &Path,
    media_path: &Path,
    timestamps: &[f64],
    sample_w: u32,
    sample_h: u32,
) -> anyhow::Result<Vec<(f64, Vec<u8>)>> {
    let frame_bytes = (sample_w as usize) * (sample_h as usize) * 3;
    if frame_bytes == 0 || timestamps.is_empty() {
        return Ok(Vec::new());
    }
    let vf = format!("scale={sample_w}:{sample_h}");
    let mut frames = Vec::new();
    for &t in timestamps {
        let seek = t.max(0.0);
        let out = Command::new(ffmpeg_exe)
            .args(["-v", "error", "-ss", &format!("{seek:.3}"), "-i"])
            .arg(media_path)
            .args([
                "-frames:v",
                "1",
                "-vf",
                &vf,
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "pipe:1",
            ])
            .output()
            .await?;

        if out.status.success() && out.stdout.len() >= frame_bytes {
            frames.push((seek, out.stdout[..frame_bytes].to_vec()));
        }
    }
    Ok(frames)
}

fn crop_rgb_quadrant(
    rgb: &[u8],
    full_w: u32,
    full_h: u32,
    x0: u32,
    y0: u32,
    cw: u32,
    ch: u32,
) -> Vec<u8> {
    let mut out = vec![0u8; (cw as usize) * (ch as usize) * 3];
    let stride = (full_w as usize) * 3;
    let dst_stride = (cw as usize) * 3;
    let max_y = full_h.min(y0 + ch);
    let copy_w = cw.min(full_w.saturating_sub(x0)) as usize;
    for y in y0..max_y {
        let src_off = (y as usize) * stride + (x0 as usize) * 3;
        let dst_off = ((y - y0) as usize) * dst_stride;
        if src_off + copy_w * 3 <= rgb.len() && dst_off + copy_w * 3 <= out.len() {
            out[dst_off..dst_off + copy_w * 3]
                .copy_from_slice(&rgb[src_off..src_off + copy_w * 3]);
        }
    }
    out
}

fn downsample_rgb_2x(rgb: &[u8], full_w: u32, full_h: u32) -> Vec<u8> {
    let dw = (full_w / 2) as usize;
    let dh = (full_h / 2) as usize;
    let mut out = vec![0u8; dw * dh * 3];
    let stride = (full_w as usize) * 3;
    for dy in 0..dh {
        let sy = dy * 2;
        let r0 = sy * stride;
        let r1 = (sy + 1) * stride;
        let dst_row = dy * dw * 3;
        for dx in 0..dw {
            let sx = dx * 6;
            let d = dst_row + dx * 3;
            for c in 0..3 {
                let sum = rgb[r0 + sx + c] as u16
                    + rgb[r0 + sx + 3 + c] as u16
                    + rgb[r1 + sx + c] as u16
                    + rgb[r1 + sx + 3 + c] as u16;
                out[d + c] = (sum / 4) as u8;
            }
        }
    }
    out
}

fn detection_iou(a: &FaceDetection, b: &FaceDetection) -> f64 {
    let ix1 = a.x.max(b.x);
    let iy1 = a.y.max(b.y);
    let ix2 = (a.x + a.w).min(b.x + b.w);
    let iy2 = (a.y + a.h).min(b.y + b.h);
    let inter = (ix2 - ix1).max(0.0) * (iy2 - iy1).max(0.0);
    let union = (a.w * a.h) + (b.w * b.h) - inter;
    if union <= 1e-9 {
        0.0
    } else {
        inter / union
    }
}

fn merge_tile_detections(tiles: Vec<(f64, f64, f64, Vec<FaceDetection>)>) -> Vec<FaceDetection> {
    let mut mapped = Vec::new();
    for (ox, oy, scale, dets) in tiles {
        for mut d in dets {
            d.x = (ox + d.x * scale).clamp(0.0, 1.0);
            d.y = (oy + d.y * scale).clamp(0.0, 1.0);
            d.w = (d.w * scale).clamp(0.0, 1.0 - d.x);
            d.h = (d.h * scale).clamp(0.0, 1.0 - d.y);
            if let Some(ref mut mr) = d.mouth_rect {
                mr.x = (ox + mr.x * scale).clamp(0.0, 1.0);
                mr.y = (oy + mr.y * scale).clamp(0.0, 1.0);
                mr.w = (mr.w * scale).clamp(0.0, 1.0 - mr.x);
                mr.h = (mr.h * scale).clamp(0.0, 1.0 - mr.y);
            }
            mapped.push(d);
        }
    }
    mapped.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut kept: Vec<FaceDetection> = Vec::new();
    for cand in mapped {
        if kept.iter().all(|k| detection_iou(k, &cand) <= 0.35) {
            kept.push(cand);
        }
    }
    kept
}

pub async fn detect_project_facecam(
    state: &AppState,
    project_id: &str,
    req: DetectFacecamRequest,
) -> Result<DetectFacecamResponse, (StatusCode, String)> {
    let project = state
        .db
        .get_project(project_id)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Project not found".to_string()))?;

    let media_path = PathBuf::from(&project.media_path);
    if project.media_path.trim().is_empty() || !media_path.is_file() {
        return Err((
            StatusCode::BAD_REQUEST,
            "Project media file is missing on disk".to_string(),
        ));
    }

    let settings = state.settings.read().await.clone();
    let (ffmpeg_exe, _) =
        resolve_tool(&settings.ffmpeg_path, &state.paths.bin_dir, "ffmpeg.exe").ok_or_else(|| {
            (
                StatusCode::UNPROCESSABLE_ENTITY,
                format!(
                    "ffmpeg.exe not found in {} (required to sample video frames for facecam detection)",
                    state.paths.bin_dir.display()
                ),
            )
        })?;

    let dur = project.duration_sec.max(1.0);
    let mut timestamps: Vec<f64> = Vec::new();
    if let Some(at) = req.at_sec.filter(|t| t.is_finite() && *t >= 0.0 && *t < dur) {
        timestamps.push(at);
    }

    for &frac in &[0.12_f64, 0.36, 0.61, 0.85] {
        let t = (dur * frac).clamp(0.0, (dur - 0.1).max(0.0));
        if timestamps.iter().all(|&prev| (prev - t).abs() > 0.35) {
            timestamps.push(t);
        }
    }
    timestamps.truncate(4);

    const HI_W: u32 = FACECAM_INPUT_W * 2; // 1280
    const HI_H: u32 = FACECAM_INPUT_H * 2; // 720

    let mut frames =
        sample_frames_at_timestamps(&ffmpeg_exe, &media_path, &timestamps, HI_W, HI_H)
            .await
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    if frames.is_empty() {
        frames = sample_rgb_frames(
            &ffmpeg_exe,
            &media_path,
            0.0,
            dur.min(8.0),
            0.5,
            HI_W,
            HI_H,
        )
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        frames.truncate(4);
    }

    let frames_analyzed = frames.len();
    let models_dir = state.paths.models_dir.clone();
    let (frame_dets, detector) = tokio::task::spawn_blocking(move || {
        let mut view_frames: Vec<(f64, Vec<u8>)> = Vec::with_capacity(frames.len() * 5);
        let mut view_meta: Vec<(usize, f64, f64, f64)> = Vec::with_capacity(frames.len() * 5);
        let qw = FACECAM_INPUT_W;
        let qh = FACECAM_INPUT_H;

        for (frame_idx, (ts, rgb)) in frames.iter().enumerate() {
            let tiles = [
                (0.0, 0.0, 0.5, crop_rgb_quadrant(rgb, HI_W, HI_H, 0, 0, qw, qh)),
                (0.5, 0.0, 0.5, crop_rgb_quadrant(rgb, HI_W, HI_H, qw, 0, qw, qh)),
                (0.0, 0.5, 0.5, crop_rgb_quadrant(rgb, HI_W, HI_H, 0, qh, qw, qh)),
                (0.5, 0.5, 0.5, crop_rgb_quadrant(rgb, HI_W, HI_H, qw, qh, qw, qh)),
                (0.0, 0.0, 1.0, downsample_rgb_2x(rgb, HI_W, HI_H)),
            ];
            for (ox, oy, scale, tile_rgb) in tiles {
                view_frames.push((*ts, tile_rgb));
                view_meta.push((frame_idx, ox, oy, scale));
            }
        }

        let (raw_dets, detector) = detect_frames_with_threshold(
            &models_dir,
            &view_frames,
            FACECAM_INPUT_W,
            FACECAM_INPUT_H,
            FACECAM_SCORE_THRESHOLD,
        );

        let mut per_frame_tiles: Vec<Vec<(f64, f64, f64, Vec<FaceDetection>)>> =
            vec![Vec::new(); frames.len()];
        for ((frame_idx, ox, oy, scale), dets) in view_meta.into_iter().zip(raw_dets.into_iter()) {
            per_frame_tiles[frame_idx].push((ox, oy, scale, dets));
        }
        let merged: Vec<Vec<FaceDetection>> = per_frame_tiles
            .into_iter()
            .map(merge_tile_detections)
            .collect();
        (merged, detector)
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let detections_found: usize = frame_dets.iter().map(Vec::len).sum();

    let top_crop = suggest_facecam_crop(&frame_dets).ok_or_else(|| {
        (
            StatusCode::NOT_FOUND,
            "No steady webcam/face region detected in sampled frames".to_string(),
        )
    })?;

    Ok(DetectFacecamResponse {
        top_crop,
        frames_analyzed,
        detections_found,
        detector: detector.to_string(),
    })
}

pub async fn compute_clip_speaker_track(
    ffmpeg_exe: &Path,
    models_dir: &Path,
    media_path: &Path,
    start_sec: f64,
    end_sec: f64,
    switch_mode: &str,
) -> anyhow::Result<(Vec<SpeakerKeyframe>, usize, usize, String)> {
    let dur = (end_sec - start_sec).max(0.5);
    // Keep total sampled frames <= ~120 so long clips analyze in ~1-2 seconds.
    let sample_fps = (120.0 / dur).clamp(0.5, 2.0);
    let frames = sample_rgb_frames(
        ffmpeg_exe,
        media_path,
        start_sec,
        dur,
        sample_fps,
        YUNET_INPUT_W,
        YUNET_INPUT_H,
    )
    .await?;
    let frames_analyzed = frames.len();
    let models_dir_owned = models_dir.to_path_buf();
    let switch_owned = switch_mode.to_string();
    let ((track, switches), detector) = tokio::task::spawn_blocking(move || {
        let (frame_dets, detector) =
            detect_frames(&models_dir_owned, &frames, YUNET_INPUT_W, YUNET_INPUT_H);
        let res = track_active_speaker_with_detections(
            &frames,
            &frame_dets,
            YUNET_INPUT_W,
            YUNET_INPUT_H,
            &switch_owned,
        );
        (res, detector)
    })
    .await?;
    Ok((track, switches, frames_analyzed, detector.to_string()))
}

pub async fn compute_clip_facetrack_keyframes(
    ffmpeg_exe: &Path,
    models_dir: &Path,
    media_path: &Path,
    start_sec: f64,
    end_sec: f64,
    switch_mode: &str,
) -> Vec<FaceKeyframe> {
    let Ok((track, _, _, _)) = compute_clip_speaker_track(
        ffmpeg_exe,
        models_dir,
        media_path,
        start_sec,
        end_sec,
        switch_mode,
    )
    .await
    else {
        return Vec::new();
    };
    track
        .into_iter()
        .map(|k| FaceKeyframe {
            time_sec: k.time_sec,
            center_x: k.center_x,
        })
        .collect()
}

pub async fn analyze_clip_speaker(
    state: &AppState,
    clip_id: &str,
    req: AnalyzeSpeakerRequest,
) -> Result<AnalyzeSpeakerResponse, (StatusCode, String)> {
    let clip = state
        .db
        .get_clip(clip_id)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Clip not found".to_string()))?;

    let project = state
        .db
        .get_project(&clip.project_id)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Project not found".to_string()))?;

    let media_path = PathBuf::from(&project.media_path);
    if project.media_path.trim().is_empty() || !media_path.is_file() {
        return Err((
            StatusCode::BAD_REQUEST,
            "Project media file is missing on disk".to_string(),
        ));
    }

    let settings = state.settings.read().await.clone();
    let (ffmpeg_exe, _) =
        resolve_tool(&settings.ffmpeg_path, &state.paths.bin_dir, "ffmpeg.exe").ok_or_else(|| {
            (
                StatusCode::UNPROCESSABLE_ENTITY,
                format!(
                    "ffmpeg.exe not found in {} (required for Follow Speaker analysis)",
                    state.paths.bin_dir.display()
                ),
            )
        })?;

    let switch_mode = req
        .switch_mode
        .as_deref()
        .map(str::trim)
        .filter(|s| *s == "cut" || *s == "smooth")
        .unwrap_or(clip.layout_config.speaker_switch_mode.as_str())
        .to_string();

    let (track, speaker_switches, frames_analyzed, detector) = compute_clip_speaker_track(
        &ffmpeg_exe,
        &state.paths.models_dir,
        &media_path,
        clip.start_sec,
        clip.end_sec,
        &switch_mode,
    )
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let mut next_layout = clip.layout_config.clone();
    next_layout.mode = LayoutMode::AutoFacetrack;
    next_layout.speaker_switch_mode = switch_mode;
    next_layout.speaker_track = track.clone();

    let updated = state
        .db
        .update_clip(
            clip_id,
            &ClipPatch {
                layout_config: Some(next_layout),
                ..Default::default()
            },
        )
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .ok_or_else(|| (StatusCode::NOT_FOUND, "Clip not found".to_string()))?;

    Ok(AnalyzeSpeakerResponse {
        keyframes: track.len(),
        speaker_switches,
        frames_analyzed,
        detector,
        clip: updated,
    })
}
