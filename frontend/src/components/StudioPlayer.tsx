import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, Repeat, Shield, Volume2, VolumeX } from "lucide-react";
import type {
  CaptionConfig,
  Clip,
  LayoutConfig,
  Project,
  Transcript,
  WatermarkConfig,
} from "../types/api";
import {
  computePaneDrawRects,
  computePreviewSplit,
  sampleSpeakerCrop,
} from "../utils/previewMath";
import {
  STICKER_REF_W,
  computeHookFadeOpacity,
  isLokaOverlayHookStyle,
} from "../utils/stickerHook";
import { LokaHookBackdrop, LokaHookGraphic } from "./LokaHookOverlay";
import { LokaSubtitleOverlay } from "./LokaSubtitleOverlay";

import { api } from "../api/client";

type SafeZoneMode = "off" | "shorts" | "tiktok" | "reels";

interface Props {
  project: Project;
  clip: Clip;
  layoutConfig: LayoutConfig;
  captionConfig: CaptionConfig;
  defaultWatermark?: WatermarkConfig;
  transcript: Transcript | null;
  currentTime: number;
  seekRequest: { time: number; seq: number } | null;
  onTimeUpdate: (timeSec: number) => void;
  onVideoElement: (el: HTMLVideoElement | null) => void;
}

const CANVAS_W = 540;
const CANVAS_H = 960;

export function StudioPlayer({
  project,
  clip,
  layoutConfig,
  captionConfig,
  defaultWatermark,
  transcript,
  currentTime,
  seekRequest,
  onTimeUpdate,
  onVideoElement,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const stickerLayerRef = useRef<HTMLDivElement | null>(null);
  const wmImageRef = useRef<HTMLImageElement | null>(null);
  const hasDrawnVideoRef = useRef(false);
  const lastEmitRef = useRef(0);
  const lastSubTickRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [loopClip, setLoopClip] = useState(true);
  const [safeZone, setSafeZone] = useState<SafeZoneMode>("shorts");
  const [previewWidth, setPreviewWidth] = useState(290);
  const [previewHeight, setPreviewHeight] = useState(515);
  const [subtitleTime, setSubtitleTime] = useState(currentTime);

  const activeWm =
    layoutConfig.watermark && layoutConfig.watermark.enabled
      ? layoutConfig.watermark
      : defaultWatermark;

  const stateRef = useRef({
    project,
    clip,
    layoutConfig,
    captionConfig,
    activeWm,
    transcript,
    currentTime,
    loopClip,
    onTimeUpdate,
  });
  stateRef.current = {
    project,
    clip,
    layoutConfig,
    captionConfig,
    activeWm,
    transcript,
    currentTime,
    loopClip,
    onTimeUpdate,
  };

  useEffect(() => {
    hasDrawnVideoRef.current = false;
  }, [project.id]);

  useEffect(() => {
    const el = previewWrapRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) setPreviewWidth(rect.width);
      if (rect.height > 0) setPreviewHeight(rect.height);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const setVideoNode = useCallback(
    (node: HTMLVideoElement | null) => {
      videoRef.current = node;
      onVideoElement(node);
    },
    [onVideoElement]
  );

  const drawFrame = useCallback((timeOverride?: number) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const {
      project: p,
      clip: c,
      layoutConfig: lc,
      captionConfig: cc,
      activeWm: wm,
      currentTime: ct,
    } = stateRef.current;

    const hasVideo = Boolean(
      video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0
    );

    if (!hasVideo) {
      if (!hasDrawnVideoRef.current) {
        ctx.fillStyle = "#18181b";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.fillStyle = "#a1a1aa";
        ctx.font = "600 16px Inter, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("Loading video preview...", CANVAS_W / 2, CANVAS_H / 2);
      }
      return;
    }

    const v = video!;
    const srcW = v.videoWidth || p.width || 1920;
    const srcH = v.videoHeight || p.height || 1080;

    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (lc.mode === "facecam_top") {
      const split = computePreviewSplit(CANVAS_H, lc.split_ratio, lc.divider_px);
      const topDraw = computePaneDrawRects(
        srcW,
        srcH,
        lc.top_crop,
        0,
        0,
        CANVAS_W,
        split.topH,
        lc.top_fit
      );
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, CANVAS_W, split.topH);
      ctx.clip();
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, CANVAS_W, split.topH);
      ctx.drawImage(
        v,
        topDraw.sx,
        topDraw.sy,
        topDraw.sw,
        topDraw.sh,
        topDraw.dx,
        topDraw.dy,
        topDraw.dw,
        topDraw.dh
      );
      ctx.restore();

      if (split.dividerH > 0) {
        ctx.fillStyle = lc.divider_color || "#111111";
        ctx.fillRect(0, split.topH, CANVAS_W, split.dividerH);
      }

      const botY = split.topH + split.dividerH;
      const botDraw = computePaneDrawRects(
        srcW,
        srcH,
        lc.bottom_crop,
        0,
        botY,
        CANVAS_W,
        split.bottomH,
        lc.bottom_fit
      );
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, botY, CANVAS_W, split.bottomH);
      ctx.clip();
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, botY, CANVAS_W, split.bottomH);
      ctx.drawImage(
        v,
        botDraw.sx,
        botDraw.sy,
        botDraw.sw,
        botDraw.sh,
        botDraw.dx,
        botDraw.dy,
        botDraw.dw,
        botDraw.dh
      );
      ctx.restore();
    } else if (lc.mode === "blur_fill") {
      const bgDraw = computePaneDrawRects(
        srcW,
        srcH,
        { x: 0, y: 0, w: 1, h: 1 },
        0,
        0,
        CANVAS_W,
        CANVAS_H,
        "cover"
      );
      ctx.save();
      ctx.filter = "blur(18px) brightness(0.65)";
      ctx.drawImage(
        v,
        bgDraw.sx,
        bgDraw.sy,
        bgDraw.sw,
        bgDraw.sh,
        bgDraw.dx - 20,
        bgDraw.dy - 20,
        bgDraw.dw + 40,
        bgDraw.dh + 40
      );
      ctx.restore();

      const fgDraw = computePaneDrawRects(
        srcW,
        srcH,
        lc.bottom_crop,
        0,
        0,
        CANVAS_W,
        CANVAS_H,
        "contain"
      );
      ctx.drawImage(
        v,
        fgDraw.sx,
        fgDraw.sy,
        fgDraw.sw,
        fgDraw.sh,
        fgDraw.dx,
        fgDraw.dy,
        fgDraw.dw,
        fgDraw.dh
      );
    } else {
      const relT = Math.max(0, (timeOverride ?? v.currentTime ?? ct) - c.start_sec);
      const speakerCrop =
        lc.mode === "auto_facetrack"
          ? sampleSpeakerCrop(
              lc.speaker_track,
              relT,
              srcW,
              srcH,
              lc.speaker_switch_mode ?? "smooth"
            )
          : null;
      const fullDraw = computePaneDrawRects(
        srcW,
        srcH,
        speakerCrop ?? lc.bottom_crop,
        0,
        0,
        CANVAS_W,
        CANVAS_H,
        lc.bottom_fit
      );
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.drawImage(
        v,
        fullDraw.sx,
        fullDraw.sy,
        fullDraw.sw,
        fullDraw.sh,
        fullDraw.dx,
        fullDraw.dy,
        fullDraw.dw,
        fullDraw.dh
      );
    }

    hasDrawnVideoRef.current = true;
    const t = timeOverride ?? v.currentTime ?? ct;
    const relT = Math.max(0, t - c.start_sec);
    const clipDurSec = Math.max(0.1, c.end_sec - c.start_sec);

    if (stickerLayerRef.current) {
      const hk = cc.hook;
      if (hk && hk.enabled && isLokaOverlayHookStyle(hk.style)) {
        const alpha = computeHookFadeOpacity(hk, relT, clipDurSec);
        stickerLayerRef.current.style.opacity = alpha.toFixed(3);
        stickerLayerRef.current.style.visibility = alpha > 0.005 ? "visible" : "hidden";
      } else {
        stickerLayerRef.current.style.opacity = "0";
        stickerLayerRef.current.style.visibility = "hidden";
      }
    }

    // Watermark Overlay (Text or Uploaded PNG Logo) drawn underneath Hook so Hook leads visually
    if (wm && wm.enabled) {
      const m = Math.round((wm.margin_px ?? 36) * 0.5);
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0.05, wm.opacity ?? 0.75));
      if (wm.kind === "image" && wmImageRef.current && wmImageRef.current.complete && wmImageRef.current.naturalWidth > 0) {
        const img = wmImageRef.current;
        const targetW = Math.round((CANVAS_W * Math.min(50, Math.max(5, wm.scale_pct ?? 18))) / 100);
        const targetH = Math.round((targetW * img.naturalHeight) / Math.max(1, img.naturalWidth));
        let wx = CANVAS_W - targetW - m;
        let wy = m;
        if (wm.position === "top_left") {
          wx = m;
          wy = m;
        } else if (wm.position === "bottom_left") {
          wx = m;
          wy = CANVAS_H - targetH - m;
        } else if (wm.position === "bottom_right") {
          wx = CANVAS_W - targetW - m;
          wy = CANVAS_H - targetH - m;
        } else if (wm.position === "center") {
          wx = (CANVAS_W - targetW) / 2;
          wy = (CANVAS_H - targetH) / 2;
        }
        ctx.drawImage(img, wx, wy, targetW, targetH);
      } else if (wm.kind === "text" && wm.text && wm.text.trim()) {
        const wFont = Math.max(11, Math.round((wm.scale_pct ?? 18) * 1.05));
        ctx.font = `700 ${wFont}px Inter, sans-serif`;
        ctx.textBaseline = "top";
        let align: CanvasTextAlign = "right";
        let wx = CANVAS_W - m;
        let wy = m;
        if (wm.position === "top_left") {
          align = "left";
          wx = m;
          wy = m;
        } else if (wm.position === "bottom_left") {
          align = "left";
          ctx.textBaseline = "bottom";
          wx = m;
          wy = CANVAS_H - m;
        } else if (wm.position === "bottom_right") {
          align = "right";
          ctx.textBaseline = "bottom";
          wx = CANVAS_W - m;
          wy = CANVAS_H - m;
        } else if (wm.position === "center") {
          align = "center";
          ctx.textBaseline = "middle";
          wx = CANVAS_W / 2;
          wy = CANVAS_H / 2;
        }
        ctx.textAlign = align;
        ctx.strokeStyle = "rgba(0,0,0,0.85)";
        ctx.lineWidth = 3;
        ctx.strokeText(wm.text.trim(), wx, wy);
        ctx.fillStyle = "#FFFFFF";
        ctx.fillText(wm.text.trim(), wx, wy);
      }
      ctx.restore();
    }

    // Hook Style Banner (first `hook.duration_sec` of clip; Loka overlay styles render in DOM layer)
    const hook = cc.hook;
    if (hook && hook.enabled && !isLokaOverlayHookStyle(hook.style) && relT <= (hook.duration_sec || 3.5)) {
      const hookText = (hook.text && hook.text.trim()) || c.title;
      if (hookText) {
        const hFontPx = Math.max(14, Math.round((hook.font_size || 52) * 0.5));
        const hy = Math.round((CANVAS_H * (hook.y_percent || 18)) / 100);
        ctx.save();
        ctx.font = `800 ${hFontPx}px "${cc.font_family}", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const tw = Math.min(CANVAS_W - 64, ctx.measureText(hookText).width);
        const bw = tw + 36;
        const bh = hFontPx * 1.65;
        const bx = (CANVAS_W - bw) / 2;
        const by = hy - bh / 2;

        if (hook.style !== "minimal_top") {
          const radius = hook.style === "red_pill" ? bh / 2 : hook.style === "yellow_tape" ? 4 : 12;
          ctx.fillStyle = hook.bg_color || "#EF4444";
          if (hook.style === "neon_banner") {
            ctx.shadowColor = hook.bg_color || "#38BDF8";
            ctx.shadowBlur = 14;
          }
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, radius);
          ctx.fill();
          if (hook.style === "yellow_tape") {
            ctx.strokeStyle = "#09090b";
            ctx.lineWidth = 2.5;
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = "#000000";
          ctx.lineWidth = 5;
          ctx.strokeText(hookText, CANVAS_W / 2, hy, CANVAS_W - 56);
        }

        ctx.shadowBlur = 0;
        ctx.fillStyle = hook.text_color || "#FFFFFF";
        ctx.fillText(hookText, CANVAS_W / 2, hy, CANVAS_W - 72);
        ctx.restore();
      }
    }
  }, []);

  useEffect(() => {
    if (activeWm && activeWm.enabled && activeWm.kind === "image" && activeWm.image_path) {
      let cancelled = false;
      wmImageRef.current = null;
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        wmImageRef.current = img;
        drawFrame();
      };
      img.onerror = () => {
        if (cancelled) return;
        wmImageRef.current = null;
        drawFrame();
      };
      img.src = `${api.watermarkImageUrl()}?v=${encodeURIComponent(activeWm.image_path)}`;
      return () => {
        cancelled = true;
      };
    } else {
      wmImageRef.current = null;
    }
  }, [activeWm?.enabled, activeWm?.kind, activeWm?.image_path, drawFrame]);

  useEffect(() => {
    drawFrame();
  }, [activeWm, drawFrame]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const st = Math.max(0, stateRef.current.clip.start_sec);
    v.currentTime = st;
    setSubtitleTime(st);
    drawFrame(st);
  }, [clip.id, drawFrame]);

  useEffect(() => {
    if (!seekRequest || !videoRef.current) return;
    const st = Math.max(0, seekRequest.time);
    videoRef.current.currentTime = st;
    setSubtitleTime(st);
    drawFrame(st);
  }, [seekRequest, drawFrame]);

  useEffect(() => {
    if (!playing) {
      setSubtitleTime(currentTime);
    }
  }, [currentTime, playing]);

  useEffect(() => {
    drawFrame();
  }, [layoutConfig, captionConfig, transcript, clip.start_sec, clip.end_sec, drawFrame]);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        const { clip: c, loopClip: loop, onTimeUpdate: emitTime } = stateRef.current;
        if (v.currentTime >= c.end_sec) {
          if (loop) {
            v.currentTime = c.start_sec;
          } else {
            v.pause();
            setPlaying(false);
          }
        }
        drawFrame(v.currentTime);
        const now = performance.now();
        if (now - lastSubTickRef.current >= 33) {
          lastSubTickRef.current = now;
          setSubtitleTime(v.currentTime);
        }
        if (now - lastEmitRef.current >= 100) {
          lastEmitRef.current = now;
          emitTime(v.currentTime);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, drawFrame]);

  const togglePlay = async () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < clip.start_sec || v.currentTime >= clip.end_sec) {
        v.currentTime = clip.start_sec;
      }
      await v.play().catch(() => undefined);
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const clipDur = Math.max(0.1, clip.end_sec - clip.start_sec);
  const relPos = Math.min(clipDur, Math.max(0, currentTime - clip.start_sec));
  const lokaHook = captionConfig.hook;
  const showLokaLayer = Boolean(lokaHook?.enabled && isLokaOverlayHookStyle(lokaHook.style));
  const lokaScale = previewWidth / STICKER_REF_W;
  const initialLokaOpacity =
    showLokaLayer && lokaHook ? computeHookFadeOpacity(lokaHook, relPos, clipDur) : 0;

  return (
    <div className="flex h-full w-auto min-w-[290px] shrink-0 flex-col items-center gap-2.5 rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] p-3.5">
      <video
        key={project.id}
        ref={setVideoNode}
        src={`/api/projects/${project.id}/media`}
        preload="auto"
        muted={muted}
        playsInline
        onLoadedData={() => drawFrame()}
        onSeeked={() => drawFrame()}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        style={{ position: "fixed", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
      />

      <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-[var(--text-primary)]">{clip.title}</div>
          <div className="text-[11px] tabular-nums text-[var(--text-secondary)]">
            {clipDur.toFixed(1)}s • 9:16 Preview
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Shield className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <select
            value={safeZone}
            onChange={(e) => setSafeZone(e.target.value as SafeZoneMode)}
            className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            <option value="off">Safe Zone: Off</option>
            <option value="shorts">YouTube Shorts</option>
            <option value="tiktok">TikTok UI</option>
            <option value="reels">Instagram Reels</option>
          </select>
        </div>
      </div>

      <div className="flex min-h-0 w-full flex-1 items-center justify-center">
        <div
          ref={previewWrapRef}
          className="relative aspect-[9/16] h-full max-h-[calc(100vh-200px)] w-auto max-w-full overflow-hidden rounded-[8px] border border-[var(--stroke-strong)] bg-black"
        >
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          onClick={() => void togglePlay()}
          className="h-full w-full cursor-pointer object-contain"
        />

        <LokaSubtitleOverlay
          captionConfig={captionConfig}
          transcript={transcript}
          clipStart={clip.start_sec}
          clipEnd={clip.end_sec}
          currentTime={subtitleTime}
          previewHeightPx={previewHeight}
        />

        {showLokaLayer && lokaHook && (
          <div
            ref={stickerLayerRef}
            className="pointer-events-none absolute inset-0 z-10"
            style={{
              opacity: initialLokaOpacity,
              visibility: initialLokaOpacity > 0.005 ? "visible" : "hidden",
            }}
          >
            <LokaHookBackdrop hook={lokaHook} />
            <div
              className="absolute left-1/2"
              style={{
                top: `${Math.min(90, Math.max(6, lokaHook.y_percent || 72))}%`,
                transform: "translate(-50%, -50%)",
                width: "max-content",
                maxWidth: `${(lokaHook.wrap_width_frac ?? 0.78) * STICKER_REF_W * lokaScale}px`,
              }}
            >
              <LokaHookGraphic
                hook={lokaHook}
                text={(lokaHook.text && lokaHook.text.trim()) || clip.title}
                scale={lokaScale}
              />
            </div>
          </div>
        )}

        {safeZone !== "off" && (
          <div className="pointer-events-none absolute inset-0 text-[9px] font-semibold uppercase tracking-wider text-white/75">
            <div className="absolute top-3 left-3 right-3 h-7 rounded border border-dashed border-white/30 bg-black/25 flex items-center justify-center">
              {safeZone} Top Safe Margin
            </div>
            <div className="absolute right-2 bottom-20 w-10 h-44 rounded border border-dashed border-amber-400/50 bg-amber-500/10 flex items-center justify-center [writing-mode:vertical-rl]">
              Actions
            </div>
            <div className="absolute left-2 right-14 bottom-3 h-16 rounded border border-dashed border-amber-400/50 bg-amber-500/10 flex items-center justify-center">
              Title &amp; UI Zone
            </div>
          </div>
        )}
        </div>
      </div>

      <div className="w-full space-y-2 text-xs">
        <input
          type="range"
          min={clip.start_sec}
          max={clip.end_sec}
          step={0.05}
          value={Math.min(clip.end_sec, Math.max(clip.start_sec, currentTime))}
          onChange={(e) => {
            const t = Number(e.target.value);
            if (videoRef.current) videoRef.current.currentTime = t;
            onTimeUpdate(t);
            drawFrame(t);
          }}
          className="w-full accent-amber-500"
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void togglePlay()}
              style={{
                backgroundColor: "var(--accent-primary)",
                color: "var(--accent-text)",
              }}
              className="inline-flex items-center gap-1 rounded-[4px] px-3 py-1 font-semibold hover:opacity-90"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? "Pause" : "Play"}
            </button>
            <button
              type="button"
              onClick={() => setLoopClip((v) => !v)}
              title="Loop clip"
              style={
                loopClip
                  ? {
                      borderColor: "var(--accent-border)",
                      backgroundColor: "var(--accent-subtle)",
                      color: "var(--accent-primary)",
                    }
                  : undefined
              }
              className={`rounded-[4px] border px-2 py-1 ${
                loopClip
                  ? ""
                  : "border-[var(--stroke-default)] bg-[var(--control-bg)] text-[var(--text-secondary)] hover:bg-[var(--control-hover)]"
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMuted((v) => !v)}
              title="Toggle mute"
              className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
            {relPos.toFixed(1)}s / {clipDur.toFixed(1)}s
          </span>
        </div>
      </div>
    </div>
  );
}
