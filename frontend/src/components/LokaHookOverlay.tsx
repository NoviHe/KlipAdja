import { useEffect, useId, useMemo, useState } from "react";
import type { HookConfig } from "../types/api";
import {
  DEFAULT_GRADIENT_CLASSIC_PARAMS,
  DEFAULT_NOTE_CLASSIC_PARAMS,
  POPPINS_FONT_FAMILY,
  THE_BOLD_FONT_FAMILY,
  hasStickerLabels,
  hexToRgba,
  isStickerHookStyle,
  layoutBoxHook,
  resolveClassicParams,
  resolveComicParams,
  resolvePunchlineParams,
  truncateHookText,
} from "../utils/stickerHook";
import { StickerHookSvg } from "./StickerHookSvg";

let measureCanvas: HTMLCanvasElement | null = null;

function createFontMeasurer(fontFamily: string, fontPx: number, weight: number) {
  if (typeof document === "undefined") {
    return {
      measure: (s: string) => s.length * fontPx * 0.55,
      capHeight: fontPx * 0.7,
    };
  }
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx) {
    return {
      measure: (s: string) => s.length * fontPx * 0.55,
      capHeight: fontPx * 0.7,
    };
  }
  const fontSpec = `${weight} ${fontPx}px "${fontFamily}", sans-serif`;
  const apply = () => {
    ctx.font = fontSpec;
    if ("fontKerning" in ctx) {
      (ctx as CanvasRenderingContext2D & { fontKerning: string }).fontKerning = "none";
    }
  };
  apply();
  const ascent = ctx.measureText("H").actualBoundingBoxAscent;
  return {
    measure: (s: string) => {
      apply();
      return ctx.measureText(s).width;
    },
    capHeight: ascent > 0 ? ascent : fontPx * 0.7,
  };
}

function useFontMeasurer(fontFamily: string, fontPx: number, weight = 700) {
  const fontSpec = `${weight} ${fontPx}px "${fontFamily}"`;
  const [ready, setReady] = useState(() =>
    typeof document === "undefined" || !document.fonts ? true : document.fonts.check(fontSpec)
  );

  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    if (document.fonts.check(fontSpec)) {
      setReady(true);
      return;
    }
    let alive = true;
    document.fonts
      .load(fontSpec)
      .then(() => {
        if (alive) setReady(true);
      })
      .catch(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, [fontSpec]);

  return useMemo(() => createFontMeasurer(fontFamily, fontPx, weight), [fontFamily, fontPx, weight, ready]);
}

function textOutlineShadow(outlinePx: number, outlineColor: string): string {
  if (outlinePx <= 0) return "none";
  const dirs = [
    [0, -outlinePx],
    [0, outlinePx],
    [-outlinePx, 0],
    [outlinePx, 0],
    [-outlinePx, -outlinePx],
    [outlinePx, -outlinePx],
    [-outlinePx, outlinePx],
    [outlinePx, outlinePx],
  ];
  return dirs.map(([dx, dy]) => `${dx}px ${dy}px 0 ${outlineColor}`).join(", ");
}

function ComicHookSvg({
  hook,
  text,
  scale,
  fontSizePx,
}: {
  hook: HookConfig;
  text: string;
  scale: number;
  fontSizePx?: number;
}) {
  const params = resolveComicParams(hook.comic);
  const em = Math.min(200, Math.max(20, fontSizePx ?? hook.font_size ?? 80));
  const { measure, capHeight } = useFontMeasurer(THE_BOLD_FONT_FAMILY, em, 700);
  const layout = layoutBoxHook(
    text,
    {
      em,
      lineHeight: params.line_height,
      wrapWidthFrac: hook.wrap_width_frac ?? 0.72,
      capHeight,
    },
    measure
  );
  if (!layout.lines.length) return null;

  const maxW = Math.max(0, ...layout.widths);
  const pad = params.pad_em * em;
  const box = {
    x: layout.left - pad,
    y: layout.blockTop - pad,
    w: maxW + pad * 2,
    h: layout.blockBottom - layout.blockTop + pad * 2,
  };
  const border = params.border_em * em;
  const shadow = params.shadow_em * em;
  const sinT = Math.abs(Math.sin((params.tilt_deg * Math.PI) / 180));
  const margin = border + shadow + (sinT * (box.w + box.h)) / 2 + 2;
  const vb = {
    x: box.x - margin,
    y: box.y - margin,
    w: box.w + margin * 2,
    h: box.h + margin * 2,
  };
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const textStyle: React.CSSProperties = {
    fontFamily: `"${THE_BOLD_FONT_FAMILY}", sans-serif`,
    fontSize: em,
    fontWeight: 700,
    fontKerning: "none",
    fontVariantLigatures: "none",
    whiteSpace: "pre",
  };
  const multi = layout.lines.length > 1;
  const textCol = hook.text_color || "#111111";

  return (
    <span style={{ display: "flex", justifyContent: "center" }}>
      <svg
        role="img"
        aria-label={text}
        width={vb.w * scale}
        height={vb.h * scale}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        style={{ margin: -margin * scale, flexShrink: 0, overflow: "visible" }}
      >
        <g transform={`rotate(${params.tilt_deg} ${cx} ${cy})`}>
          <rect
            x={box.x + shadow - border}
            y={box.y + shadow - border}
            width={box.w + border * 2}
            height={box.h + border * 2}
            fill={params.shadow_color}
          />
          {border > 0 && (
            <rect
              x={box.x - border}
              y={box.y - border}
              width={box.w + border * 2}
              height={box.h + border * 2}
              fill={params.border_color}
            />
          )}
          <rect x={box.x} y={box.y} width={box.w} height={box.h} fill={params.box_color} />
          {layout.lines.map((line, i) => (
            <text
              key={i}
              x={layout.left + (maxW - layout.widths[i]) / 2}
              y={layout.baselines[i]}
              style={textStyle}
              fill={multi && i + 1 === layout.lines.length ? params.accent_color : textCol}
            >
              {line}
            </text>
          ))}
        </g>
      </svg>
    </span>
  );
}

function PunchlineHookSvg({
  hook,
  text,
  scale,
  fontSizePx,
}: {
  hook: HookConfig;
  text: string;
  scale: number;
  fontSizePx?: number;
}) {
  const uid = useId().replace(/:/g, "");
  const params = resolvePunchlineParams(hook.punchline);
  const em = Math.min(200, Math.max(20, fontSizePx ?? hook.font_size ?? 84));
  const { measure, capHeight } = useFontMeasurer(POPPINS_FONT_FAMILY, em, 700);
  const layout = layoutBoxHook(
    text,
    {
      em,
      lineHeight: params.line_height,
      wrapWidthFrac: hook.wrap_width_frac ?? 0.78,
      capHeight,
    },
    measure
  );
  if (!layout.lines.length) return null;

  const maxW = Math.max(0, ...layout.widths);
  const blur = params.shadow_blur_em * em;
  const offsetY = params.shadow_offset_y_em * em;
  const margin = blur * 3 + Math.abs(offsetY) + 2;
  const barW = params.accent_width_em * em;
  const barX = layout.left - (params.accent_gap_em + params.accent_width_em) * em;
  const barY = layout.blockTop + em * 0.16;
  const barH = Math.max(em * 0.3, layout.blockBottom - layout.blockTop - em * 0.3);
  const vb = {
    x: barX - margin,
    y: layout.blockTop - margin,
    w: maxW + (layout.left - barX) + margin * 2,
    h: layout.blockBottom - layout.blockTop + margin * 2,
  };
  const textStyle: React.CSSProperties = {
    fontFamily: `"${POPPINS_FONT_FAMILY}", sans-serif`,
    fontSize: em,
    fontWeight: 700,
    fontKerning: "none",
    fontVariantLigatures: "none",
    whiteSpace: "pre",
  };
  const textCol = hook.text_color || "#FFFFFF";

  return (
    <span style={{ display: "flex", justifyContent: "center" }}>
      <svg
        role="img"
        aria-label={text}
        width={vb.w * scale}
        height={vb.h * scale}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        style={{ margin: -margin * scale, flexShrink: 0, overflow: "visible" }}
      >
        <defs>
          {blur > 0 && (
            <filter
              id={`${uid}-pblur`}
              filterUnits="userSpaceOnUse"
              x={vb.x}
              y={vb.y - Math.abs(offsetY)}
              width={vb.w}
              height={vb.h + Math.abs(offsetY) * 2}
            >
              <feGaussianBlur stdDeviation={blur} />
            </filter>
          )}
        </defs>
        {params.shadow_opacity > 0 && (
          <g
            opacity={params.shadow_opacity}
            transform={`translate(0 ${offsetY})`}
            filter={blur > 0 ? `url(#${uid}-pblur)` : undefined}
          >
            {layout.lines.map((line, i) => (
              <text
                key={i}
                x={layout.left}
                y={layout.baselines[i]}
                style={textStyle}
                fill={params.shadow_color}
              >
                {line}
              </text>
            ))}
          </g>
        )}
        <rect x={barX} y={barY} width={barW} height={barH} rx={barW / 2} fill={params.accent_color} />
        {layout.lines.map((line, i) => (
          <text
            key={i}
            x={layout.left}
            y={layout.baselines[i]}
            style={textStyle}
            fill={i + 1 === layout.lines.length ? params.accent_color : textCol}
          >
            {line}
          </text>
        ))}
      </svg>
    </span>
  );
}

export function LokaHookBackdrop({ hook }: { hook: HookConfig }) {
  if (hook.style !== "gradient") return null;
  const c = resolveClassicParams(hook.classic, DEFAULT_GRADIENT_CLASSIC_PARAMS);
  const hPct = c.gradient_height_pct * 100;
  if (hPct <= 0 || c.gradient_opacity_max <= 0) return null;
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: `${hPct}%`,
        background: `linear-gradient(to bottom, ${hexToRgba(c.backdrop_color, 0)} 0%, ${hexToRgba(
          c.backdrop_color,
          c.gradient_opacity_max
        )} 100%)`,
        pointerEvents: "none",
      }}
    />
  );
}

export function LokaHookGraphic({
  hook,
  text,
  scale,
  fontSizePx,
}: {
  hook: HookConfig;
  text: string;
  scale: number;
  fontSizePx?: number;
}) {
  if (isStickerHookStyle(hook.style)) {
    return (
      <StickerHookSvg
        text={text}
        kicker={hook.kicker}
        tag={hook.tag}
        showLabels={hasStickerLabels(hook.style)}
        fontSizePx={fontSizePx ?? hook.font_size ?? 96}
        wrapWidthFrac={hook.wrap_width_frac ?? 0.78}
        maxChars={hook.max_chars ?? 60}
        uppercase={hook.uppercase ?? true}
        scale={scale}
        params={hook.sticker}
      />
    );
  }

  const cleanText = truncateHookText(text, hook.uppercase ?? true, hook.max_chars ?? 60);
  if (!cleanText) return null;

  if (hook.style === "comic") {
    return <ComicHookSvg hook={hook} text={cleanText} scale={scale} fontSizePx={fontSizePx} />;
  }
  if (hook.style === "punchline") {
    return <PunchlineHookSvg hook={hook} text={cleanText} scale={scale} fontSizePx={fontSizePx} />;
  }

  const isNote = hook.style === "note";
  const defaults = isNote ? DEFAULT_NOTE_CLASSIC_PARAMS : DEFAULT_GRADIENT_CLASSIC_PARAMS;
  const c = resolveClassicParams(hook.classic, defaults);
  const pad = c.padding_px * scale;
  const radius = c.corner_radius_px * scale;
  const fontPx = (fontSizePx ?? hook.font_size ?? (isNote ? 76 : 84)) * scale;
  const style: React.CSSProperties = {
    fontFamily: `"${THE_BOLD_FONT_FAMILY}", sans-serif`,
    fontWeight: 700,
    fontSize: `${fontPx}px`,
    fontKerning: "none",
    lineHeight: 1.1,
    color: hook.text_color || "#FFFFFF",
    textAlign: "center",
    textShadow: textOutlineShadow(c.outline_px * scale, c.outline_color),
  };

  if (isNote) {
    return (
      <span
        style={{
          ...style,
          display: "inline-block",
          background: hexToRgba(c.backdrop_color, c.backdrop_opacity),
          borderRadius: `${radius}px`,
          padding: `${pad * 0.6}px ${pad}px`,
        }}
      >
        {cleanText}
      </span>
    );
  }

  return <span style={{ ...style, display: "inline-block" }}>{cleanText}</span>;
}
