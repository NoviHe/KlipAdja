import { useRef, useState } from "react";
import { BookmarkPlus, CopyCheck, Stamp, Upload } from "lucide-react";
import type { WatermarkConfig } from "../types/api";
import { api } from "../api/client";
import { InfoBar, SelectorBar, ToggleSwitch } from "./ui";

interface Props {
  watermark: WatermarkConfig;
  totalClipCount: number;
  onChange: (next: WatermarkConfig) => void;
  onApplyToAll: () => Promise<void>;
  onSaveAsGlobalDefault: (wm: WatermarkConfig) => Promise<void>;
  onImageUploaded: (nextWm: WatermarkConfig) => void;
}

const DEFAULT_WM: WatermarkConfig = {
  enabled: false,
  kind: "text",
  text: "@KlipAdja",
  image_path: "",
  position: "top_right",
  opacity: 0.75,
  scale_pct: 18,
  margin_px: 36,
};

export function WatermarkPanel({
  watermark,
  totalClipCount,
  onChange,
  onApplyToAll,
  onSaveAsGlobalDefault,
  onImageUploaded,
}: Props) {
  const wm = { ...DEFAULT_WM, ...watermark };
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setStatus(msg);
    window.setTimeout(() => setStatus(null), 3000);
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    setErr(null);
    try {
      const res = await api.uploadWatermarkImage(file);
      const next: WatermarkConfig = {
        ...wm,
        enabled: true,
        kind: "image",
        image_path: res.image_path,
      };
      onImageUploaded(next);
      showNotice("Logo PNG uploaded & enabled");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3 rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] p-3.5 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[var(--text-primary)]">
          <Stamp className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
          <span>Watermark Overlay</span>
        </div>

        <ToggleSwitch
          checked={wm.enabled}
          onChange={(checked) => onChange({ ...wm, enabled: checked })}
          label="Enabled"
        />
      </div>

      <SelectorBar
        size="sm"
        className="w-full grid grid-cols-2"
        value={wm.kind}
        onChange={(kind) => onChange({ ...wm, enabled: true, kind })}
        items={[
          { id: "text", label: "Text Handle" },
          { id: "image", label: "Image Logo (PNG)" },
        ]}
      />

      {wm.kind === "text" ? (
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--text-secondary)]">Watermark Text</span>
          <input
            type="text"
            value={wm.text}
            onChange={(e) => onChange({ ...wm, text: e.target.value })}
            placeholder="@YourChannel"
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </label>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] p-2.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.currentTarget.value = "";
              if (f) void handleUpload(f);
            }}
            className="hidden"
          />
          <div className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-secondary)]">
            {wm.image_path ? `Logo: ${wm.image_path}` : "No logo uploaded yet"}
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            style={{
              backgroundColor: "var(--accent-primary)",
              color: "var(--accent-text)",
            }}
            className="inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? "Uploading..." : "Upload Logo"}
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        <label className="space-y-1">
          <span className="text-[11px] text-[var(--text-secondary)]">Position</span>
          <select
            value={wm.position}
            onChange={(e) => onChange({ ...wm, position: e.target.value })}
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            <option value="top_right">Top-Right</option>
            <option value="top_left">Top-Left</option>
            <option value="bottom_right">Bottom-Right</option>
            <option value="bottom_left">Bottom-Left</option>
            <option value="center">Center</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[var(--text-secondary)]">Margin (px)</span>
          <input
            type="number"
            min={0}
            max={160}
            value={wm.margin_px}
            onChange={(e) =>
              onChange({ ...wm, margin_px: Math.min(160, Math.max(0, Number(e.target.value))) })
            }
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
            Opacity ({Math.round(wm.opacity * 100)}%)
          </span>
          <input
            type="range"
            min={0.1}
            max={1.0}
            step={0.05}
            value={wm.opacity}
            onChange={(e) => onChange({ ...wm, opacity: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
            Size ({wm.scale_pct}%)
          </span>
          <input
            type="range"
            min={8}
            max={40}
            value={wm.scale_pct}
            onChange={(e) => onChange({ ...wm, scale_pct: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </label>
      </div>

      {err && (
        <InfoBar severity="error" onDismiss={() => setErr(null)}>
          {err}
        </InfoBar>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--stroke-divider)] pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={totalClipCount === 0}
            onClick={() =>
              void onApplyToAll().then(() =>
                showNotice(`Applied watermark to all ${totalClipCount} clips`)
              )
            }
            style={{
              backgroundColor: "var(--accent-subtle)",
              borderColor: "var(--accent-border)",
              color: "var(--accent-primary)",
            }}
            className="inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1 font-medium hover:opacity-90 disabled:opacity-40"
          >
            <CopyCheck className="h-3.5 w-3.5" />
            Apply to All Clips
          </button>
          <button
            type="button"
            onClick={() =>
              void onSaveAsGlobalDefault(wm).then(() => showNotice("Saved as global default"))
            }
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Set Default
          </button>
        </div>
        {status && <span style={{ color: "var(--status-success)" }}>{status}</span>}
      </div>
    </div>
  );
}
