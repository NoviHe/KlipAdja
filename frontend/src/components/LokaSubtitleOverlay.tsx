import { useEffect, useState } from "react";
import type { CaptionConfig, Transcript, TranscriptWord } from "../types/api";
import {
  MINIMALIST_BOX_ALPHA,
  collectClipWords,
  comicChunkTiltDeg,
  comicContainerCss,
  evalComicEntryScale,
  evalGlowNeonEntry,
  evalGlowNeonWordScale,
  evalKaraokeBumpScaleY,
  evalSubtitleAnim,
  evalWordBoxScale,
  findActiveTranscriptSegment,
  findActiveWordIndex,
  glowWordCssStyle,
  isSlamHighlightWord,
  neonTextShadow,
  outlineTextShadow,
  scaledSubtitleFontPx,
  slamTiltDeg,
  wordBoxPillCss,
  wrapMinimalistLines,
} from "../utils/lokaSubtitles";
import { hexToRgba } from "../utils/stickerHook";

const PREVIEW_WORDS = ["Ini", "bikin", "viral"];
const PREVIEW_STEP_SEC = 0.5;
const PREVIEW_HOLD_SEC = 0.55;
const PREVIEW_LOOP_SEC = PREVIEW_WORDS.length * PREVIEW_STEP_SEC + PREVIEW_HOLD_SEC;
const PREVIEW_STATIC_T = 0.78;
const PREVIEW_TIMED = PREVIEW_WORDS.map((text, i) => ({
  text,
  start: i * PREVIEW_STEP_SEC,
  end: (i + 1) * PREVIEW_STEP_SEC,
}));

const activeLoopListeners = new Set<(t: number) => void>();
let rafHandle = 0;
let loopOrigin = 0;
let lastLoopTick = 0;

function stepPreviewLoop(now: number) {
  if (loopOrigin === 0) loopOrigin = now;
  if (now - lastLoopTick >= 1000 / 30) {
    lastLoopTick = now;
    const sec = (now - loopOrigin) / 1000;
    for (const cb of activeLoopListeners) cb(sec);
  }
  rafHandle = requestAnimationFrame(stepPreviewLoop);
}

function useSharedPreviewClock(enabled: boolean): number {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const cb = (t: number) => setSec(t % PREVIEW_LOOP_SEC);
    activeLoopListeners.add(cb);
    if (rafHandle === 0) rafHandle = requestAnimationFrame(stepPreviewLoop);
    return () => {
      activeLoopListeners.delete(cb);
      if (activeLoopListeners.size === 0 && rafHandle !== 0) {
        cancelAnimationFrame(rafHandle);
        rafHandle = 0;
        loopOrigin = 0;
        lastLoopTick = 0;
      }
    };
  }, [enabled]);
  return enabled ? sec : PREVIEW_STATIC_T;
}

function KaraokeSweepWord({
  text,
  progress,
  sungColor,
  unsungColor,
  scaleY,
}: {
  text: string;
  progress: number;
  sungColor: string;
  unsungColor: string;
  scaleY: number;
}) {
  const pct = Math.max(0, Math.min(1, progress)) * 100;
  return (
    <>
      <span
        style={{
          position: "relative",
          display: "inline-block",
          whiteSpace: "nowrap",
          transform: scaleY === 1 ? undefined : `scaleY(${scaleY})`,
          transformOrigin: "bottom center",
        }}
      >
        <span style={{ color: unsungColor }}>{text}</span>
        <span
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            color: sungColor,
            whiteSpace: "nowrap",
            clipPath: `inset(0 ${100 - pct}% 0 0)`,
            pointerEvents: "none",
          }}
        >
          {text}
        </span>
      </span>{" "}
    </>
  );
}

export function SubtitlePresetPreviewCard({
  preset,
  active = true,
}: {
  preset: Partial<CaptionConfig>;
  active?: boolean;
}) {
  const t = useSharedPreviewClock(active);
  const wordsEnd = PREVIEW_TIMED[PREVIEW_TIMED.length - 1].end;
  const activeIdx = t >= wordsEnd ? -1 : Math.min(PREVIEW_TIMED.length - 1, Math.floor(t / PREVIEW_STEP_SEC));

  const reveal = preset.reveal_mode ?? "chunk_karaoke";
  const anim = preset.animation_mode ?? "none";
  const fontPx = preset.font_size ?? 60;
  const fontFamily = preset.font_family ?? "Montserrat";
  const prim = preset.primary_color ?? "#FFFFFF";
  const hi = preset.highlight_color ?? "#FFD000";
  const out = preset.outline_color ?? "#000000";
  const outW = preset.outline_width ?? 3;
  const hiOn = preset.highlight_enabled !== false;
  const boxOn = (preset.box_opacity ?? 0) > 0.05;
  const bold = preset.font_weight_bold !== false;
  const perWordSpan =
    reveal === "per_word" && PREVIEW_TIMED[activeIdx]
      ? PREVIEW_TIMED[activeIdx]
      : { start: 0, end: wordsEnd };
  const baseAnim = evalSubtitleAnim(anim, t, perWordSpan.start, perWordSpan.end);
  const cardPx = reveal === "per_word" ? 14 : 11.5;
  const scale = cardPx / Math.max(1, fontPx);
  const wordsPerChunk = Math.max(1, preset.max_words_per_line || PREVIEW_WORDS.length);

  const glowNeon = reveal === "chunk_karaoke" && (anim === "glow" || anim === "neon") ? anim : null;
  const entry =
    glowNeon && activeIdx >= 0 && activeIdx % wordsPerChunk === 0
      ? evalGlowNeonEntry(glowNeon, t - PREVIEW_TIMED[activeIdx].start)
      : { opacity: 1, blurPx: 0 };

  const isComic = anim === "comic" && reveal === "chunk_karaoke";
  const tilt =
    anim === "slam" && reveal === "per_word" && activeIdx >= 0
      ? slamTiltDeg(activeIdx)
      : isComic && activeIdx >= 0
      ? comicChunkTiltDeg(Math.floor(activeIdx / wordsPerChunk))
      : 0;
  const comicScale =
    isComic && activeIdx >= 0 && activeIdx % wordsPerChunk === 0
      ? evalComicEntryScale(t - PREVIEW_TIMED[activeIdx].start)
      : 1;
  const transformScale =
    comicScale !== 1
      ? `scale(${comicScale})`
      : baseAnim.scaleX === 1 && baseAnim.scaleY === 1
      ? ""
      : `scale(${baseAnim.scaleX}, ${baseAnim.scaleY})`;
  const blur = ((baseAnim.blurPx ?? 0) + entry.blurPx) * scale;

  const containerStyle: React.CSSProperties = {
    fontFamily: `"${fontFamily}", sans-serif`,
    fontWeight: bold ? 800 : 400,
    fontSize: cardPx,
    lineHeight: 1.1,
    color: prim,
    textShadow: boxOn
      ? "none"
      : glowNeon === "neon"
      ? neonTextShadow(fontPx, out, scale)
      : outlineTextShadow(1.2, out),
    ...(boxOn
      ? { backgroundColor: hexToRgba(out, MINIMALIST_BOX_ALPHA), padding: "2px 6px", borderRadius: 3 }
      : null),
    ...(isComic
      ? comicContainerCss(fontPx, outW, out, preset.box_color ?? "#FFFFFF", hi, scale)
      : null),
    opacity: baseAnim.opacity * entry.opacity,
    transform: [tilt ? `rotate(${tilt}deg)` : "", transformScale].filter(Boolean).join(" ") || undefined,
    filter: blur > 0 ? `blur(${blur}px)` : undefined,
    transformOrigin: "center",
    whiteSpace: "nowrap",
  };

  let body: React.ReactNode = null;
  if (reveal === "per_word") {
    const cur = PREVIEW_TIMED[activeIdx];
    const lbl = cur ? (preset.uppercase ? cur.text.toUpperCase() : cur.text) : "\u00A0";
    const colored = Boolean(cur && hiOn && (anim !== "slam" || isSlamHighlightWord(cur.text)));
    body = <span style={colored ? { color: hi } : undefined}>{lbl}</span>;
  } else if (reveal === "karaoke_sweep") {
    body = PREVIEW_TIMED.map((w, i) => {
      const lbl = preset.uppercase ? w.text.toUpperCase() : w.text;
      return (
        <KaraokeSweepWord
          key={i}
          text={lbl}
          progress={(t - w.start) / (w.end - w.start)}
          sungColor={hiOn ? hi : prim}
          unsungColor={prim}
          scaleY={anim === "bump" ? evalKaraokeBumpScaleY(t - w.start) : 1}
        />
      );
    });
  } else if (reveal === "segment_static") {
    const raw = PREVIEW_WORDS.join(" ");
    body = preset.uppercase ? raw.toUpperCase() : raw;
  } else {
    const chunkStart = Math.floor(Math.max(0, activeIdx) / wordsPerChunk) * wordsPerChunk;
    const chunk = PREVIEW_TIMED.slice(chunkStart, chunkStart + wordsPerChunk);
    body = chunk.map((w, i) => {
      const lbl = preset.uppercase ? w.text.toUpperCase() : w.text;
      const isAct = chunkStart + i === activeIdx;
      if (hiOn && anim === "word_box") {
        return (
          <span key={chunkStart + i}>
            {i > 0 && " \u00A0"}
            {isAct ? (
              <span style={wordBoxPillCss(fontPx, hi, scale, evalWordBoxScale(t - w.start))}>
                {lbl}
              </span>
            ) : (
              lbl
            )}
          </span>
        );
      }
      if (glowNeon && hiOn && isAct) {
        const ws = evalGlowNeonWordScale(glowNeon, t - w.start);
        const st: React.CSSProperties = {
          fontSize: `${ws}em`,
          ...(glowNeon === "glow"
            ? glowWordCssStyle(fontPx, outW, out, hi, scale)
            : { textShadow: neonTextShadow(fontPx, hi, scale) }),
        };
        return (
          <span key={chunkStart + i}>
            <span style={st}>{lbl}</span>{" "}
          </span>
        );
      }
      return (
        <span key={chunkStart + i} style={hiOn && isAct ? { color: hi } : undefined}>
          {lbl}{" "}
        </span>
      );
    });
  }

  return (
    <div
      aria-hidden
      className="flex h-12 w-full items-center justify-center overflow-hidden rounded"
      style={{
        background: "linear-gradient(135deg, #273244 0%, #3a241b 100%)",
      }}
    >
      <div style={containerStyle}>{body}</div>
    </div>
  );
}

export function LokaSubtitleOverlay({
  captionConfig,
  transcript,
  clipStart,
  clipEnd,
  currentTime,
  previewHeightPx,
}: {
  captionConfig: CaptionConfig;
  transcript: Transcript | null;
  clipStart: number;
  clipEnd: number;
  currentTime: number;
  previewHeightPx: number;
}) {
  if (!captionConfig.enabled || !transcript) return null;

  const scale = previewHeightPx > 0 ? previewHeightPx / 1920 : 0.5;
  const reveal = captionConfig.reveal_mode ?? "chunk_karaoke";
  const anim = captionConfig.animation_mode ?? "pop";
  const hiOn = captionConfig.highlight_enabled !== false;
  const prim = captionConfig.primary_color || "#FFFFFF";
  const hi = captionConfig.highlight_color || "#FFE600";
  const out = captionConfig.outline_color || "#000000";
  const outW = captionConfig.outline_width ?? 4;
  const fontPx = captionConfig.font_size || 68;
  const fontFamily = captionConfig.font_family || "Montserrat";
  const bold = captionConfig.font_weight_bold !== false;
  const italic = Boolean(captionConfig.italic);
  const boxOpacity = captionConfig.box_opacity ?? 0;

  if (reveal === "segment_static") {
    const seg = findActiveTranscriptSegment(transcript, clipStart, clipEnd, currentTime);
    if (!seg || !seg.text.trim()) return null;
    const raw = captionConfig.uppercase ? seg.text.trim().toUpperCase() : seg.text.trim();
    const lines = wrapMinimalistLines(raw, 25);
    const animRes = evalSubtitleAnim(anim, currentTime, seg.start, seg.end);
    const useBox = boxOpacity > 0.05 || anim === "box";
    const bgHex = anim === "fade" ? out : captionConfig.box_color || out;
    const bgAlpha = boxOpacity > 0.05 ? boxOpacity : MINIMALIST_BOX_ALPHA;

    return (
      <div
        className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
        style={{
          top: `${Math.min(92, Math.max(10, captionConfig.y_percent))}%`,
          fontFamily: `"${fontFamily}", sans-serif`,
          fontSize: `${scaledSubtitleFontPx(fontFamily, fontPx) * scale}px`,
          fontWeight: bold ? 700 : 400,
          fontStyle: italic ? "italic" : "normal",
          color: prim,
          textAlign: "center",
          whiteSpace: "nowrap",
          lineHeight: 1.15,
          opacity: animRes.opacity,
          transform: `translate(-50%, -50%) scale(${animRes.scaleX}, ${animRes.scaleY})`,
          ...(useBox
            ? {
                backgroundColor: hexToRgba(bgHex, bgAlpha),
                padding: `${outW * scale * 0.5}px ${outW * scale}px`,
                borderRadius: `${4 * scale}px`,
              }
            : { textShadow: outlineTextShadow(outW * scale, out) }),
        }}
      >
        {lines.map((l, i) => (
          <span key={i}>
            {i > 0 && <br />}
            {l}
          </span>
        ))}
      </div>
    );
  }

  const words = collectClipWords(transcript, clipStart, clipEnd);
  if (!words.length) return null;
  const activeIdx = findActiveWordIndex(words, currentTime);
  if (activeIdx === -1) return null;

  const wordsPerChunk = Math.max(1, captionConfig.max_words_per_line || 3);
  const chunkIdx = Math.floor(activeIdx / wordsPerChunk);
  const chunkStart = chunkIdx * wordsPerChunk;
  const chunk: TranscriptWord[] =
    reveal === "per_word" ? [words[activeIdx]] : words.slice(chunkStart, chunkStart + wordsPerChunk);
  const localIdx = reveal === "per_word" ? 0 : activeIdx - chunkStart;

  const spanStart = chunk[0].start;
  const spanEnd = chunk[chunk.length - 1].end;
  const activeWord = chunk[localIdx];
  const animSpanStart = reveal === "per_word" ? activeWord.start : spanStart;
  const animSpanEnd = reveal === "per_word" ? activeWord.end : spanEnd;
  const baseAnim = evalSubtitleAnim(anim, currentTime, animSpanStart, animSpanEnd);

  const glowNeon = reveal === "chunk_karaoke" && (anim === "glow" || anim === "neon") ? anim : null;
  const entry =
    glowNeon && localIdx === 0
      ? evalGlowNeonEntry(glowNeon, currentTime - spanStart)
      : { opacity: 1, blurPx: 0 };

  const isComic = anim === "comic" && reveal === "chunk_karaoke";
  const tilt =
    anim === "slam" && reveal === "per_word"
      ? slamTiltDeg(activeIdx)
      : isComic
      ? comicChunkTiltDeg(chunkIdx)
      : 0;
  const comicScale = isComic && localIdx === 0 ? evalComicEntryScale(currentTime - spanStart) : 1;
  const transformScale =
    comicScale !== 1
      ? `scale(${comicScale})`
      : baseAnim.scaleX === 1 && baseAnim.scaleY === 1
      ? ""
      : `scale(${baseAnim.scaleX}, ${baseAnim.scaleY})`;
  const blur = ((baseAnim.blurPx ?? 0) + entry.blurPx) * scale;

  const shadowOff = anim === "slam" ? 5 : anim === "word_box" ? 3 : 4;
  const baseOutlineShadow = outlineTextShadow(outW * scale, out);
  const textShadow =
    boxOpacity > 0.05
      ? "none"
      : glowNeon === "neon"
      ? neonTextShadow(fontPx, out, scale)
      : anim === "slam" || anim === "glow" || anim === "word_box"
      ? `${baseOutlineShadow}, ${shadowOff * scale}px ${shadowOff * scale}px 0 rgba(0,0,0,0.5)`
      : baseOutlineShadow;

  const popPct =
    anim === "clean" || anim === "none" ? 1 : Math.max(1, (captionConfig.active_scale_pct ?? 112) / 100);

  let content: React.ReactNode;
  if (reveal === "per_word") {
    const w = chunk[0];
    const lbl = captionConfig.uppercase ? w.word.toUpperCase() : w.word;
    const colored = hiOn && (anim !== "slam" || isSlamHighlightWord(w.word));
    content = <span style={colored ? { color: hi } : undefined}>{lbl}</span>;
  } else if (reveal === "karaoke_sweep") {
    content = chunk.map((w, i) => {
      const lbl = captionConfig.uppercase ? w.word.toUpperCase() : w.word;
      const dur = Math.max(w.end - w.start, 1e-6);
      return (
        <KaraokeSweepWord
          key={chunkStart + i}
          text={lbl}
          progress={(currentTime - w.start) / dur}
          sungColor={hiOn ? hi : prim}
          unsungColor={prim}
          scaleY={anim === "bump" ? evalKaraokeBumpScaleY(currentTime - w.start) : 1}
        />
      );
    });
  } else {
    content = chunk.map((w, i) => {
      const lbl = captionConfig.uppercase ? w.word.toUpperCase() : w.word;
      const isAct = i === localIdx;
      if (hiOn && anim === "word_box") {
        return (
          <span key={chunkStart + i}>
            {i > 0 && " \u00A0"}
            {isAct ? (
              <span style={wordBoxPillCss(fontPx, hi, scale, evalWordBoxScale(currentTime - w.start))}>
                {lbl}
              </span>
            ) : (
              lbl
            )}
          </span>
        );
      }
      if (glowNeon && hiOn && isAct) {
        const ws = evalGlowNeonWordScale(glowNeon, currentTime - w.start);
        const st: React.CSSProperties = {
          fontSize: `${ws}em`,
          ...(glowNeon === "glow"
            ? glowWordCssStyle(fontPx, outW, out, hi, scale)
            : { textShadow: neonTextShadow(fontPx, hi, scale) }),
        };
        return (
          <span key={chunkStart + i}>
            <span style={st}>{lbl}</span>{" "}
          </span>
        );
      }
      if (anim === "box" && isAct && hiOn) {
        return (
          <span
            key={chunkStart + i}
            style={{
              color: hi,
              backgroundColor: captionConfig.box_color || "#EF4444",
              padding: `${2 * scale}px ${6 * scale}px`,
              borderRadius: `${6 * scale}px`,
              display: "inline-block",
              transform: popPct !== 1 ? `scale(${popPct})` : undefined,
            }}
          >
            {lbl}{" "}
          </span>
        );
      }
      return (
        <span
          key={chunkStart + i}
          style={{
            color: hiOn && isAct ? hi : prim,
            display: isAct && anim === "pop" && popPct !== 1 ? "inline-block" : undefined,
            transform: isAct && anim === "pop" && popPct !== 1 ? `scale(${popPct})` : undefined,
          }}
        >
          {lbl}{" "}
        </span>
      );
    });
  }

  return (
    <div
      className="pointer-events-none absolute left-1/2 z-10"
      style={{
        top: `${Math.min(92, Math.max(10, captionConfig.y_percent))}%`,
        transform: `translate(-50%, -50%) ${tilt ? `rotate(${tilt}deg)` : ""} ${transformScale}`.trim(),
        fontFamily: `"${fontFamily}", sans-serif`,
        fontSize: `${scaledSubtitleFontPx(fontFamily, fontPx) * scale}px`,
        fontWeight: bold ? 700 : 400,
        fontStyle: italic ? "italic" : "normal",
        color: prim,
        textShadow,
        lineHeight: 1.15,
        textAlign: "center",
        whiteSpace: "nowrap",
        opacity: baseAnim.opacity * entry.opacity,
        filter: blur > 0 ? `blur(${blur}px)` : undefined,
        ...(isComic
          ? {
              ...comicContainerCss(
                fontPx,
                outW,
                out,
                captionConfig.box_color || "#FFFFFF",
                hi,
                scale
              ),
              borderRadius: 0,
            }
          : boxOpacity > 0.05
          ? {
              backgroundColor: hexToRgba(captionConfig.box_color || "#000000", boxOpacity),
              padding: `${8 * scale}px ${14 * scale}px`,
              borderRadius: `${10 * scale}px`,
            }
          : null),
      }}
    >
      {content}
    </div>
  );
}
