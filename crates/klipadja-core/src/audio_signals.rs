use serde_json::Value;
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq)]
pub struct SignalPeak {
    pub start_sec: f64,
    pub end_sec: f64,
    pub z_score: f64,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct EngagementSignals {
    pub loudness_z: Vec<f64>,
    pub chat_z: Vec<f64>,
}

impl EngagementSignals {
    pub fn has_loudness(&self) -> bool {
        self.loudness_z.iter().any(|&v| v > 0.05)
    }

    pub fn has_chat(&self) -> bool {
        self.chat_z.iter().any(|&v| v > 0.05)
    }
}

/// Centered moving average using actual window bounds so array edges stay well-scaled.
pub fn smooth_series(values: &[f64], window: usize) -> Vec<f64> {
    if values.is_empty() {
        return Vec::new();
    }
    let w = window.max(1);
    if w == 1 {
        return values.to_vec();
    }
    let left_span = w / 2;
    let right_span = w - left_span - 1;
    let n = values.len();
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let lo = i.saturating_sub(left_span);
        let hi = (i + right_span + 1).min(n);
        let sum: f64 = values[lo..hi].iter().copied().sum();
        out.push(sum / ((hi - lo) as f64));
    }
    out
}

/// Robust z-score centered on the median and scaled by population std-dev.
pub fn robust_z_score(values: &[f64]) -> Vec<f64> {
    if values.is_empty() {
        return Vec::new();
    }
    let mean = values.iter().copied().sum::<f64>() / (values.len() as f64);
    let var = values
        .iter()
        .map(|&v| {
            let d = v - mean;
            d * d
        })
        .sum::<f64>()
        / (values.len() as f64);
    let std = var.sqrt();
    if std < 1e-9 || !std.is_finite() {
        return vec![0.0; values.len()];
    }

    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mid = sorted.len() / 2;
    let median = if sorted.len() % 2 == 1 {
        sorted[mid]
    } else {
        (sorted[mid - 1] + sorted[mid]) * 0.5
    };

    values.iter().map(|&v| (v - median) / std).collect()
}

pub fn pcm_chunk_db_i16(samples: &[i16]) -> f64 {
    if samples.is_empty() {
        return -90.0;
    }
    let sum_sq: f64 = samples
        .iter()
        .map(|&s| {
            let norm = (s as f64) / 32768.0;
            norm * norm
        })
        .sum();
    let rms = ((sum_sq / (samples.len() as f64)) + 1e-9).sqrt();
    20.0 * rms.log10()
}

pub fn compute_loudness_spikes_from_db(db_per_sec: &[f64]) -> Vec<f64> {
    if db_per_sec.is_empty() {
        return Vec::new();
    }
    let baseline = smooth_series(db_per_sec, 30);
    let delta: Vec<f64> = db_per_sec
        .iter()
        .zip(baseline.iter())
        .map(|(&db, &base)| db - base)
        .collect();
    let z: Vec<f64> = robust_z_score(&delta)
        .into_iter()
        .map(|v| v.max(0.0))
        .collect();
    smooth_series(&z, 3)
}

pub fn compute_loudness_spikes_from_pcm_i16(samples: &[i16], sample_rate: usize) -> Vec<f64> {
    let sr = sample_rate.max(1);
    let n_chunks = samples.len() / sr;
    if n_chunks == 0 {
        return Vec::new();
    }
    let db_per_sec: Vec<f64> = samples[..n_chunks * sr]
        .chunks_exact(sr)
        .map(pcm_chunk_db_i16)
        .collect();
    compute_loudness_spikes_from_db(&db_per_sec)
}

pub fn is_chat_hype(text: &str) -> bool {
    if text.contains('💀') || text.contains('😂') || text.contains('🔥') {
        return true;
    }
    let lower = text.to_ascii_lowercase();
    const PHRASES: &[&str] = &[
        "lmao",
        "lol",
        "kekw",
        "omegalul",
        "clip",
        "no way",
        "holy",
        "insane",
        "crazy",
        "omg",
        "wtf",
        "wkwk",
        "ngakak",
        "gila",
        "anjir",
        "parah",
        "gokil",
    ];
    if PHRASES.iter().any(|p| {
        if p.contains(' ') {
            lower.contains(p)
        } else {
            lower
                .split(|c: char| !c.is_ascii_alphanumeric())
                .any(|tok| tok == *p || (tok.starts_with(p) && *p == "wkwk"))
        }
    }) {
        return true;
    }

    // Standalone "w", "ww", "www+" cheers common in Twitch/YouTube chat.
    lower
        .split(|c: char| !c.is_ascii_alphanumeric())
        .any(|tok| !tok.is_empty() && tok.chars().all(|c| c == 'w'))
}

fn parse_json_offset_sec(val: &Value) -> Option<f64> {
    if let Some(n) = val.as_f64() {
        return Some(n);
    }
    if let Some(n) = val.as_i64() {
        return Some(n as f64);
    }
    if let Some(s) = val.as_str() {
        return s.trim().parse::<f64>().ok();
    }
    None
}

pub fn parse_live_chat_spikes(raw_text: &str, duration_sec: usize) -> Vec<f64> {
    if raw_text.trim().is_empty() || duration_sec == 0 {
        return Vec::new();
    }

    let mut counts = vec![0.0_f64; duration_sec];
    let mut total_weight = 0.0_f64;

    // Detect whether input is a JSON object/array (e.g. TwitchDownloader chat.json) vs JSONL.
    let trimmed = raw_text.trim();
    if trimmed.starts_with('{') {
        if let Ok(doc) = serde_json::from_str::<Value>(trimmed) {
            if let Some(comments) = doc["comments"].as_array() {
                for m in comments {
                    let Some(t) = parse_json_offset_sec(&m["content_offset_seconds"]) else {
                        continue;
                    };
                    if t >= 0.0 && (t as usize) < duration_sec {
                        let body = m["message"]["body"].as_str().unwrap_or("");
                        let w = if is_chat_hype(body) { 2.0 } else { 1.0 };
                        counts[t as usize] += w;
                        total_weight += w;
                    }
                }
                if total_weight > 0.0 {
                    let s10 = smooth_series(&counts, 10);
                    let z: Vec<f64> = robust_z_score(&s10)
                        .into_iter()
                        .map(|v| v.max(0.0))
                        .collect();
                    return smooth_series(&z, 3);
                }
                return Vec::new();
            }
        }
    }

    // YouTube live_chat.json (JSON Lines)
    for line in trimmed.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let Ok(doc) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let action = &doc["replayChatItemAction"];
        if action.is_null() {
            continue;
        }
        let Some(offset_ms) = parse_json_offset_sec(&action["videoOffsetTimeMsec"]) else {
            continue;
        };
        let t_sec = offset_ms / 1000.0;
        if t_sec < 0.0 || (t_sec as usize) >= duration_sec {
            continue;
        }
        let actions_str = action["actions"].to_string();
        let w = if is_chat_hype(&actions_str) { 2.0 } else { 1.0 };
        counts[t_sec as usize] += w;
        total_weight += w;
    }

    if total_weight <= 0.0 {
        return Vec::new();
    }

    let s10 = smooth_series(&counts, 10);
    let z: Vec<f64> = robust_z_score(&s10)
        .into_iter()
        .map(|v| v.max(0.0))
        .collect();
    smooth_series(&z, 3)
}

pub fn max_signal_in_range(series: &[f64], start_sec: f64, end_sec: f64) -> f64 {
    if series.is_empty() {
        return 0.0;
    }
    let lo = (start_sec.floor().max(0.0) as usize).min(series.len().saturating_sub(1));
    let hi = (end_sec.ceil().max(0.0) as usize).min(series.len());
    if hi <= lo {
        return series[lo];
    }
    series[lo..hi].iter().copied().fold(0.0_f64, f64::max)
}

pub fn extract_top_signal_peaks(
    series: &[f64],
    window_start: f64,
    window_end: f64,
    min_z: f64,
    min_gap_sec: usize,
    max_peaks: usize,
) -> Vec<SignalPeak> {
    if series.is_empty() || max_peaks == 0 {
        return Vec::new();
    }
    let lo = window_start.floor().max(0.0) as usize;
    let hi = (window_end.ceil().max(0.0) as usize).min(series.len());
    if hi <= lo {
        return Vec::new();
    }

    let mut ranked: Vec<(usize, f64)> = (lo..hi)
        .filter_map(|idx| {
            let val = series[idx];
            if val >= min_z && val.is_finite() {
                Some((idx, val))
            } else {
                None
            }
        })
        .collect();

    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let gap = min_gap_sec.max(1);
    let mut used: HashSet<usize> = HashSet::new();
    let mut out = Vec::new();

    for (idx, z_score) in ranked {
        if out.len() >= max_peaks {
            break;
        }
        let g_lo = idx.saturating_sub(gap);
        let g_hi = (idx + gap).min(series.len());
        if (g_lo..=g_hi).any(|k| used.contains(&k)) {
            continue;
        }
        for k in g_lo..=g_hi {
            used.insert(k);
        }
        let s = (idx.saturating_sub(2)) as f64;
        let e = (idx + 2).min(series.len()) as f64;
        out.push(SignalPeak {
            start_sec: s,
            end_sec: e,
            z_score,
        });
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loudness_spikes_detects_sudden_burst_above_baseline() {
        let mut db = vec![-28.0_f64; 80];
        for s in 38..=41 {
            db[s] = -4.0;
        }
        let z = compute_loudness_spikes_from_db(&db);
        assert_eq!(z.len(), 80);
        let peak_in_burst = max_signal_in_range(&z, 37.0, 42.0);
        let baseline_quiet = max_signal_in_range(&z, 5.0, 20.0);
        assert!(
            peak_in_burst > 2.0,
            "expected burst z > 2.0, got {peak_in_burst}"
        );
        assert!(
            peak_in_burst > baseline_quiet * 3.0,
            "burst {peak_in_burst} should beat quiet baseline {baseline_quiet}"
        );
    }

    #[test]
    fn parses_youtube_live_chat_jsonl_and_scores_hype_burst() {
        let mut lines = Vec::new();
        for s in 0..60 {
            let count = if (24..=28).contains(&s) { 12 } else { 1 };
            let txt = if (24..=28).contains(&s) {
                "KEKW NO WAY 🔥"
            } else {
                "hello streamer"
            };
            for _ in 0..count {
                lines.push(format!(
                    r#"{{"replayChatItemAction":{{"videoOffsetTimeMsec":"{}","actions":[{{"addChatItemAction":{{"item":{{"liveChatTextMessageRenderer":{{"message":{{"runs":[{{"text":"{}"}}]}}}}}}}}}}]}}}}"#,
                    s * 1000,
                    txt
                ));
            }
        }
        let raw = lines.join("\n");
        let spikes = parse_live_chat_spikes(&raw, 60);
        assert_eq!(spikes.len(), 60);
        let peak = max_signal_in_range(&spikes, 22.0, 30.0);
        let quiet = max_signal_in_range(&spikes, 2.0, 12.0);
        assert!(peak > 1.5, "expected chat burst z > 1.5, got {peak}");
        assert!(peak > quiet + 1.0);
    }

    #[test]
    fn parses_twitch_chat_json_and_extracts_top_peaks() {
        let mut comments = Vec::new();
        for s in 0..50 {
            let count = if (31..=34).contains(&s) { 10 } else { 1 };
            let body = if (31..=34).contains(&s) {
                "LMAO WKWKWK CLIP"
            } else {
                "nice"
            };
            for _ in 0..count {
                comments.push(format!(
                    r#"{{"content_offset_seconds":{},"message":{{"body":"{}"}}}}"#,
                    s, body
                ));
            }
        }
        let raw = format!(r#"{{"comments":[{}]}}"#, comments.join(","));
        let spikes = parse_live_chat_spikes(&raw, 50);
        let peaks = extract_top_signal_peaks(&spikes, 0.0, 50.0, 1.0, 8, 3);
        assert!(!peaks.is_empty());
        assert!(
            peaks[0].start_sec >= 25.0 && peaks[0].end_sec <= 40.0,
            "unexpected peak window: {:?}",
            peaks[0]
        );
    }
}
