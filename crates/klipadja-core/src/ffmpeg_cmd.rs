use crate::facetrack::{build_facetrack_x_expr, build_speaker_track_x_expr, FaceKeyframe};
use crate::layout_math::{compute_facecam_split, even_floor, resolve_crop_rect, LayoutMathError};
use crate::models::{FitMode, LayoutConfig, LayoutMode, WatermarkConfig};
use std::path::Path;

#[derive(Debug, Clone, PartialEq)]
pub struct RenderCommandSpec {
    pub args: Vec<String>,
    pub filter_complex: String,
    pub encoder: String,
}

#[derive(Debug, Clone, Copy)]
pub struct HookOverlaySpec<'a> {
    pub png_path: &'a Path,
    pub start_sec: f64,
    pub end_sec: f64,
    pub fade_in_sec: f64,
    pub fade_out_sec: f64,
}

/// Escapes a filesystem path for FFmpeg's `ass='...'` filter expression on Windows.
pub fn escape_ffmpeg_filter_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "\\'")
}

/// Parses FFmpeg `-progress pipe:1` `out_time_us=<microseconds>` lines into `[0.0, 0.99]`.
pub fn parse_ffmpeg_progress_us(line: &str, duration_sec: f64) -> Option<f64> {
    let trimmed = line.trim();
    let val_str = trimmed.strip_prefix("out_time_us=")?;
    let us = val_str.trim().parse::<i64>().ok()?;
    if us < 0 || duration_sec <= 0.0 {
        return None;
    }
    let sec = (us as f64) / 1_000_000.0;
    Some((sec / duration_sec).clamp(0.0, 0.99))
}

fn pane_fit_filter(out_w: u32, out_h: u32, fit: FitMode) -> String {
    match fit {
        FitMode::Cover => format!(
            "scale={out_w}:{out_h}:force_original_aspect_ratio=increase,crop={out_w}:{out_h},setsar=1"
        ),
        FitMode::Contain => format!(
            "scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1"
        ),
    }
}

/// Builds a deterministic FFmpeg command and `filter_complex` matching the Pre-Render Studio.
#[allow(clippy::too_many_arguments)]
pub fn build_render_command(
    media_path: &Path,
    output_path: &Path,
    start_sec: f64,
    end_sec: f64,
    src_w: u32,
    src_h: u32,
    layout: &LayoutConfig,
    ass_path: Option<&Path>,
    use_nvenc: bool,
) -> Result<RenderCommandSpec, LayoutMathError> {
    build_render_command_with_track(
        media_path,
        output_path,
        start_sec,
        end_sec,
        src_w,
        src_h,
        layout,
        ass_path,
        use_nvenc,
        None,
    )
}

/// Builds an FFmpeg render command, optionally injecting dynamic `AutoFacetrack` X-panning keyframes.
#[allow(clippy::too_many_arguments)]
pub fn build_render_command_with_track(
    media_path: &Path,
    output_path: &Path,
    start_sec: f64,
    end_sec: f64,
    src_w: u32,
    src_h: u32,
    layout: &LayoutConfig,
    ass_path: Option<&Path>,
    use_nvenc: bool,
    facetrack_keyframes: Option<&[FaceKeyframe]>,
) -> Result<RenderCommandSpec, LayoutMathError> {
    build_render_command_with_overlays(
        media_path,
        output_path,
        start_sec,
        end_sec,
        src_w,
        src_h,
        layout,
        ass_path,
        use_nvenc,
        facetrack_keyframes,
        None,
    )
}

/// Builds an FFmpeg render command with optional dynamic speaker tracking and PNG image watermark overlay.
#[allow(clippy::too_many_arguments)]
pub fn build_render_command_with_overlays(
    media_path: &Path,
    output_path: &Path,
    start_sec: f64,
    end_sec: f64,
    src_w: u32,
    src_h: u32,
    layout: &LayoutConfig,
    ass_path: Option<&Path>,
    use_nvenc: bool,
    facetrack_keyframes: Option<&[FaceKeyframe]>,
    watermark_image: Option<(&Path, &WatermarkConfig)>,
) -> Result<RenderCommandSpec, LayoutMathError> {
    build_render_command_full(
        media_path,
        output_path,
        start_sec,
        end_sec,
        src_w,
        src_h,
        layout,
        ass_path,
        use_nvenc,
        facetrack_keyframes,
        watermark_image,
        None,
    )
}

/// Builds an FFmpeg render command with optional speaker tracking, PNG sticker hook overlay, and PNG watermark overlay.
#[allow(clippy::too_many_arguments)]
pub fn build_render_command_full(
    media_path: &Path,
    output_path: &Path,
    start_sec: f64,
    end_sec: f64,
    src_w: u32,
    src_h: u32,
    layout: &LayoutConfig,
    ass_path: Option<&Path>,
    use_nvenc: bool,
    facetrack_keyframes: Option<&[FaceKeyframe]>,
    watermark_image: Option<(&Path, &WatermarkConfig)>,
    hook_overlay: Option<HookOverlaySpec<'_>>,
) -> Result<RenderCommandSpec, LayoutMathError> {
    build_render_command_with_fonts(
        media_path,
        output_path,
        start_sec,
        end_sec,
        src_w,
        src_h,
        layout,
        ass_path,
        None,
        use_nvenc,
        facetrack_keyframes,
        watermark_image,
        hook_overlay,
    )
}

/// Builds an FFmpeg render command with optional `fonts_dir` for `libass`, speaker tracking,
/// PNG hook overlay, and PNG watermark overlay.
#[allow(clippy::too_many_arguments)]
pub fn build_render_command_with_fonts(
    media_path: &Path,
    output_path: &Path,
    start_sec: f64,
    end_sec: f64,
    src_w: u32,
    src_h: u32,
    layout: &LayoutConfig,
    ass_path: Option<&Path>,
    fonts_dir: Option<&Path>,
    use_nvenc: bool,
    facetrack_keyframes: Option<&[FaceKeyframe]>,
    watermark_image: Option<(&Path, &WatermarkConfig)>,
    hook_overlay: Option<HookOverlaySpec<'_>>,
) -> Result<RenderCommandSpec, LayoutMathError> {
    let out_w = even_floor(layout.output_width.max(64));
    let out_h = even_floor(layout.output_height.max(64));
    let fps = layout.fps.clamp(1, 120);
    let start = start_sec.max(0.0);
    let dur = (end_sec - start).max(0.1);

    let core_filter = match layout.mode {
        LayoutMode::FacecamTop => {
            let split = compute_facecam_split(out_h, layout.split_ratio, layout.divider_px)?;
            let top = resolve_crop_rect(layout.top_crop, src_w, src_h)?;
            let bot = resolve_crop_rect(layout.bottom_crop, src_w, src_h)?;

            let top_fit = pane_fit_filter(out_w, split.top_h, layout.top_fit);
            let bot_fit = pane_fit_filter(out_w, split.bottom_h, layout.bottom_fit);

            let top_chain = format!(
                "[v_top_src]crop={}:{}:{}:{},{top_fit}[v_top]",
                top.w, top.h, top.x, top.y
            );
            let bot_chain = format!(
                "[v_bot_src]crop={}:{}:{}:{},{bot_fit}[v_bot]",
                bot.w, bot.h, bot.x, bot.y
            );

            if split.divider_px > 0 {
                let div_color = if layout.divider_color.trim().is_empty() {
                    "#111111"
                } else {
                    layout.divider_color.trim()
                };
                format!(
                    "[0:v]setpts=PTS-STARTPTS,split=2[v_top_src][v_bot_src];\
                     {top_chain};\
                     {bot_chain};\
                     color=c={div_color}:s={out_w}x{}:r={fps}[v_div];\
                     [v_top][v_div][v_bot]vstack=inputs=3:shortest=1[v_base]",
                    split.divider_px
                )
            } else {
                format!(
                    "[0:v]setpts=PTS-STARTPTS,split=2[v_top_src][v_bot_src];\
                     {top_chain};\
                     {bot_chain};\
                     [v_top][v_bot]vstack=inputs=2:shortest=1[v_base]"
                )
            }
        }
        LayoutMode::FullVertical => {
            let crop = resolve_crop_rect(layout.bottom_crop, src_w, src_h)?;
            let fit = pane_fit_filter(out_w, out_h, layout.bottom_fit);
            format!(
                "[0:v]setpts=PTS-STARTPTS,crop={}:{}:{}:{},{fit}[v_base]",
                crop.w, crop.h, crop.x, crop.y
            )
        }
        LayoutMode::AutoFacetrack => {
            let target_aspect = (out_w as f64) / (out_h as f64);
            let crop_h = even_floor(src_h.max(2));
            let crop_w = even_floor(((crop_h as f64) * target_aspect).round() as u32)
                .clamp(2, even_floor(src_w.max(2)));

            if !layout.speaker_track.is_empty() {
                let x_expr = build_speaker_track_x_expr(
                    &layout.speaker_track,
                    crop_w,
                    src_w,
                    &layout.speaker_switch_mode,
                );
                format!(
                    "[0:v]setpts=PTS-STARTPTS,crop={crop_w}:{crop_h}:'{x_expr}':0,scale={out_w}:{out_h},setsar=1[v_base]"
                )
            } else if let Some(kfs) = facetrack_keyframes.filter(|k| !k.is_empty()) {
                let x_expr = build_facetrack_x_expr(kfs, crop_w, src_w);
                format!(
                    "[0:v]setpts=PTS-STARTPTS,crop={crop_w}:{crop_h}:'{x_expr}':0,scale={out_w}:{out_h},setsar=1[v_base]"
                )
            } else {
                let crop = resolve_crop_rect(layout.bottom_crop, src_w, src_h)?;
                let fit = pane_fit_filter(out_w, out_h, layout.bottom_fit);
                format!(
                    "[0:v]setpts=PTS-STARTPTS,crop={}:{}:{}:{},{fit}[v_base]",
                    crop.w, crop.h, crop.x, crop.y
                )
            }
        }
        LayoutMode::BlurFill => {
            let fg = resolve_crop_rect(layout.bottom_crop, src_w, src_h)?;
            format!(
                "[0:v]setpts=PTS-STARTPTS,split=2[v_bg_src][v_fg_src];\
                 [v_bg_src]scale={out_w}:{out_h}:force_original_aspect_ratio=increase,crop={out_w}:{out_h},boxblur=20:5,setsar=1[v_bg];\
                 [v_fg_src]crop={}:{}:{}:{},scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,setsar=1[v_fg];\
                 [v_bg][v_fg]overlay=(W-w)/2:(H-h)/2:shortest=1[v_base]",
                fg.w, fg.h, fg.x, fg.y
            )
        }
    };

    let active_wm_img = watermark_image.filter(|(_, wm)| wm.enabled && wm.kind == "image");
    let active_hook = hook_overlay.filter(|ho| ho.end_sec > ho.start_sec);

    let mut filter_complex = core_filter;
    let mut extra_inputs: Vec<String> = Vec::new();
    let mut next_input_idx: usize = 1;

    // 1. Watermark image sits underneath subtitles & hook so Hook stays in front.
    if let Some((img_path, wm)) = active_wm_img {
        let idx = next_input_idx;
        next_input_idx += 1;
        let wm_w = even_floor(
            ((out_w as f64) * (wm.scale_pct.clamp(5, 50) as f64) / 100.0).round() as u32,
        )
        .max(16);
        let alpha = wm.opacity.clamp(0.05, 1.0);
        let m = wm.margin_px.min(200);
        let (ox, oy) = match wm.position.as_str() {
            "top_left" => (format!("{m}"), format!("{m}")),
            "bottom_left" => (format!("{m}"), format!("H-h-{m}")),
            "bottom_right" => (format!("W-w-{m}"), format!("H-h-{m}")),
            "center" => ("(W-w)/2".to_string(), "(H-h)/2".to_string()),
            _ => (format!("W-w-{m}"), format!("{m}")),
        };
        extra_inputs.extend([
            "-i".to_string(),
            img_path.to_string_lossy().into_owned(),
        ]);
        filter_complex = format!(
            "{filter_complex};[{idx}:v]scale={wm_w}:-1,format=rgba,colorchannelmixer=aa={alpha:.2}[v_wm];[v_base][v_wm]overlay={ox}:{oy}[v_post_wm]"
        );
    } else {
        filter_complex = filter_complex.replace("[v_base]", "[v_post_wm]");
    }

    // 2. ASS subtitles (and ASS text watermark at layer 0 / hook at layer 4).
    if let Some(p) = ass_path {
        let escaped = escape_ffmpeg_filter_path(p);
        if let Some(fd) = fonts_dir {
            let escaped_fd = escape_ffmpeg_filter_path(fd);
            filter_complex = format!(
                "{filter_complex};[v_post_wm]ass='{escaped}':fontsdir='{escaped_fd}'[v_pre_hook]"
            );
        } else {
            filter_complex = format!("{filter_complex};[v_post_wm]ass='{escaped}'[v_pre_hook]");
        }
    } else {
        filter_complex = filter_complex.replace("[v_post_wm]", "[v_pre_hook]");
    }

    // 3. PNG Hook overlay goes last so it stays crisp on top of watermark.
    if let Some(ho) = active_hook {
        let idx = next_input_idx;
        let h_start = ho.start_sec.max(0.0);
        let h_end = ho.end_sec.max(h_start + 0.05);
        let h_dur = h_end - h_start;
        let fi = ho.fade_in_sec.clamp(0.0, h_dur);
        let fo = ho.fade_out_sec.clamp(0.0, (h_dur - fi).max(0.0));

        extra_inputs.extend([
            "-loop".to_string(),
            "1".to_string(),
            "-framerate".to_string(),
            fps.to_string(),
            "-t".to_string(),
            format!("{:.3}", h_end + 0.1),
            "-i".to_string(),
            ho.png_path.to_string_lossy().into_owned(),
        ]);

        let mut ov_chain = format!("[{idx}:v]format=rgba");
        if fi > 0.01 {
            ov_chain.push_str(&format!(",fade=t=in:st={h_start:.3}:d={fi:.3}:alpha=1"));
        }
        if fo > 0.01 {
            let fo_st = (h_end - fo).max(h_start);
            ov_chain.push_str(&format!(",fade=t=out:st={fo_st:.3}:d={fo:.3}:alpha=1"));
        }
        filter_complex = format!(
            "{filter_complex};{ov_chain}[v_hook];[v_pre_hook][v_hook]overlay=0:0:enable='between(t,{h_start:.3},{h_end:.3})':eof_action=pass[v_out]"
        );
    } else {
        filter_complex = filter_complex.replace("[v_pre_hook]", "[v_out]");
    }

    let encoder = if use_nvenc {
        "h264_nvenc".to_string()
    } else {
        "libx264".to_string()
    };

    let mut args = vec![
        "-y".to_string(),
        "-ss".to_string(),
        format!("{start:.3}"),
        "-t".to_string(),
        format!("{dur:.3}"),
        "-i".to_string(),
        media_path.to_string_lossy().into_owned(),
    ];

    args.extend(extra_inputs);

    args.extend([
        "-filter_complex".to_string(),
        filter_complex.clone(),
        "-map".to_string(),
        "[v_out]".to_string(),
        "-map".to_string(),
        "0:a?".to_string(),
        "-r".to_string(),
        fps.to_string(),
        "-c:v".to_string(),
        encoder.clone(),
    ]);

    if use_nvenc {
        args.extend([
            "-preset".to_string(),
            "p4".to_string(),
            "-cq".to_string(),
            "20".to_string(),
        ]);
    } else {
        args.extend([
            "-preset".to_string(),
            "veryfast".to_string(),
            "-crf".to_string(),
            "20".to_string(),
        ]);
    }

    args.extend([
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
    ]);

    if layout.normalize_audio_lufs {
        args.extend([
            "-af".to_string(),
            "loudnorm=I=-14:TP=-1.5:LRA=11".to_string(),
            "-ar".to_string(),
            "48000".to_string(),
        ]);
    }

    args.extend([
        "-c:a".to_string(),
        "aac".to_string(),
        "-b:a".to_string(),
        "192k".to_string(),
        "-movflags".to_string(),
        "+faststart".to_string(),
        "-progress".to_string(),
        "pipe:1".to_string(),
        "-nostats".to_string(),
        output_path.to_string_lossy().into_owned(),
    ]);

    Ok(RenderCommandSpec {
        args,
        filter_complex,
        encoder,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::NormalizedRect;
    use std::path::PathBuf;

    #[test]
    fn escapes_windows_ass_path() {
        let p = PathBuf::from(r"E:\AI\KlipAdja\data\clip'1.ass");
        assert_eq!(
            escape_ffmpeg_filter_path(&p),
            r"E\:/AI/KlipAdja/data/clip\'1.ass"
        );
    }

    #[test]
    fn parses_ffmpeg_progress_microseconds() {
        assert_eq!(parse_ffmpeg_progress_us("out_time_us=15000000", 30.0), Some(0.5));
        assert_eq!(parse_ffmpeg_progress_us("out_time_us=N/A", 30.0), None);
        assert_eq!(parse_ffmpeg_progress_us("frame=120", 30.0), None);
    }

    #[test]
    fn builds_facecam_top_with_divider_and_ass_nvenc() {
        let layout = LayoutConfig::default();
        let ass = PathBuf::from(r"E:\AI\KlipAdja\data\sub.ass");
        let spec = build_render_command(
            Path::new(r"E:\vod.mp4"),
            Path::new(r"E:\out.mp4"),
            12.0,
            42.0,
            1920,
            1080,
            &layout,
            Some(&ass),
            true,
        )
        .unwrap();
        assert_eq!(spec.encoder, "h264_nvenc");
        assert!(spec.filter_complex.contains("vstack=inputs=3:shortest=1"));
        assert!(spec.filter_complex.contains("color=c=#111111:s=1080x4:r=30"));
        assert!(spec.filter_complex.contains("ass='E\\:/AI/KlipAdja/data/sub.ass'"));
        assert!(spec.args.contains(&"h264_nvenc".to_string()));
    }

    #[test]
    fn builds_facecam_top_without_divider_and_contain_fit() {
        let mut layout = LayoutConfig::default();
        layout.divider_px = 0;
        layout.top_fit = FitMode::Contain;
        let spec = build_render_command(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            25.0,
            1920,
            1080,
            &layout,
            None,
            false,
        )
        .unwrap();
        assert_eq!(spec.encoder, "libx264");
        assert!(spec.filter_complex.contains("vstack=inputs=2:shortest=1"));
        assert!(spec.filter_complex.contains("force_original_aspect_ratio=decrease,pad="));
        assert!(!spec.filter_complex.contains("ass='"));
    }

    #[test]
    fn builds_blur_fill_and_full_vertical_filters() {
        let mut layout = LayoutConfig::default();
        layout.mode = LayoutMode::BlurFill;
        layout.bottom_crop = NormalizedRect {
            x: 0.0,
            y: 0.0,
            w: 1.0,
            h: 1.0,
        };
        let blur = build_render_command(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            5.0,
            20.0,
            1920,
            1080,
            &layout,
            None,
            true,
        )
        .unwrap();
        assert!(blur.filter_complex.contains("boxblur=20:5"));
        assert!(blur.filter_complex.contains("overlay=(W-w)/2:(H-h)/2"));

        layout.mode = LayoutMode::FullVertical;
        let full = build_render_command(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            5.0,
            20.0,
            1920,
            1080,
            &layout,
            None,
            false,
        )
        .unwrap();
        assert!(full.filter_complex.contains("crop=1920:1080:0:0"));
        assert!(full.filter_complex.contains("[v_out]"));
    }

    #[test]
    fn builds_dynamic_auto_facetrack_crop_expression() {
        let mut layout = LayoutConfig::default();
        layout.mode = LayoutMode::AutoFacetrack;
        let kfs = vec![
            FaceKeyframe {
                time_sec: 0.0,
                center_x: 0.25,
            },
            FaceKeyframe {
                time_sec: 4.0,
                center_x: 0.75,
            },
        ];
        let spec = build_render_command_with_track(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            10.0,
            1920,
            1080,
            &layout,
            None,
            true,
            Some(&kfs),
        )
        .unwrap();
        assert!(spec.filter_complex.contains("if(lt(t,4.000),"));
        assert!(spec.filter_complex.contains("scale=1080:1920"));
    }

    #[test]
    fn builds_speaker_track_cut_and_smooth_from_layout_config() {
        let mut layout = LayoutConfig::default();
        layout.mode = LayoutMode::AutoFacetrack;
        layout.speaker_switch_mode = "cut".to_string();
        layout.speaker_track = vec![
            crate::models::SpeakerKeyframe {
                time_sec: 0.0,
                center_x: 0.25,
                center_y: 0.5,
            },
            crate::models::SpeakerKeyframe {
                time_sec: 2.0,
                center_x: 0.75,
                center_y: 0.5,
            },
        ];
        let cut_spec = build_render_command(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            5.0,
            1920,
            1080,
            &layout,
            None,
            true,
        )
        .unwrap();
        assert!(cut_spec.filter_complex.contains("if(lt(t,2.000),176,1136)"));

        layout.speaker_switch_mode = "smooth".to_string();
        let smooth_spec = build_render_command(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            5.0,
            1920,
            1080,
            &layout,
            None,
            false,
        )
        .unwrap();
        assert!(smooth_spec.filter_complex.contains("+(960)*(t-0.000)/2.000"));
    }

    #[test]
    fn attaches_png_watermark_input_and_overlay() {
        let layout = LayoutConfig::default();
        let wm = WatermarkConfig {
            enabled: true,
            kind: "image".to_string(),
            text: String::new(),
            image_path: "logo.png".to_string(),
            position: "top_right".to_string(),
            opacity: 0.7,
            scale_pct: 20,
            margin_px: 32,
        };
        let spec = build_render_command_with_overlays(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            10.0,
            1920,
            1080,
            &layout,
            None,
            true,
            None,
            Some((Path::new("logo.png"), &wm)),
        )
        .unwrap();
        assert!(spec.args.contains(&"logo.png".to_string()));
        assert!(spec.filter_complex.contains("colorchannelmixer=aa=0.70"));
        assert!(spec.filter_complex.contains("overlay=W-w-32:32[v_out]"));
    }

    #[test]
    fn attaches_sticker_hook_overlay_alone_and_with_watermark() {
        let layout = LayoutConfig::default();
        let hook = HookOverlaySpec {
            png_path: Path::new("hook.png"),
            start_sec: 0.0,
            end_sec: 5.0,
            fade_in_sec: 0.0,
            fade_out_sec: 0.5,
        };
        let alone = build_render_command_full(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            10.0,
            1920,
            1080,
            &layout,
            None,
            true,
            None,
            None,
            Some(hook),
        )
        .unwrap();
        assert!(alone.args.contains(&"-loop".to_string()));
        assert!(alone.args.contains(&"hook.png".to_string()));
        assert!(alone.filter_complex.contains("[1:v]format=rgba,fade=t=out:st=4.500:d=0.500:alpha=1[v_hook]"));
        assert!(alone.filter_complex.contains("overlay=0:0:enable='between(t,0.000,5.000)':eof_action=pass[v_out]"));

        let wm = WatermarkConfig {
            enabled: true,
            kind: "image".to_string(),
            text: String::new(),
            image_path: "logo.png".to_string(),
            position: "top_right".to_string(),
            opacity: 0.8,
            scale_pct: 18,
            margin_px: 30,
        };
        let both = build_render_command_full(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            10.0,
            1920,
            1080,
            &layout,
            None,
            false,
            None,
            Some((Path::new("logo.png"), &wm)),
            Some(hook),
        )
        .unwrap();
        let wm_idx = both
            .filter_complex
            .find("[1:v]scale=")
            .expect("watermark filter present");
        let hook_idx = both
            .filter_complex
            .find("[2:v]format=rgba")
            .expect("hook filter present");
        assert!(wm_idx < hook_idx, "watermark must render before hook");
        assert!(both.filter_complex.contains("overlay=W-w-30:30[v_pre_hook]"));
        assert!(both
            .filter_complex
            .contains("[v_pre_hook][v_hook]overlay=0:0:enable='between(t,0.000,5.000)':eof_action=pass[v_out]"));
    }

    #[test]
    fn attaches_fontsdir_to_ass_filter_when_provided() {
        let layout = LayoutConfig::default();
        let ass = PathBuf::from(r"E:\AI\KlipAdja\data\sub.ass");
        let fonts = PathBuf::from(r"E:\AI\KlipAdja\data\fonts");
        let spec = build_render_command_with_fonts(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            10.0,
            1920,
            1080,
            &layout,
            Some(&ass),
            Some(&fonts),
            false,
            None,
            None,
            None,
        )
        .unwrap();
        assert!(spec
            .filter_complex
            .contains("ass='E\\:/AI/KlipAdja/data/sub.ass':fontsdir='E\\:/AI/KlipAdja/data/fonts'"));
    }

    #[test]
    fn attaches_loudnorm_filter_when_enabled_and_skips_when_disabled() {
        let mut layout = LayoutConfig::default();
        layout.normalize_audio_lufs = true;
        let enabled = build_render_command(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            10.0,
            1920,
            1080,
            &layout,
            None,
            false,
        )
        .unwrap();
        assert!(enabled.args.contains(&"loudnorm=I=-14:TP=-1.5:LRA=11".to_string()));
        assert!(enabled.args.contains(&"48000".to_string()));

        layout.normalize_audio_lufs = false;
        let disabled = build_render_command(
            Path::new("in.mp4"),
            Path::new("out.mp4"),
            0.0,
            10.0,
            1920,
            1080,
            &layout,
            None,
            false,
        )
        .unwrap();
        assert!(!disabled
            .args
            .contains(&"loudnorm=I=-14:TP=-1.5:LRA=11".to_string()));
    }
}
