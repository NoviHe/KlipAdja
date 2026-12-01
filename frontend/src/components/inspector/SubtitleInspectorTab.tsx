import { Type } from "lucide-react";
import type { CaptionConfig, CaptionPreset } from "../../types/api";
import { LOKA_SUBTITLE_PRESETS } from "../../utils/lokaSubtitles";
import { SubtitlePresetPreviewCard } from "../LokaSubtitleOverlay";
import { Expander, ToggleSwitch } from "../ui";
import { CaptionPresetsFooter } from "./CaptionPresetsFooter";

interface Props {
  captionConfig: CaptionConfig;
  totalClipCount: number;
  presets: CaptionPreset[];
  onChange: (next: CaptionConfig) => void;
  onApplyToAll: () => Promise<void>;
  onSavePreset: (name: string) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
}

export function SubtitleInspectorTab({
  captionConfig,
  totalClipCount,
  presets,
  onChange,
  onApplyToAll,
  onSavePreset,
  onDeletePreset,
}: Props) {
  return (
    <div className="space-y-3 rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[var(--text-primary)]">
          <Type className="h-4 w-4" style={{ color: "var(--status-info)" }} />
          <span>Subtitle Styles</span>
        </div>

        <ToggleSwitch
          checked={captionConfig.enabled}
          onChange={(checked) => onChange({ ...captionConfig, enabled: checked })}
          label="Captions Enabled"
        />
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {LOKA_SUBTITLE_PRESETS.map((st) => {
          const selected = (captionConfig.style_preset ?? "tiktok_viral") === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => onChange({ ...captionConfig, ...st.patch })}
              style={
                selected
                  ? {
                      borderColor: "var(--status-info)",
                      backgroundColor: "var(--status-info-bg)",
                    }
                  : undefined
              }
              className={`rounded-[6px] border p-2 text-left transition-colors duration-150 ${
                selected
                  ? ""
                  : "border-[var(--stroke-default)] bg-[var(--layer-default)] hover:border-[var(--stroke-strong)]"
              }`}
            >
              <div className="mb-1.5">
                <SubtitlePresetPreviewCard preset={st.patch} active={true} />
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                  {st.label}
                </span>
                {st.isNew && (
                  <span
                    style={{
                      backgroundColor: "var(--accent-primary)",
                      color: "var(--accent-text)",
                    }}
                    className="shrink-0 rounded-[3px] px-1 py-[1px] text-[8px] font-bold uppercase tracking-wider"
                  >
                    BARU
                  </span>
                )}
              </div>
              <div className="truncate text-[9.5px] text-[var(--text-secondary)]">
                {st.description}
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <label className="space-y-1">
          <span className="text-[11px] text-[var(--text-secondary)]">Reveal Mode</span>
          <select
            value={captionConfig.reveal_mode ?? "chunk_karaoke"}
            onChange={(e) =>
              onChange({
                ...captionConfig,
                reveal_mode: e.target.value,
                max_words_per_line:
                  e.target.value === "segment_static"
                    ? 0
                    : e.target.value === "per_word"
                      ? 1
                      : Math.max(1, captionConfig.max_words_per_line || 3),
              })
            }
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            <option value="chunk_karaoke">Chunk Karaoke</option>
            <option value="per_word">Per Kata</option>
            <option value="karaoke_sweep">Sapuan Karaoke</option>
            <option value="segment_static">Statis per Segmen</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[var(--text-secondary)]">Animation</span>
          <select
            value={captionConfig.animation_mode ?? "pop"}
            onChange={(e) =>
              onChange({ ...captionConfig, animation_mode: e.target.value })
            }
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            <option value="none">Highlight Biasa</option>
            <option value="word_box">Box Pop (Kata Aktif)</option>
            <option value="bump">Bump Karaoke</option>
            <option value="comic">Comic Box</option>
            <option value="glow">Glow Menyala</option>
            <option value="neon">Neon Tube</option>
            <option value="slam">Slam (Hentak)</option>
            <option value="pop">Word Pop</option>
            <option value="fade">Fade + Settle</option>
            <option value="box">Active Box Pill</option>
            <option value="clean">Clean Highlight</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[var(--text-secondary)]">Font</span>
          <select
            value={captionConfig.font_family}
            onChange={(e) => onChange({ ...captionConfig, font_family: e.target.value })}
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            <option value="THE BOLD FONT (FREE VERSION)">The Bold Font</option>
            <option value="Arial Black">Arial Black</option>
            <option value="Arial">Arial</option>
            <option value="Poppins">Poppins</option>
            <option value="Lilita One">Lilita One</option>
            <option value="Montserrat">Montserrat</option>
            <option value="Inter">Inter</option>
            <option value="Impact">Impact</option>
            <option value="Roboto">Roboto</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
            Size ({captionConfig.font_size}px)
          </span>
          <input
            type="range"
            min={36}
            max={120}
            value={captionConfig.font_size}
            onChange={(e) =>
              onChange({ ...captionConfig, font_size: Number(e.target.value) })
            }
            className="w-full accent-amber-500"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
            Y Position ({captionConfig.y_percent}%)
          </span>
          <input
            type="range"
            min={15}
            max={88}
            value={captionConfig.y_percent}
            onChange={(e) =>
              onChange({ ...captionConfig, y_percent: Number(e.target.value) })
            }
            className="w-full accent-amber-500"
          />
        </label>

        <label className="space-y-1">
          <span className="text-[11px] text-[var(--text-secondary)]">Words / Line</span>
          <input
            type="number"
            min={0}
            max={6}
            value={captionConfig.max_words_per_line}
            onChange={(e) =>
              onChange({
                ...captionConfig,
                max_words_per_line: Math.min(6, Math.max(0, Number(e.target.value))),
              })
            }
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </label>
      </div>

      <Expander title="Colors, Outline & Typography" defaultOpen={true}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                Backdrop ({Math.round((captionConfig.box_opacity ?? 0) * 100)}%)
              </span>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={captionConfig.box_opacity ?? 0}
                onChange={(e) =>
                  onChange({ ...captionConfig, box_opacity: Number(e.target.value) })
                }
                className="w-full accent-amber-500"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                Outline ({captionConfig.outline_width}px)
              </span>
              <input
                type="range"
                min={0}
                max={20}
                value={captionConfig.outline_width}
                onChange={(e) =>
                  onChange({ ...captionConfig, outline_width: Number(e.target.value) })
                }
                className="w-full accent-amber-500"
              />
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 pt-4 text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={captionConfig.highlight_enabled ?? true}
                onChange={(e) =>
                  onChange({ ...captionConfig, highlight_enabled: e.target.checked })
                }
                className="accent-amber-500"
              />
              Highlight Aktif
            </label>
          </div>

          <div className="grid grid-cols-3 items-center gap-2 sm:grid-cols-6">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Text</span>
              <input
                type="color"
                value={captionConfig.primary_color}
                onChange={(e) =>
                  onChange({ ...captionConfig, primary_color: e.target.value })
                }
                className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Active</span>
              <input
                type="color"
                value={captionConfig.highlight_color}
                onChange={(e) =>
                  onChange({ ...captionConfig, highlight_color: e.target.value })
                }
                className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Outline</span>
              <input
                type="color"
                value={captionConfig.outline_color}
                onChange={(e) =>
                  onChange({ ...captionConfig, outline_color: e.target.value })
                }
                className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Box</span>
              <input
                type="color"
                value={captionConfig.box_color ?? "#EF4444"}
                onChange={(e) =>
                  onChange({ ...captionConfig, box_color: e.target.value })
                }
                className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
              />
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1 pt-4 text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={captionConfig.uppercase}
                onChange={(e) =>
                  onChange({ ...captionConfig, uppercase: e.target.checked })
                }
                className="accent-amber-500"
              />
              CAPS
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1 pt-4 text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={Boolean(captionConfig.italic)}
                onChange={(e) =>
                  onChange({ ...captionConfig, italic: e.target.checked })
                }
                className="accent-amber-500"
              />
              Italic
            </label>
          </div>
        </div>
      </Expander>

      <CaptionPresetsFooter
        totalClipCount={totalClipCount}
        presets={presets}
        onApplyPreset={onChange}
        onApplyToAll={onApplyToAll}
        onSavePreset={onSavePreset}
        onDeletePreset={onDeletePreset}
      />
    </div>
  );
}
