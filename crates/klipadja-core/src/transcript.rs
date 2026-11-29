use crate::models::{Transcript, TranscriptSegment, TranscriptWord};
use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum TranscriptError {
    #[error("failed to parse whisper.cpp JSON: {0}")]
    InvalidJson(#[from] serde_json::Error),
}

#[derive(Debug, Deserialize)]
struct WhisperCppOutput {
    #[serde(default)]
    result: WhisperResult,
    #[serde(default)]
    transcription: Vec<WhisperSeg>,
}

#[derive(Debug, Default, Deserialize)]
struct WhisperResult {
    #[serde(default)]
    language: String,
}

#[derive(Debug, Deserialize)]
struct WhisperOffsets {
    from: i64,
    to: i64,
}

#[derive(Debug, Deserialize)]
struct WhisperToken {
    text: String,
    #[serde(default)]
    offsets: Option<WhisperOffsets>,
    #[serde(default)]
    p: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct WhisperSeg {
    offsets: WhisperOffsets,
    text: String,
    #[serde(default)]
    tokens: Vec<WhisperToken>,
}

fn is_special_token(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    if trimmed.starts_with("[_") && trimmed.ends_with(']') {
        return true;
    }
    matches!(
        trimmed,
        "[BLANK_AUDIO]" | "[MUSIC]" | "[APPLAUSE]" | "[LAUGHTER]" | "[INAUDIBLE]"
    ) || (trimmed.starts_with("<|") && trimmed.ends_with("|>"))
}

fn interpolate_segment_words(text: &str, seg_start: f64, seg_end: f64) -> Vec<TranscriptWord> {
    let parts: Vec<&str> = text.split_whitespace().collect();
    if parts.is_empty() {
        return Vec::new();
    }
    let dur = (seg_end - seg_start).max(0.05);
    let step = dur / parts.len() as f64;
    parts
        .into_iter()
        .enumerate()
        .map(|(i, w)| TranscriptWord {
            word: w.to_string(),
            start: round3(seg_start + i as f64 * step),
            end: round3(seg_start + (i + 1) as f64 * step),
            probability: 1.0,
        })
        .collect()
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

/// Parses `whisper-cli.exe -ojf` JSON output into KlipAdja's canonical `Transcript`,
/// filtering Whisper control tokens and merging BPE subword tokens into whole words.
pub fn parse_whisper_cpp_json(raw: &str) -> Result<Transcript, TranscriptError> {
    let parsed: WhisperCppOutput = serde_json::from_str(raw)?;
    let mut segments = Vec::with_capacity(parsed.transcription.len());
    let mut max_end = 0.0_f64;

    for (idx, seg) in parsed.transcription.into_iter().enumerate() {
        let seg_start = (seg.offsets.from.max(0) as f64) / 1000.0;
        let seg_end = (seg.offsets.to.max(seg.offsets.from) as f64) / 1000.0;
        if seg_end > max_end {
            max_end = seg_end;
        }

        let mut words: Vec<TranscriptWord> = Vec::new();
        let mut prob_counts: Vec<usize> = Vec::new();

        for tok in seg.tokens {
            if is_special_token(&tok.text) {
                continue;
            }
            let raw_text = tok.text;
            let trimmed = raw_text.trim();
            if trimmed.is_empty() {
                continue;
            }

            let (tok_start, tok_end) = match tok.offsets {
                Some(off) => (
                    (off.from.max(0) as f64) / 1000.0,
                    (off.to.max(off.from) as f64) / 1000.0,
                ),
                None => (seg_start, seg_end),
            };
            let prob = tok.p.unwrap_or(1.0).clamp(0.0, 1.0);
            let starts_with_space = raw_text.chars().next().is_some_and(char::is_whitespace);

            if starts_with_space || words.is_empty() {
                words.push(TranscriptWord {
                    word: trimmed.to_string(),
                    start: round3(tok_start),
                    end: round3(tok_end),
                    probability: prob,
                });
                prob_counts.push(1);
            } else if let (Some(prev), Some(cnt)) = (words.last_mut(), prob_counts.last_mut()) {
                prev.word.push_str(trimmed);
                if tok_end > prev.end {
                    prev.end = round3(tok_end);
                }
                let prev_sum = prev.probability * (*cnt as f64);
                *cnt += 1;
                prev.probability = round3((prev_sum + prob) / (*cnt as f64));
            }
        }

        let clean_text = seg.text.trim().to_string();
        if words.is_empty() && !clean_text.is_empty() && !is_special_token(&clean_text) {
            words = interpolate_segment_words(&clean_text, seg_start, seg_end);
        }

        if clean_text.is_empty() && words.is_empty() {
            continue;
        }

        let joined_text = if clean_text.is_empty() {
            words
                .iter()
                .map(|w| w.word.as_str())
                .collect::<Vec<_>>()
                .join(" ")
        } else {
            clean_text
        };

        segments.push(TranscriptSegment {
            id: idx,
            start: round3(seg_start),
            end: round3(seg_end),
            text: joined_text,
            words,
        });
    }

    let language = if parsed.result.language.trim().is_empty() {
        "auto".to_string()
    } else {
        parsed.result.language.trim().to_string()
    };

    Ok(Transcript {
        language,
        duration_sec: round3(max_end),
        segments,
    })
}

/// Parses `whisper-cli -pp` output lines such as `whisper_full_with_state: progress =  42%`.
pub fn parse_whisper_progress_line(line: &str) -> Option<f64> {
    let idx = line.find("progress =")?;
    let after = &line[idx + "progress =".len()..];
    let pct_idx = after.find('%')?;
    let num_str = after[..pct_idx].trim();
    let val = num_str.parse::<f64>().ok()?;
    Some((val / 100.0).clamp(0.0, 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_subwords_and_filters_special_tokens() {
        let json = r#"{
            "result": { "language": "en" },
            "transcription": [
                {
                    "offsets": { "from": 1000, "to": 3500 },
                    "text": " This is amazing!",
                    "tokens": [
                        { "text": "[_BEG_]", "offsets": { "from": 1000, "to": 1000 }, "p": 1.0 },
                        { "text": " This", "offsets": { "from": 1000, "to": 1400 }, "p": 0.9 },
                        { "text": " is", "offsets": { "from": 1400, "to": 1800 }, "p": 0.95 },
                        { "text": " amaz", "offsets": { "from": 1800, "to": 2500 }, "p": 0.8 },
                        { "text": "ing!", "offsets": { "from": 2500, "to": 3200 }, "p": 0.9 },
                        { "text": "[_TT_175]", "offsets": { "from": 3500, "to": 3500 }, "p": 0.99 }
                    ]
                }
            ]
        }"#;

        let t = parse_whisper_cpp_json(json).unwrap();
        assert_eq!(t.language, "en");
        assert_eq!(t.duration_sec, 3.5);
        assert_eq!(t.segments.len(), 1);
        let words = &t.segments[0].words;
        assert_eq!(words.len(), 3);
        assert_eq!(words[0].word, "This");
        assert_eq!(words[1].word, "is");
        assert_eq!(words[2].word, "amazing!");
        assert_eq!(words[2].start, 1.8);
        assert_eq!(words[2].end, 3.2);
        assert_eq!(words[2].probability, 0.85);
    }

    #[test]
    fn interpolates_words_when_tokens_absent() {
        let json = r#"{
            "result": { "language": "id" },
            "transcription": [
                {
                    "offsets": { "from": 2000, "to": 4000 },
                    "text": "Halo semua teman",
                    "tokens": []
                }
            ]
        }"#;

        let t = parse_whisper_cpp_json(json).unwrap();
        assert_eq!(t.segments[0].words.len(), 3);
        assert_eq!(t.segments[0].words[0].word, "Halo");
        assert_eq!(t.segments[0].words[0].start, 2.0);
        assert_eq!(t.segments[0].words[2].end, 4.0);
    }

    #[test]
    fn parses_progress_lines() {
        assert_eq!(
            parse_whisper_progress_line("whisper_full_with_state: progress =  42%"),
            Some(0.42)
        );
        assert_eq!(
            parse_whisper_progress_line("progress = 100%"),
            Some(1.0)
        );
        assert_eq!(parse_whisper_progress_line("loading model..."), None);
    }
}
