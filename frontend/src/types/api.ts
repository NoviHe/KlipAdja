export interface ToolStatus {
  available: boolean;
  path: string | null;
  version: string | null;
  source: string | null;
}

export interface GpuStatus {
  name: string | null;
  vram_mib: number | null;
  driver_version: string | null;
  cuda_backend_present: boolean;
  vulkan_dll_present: boolean;
  nvenc_available: boolean;
}

export interface SystemProbe {
  gpu: GpuStatus;
  ffmpeg: ToolStatus;
  ffprobe: ToolStatus;
  yt_dlp: ToolStatus;
  whisper_cli: ToolStatus;
  whisper_models: string[];
  face_models?: string[];
  bin_dir: string;
  data_dir: string;
}

export interface ToolUpdateItem {
  id: string;
  name: string;
  installed: boolean;
  installed_version: string | null;
  latest_version: string | null;
  update_available: boolean;
  download_url: string | null;
  asset_name: string | null;
  size_bytes: number | null;
  error: string | null;
}

export interface ToolsUpdateCheckResponse {
  checked_at: string;
  tools: ToolUpdateItem[];
  missing_required: string[];
  updates_available: string[];
}

export interface ToolDownloadProgress {
  id: string;
  status: "downloading" | "extracting" | "done" | "error" | string;
  progress: number;
  downloaded_bytes: number;
  total_bytes: number | null;
  message: string | null;
  error: string | null;
}

export interface AppSettings {
  ffmpeg_path: string;
  ffprobe_path: string;
  yt_dlp_path: string;
  whisper_cli_path: string;
  whisper_model: string;
  default_fps: number;
  llm_provider: string;
  llm_base_url: string;
  llm_model: string;
  llm_api_key: string;
  default_watermark?: WatermarkConfig;
}

export interface StickerHookParams {
  fill_top: string;
  fill_bottom: string;
  inner_stroke_color: string;
  inner_stroke_em: number;
  outer_stroke_color: string;
  outer_stroke_em: number;
  shadow_color: string;
  shadow_opacity: number;
  shadow_blur_em: number;
  shadow_offset_y_em: number;
  line_height: number;
  label_fill: string;
  label_text_color: string;
  label_stroke_color: string;
  label_stroke_em: number;
  label_scale: number;
  label_pad_x_em: number;
  label_pad_y_em: number;
  label_gap_em: number;
  label_tilt_deg: number;
  label_roughness: number;
}

export interface ComicHookParams {
  box_color: string;
  border_color: string;
  border_em: number;
  shadow_color: string;
  shadow_em: number;
  accent_color: string;
  pad_em: number;
  line_height: number;
  tilt_deg: number;
}

export interface PunchlineHookParams {
  accent_color: string;
  accent_width_em: number;
  accent_gap_em: number;
  line_height: number;
  shadow_color: string;
  shadow_opacity: number;
  shadow_blur_em: number;
  shadow_offset_y_em: number;
}

export interface ClassicHookParams {
  backdrop_color: string;
  backdrop_opacity: number;
  corner_radius_px: number;
  padding_px: number;
  outline_color: string;
  outline_px: number;
  gradient_height_pct: number;
  gradient_opacity_max: number;
}

export interface HookConfig {
  enabled: boolean;
  text: string;
  style:
    | "sticker"
    | "sticker_label"
    | "comic"
    | "punchline"
    | "gradient"
    | "note"
    | "bold_card"
    | "red_pill"
    | "yellow_tape"
    | "minimal_top"
    | "neon_banner"
    | string;
  duration_sec: number;
  y_percent: number;
  font_size: number;
  bg_color: string;
  text_color: string;
  kicker?: string;
  tag?: string;
  start_sec?: number;
  fade_in_sec?: number;
  fade_out_sec?: number;
  wrap_width_frac?: number;
  max_chars?: number;
  uppercase?: boolean;
  sticker?: Partial<StickerHookParams>;
  comic?: Partial<ComicHookParams>;
  punchline?: Partial<PunchlineHookParams>;
  classic?: Partial<ClassicHookParams>;
}

export interface WatermarkConfig {
  enabled: boolean;
  kind: "text" | "image" | string;
  text: string;
  image_path: string;
  position: "top_left" | "top_right" | "bottom_left" | "bottom_right" | "center" | string;
  opacity: number;
  scale_pct: number;
  margin_px: number;
}

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LayoutMode = "facecam_top" | "full_vertical" | "auto_facetrack" | "blur_fill";
export type FitMode = "cover" | "contain";

export interface SpeakerKeyframe {
  time_sec: number;
  center_x: number;
  center_y: number;
}

export interface LayoutConfig {
  mode: LayoutMode;
  output_width: number;
  output_height: number;
  fps: number;
  split_ratio: number;
  divider_px: number;
  divider_color: string;
  top_fit: FitMode;
  bottom_fit: FitMode;
  top_crop: NormalizedRect;
  bottom_crop: NormalizedRect;
  speaker_switch_mode?: "smooth" | "cut";
  speaker_track?: SpeakerKeyframe[];
  normalize_audio_lufs?: boolean;
  watermark?: WatermarkConfig;
}

export interface CaptionConfig {
  enabled: boolean;
  font_family: string;
  font_size: number;
  primary_color: string;
  highlight_color: string;
  outline_color: string;
  outline_width: number;
  active_scale_pct: number;
  y_percent: number;
  max_words_per_line: number;
  uppercase: boolean;
  style_preset?: string;
  animation_mode?:
    | "none"
    | "fade"
    | "pop"
    | "bump"
    | "slam"
    | "glow"
    | "neon"
    | "comic"
    | "word_box"
    | "box"
    | "clean"
    | string;
  reveal_mode?: "chunk_karaoke" | "per_word" | "karaoke_sweep" | "segment_static" | string;
  highlight_enabled?: boolean;
  font_weight_bold?: boolean;
  box_color?: string;
  box_opacity?: number;
  shadow_depth?: number;
  italic?: boolean;
  hook?: HookConfig;
}

export interface LayoutPreset {
  id: string;
  name: string;
  layout_config: LayoutConfig;
  created_at: string;
}

export interface CaptionPreset {
  id: string;
  name: string;
  caption_config: CaptionConfig;
  created_at: string;
}

export interface Project {
  id: string;
  title: string;
  source_type: "youtube" | "local" | string;
  source_url: string | null;
  media_path: string;
  width: number;
  height: number;
  fps: number;
  duration_sec: number;
  heatmap_json: string | null;
  transcript_path: string | null;
  status: string;
  created_at: string;
}

export interface Clip {
  id: string;
  project_id: string;
  order_index: number;
  title: string;
  description: string | null;
  start_sec: number;
  end_sec: number;
  hook_score: number | null;
  reason: string | null;
  source: string;
  layout_config: LayoutConfig;
  caption_config: CaptionConfig;
  render_status: string;
  render_path: string | null;
  created_at: string;
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
  probability: number;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  words: TranscriptWord[];
}

export interface Transcript {
  language: string;
  duration_sec: number;
  segments: TranscriptSegment[];
}

export interface TranscribeRequest {
  model?: string;
  language?: string;
  use_gpu: boolean;
}

export interface HighlightOptions {
  provider: string;
  min_sec: number;
  max_sec: number;
  max_clips: number | null;
  min_score: number;
  auto_facetrack?: boolean;
  speaker_switch_mode?: "smooth" | "cut";
  layout_mode?: LayoutMode;
  content_preset?: "general" | "gta6_gaming" | string;
  normalize_audio_lufs?: boolean;
}

export interface CreateClipRequest {
  title?: string;
  start_sec: number;
  end_sec: number;
}

export interface UpdateClipRequest {
  title?: string;
  description?: string;
  start_sec?: number;
  end_sec?: number;
  layout_config?: LayoutConfig;
  caption_config?: CaptionConfig;
}

export interface ApplyLayoutRequest {
  clip_ids?: string[] | null;
  layout_config?: LayoutConfig;
  caption_config?: CaptionConfig;
}

export interface Job {
  id: string;
  project_id: string;
  clip_id: string | null;
  type: string;
  status: string;
  progress: number;
  message: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobEvent {
  job_id: string;
  project_id: string;
  clip_id: string | null;
  type: string;
  status: string;
  progress: number;
  message: string | null;
  error: string | null;
}

export interface ProjectDetailResponse {
  project: Project;
  clips: Clip[];
}

export interface CreateProjectRequest {
  source_type: "youtube" | "local";
  source_url?: string;
  local_path?: string;
  title?: string;
}

export interface CreateProjectResponse {
  project: Project;
  job: Job;
}
