import { useState } from "react";
import { BookmarkPlus, CopyCheck, Trash2 } from "lucide-react";
import type { CaptionConfig, CaptionPreset } from "../../types/api";

interface Props {
  totalClipCount: number;
  presets: CaptionPreset[];
  onApplyPreset: (cfg: CaptionConfig) => void;
  onApplyToAll: () => Promise<void>;
  onSavePreset: (name: string) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
}

export function CaptionPresetsFooter({
  totalClipCount,
  presets,
  onApplyPreset,
  onApplyToAll,
  onSavePreset,
  onDeletePreset,
}: Props) {
  const [presetName, setPresetName] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  const handleBulk = async () => {
    await onApplyToAll();
    setStatus(`Applied subtitles & hook to all ${totalClipCount} clips`);
    window.setTimeout(() => setStatus(null), 3000);
  };

  return (
    <div className="space-y-2.5 border-t border-[var(--stroke-divider)] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={totalClipCount === 0}
            onClick={() => void handleBulk()}
            style={{
              backgroundColor: "var(--status-info-bg)",
              borderColor: "var(--status-info-border)",
              color: "var(--status-info)",
            }}
            className="inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1 text-[11px] font-medium hover:opacity-90 disabled:opacity-40"
          >
            <CopyCheck className="h-3.5 w-3.5" />
            Apply Captions &amp; Hook to All
          </button>
          {status && (
            <span className="text-[11px]" style={{ color: "var(--status-success)" }}>
              {status}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="Caption preset..."
            className="w-28 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="button"
            disabled={!presetName.trim()}
            onClick={() => {
              const t = presetName.trim();
              if (!t) return;
              void onSavePreset(t).then(() => setPresetName(""));
            }}
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-40"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save
          </button>
        </div>
      </div>

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[var(--text-tertiary)]">Presets:</span>
          {presets.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] py-0.5 pl-2.5 pr-1 text-[11px]"
            >
              <button
                type="button"
                onClick={() => onApplyPreset(p.caption_config)}
                className="text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
              >
                {p.name}
              </button>
              <button
                type="button"
                title="Delete caption preset"
                onClick={() => void onDeletePreset(p.id)}
                className="rounded-[3px] p-0.5 text-[var(--text-tertiary)] hover:text-[var(--status-error)]"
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
