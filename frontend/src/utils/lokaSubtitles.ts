import type { CaptionConfig, Transcript, TranscriptSegment, TranscriptWord } from "../types/api";
import { THE_BOLD_FONT_FAMILY, hexToRgba } from "./stickerHook";

export interface LokaSubtitlePreset {
  id: string;
  label: string;
  description: string;
  isNew?: boolean;
  patch: Partial<CaptionConfig>;
}

export const LOKA_SUBTITLE_PRESETS: LokaSubtitlePreset[] = [
  {
    id: "tiktok_viral",
    label: "TikTok Viral",
    description: "3 kata · highlight",
    patch: {
      style_preset: "tiktok_viral",
      reveal_mode: "chunk_karaoke",
      max_words_per_line: 3,
      font_family: THE_BOLD_FONT_FAMILY,
      font_size: 60,
      font_weight_bold: true,
      primary_color: "#FFFFFF",
      highlight_color: "#FFD000",
      highlight_enabled: true,
      outline_color: "#000000",
      outline_width: 3,
      animation_mode: "none",
      box_opacity: 0,
      shadow_depth: 2,
      italic: false,
      uppercase: true,
      y_percent: 70,
    },
  },
  {
    id: "box_pop",
    label: "Box Pop",
    description: "3 kata · kotak di kata aktif",
    isNew: true,
    patch: {
      style_preset: "box_pop",
      reveal_mode: "chunk_karaoke",
      max_words_per_line: 3,
      font_family: THE_BOLD_FONT_FAMILY,
      font_size: 72,
      font_weight_bold: true,
      primary_color: "#FFFFFF",
      highlight_color: "#7B2EFF",
      box_color: "#7B2EFF",
      highlight_enabled: true,
      outline_color: "#000000",
      outline_width: 6,
      animation_mode: "word_box",
      box_opacity: 0,
      shadow_depth: 2,
      italic: false,
      uppercase: true,
      y_percent: 70,
    },
  },
  {
    id: "classic_karaoke",
    label: "Classic Karaoke",
    description: "Sapuan karaoke",
    patch: {
      style_preset: "classic_karaoke",
      reveal_mode: "karaoke_sweep",
      max_words_per_line: 3,
      font_family: "Arial Black",
      font_size: 56,
      font_weight_bold: true,
      primary_color: "#FFFFFF",
      highlight_color: "#00FFD0",
      highlight_enabled: true,
      outline_color: "#000000",
      outline_width: 3,
      animation_mode: "bump",
      box_opacity: 0,
      shadow_depth: 2,
      italic: false,
      uppercase: false,
      y_percent: 70,
    },
  },
  {
    id: "comic",
    label: "Comic",
    description: "3 kata · kotak komik",
    isNew: true,
    patch: {
      style_preset: "comic",
      reveal_mode: "chunk_karaoke",
      max_words_per_line: 3,
      font_family: THE_BOLD_FONT_FAMILY,
      font_size: 84,
      font_weight_bold: true,
      primary_color: "#111111",
      highlight_color: "#2E7BFF",
      box_color: "#FFFFFF",
      highlight_enabled: true,
      outline_color: "#000000",
      outline_width: 8,
      animation_mode: "comic",
      box_opacity: 0,
      shadow_depth: 2,
      italic: false,
      uppercase: true,
      y_percent: 70,
    },
  },
  {
    id: "glow",
    label: "Glow",
    description: "2 kata · menyala",
    isNew: true,
    patch: {
      style_preset: "glow",
      reveal_mode: "chunk_karaoke",
      max_words_per_line: 2,
      font_family: THE_BOLD_FONT_FAMILY,
      font_size: 96,
      font_weight_bold: true,
      primary_color: "#FFFFFF",
      highlight_color: "#3DFF6E",
      highlight_enabled: true,
      outline_color: "#000000",
      outline_width: 6,
      animation_mode: "glow",
      box_opacity: 0,
      shadow_depth: 4,
      italic: false,
      uppercase: true,
      y_percent: 70,
    },
  },
  {
    id: "minimalist",
    label: "Minimalist",
    description: "Statis",
    patch: {
      style_preset: "minimalist",
      reveal_mode: "segment_static",
      max_words_per_line: 0,
      font_family: "Arial",
      font_size: 48,
      font_weight_bold: false,
      primary_color: "#FFFFFF",
      highlight_color: "#FFFFFF",
      highlight_enabled: false,
      outline_color: "#000000",
      outline_width: 18,
      box_color: "#000000",
      box_opacity: 0.62,
      animation_mode: "fade",
      shadow_depth: 0,
      italic: false,
      uppercase: false,
      y_percent: 70,
    },
  },
  {
    id: "neon",
    label: "Neon",
    description: "2 kata · neon",
    isNew: true,
    patch: {
      style_preset: "neon",
      reveal_mode: "chunk_karaoke",
      max_words_per_line: 2,
      font_family: THE_BOLD_FONT_FAMILY,
      font_size: 96,
      font_weight_bold: true,
      primary_color: "#FFFFFF",
      highlight_color: "#FF40FF",
      highlight_enabled: true,
      outline_color: "#00D0FF",
      outline_width: 3,
      animation_mode: "neon",
      box_opacity: 0,
      shadow_depth: 2,
      italic: false,
      uppercase: true,
      y_percent: 70,
    },
  },
  {
    id: "slam",
    label: "Slam",
    description: "Per kata · hentak",
    isNew: true,
    patch: {
      style_preset: "slam",
      reveal_mode: "per_word",
      max_words_per_line: 1,
      font_family: THE_BOLD_FONT_FAMILY,
      font_size: 110,
      font_weight_bold: true,
      primary_color: "#FFFFFF",
      highlight_color: "#FFE500",
      highlight_enabled: true,
      outline_color: "#000000",
      outline_width: 7,
      animation_mode: "slam",
      box_opacity: 0,
      shadow_depth: 5,
      italic: false,
      uppercase: true,
      y_percent: 70,
    },
  },
  {
    id: "word_pop",
    label: "Word Pop (Reels)",
    description: "Per kata",
    patch: {
      style_preset: "word_pop",
      reveal_mode: "per_word",
      max_words_per_line: 1,
      font_family: THE_BOLD_FONT_FAMILY,
      font_size: 72,
      font_weight_bold: true,
      primary_color: "#FFFFFF",
      highlight_color: "#FFD000",
      highlight_enabled: false,
      outline_color: "#000000",
      outline_width: 4,
      animation_mode: "pop",
      box_opacity: 0,
      shadow_depth: 2,
      italic: false,
      uppercase: true,
      y_percent: 53,
    },
  },
];

export const MINIMALIST_BOX_ALPHA = 1 - 96 / 255;

const LIBASS_SIZE_FACTORS: Record<string, number> = {
  "the bold font (free version)": 0.848,
  "arial black": 0.716,
  arial: 0.896,
};

export function libassFontScaleFactor(fontFamily: string): number {
  return LIBASS_SIZE_FACTORS[fontFamily.trim().toLowerCase()] ?? 1;
}

export function scaledSubtitleFontPx(fontFamily: string, fontSizePx: number): number {
  return fontSizePx * libassFontScaleFactor(fontFamily);
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function outlineTextShadow(px: number, color: string): string {
  if (px <= 0) return "none";
  return [
    [0, -px],
    [0, px],
    [-px, 0],
    [px, 0],
    [-px, -px],
    [px, -px],
    [-px, px],
    [px, px],
  ]
    .map(([dx, dy]) => `${dx}px ${dy}px 0 ${color}`)
    .join(", ");
}

export function isSlamHighlightWord(word: string): boolean {
  return Array.from(word).filter((ch) => /[\p{L}\p{N}]/u.test(ch)).length >= 5;
}

export function slamTiltDeg(idx: number): number {
  return idx % 2 === 0 ? -3 : 3;
}

export function comicChunkTiltDeg(chunkIdx: number): number {
  return chunkIdx % 2 === 0 ? -2 : 2;
}

export interface AnimTransform {
  scaleX: number;
  scaleY: number;
  opacity: number;
  blurPx?: number;
}

export function evalSlamAnim(dt: number): AnimTransform {
  if (dt < 0) return { scaleX: 1, scaleY: 1, opacity: 1, blurPx: 0 };
  if (dt < 0.11) {
    const p = Math.pow(dt / 0.11, 1 / 1.6);
    const s = 1.9 + (0.96 - 1.9) * p;
    const minOp = 1 - 160 / 255;
    return { scaleX: s, scaleY: s, opacity: minOp + (1 - minOp) * p, blurPx: 8 * (1 - p) };
  }
  if (dt < 0.17) {
    const p = (dt - 0.11) / 0.06;
    return { scaleX: 0.96 + 0.1 * p, scaleY: 0.96 - 0.02 * p, opacity: 1, blurPx: 0 };
  }
  if (dt < 0.24) {
    const p = (dt - 0.17) / 0.07;
    return { scaleX: 1.06 - 0.06 * p, scaleY: 0.94 + 0.06 * p, opacity: 1, blurPx: 0 };
  }
  return { scaleX: 1, scaleY: 1, opacity: 1, blurPx: 0 };
}

export function evalSubtitleAnim(
  anim: string,
  t: number,
  start: number,
  end: number
): AnimTransform {
  const dt = t - start;
  if (dt < 0) return { scaleX: 1, scaleY: 1, opacity: 1 };
  switch (anim) {
    case "pop": {
      if (dt >= 0.16) return { scaleX: 1, scaleY: 1, opacity: 1 };
      if (dt < 0.08) {
        const s = 0.6 + 0.52 * Math.pow(dt / 0.08, 1 / 1.4);
        return { scaleX: s, scaleY: s, opacity: 1 };
      }
      const s = 1.12 - 0.12 * ((dt - 0.08) / 0.08);
      return { scaleX: s, scaleY: s, opacity: 1 };
    }
    case "fade": {
      const rem = end - t;
      const op = Math.min(clamp01(dt / 0.2), clamp01(rem / 0.15));
      const sy = 0.92 + 0.08 * clamp01(dt / 0.18);
      return { scaleX: 1, scaleY: sy, opacity: op };
    }
    case "slam":
      return evalSlamAnim(dt);
    default:
      return { scaleX: 1, scaleY: 1, opacity: 1 };
  }
}

export function evalKaraokeBumpScaleY(dt: number): number {
  if (dt < 0 || dt >= 0.15) return 1;
  if (dt < 0.07) return 1 + 0.2 * Math.pow(dt / 0.07, 1 / 1.2);
  return 1.2 - 0.2 * ((dt - 0.07) / 0.08);
}

export function evalWordBoxScale(dt: number): number {
  if (dt < 0) return 1;
  if (dt < 0.09) return 0.85 + 0.27 * Math.pow(dt / 0.09, 1 / 1.4);
  if (dt < 0.17) return 1.12 - 0.06 * ((dt - 0.09) / 0.08);
  return 1.06;
}

export function evalComicEntryScale(dt: number): number {
  if (dt < 0 || dt >= 0.17) return 1;
  if (dt < 0.09) return 0.7 + 0.38 * Math.pow(dt / 0.09, 1 / 1.4);
  return 1.08 - 0.08 * ((dt - 0.09) / 0.08);
}

export function evalGlowNeonWordScale(mode: "glow" | "neon", dt: number): number {
  if (dt <= 0) return 1;
  if (mode === "glow") {
    if (dt < 0.09) return 1 + 0.18 * Math.pow(dt / 0.09, 1 / 1.5);
    if (dt < 0.17) return 1.18 - 0.06 * ((dt - 0.09) / 0.08);
    return 1.12;
  }
  return dt < 0.12 ? 1 + 0.12 * (dt / 0.12) : 1.12;
}

export function evalGlowNeonEntry(
  mode: "glow" | "neon",
  dt: number
): { opacity: number; blurPx: number } {
  if (dt < 0) return { opacity: 1, blurPx: 0 };
  if (mode === "glow") return { opacity: Math.min(1, dt / 0.12), blurPx: 0 };
  return { opacity: 1, blurPx: 6 * Math.max(0, 1 - dt / 0.16) };
}

export function glowWordCssStyle(
  fontSizePx: number,
  outlinePx: number,
  outlineColor: string,
  highlightColor: string,
  scale: number
): React.CSSProperties {
  const halo = Math.max(4, Math.round(fontSizePx * 0.146)) * scale;
  const blur = Math.max(4, Math.round(fontSizePx * 0.125)) * scale;
  const rgba = hexToRgba(highlightColor, 1 - 96 / 255);
  const sh = 4 * scale;
  return {
    color: highlightColor,
    textShadow: [
      outlineTextShadow(outlinePx * scale, outlineColor),
      `${sh}px ${sh}px 0 rgba(0,0,0,0.5)`,
      `0 0 ${blur}px ${rgba}`,
      `0 0 ${halo + blur}px ${rgba}`,
    ].join(", "),
  };
}

export function neonTextShadow(fontSizePx: number, color: string, scale: number): string {
  const s = Math.max(4, Math.round(fontSizePx * 0.1)) * scale;
  const r = Math.max(4, Math.round(fontSizePx * 0.115)) * scale;
  return [
    outlineTextShadow(2 * scale, "#002040"),
    `0 0 ${r}px ${color}`,
    `0 0 ${s + r}px ${color}`,
    `0 0 ${2 * (s + r)}px ${color}`,
  ].join(", ");
}

export function comicContainerCss(
  fontSizePx: number,
  outlinePx: number,
  borderColor: string,
  boxColor: string,
  shadowColor: string,
  scale: number
): React.CSSProperties {
  const pad = Math.round(fontSizePx * 0.26) * scale;
  const off = Math.round(fontSizePx * 0.14) * scale;
  return {
    backgroundColor: boxColor,
    border: `${outlinePx * scale}px solid ${borderColor}`,
    boxShadow: `${off}px ${off}px 0 ${shadowColor}`,
    padding: `${pad}px`,
    textShadow: "none",
    lineHeight: 1,
  };
}

export function wordBoxPillCss(
  fontSizePx: number,
  bgColor: string,
  scale: number,
  animScale: number
): React.CSSProperties {
  const pad = Math.round(fontSizePx * 0.18) * scale;
  return {
    display: "inline-block",
    backgroundColor: bgColor,
    padding: `${pad}px`,
    margin: `${-pad}px`,
    lineHeight: 1,
    textShadow: "none",
    transform: animScale !== 1 ? `scale(${animScale})` : undefined,
  };
}

export function wrapMinimalistLines(text: string, maxChars = 25): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.trim().split(/\s+/).filter(Boolean)) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function findActiveTranscriptSegment(
  transcript: Transcript | null,
  clipStart: number,
  clipEnd: number,
  t: number
): TranscriptSegment | null {
  if (!transcript || t < clipStart || t > clipEnd) return null;
  for (const seg of transcript.segments) {
    if (seg.end < clipStart || seg.start > clipEnd) continue;
    if (t >= seg.start && t <= seg.end) return seg;
  }
  return null;
}

export function collectClipWords(
  transcript: Transcript | null,
  clipStart: number,
  clipEnd: number
): TranscriptWord[] {
  if (!transcript) return [];
  const words: TranscriptWord[] = [];
  for (const seg of transcript.segments) {
    if (seg.end < clipStart || seg.start > clipEnd) continue;
    for (const w of seg.words) {
      if (w.end >= clipStart && w.start <= clipEnd && w.word.trim()) {
        words.push(w);
      }
    }
  }
  return words;
}

export function findActiveWordIndex(words: TranscriptWord[], t: number): number {
  if (!words.length) return -1;
  for (let i = 0; i < words.length; i++) {
    if (t >= words[i].start && t <= words[i].end) return i;
  }
  for (let i = words.length - 1; i >= 0; i--) {
    if (words[i].start <= t) {
      return t - words[i].end <= 0.25 ? i : -1;
    }
  }
  return -1;
}
