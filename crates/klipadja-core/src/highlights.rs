use crate::audio_signals::{extract_top_signal_peaks, max_signal_in_range, EngagementSignals};
use crate::models::{HeatmapPoint, HighlightCandidate, HighlightOptions, Transcript};
use serde::Deserialize;
use std::fmt::Write;

#[derive(Debug, Clone, PartialEq)]
pub struct TranscriptWindow {
    pub start_sec: f64,
    pub end_sec: f64,
    pub prompt_text: String,
}

/// Splits a transcript of arbitrary length into overlapping windows (e.g., 600s with 60s overlap)
/// so long VODs/podcasts can produce unlimited clips without overflowing LLM context limits.
pub fn build_sliding_windows(
    transcript: &Transcript,
    window_sec: f64,
    overlap_sec: f64,
) -> Vec<TranscriptWindow> {
    if transcript.segments.is_empty() {
        return Vec::new();
    }
    let w = window_sec.max(30.0);
    let step = (w - overlap_sec.clamp(0.0, w * 0.5)).max(15.0);
    let total_end = transcript
        .duration_sec
        .max(transcript.segments.last().map_or(0.0, |s| s.end));

    let mut windows = Vec::new();
    let mut cursor = 0.0_f64;

    loop {
        let win_end = (cursor + w).min(total_end);
        let mut prompt = String::new();
        for seg in &transcript.segments {
            if seg.end >= cursor && seg.start <= win_end {
                let _ = writeln!(prompt, "[{:.1}-{:.1}] {}", seg.start, seg.end, seg.text.trim());
            }
        }
        if !prompt.trim().is_empty() {
            windows.push(TranscriptWindow {
                start_sec: cursor,
                end_sec: win_end,
                prompt_text: prompt,
            });
        }
        if win_end >= total_end {
            break;
        }
        cursor += step;
    }

    windows
}

pub fn interval_iou(a_start: f64, a_end: f64, b_start: f64, b_end: f64) -> f64 {
    let inter_start = a_start.max(b_start);
    let inter_end = a_end.min(b_end);
    let inter = (inter_end - inter_start).max(0.0);
    if inter == 0.0 {
        return 0.0;
    }
    let union = (a_end - a_start).max(0.0) + (b_end - b_start).max(0.0) - inter;
    if union <= 0.0 {
        0.0
    } else {
        inter / union
    }
}

/// Deduplicates overlapping candidates by `hook_score` descending, keeping unlimited clips
/// when `max_clips` is `None`, then sorts chronologically by `start_sec`.
pub fn deduplicate_candidates(
    mut candidates: Vec<HighlightCandidate>,
    iou_threshold: f64,
    max_clips: Option<usize>,
) -> Vec<HighlightCandidate> {
    candidates.sort_by(|a, b| {
        b.hook_score
            .partial_cmp(&a.hook_score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut kept: Vec<HighlightCandidate> = Vec::new();
    for cand in candidates {
        let overlaps = kept
            .iter()
            .any(|k| interval_iou(k.start_sec, k.end_sec, cand.start_sec, cand.end_sec) > iou_threshold);
        if !overlaps {
            kept.push(cand);
            if let Some(limit) = max_clips {
                if kept.len() >= limit {
                    break;
                }
            }
        }
    }

    kept.sort_by(|a, b| {
        a.start_sec
            .partial_cmp(&b.start_sec)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    kept
}

const HOOK_KEYWORDS: &[&str] = &[
    // English viral & hook cues
    "why",
    "how",
    "secret",
    "never",
    "always",
    "mistake",
    "crazy",
    "insane",
    "wait",
    "watch",
    "actually",
    "truth",
    "problem",
    "broken",
    "best",
    "worst",
    "stop",
    "unpopular",
    "plot twist",
    "shocking",
    "literally",
    "nobody",
    // Indonesian viral & hook cues
    "kenapa",
    "rahasia",
    "gila",
    "jangan",
    "jangan pernah",
    "ternyata",
    "fakta",
    "parah",
    "beneran",
    "serius",
    "jujur",
    "salah besar",
    "kesalahan",
    "bocoran",
    "cara",
    "alasan",
    "padahal",
    "bahaya",
    "bukti",
    "viral",
    "gokil",
];

const OPENING_CONTRAST_CUES: &[&str] = &[
    "tapi",
    "padahal",
    "ternyata",
    "jujur",
    "kenapa",
    "jangan",
    "but",
    "however",
    "actually",
    "wait",
    "nobody",
];

const GAMING_HYPE_KEYWORDS: &[&str] = &[
    "gta",
    "police",
    "cops",
    "wanted",
    "car",
    "crash",
    "exploded",
    "glitch",
    "bug",
    "easter egg",
    "hidden",
    "secret",
    "no way",
    "oh my god",
    "omg",
    "let's go",
    "lets go",
    "holy",
    "wtf",
    "clutch",
    "insane",
    "clip",
    "polisi",
    "mobil",
    "meledak",
    "tabrak",
    "rahasia",
    "anjir",
    "ngakak",
    "gila",
    "parah",
    "gokil",
    "wkwk",
];

fn truncate_chars(text: &str, max_chars: usize) -> String {
    let clean = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() <= max_chars {
        return clean;
    }
    let mut out = String::new();
    for word in clean.split_whitespace() {
        let next_len = if out.is_empty() {
            word.chars().count()
        } else {
            out.chars().count() + 1 + word.chars().count()
        };
        if next_len > max_chars.saturating_sub(3) {
            break;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(word);
    }
    if out.is_empty() {
        clean.chars().take(max_chars.saturating_sub(3)).collect::<String>() + "..."
    } else {
        format!("{out}...")
    }
}

fn make_title(text: &str) -> String {
    let first_clause = text
        .split(['.', '!', '?'])
        .map(str::trim)
        .find(|s| s.split_whitespace().count() >= 3)
        .unwrap_or(text);
    let words: Vec<&str> = first_clause.split_whitespace().take(8).collect();
    if words.is_empty() {
        return "Highlight Clip".to_string();
    }
    let joined = words.join(" ");
    let trimmed = joined.trim_matches(|c: char| !c.is_alphanumeric() && c != '?' && c != '!');
    if trimmed.is_empty() {
        "Highlight Clip".to_string()
    } else {
        truncate_chars(trimmed, 60)
    }
}

fn make_heuristic_description(title: &str, combined: &str, has_heatmap: bool) -> String {
    let summary = truncate_chars(combined, 130);
    let tag = if has_heatmap {
        "#shorts #viral #mostreplayed"
    } else {
        "#shorts #reels #clips"
    };
    if summary.is_empty() || summary.eq_ignore_ascii_case(title) {
        truncate_chars(&format!("{title} {tag}"), 220)
    } else {
        truncate_chars(&format!("{summary} {tag}"), 220)
    }
}

fn synthesize_fallback_description(title: &str, reason: &str) -> String {
    let clean_reason = reason.trim();
    let clean_title = title.trim();
    if !clean_reason.is_empty() && !clean_reason.eq_ignore_ascii_case("LLM selected hook") {
        truncate_chars(&format!("{clean_title} — {clean_reason} #shorts #viral"), 220)
    } else {
        truncate_chars(&format!("{clean_title} #shorts #viral #clips"), 220)
    }
}

/// Builds the system prompt instructing an OpenAI-compatible/BYOK LLM to act as a Shorts viral editor.
pub fn build_viral_system_prompt(
    min_sec: f64,
    max_sec: f64,
    min_score: f64,
    language: &str,
) -> String {
    build_viral_system_prompt_for_preset(min_sec, max_sec, min_score, language, "general")
}

/// Builds the system prompt with optional niche specialization (`"gta6_gaming"` vs `"general"`).
pub fn build_viral_system_prompt_for_preset(
    min_sec: f64,
    max_sec: f64,
    min_score: f64,
    language: &str,
    content_preset: &str,
) -> String {
    let lang = language.trim();
    let lang_rule = if lang.is_empty() || lang.eq_ignore_ascii_case("auto") {
        "Write `title`, `description`, and `reason` in the exact same language as the transcript."
            .to_string()
    } else {
        format!(
            "The transcript spoken language is `{lang}` — write `title`, `description`, and `reason` naturally in `{lang}` (if `id`, use catchy conversational Indonesian)."
        )
    };

    let gaming_rules = if content_preset.trim() == "gta6_gaming" {
        "\n\nGTA 6 / GAMING CLIPPING RULES:\n\
         - Prioritize explosive streamer reactions, screams/laughs, funny physics/glitches/fails, chaotic police chases, car stunts, and hidden secrets/easter eggs/map spots.\n\
         - Prefer tight 15-40s cuts: cut dead air at the start and end immediately on the payoff or reaction peak.\n\
         - When Audio Loudness Spikes, Live Chat Explosion Peaks, or Most-Replayed peaks align with dialogue/action, strongly boost `viral_score`.\n\
         - Tailor `kicker` & `tag` to gaming energy (e.g., kicker: \"GTA 6\", \"EASTER EGG\", \"POLISI\", \"GLITCH\", tag: \"NGAKAK!\", \"INSANE!\", \"CLIP IT!\")."
    } else {
        ""
    };

    format!(
        "You are an elite YouTube Shorts, TikTok, and Reels viral editor.\n\
         Analyze the timestamped transcript and extract ONLY the segments with genuine viral potential.\n\n\
         VIRAL SELECTION CRITERIA:\n\
         1. 0-3s Scroll-Stopping Hook: Must start immediately on a bold claim, curiosity gap, conflict, surprising reveal, funny/emotional reaction, or sharp question. Never start mid-sentence, with filler, greetings, or sponsor reads.\n\
         2. Self-Contained Narrative Arc: Setup -> tension/insight -> payoff/punchline that works standalone for cold viewers.\n\
         3. High Share & Comment Trigger: Debate/hot take, relatable truth, shock, humor, emotional peak, or high-value actionable insight.\n\
         4. Clean Cut Boundaries: Align `start_sec` and `end_sec` with transcript timestamps, duration between {min_sec:.0}s and {max_sec:.0}s.\n\n\
         VIRAL_SCORE RUBRIC (0-100):\n\
         - 90-100: Mega viral potential (instant hook + peak emotion/payoff + strong comment/share trigger).\n\
         - 75-89: High viral potential (strong hook, tight pacing, clear payoff).\n\
         - 60-74: Good engaging clip.\n\
         - Below {min_score:.0}: Weak/average — DO NOT include.{gaming_rules}\n\n\
         OUTPUT REQUIREMENTS:\n\
         - {lang_rule}\n\
         - `title`: Punchy curiosity-driven Shorts title (<= 60 chars, accurate to the clip, no fake clickbait).\n\
         - `kicker`: Very short top sticker ribbon label (1-3 words, <= 26 chars, e.g. \"CERITA\", \"RAHASIA\", \"PODCAST\", \"PLOT TWIST\").\n\
         - `tag`: Very short bottom sticker ribbon label (1-3 words, <= 26 chars, e.g. \"VIRAL!\", \"WAJIB TAU\", \"NGAKAK\", \"SHOCK!\").\n\
         - `description`: Short engaging Shorts description (1-2 crisp sentences that summarize the hook/value or spark comments + 3-5 relevant hashtags, <= 220 chars).\n\
         - `reason`: 1 concise sentence explaining WHY this moment can go viral.\n\
         - Return ONLY valid JSON matching this exact schema (no markdown, no extra prose):\n\
         {{\"clips\":[{{\"start_sec\":12.5,\"end_sec\":48.0,\"viral_score\":88,\"title\":\"...\",\"kicker\":\"...\",\"tag\":\"...\",\"description\":\"... #shorts #viral\",\"reason\":\"...\"}}]}}\n\
         Return {{\"clips\":[]}} if no segment scores >= {min_score:.0}."
    )
}

/// Builds the per-window user prompt including video context and optional YouTube heatmap peaks.
pub fn build_viral_window_user_prompt(
    window: &TranscriptWindow,
    project_title: &str,
    language: &str,
    heatmap: &[HeatmapPoint],
    opts: &HighlightOptions,
) -> String {
    build_viral_window_user_prompt_with_signals(
        window,
        project_title,
        language,
        heatmap,
        &EngagementSignals::default(),
        opts,
    )
}

/// Builds the per-window user prompt with YouTube heatmap, audio loudness spikes, and live-chat peaks.
pub fn build_viral_window_user_prompt_with_signals(
    window: &TranscriptWindow,
    project_title: &str,
    language: &str,
    heatmap: &[HeatmapPoint],
    signals: &EngagementSignals,
    opts: &HighlightOptions,
) -> String {
    let mut peaks: Vec<&HeatmapPoint> = heatmap
        .iter()
        .filter(|h| h.end_time >= window.start_sec && h.start_time <= window.end_sec && h.value >= 0.45)
        .collect();
    peaks.sort_by(|a, b| {
        b.value
            .partial_cmp(&a.value)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    peaks.truncate(5);

    let loud_peaks = extract_top_signal_peaks(
        &signals.loudness_z,
        window.start_sec,
        window.end_sec,
        1.2,
        8,
        5,
    );
    let chat_peaks = extract_top_signal_peaks(
        &signals.chat_z,
        window.start_sec,
        window.end_sec,
        1.2,
        8,
        5,
    );

    let mut out = String::new();
    let title = if project_title.trim().is_empty() {
        "Untitled Video"
    } else {
        project_title.trim()
    };
    let lang = if language.trim().is_empty() {
        "auto"
    } else {
        language.trim()
    };
    let _ = writeln!(out, "Video Title: {title}");
    let _ = writeln!(out, "Spoken Language: {lang}");
    let _ = writeln!(
        out,
        "Window Range: {:.1}s - {:.1}s | Target Clip Duration: {:.0}s - {:.0}s | Minimum Viral Score: {:.0}",
        window.start_sec, window.end_sec, opts.min_sec, opts.max_sec, opts.min_score
    );
    if !peaks.is_empty() {
        let peak_strs: Vec<String> = peaks
            .iter()
            .map(|p| format!("[{:.1}-{:.1}s: {:.0}%]", p.start_time, p.end_time, p.value * 100.0))
            .collect();
        let _ = writeln!(
            out,
            "YouTube Most-Replayed Peaks in Window: {}",
            peak_strs.join(", ")
        );
    }
    if !loud_peaks.is_empty() {
        let s: Vec<String> = loud_peaks
            .iter()
            .map(|p| format!("[{:.1}-{:.1}s: z={:.1}]", p.start_sec, p.end_sec, p.z_score))
            .collect();
        let _ = writeln!(out, "Audio Loudness Spikes in Window: {}", s.join(", "));
    }
    if !chat_peaks.is_empty() {
        let s: Vec<String> = chat_peaks
            .iter()
            .map(|p| format!("[{:.1}-{:.1}s: z={:.1}]", p.start_sec, p.end_sec, p.z_score))
            .collect();
        let _ = writeln!(out, "Live Chat Explosion Peaks in Window: {}", s.join(", "));
    }
    let _ = writeln!(out, "\nTranscript:");
    out.push_str(&window.prompt_text);
    out
}

/// Snaps LLM-chosen boundaries to nearby transcript segment boundaries (within ±2.5s)
/// when doing so preserves a valid duration inside `[min_sec, max_sec * 1.25]`.
pub fn snap_candidate_to_transcript(
    cand: &mut HighlightCandidate,
    transcript: &Transcript,
    min_sec: f64,
    max_sec: f64,
) {
    if transcript.segments.is_empty() {
        return;
    }
    const MAX_SNAP_DELTA: f64 = 2.5;

    let best_start = transcript
        .segments
        .iter()
        .map(|s| s.start)
        .filter(|&st| (st - cand.start_sec).abs() <= MAX_SNAP_DELTA)
        .min_by(|a, b| {
            (a - cand.start_sec)
                .abs()
                .partial_cmp(&(b - cand.start_sec).abs())
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .unwrap_or(cand.start_sec);

    let best_end = transcript
        .segments
        .iter()
        .map(|s| s.end)
        .filter(|&en| (en - cand.end_sec).abs() <= MAX_SNAP_DELTA)
        .min_by(|a, b| {
            (a - cand.end_sec)
                .abs()
                .partial_cmp(&(b - cand.end_sec).abs())
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .unwrap_or(cand.end_sec);

    let snapped_dur = best_end - best_start;
    let min_bound = min_sec.max(3.0);
    let max_bound = max_sec.max(min_bound) * 1.25;
    if best_end > best_start && snapped_dur >= min_bound && snapped_dur <= max_bound {
        cand.start_sec = (best_start * 1000.0).round() / 1000.0;
        cand.end_sec = (best_end * 1000.0).round() / 1000.0;
    }
}

/// Discovers unlimited highlight candidates offline using transcript density, opening hook cues,
/// sentence boundary awareness, and optional YouTube Most Replayed heatmap peaks.
pub fn discover_heuristic_highlights(
    transcript: &Transcript,
    heatmap: &[HeatmapPoint],
    opts: &HighlightOptions,
) -> Vec<HighlightCandidate> {
    discover_heuristic_highlights_with_signals(
        transcript,
        heatmap,
        &EngagementSignals::default(),
        opts,
    )
}

/// Discovers unlimited highlight candidates offline combining transcript density, opening hooks,
/// optional YouTube heatmap peaks, audio loudness spikes, and live-chat explosion peaks.
pub fn discover_heuristic_highlights_with_signals(
    transcript: &Transcript,
    heatmap: &[HeatmapPoint],
    signals: &EngagementSignals,
    opts: &HighlightOptions,
) -> Vec<HighlightCandidate> {
    if transcript.segments.is_empty() {
        return Vec::new();
    }
    let min_sec = opts.min_sec.max(5.0);
    let max_sec = opts.max_sec.max(min_sec + 5.0);
    let target_mid = (min_sec + max_sec) * 0.5;
    let is_gaming = opts.content_preset.trim() == "gta6_gaming";

    let mut raw: Vec<HighlightCandidate> = Vec::new();
    let segs = &transcript.segments;

    for i in 0..segs.len() {
        let start = segs[i].start;
        let mut end = segs[i].end;
        let mut word_count = segs[i].text.split_whitespace().count();
        let mut combined = segs[i].text.trim().to_string();
        let mut opening_text = segs[i].text.trim().to_string();
        let mut j = i + 1;

        while j < segs.len() {
            let next_end = segs[j].end;
            let next_dur = next_end - start;
            if next_dur > max_sec {
                break;
            }
            if !combined.is_empty() {
                combined.push(' ');
            }
            let seg_txt = segs[j].text.trim();
            combined.push_str(seg_txt);
            if next_end - start <= 5.0 {
                if !opening_text.is_empty() {
                    opening_text.push(' ');
                }
                opening_text.push_str(seg_txt);
            }
            word_count += seg_txt.split_whitespace().count();
            end = next_end;

            let cur_dur = end - start;
            if cur_dur >= min_sec {
                let ends_sentence = seg_txt.ends_with('.') || seg_txt.ends_with('?') || seg_txt.ends_with('!');
                let next_pause = segs
                    .get(j + 1)
                    .map(|next_s| (next_s.start - end).max(0.0))
                    .unwrap_or(1.0);
                if (ends_sentence && cur_dur >= target_mid * 0.8)
                    || (next_pause >= 0.35 && cur_dur >= min_sec + 3.0)
                    || cur_dur >= target_mid
                {
                    break;
                }
            }
            j += 1;
        }

        let dur = end - start;
        if dur < min_sec || dur > max_sec {
            continue;
        }

        let lower = combined.to_lowercase();
        let opening_lower = opening_text.to_lowercase();
        let words_per_sec = (word_count as f64) / dur.max(1.0);
        let density_score = ((words_per_sec / 3.2) * 28.0).clamp(0.0, 28.0);

        let exclam_count = combined.matches('!').count() as f64;
        let quest_count = combined.matches('?').count() as f64;
        let punct_score = (exclam_count * 5.0 + quest_count * 6.5).min(22.0);

        let kw_hits = HOOK_KEYWORDS
            .iter()
            .filter(|kw| lower.contains(**kw))
            .count() as f64;
        let kw_score = (kw_hits * 7.0).min(24.0);

        let gaming_hits = if is_gaming {
            GAMING_HYPE_KEYWORDS
                .iter()
                .filter(|kw| lower.contains(**kw))
                .count() as f64
        } else {
            0.0
        };
        let gaming_score = (gaming_hits * 5.0).min(14.0);

        let opening_cue_hits = OPENING_CONTRAST_CUES
            .iter()
            .filter(|kw| opening_lower.contains(**kw))
            .count() as f64;
        let opening_punct_bonus = if opening_text.contains('?') || opening_text.contains('!') {
            6.0
        } else {
            0.0
        };
        let opening_bonus = (opening_cue_hits * 5.0 + opening_punct_bonus).min(14.0);

        let heatmap_peak = heatmap
            .iter()
            .filter(|h| h.end_time >= start && h.start_time <= end)
            .map(|h| h.value)
            .fold(0.0_f64, f64::max);
        let heatmap_score = (heatmap_peak.clamp(0.0, 1.0) * 35.0).min(35.0);

        let loud_peak = max_signal_in_range(&signals.loudness_z, start, end);
        let loud_score = (loud_peak * 9.0).min(24.0);

        let chat_peak = max_signal_in_range(&signals.chat_z, start, end);
        let chat_score = (chat_peak * 12.0).min(30.0);

        let total_score = ((12.0
            + density_score
            + punct_score
            + kw_score
            + gaming_score
            + opening_bonus
            + heatmap_score
            + loud_score
            + chat_score)
            .clamp(0.0, 100.0)
            * 10.0)
            .round()
            / 10.0;

        if total_score < opts.min_score {
            continue;
        }

        let source = if chat_score >= 12.0 && loud_score >= 10.0 {
            "chat+audio"
        } else if chat_score >= 12.0 {
            "chat_spike"
        } else if loud_score >= 10.0 {
            "audio_spike"
        } else if heatmap_score >= 12.0 {
            "heatmap"
        } else {
            "heuristic"
        };

        let mut why_parts = Vec::new();
        if chat_score >= 12.0 {
            why_parts.push(format!("chat spike (z={chat_peak:.1})"));
        }
        if loud_score >= 10.0 {
            why_parts.push(format!("loudness spike (z={loud_peak:.1})"));
        }
        if heatmap_score >= 12.0 {
            why_parts.push(format!("heatmap peak ({:.0}%)", heatmap_peak * 100.0));
        }
        let reason = if why_parts.is_empty() {
            format!(
                "Opening hook + speech energy ({:.1} w/s, {} viral cues)",
                words_per_sec, kw_hits as usize
            )
        } else {
            format!(
                "{} + {:.1} w/s, {} cues",
                why_parts.join(", "),
                words_per_sec,
                (kw_hits + gaming_hits) as usize
            )
        };

        let title = make_title(&combined);
        let description = make_heuristic_description(&title, &combined, heatmap_score >= 12.0);
        let is_id = transcript.language.trim().eq_ignore_ascii_case("id");
        let (hook_kicker, hook_tag) = if is_gaming {
            let k = if chat_score >= 12.0 {
                "CHAT PECAH"
            } else if loud_score >= 10.0 {
                "REAKSI GILA"
            } else {
                "GTA 6"
            };
            (k.to_string(), "NGAKAK!".to_string())
        } else {
            let k = if heatmap_score >= 12.0 || chat_score >= 12.0 {
                if is_id { "MOMEN PUNCAK" } else { "PEAK MOMENT" }
            } else if is_id {
                "MOMEN SERU"
            } else {
                "HIGHLIGHT"
            };
            (k.to_string(), "VIRAL!".to_string())
        };

        raw.push(HighlightCandidate {
            start_sec: (start * 1000.0).round() / 1000.0,
            end_sec: (end * 1000.0).round() / 1000.0,
            title,
            description,
            hook_kicker,
            hook_tag,
            hook_score: total_score,
            reason,
            source: source.to_string(),
        });
    }

    deduplicate_candidates(raw, 0.35, opts.max_clips)
}

fn de_f64_or_str<'de, D>(deserializer: D) -> Result<f64, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let val = serde_json::Value::deserialize(deserializer)?;
    match val {
        serde_json::Value::Number(n) => n
            .as_f64()
            .ok_or_else(|| serde::de::Error::custom("invalid number")),
        serde_json::Value::String(s) => s
            .trim()
            .parse::<f64>()
            .map_err(|_| serde::de::Error::custom("invalid numeric string")),
        _ => Err(serde::de::Error::custom("expected number or numeric string")),
    }
}

fn de_opt_f64_or_str<'de, D>(deserializer: D) -> Result<Option<f64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<serde_json::Value>::deserialize(deserializer)?;
    match opt {
        None | Some(serde_json::Value::Null) => Ok(None),
        Some(serde_json::Value::Number(n)) => Ok(n.as_f64()),
        Some(serde_json::Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(trimmed.parse::<f64>().ok())
            }
        }
        _ => Ok(None),
    }
}

#[derive(Debug, Default, Deserialize)]
struct LlmHookLabels {
    #[serde(default)]
    kicker: Option<String>,
    #[serde(default)]
    tag: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LlmClipItem {
    #[serde(deserialize_with = "de_f64_or_str")]
    start_sec: f64,
    #[serde(deserialize_with = "de_f64_or_str")]
    end_sec: f64,
    #[serde(default, alias = "shorts_title")]
    title: String,
    #[serde(
        default,
        alias = "shorts_description",
        alias = "caption",
        alias = "summary"
    )]
    description: Option<String>,
    #[serde(default, alias = "hook_kicker")]
    kicker: Option<String>,
    #[serde(default, alias = "hook_tag")]
    tag: Option<String>,
    #[serde(default)]
    hook_labels: Option<LlmHookLabels>,
    #[serde(
        default,
        alias = "viral_score",
        alias = "score",
        alias = "virality_score",
        alias = "possible_viral_score",
        deserialize_with = "de_opt_f64_or_str"
    )]
    hook_score: Option<f64>,
    #[serde(
        default,
        alias = "viral_reason",
        alias = "why_viral",
        alias = "explanation"
    )]
    reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LlmClipsWrapper {
    #[serde(alias = "highlights", alias = "items")]
    clips: Vec<LlmClipItem>,
}

fn extract_json_payload(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(start) = trimmed.find("```json") {
        let rest = &trimmed[start + "```json".len()..];
        if let Some(end) = rest.find("```") {
            return rest[..end].trim();
        }
        return rest.trim();
    }
    if let Some(start) = trimmed.find("```") {
        let rest = &trimmed[start + "```".len()..];
        if let Some(end) = rest.find("```") {
            return rest[..end].trim();
        }
        return rest.trim();
    }

    let first_obj = trimmed.find('{');
    let first_arr = trimmed.find('[');
    match (first_obj, first_arr) {
        (Some(o), Some(a)) if a < o => {
            if let Some(end) = trimmed.rfind(']') {
                return trimmed[a..=end].trim();
            }
        }
        (Some(o), _) => {
            if let Some(end) = trimmed.rfind('}') {
                return trimmed[o..=end].trim();
            }
        }
        (None, Some(a)) => {
            if let Some(end) = trimmed.rfind(']') {
                return trimmed[a..=end].trim();
            }
        }
        (None, None) => {}
    }

    trimmed
}

/// Parses structured JSON highlights returned by local Ollama or BYOK OpenAI-compatible LLMs.
pub fn parse_llm_highlights_json(
    raw: &str,
    min_sec: f64,
    max_sec: f64,
    duration_sec: f64,
) -> Result<Vec<HighlightCandidate>, String> {
    let cleaned = extract_json_payload(raw);
    let items: Vec<LlmClipItem> = if let Ok(arr) = serde_json::from_str::<Vec<LlmClipItem>>(cleaned) {
        arr
    } else if let Ok(wrapper) = serde_json::from_str::<LlmClipsWrapper>(cleaned) {
        wrapper.clips
    } else {
        return Err("LLM response was not a JSON array or {\"clips\": [...]}".to_string());
    };

    let bound_end = if duration_sec > 0.0 { duration_sec } else { f64::MAX };
    let mut out = Vec::new();
    for item in items {
        if !item.start_sec.is_finite() || !item.end_sec.is_finite() {
            continue;
        }
        let s = item.start_sec.max(0.0).min(bound_end);
        let e = item.end_sec.max(s).min(bound_end);
        let dur = e - s;
        if dur < min_sec.max(3.0) || dur > max_sec.max(min_sec) * 1.35 {
            continue;
        }
        let title = if item.title.trim().is_empty() {
            "AI Viral Highlight".to_string()
        } else {
            truncate_chars(item.title.trim(), 80)
        };
        let reason = item
            .reason
            .as_deref()
            .map(str::trim)
            .filter(|r| !r.is_empty())
            .unwrap_or("LLM selected viral hook")
            .to_string();
        let description = item
            .description
            .as_deref()
            .map(str::trim)
            .filter(|d| !d.is_empty())
            .map(|d| truncate_chars(d, 260))
            .unwrap_or_else(|| synthesize_fallback_description(&title, &reason));

        let hook_kicker = item
            .kicker
            .as_deref()
            .or_else(|| item.hook_labels.as_ref().and_then(|l| l.kicker.as_deref()))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(26).collect::<String>())
            .unwrap_or_default();
        let hook_tag = item
            .tag
            .as_deref()
            .or_else(|| item.hook_labels.as_ref().and_then(|l| l.tag.as_deref()))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(26).collect::<String>())
            .unwrap_or_default();

        out.push(HighlightCandidate {
            start_sec: (s * 1000.0).round() / 1000.0,
            end_sec: (e * 1000.0).round() / 1000.0,
            title,
            description,
            hook_kicker,
            hook_tag,
            hook_score: (item.hook_score.unwrap_or(75.0).clamp(0.0, 100.0) * 10.0).round() / 10.0,
            reason,
            source: "ai".to_string(),
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{TranscriptSegment, TranscriptWord};

    fn synthetic_transcript(num_segments: usize, seg_len_sec: f64) -> Transcript {
        let mut segments = Vec::with_capacity(num_segments);
        for i in 0..num_segments {
            let start = i as f64 * seg_len_sec;
            let end = start + seg_len_sec;
            let text = if i % 2 == 0 {
                "Why did this crazy clutch actually work?! Wait watch this!"
            } else {
                "Here is the secret setup that nobody ever talks about in ranked."
            };
            segments.push(TranscriptSegment {
                id: i,
                start,
                end,
                text: text.to_string(),
                words: vec![TranscriptWord {
                    word: "Why".to_string(),
                    start,
                    end: start + 0.5,
                    probability: 0.99,
                }],
            });
        }
        Transcript {
            language: "en".to_string(),
            duration_sec: num_segments as f64 * seg_len_sec,
            segments,
        }
    }

    #[test]
    fn sliding_windows_cover_90_minute_transcript() {
        let t = synthetic_transcript(540, 10.0); // 5400s = 90 mins
        let windows = build_sliding_windows(&t, 600.0, 60.0);
        assert!(windows.len() >= 10);
        assert_eq!(windows.first().unwrap().start_sec, 0.0);
        assert_eq!(windows.last().unwrap().end_sec, 5400.0);
    }

    #[test]
    fn deduplicate_preserves_unlimited_clips_when_none() {
        let mut cands = Vec::new();
        for i in 0..20 {
            let s = i as f64 * 40.0;
            cands.push(HighlightCandidate {
                start_sec: s,
                end_sec: s + 30.0,
                title: format!("Clip {i}"),
                description: format!("Desc {i} #shorts"),
                hook_kicker: String::new(),
                hook_tag: String::new(),
                hook_score: 50.0 + (i as f64),
                reason: "test".to_string(),
                source: "heuristic".to_string(),
            });
        }
        let kept = deduplicate_candidates(cands, 0.55, None);
        assert_eq!(kept.len(), 20);
        assert_eq!(kept[0].start_sec, 0.0);
    }

    #[test]
    fn heuristic_discovery_exceeds_ten_clips_in_unlimited_mode() {
        let t = synthetic_transcript(90, 10.0); // 15 minutes
        let opts = HighlightOptions {
            provider: "heuristic".to_string(),
            min_sec: 20.0,
            max_sec: 40.0,
            max_clips: None,
            min_score: 20.0,
            ..HighlightOptions::default()
        };
        let found = discover_heuristic_highlights(&t, &[], &opts);
        assert!(
            found.len() > 10,
            "expected > 10 clips in unlimited mode, got {}",
            found.len()
        );
        assert!(found.iter().all(|c| !c.description.is_empty()));
    }

    #[test]
    fn parses_fenced_and_wrapped_llm_json() {
        let fenced = "```json\n{\"clips\":[{\"start_sec\":12.5,\"end_sec\":45.0,\"title\":\"Big Play\",\"hook_score\":91,\"reason\":\"Clutch\"}]}\n```";
        let res = parse_llm_highlights_json(fenced, 15.0, 60.0, 300.0).unwrap();
        assert_eq!(res.len(), 1);
        assert_eq!(res[0].title, "Big Play");
        assert_eq!(res[0].source, "ai");
        assert!(res[0].description.contains("#shorts"));
    }

    #[test]
    fn parses_viral_score_and_description_with_prose_wrapper() {
        let raw = "Berikut klip viral terbaik:\n{\"highlights\":[{\"start_sec\":\"10.0\",\"end_sec\":42.5,\"viral_score\":89,\"title\":\"Rahasia Setup Gila!\",\"description\":\"Ternyata ini trik tersembunyi yang jarang dipakai pro player. #shorts #gaming\",\"viral_reason\":\"Hook kuat di 2 detik awal\"}]}\nSemoga membantu!";
        let res = parse_llm_highlights_json(raw, 15.0, 60.0, 300.0).unwrap();
        assert_eq!(res.len(), 1);
        assert_eq!(res[0].hook_score, 89.0);
        assert_eq!(res[0].title, "Rahasia Setup Gila!");
        assert!(res[0].description.contains("#gaming"));
        assert_eq!(res[0].reason, "Hook kuat di 2 detik awal");
    }

    #[test]
    fn snaps_llm_timestamps_to_segment_boundaries() {
        let t = synthetic_transcript(10, 10.0); // segments at 0..10, 10..20, 20..30, ...
        let mut cand = HighlightCandidate {
            start_sec: 11.2,
            end_sec: 38.7,
            title: "Test".into(),
            description: "Desc".into(),
            hook_kicker: String::new(),
            hook_tag: String::new(),
            hook_score: 85.0,
            reason: "Hook".into(),
            source: "ai".into(),
        };
        snap_candidate_to_transcript(&mut cand, &t, 15.0, 60.0);
        assert_eq!(cand.start_sec, 10.0);
        assert_eq!(cand.end_sec, 40.0);
    }

    #[test]
    fn builds_viral_prompt_with_heatmap_and_language() {
        let sys = build_viral_system_prompt(20.0, 60.0, 65.0, "id");
        assert!(sys.contains("viral_score"));
        assert!(sys.contains("description"));
        assert!(sys.contains("65"));
        assert!(sys.contains("Indonesian"));

        let win = TranscriptWindow {
            start_sec: 0.0,
            end_sec: 600.0,
            prompt_text: "[10.0-15.0] Ternyata ini rahasianya!".into(),
        };
        let heat = vec![HeatmapPoint {
            start_time: 10.0,
            end_time: 25.0,
            value: 0.92,
        }];
        let opts = HighlightOptions {
            provider: "openai_compat".into(),
            min_sec: 20.0,
            max_sec: 60.0,
            max_clips: None,
            min_score: 65.0,
            ..HighlightOptions::default()
        };
        let usr = build_viral_window_user_prompt(&win, "Podcast Seru", "id", &heat, &opts);
        assert!(usr.contains("Podcast Seru"));
        assert!(usr.contains("92%"));
        assert!(usr.contains("Ternyata ini rahasianya!"));
    }

    #[test]
    fn parses_kicker_and_tag_from_flat_or_nested_hook_labels() {
        let raw = r#"{"clips":[
            {"start_sec":5.0,"end_sec":35.0,"title":"Cerita Lucu","kicker":"CERITA","tag":"VIRAL!","hook_score":88},
            {"start_sec":45.0,"end_sec":75.0,"title":"Plot Twist","hook_labels":{"kicker":"PLOT TWIST","tag":"GILA SIH"},"hook_score":90}
        ]}"#;
        let res = parse_llm_highlights_json(raw, 15.0, 60.0, 300.0).unwrap();
        assert_eq!(res.len(), 2);
        assert_eq!(res[0].hook_kicker, "CERITA");
        assert_eq!(res[0].hook_tag, "VIRAL!");
        assert_eq!(res[1].hook_kicker, "PLOT TWIST");
        assert_eq!(res[1].hook_tag, "GILA SIH");
    }

    #[test]
    fn highlight_options_serde_defaults_and_layout_override() {
        use crate::models::LayoutMode;

        let legacy: HighlightOptions = serde_json::from_str("{}").unwrap();
        assert!(legacy.auto_facetrack);
        assert_eq!(legacy.layout_mode, None);
        assert_eq!(legacy.speaker_switch_mode, "smooth");

        let custom: HighlightOptions =
            serde_json::from_str(r#"{"auto_facetrack": false, "layout_mode": "blur_fill"}"#)
                .unwrap();
        assert!(!custom.auto_facetrack);
        assert_eq!(custom.layout_mode, Some(LayoutMode::BlurFill));
    }

    #[test]
    fn gta6_gaming_preset_adds_gaming_rules_and_signal_peaks_to_prompts() {
        let sys = build_viral_system_prompt_for_preset(15.0, 40.0, 65.0, "id", "gta6_gaming");
        assert!(sys.contains("GTA 6 / GAMING CLIPPING RULES"));
        assert!(sys.contains("EASTER EGG"));

        let win = TranscriptWindow {
            start_sec: 0.0,
            end_sec: 120.0,
            prompt_text: "[34.0-42.0] Anjir polisi mengejar mobil kita meledak!".into(),
        };
        let mut sig = EngagementSignals::default();
        sig.loudness_z = vec![0.0; 120];
        sig.loudness_z[36] = 2.9;
        sig.chat_z = vec![0.0; 120];
        sig.chat_z[40] = 3.4;
        let opts = HighlightOptions {
            content_preset: "gta6_gaming".into(),
            ..HighlightOptions::default()
        };
        let usr = build_viral_window_user_prompt_with_signals(
            &win,
            "GTA 6 Chaos Stream",
            "id",
            &[],
            &sig,
            &opts,
        );
        assert!(usr.contains("Audio Loudness Spikes in Window"));
        assert!(usr.contains("Live Chat Explosion Peaks in Window"));
    }

    #[test]
    fn heuristic_discovery_boosts_audio_and_chat_spikes() {
        let t = synthetic_transcript(12, 10.0); // 120s
        let mut sig = EngagementSignals::default();
        sig.loudness_z = vec![0.0; 120];
        sig.chat_z = vec![0.0; 120];
        for s in 52..=58 {
            sig.loudness_z[s] = 2.6;
            sig.chat_z[s] = 2.8;
        }
        let opts = HighlightOptions {
            min_sec: 15.0,
            max_sec: 35.0,
            min_score: 45.0,
            content_preset: "gta6_gaming".into(),
            ..HighlightOptions::default()
        };
        let found = discover_heuristic_highlights_with_signals(&t, &[], &sig, &opts);
        assert!(!found.is_empty());
        assert!(found.iter().any(|c| c.source == "chat+audio"));
    }
}
