use crate::config::{resolve_tool, AppPaths};
use crate::db::Db;
use crate::facetrack_worker::compute_clip_facetrack_keyframes;
use crate::ingest::probe_media;
use chrono::Utc;
use klipadja_core::ffmpeg_cmd::{
    build_render_command_with_fonts, parse_ffmpeg_progress_us, HookOverlaySpec,
};
use klipadja_core::hook_sticker::{ensure_bundled_fonts_dir, render_hook_overlay_png};
use klipadja_core::layout_math::even_floor;
use klipadja_core::models::{AppSettings, JobEvent, LayoutMode, Transcript};
use klipadja_core::subtitles::generate_ass_overlay;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{broadcast, mpsc, Notify, RwLock};

#[derive(Debug, Clone)]
pub struct RenderTask {
    pub job_id: String,
    pub project_id: String,
    pub clip_id: String,
}

#[derive(Clone)]
pub struct RenderQueue {
    tx: mpsc::UnboundedSender<RenderTask>,
    cancelled: Arc<Mutex<HashSet<String>>>,
    cancel_notify: Arc<Notify>,
}

impl RenderQueue {
    pub fn spawn(
        paths: AppPaths,
        db: Db,
        settings: Arc<RwLock<AppSettings>>,
        ws_tx: broadcast::Sender<JobEvent>,
    ) -> Self {
        let (tx, mut rx) = mpsc::unbounded_channel::<RenderTask>();
        let cancelled = Arc::new(Mutex::new(HashSet::new()));
        let cancel_notify = Arc::new(Notify::new());

        let cancelled_c = cancelled.clone();
        let cancel_notify_c = cancel_notify.clone();

        tokio::spawn(async move {
            while let Some(task) = rx.recv().await {
                if cancelled_c.lock().expect("cancel lock").remove(&task.job_id) {
                    emit_render_job(
                        &db,
                        &ws_tx,
                        &task,
                        "cancelled",
                        0.0,
                        Some("Render cancelled before start"),
                        None,
                    );
                    let _ = db.update_clip_render_state(&task.clip_id, "idle", None);
                    continue;
                }

                let paths_c = paths.clone();
                let db_c = db.clone();
                let settings_c = settings.clone();
                let ws_tx_c = ws_tx.clone();
                let cancelled_t = cancelled_c.clone();
                let cancel_notify_t = cancel_notify_c.clone();
                let task_c = task.clone();

                let join = tokio::spawn(async move {
                    process_render_task(
                        &paths_c,
                        &db_c,
                        &settings_c,
                        &ws_tx_c,
                        &cancelled_t,
                        &cancel_notify_t,
                        &task_c,
                    )
                    .await;
                })
                .await;

                if let Err(err) = join {
                    let msg = format!("Render task panicked: {err}");
                    let _ = db.update_clip_render_state(&task.clip_id, "error", None);
                    emit_render_job(&db, &ws_tx, &task, "error", 0.0, None, Some(&msg));
                }
            }
        });

        Self {
            tx,
            cancelled,
            cancel_notify,
        }
    }

    pub fn enqueue(&self, task: RenderTask) {
        let _ = self.tx.send(task);
    }

    pub fn cancel(&self, job_id: &str) {
        self.cancelled
            .lock()
            .expect("cancel lock")
            .insert(job_id.to_string());
        self.cancel_notify.notify_waiters();
    }
}

fn emit_render_job(
    db: &Db,
    ws_tx: &broadcast::Sender<JobEvent>,
    task: &RenderTask,
    status: &str,
    progress: f64,
    message: Option<&str>,
    error: Option<&str>,
) {
    let now = Utc::now().to_rfc3339();
    let _ = db.update_job(&task.job_id, status, progress, message, error, &now);
    let _ = ws_tx.send(JobEvent {
        job_id: task.job_id.clone(),
        project_id: task.project_id.clone(),
        clip_id: Some(task.clip_id.clone()),
        job_type: "render".to_string(),
        status: status.to_string(),
        progress,
        message: message.map(ToOwned::to_owned),
        error: error.map(ToOwned::to_owned),
    });
}

fn slugify(title: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in title.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
        if out.len() >= 40 {
            break;
        }
    }
    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "clip".to_string()
    } else {
        trimmed.to_string()
    }
}

async fn check_nvenc(ffmpeg_exe: &Path) -> bool {
    let Ok(out) = Command::new(ffmpeg_exe)
        .args(["-hide_banner", "-encoders"])
        .output()
        .await
    else {
        return false;
    };
    String::from_utf8_lossy(&out.stdout).contains("h264_nvenc")
}

async fn process_render_task(
    paths: &AppPaths,
    db: &Db,
    settings_lock: &Arc<RwLock<AppSettings>>,
    ws_tx: &broadcast::Sender<JobEvent>,
    cancelled: &Arc<Mutex<HashSet<String>>>,
    cancel_notify: &Arc<Notify>,
    task: &RenderTask,
) {
    let fail = |msg: String| {
        let _ = db.update_clip_render_state(&task.clip_id, "error", None);
        emit_render_job(db, ws_tx, task, "error", 0.0, None, Some(&msg));
    };

    let Ok(Some(project)) = db.get_project(&task.project_id) else {
        fail("Project not found".to_string());
        return;
    };
    let Ok(Some(clip)) = db.get_clip(&task.clip_id) else {
        fail("Clip not found".to_string());
        return;
    };

    let media_path = PathBuf::from(&project.media_path);
    if project.media_path.trim().is_empty() || !media_path.is_file() {
        fail("Source video file is missing on disk".to_string());
        return;
    }

    let settings = settings_lock.read().await.clone();
    let Some((ffmpeg_exe, _)) = resolve_tool(&settings.ffmpeg_path, &paths.bin_dir, "ffmpeg.exe")
    else {
        fail(format!(
            "ffmpeg.exe not found. Place ffmpeg.exe in {} or configure Settings.",
            paths.bin_dir.display()
        ));
        return;
    };

    let _ = db.update_clip_render_state(&task.clip_id, "rendering", None);
    emit_render_job(
        db,
        ws_tx,
        task,
        "running",
        0.02,
        Some(&format!("Preparing render for '{}'", clip.title)),
        None,
    );

    let (src_w, src_h) = if project.width > 1 && project.height > 1 {
        (project.width as u32, project.height as u32)
    } else if let Some((ffprobe_exe, _)) =
        resolve_tool(&settings.ffprobe_path, &paths.bin_dir, "ffprobe.exe")
    {
        match probe_media(&ffprobe_exe, &media_path).await {
            Ok(m) if m.width > 1 && m.height > 1 => (m.width as u32, m.height as u32),
            _ => (1920, 1080),
        }
    } else {
        (1920, 1080)
    };

    let renders_dir = paths.projects_dir.join(&task.project_id).join("renders");
    if let Err(err) = std::fs::create_dir_all(&renders_dir) {
        fail(format!("Failed to create renders dir: {err}"));
        return;
    }

    let active_wm = if clip.layout_config.watermark.enabled {
        clip.layout_config.watermark.clone()
    } else {
        settings.default_watermark.clone()
    };

    let needs_text_wm = active_wm.enabled && active_wm.kind == "text" && !active_wm.text.trim().is_empty();
    let needs_png_hook =
        clip.caption_config.hook.enabled && clip.caption_config.hook.uses_png_overlay();
    let needs_ass_hook =
        clip.caption_config.hook.enabled && !clip.caption_config.hook.uses_png_overlay();
    let needs_ass = clip.caption_config.enabled || needs_ass_hook || needs_text_wm;

    let mut ass_path_opt: Option<PathBuf> = None;
    if needs_ass {
        let tr_path = project
            .transcript_path
            .as_deref()
            .map(PathBuf::from)
            .unwrap_or_else(|| paths.projects_dir.join(&task.project_id).join("transcript.json"));
        let tr_opt: Option<Transcript> = std::fs::read_to_string(&tr_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Transcript>(&raw).ok());
        let ass_text = generate_ass_overlay(
            tr_opt.as_ref(),
            clip.start_sec,
            clip.end_sec,
            &clip.title,
            &clip.caption_config,
            Some(&active_wm),
            clip.layout_config.output_width,
            clip.layout_config.output_height,
        );
        let ass_file = renders_dir.join(format!("{}.ass", clip.id));
        if std::fs::write(&ass_file, ass_text).is_ok() {
            ass_path_opt = Some(ass_file);
        }
    }

    let clip_dur = (clip.end_sec - clip.start_sec).max(0.1);
    let mut hook_png_opt: Option<(PathBuf, f64, f64, f64, f64)> = None;
    if needs_png_hook {
        let out_w = even_floor(clip.layout_config.output_width.max(64));
        let out_h = even_floor(clip.layout_config.output_height.max(64));
        let hook_png = renders_dir.join(format!("{}_hook.png", clip.id));
        match render_hook_overlay_png(&clip.caption_config.hook, &clip.title, out_w, out_h, &hook_png) {
            Ok(true) => {
                let h_start = clip.caption_config.hook.start_sec.max(0.0).min(clip_dur);
                let h_min = 0.5_f64.min((clip_dur - h_start).max(0.05));
                let h_dur = clip
                    .caption_config
                    .hook
                    .duration_sec
                    .clamp(h_min, (clip_dur - h_start).max(h_min));
                let h_end = (h_start + h_dur).min(clip_dur);
                let fi = clip.caption_config.hook.fade_in_sec.clamp(0.0, h_dur);
                let fo = clip.caption_config.hook.fade_out_sec.clamp(0.0, (h_dur - fi).max(0.0));
                if h_end > h_start {
                    hook_png_opt = Some((hook_png, h_start, h_end, fi, fo));
                } else {
                    let _ = std::fs::remove_file(&hook_png);
                }
            }
            Ok(false) => {}
            Err(err) => {
                if let Some(ref p) = ass_path_opt {
                    let _ = std::fs::remove_file(p);
                }
                fail(format!("Failed to render sticker hook overlay: {err}"));
                return;
            }
        }
    }

    let wm_img_pb: Option<PathBuf> = if active_wm.enabled && active_wm.kind == "image" {
        let raw = active_wm.image_path.trim();
        let pb = PathBuf::from(raw);
        if !raw.is_empty() && pb.is_file() {
            Some(pb)
        } else {
            None
        }
    } else {
        None
    };

    let facetrack_keyframes = if clip.layout_config.mode == LayoutMode::AutoFacetrack
        && clip.layout_config.speaker_track.is_empty()
    {
        emit_render_job(
            db,
            ws_tx,
            task,
            "running",
            0.03,
            Some("Analyzing active speaker across clip"),
            None,
        );
        let kfs = compute_clip_facetrack_keyframes(
            &ffmpeg_exe,
            &paths.models_dir,
            &media_path,
            clip.start_sec,
            clip.end_sec,
            &clip.layout_config.speaker_switch_mode,
        )
        .await;
        if kfs.is_empty() {
            None
        } else {
            Some(kfs)
        }
    } else {
        None
    };

    let use_nvenc = check_nvenc(&ffmpeg_exe).await;
    let out_file = renders_dir.join(format!(
        "{:03}_{}.mp4",
        clip.order_index.max(0) + 1,
        slugify(&clip.title)
    ));

    let hook_spec = hook_png_opt.as_ref().map(|(p, st, en, fi, fo)| HookOverlaySpec {
        png_path: p.as_path(),
        start_sec: *st,
        end_sec: *en,
        fade_in_sec: *fi,
        fade_out_sec: *fo,
    });

    let fonts_dir_opt = if ass_path_opt.is_some() {
        let fd = paths.data_dir.join("fonts");
        if ensure_bundled_fonts_dir(&fd).is_ok() {
            Some(fd)
        } else {
            None
        }
    } else {
        None
    };

    let spec = match build_render_command_with_fonts(
        &media_path,
        &out_file,
        clip.start_sec,
        clip.end_sec,
        src_w,
        src_h,
        &clip.layout_config,
        ass_path_opt.as_deref(),
        fonts_dir_opt.as_deref(),
        use_nvenc,
        facetrack_keyframes.as_deref(),
        wm_img_pb.as_deref().map(|p| (p, &active_wm)),
        hook_spec,
    ) {
        Ok(s) => s,
        Err(err) => {
            if let Some(ref p) = ass_path_opt {
                let _ = std::fs::remove_file(p);
            }
            if let Some((ref hp, ..)) = hook_png_opt {
                let _ = std::fs::remove_file(hp);
            }
            fail(format!("Invalid layout dimensions: {err}"));
            return;
        }
    };

    emit_render_job(
        db,
        ws_tx,
        task,
        "running",
        0.05,
        Some(&format!("Encoding with {}", spec.encoder)),
        None,
    );

    let mut child = match Command::new(&ffmpeg_exe)
        .args(&spec.args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        Ok(c) => c,
        Err(err) => {
            if let Some(ref p) = ass_path_opt {
                let _ = std::fs::remove_file(p);
            }
            if let Some((ref hp, ..)) = hook_png_opt {
                let _ = std::fs::remove_file(hp);
            }
            fail(format!("Failed to spawn ffmpeg.exe: {err}"));
            return;
        }
    };

    let stdout = child.stdout.take();
    let stderr_handle = child.stderr.take().map(|err_pipe| {
        tokio::spawn(async move {
            let mut reader = BufReader::new(err_pipe).lines();
            let mut tail = Vec::new();
            while let Ok(Some(line)) = reader.next_line().await {
                tail.push(line);
                if tail.len() > 12 {
                    tail.remove(0);
                }
            }
            tail.join("\n")
        })
    });

    let mut was_cancelled = false;
    if let Some(out_pipe) = stdout {
        let mut reader = BufReader::new(out_pipe).lines();
        loop {
            tokio::select! {
                _ = cancel_notify.notified() => {
                    if cancelled.lock().expect("cancel lock").remove(&task.job_id) {
                        let _ = child.kill().await;
                        was_cancelled = true;
                        break;
                    }
                }
                line_res = reader.next_line() => {
                    match line_res {
                        Ok(Some(line)) => {
                            if let Some(p) = parse_ffmpeg_progress_us(&line, clip_dur) {
                                emit_render_job(
                                    db,
                                    ws_tx,
                                    task,
                                    "running",
                                    p,
                                    Some(&format!("Rendering ({:.0}% • {})", p * 100.0, spec.encoder)),
                                    None,
                                );
                            }
                        }
                        Ok(None) | Err(_) => break,
                    }
                }
            }
        }
    }

    let exit_status = child.wait().await;
    let stderr_tail = match stderr_handle {
        Some(h) => h.await.unwrap_or_default(),
        None => String::new(),
    };

    if let Some(ref p) = ass_path_opt {
        let _ = std::fs::remove_file(p);
    }
    if let Some((ref hp, ..)) = hook_png_opt {
        let _ = std::fs::remove_file(hp);
    }

    if was_cancelled {
        let _ = std::fs::remove_file(&out_file);
        let _ = db.update_clip_render_state(&task.clip_id, "idle", None);
        emit_render_job(
            db,
            ws_tx,
            task,
            "cancelled",
            0.0,
            Some("Render cancelled"),
            None,
        );
        return;
    }

    match exit_status {
        Ok(st) if st.success() && out_file.is_file() => {
            let out_str = out_file.to_string_lossy().into_owned();
            let _ = db.update_clip_render_state(&task.clip_id, "done", Some(&out_str));
            emit_render_job(
                db,
                ws_tx,
                task,
                "done",
                1.0,
                Some(&format!("Rendered ({})", spec.encoder)),
                None,
            );
        }
        Ok(st) => {
            let _ = std::fs::remove_file(&out_file);
            let msg = if stderr_tail.trim().is_empty() {
                format!("ffmpeg exited with {st}")
            } else {
                stderr_tail
            };
            fail(msg);
        }
        Err(err) => {
            let _ = std::fs::remove_file(&out_file);
            fail(format!("ffmpeg wait error: {err}"));
        }
    }
}
