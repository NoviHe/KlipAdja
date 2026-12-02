use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct NormalizedRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PixelRect {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SplitHeights {
    pub top_h: u32,
    pub divider_px: u32,
    pub bottom_h: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LayoutMode {
    FacecamTop,
    FullVertical,
    AutoFacetrack,
    BlurFill,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FitMode {
    Cover,
    Contain,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SpeakerKeyframe {
    pub time_sec: f64,
    pub center_x: f64,
    pub center_y: f64,
}

fn default_speaker_switch_mode() -> String {
    "smooth".to_string()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LayoutConfig {
    pub mode: LayoutMode,
    pub output_width: u32,
    pub output_height: u32,
    pub fps: u32,
    pub split_ratio: f64,
    pub divider_px: u32,
    pub divider_color: String,
    pub top_fit: FitMode,
    pub bottom_fit: FitMode,
    pub top_crop: NormalizedRect,
    pub bottom_crop: NormalizedRect,
    #[serde(default = "default_speaker_switch_mode")]
    pub speaker_switch_mode: String,
    #[serde(default)]
    pub speaker_track: Vec<SpeakerKeyframe>,
    #[serde(default = "default_true")]
    pub normalize_audio_lufs: bool,
    #[serde(default)]
    pub watermark: WatermarkConfig,
}

impl Default for LayoutConfig {
    fn default() -> Self {
        Self {
            mode: LayoutMode::FacecamTop,
            output_width: 1080,
            output_height: 1920,
            fps: 30,
            split_ratio: 0.35,
            divider_px: 4,
            divider_color: "#111111".to_string(),
            top_fit: FitMode::Cover,
            bottom_fit: FitMode::Cover,
            top_crop: NormalizedRect {
                x: 0.72,
                y: 0.62,
                w: 0.25,
                h: 0.33,
            },
            bottom_crop: NormalizedRect {
                x: 0.18,
                y: 0.0,
                w: 0.64,
                h: 1.0,
            },
            speaker_switch_mode: default_speaker_switch_mode(),
            speaker_track: Vec::new(),
            normalize_audio_lufs: true,
            watermark: WatermarkConfig::default(),
        }
    }
}

fn default_hook_style() -> String {
    "bold_card".to_string()
}

fn default_hook_duration() -> f64 {
    3.5
}

fn default_hook_y() -> u32 {
    18
}

fn default_hook_font_size() -> u32 {
    52
}

fn default_hook_bg() -> String {
    "#EF4444".to_string()
}

fn default_hook_text_color() -> String {
    "#FFFFFF".to_string()
}

fn default_hook_start() -> f64 {
    0.0
}

fn default_hook_fade_in() -> f64 {
    0.0
}

fn default_hook_fade_out() -> f64 {
    0.5
}

fn default_hook_wrap_width_frac() -> f64 {
    0.78
}

fn default_hook_max_chars() -> usize {
    60
}

fn default_hook_uppercase() -> bool {
    true
}

fn default_sticker_fill_top() -> String {
    "#FFF7A0".to_string()
}

fn default_sticker_fill_bottom() -> String {
    "#FFBE00".to_string()
}

fn default_sticker_inner_stroke_color() -> String {
    "#000000".to_string()
}

fn default_sticker_inner_stroke_em() -> f64 {
    0.10
}

fn default_sticker_outer_stroke_color() -> String {
    "#FFFFFF".to_string()
}

fn default_sticker_outer_stroke_em() -> f64 {
    0.09
}

fn default_sticker_shadow_color() -> String {
    "#000000".to_string()
}

fn default_sticker_shadow_opacity() -> f64 {
    0.60
}

fn default_sticker_shadow_blur_em() -> f64 {
    0.08
}

fn default_sticker_shadow_offset_y_em() -> f64 {
    0.08
}

fn default_sticker_line_height() -> f64 {
    1.05
}

fn default_sticker_label_fill() -> String {
    "#E3262F".to_string()
}

fn default_sticker_label_text_color() -> String {
    "#FFFFFF".to_string()
}

fn default_sticker_label_stroke_color() -> String {
    "#000000".to_string()
}

fn default_sticker_label_stroke_em() -> f64 {
    0.035
}

fn default_sticker_label_scale() -> f64 {
    0.58
}

fn default_sticker_label_pad_x_em() -> f64 {
    0.16
}

fn default_sticker_label_pad_y_em() -> f64 {
    0.10
}

fn default_sticker_label_gap_em() -> f64 {
    -0.03
}

fn default_sticker_label_tilt_deg() -> f64 {
    2.5
}

fn default_sticker_label_roughness() -> f64 {
    0.18
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StickerHookParams {
    #[serde(default = "default_sticker_fill_top")]
    pub fill_top: String,
    #[serde(default = "default_sticker_fill_bottom")]
    pub fill_bottom: String,
    #[serde(default = "default_sticker_inner_stroke_color")]
    pub inner_stroke_color: String,
    #[serde(default = "default_sticker_inner_stroke_em")]
    pub inner_stroke_em: f64,
    #[serde(default = "default_sticker_outer_stroke_color")]
    pub outer_stroke_color: String,
    #[serde(default = "default_sticker_outer_stroke_em")]
    pub outer_stroke_em: f64,
    #[serde(default = "default_sticker_shadow_color")]
    pub shadow_color: String,
    #[serde(default = "default_sticker_shadow_opacity")]
    pub shadow_opacity: f64,
    #[serde(default = "default_sticker_shadow_blur_em")]
    pub shadow_blur_em: f64,
    #[serde(default = "default_sticker_shadow_offset_y_em")]
    pub shadow_offset_y_em: f64,
    #[serde(default = "default_sticker_line_height")]
    pub line_height: f64,
    #[serde(default = "default_sticker_label_fill")]
    pub label_fill: String,
    #[serde(default = "default_sticker_label_text_color")]
    pub label_text_color: String,
    #[serde(default = "default_sticker_label_stroke_color")]
    pub label_stroke_color: String,
    #[serde(default = "default_sticker_label_stroke_em")]
    pub label_stroke_em: f64,
    #[serde(default = "default_sticker_label_scale")]
    pub label_scale: f64,
    #[serde(default = "default_sticker_label_pad_x_em")]
    pub label_pad_x_em: f64,
    #[serde(default = "default_sticker_label_pad_y_em")]
    pub label_pad_y_em: f64,
    #[serde(default = "default_sticker_label_gap_em")]
    pub label_gap_em: f64,
    #[serde(default = "default_sticker_label_tilt_deg")]
    pub label_tilt_deg: f64,
    #[serde(default = "default_sticker_label_roughness")]
    pub label_roughness: f64,
}

impl Default for StickerHookParams {
    fn default() -> Self {
        Self {
            fill_top: default_sticker_fill_top(),
            fill_bottom: default_sticker_fill_bottom(),
            inner_stroke_color: default_sticker_inner_stroke_color(),
            inner_stroke_em: default_sticker_inner_stroke_em(),
            outer_stroke_color: default_sticker_outer_stroke_color(),
            outer_stroke_em: default_sticker_outer_stroke_em(),
            shadow_color: default_sticker_shadow_color(),
            shadow_opacity: default_sticker_shadow_opacity(),
            shadow_blur_em: default_sticker_shadow_blur_em(),
            shadow_offset_y_em: default_sticker_shadow_offset_y_em(),
            line_height: default_sticker_line_height(),
            label_fill: default_sticker_label_fill(),
            label_text_color: default_sticker_label_text_color(),
            label_stroke_color: default_sticker_label_stroke_color(),
            label_stroke_em: default_sticker_label_stroke_em(),
            label_scale: default_sticker_label_scale(),
            label_pad_x_em: default_sticker_label_pad_x_em(),
            label_pad_y_em: default_sticker_label_pad_y_em(),
            label_gap_em: default_sticker_label_gap_em(),
            label_tilt_deg: default_sticker_label_tilt_deg(),
            label_roughness: default_sticker_label_roughness(),
        }
    }
}

fn default_comic_box_color() -> String {
    "#FFFFFF".to_string()
}
fn default_comic_border_color() -> String {
    "#000000".to_string()
}
fn default_comic_border_em() -> f64 {
    0.08
}
fn default_comic_shadow_color() -> String {
    "#2E7BFF".to_string()
}
fn default_comic_shadow_em() -> f64 {
    0.14
}
fn default_comic_accent_color() -> String {
    "#2E7BFF".to_string()
}
fn default_comic_pad_em() -> f64 {
    0.30
}
fn default_comic_line_height() -> f64 {
    1.08
}
fn default_comic_tilt_deg() -> f64 {
    -2.0
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ComicHookParams {
    #[serde(default = "default_comic_box_color")]
    pub box_color: String,
    #[serde(default = "default_comic_border_color")]
    pub border_color: String,
    #[serde(default = "default_comic_border_em")]
    pub border_em: f64,
    #[serde(default = "default_comic_shadow_color")]
    pub shadow_color: String,
    #[serde(default = "default_comic_shadow_em")]
    pub shadow_em: f64,
    #[serde(default = "default_comic_accent_color")]
    pub accent_color: String,
    #[serde(default = "default_comic_pad_em")]
    pub pad_em: f64,
    #[serde(default = "default_comic_line_height")]
    pub line_height: f64,
    #[serde(default = "default_comic_tilt_deg")]
    pub tilt_deg: f64,
}

impl Default for ComicHookParams {
    fn default() -> Self {
        Self {
            box_color: default_comic_box_color(),
            border_color: default_comic_border_color(),
            border_em: default_comic_border_em(),
            shadow_color: default_comic_shadow_color(),
            shadow_em: default_comic_shadow_em(),
            accent_color: default_comic_accent_color(),
            pad_em: default_comic_pad_em(),
            line_height: default_comic_line_height(),
            tilt_deg: default_comic_tilt_deg(),
        }
    }
}

fn default_punchline_accent_color() -> String {
    "#D9FF38".to_string()
}
fn default_punchline_accent_width_em() -> f64 {
    0.075
}
fn default_punchline_accent_gap_em() -> f64 {
    0.18
}
fn default_punchline_line_height() -> f64 {
    0.98
}
fn default_punchline_shadow_color() -> String {
    "#000000".to_string()
}
fn default_punchline_shadow_opacity() -> f64 {
    0.58
}
fn default_punchline_shadow_blur_em() -> f64 {
    0.065
}
fn default_punchline_shadow_offset_y_em() -> f64 {
    0.07
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PunchlineHookParams {
    #[serde(default = "default_punchline_accent_color")]
    pub accent_color: String,
    #[serde(default = "default_punchline_accent_width_em")]
    pub accent_width_em: f64,
    #[serde(default = "default_punchline_accent_gap_em")]
    pub accent_gap_em: f64,
    #[serde(default = "default_punchline_line_height")]
    pub line_height: f64,
    #[serde(default = "default_punchline_shadow_color")]
    pub shadow_color: String,
    #[serde(default = "default_punchline_shadow_opacity")]
    pub shadow_opacity: f64,
    #[serde(default = "default_punchline_shadow_blur_em")]
    pub shadow_blur_em: f64,
    #[serde(default = "default_punchline_shadow_offset_y_em")]
    pub shadow_offset_y_em: f64,
}

impl Default for PunchlineHookParams {
    fn default() -> Self {
        Self {
            accent_color: default_punchline_accent_color(),
            accent_width_em: default_punchline_accent_width_em(),
            accent_gap_em: default_punchline_accent_gap_em(),
            line_height: default_punchline_line_height(),
            shadow_color: default_punchline_shadow_color(),
            shadow_opacity: default_punchline_shadow_opacity(),
            shadow_blur_em: default_punchline_shadow_blur_em(),
            shadow_offset_y_em: default_punchline_shadow_offset_y_em(),
        }
    }
}

fn default_classic_backdrop_color() -> String {
    "#000000".to_string()
}
fn default_classic_backdrop_opacity() -> f64 {
    0.62
}
fn default_classic_corner_radius_px() -> u32 {
    0
}
fn default_classic_padding_px() -> u32 {
    32
}
fn default_classic_outline_color() -> String {
    "#000000".to_string()
}
fn default_classic_outline_px() -> u32 {
    4
}
fn default_classic_gradient_height_pct() -> f64 {
    0.46
}
fn default_classic_gradient_opacity_max() -> f64 {
    0.85
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ClassicHookParams {
    #[serde(default = "default_classic_backdrop_color")]
    pub backdrop_color: String,
    #[serde(default = "default_classic_backdrop_opacity")]
    pub backdrop_opacity: f64,
    #[serde(default = "default_classic_corner_radius_px")]
    pub corner_radius_px: u32,
    #[serde(default = "default_classic_padding_px")]
    pub padding_px: u32,
    #[serde(default = "default_classic_outline_color")]
    pub outline_color: String,
    #[serde(default = "default_classic_outline_px")]
    pub outline_px: u32,
    #[serde(default = "default_classic_gradient_height_pct")]
    pub gradient_height_pct: f64,
    #[serde(default = "default_classic_gradient_opacity_max")]
    pub gradient_opacity_max: f64,
}

impl Default for ClassicHookParams {
    fn default() -> Self {
        Self {
            backdrop_color: default_classic_backdrop_color(),
            backdrop_opacity: default_classic_backdrop_opacity(),
            corner_radius_px: default_classic_corner_radius_px(),
            padding_px: default_classic_padding_px(),
            outline_color: default_classic_outline_color(),
            outline_px: default_classic_outline_px(),
            gradient_height_pct: default_classic_gradient_height_pct(),
            gradient_opacity_max: default_classic_gradient_opacity_max(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HookConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub text: String,
    #[serde(default = "default_hook_style")]
    pub style: String,
    #[serde(default = "default_hook_duration")]
    pub duration_sec: f64,
    #[serde(default = "default_hook_y")]
    pub y_percent: u32,
    #[serde(default = "default_hook_font_size")]
    pub font_size: u32,
    #[serde(default = "default_hook_bg")]
    pub bg_color: String,
    #[serde(default = "default_hook_text_color")]
    pub text_color: String,
    #[serde(default)]
    pub kicker: String,
    #[serde(default)]
    pub tag: String,
    #[serde(default = "default_hook_start")]
    pub start_sec: f64,
    #[serde(default = "default_hook_fade_in")]
    pub fade_in_sec: f64,
    #[serde(default = "default_hook_fade_out")]
    pub fade_out_sec: f64,
    #[serde(default = "default_hook_wrap_width_frac")]
    pub wrap_width_frac: f64,
    #[serde(default = "default_hook_max_chars")]
    pub max_chars: usize,
    #[serde(default = "default_hook_uppercase")]
    pub uppercase: bool,
    #[serde(default)]
    pub sticker: StickerHookParams,
    #[serde(default)]
    pub comic: ComicHookParams,
    #[serde(default)]
    pub punchline: PunchlineHookParams,
    #[serde(default)]
    pub classic: ClassicHookParams,
}

impl HookConfig {
    pub fn is_sticker_style(&self) -> bool {
        self.style == "sticker" || self.style == "sticker_label"
    }

    pub fn has_sticker_labels(&self) -> bool {
        self.style == "sticker_label"
    }

    pub fn uses_png_overlay(&self) -> bool {
        matches!(
            self.style.as_str(),
            "sticker" | "sticker_label" | "comic" | "punchline" | "gradient" | "note"
        )
    }
}

impl Default for HookConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            text: String::new(),
            style: default_hook_style(),
            duration_sec: default_hook_duration(),
            y_percent: default_hook_y(),
            font_size: default_hook_font_size(),
            bg_color: default_hook_bg(),
            text_color: default_hook_text_color(),
            kicker: String::new(),
            tag: String::new(),
            start_sec: default_hook_start(),
            fade_in_sec: default_hook_fade_in(),
            fade_out_sec: default_hook_fade_out(),
            wrap_width_frac: default_hook_wrap_width_frac(),
            max_chars: default_hook_max_chars(),
            uppercase: default_hook_uppercase(),
            sticker: StickerHookParams::default(),
            comic: ComicHookParams::default(),
            punchline: PunchlineHookParams::default(),
            classic: ClassicHookParams::default(),
        }
    }
}

fn default_wm_kind() -> String {
    "text".to_string()
}

fn default_wm_text() -> String {
    "@KlipAdja".to_string()
}

fn default_wm_position() -> String {
    "top_right".to_string()
}

fn default_wm_opacity() -> f64 {
    0.75
}

fn default_wm_scale_pct() -> u32 {
    18
}

fn default_wm_margin_px() -> u32 {
    36
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WatermarkConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_wm_kind")]
    pub kind: String,
    #[serde(default = "default_wm_text")]
    pub text: String,
    #[serde(default)]
    pub image_path: String,
    #[serde(default = "default_wm_position")]
    pub position: String,
    #[serde(default = "default_wm_opacity")]
    pub opacity: f64,
    #[serde(default = "default_wm_scale_pct")]
    pub scale_pct: u32,
    #[serde(default = "default_wm_margin_px")]
    pub margin_px: u32,
}

impl Default for WatermarkConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            kind: default_wm_kind(),
            text: default_wm_text(),
            image_path: String::new(),
            position: default_wm_position(),
            opacity: default_wm_opacity(),
            scale_pct: default_wm_scale_pct(),
            margin_px: default_wm_margin_px(),
        }
    }
}

fn default_style_preset() -> String {
    "tiktok_viral".to_string()
}

fn default_animation_mode() -> String {
    "none".to_string()
}

fn default_box_color() -> String {
    "#F59E0B".to_string()
}

fn default_shadow_depth() -> u32 {
    2
}

fn default_reveal_mode() -> String {
    "chunk_karaoke".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CaptionConfig {
    pub enabled: bool,
    pub font_family: String,
    pub font_size: u32,
    pub primary_color: String,
    pub highlight_color: String,
    pub outline_color: String,
    pub outline_width: u32,
    pub active_scale_pct: u32,
    pub y_percent: u32,
    pub max_words_per_line: u32,
    pub uppercase: bool,
    #[serde(default = "default_style_preset")]
    pub style_preset: String,
    #[serde(default = "default_animation_mode")]
    pub animation_mode: String,
    #[serde(default = "default_reveal_mode")]
    pub reveal_mode: String,
    #[serde(default = "default_true")]
    pub highlight_enabled: bool,
    #[serde(default = "default_true")]
    pub font_weight_bold: bool,
    #[serde(default = "default_box_color")]
    pub box_color: String,
    #[serde(default)]
    pub box_opacity: f64,
    #[serde(default = "default_shadow_depth")]
    pub shadow_depth: u32,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub hook: HookConfig,
}

impl Default for CaptionConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            font_family: "THE BOLD FONT (FREE VERSION)".to_string(),
            font_size: 60,
            primary_color: "#FFFFFF".to_string(),
            highlight_color: "#FFD000".to_string(),
            outline_color: "#000000".to_string(),
            outline_width: 3,
            active_scale_pct: 112,
            y_percent: 70,
            max_words_per_line: 3,
            uppercase: true,
            style_preset: default_style_preset(),
            animation_mode: default_animation_mode(),
            reveal_mode: default_reveal_mode(),
            highlight_enabled: true,
            font_weight_bold: true,
            box_color: default_box_color(),
            box_opacity: 0.0,
            shadow_depth: default_shadow_depth(),
            italic: false,
            hook: HookConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub title: String,
    pub source_type: String,
    pub source_url: Option<String>,
    pub media_path: String,
    pub width: i64,
    pub height: i64,
    pub fps: f64,
    pub duration_sec: f64,
    pub heatmap_json: Option<String>,
    pub transcript_path: Option<String>,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Clip {
    pub id: String,
    pub project_id: String,
    pub order_index: i64,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    pub start_sec: f64,
    pub end_sec: f64,
    pub hook_score: Option<f64>,
    pub reason: Option<String>,
    pub source: String,
    pub layout_config: LayoutConfig,
    pub caption_config: CaptionConfig,
    pub words_override_json: Option<String>,
    pub render_status: String,
    pub render_path: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Job {
    pub id: String,
    pub project_id: String,
    pub clip_id: Option<String>,
    #[serde(rename = "type")]
    pub job_type: String,
    pub status: String,
    pub progress: f64,
    pub message: Option<String>,
    pub error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobEvent {
    pub job_id: String,
    pub project_id: String,
    pub clip_id: Option<String>,
    #[serde(rename = "type")]
    pub job_type: String,
    pub status: String,
    pub progress: f64,
    pub message: Option<String>,
    pub error: Option<String>,
}

fn default_llm_provider() -> String {
    "heuristic".to_string()
}

fn default_llm_base_url() -> String {
    "http://127.0.0.1:11434/v1".to_string()
}

fn default_llm_model() -> String {
    "llama3.1:8b".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub ffmpeg_path: String,
    pub ffprobe_path: String,
    pub yt_dlp_path: String,
    pub whisper_cli_path: String,
    pub whisper_model: String,
    pub default_fps: u32,
    #[serde(default = "default_llm_provider")]
    pub llm_provider: String,
    #[serde(default = "default_llm_base_url")]
    pub llm_base_url: String,
    #[serde(default = "default_llm_model")]
    pub llm_model: String,
    #[serde(default)]
    pub llm_api_key: String,
    #[serde(default)]
    pub default_watermark: WatermarkConfig,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ffmpeg_path: String::new(),
            ffprobe_path: String::new(),
            yt_dlp_path: String::new(),
            whisper_cli_path: String::new(),
            whisper_model: "ggml-medium.bin".to_string(),
            default_fps: 30,
            llm_provider: default_llm_provider(),
            llm_base_url: default_llm_base_url(),
            llm_model: default_llm_model(),
            llm_api_key: String::new(),
            default_watermark: WatermarkConfig::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TranscriptWord {
    pub word: String,
    pub start: f64,
    pub end: f64,
    pub probability: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub id: usize,
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub words: Vec<TranscriptWord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Transcript {
    pub language: String,
    pub duration_sec: f64,
    pub segments: Vec<TranscriptSegment>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HeatmapPoint {
    pub start_time: f64,
    pub end_time: f64,
    pub value: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HighlightCandidate {
    pub start_sec: f64,
    pub end_sec: f64,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub hook_kicker: String,
    #[serde(default)]
    pub hook_tag: String,
    pub hook_score: f64,
    pub reason: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HighlightOptions {
    #[serde(default = "default_llm_provider")]
    pub provider: String,
    #[serde(default = "default_min_sec")]
    pub min_sec: f64,
    #[serde(default = "default_max_sec")]
    pub max_sec: f64,
    #[serde(default)]
    pub max_clips: Option<usize>,
    #[serde(default = "default_min_score")]
    pub min_score: f64,
    #[serde(default = "default_true")]
    pub auto_facetrack: bool,
    #[serde(default = "default_speaker_switch_mode")]
    pub speaker_switch_mode: String,
    #[serde(default)]
    pub layout_mode: Option<LayoutMode>,
    #[serde(default = "default_content_preset")]
    pub content_preset: String,
    #[serde(default = "default_true")]
    pub normalize_audio_lufs: bool,
}

fn default_min_sec() -> f64 {
    20.0
}

fn default_max_sec() -> f64 {
    75.0
}

fn default_min_score() -> f64 {
    35.0
}

fn default_content_preset() -> String {
    "general".to_string()
}

impl Default for HighlightOptions {
    fn default() -> Self {
        Self {
            provider: default_llm_provider(),
            min_sec: default_min_sec(),
            max_sec: default_max_sec(),
            max_clips: None,
            min_score: default_min_score(),
            auto_facetrack: true,
            speaker_switch_mode: default_speaker_switch_mode(),
            layout_mode: None,
            content_preset: default_content_preset(),
            normalize_audio_lufs: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutPreset {
    pub id: String,
    pub name: String,
    pub layout_config: LayoutConfig,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptionPreset {
    pub id: String,
    pub name: String,
    pub caption_config: CaptionConfig,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolStatus {
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuStatus {
    pub name: Option<String>,
    pub vram_mib: Option<u32>,
    pub driver_version: Option<String>,
    #[serde(default)]
    pub cuda_backend_present: bool,
    pub vulkan_dll_present: bool,
    pub nvenc_available: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemProbe {
    pub gpu: GpuStatus,
    pub ffmpeg: ToolStatus,
    pub ffprobe: ToolStatus,
    pub yt_dlp: ToolStatus,
    pub whisper_cli: ToolStatus,
    pub whisper_models: Vec<String>,
    #[serde(default)]
    pub face_models: Vec<String>,
    pub bin_dir: String,
    pub data_dir: String,
}
