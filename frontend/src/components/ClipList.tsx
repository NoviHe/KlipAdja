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
      className="w-full resize-none rounded border border-zinc-800 bg-zinc-900/70 px-2 py-1 text-[11px] leading-snug text-zinc-300 placeholder:text-zinc-600 focus:border-amber-500/70 focus:outline-none"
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
    <aside className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 flex flex-col gap-3 h-full">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <InfinityIcon className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Clips ({clips.length})
          </h2>
        </div>
        <button
          type="button"
          disabled={!projectId}
          onClick={() => void handleManual()}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          Add at Playhead
        </button>
      </div>

      <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 space-y-2 text-xs">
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
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200"
          >
            <option value="heuristic">Offline Heuristic / Heatmap</option>
            <option value="ollama">Local Ollama</option>
            <option value="openai_compat">BYOK API</option>
          </select>

          <label className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={unlimited}
              onChange={(e) => setUnlimited(e.target.checked)}
              className="accent-amber-500"
            />
            Unlimited
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
          <label className="space-y-0.5">
            <span className="text-zinc-500">Min (s)</span>
            <input
              type="number"
              min={5}
              max={120}
              value={minSec}
              onChange={(e) => {
                setDurationEdited(true);
                setMinSec(Number(e.target.value));
              }}
              className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-zinc-500">Max (s)</span>
            <input
              type="number"
              min={10}
              max={300}
              value={maxSec}
              onChange={(e) => {
                setDurationEdited(true);
                setMaxSec(Number(e.target.value));
              }}
              className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-zinc-500">Min Viral</span>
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
              className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-zinc-500">Cap</span>
            <input
              type="number"
              min={1}
              disabled={unlimited}
              value={unlimited ? "" : capInput}
              placeholder="∞"
              onChange={(e) => setCapInput(Number(e.target.value))}
              className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200 disabled:opacity-40"
            />
          </label>
        </div>

        <div className="space-y-1.5 rounded-md border border-zinc-800/80 bg-zinc-900/50 p-2 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Preset</span>
            <select
              value={contentPreset}
              onChange={(e) =>
                handlePresetChange(e.target.value as "general" | "gta6_gaming")
              }
              className="flex-1 max-w-[180px] rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
            >
              <option value="general">General / Podcast</option>
              <option value="gta6_gaming">GTA 6 / Gaming (Audio + Chat Spikes)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Layout</span>
            <select
              value={layoutMode}
              onChange={(e) => handleLayoutChange(e.target.value as LayoutMode)}
              className="flex-1 max-w-[180px] rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
            >
              <option value="auto_facetrack">Follow Speaker (9:16)</option>
              <option value="facecam_top">Facecam Top (Split)</option>
              <option value="full_vertical">Full Vertical (9:16)</option>
              <option value="blur_fill">Blur Fill (16:9)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={autoFacetrack}
                onClick={handleToggleFacetrack}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  autoFacetrack
                    ? "border-sky-400/70 bg-sky-500/80"
                    : "border-zinc-700 bg-zinc-800"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    autoFacetrack ? "translate-x-4" : "translate-x-0.5"
                  }`}
                />
              </button>
              <span
                onClick={handleToggleFacetrack}
                className={`cursor-pointer font-medium select-none ${
                  autoFacetrack ? "text-sky-300" : "text-zinc-400"
                }`}
              >
                AI Face-Tracking {autoFacetrack ? "ON" : "OFF"}
              </span>
            </div>

            {autoFacetrack && layoutMode === "auto_facetrack" && (
              <select
                value={switchMode}
                onChange={(e) => setSwitchMode(e.target.value as "smooth" | "cut")}
                className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-200"
              >
                <option value="smooth">Smooth Pan</option>
                <option value="cut">Cut Camera</option>
              </select>
            )}
          </div>

          <p className="text-[10px] text-zinc-500">
            {autoFacetrack && layoutMode === "auto_facetrack"
              ? "Auto-tracks active speaker via YuNet AI"
              : autoFacetrack && layoutMode === "facecam_top"
                ? "Auto-detects webcam crop via YuNet AI"
                : "AI Face-Tracking off (faster discovery)"}
          </p>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer pt-0.5">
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
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {discovering || startingDiscover ? "Finding Clips..." : "Find Unlimited Highlights"}
        </button>
      </div>

      {clips.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-zinc-400 px-0.5">
          <span>{selectedClipIds.length} selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSortBy((s) => (s === "timeline" ? "viral" : "timeline"))}
              title="Toggle clip sort order"
              className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700"
            >
              <ArrowUpDown className="h-3 w-3" />
              {sortBy === "viral" ? "Viral" : "Time"}
            </button>
            <button type="button" onClick={onSelectAllClips} className="hover:text-zinc-200">
              Select all
            </button>
            <button type="button" onClick={onClearClipSelection} className="hover:text-zinc-200">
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
              className="inline-flex items-center gap-1 rounded border border-red-500/50 bg-red-500/15 px-1.5 py-0.5 font-medium text-red-300 hover:bg-red-500/25 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              {selectedClipIds.length === 0 || selectedClipIds.length === clips.length
                ? `Delete All (${clips.length})`
                : `Delete Selected (${selectedClipIds.length})`}
            </button>
          </div>
        </div>
      )}

      {err && <p className="text-xs text-red-400">{err}</p>}

      <div className="flex-1 overflow-y-auto space-y-2 pr-1 max-h-[560px]">
        {clips.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-500">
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
            const viralBadgeClass =
              viralScore !== null && viralScore >= 85
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                : viralScore !== null && viralScore >= 70
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-zinc-800 text-zinc-300";

            return (
              <div
                key={c.id}
                onClick={() => onSelectClip(c)}
                className={`rounded-lg border p-2.5 text-xs space-y-2 cursor-pointer transition-colors ${
                  active
                    ? "border-amber-500/80 bg-amber-500/10"
                    : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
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
                    className="min-w-0 flex-1 bg-transparent font-semibold text-zinc-100 focus:bg-zinc-900 focus:outline-none rounded px-1 -mx-1"
                  />
                  <button
                    type="button"
                    title="Copy Shorts title & description"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopyShorts(c);
                    }}
                    className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-amber-300"
                  >
                    {copiedClipId === c.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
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
                    className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-zinc-300">
                    #{sortBy === "timeline" ? idx + 1 : c.order_index + 1}
                  </span>
                  {viralScore !== null && (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-semibold ${viralBadgeClass}`}
                      title="Estimated viral potential score (0-100)"
                    >
                      <Flame className="h-3 w-3" />
                      Viral {Math.round(viralScore)}
                    </span>
                  )}
                  {c.source !== "manual" && (
                    <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                      {c.source}
                    </span>
                  )}
                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                    {layoutBadge}
                  </span>
                  {c.render_status !== "idle" && (
                    <span
                      className={`rounded px-1.5 py-0.5 font-semibold ${
                        c.render_status === "done"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : c.render_status === "error"
                            ? "bg-red-500/20 text-red-300"
                            : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {c.render_status}
                    </span>
                  )}
                  <span className="ml-auto font-mono text-zinc-400">
                    {fmtDur(c.end_sec - c.start_sec)}
                  </span>
                </div>

                {c.reason && c.reason !== "Manual selection" && (
                  <p className="text-[11px] text-zinc-400 italic leading-snug">
                    {c.reason}
                  </p>
                )}

                <ClipDescriptionField
                  value={c.description ?? ""}
                  onSave={(nextDesc) => onUpdateClip(c.id, { description: nextDesc })}
                />

                <div
                  className="grid grid-cols-6 gap-1.5 items-center text-[11px]"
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
                    className="col-span-2 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 font-mono text-zinc-200"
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
                    className="col-span-2 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 font-mono text-zinc-200"
                  />
                  <button
                    type="button"
                    onClick={() => onSelectClip(c)}
                    title="Open in Pre-Render Studio"
                    className="inline-flex items-center justify-center rounded bg-amber-500/20 py-1 text-amber-300 hover:bg-amber-500/30"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                  {c.render_status === "done" ? (
                    <a
                      href={api.renderFileUrl(c.id)}
                      download
                      title="Download rendered MP4"
                      className="inline-flex items-center justify-center rounded bg-emerald-500/20 py-1 text-emerald-300 hover:bg-emerald-500/30"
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
                      className="inline-flex items-center justify-center rounded bg-sky-500/20 py-1 text-sky-300 hover:bg-sky-500/30 disabled:opacity-40"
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
