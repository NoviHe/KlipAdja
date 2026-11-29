import type {
  ClassicHookParams,
  ComicHookParams,
  HookConfig,
  PunchlineHookParams,
  StickerHookParams,
} from "../types/api";

export const STICKER_FONT_FAMILY = "Lilita One";
export const THE_BOLD_FONT_FAMILY = "THE BOLD FONT (FREE VERSION)";
export const POPPINS_FONT_FAMILY = "Poppins";
export const STICKER_REF_W = 1080;
export const STICKER_REF_H = 1920;
export const MAX_LABEL_CHARS = 26;
export const KICKER_SEED = 1;
export const TAG_SEED = 2;

export const DEFAULT_COMIC_PARAMS: ComicHookParams = {
  box_color: "#FFFFFF",
  border_color: "#000000",
  border_em: 0.08,
  shadow_color: "#2E7BFF",
  shadow_em: 0.14,
  accent_color: "#2E7BFF",
  pad_em: 0.3,
  line_height: 1.08,
  tilt_deg: -2,
};

export const DEFAULT_PUNCHLINE_PARAMS: PunchlineHookParams = {
  accent_color: "#D9FF38",
  accent_width_em: 0.075,
  accent_gap_em: 0.18,
  line_height: 0.98,
  shadow_color: "#000000",
  shadow_opacity: 0.58,
  shadow_blur_em: 0.065,
  shadow_offset_y_em: 0.07,
};

export const DEFAULT_GRADIENT_CLASSIC_PARAMS: ClassicHookParams = {
  backdrop_color: "#000000",
  backdrop_opacity: 0.62,
  corner_radius_px: 0,
  padding_px: 32,
  outline_color: "#000000",
  outline_px: 4,
  gradient_height_pct: 0.46,
  gradient_opacity_max: 0.85,
};

export const DEFAULT_NOTE_CLASSIC_PARAMS: ClassicHookParams = {
  backdrop_color: "#000000",
  backdrop_opacity: 0.68,
  corner_radius_px: 28,
  padding_px: 38,
  outline_color: "#000000",
  outline_px: 0,
  gradient_height_pct: 0,
  gradient_opacity_max: 0.85,
};

export const DEFAULT_STICKER_PARAMS: StickerHookParams = {
  fill_top: "#FFF7A0",
  fill_bottom: "#FFBE00",
  inner_stroke_color: "#000000",
  inner_stroke_em: 0.1,
  outer_stroke_color: "#FFFFFF",
  outer_stroke_em: 0.09,
  shadow_color: "#000000",
  shadow_opacity: 0.6,
  shadow_blur_em: 0.08,
  shadow_offset_y_em: 0.08,
  line_height: 1.05,
  label_fill: "#E3262F",
  label_text_color: "#FFFFFF",
  label_stroke_color: "#000000",
  label_stroke_em: 0.035,
  label_scale: 0.58,
  label_pad_x_em: 0.16,
  label_pad_y_em: 0.1,
  label_gap_em: -0.03,
  label_tilt_deg: 2.5,
  label_roughness: 0.18,
};

export function isStickerHookStyle(style?: string | null): boolean {
  return style === "sticker" || style === "sticker_label";
}

export function isLokaOverlayHookStyle(style?: string | null): boolean {
  return (
    style === "sticker" ||
    style === "sticker_label" ||
    style === "comic" ||
    style === "punchline" ||
    style === "gradient" ||
    style === "note"
  );
}

export function hasStickerLabels(style?: string | null): boolean {
  return style === "sticker_label";
}

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

function sanitizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const m = /^#?([0-9A-Fa-f]{6})$/.exec(raw.trim());
  return m ? `#${m[1].toUpperCase()}` : fallback;
}

export function resolveStickerParams(raw?: Partial<StickerHookParams>): StickerHookParams {
  const d = DEFAULT_STICKER_PARAMS;
  const r = raw ?? {};
  return {
    fill_top: sanitizeHex(r.fill_top, d.fill_top),
    fill_bottom: sanitizeHex(r.fill_bottom, d.fill_bottom),
    inner_stroke_color: sanitizeHex(r.inner_stroke_color, d.inner_stroke_color),
    inner_stroke_em: clampNum(r.inner_stroke_em, 0, 0.4, d.inner_stroke_em),
    outer_stroke_color: sanitizeHex(r.outer_stroke_color, d.outer_stroke_color),
    outer_stroke_em: clampNum(r.outer_stroke_em, 0, 0.4, d.outer_stroke_em),
    shadow_color: sanitizeHex(r.shadow_color, d.shadow_color),
    shadow_opacity: clampNum(r.shadow_opacity, 0, 1, d.shadow_opacity),
    shadow_blur_em: clampNum(r.shadow_blur_em, 0, 0.5, d.shadow_blur_em),
    shadow_offset_y_em: clampNum(r.shadow_offset_y_em, -0.5, 0.5, d.shadow_offset_y_em),
    line_height: clampNum(r.line_height, 0.7, 2.0, d.line_height),
    label_fill: sanitizeHex(r.label_fill, d.label_fill),
    label_text_color: sanitizeHex(r.label_text_color, d.label_text_color),
    label_stroke_color: sanitizeHex(r.label_stroke_color, d.label_stroke_color),
    label_stroke_em: clampNum(r.label_stroke_em, 0, 0.2, d.label_stroke_em),
    label_scale: clampNum(r.label_scale, 0.2, 1.0, d.label_scale),
    label_pad_x_em: clampNum(r.label_pad_x_em, 0, 0.5, d.label_pad_x_em),
    label_pad_y_em: clampNum(r.label_pad_y_em, 0, 0.5, d.label_pad_y_em),
    label_gap_em: clampNum(r.label_gap_em, -0.3, 0.5, d.label_gap_em),
    label_tilt_deg: clampNum(r.label_tilt_deg, -15, 15, d.label_tilt_deg),
    label_roughness: clampNum(r.label_roughness, 0, 0.5, d.label_roughness),
  };
}

export function resolveComicParams(raw?: Partial<ComicHookParams>): ComicHookParams {
  const d = DEFAULT_COMIC_PARAMS;
  const r = raw ?? {};
  return {
    box_color: sanitizeHex(r.box_color, d.box_color),
    border_color: sanitizeHex(r.border_color, d.border_color),
    border_em: clampNum(r.border_em, 0, 0.3, d.border_em),
    shadow_color: sanitizeHex(r.shadow_color, d.shadow_color),
    shadow_em: clampNum(r.shadow_em, 0, 0.5, d.shadow_em),
    accent_color: sanitizeHex(r.accent_color, d.accent_color),
    pad_em: clampNum(r.pad_em, 0.05, 1.0, d.pad_em),
    line_height: clampNum(r.line_height, 0.7, 1.5, d.line_height),
    tilt_deg: clampNum(r.tilt_deg, -10, 10, d.tilt_deg),
  };
}

export function resolvePunchlineParams(raw?: Partial<PunchlineHookParams>): PunchlineHookParams {
  const d = DEFAULT_PUNCHLINE_PARAMS;
  const r = raw ?? {};
  return {
    accent_color: sanitizeHex(r.accent_color, d.accent_color),
    accent_width_em: clampNum(r.accent_width_em, 0.02, 0.2, d.accent_width_em),
    accent_gap_em: clampNum(r.accent_gap_em, 0, 0.6, d.accent_gap_em),
    line_height: clampNum(r.line_height, 0.7, 1.5, d.line_height),
    shadow_color: sanitizeHex(r.shadow_color, d.shadow_color),
    shadow_opacity: clampNum(r.shadow_opacity, 0, 1, d.shadow_opacity),
    shadow_blur_em: clampNum(r.shadow_blur_em, 0, 0.5, d.shadow_blur_em),
    shadow_offset_y_em: clampNum(r.shadow_offset_y_em, -0.5, 0.5, d.shadow_offset_y_em),
  };
}

export function resolveClassicParams(
  raw?: Partial<ClassicHookParams>,
  defaults: ClassicHookParams = DEFAULT_GRADIENT_CLASSIC_PARAMS
): ClassicHookParams {
  const r = raw ?? {};
  return {
    backdrop_color: sanitizeHex(r.backdrop_color, defaults.backdrop_color),
    backdrop_opacity: clampNum(r.backdrop_opacity, 0, 1, defaults.backdrop_opacity),
    corner_radius_px: Math.round(clampNum(r.corner_radius_px, 0, 120, defaults.corner_radius_px)),
    padding_px: Math.round(clampNum(r.padding_px, 0, 200, defaults.padding_px)),
    outline_color: sanitizeHex(r.outline_color, defaults.outline_color),
    outline_px: Math.round(clampNum(r.outline_px, 0, 20, defaults.outline_px)),
    gradient_height_pct: clampNum(r.gradient_height_pct, 0, 1, defaults.gradient_height_pct),
    gradient_opacity_max: clampNum(r.gradient_opacity_max, 0, 1, defaults.gradient_opacity_max),
  };
}

export interface BoxHookLayout {
  lines: string[];
  widths: number[];
  baselines: number[];
  left: number;
  blockTop: number;
  blockBottom: number;
}

/** Exact port of Loka Clip `lx()` for `comic` and `punchline` centered around (0, 0). */
export function layoutBoxHook(
  text: string,
  opts: { em: number; lineHeight: number; wrapWidthFrac: number; capHeight: number },
  measure: (s: string) => number
): BoxHookLayout {
  const lines = wrapStickerLines(text, STICKER_REF_W * opts.wrapWidthFrac, measure);
  const widths = lines.map(measure);
  const maxW = Math.max(0, ...widths);
  const lineH = opts.em * opts.lineHeight;
  const totalH = lineH * lines.length;
  const left = -maxW / 2;
  const top = -totalH / 2;
  return {
    lines,
    widths,
    baselines: lines.map((_, i) => top + lineH * i + lineH / 2 + opts.capHeight / 2),
    left,
    blockTop: top,
    blockBottom: top + totalH,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = sanitizeHex(hex, "#000000").slice(1);
  const n = parseInt(clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function truncateHookText(raw: string, uppercase: boolean, maxChars: number): string {
  const trimmed = raw.trim();
  const cased = uppercase ? trimmed.toUpperCase() : trimmed;
  const limit = Math.min(120, Math.max(10, Math.round(maxChars)));
  const chars = Array.from(cased);
  if (chars.length <= limit) return cased;
  const prefix = chars.slice(0, limit).join("");
  const lastSpace = prefix.lastIndexOf(" ");
  return lastSpace > 0 ? prefix.slice(0, lastSpace) : prefix;
}

export function sanitizeHookLabel(raw: string | undefined, uppercase: boolean): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  const cased = uppercase ? trimmed.toUpperCase() : trimmed;
  const capped = Array.from(cased).slice(0, MAX_LABEL_CHARS).join("").trim();
  return capped || null;
}

/** Deterministic 32-bit PRNG matching Loka Clip `V_(seed, idx)` and Rust `sticker_prng`. */
export function stickerPrng(seed: number, idx: number): number {
  let n = (Math.imul(seed, 2654435761) + idx) >>> 0;
  n ^= n >>> 16;
  n = Math.imul(n, 2146121005) >>> 0;
  n ^= n >>> 15;
  n = Math.imul(n, 2221713035) >>> 0;
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

export function buildTornRibbonPolygon(
  x: number,
  y: number,
  w: number,
  h: number,
  amp: number,
  seed: number
): [number, number][] {
  const jitter = (idx: number) => (stickerPrng(seed, idx) - 0.5) * amp;
  const l = Math.max(2, Math.round(w / Math.max(1, h * 0.5)));
  const c = 3;
  const pts: [number, number][] = [];
  for (let u = 0; u < l; u++) pts.push([x + (w * u) / l, y + jitter(u)]);
  for (let u = 0; u < c; u++) pts.push([x + w + jitter(100 + u), y + (h * u) / c]);
  for (let u = 0; u < l; u++) pts.push([x + w - (w * u) / l, y + h + jitter(200 + u)]);
  for (let u = 0; u < c; u++) pts.push([x + jitter(300 + u), y + h - (h * u) / c]);
  return pts;
}

export function wrapStickerLines(
  text: string,
  maxWidth: number,
  measure: (s: string) => number
): string[] {
  const lines: string[] = [];
  let current = "";
  let currentW = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const token = current ? ` ${word}` : word;
    const tokenW = measure(token);
    if (current && currentW + tokenW > maxWidth) {
      lines.push(current);
      current = word;
      currentW = measure(word);
    } else {
      current += token;
      currentW += tokenW;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export interface RibbonBox {
  text: string;
  textWidth: number;
  x: number;
  y: number;
  w: number;
  h: number;
  baseline: number;
}

export interface StickerHookLayout {
  lines: string[];
  widths: number[];
  baselines: number[];
  centerX: number;
  kicker: RibbonBox | null;
  tag: RibbonBox | null;
  blockTop: number;
  blockBottom: number;
}

export function layoutStickerHook(
  text: string,
  kickerRaw: string | null,
  tagRaw: string | null,
  opts: {
    em: number;
    capHeight: number;
    wrapWidthFrac: number;
    params: StickerHookParams;
  },
  measureMain: (s: string) => number
): StickerHookLayout {
  const { em, capHeight, wrapWidthFrac, params: p } = opts;
  const lines = wrapStickerLines(text, STICKER_REF_W * wrapWidthFrac, measureMain);
  const widths = lines.map(measureMain);
  const lineH = p.line_height * em;
  const linesTotalH = lineH * lines.length;
  const labelCapH = capHeight * p.label_scale;
  const padX = p.label_pad_x_em * em;
  const padY = p.label_pad_y_em * em;
  const gap = p.label_gap_em * em;

  const measureRibbon = (raw: string | null) => {
    const t = raw?.trim();
    if (!t) return null;
    const tw = measureMain(t) * p.label_scale;
    return { text: t, textWidth: tw, w: tw + padX * 2, h: labelCapH + padY * 2 };
  };

  const k = measureRibbon(kickerRaw);
  const tg = measureRibbon(tagRaw);
  const kBlockH = k ? k.h + gap : 0;
  const tBlockH = tg ? tg.h + gap : 0;
  const totalH = kBlockH + linesTotalH + tBlockH;

  // Centered around local origin (0, 0) so container can place center at (50%, y_percent%)
  const blockTop = -totalH / 2;
  const linesTop = blockTop + kBlockH;
  const baselines = lines.map((_, i) => linesTop + lineH * i + lineH / 2 + capHeight / 2);

  const kicker: RibbonBox | null = k
    ? {
        ...k,
        x: -k.w / 2,
        y: blockTop,
        baseline: blockTop + padY + labelCapH,
      }
    : null;

  const tag: RibbonBox | null = tg
    ? {
        ...tg,
        x: -tg.w / 2,
        y: linesTop + linesTotalH + gap,
        baseline: linesTop + linesTotalH + gap + padY + labelCapH,
      }
    : null;

  return {
    lines,
    widths,
    baselines,
    centerX: 0,
    kicker,
    tag,
    blockTop,
    blockBottom: blockTop + totalH,
  };
}

export function computeHookFadeOpacity(hook: HookConfig, relTimeSec: number, clipDurSec: number): number {
  if (!hook.enabled) return 0;
  const start = Math.max(0, hook.start_sec ?? 0);
  const minDur = Math.min(0.5, Math.max(0.05, clipDurSec - start));
  const dur = Math.min(Math.max(hook.duration_sec || 5, minDur), Math.max(minDur, clipDurSec - start));
  const end = Math.min(clipDurSec, start + dur);
  if (relTimeSec < start || relTimeSec > end) return 0;

  const fi = Math.min(dur, Math.max(0, hook.fade_in_sec ?? 0));
  const fo = Math.min(Math.max(0, dur - fi), Math.max(0, hook.fade_out_sec ?? 0.5));
  let alpha = 1;
  if (fi > 0.01 && relTimeSec - start < fi) {
    alpha = Math.min(alpha, (relTimeSec - start) / fi);
  }
  if (fo > 0.01 && end - relTimeSec < fo) {
    alpha = Math.min(alpha, (end - relTimeSec) / fo);
  }
  return Math.max(0, Math.min(1, alpha));
}
