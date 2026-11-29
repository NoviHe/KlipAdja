import { useRef, useState } from "react";
import { BookmarkPlus, CopyCheck, Stamp, Upload } from "lucide-react";
import type { WatermarkConfig } from "../types/api";
import { api } from "../api/client";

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
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-zinc-200">
          <Stamp className="h-4 w-4 text-amber-400" />
          Watermark Overlay
        </div>

        <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={wm.enabled}
            onChange={(e) => onChange({ ...wm, enabled: e.target.checked })}
            className="accent-amber-500"
          />
          Enabled
        </label>
      </div>

      <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-zinc-950 p-1 border border-zinc-800">
        {(
          [
            ["text", "Text Handle"],
            ["image", "Image Logo (PNG)"],
          ] as const
        ).map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            onClick={() => onChange({ ...wm, enabled: true, kind })}
            className={`rounded-md py-1 text-[11px] font-medium ${
              wm.kind === kind
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {wm.kind === "text" ? (
        <label className="block space-y-1">
          <span className="text-[11px] text-zinc-400">Watermark Text</span>
          <input
            type="text"
            value={wm.text}
            onChange={(e) => onChange({ ...wm, text: e.target.value })}
            placeholder="@YourChannel"
            className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
          />
        </label>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f);
            }}
            className="hidden"
          />
          <div className="min-w-0 flex-1 text-[11px] text-zinc-400 truncate">
            {wm.image_path ? `Logo: ${wm.image_path}` : "No logo uploaded yet"}
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? "Uploading..." : "Upload Logo"}
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <label className="space-y-1">
          <span className="text-[11px] text-zinc-400">Position</span>
          <select
            value={wm.position}
            onChange={(e) => onChange({ ...wm, position: e.target.value })}
            className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
          >
            <option value="top_right">Top-Right</option>
            <option value="top_left">Top-Left</option>
            <option value="bottom_right">Bottom-Right</option>
            <option value="bottom_left">Bottom-Left</option>
            <option value="center">Center</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-zinc-400">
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
          <span className="text-[11px] text-zinc-400">Size ({wm.scale_pct}%)</span>
          <input
            type="range"
            min={8}
            max={40}
            value={wm.scale_pct}
            onChange={(e) => onChange({ ...wm, scale_pct: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-zinc-400">Margin (px)</span>
          <input
            type="number"
            min={0}
            max={160}
            value={wm.margin_px}
            onChange={(e) =>
              onChange({ ...wm, margin_px: Math.min(160, Math.max(0, Number(e.target.value))) })
            }
            className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
          />
        </label>
      </div>

      {err && <p className="text-[11px] text-red-400">{err}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={totalClipCount === 0}
            onClick={() => void onApplyToAll().then(() => showNotice(`Applied watermark to all ${totalClipCount} clips`))}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
          >
            <CopyCheck className="h-3.5 w-3.5" />
            Apply to All Clips
          </button>
          <button
            type="button"
            onClick={() =>
              void onSaveAsGlobalDefault(wm).then(() => showNotice("Saved as global default"))
            }
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 font-medium text-zinc-200 hover:bg-zinc-700"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Set Default
          </button>
        </div>
        {status && <span className="text-emerald-400">{status}</span>}
      </div>
    </div>
  );
}
