import { useEffect, useRef, useState } from "react";
import { BookmarkPlus, CopyCheck, Layers, ScanFace, Trash2, Users } from "lucide-react";
import type {
  FitMode,
  LayoutConfig,
  LayoutMode,
  LayoutPreset,
  NormalizedRect,
} from "../types/api";
import {
  FACECAM_CORNER_PRESETS,
  clampNormalizedRect,
  computePreviewSplit,
  sampleSpeakerCrop,
} from "../utils/previewMath";

interface Props {
  videoElement: HTMLVideoElement | null;
  layoutConfig: LayoutConfig;
  clipStartSec: number;
  currentTime: number;
  srcWidth: number;
  srcHeight: number;
  selectedClipCount: number;
  totalClipCount: number;
  presets: LayoutPreset[];
  onChange: (next: LayoutConfig) => void;
  onApplyToClips: (scope: "all" | "selected") => Promise<void>;
  onDetectFacecam: () => Promise<{
    top_crop: NormalizedRect;
    detector: string;
    detections_found: number;
  }>;
  onAnalyzeSpeaker: (
    switchMode: "smooth" | "cut"
  ) => Promise<{ keyframes: number; speaker_switches: number; detector: string }>;
  onSavePreset: (name: string) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
}

type DragTarget = {
  which: "top_crop" | "bottom_crop";
  kind: "move" | "resize";
  startClientX: number;
  startClientY: number;
  initialRect: NormalizedRect;
};

export function DualCropEditor({
  videoElement,
  layoutConfig,
  clipStartSec,
  currentTime,
  srcWidth,
  srcHeight,
  selectedClipCount,
  totalClipCount,
  presets,
  onChange,
  onApplyToClips,
  onDetectFacecam,
  onAnalyzeSpeaker,
  onSavePreset,
  onDeletePreset,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drag, setDrag] = useState<DragTarget | null>(null);
  const [presetName, setPresetName] = useState("");
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectInfo, setDetectInfo] = useState<string | null>(null);
  const [detectErr, setDetectErr] = useState<string | null>(null);
  const [analyzingSpeaker, setAnalyzingSpeaker] = useState(false);
  const [speakerInfo, setSpeakerInfo] = useState<string | null>(null);
  const [speakerErr, setSpeakerErr] = useState<string | null>(null);

  // Mirror current video frame onto the 16:9 crop overlay canvas
  useEffect(() => {
    let rafId = 0;
    let hasDrawn = false;
    const renderBg = () => {
      const canvas = bgCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          if (videoElement && videoElement.readyState >= 2 && videoElement.videoWidth > 0) {
            ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
            hasDrawn = true;
          } else if (!hasDrawn) {
            ctx.fillStyle = "#18181b";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.strokeStyle = "#27272a";
            ctx.lineWidth = 1;
            for (let x = 0; x < canvas.width; x += 64) {
              ctx.beginPath();
              ctx.moveTo(x, 0);
              ctx.lineTo(x, canvas.height);
              ctx.stroke();
            }
            for (let y = 0; y < canvas.height; y += 64) {
              ctx.beginPath();
              ctx.moveTo(0, y);
              ctx.lineTo(canvas.width, y);
              ctx.stroke();
            }
          }
        }
      }
      if (videoElement && !videoElement.paused) {
        rafId = requestAnimationFrame(renderBg);
      }
    };
    renderBg();
    const onEvent = () => {
      cancelAnimationFrame(rafId);
      renderBg();
    };
    videoElement?.addEventListener("seeked", onEvent);
    videoElement?.addEventListener("loadeddata", onEvent);
    videoElement?.addEventListener("play", onEvent);
    videoElement?.addEventListener("pause", onEvent);
    return () => {
      cancelAnimationFrame(rafId);
      videoElement?.removeEventListener("seeked", onEvent);
      videoElement?.removeEventListener("loadeddata", onEvent);
      videoElement?.removeEventListener("play", onEvent);
      videoElement?.removeEventListener("pause", onEvent);
    };
  }, [videoElement]);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0 || box.height <= 0) return;
      const dx = (e.clientX - drag.startClientX) / box.width;
      const dy = (e.clientY - drag.startClientY) / box.height;

      let nextRect: NormalizedRect;
      if (drag.kind === "move") {
        nextRect = clampNormalizedRect({
          ...drag.initialRect,
          x: drag.initialRect.x + dx,
          y: drag.initialRect.y + dy,
        });
      } else {
        nextRect = clampNormalizedRect({
          ...drag.initialRect,
          w: drag.initialRect.w + dx,
          h: drag.initialRect.h + dy,
        });
      }
      onChange({
        ...layoutConfig,
        [drag.which]: nextRect,
      });
    };
    const onUp = () => setDrag(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag, layoutConfig, onChange]);

  const splitInfo = computePreviewSplit(
    1920,
    layoutConfig.split_ratio,
    layoutConfig.divider_px
  );

  const startDrag = (
    e: React.PointerEvent,
    which: "top_crop" | "bottom_crop",
    kind: "move" | "resize"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setDrag({
      which,
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialRect: layoutConfig[which],
    });
  };

  const handleBulk = async (scope: "all" | "selected") => {
    await onApplyToClips(scope);
    setBulkStatus(
      scope === "all"
        ? `Applied layout to all ${totalClipCount} clips`
        : `Applied layout to ${selectedClipCount} selected clips`
    );
    window.setTimeout(() => setBulkStatus(null), 3000);
  };

  const handleSavePreset = async () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    await onSavePreset(trimmed);
    setPresetName("");
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-zinc-200">
          <Layers className="h-4 w-4 text-amber-400" />
          Layout &amp; Dual-Crop Editor
        </div>

        <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-950 p-1 border border-zinc-800">
          {(
            [
              ["facecam_top", "Facecam Top"],
              ["auto_facetrack", "Follow Speaker"],
              ["full_vertical", "Full Vertical"],
              ["blur_fill", "Blur Fill"],
            ] as [LayoutMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChange({ ...layoutConfig, mode })}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                layoutConfig.mode === mode
                  ? "bg-amber-500 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 16:9 Source Frame with interactive Crop Overlays */}
      <div
        ref={containerRef}
        className="relative w-full aspect-video overflow-hidden rounded-lg border border-zinc-700 bg-zinc-950 select-none touch-none"
      >
        <canvas ref={bgCanvasRef} width={640} height={360} className="h-full w-full block" />

        {/* Bottom / Content or Follow Speaker Overlay */}
        {(() => {
          const trackedBox =
            layoutConfig.mode === "auto_facetrack"
              ? sampleSpeakerCrop(
                  layoutConfig.speaker_track,
                  Math.max(0, currentTime - clipStartSec),
                  srcWidth || 1920,
                  srcHeight || 1080,
                  layoutConfig.speaker_switch_mode ?? "smooth"
                )
              : null;

          if (trackedBox) {
            return (
              <div
                style={{
                  left: `${trackedBox.x * 100}%`,
                  top: `${trackedBox.y * 100}%`,
                  width: `${trackedBox.w * 100}%`,
                  height: `${trackedBox.h * 100}%`,
                }}
                className="pointer-events-none absolute border-2 border-emerald-400 bg-emerald-500/15 transition-all duration-75"
              >
                <span className="inline-block bg-emerald-400 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950">
                  FOLLOW SPEAKER ({layoutConfig.speaker_switch_mode ?? "smooth"})
                </span>
              </div>
            );
          }

          return (
            <div
              onPointerDown={(e) => startDrag(e, "bottom_crop", "move")}
              style={{
                left: `${layoutConfig.bottom_crop.x * 100}%`,
                top: `${layoutConfig.bottom_crop.y * 100}%`,
                width: `${layoutConfig.bottom_crop.w * 100}%`,
                height: `${layoutConfig.bottom_crop.h * 100}%`,
              }}
              className="absolute border-2 border-sky-400 bg-sky-500/15 cursor-move"
            >
              <span className="inline-block bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950">
                {layoutConfig.mode === "facecam_top" ? "BOTTOM: GAMEPLAY" : "MAIN CROP"}
              </span>
              <div
                onPointerDown={(e) => startDrag(e, "bottom_crop", "resize")}
                title="Resize content crop"
                className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 rounded-sm bg-sky-400 border border-zinc-950 cursor-nwse-resize"
              />
            </div>
          );
        })()}

        {/* Top / Facecam Crop Box */}
        {layoutConfig.mode === "facecam_top" && (
          <div
            onPointerDown={(e) => startDrag(e, "top_crop", "move")}
            style={{
              left: `${layoutConfig.top_crop.x * 100}%`,
              top: `${layoutConfig.top_crop.y * 100}%`,
              width: `${layoutConfig.top_crop.w * 100}%`,
              height: `${layoutConfig.top_crop.h * 100}%`,
            }}
            className="absolute border-2 border-amber-400 bg-amber-500/20 cursor-move"
          >
            <span className="inline-block bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950">
              TOP: FACECAM
            </span>
            <div
              onPointerDown={(e) => startDrag(e, "top_crop", "resize")}
              title="Resize facecam crop"
              className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 rounded-sm bg-amber-400 border border-zinc-950 cursor-nwse-resize"
            />
          </div>
        )}
      </div>

      {layoutConfig.mode === "facecam_top" && (
        <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-400 mr-1">Facecam Preset:</span>
            {Object.entries(FACECAM_CORNER_PRESETS).map(([label, rect]) => (
              <button
                key={label}
                type="button"
                onClick={() => onChange({ ...layoutConfig, top_crop: rect })}
                className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-200 hover:border-amber-500"
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...layoutConfig,
                  split_ratio: 0.5,
                  top_crop: { x: 0.0, y: 0.0, w: 0.5, h: 1.0 },
                  bottom_crop: { x: 0.5, y: 0.0, w: 0.5, h: 1.0 },
                })
              }
              className="rounded border border-sky-500/60 bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25"
            >
              2-Speaker 50/50
            </button>
            <button
              type="button"
              disabled={detecting}
              onClick={() => {
                setDetecting(true);
                setDetectInfo(null);
                setDetectErr(null);
                void onDetectFacecam()
                  .then((res) => {
                    onChange({ ...layoutConfig, top_crop: res.top_crop });
                    const engineLabel =
                      res.detector === "onnx_yunet" ? "AI YuNet (ONNX)" : "Heuristic fallback";
                    setDetectInfo(
                      `Detected via ${engineLabel} (${res.detections_found} faces found)`
                    );
                  })
                  .catch((e) =>
                    setDetectErr(e instanceof Error ? e.message : "Facecam detection failed")
                  )
                  .finally(() => setDetecting(false));
              }}
              className="ml-auto inline-flex items-center gap-1 rounded border border-amber-500/60 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <ScanFace className="h-3.5 w-3.5" />
              {detecting ? "Scanning..." : "Detect Facecam"}
            </button>
          </div>
          {detectInfo && <p className="text-[11px] text-emerald-300">{detectInfo}</p>}
          {detectErr && <p className="text-[11px] text-red-400">{detectErr}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1 sm:col-span-2">
              <div className="flex justify-between text-[11px]">
                <span className="text-zinc-300">
                  Facecam Split ({Math.round(layoutConfig.split_ratio * 100)}%)
                </span>
                <span className="font-mono text-zinc-400">
                  Top {splitInfo.top1920}px / Bot {splitInfo.bottom1920}px
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={0.6}
                step={0.01}
                value={layoutConfig.split_ratio}
                onChange={(e) =>
                  onChange({ ...layoutConfig, split_ratio: Number(e.target.value) })
                }
                className="w-full accent-amber-500"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">Divider px</span>
                <input
                  type="number"
                  min={0}
                  max={16}
                  step={2}
                  value={layoutConfig.divider_px}
                  onChange={(e) =>
                    onChange({
                      ...layoutConfig,
                      divider_px: Math.min(16, Math.max(0, Number(e.target.value) & ~1)),
                    })
                  }
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">Div Color</span>
                <input
                  type="color"
                  value={layoutConfig.divider_color}
                  onChange={(e) =>
                    onChange({ ...layoutConfig, divider_color: e.target.value })
                  }
                  className="h-7 w-full rounded border border-zinc-700 bg-zinc-900 p-0.5"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-[11px]">
            <label className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5">
              <span className="text-amber-300">Top Fit</span>
              <select
                value={layoutConfig.top_fit}
                onChange={(e) =>
                  onChange({ ...layoutConfig, top_fit: e.target.value as FitMode })
                }
                className="bg-transparent text-zinc-100 focus:outline-none"
              >
                <option value="cover" className="bg-zinc-900">Cover (Fill)</option>
                <option value="contain" className="bg-zinc-900">Contain (Full Cam)</option>
              </select>
            </label>
            <label className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5">
              <span className="text-sky-300">Bottom Fit</span>
              <select
                value={layoutConfig.bottom_fit}
                onChange={(e) =>
                  onChange({ ...layoutConfig, bottom_fit: e.target.value as FitMode })
                }
                className="bg-transparent text-zinc-100 focus:outline-none"
              >
                <option value="cover" className="bg-zinc-900">Cover (Fill)</option>
                <option value="contain" className="bg-zinc-900">Contain (Fit All)</option>
              </select>
            </label>
          </div>
        </div>
      )}

      {layoutConfig.mode === "auto_facetrack" && (
        <div className="space-y-2.5 rounded-lg border border-emerald-800/60 bg-emerald-950/20 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Users className="h-4 w-4" />
              Follow the Speaker (Active Speaker Framing)
            </div>
            <div className="flex items-center gap-1 rounded bg-zinc-950 p-0.5 border border-zinc-800">
              {(["smooth", "cut"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChange({ ...layoutConfig, speaker_switch_mode: mode })}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    (layoutConfig.speaker_switch_mode ?? "smooth") === mode
                      ? "bg-emerald-500 text-zinc-950"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {mode === "smooth" ? "Smooth Pan" : "Podcast Cut"}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-zinc-400">
            Uses AI face &amp; mouth-landmark detection (YuNet ONNX, with skin-tone fallback) to pan
            or cut the 9:16 frame to whichever person is speaking.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={analyzingSpeaker}
              onClick={() => {
                setAnalyzingSpeaker(true);
                setSpeakerErr(null);
                setSpeakerInfo(null);
                void onAnalyzeSpeaker(layoutConfig.speaker_switch_mode ?? "smooth")
                  .then((res) => {
                    const engineLabel =
                      res.detector === "onnx_yunet" ? "AI YuNet (ONNX)" : "Heuristic fallback";
                    setSpeakerInfo(
                      `Tracked ${res.keyframes} keyframes • ${res.speaker_switches} speaker switches (${engineLabel})`
                    );
                  })
                  .catch((e) =>
                    setSpeakerErr(e instanceof Error ? e.message : "Speaker analysis failed")
                  )
                  .finally(() => setAnalyzingSpeaker(false));
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              <ScanFace className="h-3.5 w-3.5" />
              {analyzingSpeaker ? "Analyzing Speakers..." : "Analyze Active Speaker"}
            </button>

            {speakerInfo && <span className="text-emerald-300">{speakerInfo}</span>}
            {!speakerInfo &&
              layoutConfig.speaker_track &&
              layoutConfig.speaker_track.length > 0 && (
                <span className="text-zinc-400">
                  {layoutConfig.speaker_track.length} cached speaker keyframes ready
                </span>
              )}
          </div>
          {speakerErr && <p className="text-[11px] text-red-400">{speakerErr}</p>}
        </div>
      )}

      {/* Bulk Apply & Channel Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={totalClipCount === 0}
            onClick={() => void handleBulk("all")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
          >
            <CopyCheck className="h-3.5 w-3.5" />
            Apply Layout to All ({totalClipCount})
          </button>
          {selectedClipCount > 0 && (
            <button
              type="button"
              onClick={() => void handleBulk("selected")}
              className="rounded-lg border border-amber-500/60 bg-amber-500/15 px-2.5 py-1.5 font-medium text-amber-200 hover:bg-amber-500/25"
            >
              Apply to Selected ({selectedClipCount})
            </button>
          )}
          {bulkStatus && <span className="text-emerald-400">{bulkStatus}</span>}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="Preset name..."
            className="w-32 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
          />
          <button
            type="button"
            disabled={!presetName.trim()}
            onClick={() => void handleSavePreset()}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save
          </button>
        </div>
      </div>

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-zinc-500">Presets:</span>
          {presets.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-950 pl-2.5 pr-1 py-0.5 text-[11px]"
            >
              <button
                type="button"
                onClick={() => onChange(p.layout_config)}
                className="text-zinc-200 hover:text-amber-300"
              >
                {p.name}
              </button>
              <button
                type="button"
                title="Delete preset"
                onClick={() => void onDeletePreset(p.id)}
                className="rounded-full p-0.5 text-zinc-500 hover:text-red-400"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
