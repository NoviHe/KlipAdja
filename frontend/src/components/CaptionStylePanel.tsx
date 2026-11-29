import { useState } from "react";
import { BookmarkPlus, CopyCheck, Sparkles, Trash2, Type } from "lucide-react";
import type {
  CaptionConfig,
  CaptionPreset,
  ClassicHookParams,
  ComicHookParams,
  HookConfig,
  PunchlineHookParams,
  StickerHookParams,
} from "../types/api";
import {
  DEFAULT_COMIC_PARAMS,
  DEFAULT_GRADIENT_CLASSIC_PARAMS,
  DEFAULT_NOTE_CLASSIC_PARAMS,
  DEFAULT_PUNCHLINE_PARAMS,
  DEFAULT_STICKER_PARAMS,
  MAX_LABEL_CHARS,
  hasStickerLabels,
  isLokaOverlayHookStyle,
  isStickerHookStyle,
  resolveClassicParams,
  resolveComicParams,
  resolvePunchlineParams,
  resolveStickerParams,
} from "../utils/stickerHook";
import { LokaHookBackdrop, LokaHookGraphic } from "./LokaHookOverlay";
import { LOKA_SUBTITLE_PRESETS } from "../utils/lokaSubtitles";
import { SubtitlePresetPreviewCard } from "./LokaSubtitleOverlay";

interface Props {
  captionConfig: CaptionConfig;
  totalClipCount: number;
  presets: CaptionPreset[];
  onChange: (next: CaptionConfig) => void;
  onApplyToAll: () => Promise<void>;
  onSavePreset: (name: string) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
}

const DEFAULT_HOOK: HookConfig = {
  enabled: false,
  text: "",
  style: "bold_card",
  duration_sec: 3.5,
  y_percent: 18,
  font_size: 52,
  bg_color: "#EF4444",
  text_color: "#FFFFFF",
  kicker: "",
  tag: "",
  start_sec: 0,
  fade_in_sec: 0,
  fade_out_sec: 0.5,
  wrap_width_frac: 0.78,
  max_chars: 60,
  uppercase: true,
  sticker: { ...DEFAULT_STICKER_PARAMS },
  comic: { ...DEFAULT_COMIC_PARAMS },
  punchline: { ...DEFAULT_PUNCHLINE_PARAMS },
  classic: { ...DEFAULT_GRADIENT_CLASSIC_PARAMS },
};

interface HookStyleDef {
  id: string;
  label: string;
  description: string;
  bg: string;
  text: string;
}

const HOOK_STYLES: HookStyleDef[] = [
  { id: "sticker", label: "Sticker", description: "Stiker viral", bg: "#FFBE00", text: "#000000" },
  {
    id: "sticker_label",
    label: "Sticker Label",
    description: "Stiker + pita label",
    bg: "#E3262F",
    text: "#FFF7A0",
  },
  { id: "comic", label: "Comic", description: "Kotak komik", bg: "#FFFFFF", text: "#111111" },
  { id: "punchline", label: "Punchline", description: "Judul tegas", bg: "#18181B", text: "#D9FF38" },
  { id: "gradient", label: "Gradient", description: "Gradasi bawah", bg: "#000000", text: "#FFFFFF" },
  { id: "note", label: "Note", description: "Kartu membulat", bg: "#18181B", text: "#FFFFFF" },
  { id: "bold_card", label: "Bold Card", description: "Kartu solid", bg: "#EF4444", text: "#FFFFFF" },
  { id: "red_pill", label: "Red Pill", description: "Kapsul merah", bg: "#DC2626", text: "#FFFFFF" },
  { id: "yellow_tape", label: "Yellow Tape", description: "Pita kuning", bg: "#FACC15", text: "#09090B" },
  { id: "neon_banner", label: "Neon Banner", description: "Banner neon", bg: "#0EA5E9", text: "#FFFFFF" },
  { id: "minimal_top", label: "Minimal Top", description: "Teks polos", bg: "#18181B", text: "#FFFFFF" },
];

function buildStylePreviewHook(styleId: string): HookConfig {
  const base: HookConfig = {
    enabled: true,
    text: styleId === "punchline" ? "Strategi konten yang bikin viral" : "KENAPA VIRAL?",
    style: styleId,
    duration_sec: 5,
    y_percent: 72,
    font_size: 76,
    bg_color: "#000000",
    text_color: styleId === "comic" ? "#111111" : "#FFFFFF",
    kicker: "CERITA",
    tag: "VIRAL!",
    uppercase: styleId !== "punchline",
    wrap_width_frac: styleId === "comic" ? 0.72 : styleId === "punchline" ? 0.78 : 0.85,
    max_chars: 60,
    sticker: { ...DEFAULT_STICKER_PARAMS },
    comic: { ...DEFAULT_COMIC_PARAMS },
    punchline: { ...DEFAULT_PUNCHLINE_PARAMS },
    classic:
      styleId === "note"
        ? { ...DEFAULT_NOTE_CLASSIC_PARAMS }
        : { ...DEFAULT_GRADIENT_CLASSIC_PARAMS },
  };
  return base;
}

export function CaptionStylePanel({
  captionConfig,
  totalClipCount,
  presets,
  onChange,
  onApplyToAll,
  onSavePreset,
  onDeletePreset,
}: Props) {
  const [tab, setTab] = useState<"subtitles" | "hook">("subtitles");
  const [presetName, setPresetName] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  const classicDefaults =
    captionConfig.hook?.style === "note"
      ? DEFAULT_NOTE_CLASSIC_PARAMS
      : DEFAULT_GRADIENT_CLASSIC_PARAMS;

  const hook: HookConfig = {
    ...DEFAULT_HOOK,
    ...(captionConfig.hook ?? {}),
    sticker: resolveStickerParams(captionConfig.hook?.sticker),
    comic: resolveComicParams(captionConfig.hook?.comic),
    punchline: resolvePunchlineParams(captionConfig.hook?.punchline),
    classic: resolveClassicParams(captionConfig.hook?.classic, classicDefaults),
  };
  const lokaOverlayMode = isLokaOverlayHookStyle(hook.style);
  const stickerMode = isStickerHookStyle(hook.style);
  const labelMode = hasStickerLabels(hook.style);
  const stickerParams = resolveStickerParams(hook.sticker);
  const comicParams = resolveComicParams(hook.comic);
  const punchlineParams = resolvePunchlineParams(hook.punchline);
  const classicParams = resolveClassicParams(hook.classic, classicDefaults);

  const updateHook = (patch: Partial<HookConfig>) => {
    onChange({
      ...captionConfig,
      hook: { ...hook, ...patch },
    });
  };

  const updateSticker = (patch: Partial<StickerHookParams>) => {
    updateHook({
      sticker: { ...stickerParams, ...patch },
    });
  };

  const updateComic = (patch: Partial<ComicHookParams>) => {
    updateHook({
      comic: { ...comicParams, ...patch },
    });
  };

  const updatePunchline = (patch: Partial<PunchlineHookParams>) => {
    updateHook({
      punchline: { ...punchlineParams, ...patch },
    });
  };

  const updateClassic = (patch: Partial<ClassicHookParams>) => {
    updateHook({
      classic: { ...classicParams, ...patch },
    });
  };

  const selectHookStyle = (hs: HookStyleDef) => {
    const wasLoka = isLokaOverlayHookStyle(hook.style);
    if (isStickerHookStyle(hs.id)) {
      const wasSticker = isStickerHookStyle(hook.style);
      const isLabel = hasStickerLabels(hs.id);
      const hasAnyLabel = Boolean((hook.kicker ?? "").trim() || (hook.tag ?? "").trim());
      updateHook({
        enabled: true,
        style: hs.id,
        font_size: wasSticker ? hook.font_size : 96,
        duration_sec: wasSticker ? hook.duration_sec : 5,
        y_percent: wasSticker ? hook.y_percent : 72,
        start_sec: 0,
        fade_in_sec: 0,
        fade_out_sec: 0.5,
        wrap_width_frac: 0.78,
        max_chars: 60,
        uppercase: true,
        text_color: "#FFF36B",
        kicker: isLabel && !hasAnyLabel ? "CERITA" : hook.kicker ?? "",
        tag: isLabel && !hasAnyLabel ? "VIRAL!" : hook.tag ?? "",
        sticker: wasSticker ? stickerParams : { ...DEFAULT_STICKER_PARAMS },
      });
    } else if (hs.id === "comic") {
      updateHook({
        enabled: true,
        style: "comic",
        font_size: 80,
        duration_sec: 5,
        y_percent: 68,
        start_sec: 0,
        fade_in_sec: 0,
        fade_out_sec: 0.5,
        wrap_width_frac: 0.72,
        max_chars: 60,
        uppercase: true,
        text_color: "#111111",
        comic: hook.style === "comic" ? comicParams : { ...DEFAULT_COMIC_PARAMS },
      });
    } else if (hs.id === "punchline") {
      updateHook({
        enabled: true,
        style: "punchline",
        font_size: 84,
        duration_sec: 5,
        y_percent: 66,
        start_sec: 0,
        fade_in_sec: 0,
        fade_out_sec: 0.5,
        wrap_width_frac: 0.78,
        max_chars: 60,
        uppercase: false,
        text_color: "#FFFFFF",
        punchline: hook.style === "punchline" ? punchlineParams : { ...DEFAULT_PUNCHLINE_PARAMS },
      });
    } else if (hs.id === "gradient") {
      updateHook({
        enabled: true,
        style: "gradient",
        font_size: 84,
        duration_sec: 3,
        y_percent: 72,
        start_sec: 0,
        fade_in_sec: 0.2,
        fade_out_sec: 0.3,
        wrap_width_frac: 0.85,
        max_chars: 60,
        uppercase: true,
        text_color: "#FFFFFF",
        bg_color: "#000000",
        classic:
          hook.style === "gradient" ? classicParams : { ...DEFAULT_GRADIENT_CLASSIC_PARAMS },
      });
    } else if (hs.id === "note") {
      updateHook({
        enabled: true,
        style: "note",
        font_size: 76,
        duration_sec: 3,
        y_percent: 72,
        start_sec: 0,
        fade_in_sec: 0.2,
        fade_out_sec: 0.3,
        wrap_width_frac: 0.85,
        max_chars: 60,
        uppercase: true,
        text_color: "#FFFFFF",
        bg_color: "#000000",
        classic: hook.style === "note" ? classicParams : { ...DEFAULT_NOTE_CLASSIC_PARAMS },
      });
    } else {
      updateHook({
        enabled: true,
        style: hs.id,
        bg_color: hs.bg,
        text_color: hs.text,
        font_size: wasLoka ? 52 : hook.font_size,
        duration_sec: wasLoka ? 3.5 : hook.duration_sec,
        y_percent: wasLoka ? 18 : hook.y_percent,
      });
    }
  };

  const handleBulk = async () => {
    await onApplyToAll();
    setStatus(`Applied subtitles & hook to all ${totalClipCount} clips`);
    window.setTimeout(() => setStatus(null), 3000);
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-zinc-950 p-1 border border-zinc-800">
          <button
            type="button"
            onClick={() => setTab("subtitles")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
              tab === "subtitles"
                ? "bg-sky-500 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Type className="h-3.5 w-3.5" />
            Subtitle Styles
          </button>
          <button
            type="button"
            onClick={() => setTab("hook")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
              tab === "hook"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Hook Style {hook.enabled ? "(ON)" : ""}
          </button>
        </div>

        <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={tab === "hook" ? hook.enabled : captionConfig.enabled}
            onChange={(e) =>
              tab === "hook"
                ? updateHook({ enabled: e.target.checked })
                : onChange({ ...captionConfig, enabled: e.target.checked })
            }
            className="accent-amber-500"
          />
          {tab === "hook" ? "Hook Enabled" : "Captions Enabled"}
        </label>
      </div>

      {tab === "subtitles" ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {LOKA_SUBTITLE_PRESETS.map((st) => {
              const selected = (captionConfig.style_preset ?? "tiktok_viral") === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onChange({ ...captionConfig, ...st.patch })}
                  className={`rounded-lg border p-2 text-left transition-colors ${
                    selected
                      ? "border-sky-400 bg-sky-500/10"
                      : "border-zinc-800 bg-zinc-950/70 hover:border-zinc-700"
                  }`}
                >
                  <div className="mb-1.5">
                    <SubtitlePresetPreviewCard preset={st.patch} active={true} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[11px] font-medium text-zinc-200">{st.label}</span>
                    {st.isNew && (
                      <span className="shrink-0 rounded bg-amber-500 px-1 py-[1px] text-[8px] font-bold uppercase tracking-wider text-zinc-950">
                        BARU
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[9.5px] text-zinc-400">{st.description}</div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Reveal Mode</span>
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
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
              >
                <option value="chunk_karaoke">Chunk Karaoke</option>
                <option value="per_word">Per Kata</option>
                <option value="karaoke_sweep">Sapuan Karaoke</option>
                <option value="segment_static">Statis per Segmen</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Animation</span>
              <select
                value={captionConfig.animation_mode ?? "pop"}
                onChange={(e) =>
                  onChange({ ...captionConfig, animation_mode: e.target.value })
                }
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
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
              <span className="text-[11px] text-zinc-400">Font</span>
              <select
                value={captionConfig.font_family}
                onChange={(e) => onChange({ ...captionConfig, font_family: e.target.value })}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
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
              <span className="text-[11px] text-zinc-400">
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
              <span className="text-[11px] text-zinc-400">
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
              <span className="text-[11px] text-zinc-400">Words / Line</span>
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
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">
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
              <span className="text-[11px] text-zinc-400">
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

            <label className="inline-flex items-center gap-1.5 pt-4 text-zinc-300 cursor-pointer">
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

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 items-center">
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Text</span>
              <input
                type="color"
                value={captionConfig.primary_color}
                onChange={(e) => onChange({ ...captionConfig, primary_color: e.target.value })}
                className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Active</span>
              <input
                type="color"
                value={captionConfig.highlight_color}
                onChange={(e) => onChange({ ...captionConfig, highlight_color: e.target.value })}
                className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Outline</span>
              <input
                type="color"
                value={captionConfig.outline_color}
                onChange={(e) => onChange({ ...captionConfig, outline_color: e.target.value })}
                className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Box</span>
              <input
                type="color"
                value={captionConfig.box_color ?? "#EF4444"}
                onChange={(e) => onChange({ ...captionConfig, box_color: e.target.value })}
                className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
              />
            </label>
            <label className="inline-flex items-center gap-1 pt-4 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={captionConfig.uppercase}
                onChange={(e) => onChange({ ...captionConfig, uppercase: e.target.checked })}
                className="accent-amber-500"
              />
              CAPS
            </label>
            <label className="inline-flex items-center gap-1 pt-4 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(captionConfig.italic)}
                onChange={(e) => onChange({ ...captionConfig, italic: e.target.checked })}
                className="accent-amber-500"
              />
              Italic
            </label>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {HOOK_STYLES.map((hs) => {
              const isLoka = isLokaOverlayHookStyle(hs.id);
              const withLabels = hasStickerLabels(hs.id);
              const previewHook = isLoka ? buildStylePreviewHook(hs.id) : null;
              const previewScale =
                hs.id === "sticker_label"
                  ? 0.175
                  : hs.id === "sticker"
                  ? 0.21
                  : hs.id === "comic"
                  ? 0.145
                  : hs.id === "punchline"
                  ? 0.135
                  : 0.155;
              return (
                <button
                  key={hs.id}
                  type="button"
                  onClick={() => selectHookStyle(hs)}
                  className={`rounded-lg border p-2 text-center transition-colors ${
                    hook.style === hs.id
                      ? "border-amber-400 bg-amber-500/10"
                      : "border-zinc-800 bg-zinc-950/70 hover:border-zinc-700"
                  }`}
                >
                  {isLoka && previewHook ? (
                    <div
                      className="relative mb-1.5 flex h-16 w-full items-center justify-center overflow-hidden rounded px-1"
                      style={{
                        background: "linear-gradient(135deg, #2b3545 0%, #3a261e 100%)",
                      }}
                    >
                      <LokaHookBackdrop hook={previewHook} />
                      <div className="relative z-10">
                        <LokaHookGraphic
                          hook={previewHook}
                          text={previewHook.text}
                          scale={previewScale}
                          fontSizePx={80}
                        />
                      </div>
                    </div>
                  ) : (
                    <div
                      className="mb-1.5 flex h-16 items-center justify-center rounded px-1 text-[10px] font-bold"
                      style={{ backgroundColor: hs.bg, color: hs.text }}
                    >
                      HOOK
                    </div>
                  )}
                  <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-zinc-200">
                    <span>{hs.label}</span>
                    {withLabels && (
                      <span className="rounded bg-red-600/90 px-1 py-[1px] text-[8px] font-bold tracking-wider text-white">
                        +PITA
                      </span>
                    )}
                  </div>
                  <div className="text-[9.5px] text-zinc-400">{hs.description}</div>
                </button>
              );
            })}
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-zinc-400">
              Hook Title Text (leave blank to use clip title)
            </span>
            <input
              type="text"
              value={hook.text}
              onChange={(e) => updateHook({ text: e.target.value })}
              placeholder={lokaOverlayMode ? "e.g. KENAPA BISA VIRAL?!" : "e.g. WAIT FOR THIS CLUTCH..."}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
            />
            {hook.text.length > (hook.max_chars ?? 60) && (
              <span className="block text-[10px] text-amber-400">
                Lebih dari {hook.max_chars ?? 60} karakter — sisanya dipotong saat render.
              </span>
            )}
          </label>

          {labelMode && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">Label Atas (Kicker)</span>
                <input
                  type="text"
                  maxLength={MAX_LABEL_CHARS}
                  value={hook.kicker ?? ""}
                  onChange={(e) => updateHook({ kicker: e.target.value })}
                  placeholder="CERITA REZA ARAP"
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">Label Bawah (Tag)</span>
                <input
                  type="text"
                  maxLength={MAX_LABEL_CHARS}
                  value={hook.tag ?? ""}
                  onChange={(e) => updateHook({ tag: e.target.value })}
                  placeholder="YB SAY THANKS!"
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
                />
              </label>
              {!(hook.kicker ?? "").trim() && !(hook.tag ?? "").trim() && (
                <p className="sm:col-span-2 text-[10px] text-zinc-400">
                  Isi salah satu atau kedua pita label (maks {MAX_LABEL_CHARS} huruf), atau biarkan
                  kosong untuk tanpa pita.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-center">
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">
                Duration ({hook.duration_sec.toFixed(1)}s)
              </span>
              <input
                type="range"
                min={1}
                max={10}
                step={0.5}
                value={hook.duration_sec}
                onChange={(e) => updateHook({ duration_sec: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Y Pos ({hook.y_percent}%)</span>
              <input
                type="range"
                min={8}
                max={86}
                value={hook.y_percent}
                onChange={(e) => updateHook({ y_percent: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Size ({hook.font_size}px)</span>
              <input
                type="range"
                min={28}
                max={140}
                value={hook.font_size}
                onChange={(e) => updateHook({ font_size: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </label>
          </div>

          {stickerMode ? (
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 items-center">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Fill Top</span>
                  <input
                    type="color"
                    value={stickerParams.fill_top}
                    onChange={(e) => updateSticker({ fill_top: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Fill Btm</span>
                  <input
                    type="color"
                    value={stickerParams.fill_bottom}
                    onChange={(e) => updateSticker({ fill_bottom: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Inner</span>
                  <input
                    type="color"
                    value={stickerParams.inner_stroke_color}
                    onChange={(e) => updateSticker({ inner_stroke_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Outer</span>
                  <input
                    type="color"
                    value={stickerParams.outer_stroke_color}
                    onChange={(e) => updateSticker({ outer_stroke_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Fade Out ({(hook.fade_out_sec ?? 0.5).toFixed(1)}s)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={hook.fade_out_sec ?? 0.5}
                    onChange={(e) => updateHook({ fade_out_sec: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="inline-flex items-center gap-1 pt-4 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hook.uppercase ?? true}
                    onChange={(e) => updateHook({ uppercase: e.target.checked })}
                    className="accent-amber-500"
                  />
                  CAPS
                </label>
              </div>

              {labelMode && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center border-t border-zinc-800 pt-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-400">Pita BG</span>
                    <input
                      type="color"
                      value={stickerParams.label_fill}
                      onChange={(e) => updateSticker({ label_fill: e.target.value })}
                      className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-400">Pita Text</span>
                    <input
                      type="color"
                      value={stickerParams.label_text_color}
                      onChange={(e) => updateSticker({ label_text_color: e.target.value })}
                      className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-400">
                      Tilt ({stickerParams.label_tilt_deg.toFixed(1)}°)
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={stickerParams.label_tilt_deg}
                      onChange={(e) => updateSticker({ label_tilt_deg: Number(e.target.value) })}
                      className="w-full accent-amber-500"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-400">
                      Robek ({Math.round(stickerParams.label_roughness * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.45}
                      step={0.02}
                      value={stickerParams.label_roughness}
                      onChange={(e) => updateSticker({ label_roughness: Number(e.target.value) })}
                      className="w-full accent-amber-500"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-zinc-400">
                      Label Size ({Math.round(stickerParams.label_scale * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0.35}
                      max={0.85}
                      step={0.02}
                      value={stickerParams.label_scale}
                      onChange={(e) => updateSticker({ label_scale: Number(e.target.value) })}
                      className="w-full accent-amber-500"
                    />
                  </label>
                </div>
              )}
            </div>
          ) : hook.style === "comic" ? (
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 items-center">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Box</span>
                  <input
                    type="color"
                    value={comicParams.box_color}
                    onChange={(e) => updateComic({ box_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Border</span>
                  <input
                    type="color"
                    value={comicParams.border_color}
                    onChange={(e) => updateComic({ border_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Shadow</span>
                  <input
                    type="color"
                    value={comicParams.shadow_color}
                    onChange={(e) => updateComic({ shadow_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Accent</span>
                  <input
                    type="color"
                    value={comicParams.accent_color}
                    onChange={(e) => updateComic({ accent_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Text</span>
                  <input
                    type="color"
                    value={hook.text_color}
                    onChange={(e) => updateHook({ text_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="inline-flex items-center gap-1 pt-4 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hook.uppercase ?? true}
                    onChange={(e) => updateHook({ uppercase: e.target.checked })}
                    className="accent-amber-500"
                  />
                  CAPS
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5 items-center border-t border-zinc-800 pt-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Tilt ({comicParams.tilt_deg.toFixed(1)}°)
                  </span>
                  <input
                    type="range"
                    min={-10}
                    max={10}
                    step={0.5}
                    value={comicParams.tilt_deg}
                    onChange={(e) => updateComic({ tilt_deg: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Fade Out ({(hook.fade_out_sec ?? 0.5).toFixed(1)}s)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={hook.fade_out_sec ?? 0.5}
                    onChange={(e) => updateHook({ fade_out_sec: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
              </div>
            </div>
          ) : hook.style === "punchline" ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">Accent</span>
                <input
                  type="color"
                  value={punchlineParams.accent_color}
                  onChange={(e) => updatePunchline({ accent_color: e.target.value })}
                  className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">Text</span>
                <input
                  type="color"
                  value={hook.text_color}
                  onChange={(e) => updateHook({ text_color: e.target.value })}
                  className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">
                  Shadow ({Math.round(punchlineParams.shadow_opacity * 100)}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={punchlineParams.shadow_opacity}
                  onChange={(e) => updatePunchline({ shadow_opacity: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">
                  Fade Out ({(hook.fade_out_sec ?? 0.5).toFixed(1)}s)
                </span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.1}
                  value={hook.fade_out_sec ?? 0.5}
                  onChange={(e) => updateHook({ fade_out_sec: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="inline-flex items-center gap-1 pt-4 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hook.uppercase ?? false}
                  onChange={(e) => updateHook({ uppercase: e.target.checked })}
                  className="accent-amber-500"
                />
                CAPS
              </label>
            </div>
          ) : hook.style === "gradient" ? (
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 items-center">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Text</span>
                  <input
                    type="color"
                    value={hook.text_color}
                    onChange={(e) => updateHook({ text_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Scrim</span>
                  <input
                    type="color"
                    value={classicParams.backdrop_color}
                    onChange={(e) => updateClassic({ backdrop_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Tinggi ({Math.round(classicParams.gradient_height_pct * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.02}
                    value={classicParams.gradient_height_pct}
                    onChange={(e) => updateClassic({ gradient_height_pct: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Gelap ({Math.round(classicParams.gradient_opacity_max * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={classicParams.gradient_opacity_max}
                    onChange={(e) => updateClassic({ gradient_opacity_max: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Outline ({classicParams.outline_px}px)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={1}
                    value={classicParams.outline_px}
                    onChange={(e) => updateClassic({ outline_px: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="inline-flex items-center gap-1 pt-4 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hook.uppercase ?? true}
                    onChange={(e) => updateHook({ uppercase: e.target.checked })}
                    className="accent-amber-500"
                  />
                  CAPS
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5 border-t border-zinc-800 pt-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Fade In ({(hook.fade_in_sec ?? 0.2).toFixed(1)}s)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={hook.fade_in_sec ?? 0.2}
                    onChange={(e) => updateHook({ fade_in_sec: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Fade Out ({(hook.fade_out_sec ?? 0.3).toFixed(1)}s)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={hook.fade_out_sec ?? 0.3}
                    onChange={(e) => updateHook({ fade_out_sec: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
              </div>
            </div>
          ) : hook.style === "note" ? (
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 items-center">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Text</span>
                  <input
                    type="color"
                    value={hook.text_color}
                    onChange={(e) => updateHook({ text_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">Card BG</span>
                  <input
                    type="color"
                    value={classicParams.backdrop_color}
                    onChange={(e) => updateClassic({ backdrop_color: e.target.value })}
                    className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Opasitas ({Math.round(classicParams.backdrop_opacity * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.04}
                    value={classicParams.backdrop_opacity}
                    onChange={(e) => updateClassic({ backdrop_opacity: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Radius ({classicParams.corner_radius_px}px)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={2}
                    value={classicParams.corner_radius_px}
                    onChange={(e) => updateClassic({ corner_radius_px: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Pad ({classicParams.padding_px}px)
                  </span>
                  <input
                    type="range"
                    min={10}
                    max={80}
                    step={2}
                    value={classicParams.padding_px}
                    onChange={(e) => updateClassic({ padding_px: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="inline-flex items-center gap-1 pt-4 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hook.uppercase ?? true}
                    onChange={(e) => updateHook({ uppercase: e.target.checked })}
                    className="accent-amber-500"
                  />
                  CAPS
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5 border-t border-zinc-800 pt-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Fade In ({(hook.fade_in_sec ?? 0.2).toFixed(1)}s)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={hook.fade_in_sec ?? 0.2}
                    onChange={(e) => updateHook({ fade_in_sec: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-400">
                    Fade Out ({(hook.fade_out_sec ?? 0.3).toFixed(1)}s)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={hook.fade_out_sec ?? 0.3}
                    onChange={(e) => updateHook({ fade_out_sec: Number(e.target.value) })}
                    className="w-full accent-amber-500"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 items-center">
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">Banner BG</span>
                <input
                  type="color"
                  value={hook.bg_color}
                  onChange={(e) => updateHook({ bg_color: e.target.value })}
                  className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-zinc-400">Text</span>
                <input
                  type="color"
                  value={hook.text_color}
                  onChange={(e) => updateHook({ text_color: e.target.value })}
                  className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 p-0.5"
                />
              </label>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={totalClipCount === 0}
            onClick={() => void handleBulk()}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/60 bg-sky-500/15 px-2.5 py-1 font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
          >
            <CopyCheck className="h-3.5 w-3.5" />
            Apply Captions &amp; Hook to All
          </button>
          {status && <span className="text-emerald-400">{status}</span>}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="Caption preset..."
            className="w-28 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
          />
          <button
            type="button"
            disabled={!presetName.trim()}
            onClick={() => {
              const t = presetName.trim();
              if (!t) return;
              void onSavePreset(t).then(() => setPresetName(""));
            }}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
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
                onClick={() => onChange(p.caption_config)}
                className="text-zinc-200 hover:text-sky-300"
              >
                {p.name}
              </button>
              <button
                type="button"
                title="Delete caption preset"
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
