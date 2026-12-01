import { Sparkles } from "lucide-react";
import type {
  CaptionConfig,
  CaptionPreset,
  ClassicHookParams,
  ComicHookParams,
  HookConfig,
  PunchlineHookParams,
  StickerHookParams,
} from "../../types/api";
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
} from "../../utils/stickerHook";
import { LokaHookBackdrop, LokaHookGraphic } from "../LokaHookOverlay";
import { Expander, InfoBar, ToggleSwitch } from "../ui";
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
  return {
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
}

export function HookInspectorTab({
  captionConfig,
  totalClipCount,
  presets,
  onChange,
  onApplyToAll,
  onSavePreset,
  onDeletePreset,
}: Props) {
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
    updateHook({ sticker: { ...stickerParams, ...patch } });
  };

  const updateComic = (patch: Partial<ComicHookParams>) => {
    updateHook({ comic: { ...comicParams, ...patch } });
  };

  const updatePunchline = (patch: Partial<PunchlineHookParams>) => {
    updateHook({ punchline: { ...punchlineParams, ...patch } });
  };

  const updateClassic = (patch: Partial<ClassicHookParams>) => {
    updateHook({ classic: { ...classicParams, ...patch } });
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

  return (
    <div className="space-y-3 rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[var(--text-primary)]">
          <Sparkles className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
          <span>Hook Style {hook.enabled ? "(ON)" : ""}</span>
        </div>

        <ToggleSwitch
          checked={hook.enabled}
          onChange={(checked) => updateHook({ enabled: checked })}
          label="Hook Enabled"
        />
      </div>

      {/* 11 Hook Style Grid */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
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
          const selected = hook.style === hs.id;

          return (
            <button
              key={hs.id}
              type="button"
              onClick={() => selectHookStyle(hs)}
              style={
                selected
                  ? {
                      borderColor: "var(--accent-primary)",
                      backgroundColor: "var(--accent-subtle)",
                    }
                  : undefined
              }
              className={`rounded-[6px] border p-2 text-center transition-colors duration-150 ${
                selected
                  ? ""
                  : "border-[var(--stroke-default)] bg-[var(--layer-default)] hover:border-[var(--stroke-strong)]"
              }`}
            >
              {isLoka && previewHook ? (
                <div
                  className="relative mb-1.5 flex h-16 w-full items-center justify-center overflow-hidden rounded-[4px] px-1"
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
                  className="mb-1.5 flex h-16 items-center justify-center rounded-[4px] px-1 text-[10px] font-bold"
                  style={{ backgroundColor: hs.bg, color: hs.text }}
                >
                  HOOK
                </div>
              )}
              <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-[var(--text-primary)]">
                <span>{hs.label}</span>
                {withLabels && (
                  <span className="rounded-[3px] bg-red-600/90 px-1 py-[1px] text-[8px] font-bold tracking-wider text-white">
                    +PITA
                  </span>
                )}
              </div>
              <div className="text-[9.5px] text-[var(--text-secondary)]">
                {hs.description}
              </div>
            </button>
          );
        })}
      </div>

      {/* Hook Title Text */}
      <div className="space-y-1.5">
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--text-secondary)]">
            Hook Title Text (leave blank to use clip title)
          </span>
          <input
            type="text"
            value={hook.text}
            onChange={(e) => updateHook({ text: e.target.value })}
            placeholder={
              lokaOverlayMode ? "e.g. KENAPA BISA VIRAL?!" : "e.g. WAIT FOR THIS CLUTCH..."
            }
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </label>
        {hook.text.length > (hook.max_chars ?? 60) && (
          <InfoBar severity="warning">
            Lebih dari {hook.max_chars ?? 60} karakter — sisanya dipotong saat render.
          </InfoBar>
        )}
      </div>

      {/* Pita Labels */}
      {labelMode && (
        <div className="grid grid-cols-1 gap-2.5 rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] p-2.5 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">
              Label Atas (Kicker)
            </span>
            <input
              type="text"
              maxLength={MAX_LABEL_CHARS}
              value={hook.kicker ?? ""}
              onChange={(e) => updateHook({ kicker: e.target.value })}
              placeholder="CERITA REZA ARAP"
              className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-2.5 py-1 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">
              Label Bawah (Tag)
            </span>
            <input
              type="text"
              maxLength={MAX_LABEL_CHARS}
              value={hook.tag ?? ""}
              onChange={(e) => updateHook({ tag: e.target.value })}
              placeholder="YB SAY THANKS!"
              className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-2.5 py-1 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </label>
          {!(hook.kicker ?? "").trim() && !(hook.tag ?? "").trim() && (
            <p className="text-[10px] text-[var(--text-tertiary)] sm:col-span-2">
              Isi salah satu atau kedua pita label (maks {MAX_LABEL_CHARS} huruf), atau biarkan
              kosong untuk tanpa pita.
            </p>
          )}
        </div>
      )}

      {/* Timing & Placement */}
      <div className="grid grid-cols-2 items-center gap-2.5 sm:grid-cols-3">
        <label className="space-y-1">
          <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
          <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
            Y Pos ({hook.y_percent}%)
          </span>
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
          <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
            Size ({hook.font_size}px)
          </span>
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

      {/* Per-Style Parameters */}
      <Expander title="Style Parameters" defaultOpen={true}>
        {stickerMode ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 items-center gap-2 sm:grid-cols-6">
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Fill Top</span>
                <input
                  type="color"
                  value={stickerParams.fill_top}
                  onChange={(e) => updateSticker({ fill_top: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Fill Btm</span>
                <input
                  type="color"
                  value={stickerParams.fill_bottom}
                  onChange={(e) => updateSticker({ fill_bottom: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Inner</span>
                <input
                  type="color"
                  value={stickerParams.inner_stroke_color}
                  onChange={(e) => updateSticker({ inner_stroke_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Outer</span>
                <input
                  type="color"
                  value={stickerParams.outer_stroke_color}
                  onChange={(e) => updateSticker({ outer_stroke_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
              <label className="inline-flex cursor-pointer items-center gap-1 pt-4 text-[var(--text-primary)]">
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
              <div className="grid grid-cols-2 items-center gap-2 border-t border-[var(--stroke-divider)] pt-2 sm:grid-cols-5">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">Pita BG</span>
                  <input
                    type="color"
                    value={stickerParams.label_fill}
                    onChange={(e) => updateSticker({ label_fill: e.target.value })}
                    className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">Pita Text</span>
                  <input
                    type="color"
                    value={stickerParams.label_text_color}
                    onChange={(e) => updateSticker({ label_text_color: e.target.value })}
                    className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
                  <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
                  <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 items-center gap-2 sm:grid-cols-6">
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Box</span>
                <input
                  type="color"
                  value={comicParams.box_color}
                  onChange={(e) => updateComic({ box_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Border</span>
                <input
                  type="color"
                  value={comicParams.border_color}
                  onChange={(e) => updateComic({ border_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Shadow</span>
                <input
                  type="color"
                  value={comicParams.shadow_color}
                  onChange={(e) => updateComic({ shadow_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Accent</span>
                <input
                  type="color"
                  value={comicParams.accent_color}
                  onChange={(e) => updateComic({ accent_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Text</span>
                <input
                  type="color"
                  value={hook.text_color}
                  onChange={(e) => updateHook({ text_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1 pt-4 text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={hook.uppercase ?? true}
                  onChange={(e) => updateHook({ uppercase: e.target.checked })}
                  className="accent-amber-500"
                />
                CAPS
              </label>
            </div>
            <div className="grid grid-cols-2 items-center gap-2.5 border-t border-[var(--stroke-divider)] pt-2">
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
          <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-5">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Accent</span>
              <input
                type="color"
                value={punchlineParams.accent_color}
                onChange={(e) => updatePunchline({ accent_color: e.target.value })}
                className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Text</span>
              <input
                type="color"
                value={hook.text_color}
                onChange={(e) => updateHook({ text_color: e.target.value })}
                className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
              <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
            <label className="inline-flex cursor-pointer items-center gap-1 pt-4 text-[var(--text-primary)]">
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
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 items-center gap-2 sm:grid-cols-6">
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Text</span>
                <input
                  type="color"
                  value={hook.text_color}
                  onChange={(e) => updateHook({ text_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Scrim</span>
                <input
                  type="color"
                  value={classicParams.backdrop_color}
                  onChange={(e) => updateClassic({ backdrop_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                  Tinggi ({Math.round(classicParams.gradient_height_pct * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={0.9}
                  step={0.02}
                  value={classicParams.gradient_height_pct}
                  onChange={(e) =>
                    updateClassic({ gradient_height_pct: Number(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                  Gelap ({Math.round(classicParams.gradient_opacity_max * 100)}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={classicParams.gradient_opacity_max}
                  onChange={(e) =>
                    updateClassic({ gradient_opacity_max: Number(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
              <label className="inline-flex cursor-pointer items-center gap-1 pt-4 text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={hook.uppercase ?? true}
                  onChange={(e) => updateHook({ uppercase: e.target.checked })}
                  className="accent-amber-500"
                />
                CAPS
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5 border-t border-[var(--stroke-divider)] pt-2">
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 items-center gap-2 sm:grid-cols-6">
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Text</span>
                <input
                  type="color"
                  value={hook.text_color}
                  onChange={(e) => updateHook({ text_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Card BG</span>
                <input
                  type="color"
                  value={classicParams.backdrop_color}
                  onChange={(e) => updateClassic({ backdrop_color: e.target.value })}
                  className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                  Opasitas ({Math.round(classicParams.backdrop_opacity * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.04}
                  value={classicParams.backdrop_opacity}
                  onChange={(e) =>
                    updateClassic({ backdrop_opacity: Number(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                  Radius ({classicParams.corner_radius_px}px)
                </span>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={2}
                  value={classicParams.corner_radius_px}
                  onChange={(e) =>
                    updateClassic({ corner_radius_px: Number(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
              <label className="inline-flex cursor-pointer items-center gap-1 pt-4 text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={hook.uppercase ?? true}
                  onChange={(e) => updateHook({ uppercase: e.target.checked })}
                  className="accent-amber-500"
                />
                CAPS
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5 border-t border-[var(--stroke-divider)] pt-2">
              <label className="space-y-1">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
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
          <div className="grid grid-cols-2 items-center gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Banner BG</span>
              <input
                type="color"
                value={hook.bg_color}
                onChange={(e) => updateHook({ bg_color: e.target.value })}
                className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Text</span>
              <input
                type="color"
                value={hook.text_color}
                onChange={(e) => updateHook({ text_color: e.target.value })}
                className="h-7 w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] p-0.5"
              />
            </label>
          </div>
        )}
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
