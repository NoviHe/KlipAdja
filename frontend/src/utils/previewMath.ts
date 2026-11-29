import type {
  FitMode,
  NormalizedRect,
  SpeakerKeyframe,
  Transcript,
  TranscriptWord,
} from "../types/api";

export const FACECAM_CORNER_PRESETS: Record<string, NormalizedRect> = {
  "Top-Left": { x: 0.02, y: 0.04, w: 0.25, h: 0.32 },
  "Top-Right": { x: 0.73, y: 0.04, w: 0.25, h: 0.32 },
  "Bottom-Left": { x: 0.02, y: 0.64, w: 0.25, h: 0.32 },
  "Bottom-Right": { x: 0.73, y: 0.64, w: 0.25, h: 0.32 },
  "Center Cam": { x: 0.34, y: 0.25, w: 0.32, h: 0.45 },
};

export function clampNormalizedRect(rect: NormalizedRect, minSize = 0.08): NormalizedRect {
  const w = Math.min(1, Math.max(minSize, rect.w));
  const h = Math.min(1, Math.max(minSize, rect.h));
  const x = Math.min(1 - w, Math.max(0, rect.x));
  const y = Math.min(1 - h, Math.max(0, rect.y));
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    w: Number(w.toFixed(4)),
    h: Number(h.toFixed(4)),
  };
}

export function computePreviewSplit(
  canvasH: number,
  splitRatio: number,
  dividerPx1920: number
): { topH: number; dividerH: number; bottomH: number; top1920: number; bottom1920: number } {
  const clampedRatio = Math.min(0.6, Math.max(0.2, splitRatio));
  const div1920 = Math.min(16, Math.max(0, dividerPx1920)) & ~1;
  const maxTop1920 = (1920 - div1920 - 2) & ~1;
  const top1920 = Math.min(maxTop1920, Math.max(2, Math.round(1920 * clampedRatio) & ~1));
  const bottom1920 = 1920 - top1920 - div1920;

  const scale = canvasH / 1920;
  const dividerH = div1920 > 0 ? Math.max(1, Math.round(div1920 * scale)) : 0;
  const topH = Math.round(top1920 * scale);
  const bottomH = canvasH - topH - dividerH;

  return { topH, dividerH, bottomH, top1920, bottom1920 };
}

export interface DrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/**
 * Computes exact source/destination draw rectangles matching FFmpeg's
 * `cover` (`force_original_aspect_ratio=increase,crop`) and
 * `contain` (`force_original_aspect_ratio=decrease,pad`) behavior.
 */
export function computePaneDrawRects(
  srcW: number,
  srcH: number,
  crop: NormalizedRect,
  dstX: number,
  dstY: number,
  dstW: number,
  dstH: number,
  fit: FitMode
): DrawRect {
  const c = clampNormalizedRect(crop, 0.02);
  let sx = c.x * srcW;
  let sy = c.y * srcH;
  let sw = Math.max(2, c.w * srcW);
  let sh = Math.max(2, c.h * srcH);

  const srcAspect = sw / sh;
  const dstAspect = dstW / Math.max(1, dstH);

  if (fit === "cover") {
    if (srcAspect > dstAspect) {
      const targetW = sh * dstAspect;
      sx += (sw - targetW) / 2;
      sw = targetW;
    } else {
      const targetH = sw / dstAspect;
      sy += (sh - targetH) / 2;
      sh = targetH;
    }
    return { sx, sy, sw, sh, dx: dstX, dy: dstY, dw: dstW, dh: dstH };
  }

  let dw = dstW;
  let dh = dstH;
  let dx = dstX;
  let dy = dstY;
  if (srcAspect > dstAspect) {
    dh = dstW / srcAspect;
    dy = dstY + (dstH - dh) / 2;
  } else {
    dw = dstH * srcAspect;
    dx = dstX + (dstW - dw) / 2;
  }
  return { sx, sy, sw, sh, dx, dy, dw, dh };
}

export function getActiveCaptionChunk(
  transcript: Transcript | null,
  clipStart: number,
  clipEnd: number,
  currentTime: number,
  maxWordsPerLine: number
): { words: TranscriptWord[]; activeIndex: number } | null {
  if (!transcript) return null;
  const lineLimit = Math.min(8, Math.max(1, Math.round(maxWordsPerLine)));
  const words: TranscriptWord[] = [];
  for (const seg of transcript.segments) {
    if (seg.end < clipStart || seg.start > clipEnd) continue;
    for (const w of seg.words) {
      if (w.end >= clipStart && w.start <= clipEnd) {
        words.push(w);
      }
    }
  }
  if (words.length === 0) return null;

  let hitIdx = words.findIndex((w) => currentTime >= w.start && currentTime <= w.end);
  if (hitIdx === -1) {
    // Hold nearest spoken chunk within a short 0.35s gap between words
    hitIdx = words.findIndex(
      (w, i) =>
        currentTime >= w.end &&
        currentTime - w.end <= 0.35 &&
        (i + 1 >= words.length || currentTime < words[i + 1].start)
    );
  }
  if (hitIdx === -1) return null;

  const chunkStart = Math.floor(hitIdx / lineLimit) * lineLimit;
  const chunkWords = words.slice(chunkStart, chunkStart + lineLimit);
  return {
    words: chunkWords,
    activeIndex: hitIdx - chunkStart,
  };
}

/**
 * Computes the live 9:16 crop window centered on the tracked speaker at `relTimeSec`
 * (matching FFmpeg's `auto_facetrack` step-cut or smooth-pan expression).
 */
export function sampleSpeakerCrop(
  track: SpeakerKeyframe[] | undefined,
  relTimeSec: number,
  srcW: number,
  srcH: number,
  switchMode: "smooth" | "cut" = "smooth"
): NormalizedRect | null {
  if (!track || track.length === 0 || srcW < 2 || srcH < 2) return null;

  const targetAspect = 1080 / 1920;
  const cropW = Math.min(1, Math.max(0.15, (srcH * targetAspect) / srcW));

  let centerX = track[0].center_x;
  if (track.length >= 2) {
    const t = Math.max(0, relTimeSec);
    if (t >= track[track.length - 1].time_sec) {
      centerX = track[track.length - 1].center_x;
    } else if (t > track[0].time_sec) {
      for (let i = 0; i < track.length - 1; i++) {
        const a = track[i];
        const b = track[i + 1];
        if (t >= a.time_sec && t <= b.time_sec) {
          if (switchMode === "cut") {
            centerX = a.center_x;
          } else {
            const dt = b.time_sec - a.time_sec;
            const frac = dt > 0.001 ? (t - a.time_sec) / dt : 0;
            centerX = a.center_x + (b.center_x - a.center_x) * frac;
          }
          break;
        }
      }
    }
  }

  const x = Math.min(1 - cropW, Math.max(0, centerX - cropW * 0.5));
  return {
    x: Number(x.toFixed(4)),
    y: 0,
    w: Number(cropW.toFixed(4)),
    h: 1,
  };
}
