import { useEffect, useId, useMemo, useState } from "react";
import type { StickerHookParams } from "../types/api";
import {
  KICKER_SEED,
  STICKER_FONT_FAMILY,
  TAG_SEED,
  buildTornRibbonPolygon,
  layoutStickerHook,
  resolveStickerParams,
  sanitizeHookLabel,
  truncateHookText,
} from "../utils/stickerHook";

interface Props {
  text: string;
  kicker?: string;
  tag?: string;
  showLabels?: boolean;
  fontSizePx?: number;
  wrapWidthFrac?: number;
  maxChars?: number;
  uppercase?: boolean;
  scale?: number;
  params?: Partial<StickerHookParams>;
}

let measureCanvas: HTMLCanvasElement | null = null;

function createMeasurer(fontPx: number) {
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
  const fontSpec = `400 ${fontPx}px "${STICKER_FONT_FAMILY}", sans-serif`;
  const applyFont = () => {
    ctx.font = fontSpec;
    if ("fontKerning" in ctx) {
      (ctx as CanvasRenderingContext2D & { fontKerning: string }).fontKerning = "none";
    }
  };
  applyFont();
  const ascent = ctx.measureText("H").actualBoundingBoxAscent;
  return {
    measure: (s: string) => {
      applyFont();
      return ctx.measureText(s).width;
    },
    capHeight: ascent > 0 ? ascent : fontPx * 0.7,
  };
}

function useStickerFontReady(fontPx: number) {
  const fontSpec = `400 ${fontPx}px "${STICKER_FONT_FAMILY}"`;
  const [loaded, setLoaded] = useState(() =>
    typeof document === "undefined" || !document.fonts ? true : document.fonts.check(fontSpec)
  );

  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    if (document.fonts.check(fontSpec)) {
      setLoaded(true);
      return;
    }
    let alive = true;
    document.fonts
      .load(fontSpec)
      .then(() => {
        if (alive) setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [fontSpec]);

  return useMemo(() => createMeasurer(fontPx), [fontPx, loaded]);
}

export function StickerHookSvg({
  text,
  kicker,
  tag,
  showLabels = false,
  fontSizePx = 96,
  wrapWidthFrac = 0.78,
  maxChars = 60,
  uppercase = true,
  scale = 1,
  params,
}: Props) {
  const uid = useId().replace(/:/g, "");
  const resolved = resolveStickerParams(params);
  const em = Math.min(200, Math.max(20, fontSizePx));
  const { measure, capHeight } = useStickerFontReady(em);

  const cleanText = truncateHookText(text, uppercase, maxChars);
  const cleanKicker = showLabels ? sanitizeHookLabel(kicker, uppercase) : null;
  const cleanTag = showLabels ? sanitizeHookLabel(tag, uppercase) : null;

  const layout = layoutStickerHook(
    cleanText,
    cleanKicker,
    cleanTag,
    {
      em,
      capHeight,
      wrapWidthFrac: Math.min(1, Math.max(0.4, wrapWidthFrac)),
      params: resolved,
    },
    measure
  );

  const ribbons: Array<{
    box: NonNullable<typeof layout.kicker>;
    seed: number;
    tilt: number;
  }> = [];
  if (layout.kicker) ribbons.push({ box: layout.kicker, seed: KICKER_SEED, tilt: -resolved.label_tilt_deg });
  if (layout.tag) ribbons.push({ box: layout.tag, seed: TAG_SEED, tilt: resolved.label_tilt_deg });

  if (layout.lines.length === 0 && ribbons.length === 0) {
    return null;
  }

  const innerR = resolved.inner_stroke_em * em;
  const outerR = innerR + resolved.outer_stroke_em * em;
  const labelStrokeR = resolved.label_stroke_em * em;
  const blur = resolved.shadow_blur_em * em;
  const offsetY = resolved.shadow_offset_y_em * em;
  const extraRibbonPad = Math.max(0, ...ribbons.map((r) => r.box.h / 2));
  const margin = outerR + blur * 3 + Math.abs(offsetY) + extraRibbonPad + 4;

  const maxW = Math.max(0, ...layout.widths, ...ribbons.map((r) => r.box.w));
  const blockH = layout.blockBottom - layout.blockTop;
  const vb = {
    x: -maxW / 2 - margin,
    y: layout.blockTop - margin,
    w: maxW + margin * 2,
    h: blockH + margin * 2,
  };

  const mainTextStyle: React.CSSProperties = {
    fontFamily: `"${STICKER_FONT_FAMILY}", sans-serif`,
    fontSize: em,
    fontWeight: 400,
    fontKerning: "none",
    fontVariantLigatures: "none",
    whiteSpace: "pre",
  };
  const labelTextStyle: React.CSSProperties = {
    ...mainTextStyle,
    fontSize: em * resolved.label_scale,
  };

  const strokeAttrs = (width: number, color: string) => ({
    fill: color,
    stroke: color,
    strokeWidth: width * 2,
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
  });

  const renderLines = (getProps: (idx: number) => React.SVGProps<SVGTextElement>) =>
    layout.lines.map((line, i) => (
      <text
        key={i}
        x={layout.centerX - layout.widths[i] / 2}
        y={layout.baselines[i]}
        style={mainTextStyle}
        {...getProps(i)}
      >
        {line}
      </text>
    ));

  const renderPolygon = (
    box: NonNullable<typeof layout.kicker>,
    seed: number,
    props: React.SVGProps<SVGPolygonElement>
  ) => (
    <polygon
      points={buildTornRibbonPolygon(
        box.x,
        box.y,
        box.w,
        box.h,
        resolved.label_roughness * box.h,
        seed
      )
        .map(([px, py]) => `${px},${py}`)
        .join(" ")}
      {...props}
    />
  );

  const rotateAttr = (box: NonNullable<typeof layout.kicker>, deg: number) =>
    `rotate(${deg} ${box.x + box.w / 2} ${box.y + box.h / 2})`;

  return (
    <span style={{ display: "flex", justifyContent: "center" }}>
      <svg
        role="img"
        aria-label={[layout.kicker?.text, cleanText, layout.tag?.text].filter(Boolean).join(" · ")}
        width={vb.w * scale}
        height={vb.h * scale}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        style={{ margin: -margin * scale, flexShrink: 0, overflow: "visible" }}
      >
        <defs>
          {blur > 0 && (
            <filter
              id={`${uid}-blur`}
              filterUnits="userSpaceOnUse"
              x={vb.x}
              y={vb.y - Math.abs(offsetY)}
              width={vb.w}
              height={vb.h + Math.abs(offsetY) * 2}
            >
              <feGaussianBlur stdDeviation={blur} />
            </filter>
          )}
          {layout.baselines.map((by, idx) => (
            <linearGradient
              key={idx}
              id={`${uid}-fill-${idx}`}
              gradientUnits="userSpaceOnUse"
              x1={0}
              x2={0}
              y1={by - capHeight}
              y2={by}
            >
              <stop offset={0} stopColor={resolved.fill_top} />
              <stop offset={1} stopColor={resolved.fill_bottom} />
            </linearGradient>
          ))}
        </defs>

        {resolved.shadow_opacity > 0 && (
          <g
            opacity={resolved.shadow_opacity}
            transform={`translate(0 ${offsetY})`}
            filter={blur > 0 ? `url(#${uid}-blur)` : undefined}
          >
            {renderLines(() => strokeAttrs(outerR, resolved.shadow_color))}
            {ribbons.map(({ box, seed, tilt }) => (
              <g key={seed} transform={rotateAttr(box, tilt)}>
                {renderPolygon(box, seed, strokeAttrs(labelStrokeR, resolved.shadow_color))}
              </g>
            ))}
          </g>
        )}

        {outerR > innerR && <g>{renderLines(() => strokeAttrs(outerR, resolved.outer_stroke_color))}</g>}

        {innerR > 0 && <g>{renderLines(() => strokeAttrs(innerR, resolved.inner_stroke_color))}</g>}

        <g>{renderLines((i) => ({ fill: `url(#${uid}-fill-${i})` }))}</g>

        {ribbons.map(({ box, seed, tilt }) => (
          <g key={seed} transform={rotateAttr(box, tilt)}>
            {renderPolygon(box, seed, strokeAttrs(labelStrokeR, resolved.label_stroke_color))}
            {renderPolygon(box, seed, { fill: resolved.label_fill })}
            <text
              x={layout.centerX - box.textWidth / 2}
              y={box.baseline}
              style={labelTextStyle}
              {...strokeAttrs(labelStrokeR, resolved.label_stroke_color)}
            >
              {box.text}
            </text>
            <text
              x={layout.centerX - box.textWidth / 2}
              y={box.baseline}
              style={labelTextStyle}
              fill={resolved.label_text_color}
            >
              {box.text}
            </text>
          </g>
        ))}
      </svg>
    </span>
  );
}
