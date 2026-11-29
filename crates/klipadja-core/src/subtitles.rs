use crate::models::{CaptionConfig, Transcript, TranscriptWord, WatermarkConfig};
use std::fmt::Write;

/// Converts `#RRGGBB` into ASS BGR format `&H00BBGGRR&`.
pub fn hex_to_ass_bgr(hex: &str) -> String {
    format!("{}&", hex_to_ass_bgr_raw(hex, "00"))
}

fn hex_to_ass_bgr_raw(hex: &str, alpha_hex: &str) -> String {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() == 6 && clean.bytes().all(|b| b.is_ascii_hexdigit()) {
        let r = &clean[0..2];
        let g = &clean[2..4];
        let b = &clean[4..6];
        format!(
            "&H{}{}{}{}",
            alpha_hex,
            b.to_uppercase(),
            g.to_uppercase(),
            r.to_uppercase()
        )
    } else {
        format!("&H{alpha_hex}FFFFFF")
    }
}

/// Converts normalized opacity (`0.0` transparent .. `1.0` opaque) to 2-digit ASS hex alpha (`FF` .. `00`).
pub fn opacity_to_ass_alpha(opacity: f64) -> String {
    let a = ((1.0 - opacity.clamp(0.0, 1.0)) * 255.0).round() as u8;
    format!("{a:02X}")
}

/// Formats non-negative seconds as `H:MM:SS.cc` for ASS dialogue timestamps.
pub fn format_ass_time(sec: f64) -> String {
    let clamped = if sec.is_finite() && sec > 0.0 { sec } else { 0.0 };
    let total_cs = (clamped * 100.0).round() as u64;
    let cs = total_cs % 100;
    let total_s = total_cs / 100;
    let s = total_s % 60;
    let total_m = total_s / 60;
    let m = total_m % 60;
    let h = total_m / 60;
    format!("{h}:{m:02}:{s:02}.{cs:02}")
}

/// Escapes ASS control characters (`\`, `{`, `}`) inside dialogue word text.
pub fn escape_ass_text(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('{', "\\{")
        .replace('}', "\\}")
}

/// Backward-compatible wrapper emitting word-level captions without hook or text watermark.
pub fn generate_ass_subtitles(
    transcript: &Transcript,
    clip_start: f64,
    clip_end: f64,
    cfg: &CaptionConfig,
    play_res_x: u32,
    play_res_y: u32,
) -> String {
    generate_ass_overlay(
        Some(transcript),
        clip_start,
        clip_end,
        "",
        cfg,
        None,
        play_res_x,
        play_res_y,
    )
}

fn format_word_text(word: &str, uppercase: bool) -> String {
    let raw = if uppercase {
        word.to_uppercase()
    } else {
        word.to_string()
    };
    escape_ass_text(&raw)
}

fn wrap_segment_lines(text: &str, max_bytes: usize) -> Vec<String> {
    let mut lines = Vec::new();
    let mut current = String::new();
    for word in text.split_whitespace() {
        if current.is_empty() {
            current.push_str(word);
        } else if current.len() + 1 + word.len() <= max_bytes {
            current.push(' ');
            current.push_str(word);
        } else {
            lines.push(current);
            current = word.to_string();
        }
    }
    if !current.is_empty() {
        lines.push(current);
    }
    lines
}

fn is_slam_highlight_word(word: &str) -> bool {
    word.chars().filter(|c| c.is_alphanumeric()).count() >= 5
}

fn word_rel_times(
    w: &TranscriptWord,
    next: Option<&TranscriptWord>,
    clip_start: f64,
    clip_dur: f64,
) -> Option<(f64, f64)> {
    let rel_start = (w.start - clip_start).clamp(0.0, clip_dur);
    if rel_start >= clip_dur {
        return None;
    }
    let min_end = (rel_start + 0.04).min(clip_dur);
    let mut rel_end = (w.end - clip_start).clamp(min_end, clip_dur);
    if let Some(nw) = next {
        let next_rel_start = (nw.start - clip_start).clamp(0.0, clip_dur);
        if next_rel_start > rel_end && next_rel_start - rel_end <= 0.35 {
            rel_end = next_rel_start;
        }
    }
    if rel_end <= rel_start {
        None
    } else {
        Some((rel_start, rel_end))
    }
}

/// Generates an `.ass` subtitle script containing word-level captions, optional Hook Style banner,
/// and optional Text Watermark overlay.
#[allow(clippy::too_many_arguments)]
pub fn generate_ass_overlay(
    transcript: Option<&Transcript>,
    clip_start: f64,
    clip_end: f64,
    clip_title: &str,
    cfg: &CaptionConfig,
    watermark: Option<&WatermarkConfig>,
    play_res_x: u32,
    play_res_y: u32,
) -> String {
    let prim_style = hex_to_ass_bgr_raw(&cfg.primary_color, "00");
    let hi_style = hex_to_ass_bgr_raw(&cfg.highlight_color, "00");
    let out_style = hex_to_ass_bgr_raw(&cfg.outline_color, "00");
    let prim_tag = hex_to_ass_bgr(&cfg.primary_color);
    let hi_tag = hex_to_ass_bgr(&cfg.highlight_color);
    let out_tag = hex_to_ass_bgr(&cfg.outline_color);
    let box_tag = hex_to_ass_bgr(&cfg.box_color);
    let anim = cfg.animation_mode.as_str();
    let reveal = cfg.reveal_mode.as_str();

    let is_box_mode = anim == "box" || cfg.box_opacity > 0.05;
    let border_style = if is_box_mode { 3 } else { 1 };
    let cap_outline_col = if anim == "box" && cfg.box_opacity <= 0.05 {
        hex_to_ass_bgr_raw(&cfg.box_color, "00")
    } else if cfg.box_opacity > 0.05 {
        let a = opacity_to_ass_alpha(cfg.box_opacity);
        let box_hex = if anim == "fade" && cfg.reveal_mode == "segment_static" {
            &cfg.outline_color
        } else {
            &cfg.box_color
        };
        hex_to_ass_bgr_raw(box_hex, &a)
    } else {
        out_style.clone()
    };
    let cap_outline_w = if is_box_mode {
        cfg.outline_width.max(10)
    } else {
        cfg.outline_width
    };
    let bold_flag = if cfg.font_weight_bold { -1 } else { 0 };
    let italic_flag = if cfg.italic { -1 } else { 0 };
    let font_name = cfg.font_family.trim();
    let font_px = cfg.font_size.max(16);

    // Extra Loka Clip style dimensions
    let wordbox_pad = ((font_px as f64) * 0.18).round().max(4.0) as u32;
    let comic_pad = ((font_px as f64) * 0.26).round().max(4.0) as u32;
    let comic_frame_w = comic_pad + cfg.outline_width;
    let comic_shadow_d = ((font_px as f64) * 0.14).round().max(2.0) as u32;
    let comic_fill_style = hex_to_ass_bgr_raw(&cfg.box_color, "00");

    // Hook style
    let hook_prim = hex_to_ass_bgr_raw(&cfg.hook.text_color, "00");
    let hook_is_minimal = cfg.hook.style == "minimal_top";
    let hook_border_style = if hook_is_minimal { 1 } else { 3 };
    let hook_outline_col = if hook_is_minimal {
        "&H00000000".to_string()
    } else {
        hex_to_ass_bgr_raw(&cfg.hook.bg_color, "14")
    };
    let hook_outline_w = if hook_is_minimal { 5 } else { 16 };

    // Watermark text style
    let wm_alpha = watermark
        .map(|w| opacity_to_ass_alpha(w.opacity))
        .unwrap_or_else(|| "40".to_string());
    let wm_prim = format!("&H{wm_alpha}FFFFFF");
    let wm_outline = format!("&H{wm_alpha}000000");
    let wm_font_size = watermark
        .map(|w| ((w.scale_pct.clamp(8, 45) as f64) * 2.1).round() as u32)
        .unwrap_or(36);

    let mut out = String::new();
    let _ = writeln!(out, "[Script Info]");
    let _ = writeln!(out, "ScriptType: v4.00+");
    let _ = writeln!(out, "PlayResX: {play_res_x}");
    let _ = writeln!(out, "PlayResY: {play_res_y}");
    let _ = writeln!(out, "ScaledBorderAndShadow: yes");
    let _ = writeln!(out);
    let _ = writeln!(out, "[V4+ Styles]");
    let _ = writeln!(
        out,
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding"
    );
    let _ = writeln!(
        out,
        "Style: Default,{},{},{},{},{},&H80000000,{},{},0,0,100,100,0,0,{},{},{},5,40,40,40,1",
        font_name,
        font_px,
        prim_style,
        prim_style,
        cap_outline_col,
        bold_flag,
        italic_flag,
        border_style,
        cap_outline_w,
        cfg.shadow_depth.min(10)
    );
    if anim == "word_box" {
        let _ = writeln!(
            out,
            "Style: WordBox,{},{},{},{},{},&H00000000,{},{},0,0,100,100,0,0,3,{},0,5,40,40,40,1",
            font_name, font_px, prim_style, prim_style, hi_style, bold_flag, italic_flag, wordbox_pad
        );
    }
    if reveal == "karaoke_sweep" {
        let kara_prim = if cfg.highlight_enabled { &hi_style } else { &prim_style };
        let _ = writeln!(
            out,
            "Style: Karaoke,{},{},{},{},{},&H80000000,{},{},0,0,100,100,0,0,1,{},{},5,40,40,40,1",
            font_name,
            font_px,
            kara_prim,
            prim_style,
            out_style,
            bold_flag,
            italic_flag,
            cfg.outline_width,
            cfg.shadow_depth.min(10)
        );
    }
    if anim == "comic" {
        let _ = writeln!(
            out,
            "Style: ComicFrame,{},{},{},{},{},{},{},{},0,0,100,100,0,0,3,{},{},5,40,40,40,1",
            font_name, font_px, prim_style, prim_style, out_style, hi_style, bold_flag, italic_flag, comic_frame_w, comic_shadow_d
        );
        let _ = writeln!(
            out,
            "Style: ComicFill,{},{},{},{},{},&H00000000,{},{},0,0,100,100,0,0,3,{},0,5,40,40,40,1",
            font_name, font_px, prim_style, prim_style, comic_fill_style, bold_flag, italic_flag, comic_pad
        );
        let _ = writeln!(
            out,
            "Style: ComicText,{},{},{},{},&H00000000,&H00000000,{},{},0,0,100,100,0,0,1,0,0,5,40,40,40,1",
            font_name, font_px, prim_style, prim_style, bold_flag, italic_flag
        );
    }
    let _ = writeln!(
        out,
        "Style: Hook,{},{},{},{},{},&H80000000,-1,0,0,0,100,100,0,0,{},{},0,5,60,60,40,1",
        font_name,
        cfg.hook.font_size.clamp(24, 140),
        hook_prim,
        hook_prim,
        hook_outline_col,
        hook_border_style,
        hook_outline_w
    );
    let _ = writeln!(
        out,
        "Style: Watermark,Inter,{},{},{},{},&H00000000,-1,0,0,0,100,100,0,0,1,2,1,5,24,24,24,1",
        wm_font_size, wm_prim, wm_prim, wm_outline
    );
    let _ = writeln!(out);
    let _ = writeln!(out, "[Events]");
    let _ = writeln!(
        out,
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"
    );

    if clip_end <= clip_start {
        return out;
    }
    let clip_dur = clip_end - clip_start;

    // 1. Word-level / Segment Captions
    if cfg.enabled {
        if let Some(tr) = transcript {
            let cx = play_res_x / 2;
            let cy = ((play_res_y as f64) * (cfg.y_percent.clamp(10, 92) as f64) / 100.0)
                .round() as u32;

            if reveal == "segment_static" {
                for seg in &tr.segments {
                    if seg.end <= clip_start || seg.start >= clip_end {
                        continue;
                    }
                    let rel_start = (seg.start - clip_start).clamp(0.0, clip_dur);
                    let rel_end = (seg.end - clip_start).clamp(rel_start, clip_dur);
                    if rel_end <= rel_start {
                        continue;
                    }
                    let raw = if cfg.uppercase {
                        seg.text.trim().to_uppercase()
                    } else {
                        seg.text.trim().to_string()
                    };
                    if raw.is_empty() {
                        continue;
                    }
                    let wrapped = wrap_segment_lines(&raw, 25);
                    if wrapped.is_empty() {
                        continue;
                    }
                    let escaped = wrapped
                        .iter()
                        .map(|l| escape_ass_text(l))
                        .collect::<Vec<_>>()
                        .join("\\N");
                    let fade_tag = if anim == "fade" { "\\fad(200,150)" } else { "" };
                    let _ = writeln!(
                        out,
                        "Dialogue: 0,{},{},Default,,0,0,0,,{{\\an5\\pos({cx},{cy}){fade_tag}}}{escaped}",
                        format_ass_time(rel_start),
                        format_ass_time(rel_end),
                    );
                }
            } else {
                let mut words: Vec<TranscriptWord> = Vec::new();
                for seg in &tr.segments {
                    if seg.end < clip_start || seg.start > clip_end {
                        continue;
                    }
                    for w in &seg.words {
                        if w.end >= clip_start && w.start <= clip_end && !w.word.trim().is_empty() {
                            words.push(w.clone());
                        }
                    }
                }

                if !words.is_empty() {
                    if reveal == "per_word" {
                        for (word_idx, w) in words.iter().enumerate() {
                            let Some((rel_start, rel_end)) =
                                word_rel_times(w, words.get(word_idx + 1), clip_start, clip_dur)
                            else {
                                continue;
                            };
                            let escaped = format_word_text(&w.word, cfg.uppercase);
                            let line_text = if anim == "slam" {
                                let tilt = if word_idx % 2 == 0 { -3 } else { 3 };
                                let col = if cfg.highlight_enabled && is_slam_highlight_word(&w.word)
                                {
                                    &hi_tag
                                } else {
                                    &prim_tag
                                };
                                format!(
                                    "{{\\an5\\pos({cx},{cy})\\frz{tilt}\\c{col}\\shad5\\fscx190\\fscy190\\alpha&HA0&\\blur8\\t(0,110,1.6,\\fscx96\\fscy96\\alpha&H00&\\blur0)\\t(110,170,\\fscx106\\fscy94)\\t(170,240,\\fscx100\\fscy100)}}{escaped}"
                                )
                            } else {
                                let col = if cfg.highlight_enabled { &hi_tag } else { &prim_tag };
                                if anim == "pop" {
                                    format!(
                                        "{{\\an5\\pos({cx},{cy})\\c{col}\\fscx60\\fscy60\\t(0,80,1.4,\\fscx112\\fscy112)\\t(80,160,\\fscx100\\fscy100)}}{escaped}"
                                    )
                                } else {
                                    format!("{{\\an5\\pos({cx},{cy})\\c{col}}}{escaped}")
                                }
                            };
                            let _ = writeln!(
                                out,
                                "Dialogue: 0,{},{},Default,,0,0,0,,{}",
                                format_ass_time(rel_start),
                                format_ass_time(rel_end),
                                line_text
                            );
                        }
                    } else if reveal == "karaoke_sweep" {
                        let max_per_line = cfg.max_words_per_line.clamp(1, 6) as usize;
                        for chunk in words.chunks(max_per_line) {
                            let Some((chunk_start, _)) =
                                word_rel_times(&chunk[0], chunk.get(1), clip_start, clip_dur)
                            else {
                                continue;
                            };
                            let last_idx = chunk.len() - 1;
                            let Some((_, chunk_end)) =
                                word_rel_times(&chunk[last_idx], None, clip_start, clip_dur)
                            else {
                                continue;
                            };
                            if chunk_end <= chunk_start {
                                continue;
                            }
                            let mut line_text = format!("{{\\an5\\pos({cx},{cy})}}");
                            for (idx, w) in chunk.iter().enumerate() {
                                if idx > 0 {
                                    line_text.push(' ');
                                }
                                let (ws, we) = word_rel_times(w, chunk.get(idx + 1), clip_start, clip_dur)
                                    .unwrap_or((chunk_start, chunk_end));
                                let dur_cs = (((we - ws) * 100.0).round() as u64).max(1);
                                let escaped = format_word_text(&w.word, cfg.uppercase);
                                if anim == "bump" {
                                    let t0 = ((ws - chunk_start) * 1000.0).round().max(0.0) as u64;
                                    let t1 = t0 + 70;
                                    let t2 = t0 + 150;
                                    let _ = write!(
                                        line_text,
                                        "{{\\fscy100\\t({t0},{t1},1.2,\\fscy120)\\t({t1},{t2},\\fscy100)\\kf{dur_cs}}}{escaped}"
                                    );
                                } else {
                                    let _ = write!(line_text, "{{\\kf{dur_cs}}}{escaped}");
                                }
                            }
                            let _ = writeln!(
                                out,
                                "Dialogue: 0,{},{},Karaoke,,0,0,0,,{}",
                                format_ass_time(chunk_start),
                                format_ass_time(chunk_end),
                                line_text
                            );
                        }
                    } else {
                        let max_per_line = cfg.max_words_per_line.clamp(1, 6) as usize;
                        let pop_scale = if anim == "clean" || anim == "none" {
                            100
                        } else {
                            cfg.active_scale_pct.clamp(100, 150)
                        };

                        for (chunk_idx, chunk) in words.chunks(max_per_line).enumerate() {
                            for (active_idx, active_word) in chunk.iter().enumerate() {
                                let Some((rel_start, rel_end)) = word_rel_times(
                                    active_word,
                                    chunk.get(active_idx + 1),
                                    clip_start,
                                    clip_dur,
                                ) else {
                                    continue;
                                };
                                let st_str = format_ass_time(rel_start);
                                let en_str = format_ass_time(rel_end);

                                if anim == "word_box" {
                                    let mut bg_line = format!("{{\\an5\\pos({cx},{cy})}}");
                                    let mut fg_line = format!("{{\\an5\\pos({cx},{cy})}}");
                                    for (idx, w) in chunk.iter().enumerate() {
                                        if idx > 0 {
                                            bg_line.push_str("  ");
                                            fg_line.push_str("  ");
                                        }
                                        let escaped = format_word_text(&w.word, cfg.uppercase);
                                        if idx == active_idx {
                                            let _ = write!(
                                                bg_line,
                                                "{{\\1a&HFF&\\3a&HFF&}}{escaped}{{\\1a&H00&\\3a&H00&}}"
                                            );
                                            let _ = write!(
                                                fg_line,
                                                "{{\\c{prim_tag}\\3c{hi_tag}\\3a&H00&\\fscx85\\fscy85\\t(0,90,1.4,\\fscx112\\fscy112)\\t(90,170,\\fscx106\\fscy106)}}{escaped}{{\\1a&HFF&\\3a&HFF&\\fscx100\\fscy100}}"
                                            );
                                        } else {
                                            let _ = write!(bg_line, "{{\\c{prim_tag}}}{escaped}");
                                            let _ = write!(fg_line, "{{\\1a&HFF&\\3a&HFF&}}{escaped}");
                                        }
                                    }
                                    let _ = writeln!(out, "Dialogue: 0,{st_str},{en_str},Default,,0,0,0,,{bg_line}");
                                    let _ = writeln!(out, "Dialogue: 1,{st_str},{en_str},WordBox,,0,0,0,,{fg_line}");
                                } else if anim == "comic" {
                                    let tilt = if chunk_idx % 2 == 0 { 2 } else { -2 };
                                    let bounce = if active_idx == 0 {
                                        "\\fscx70\\fscy70\\t(0,90,1.4,\\fscx108\\fscy108)\\t(90,170,\\fscx100\\fscy100)"
                                    } else {
                                        ""
                                    };
                                    let joined: String = chunk
                                        .iter()
                                        .enumerate()
                                        .map(|(i, w)| {
                                            let e = format_word_text(&w.word, cfg.uppercase);
                                            if i == 0 { e } else { format!(" {e}") }
                                        })
                                        .collect();
                                    let _ = writeln!(
                                        out,
                                        "Dialogue: 0,{st_str},{en_str},ComicFrame,,0,0,0,,{{\\an5\\pos({cx},{cy})\\frz{tilt}\\1a&HFF&{bounce}}}{joined}"
                                    );
                                    let _ = writeln!(
                                        out,
                                        "Dialogue: 1,{st_str},{en_str},ComicFill,,0,0,0,,{{\\an5\\pos({cx},{cy})\\frz{tilt}\\1a&HFF&{bounce}}}{joined}"
                                    );
                                    let mut fg = format!("{{\\an5\\pos({cx},{cy})\\frz{tilt}{bounce}}}");
                                    for (idx, w) in chunk.iter().enumerate() {
                                        if idx > 0 {
                                            fg.push(' ');
                                        }
                                        let escaped = format_word_text(&w.word, cfg.uppercase);
                                        let col = if cfg.highlight_enabled && idx == active_idx {
                                            &hi_tag
                                        } else {
                                            &prim_tag
                                        };
                                        let _ = write!(fg, "{{\\c{col}}}{escaped}");
                                    }
                                    let _ = writeln!(out, "Dialogue: 2,{st_str},{en_str},ComicText,,0,0,0,,{fg}");
                                } else if anim == "glow" && cfg.style_preset == "glow" {
                                    let halo_bord = ((font_px as f64) * 0.146).round().max(4.0) as u32;
                                    let halo_blur = ((font_px as f64) * 0.125).round().max(4.0) as u32;
                                    let fade_in = if active_idx == 0 { "\\fad(120,0)" } else { "" };
                                    let mut halo = format!("{{\\an5\\pos({cx},{cy})}}");
                                    let mut fg = format!("{{\\an5\\pos({cx},{cy}){fade_in}}}");
                                    for (idx, w) in chunk.iter().enumerate() {
                                        if idx > 0 {
                                            halo.push(' ');
                                            fg.push(' ');
                                        }
                                        let escaped = format_word_text(&w.word, cfg.uppercase);
                                        if idx == active_idx && cfg.highlight_enabled {
                                            let _ = write!(
                                                halo,
                                                "{{\\alpha&H60&\\1c{hi_tag}\\3c{hi_tag}\\bord{halo_bord}\\blur{halo_blur}\\t(0,90,1.5,\\fscx118\\fscy118)\\t(90,170,\\fscx112\\fscy112)}}{escaped}{{\\alpha&HFF&\\fscx100\\fscy100}}"
                                            );
                                            let _ = write!(
                                                fg,
                                                "{{\\1c{hi_tag}\\shad4\\t(0,90,1.5,\\fscx118\\fscy118)\\t(90,170,\\fscx112\\fscy112)}}{escaped}{{\\1c{prim_tag}\\fscx100\\fscy100}}"
                                            );
                                        } else {
                                            let _ = write!(halo, "{{\\alpha&HFF&}}{escaped}");
                                            let _ = write!(fg, "{{\\1c{prim_tag}\\shad4}}{escaped}");
                                        }
                                    }
                                    let _ = writeln!(out, "Dialogue: 0,{st_str},{en_str},Default,,0,0,0,,{halo}");
                                    let _ = writeln!(out, "Dialogue: 1,{st_str},{en_str},Default,,0,0,0,,{fg}");
                                } else if anim == "neon" {
                                    let bloom_bord = ((font_px as f64) * 0.10).round().max(4.0) as u32;
                                    let bloom_blur = ((font_px as f64) * 0.115).round().max(4.0) as u32;
                                    let entry_blur = if active_idx == 0 {
                                        "\\blur6\\t(0,160,\\blur0)"
                                    } else {
                                        ""
                                    };
                                    let mut bloom = format!("{{\\an5\\pos({cx},{cy})}}");
                                    let mut core = format!("{{\\an5\\pos({cx},{cy})}}");
                                    for (idx, w) in chunk.iter().enumerate() {
                                        if idx > 0 {
                                            bloom.push(' ');
                                            core.push(' ');
                                        }
                                        let escaped = format_word_text(&w.word, cfg.uppercase);
                                        if idx == active_idx && cfg.highlight_enabled {
                                            let _ = write!(
                                                bloom,
                                                "{{\\alpha&H40&\\1c{hi_tag}\\3c{hi_tag}\\bord{bloom_bord}\\blur{bloom_blur}\\t(0,120,\\fscx112\\fscy112)}}{escaped}{{\\fscx100\\fscy100}}"
                                            );
                                            let _ = write!(
                                                core,
                                                "{{\\1c&HFFFFFF&\\bord2\\3c&H402000&{entry_blur}\\t(0,120,\\fscx112\\fscy112)}}{escaped}{{\\fscx100\\fscy100}}"
                                            );
                                        } else {
                                            let _ = write!(
                                                bloom,
                                                "{{\\alpha&H40&\\1c{out_tag}\\3c{out_tag}\\bord{bloom_bord}\\blur{bloom_blur}}}{escaped}"
                                            );
                                            let _ = write!(
                                                core,
                                                "{{\\1c&HFFFFFF&\\bord2\\3c&H402000&{entry_blur}}}{escaped}"
                                            );
                                        }
                                    }
                                    let _ = writeln!(out, "Dialogue: 0,{st_str},{en_str},Default,,0,0,0,,{bloom}");
                                    let _ = writeln!(out, "Dialogue: 1,{st_str},{en_str},Default,,0,0,0,,{core}");
                                } else {
                                    let mut line_text = format!("{{\\an5\\pos({cx},{cy})}}");
                                    for (idx, w) in chunk.iter().enumerate() {
                                        if idx > 0 {
                                            line_text.push(' ');
                                        }
                                        let escaped = format_word_text(&w.word, cfg.uppercase);
                                        let active_col = if cfg.highlight_enabled {
                                            &hi_tag
                                        } else {
                                            &prim_tag
                                        };
                                        if idx == active_idx {
                                            if anim == "box" {
                                                let _ = write!(
                                                    line_text,
                                                    "{{\\c{active_col}\\3c{box_tag}\\3a&H00&\\fscx{pop_scale}\\fscy{pop_scale}}}{escaped}{{\\c{prim_tag}\\3a&HFF&\\fscx100\\fscy100}}"
                                                );
                                            } else if anim == "glow" {
                                                let _ = write!(
                                                    line_text,
                                                    "{{\\c{active_col}\\blur5\\3c{active_col}\\fscx{pop_scale}\\fscy{pop_scale}}}{escaped}{{\\c{prim_tag}\\blur0\\fscx100\\fscy100}}"
                                                );
                                            } else {
                                                let _ = write!(
                                                    line_text,
                                                    "{{\\c{active_col}\\fscx{pop_scale}\\fscy{pop_scale}}}{escaped}{{\\c{prim_tag}\\fscx100\\fscy100}}"
                                                );
                                            }
                                        } else if anim == "box" && cfg.box_opacity <= 0.05 {
                                            let _ = write!(
                                                line_text,
                                                "{{\\c{prim_tag}\\3a&HFF&\\fscx100\\fscy100}}{escaped}"
                                            );
                                        } else {
                                            let _ = write!(
                                                line_text,
                                                "{{\\c{prim_tag}\\fscx100\\fscy100}}{escaped}"
                                            );
                                        }
                                    }
                                    let _ = writeln!(
                                        out,
                                        "Dialogue: 0,{st_str},{en_str},Default,,0,0,0,,{line_text}"
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Hook Style Banner (shown for first `hook.duration_sec` of clip; PNG overlay styles skip ASS).
    // Layer 4 places Hook strictly above Watermark (layer 0) and multi-layer subtitles (0..=2).
    if cfg.hook.enabled && !cfg.hook.uses_png_overlay() {
        let hook_raw = if cfg.hook.text.trim().is_empty() {
            clip_title.trim()
        } else {
            cfg.hook.text.trim()
        };
        if !hook_raw.is_empty() {
            let hook_min = 0.5_f64.min(clip_dur);
            let hook_dur = cfg.hook.duration_sec.clamp(hook_min, clip_dur);
            let cx = play_res_x / 2;
            let cy = ((play_res_y as f64) * (cfg.hook.y_percent.clamp(6, 88) as f64) / 100.0)
                .round() as u32;
            let escaped_hook = escape_ass_text(hook_raw);
            let _ = writeln!(
                out,
                "Dialogue: 4,0:00:00.00,{},Hook,,0,0,0,,{{\\an5\\pos({cx},{cy})}}{escaped_hook}",
                format_ass_time(hook_dur)
            );
        }
    }

    // 3. Text Watermark Overlay (Layer 0 so Hook renders cleanly on top)
    if let Some(wm) = watermark {
        if wm.enabled && wm.kind == "text" && !wm.text.trim().is_empty() {
            let m = wm.margin_px.min(200);
            let (an, wx, wy) = match wm.position.as_str() {
                "top_left" => (7, m, m),
                "bottom_left" => (1, m, play_res_y.saturating_sub(m)),
                "bottom_right" => (3, play_res_x.saturating_sub(m), play_res_y.saturating_sub(m)),
                "center" => (5, play_res_x / 2, play_res_y / 2),
                _ => (9, play_res_x.saturating_sub(m), m), // top_right
            };
            let escaped_wm = escape_ass_text(wm.text.trim());
            let _ = writeln!(
                out,
                "Dialogue: 0,0:00:00.00,{},Watermark,,0,0,0,,{{\\an{an}\\pos({wx},{wy})}}{escaped_wm}",
                format_ass_time(clip_dur)
            );
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{HookConfig, TranscriptSegment};

    #[test]
    fn converts_hex_to_ass_bgr() {
        assert_eq!(hex_to_ass_bgr("#FFE600"), "&H0000E6FF&");
        assert_eq!(hex_to_ass_bgr("#112233"), "&H00332211&");
        assert_eq!(hex_to_ass_bgr("invalid"), "&H00FFFFFF&");
        assert_eq!(opacity_to_ass_alpha(1.0), "00");
        assert_eq!(opacity_to_ass_alpha(0.0), "FF");
    }

    #[test]
    fn formats_ass_timestamps_without_centisecond_overflow() {
        assert_eq!(format_ass_time(0.0), "0:00:00.00");
        assert_eq!(format_ass_time(65.432), "0:01:05.43");
        assert_eq!(format_ass_time(1.999), "0:00:02.00");
    }

    #[test]
    fn generates_clip_relative_word_highlighted_dialogues() {
        let tr = Transcript {
            language: "en".into(),
            duration_sec: 120.0,
            segments: vec![TranscriptSegment {
                id: 0,
                start: 10.0,
                end: 13.0,
                text: "Clutch {play} now".into(),
                words: vec![
                    TranscriptWord {
                        word: "Clutch".into(),
                        start: 10.0,
                        end: 10.8,
                        probability: 0.99,
                    },
                    TranscriptWord {
                        word: "{play}".into(),
                        start: 10.9,
                        end: 11.6,
                        probability: 0.99,
                    },
                    TranscriptWord {
                        word: "now".into(),
                        start: 11.7,
                        end: 12.4,
                        probability: 0.99,
                    },
                ],
            }],
        };
        let cfg = CaptionConfig::default();
        let ass = generate_ass_subtitles(&tr, 10.0, 15.0, &cfg, 1080, 1920);
        assert!(ass.contains("PlayResX: 1080"));
        assert!(ass.contains("PlayResY: 1920"));
        assert!(ass.contains("Dialogue: 0,0:00:00.00,0:00:00.90,Default"));
        assert!(ass.contains("\\{PLAY\\}"));
        assert!(ass.contains("&H0000E6FF&"));
    }

    #[test]
    fn returns_empty_events_when_disabled_or_out_of_range() {
        let tr = Transcript {
            language: "en".into(),
            duration_sec: 20.0,
            segments: vec![],
        };
        let mut cfg = CaptionConfig::default();
        cfg.enabled = false;
        let ass = generate_ass_subtitles(&tr, 0.0, 10.0, &cfg, 1080, 1920);
        assert!(!ass.contains("Dialogue:"));
    }

    #[test]
    fn emits_hook_banner_box_captions_and_text_watermark() {
        let mut cfg = CaptionConfig::default();
        cfg.enabled = false;
        cfg.animation_mode = "box".to_string();
        cfg.hook = HookConfig {
            enabled: true,
            text: "WAIT FOR THE END!".to_string(),
            style: "red_pill".to_string(),
            duration_sec: 3.0,
            y_percent: 18,
            font_size: 52,
            bg_color: "#EF4444".to_string(),
            text_color: "#FFFFFF".to_string(),
            ..HookConfig::default()
        };
        let wm = WatermarkConfig {
            enabled: true,
            kind: "text".to_string(),
            text: "@MyChannel".to_string(),
            image_path: String::new(),
            position: "bottom_left".to_string(),
            opacity: 0.5,
            scale_pct: 18,
            margin_px: 40,
        };
        let ass = generate_ass_overlay(None, 0.0, 10.0, "Fallback", &cfg, Some(&wm), 1080, 1920);
        assert!(ass.contains("Dialogue: 4,0:00:00.00,0:00:03.00,Hook"));
        assert!(ass.contains("WAIT FOR THE END!"));
        assert!(ass.contains("Dialogue: 0,0:00:00.00,0:00:10.00,Watermark"));
        assert!(ass.contains("\\an1\\pos(40,1880)"));
        assert!(ass.contains("@MyChannel"));
    }

    #[test]
    fn handles_word_near_clip_end_without_clamp_panic() {
        let tr = Transcript {
            language: "id".into(),
            duration_sec: 400.0,
            segments: vec![TranscriptSegment {
                id: 0,
                start: 358.0,
                end: 359.35,
                text: "Ini".into(),
                words: vec![
                    TranscriptWord {
                        word: "ya".into(),
                        start: 358.5,
                        end: 359.0,
                        probability: 0.99,
                    },
                    TranscriptWord {
                        word: "Ini".into(),
                        start: 359.18,
                        end: 359.31,
                        probability: 0.98,
                    },
                ],
            }],
        };
        let cfg = CaptionConfig::default();
        let ass = generate_ass_overlay(Some(&tr), 337.2, 359.2, "Clip 4", &cfg, None, 1080, 1920);
        assert!(ass.contains("INI"));

        let mut short_cfg = CaptionConfig::default();
        short_cfg.hook.enabled = true;
        short_cfg.hook.text = "Short".into();
        let short_ass = generate_ass_overlay(Some(&tr), 358.9, 359.2, "Short", &short_cfg, None, 1080, 1920);
        assert!(short_ass.contains("Short"));
    }

    #[test]
    fn skips_ass_hook_dialogue_for_png_overlay_styles() {
        for style in ["sticker", "sticker_label", "comic", "punchline", "gradient", "note"] {
            let mut cfg = CaptionConfig::default();
            cfg.enabled = false;
            cfg.hook.enabled = true;
            cfg.hook.style = style.to_string();
            cfg.hook.text = "KENAPA VIRAL?".to_string();
            let ass = generate_ass_overlay(None, 0.0, 10.0, "Fallback", &cfg, None, 1080, 1920);
            assert!(!ass.contains(",Hook,"), "style {style} must not emit ASS Hook dialogue");
            assert!(!ass.contains("Dialogue: 4,"));
            assert!(!ass.contains("KENAPA VIRAL?"));
        }
    }

    #[test]
    fn generates_all_nine_loka_clip_subtitle_styles() {
        let tr = Transcript {
            language: "id".into(),
            duration_sec: 30.0,
            segments: vec![TranscriptSegment {
                id: 0,
                start: 0.0,
                end: 3.0,
                text: "Ini bikin viral sekali".into(),
                words: vec![
                    TranscriptWord { word: "Ini".into(), start: 0.0, end: 0.5, probability: 0.99 },
                    TranscriptWord { word: "bikin".into(), start: 0.5, end: 1.0, probability: 0.99 },
                    TranscriptWord { word: "viral".into(), start: 1.0, end: 1.8, probability: 0.99 },
                ],
            }],
        };

        let cases: Vec<(&str, &str, &str, u32, &str)> = vec![
            ("tiktok_viral", "chunk_karaoke", "none", 3, "Dialogue: 0,"),
            ("box_pop", "chunk_karaoke", "word_box", 3, "Style: WordBox,"),
            ("classic_karaoke", "karaoke_sweep", "bump", 3, "\\kf"),
            ("comic", "chunk_karaoke", "comic", 3, "Style: ComicFrame,"),
            ("glow", "chunk_karaoke", "glow", 2, "\\alpha&H60&"),
            ("minimalist", "segment_static", "fade", 0, "\\fad(200,150)"),
            ("neon", "chunk_karaoke", "neon", 2, "\\3c&H402000&"),
            ("slam", "per_word", "slam", 1, "\\fscx190\\fscy190"),
            ("word_pop", "per_word", "pop", 1, "\\fscx60\\fscy60"),
        ];

        for (preset, reveal, anim, words_per_line, expected) in cases {
            let mut cfg = CaptionConfig::default();
            cfg.style_preset = preset.to_string();
            cfg.reveal_mode = reveal.to_string();
            cfg.animation_mode = anim.to_string();
            cfg.max_words_per_line = words_per_line;
            cfg.box_opacity = if preset == "minimalist" { 0.62 } else { 0.0 };
            let ass = generate_ass_overlay(Some(&tr), 0.0, 5.0, "Clip", &cfg, None, 1080, 1920);
            assert!(
                ass.contains(expected),
                "preset {preset} expected `{expected}` in ASS output:\n{ass}"
            );
        }
    }
}
