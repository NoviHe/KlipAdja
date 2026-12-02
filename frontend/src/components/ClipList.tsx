import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Check,
  Copy,
  Download,
  Film,
  Flame,
  Infinity as InfinityIcon,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { Clip, HighlightOptions, LayoutMode } from "../types/api";
import { api } from "../api/client";
import { Expander, InfoBar, ToggleSwitch } from "./ui";

interface Props {
  projectId: string | null;
  hasTranscript: boolean;
  currentTime: number;
  clips: Clip[];
  activeClipId: string | null;
  selectedClipIds: string[];
  discovering: boolean;
  defaultProvider: string;
  onSelectClip: (clip: Clip) => void;
  onToggleClipSelection: (clipId: string) => void;
  onSelectAllClips: () => void;
  onClearClipSelection: () => void;
  onFindHighlights: (opts: HighlightOptions) => Promise<void>;
  onCreateManualClip: (startSec: number, endSec: number) => Promise<void>;
  onUpdateClip: (
    clipId: string,
    patch: { title?: string; description?: string; start_sec?: number; end_sec?: number }
  ) => Promise<void>;
  onDeleteClip: (clipId: string) => Promise<void>;
  onDeleteClipsBulk: (clipIds: string[] | null) => Promise<void>;
  onRenderClip: (clipId: string) => Promise<void>;
}

function fmtDur(sec: number): string {
  return `${Math.max(0, sec).toFixed(1)}s`;
}

function ClipDescriptionField({
  value,
  onSave,
}: {
  value: string;
  onSave: (next: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <textarea
      rows={2}
      value={draft}
      placeholder="Shorts description & #hashtags..."
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) {
          void onSave(draft);
        }
      }}
      className="w-full resize-none rounded-[4px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] px-2 py-1 text-[11px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none"
    />
  );
}

export function ClipList({
  projectId,
  hasTranscript,
  currentTime,
  clips,
  activeClipId,
  selectedClipIds,
  discovering,
  defaultProvider,
  onSelectClip,
  onToggleClipSelection,
  onSelectAllClips,
  onClearClipSelection,
  onFindHighlights,
  onCreateManualClip,
  onUpdateClip,
  onDeleteClip,
  onDeleteClipsBulk,
  onRenderClip,
}: Props) {
  const [provider, setProvider] = useState(defaultProvider || "heuristic");
  const [minSec, setMinSec] = useState(20);
  const [maxSec, setMaxSec] = useState(65);
  const [unlimited, setUnlimited] = useState(true);
  const [capInput, setCapInput] = useState(25);
  const [minScore, setMinScore] = useState(defaultProvider === "heuristic" ? 35 : 60);
  const [scoreEdited, setScoreEdited] = useState(false);
  const [contentPreset, setContentPreset] = useState<"general" | "gta6_gaming">("general");
  const [durationEdited, setDurationEdited] = useState(false);
  const [normalizeAudioLufs, setNormalizeAudioLufs] = useState(true);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("auto_facetrack");
  const [autoFacetrack, setAutoFacetrack] = useState(true);
  const [switchMode, setSwitchMode] = useState<"smooth" | "cut">("smooth");
  const [sortBy, setSortBy] = useState<"timeline" | "viral">("timeline");
  const [copiedClipId, setCopiedClipId] = useState<string | null>(null);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [startingDiscover, setStartingDiscover] = useState(false);
  const [enqueueingClipId, setEnqueueingClipId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (defaultProvider) {
      setProvider(defaultProvider);
      if (!scoreEdited) {
        setMinScore(defaultProvider === "heuristic" ? 35 : 60);
      }
    }
  }, [defaultProvider, scoreEdited]);

  const sortedClips = useMemo(() => {
    if (sortBy === "timeline") return clips;
    return [...clips].sort((a, b) => {
      const sa = a.hook_score ?? -1;
      const sb = b.hook_score ?? -1;
      if (sb !== sa) return sb - sa;
      return a.order_index - b.order_index;
    });
  }, [clips, sortBy]);

  const handleCopyShorts = (clip: Clip) => {
    const desc = (clip.description ?? "").trim();
    const payload = desc ? `${clip.title}\n\n${desc}` : clip.title;
    void navigator.clipboard?.writeText(payload).then(() => {
      setCopiedClipId(clip.id);
      window.setTimeout(() => {
        setCopiedClipId((cur) => (cur === clip.id ? null : cur));
      }, 1800);
    });
  };

  const handlePresetChange = (next: "general" | "gta6_gaming") => {
    setContentPreset(next);
    if (!durationEdited) {
      if (next === "gta6_gaming") {
        setMinSec(15);
        setMaxSec(40);
      } else {
        setMinSec(20);
        setMaxSec(65);
      }
    }
  };

  const handleLayoutChange = (next: LayoutMode) => {
    setLayoutMode(next);
    if (next === "full_vertical" || next === "blur_fill") {
      setAutoFacetrack(false);
    }
  };

  const handleToggleFacetrack = () => {
    const next = !autoFacetrack;
    setAutoFacetrack(next);
    if (next && (layoutMode === "full_vertical" || layoutMode === "blur_fill")) {
      setLayoutMode("auto_facetrack");
    }
  };

  const handleDiscover = async () => {
    if (startingDiscover || discovering) return;
    setStartingDiscover(true);
    setErr(null);
    try {
      await onFindHighlights({
        provider,
        min_sec: minSec,
        max_sec: maxSec,
        max_clips: unlimited ? null : Math.max(1, capInput),
        min_score: Math.min(95, Math.max(0, minScore)),
        auto_facetrack: autoFacetrack,
        speaker_switch_mode: switchMode,
        layout_mode: layoutMode,
        content_preset: contentPreset,
        normalize_audio_lufs: normalizeAudioLufs,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Highlight discovery failed");
    } finally {
      setStartingDiscover(false);
    }
  };

  const handleManual = async () => {
    setErr(null);
    try {
      const start = Math.max(0, Math.floor(currentTime));
      await onCreateManualClip(start, start + 30);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to add manual clip");
    }
  };

  return (
    <aside className="flex flex-col gap-2.5 rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] p-3 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <InfinityIcon
            className="h-4 w-4"
            style={{ color: "var(--accent-primary)" }}
          />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            Clips ({clips.length})
          </h2>
        </div>
        <button
          type="button"
          disabled={!projectId}
          onClick={() => void handleManual()}
          className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          Add at Playhead
        </button>
      </div>

      {/* Collapsible AI Highlight Discovery */}
      <Expander
        title="Highlight Discovery"
        subtitle={`${provider} • ${minSec}-${maxSec}s • ${layoutMode}`}
        icon={<Sparkles className="h-3.5 w-3.5" />}
        defaultOpen={clips.length === 0}
      >
        <div className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <select
              value={provider}
              onChange={(e) => {
                const next = e.target.value;
                setProvider(next);
                if (!scoreEdited) {
                  setMinScore(next === "heuristic" ? 35 : 60);
                }
              }}
              className="flex-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            >
              <option value="heuristic">Offline Heuristic / Heatmap</option>
              <option value="ollama">Local Ollama</option>
              <option value="openai_compat">BYOK API</option>
              <option value="anthropic">Anthropic Claude</option>
            </select>

            <label
              style={{ color: "var(--accent-primary)" }}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium"
            >
              <input
                type="checkbox"
                checked={unlimited}
                onChange={(e) => setUnlimited(e.target.checked)}
                className="accent-amber-500"
              />
              Unlimited
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4">
            <label className="space-y-0.5">
              <span className="text-[var(--text-tertiary)]">Min (s)</span>
              <input
                type="number"
                min={5}
                max={120}
                value={minSec}
                onChange={(e) => {
                  setDurationEdited(true);
                  setMinSec(Number(e.target.value));
                }}
                className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[var(--text-tertiary)]">Max (s)</span>
              <input
                type="number"
                min={10}
                max={300}
                value={maxSec}
                onChange={(e) => {
                  setDurationEdited(true);
                  setMaxSec(Number(e.target.value));
                }}
                className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[var(--text-tertiary)]">Min Viral</span>
              <input
                type="number"
                min={0}
                max={95}
                value={minScore}
                onChange={(e) => {
                  setScoreEdited(true);
                  setMinScore(Number(e.target.value));
                }}
                title="Minimum viral score (0-95)"
                className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[var(--text-tertiary)]">Cap</span>
              <input
                type="number"
                min={1}
                disabled={unlimited}
                value={unlimited ? "" : capInput}
                placeholder="∞"
                onChange={(e) => setCapInput(Number(e.target.value))}
                className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-40"
              />
            </label>
          </div>

          <div className="space-y-2 rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] p-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">Preset</span>
              <select
                value={contentPreset}
                onChange={(e) =>
                  handlePresetChange(e.target.value as "general" | "gta6_gaming")
                }
                className="max-w-[180px] flex-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              >
                <option value="general">General / Podcast</option>
                <option value="gta6_gaming">GTA 6 / Gaming (Audio + Chat Spikes)</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">Layout</span>
              <select
                value={layoutMode}
                onChange={(e) => handleLayoutChange(e.target.value as LayoutMode)}
                className="max-w-[180px] flex-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              >
                <option value="auto_facetrack">Follow Speaker (9:16)</option>
                <option value="facecam_top">Facecam Top (Split)</option>
                <option value="full_vertical">Full Vertical (9:16)</option>
                <option value="blur_fill">Blur Fill (16:9)</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <ToggleSwitch
                checked={autoFacetrack}
                onChange={handleToggleFacetrack}
                label={`AI Face-Tracking ${autoFacetrack ? "ON" : "OFF"}`}
              />

              {autoFacetrack && layoutMode === "auto_facetrack" && (
                <select
                  value={switchMode}
                  onChange={(e) => setSwitchMode(e.target.value as "smooth" | "cut")}
                  className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value="smooth">Smooth Pan</option>
                  <option value="cut">Cut Camera</option>
                </select>
              )}
            </div>

            <p className="text-[10px] text-[var(--text-tertiary)]">
              {autoFacetrack && layoutMode === "auto_facetrack"
                ? "Auto-tracks active speaker via YuNet AI"
                : autoFacetrack && layoutMode === "facecam_top"
                  ? "Auto-detects webcam crop via YuNet AI"
                  : "AI Face-Tracking off (faster discovery)"}
            </p>

            <label className="inline-flex cursor-pointer items-center gap-1.5 pt-0.5 text-[11px] text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={normalizeAudioLufs}
                onChange={(e) => setNormalizeAudioLufs(e.target.checked)}
                className="accent-emerald-400"
              />
              Audio -14 LUFS
            </label>
          </div>

          <button
            type="button"
            disabled={!projectId || !hasTranscript || discovering || startingDiscover}
            onClick={() => void handleDiscover()}
            style={{
              backgroundColor: "var(--accent-primary)",
              color: "var(--accent-text)",
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] px-3 py-1.5 font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {discovering || startingDiscover ? "Finding Clips..." : "Find Unlimited Highlights"}
          </button>
        </div>
      </Expander>

      {/* Bulk Selection & Sort Strip */}
      {clips.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-0.5 text-[11px] text-[var(--text-secondary)]">
          <span className="tabular-nums">{selectedClipIds.length} selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSortBy((s) => (s === "timeline" ? "viral" : "timeline"))}
              title="Toggle clip sort order"
              className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
            >
              <ArrowUpDown className="h-3 w-3" />
              {sortBy === "viral" ? "Viral" : "Time"}
            </button>
            <button
              type="button"
              onClick={onSelectAllClips}
              className="hover:text-[var(--text-primary)]"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={onClearClipSelection}
              className="hover:text-[var(--text-primary)]"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={deletingBulk}
              onClick={() => {
                const target = selectedClipIds.length > 0 ? selectedClipIds : null;
                setDeletingBulk(true);
                setErr(null);
                void onDeleteClipsBulk(target)
                  .catch((e) =>
                    setErr(e instanceof Error ? e.message : "Failed to delete clips")
                  )
                  .finally(() => setDeletingBulk(false));
              }}
              style={{
                backgroundColor: "var(--status-error-bg)",
                borderColor: "var(--status-error-border)",
                color: "var(--status-error)",
              }}
              className="inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 font-medium hover:opacity-90 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              {selectedClipIds.length === 0 || selectedClipIds.length === clips.length
                ? `Delete All (${clips.length})`
                : `Delete Selected (${selectedClipIds.length})`}
            </button>
          </div>
        </div>
      )}

      {err && (
        <InfoBar severity="error" onDismiss={() => setErr(null)}>
          {err}
        </InfoBar>
      )}

      {/* Clips Cards */}
      <div className="space-y-2">
        {clips.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--text-tertiary)]">
            No clips yet. Run highlight discovery or add manual clips with no limit.
          </p>
        ) : (
          sortedClips.map((c, idx) => {
            const active = c.id === activeClipId;
            const checked = selectedClipIds.includes(c.id);
            const hasAiTrack =
              c.layout_config.mode === "auto_facetrack" &&
              (c.layout_config.speaker_track?.length ?? 0) > 0;
            const layoutBadge =
              c.layout_config.mode === "facecam_top"
                ? `facecam ${Math.round(c.layout_config.split_ratio * 100)}%`
                : hasAiTrack
                  ? `AI FaceTrack (${c.layout_config.speaker_track?.length ?? 0})`
                  : c.layout_config.mode === "auto_facetrack"
                    ? "Follow Speaker"
                    : c.layout_config.mode === "full_vertical"
                      ? "Full Vertical"
                      : c.layout_config.mode === "blur_fill"
                        ? "Blur Fill"
                        : c.layout_config.mode;
            const viralScore = c.hook_score;

            return (
              <div
                key={c.id}
                onClick={() => onSelectClip(c)}
                style={
                  active
                    ? {
                        borderColor: "var(--accent-border)",
                        backgroundColor: "var(--accent-subtle)",
                      }
                    : undefined
                }
                className={`relative cursor-pointer space-y-2 rounded-[8px] border p-2.5 text-xs transition-colors duration-150 ease-[var(--ease-fluent)] ${
                  active
                    ? ""
                    : "border-[var(--stroke-default)] bg-[var(--layer-default)] hover:border-[var(--stroke-strong)]"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2.5 bottom-2.5 left-0.5 w-[3px] rounded-full"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  />
                )}

                <div className="flex items-start justify-between gap-2 pl-1">
                  <input
                    type="checkbox"
                    checked={checked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => onToggleClipSelection(c.id)}
                    className="mt-1 accent-amber-500"
                  />
                  <input
                    type="text"
                    value={c.title}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => void onUpdateClip(c.id, { title: e.target.value })}
                    className="-mx-1 min-w-0 flex-1 rounded-[4px] bg-transparent px-1 font-semibold text-[var(--text-primary)] focus:bg-[var(--card-bg)] focus:outline-none"
                  />
                  <button
                    type="button"
                    title="Copy Shorts title & description"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopyShorts(c);
                    }}
                    className="rounded-[4px] p-1 text-[var(--text-tertiary)] hover:bg-[var(--control-hover)] hover:text-[var(--accent-primary)]"
                  >
                    {copiedClipId === c.id ? (
                      <Check
                        className="h-3.5 w-3.5"
                        style={{ color: "var(--status-success)" }}
                      />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Delete clip"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDeleteClip(c.id);
                    }}
                    className="rounded-[4px] p-1 text-[var(--text-tertiary)] hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pl-1 text-[11px]">
                  <span className="rounded-[3px] bg-[var(--control-bg)] px-1.5 py-0.5 font-mono tabular-nums text-[var(--text-secondary)]">
                    #{sortBy === "timeline" ? idx + 1 : c.order_index + 1}
                  </span>
                  {viralScore !== null && (
                    <span
                      title="Estimated viral potential score (0-100)"
                      style={
                        viralScore >= 85
                          ? {
                              backgroundColor: "var(--accent-subtle)",
                              color: "var(--accent-primary)",
                              borderColor: "var(--accent-border)",
                            }
                          : viralScore >= 70
                            ? {
                                backgroundColor: "var(--status-success-bg)",
                                color: "var(--status-success)",
                                borderColor: "var(--status-success-border)",
                              }
                            : undefined
                      }
                      className={`inline-flex items-center gap-0.5 rounded-[3px] border px-1.5 py-0.5 font-semibold tabular-nums ${
                        viralScore >= 70
                          ? ""
                          : "border-transparent bg-[var(--control-bg)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <Flame className="h-3 w-3" />
                      Viral {Math.round(viralScore)}
                    </span>
                  )}
                  {c.source !== "manual" && (
                    <span className="rounded-[3px] bg-[var(--control-bg)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--text-tertiary)]">
                      {c.source}
                    </span>
                  )}
                  <span
                    style={{
                      backgroundColor: "var(--status-info-bg)",
                      color: "var(--status-info)",
                    }}
                    className="rounded-[3px] px-1.5 py-0.5"
                  >
                    {layoutBadge}
                  </span>
                  {c.render_status !== "idle" && (
                    <span
                      style={{
                        backgroundColor:
                          c.render_status === "done"
                            ? "var(--status-success-bg)"
                            : c.render_status === "error"
                              ? "var(--status-error-bg)"
                              : "var(--status-warning-bg)",
                        color:
                          c.render_status === "done"
                            ? "var(--status-success)"
                            : c.render_status === "error"
                              ? "var(--status-error)"
                              : "var(--status-warning)",
                      }}
                      className="rounded-[3px] px-1.5 py-0.5 font-semibold"
                    >
                      {c.render_status}
                    </span>
                  )}
                  <span className="ml-auto font-mono tabular-nums text-[var(--text-secondary)]">
                    {fmtDur(c.end_sec - c.start_sec)}
                  </span>
                </div>

                {c.reason && c.reason !== "Manual selection" && (
                  <p className="pl-1 text-[11px] italic leading-snug text-[var(--text-secondary)]">
                    {c.reason}
                  </p>
                )}

                <div className="pl-1">
                  <ClipDescriptionField
                    value={c.description ?? ""}
                    onSave={(nextDesc) => onUpdateClip(c.id, { description: nextDesc })}
                  />
                </div>

                <div
                  className="grid grid-cols-6 items-center gap-1.5 pl-1 text-[11px]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    value={Number(c.start_sec.toFixed(1))}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0 && v < c.end_sec) {
                        void onUpdateClip(c.id, { start_sec: v });
                      }
                    }}
                    className="col-span-2 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-1.5 py-1 font-mono tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    value={Number(c.end_sec.toFixed(1))}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v > c.start_sec) {
                        void onUpdateClip(c.id, { end_sec: v });
                      }
                    }}
                    className="col-span-2 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-1.5 py-1 font-mono tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => onSelectClip(c)}
                    title="Open in Pre-Render Studio"
                    style={{
                      backgroundColor: "var(--accent-subtle)",
                      color: "var(--accent-primary)",
                    }}
                    className="inline-flex items-center justify-center rounded-[4px] py-1 hover:opacity-85"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                  {c.render_status === "done" ? (
                    <a
                      href={api.renderFileUrl(c.id)}
                      download
                      title="Download rendered MP4"
                      style={{
                        backgroundColor: "var(--status-success-bg)",
                        color: "var(--status-success)",
                      }}
                      className="inline-flex items-center justify-center rounded-[4px] py-1 hover:opacity-85"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={
                        enqueueingClipId === c.id ||
                        c.render_status === "queued" ||
                        c.render_status === "rendering"
                      }
                      onClick={() => {
                        if (enqueueingClipId === c.id) return;
                        setEnqueueingClipId(c.id);
                        void onRenderClip(c.id)
                          .catch((e) =>
                            setErr(e instanceof Error ? e.message : "Failed to enqueue render")
                          )
                          .finally(() =>
                            setEnqueueingClipId((cur) => (cur === c.id ? null : cur))
                          );
                      }}
                      title="Render clip MP4"
                      style={{
                        backgroundColor: "var(--status-info-bg)",
                        color: "var(--status-info)",
                      }}
                      className="inline-flex items-center justify-center rounded-[4px] py-1 hover:opacity-85 disabled:opacity-40"
                    >
                      <Film className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
