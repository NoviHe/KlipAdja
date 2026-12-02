import { useState } from "react";
import { Download, Film, FolderOpen, Layers, Sparkles, Stamp, Type } from "lucide-react";
import type {
  CaptionConfig,
  CaptionPreset,
  Clip,
  LayoutConfig,
  LayoutPreset,
  NormalizedRect,
  WatermarkConfig,
} from "../types/api";
import { api } from "../api/client";
import { SelectorBar } from "./ui";
import { DualCropEditor } from "./DualCropEditor";
import { SubtitleInspectorTab } from "./inspector/SubtitleInspectorTab";
import { HookInspectorTab } from "./inspector/HookInspectorTab";
import { WatermarkPanel } from "./WatermarkPanel";

export type StudioInspectorTab = "layout" | "subtitles" | "hook" | "watermark";

interface Props {
  clip: Clip;
  videoElement: HTMLVideoElement | null;
  currentTime: number;
  srcWidth: number;
  srcHeight: number;
  selectedClipCount: number;
  totalClipCount: number;
  layoutPresets: LayoutPreset[];
  captionPresets: CaptionPreset[];
  watermark: WatermarkConfig;
  onChangeLayout: (next: LayoutConfig) => void;
  onApplyLayoutToClips: (scope: "all" | "selected") => Promise<void>;
  onDetectFacecam: () => Promise<{
    top_crop: NormalizedRect;
    detector: string;
    detections_found: number;
  }>;
  onAnalyzeSpeaker: (
    switchMode: "smooth" | "cut"
  ) => Promise<{ keyframes: number; speaker_switches: number; detector: string }>;
  onSaveLayoutPreset: (name: string) => Promise<void>;
  onDeleteLayoutPreset: (id: string) => Promise<void>;
  onChangeCaption: (next: CaptionConfig) => void;
  onApplyCaptionsToAll: () => Promise<void>;
  onSaveCaptionPreset: (name: string) => Promise<void>;
  onDeleteCaptionPreset: (id: string) => Promise<void>;
  onChangeWatermark: (next: WatermarkConfig) => void;
  onApplyWatermarkToAll: () => Promise<void>;
  onSaveWatermarkDefault: (wm: WatermarkConfig) => Promise<void>;
  onWatermarkImageUploaded: (nextWm: WatermarkConfig) => void;
  onRenderClip: (clipId: string) => Promise<void>;
}

export function StudioInspector({
  clip,
  videoElement,
  currentTime,
  srcWidth,
  srcHeight,
  selectedClipCount,
  totalClipCount,
  layoutPresets,
  captionPresets,
  watermark,
  onChangeLayout,
  onApplyLayoutToClips,
  onDetectFacecam,
  onAnalyzeSpeaker,
  onSaveLayoutPreset,
  onDeleteLayoutPreset,
  onChangeCaption,
  onApplyCaptionsToAll,
  onSaveCaptionPreset,
  onDeleteCaptionPreset,
  onChangeWatermark,
  onApplyWatermarkToAll,
  onSaveWatermarkDefault,
  onWatermarkImageUploaded,
  onRenderClip,
}: Props) {
  const [tab, setTab] = useState<StudioInspectorTab>("layout");
  const [rendering, setRendering] = useState(false);

  const handleQuickRender = async () => {
    if (rendering) return;
    setRendering(true);
    try {
      await onRenderClip(clip.id);
    } finally {
      setRendering(false);
    }
  };

  return (
    <section className="flex min-h-0 min-w-[340px] flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--stroke-default)] bg-[var(--layer-default)]">
      {/* Top Docked Tab Header */}
      <div className="border-b border-[var(--stroke-divider)] px-3 py-2">
        <SelectorBar
          size="sm"
          className="w-full flex items-center justify-between"
          value={tab}
          onChange={(id) => setTab(id as StudioInspectorTab)}
          items={[
            {
              id: "layout",
              label: "Layout",
              icon: <Layers className="h-3.5 w-3.5" />,
            },
            {
              id: "subtitles",
              label: "Subtitles",
              icon: <Type className="h-3.5 w-3.5" />,
              badge: clip.caption_config.enabled ? "ON" : undefined,
            },
            {
              id: "hook",
              label: "Hook",
              icon: <Sparkles className="h-3.5 w-3.5" />,
              badge: clip.caption_config.hook?.enabled ? "ON" : undefined,
            },
            {
              id: "watermark",
              label: "Mark",
              icon: <Stamp className="h-3.5 w-3.5" />,
              badge: watermark.enabled ? "ON" : undefined,
            },
          ]}
        />
      </div>

      {/* Scrollable Inspector Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
        {tab === "layout" && (
          <DualCropEditor
            videoElement={videoElement}
            layoutConfig={clip.layout_config}
            clipStartSec={clip.start_sec}
            currentTime={currentTime}
            srcWidth={srcWidth}
            srcHeight={srcHeight}
            selectedClipCount={selectedClipCount}
            totalClipCount={totalClipCount}
            presets={layoutPresets}
            onChange={onChangeLayout}
            onApplyToClips={onApplyLayoutToClips}
            onDetectFacecam={onDetectFacecam}
            onAnalyzeSpeaker={onAnalyzeSpeaker}
            onSavePreset={onSaveLayoutPreset}
            onDeletePreset={onDeleteLayoutPreset}
          />
        )}

        {tab === "subtitles" && (
          <SubtitleInspectorTab
            captionConfig={clip.caption_config}
            totalClipCount={totalClipCount}
            presets={captionPresets}
            onChange={onChangeCaption}
            onApplyToAll={onApplyCaptionsToAll}
            onSavePreset={onSaveCaptionPreset}
            onDeletePreset={onDeleteCaptionPreset}
          />
        )}

        {tab === "hook" && (
          <HookInspectorTab
            captionConfig={clip.caption_config}
            totalClipCount={totalClipCount}
            presets={captionPresets}
            onChange={onChangeCaption}
            onApplyToAll={onApplyCaptionsToAll}
            onSavePreset={onSaveCaptionPreset}
            onDeletePreset={onDeleteCaptionPreset}
          />
        )}

        {tab === "watermark" && (
          <WatermarkPanel
            watermark={watermark}
            totalClipCount={totalClipCount}
            onChange={onChangeWatermark}
            onApplyToAll={onApplyWatermarkToAll}
            onSaveAsGlobalDefault={onSaveWatermarkDefault}
            onImageUploaded={onWatermarkImageUploaded}
          />
        )}
      </div>

      {/* Quick Export Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--stroke-divider)] bg-[var(--layer-alt)] px-3.5 py-2 text-xs">
        <div className="min-w-0 truncate">
          <span className="text-[11px] text-[var(--text-secondary)]">Status: </span>
          <span
            className="font-semibold uppercase text-[11px]"
            style={{
              color:
                clip.render_status === "done"
                  ? "var(--status-success)"
                  : clip.render_status === "error"
                    ? "var(--status-error)"
                    : "var(--text-primary)",
            }}
          >
            {clip.render_status}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {clip.render_status === "done" && (
            <>
              <a
                href={api.renderFileUrl(clip.id)}
                download
                style={{
                  backgroundColor: "var(--status-success-bg)",
                  borderColor: "var(--status-success-border)",
                  color: "var(--status-success)",
                }}
                className="inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
              >
                <Download className="h-3.5 w-3.5" />
                Download MP4
              </a>
              <button
                type="button"
                title="Open render folder"
                aria-label="Open render folder"
                onClick={() => void api.openFolder("renders", clip.project_id)}
                className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--control-hover)]"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Folder
              </button>
            </>
          )}
          <button
            type="button"
            disabled={
              rendering ||
              clip.render_status === "queued" ||
              clip.render_status === "rendering"
            }
            onClick={() => void handleQuickRender()}
            style={{
              backgroundColor: "var(--accent-primary)",
              color: "var(--accent-text)",
            }}
            className="inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 disabled:opacity-45"
          >
            <Film className="h-3.5 w-3.5" />
            {rendering || clip.render_status === "rendering"
              ? "Rendering..."
              : clip.render_status === "done"
                ? "Re-Render"
                : "Render Active"}
          </button>
        </div>
      </div>
    </section>
  );
}
