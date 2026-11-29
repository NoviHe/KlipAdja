use crate::models::{
    ClassicHookParams, ComicHookParams, HookConfig, PunchlineHookParams, StickerHookParams,
};
use std::path::Path;
use tiny_skia::{
    BlendMode, Color, FillRule, GradientStop, LineCap, LineJoin, LinearGradient, Paint, Path as SkiaPath,
    PathBuilder, Pixmap, PixmapPaint, Point, Rect, SpreadMode, Stroke, Transform,
};
use ttf_parser::{Face, OutlineBuilder};

const LILITA_ONE_TTF: &[u8] = include_bytes!("../assets/fonts/LilitaOne-Regular.ttf");
const THE_BOLD_FONT_TTF: &[u8] = include_bytes!("../assets/fonts/theboldfont.ttf");
const POPPINS_BOLD_TTF: &[u8] = include_bytes!("../assets/fonts/Poppins-Bold.ttf");

pub const MAX_LABEL_CHARS: usize = 26;
const KICKER_SEED: u32 = 1;
const TAG_SEED: u32 = 2;

#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedStickerParams {
    pub fill_top: (u8, u8, u8),
    pub fill_bottom: (u8, u8, u8),
    pub inner_stroke_color: (u8, u8, u8),
    pub inner_stroke_em: f32,
    pub outer_stroke_color: (u8, u8, u8),
    pub outer_stroke_em: f32,
    pub shadow_color: (u8, u8, u8),
    pub shadow_opacity: f32,
    pub shadow_blur_em: f32,
    pub shadow_offset_y_em: f32,
    pub line_height: f32,
    pub label_fill: (u8, u8, u8),
    pub label_text_color: (u8, u8, u8),
    pub label_stroke_color: (u8, u8, u8),
    pub label_stroke_em: f32,
    pub label_scale: f32,
    pub label_pad_x_em: f32,
    pub label_pad_y_em: f32,
    pub label_gap_em: f32,
    pub label_tilt_deg: f32,
    pub label_roughness: f32,
}

pub fn parse_hex_color(hex: &str, fallback: &str) -> (u8, u8, u8) {
    fn decode(raw: &str) -> Option<(u8, u8, u8)> {
        let clean = raw.trim().strip_prefix('#').unwrap_or(raw.trim());
        if clean.len() != 6 || !clean.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        let r = u8::from_str_radix(&clean[0..2], 16).ok()?;
        let g = u8::from_str_radix(&clean[2..4], 16).ok()?;
        let b = u8::from_str_radix(&clean[4..6], 16).ok()?;
        Some((r, g, b))
    }
    decode(hex)
        .or_else(|| decode(fallback))
        .unwrap_or((255, 255, 255))
}

fn clamp_f32(v: f64, lo: f32, hi: f32, fallback: f32) -> f32 {
    if v.is_finite() {
        (v as f32).clamp(lo, hi)
    } else {
        fallback
    }
}

pub fn resolve_sticker_params(p: &StickerHookParams) -> ResolvedStickerParams {
    ResolvedStickerParams {
        fill_top: parse_hex_color(&p.fill_top, "#FFF7A0"),
        fill_bottom: parse_hex_color(&p.fill_bottom, "#FFBE00"),
        inner_stroke_color: parse_hex_color(&p.inner_stroke_color, "#000000"),
        inner_stroke_em: clamp_f32(p.inner_stroke_em, 0.0, 0.4, 0.10),
        outer_stroke_color: parse_hex_color(&p.outer_stroke_color, "#FFFFFF"),
        outer_stroke_em: clamp_f32(p.outer_stroke_em, 0.0, 0.4, 0.09),
        shadow_color: parse_hex_color(&p.shadow_color, "#000000"),
        shadow_opacity: clamp_f32(p.shadow_opacity, 0.0, 1.0, 0.60),
        shadow_blur_em: clamp_f32(p.shadow_blur_em, 0.0, 0.5, 0.08),
        shadow_offset_y_em: clamp_f32(p.shadow_offset_y_em, -0.5, 0.5, 0.08),
        line_height: clamp_f32(p.line_height, 0.7, 2.0, 1.05),
        label_fill: parse_hex_color(&p.label_fill, "#E3262F"),
        label_text_color: parse_hex_color(&p.label_text_color, "#FFFFFF"),
        label_stroke_color: parse_hex_color(&p.label_stroke_color, "#000000"),
        label_stroke_em: clamp_f32(p.label_stroke_em, 0.0, 0.2, 0.035),
        label_scale: clamp_f32(p.label_scale, 0.2, 1.0, 0.58),
        label_pad_x_em: clamp_f32(p.label_pad_x_em, 0.0, 0.5, 0.16),
        label_pad_y_em: clamp_f32(p.label_pad_y_em, 0.0, 0.5, 0.10),
        label_gap_em: clamp_f32(p.label_gap_em, -0.3, 0.5, -0.03),
        label_tilt_deg: clamp_f32(p.label_tilt_deg, -15.0, 15.0, 2.5),
        label_roughness: clamp_f32(p.label_roughness, 0.0, 0.5, 0.18),
    }
}

/// Truncates hook title at a word boundary when exceeding `max_chars` Unicode scalar values.
pub fn truncate_hook_text(raw: &str, uppercase: bool, max_chars: usize) -> String {
    let trimmed = raw.trim();
    let cased = if uppercase {
        trimmed.to_uppercase()
    } else {
        trimmed.to_string()
    };
    let limit = max_chars.clamp(10, 120);
    let chars: Vec<char> = cased.chars().collect();
    if chars.len() <= limit {
        return cased;
    }
    let prefix: String = chars[..limit].iter().collect();
    match prefix.rfind(' ') {
        Some(pos) if pos > 0 => prefix[..pos].to_string(),
        _ => prefix,
    }
}

/// Normalizes a ribbon label (`kicker` / `tag`), capping at 26 characters.
pub fn sanitize_label(raw: &str, uppercase: bool) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let cased = if uppercase {
        trimmed.to_uppercase()
    } else {
        trimmed.to_string()
    };
    let truncated: String = cased.chars().take(MAX_LABEL_CHARS).collect();
    let final_str = truncated.trim().to_string();
    if final_str.is_empty() {
        None
    } else {
        Some(final_str)
    }
}

/// Deterministic 32-bit hash PRNG matching Loka Clip's `V_(seed, idx)`.
pub fn sticker_prng(seed: u32, idx: u32) -> f64 {
    let mut n = seed.wrapping_mul(2654435761).wrapping_add(idx);
    n ^= n >> 16;
    n = n.wrapping_mul(2146121005);
    n ^= n >> 15;
    n = n.wrapping_mul(2221713035);
    n ^= n >> 16;
    (n as f64) / 4294967296.0
}

/// Builds a closed torn-edge ribbon polygon matching Loka Clip's `$_(x, y, w, h, amp, seed)`.
pub fn build_torn_ribbon_polygon(
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    amp: f32,
    seed: u32,
) -> Vec<(f32, f32)> {
    let jitter = |idx: u32| -> f32 { ((sticker_prng(seed, idx) - 0.5) * (amp as f64)) as f32 };
    let l = ((w / (h * 0.5).max(1.0)).round() as u32).max(2);
    let c: u32 = 3;
    let mut pts = Vec::with_capacity(((l + c) * 2) as usize);

    for u in 0..l {
        pts.push((x + w * (u as f32) / (l as f32), y + jitter(u)));
    }
    for u in 0..c {
        pts.push((x + w + jitter(100 + u), y + h * (u as f32) / (c as f32)));
    }
    for u in 0..l {
        pts.push((
            x + w - w * (u as f32) / (l as f32),
            y + h + jitter(200 + u),
        ));
    }
    for u in 0..c {
        pts.push((x + jitter(300 + u), y + h - h * (u as f32) / (c as f32)));
    }
    pts
}

/// Greedy word wrap matching Loka Clip's `qf(text, maxWidth, measure)`.
pub fn wrap_lines<F: Fn(&str) -> f32>(text: &str, max_width: f32, measure: F) -> Vec<String> {
    let mut lines = Vec::new();
    let mut current = String::new();
    let mut current_w = 0.0_f32;
    for word in text.split_whitespace() {
        let token = if current.is_empty() {
            word.to_string()
        } else {
            format!(" {word}")
        };
        let token_w = measure(&token);
        if !current.is_empty() && current_w + token_w > max_width {
            lines.push(current);
            current = word.to_string();
            current_w = measure(word);
        } else {
            current.push_str(&token);
            current_w += token_w;
        }
    }
    if !current.is_empty() {
        lines.push(current);
    }
    lines
}

struct OutlinePathAdapter<'a> {
    pb: &'a mut PathBuilder,
    pen_x: f32,
    baseline_y: f32,
    scale: f32,
}

impl<'a> OutlineBuilder for OutlinePathAdapter<'a> {
    fn move_to(&mut self, x: f32, y: f32) {
        self.pb
            .move_to(self.pen_x + x * self.scale, self.baseline_y - y * self.scale);
    }

    fn line_to(&mut self, x: f32, y: f32) {
        self.pb
            .line_to(self.pen_x + x * self.scale, self.baseline_y - y * self.scale);
    }

    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        self.pb.quad_to(
            self.pen_x + x1 * self.scale,
            self.baseline_y - y1 * self.scale,
            self.pen_x + x * self.scale,
            self.baseline_y - y * self.scale,
        );
    }

    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        self.pb.cubic_to(
            self.pen_x + x1 * self.scale,
            self.baseline_y - y1 * self.scale,
            self.pen_x + x2 * self.scale,
            self.baseline_y - y2 * self.scale,
            self.pen_x + x * self.scale,
            self.baseline_y - y * self.scale,
        );
    }

    fn close(&mut self) {
        self.pb.close();
    }
}

fn measure_text_width(face: &Face<'_>, font_px: f32, text: &str) -> f32 {
    let upem = face.units_per_em().max(1) as f32;
    let scale = font_px / upem;
    let mut w = 0.0_f32;
    for ch in text.chars() {
        if let Some(gid) = face.glyph_index(ch) {
            if let Some(adv) = face.glyph_hor_advance(gid) {
                w += (adv as f32) * scale;
            }
        }
    }
    w
}

fn measure_cap_height(face: &Face<'_>, font_px: f32) -> f32 {
    let upem = face.units_per_em().max(1) as f32;
    let scale = font_px / upem;
    if let Some(gid) = face.glyph_index('H') {
        if let Some(bbox) = face.glyph_bounding_box(gid) {
            let h = (bbox.y_max as f32) * scale;
            if h > 0.0 {
                return h;
            }
        }
    }
    if let Some(ch) = face.capital_height() {
        let h = (ch as f32) * scale;
        if h > 0.0 {
            return h;
        }
    }
    font_px * 0.70
}

fn build_text_path(
    face: &Face<'_>,
    font_px: f32,
    start_x: f32,
    baseline_y: f32,
    text: &str,
) -> Option<SkiaPath> {
    let upem = face.units_per_em().max(1) as f32;
    let scale = font_px / upem;
    let mut pb = PathBuilder::new();
    let mut pen_x = start_x;
    for ch in text.chars() {
        if let Some(gid) = face.glyph_index(ch) {
            let mut adapter = OutlinePathAdapter {
                pb: &mut pb,
                pen_x,
                baseline_y,
                scale,
            };
            let _ = face.outline_glyph(gid, &mut adapter);
            if let Some(adv) = face.glyph_hor_advance(gid) {
                pen_x += (adv as f32) * scale;
            }
        }
    }
    pb.finish()
}

fn build_polygon_path(pts: &[(f32, f32)]) -> Option<SkiaPath> {
    let first = pts.first()?;
    let mut pb = PathBuilder::new();
    pb.move_to(first.0, first.1);
    for &(px, py) in &pts[1..] {
        pb.line_to(px, py);
    }
    pb.close();
    pb.finish()
}

fn solid_paint((r, g, b): (u8, u8, u8), alpha: u8) -> Paint<'static> {
    let mut p = Paint::default();
    p.set_color_rgba8(r, g, b, alpha);
    p.anti_alias = true;
    p
}

fn round_stroke(width: f32) -> Stroke {
    Stroke {
        width,
        miter_limit: 4.0,
        line_cap: LineCap::Round,
        line_join: LineJoin::Round,
        dash: None,
    }
}

fn fill_and_stroke(
    pixmap: &mut Pixmap,
    path: &SkiaPath,
    color: (u8, u8, u8),
    stroke_width: f32,
    transform: Transform,
) {
    let paint = solid_paint(color, 255);
    pixmap.fill_path(path, &paint, FillRule::Winding, transform, None);
    if stroke_width > 0.0 {
        let stroke = round_stroke(stroke_width);
        pixmap.stroke_path(path, &paint, &stroke, transform, None);
    }
}

/// Separable 2-pass Gaussian blur on premultiplied RGBA bytes within a dirty rectangle.
fn gaussian_blur_premultiplied(
    pixmap: &mut Pixmap,
    sigma: f32,
    dirty_x0: i32,
    dirty_y0: i32,
    dirty_x1: i32,
    dirty_y1: i32,
) {
    if sigma <= 0.25 {
        return;
    }
    let radius = (sigma * 3.0).ceil().clamp(1.0, 64.0) as i32;
    let w = pixmap.width() as i32;
    let h = pixmap.height() as i32;
    let x0 = (dirty_x0 - radius).clamp(0, w);
    let y0 = (dirty_y0 - radius).clamp(0, h);
    let x1 = (dirty_x1 + radius).clamp(0, w);
    let y1 = (dirty_y1 + radius).clamp(0, h);
    if x1 <= x0 || y1 <= y0 {
        return;
    }

    let k_len = (radius * 2 + 1) as usize;
    let mut kernel = vec![0.0_f32; k_len];
    let two_sigma_sq = 2.0 * sigma * sigma;
    let mut sum = 0.0_f32;
    for i in -radius..=radius {
        let val = (-((i * i) as f32) / two_sigma_sq).exp();
        kernel[(i + radius) as usize] = val;
        sum += val;
    }
    for v in &mut kernel {
        *v /= sum;
    }

    let rw = (x1 - x0) as usize;
    let rh = (y1 - y0) as usize;
    let stride = pixmap.width() as usize;
    let data = pixmap.data_mut();
    let mut tmp = vec![[0.0_f32; 4]; rw * rh];

    // Horizontal pass
    for row in 0..rh {
        let py = (y0 as usize) + row;
        for col in 0..rw {
            let px = (x0 as usize) + col;
            let mut acc = [0.0_f32; 4];
            for (ki, &kw) in kernel.iter().enumerate() {
                let sx = (px as i32) + (ki as i32) - radius;
                if sx >= 0 && sx < w {
                    let off = (py * stride + (sx as usize)) * 4;
                    acc[0] += (data[off] as f32) * kw;
                    acc[1] += (data[off + 1] as f32) * kw;
                    acc[2] += (data[off + 2] as f32) * kw;
                    acc[3] += (data[off + 3] as f32) * kw;
                }
            }
            tmp[row * rw + col] = acc;
        }
    }

    // Vertical pass
    for row in 0..rh {
        let py = (y0 as usize) + row;
        for col in 0..rw {
            let px = (x0 as usize) + col;
            let mut acc = [0.0_f32; 4];
            for (ki, &kw) in kernel.iter().enumerate() {
                let sy = (row as i32) + (ki as i32) - radius;
                if sy >= 0 && sy < (rh as i32) {
                    let src = tmp[(sy as usize) * rw + col];
                    acc[0] += src[0] * kw;
                    acc[1] += src[1] * kw;
                    acc[2] += src[2] * kw;
                    acc[3] += src[3] * kw;
                }
            }
            let a = acc[3].round().clamp(0.0, 255.0) as u8;
            let max_rgb = a as f32;
            let off = (py * stride + px) * 4;
            data[off] = acc[0].round().clamp(0.0, max_rgb) as u8;
            data[off + 1] = acc[1].round().clamp(0.0, max_rgb) as u8;
            data[off + 2] = acc[2].round().clamp(0.0, max_rgb) as u8;
            data[off + 3] = a;
        }
    }
}

struct RibbonLayout {
    text: String,
    text_w: f32,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    baseline_y: f32,
    tilt_deg: f32,
    seed: u32,
}

impl RibbonLayout {
    fn transform(&self) -> Transform {
        let cx = self.x + self.w * 0.5;
        let cy = self.y + self.h * 0.5;
        Transform::from_rotate_at(self.tilt_deg, cx, cy)
    }
}

/// Renders a Sticker or Sticker Label hook overlay onto a transparent `(out_w, out_h)` Pixmap.
/// Returns `Ok(None)` if both title text and labels are empty.
pub fn render_sticker_hook_pixmap(
    hook: &HookConfig,
    fallback_title: &str,
    out_w: u32,
    out_h: u32,
) -> Result<Option<Pixmap>, String> {
    if out_w < 16 || out_h < 16 {
        return Err("Invalid output dimensions for sticker hook".to_string());
    }
    let raw_text = if hook.text.trim().is_empty() {
        fallback_title
    } else {
        hook.text.as_str()
    };
    let text = truncate_hook_text(raw_text, hook.uppercase, hook.max_chars);

    let show_labels = hook.has_sticker_labels();
    let kicker_text = if show_labels {
        sanitize_label(&hook.kicker, hook.uppercase)
    } else {
        None
    };
    let tag_text = if show_labels {
        sanitize_label(&hook.tag, hook.uppercase)
    } else {
        None
    };

    if text.is_empty() && kicker_text.is_none() && tag_text.is_none() {
        return Ok(None);
    }

    let face = Face::parse(LILITA_ONE_TTF, 0)
        .map_err(|e| format!("Failed to parse LilitaOne font: {e}"))?;
    let p = resolve_sticker_params(&hook.sticker);

    let frame_w = out_w as f32;
    let frame_h = out_h as f32;
    let em = (hook.font_size.clamp(20, 200) as f32) * (frame_w / 1080.0);
    let wrap_frac = if hook.wrap_width_frac.is_finite() {
        (hook.wrap_width_frac as f32).clamp(0.4, 1.0)
    } else {
        0.78
    };
    let cap_h = measure_cap_height(&face, em);
    let lines = wrap_lines(&text, frame_w * wrap_frac, |s| {
        measure_text_width(&face, em, s)
    });
    let line_widths: Vec<f32> = lines
        .iter()
        .map(|l| measure_text_width(&face, em, l))
        .collect();

    let label_em = em * p.label_scale;
    let label_cap_h = cap_h * p.label_scale;
    let pad_x = p.label_pad_x_em * em;
    let pad_y = p.label_pad_y_em * em;
    let label_gap = p.label_gap_em * em;
    let line_h = p.line_height * em;
    let lines_total_h = line_h * (lines.len() as f32);

    struct LabelMeasure {
        text: String,
        text_w: f32,
        w: f32,
        h: f32,
    }
    let measure_lbl = |opt: Option<String>| -> Option<LabelMeasure> {
        let t = opt?;
        let tw = measure_text_width(&face, label_em, &t);
        Some(LabelMeasure {
            text: t,
            text_w: tw,
            w: tw + pad_x * 2.0,
            h: label_cap_h + pad_y * 2.0,
        })
    };

    let kicker_m = measure_lbl(kicker_text);
    let tag_m = measure_lbl(tag_text);
    if lines.is_empty() && kicker_m.is_none() && tag_m.is_none() {
        return Ok(None);
    }

    let kicker_block_h = kicker_m.as_ref().map_or(0.0, |m| m.h + label_gap);
    let tag_block_h = tag_m.as_ref().map_or(0.0, |m| m.h + label_gap);
    let total_h = kicker_block_h + lines_total_h + tag_block_h;

    let center_x = frame_w * 0.5;
    let center_y = frame_h * ((hook.y_percent.clamp(6, 90) as f32) / 100.0);
    let block_top = center_y - total_h * 0.5;
    let lines_top = block_top + kicker_block_h;

    let baselines: Vec<f32> = (0..lines.len())
        .map(|i| lines_top + line_h * (i as f32) + line_h * 0.5 + cap_h * 0.5)
        .collect();

    let kicker = kicker_m.map(|m| RibbonLayout {
        text: m.text,
        text_w: m.text_w,
        x: center_x - m.w * 0.5,
        y: block_top,
        w: m.w,
        h: m.h,
        baseline_y: block_top + pad_y + label_cap_h,
        tilt_deg: -p.label_tilt_deg,
        seed: KICKER_SEED,
    });

    let tag = tag_m.map(|m| {
        let ty = lines_top + lines_total_h + label_gap;
        RibbonLayout {
            text: m.text,
            text_w: m.text_w,
            x: center_x - m.w * 0.5,
            y: ty,
            w: m.w,
            h: m.h,
            baseline_y: ty + pad_y + label_cap_h,
            tilt_deg: p.label_tilt_deg,
            seed: TAG_SEED,
        }
    });

    let inner_r = p.inner_stroke_em * em;
    let outer_r = inner_r + p.outer_stroke_em * em;
    let label_stroke_r = p.label_stroke_em * em;
    let shadow_blur = p.shadow_blur_em * em;
    let shadow_dy = p.shadow_offset_y_em * em;

    // Pre-build text paths & ribbon paths
    let mut line_paths: Vec<Option<SkiaPath>> = Vec::with_capacity(lines.len());
    for (i, line) in lines.iter().enumerate() {
        let lx = center_x - line_widths[i] * 0.5;
        line_paths.push(build_text_path(&face, em, lx, baselines[i], line));
    }

    struct BuiltRibbon {
        layout: RibbonLayout,
        poly: Option<SkiaPath>,
        text_path: Option<SkiaPath>,
    }
    let build_ribbon = |r: RibbonLayout| -> BuiltRibbon {
        let pts = build_torn_ribbon_polygon(
            r.x,
            r.y,
            r.w,
            r.h,
            p.label_roughness * r.h,
            r.seed,
        );
        let poly = build_polygon_path(&pts);
        let text_path = build_text_path(
            &face,
            label_em,
            center_x - r.text_w * 0.5,
            r.baseline_y,
            &r.text,
        );
        BuiltRibbon {
            layout: r,
            poly,
            text_path,
        }
    };

    let mut ribbons = Vec::new();
    if let Some(k) = kicker {
        ribbons.push(build_ribbon(k));
    }
    if let Some(t) = tag {
        ribbons.push(build_ribbon(t));
    }

    let mut canvas = Pixmap::new(out_w, out_h).ok_or("Failed to allocate sticker pixmap")?;

    // 1. Shadow layer
    if p.shadow_opacity > 0.0 {
        let mut shadow_pm =
            Pixmap::new(out_w, out_h).ok_or("Failed to allocate shadow pixmap")?;
        let sh_tr = Transform::from_translate(0.0, shadow_dy);
        for path in line_paths.iter().flatten() {
            fill_and_stroke(&mut shadow_pm, path, p.shadow_color, outer_r * 2.0, sh_tr);
        }
        for rb in &ribbons {
            if let Some(ref poly) = rb.poly {
                let tr = rb.layout.transform().post_translate(0.0, shadow_dy);
                fill_and_stroke(
                    &mut shadow_pm,
                    poly,
                    p.shadow_color,
                    label_stroke_r * 2.0,
                    tr,
                );
            }
        }

        let max_w = line_widths
            .iter()
            .copied()
            .chain(ribbons.iter().map(|r| r.layout.w))
            .fold(0.0_f32, f32::max);
        let pad_margin = outer_r + label_stroke_r + em * 0.6;
        let dx0 = (center_x - max_w * 0.5 - pad_margin).floor() as i32;
        let dx1 = (center_x + max_w * 0.5 + pad_margin).ceil() as i32;
        let dy0 = (block_top + shadow_dy.min(0.0) - pad_margin).floor() as i32;
        let dy1 = (block_top + total_h + shadow_dy.max(0.0) + pad_margin).ceil() as i32;
        gaussian_blur_premultiplied(&mut shadow_pm, shadow_blur, dx0, dy0, dx1, dy1);

        let sh_paint = PixmapPaint {
            opacity: p.shadow_opacity,
            blend_mode: BlendMode::SourceOver,
            quality: tiny_skia::FilterQuality::Nearest,
        };
        canvas.draw_pixmap(0, 0, shadow_pm.as_ref(), &sh_paint, Transform::identity(), None);
    }

    // 2. Outer stroke layer
    if outer_r > inner_r {
        for path in line_paths.iter().flatten() {
            fill_and_stroke(
                &mut canvas,
                path,
                p.outer_stroke_color,
                outer_r * 2.0,
                Transform::identity(),
            );
        }
    }

    // 3. Inner stroke layer
    if inner_r > 0.0 {
        for path in line_paths.iter().flatten() {
            fill_and_stroke(
                &mut canvas,
                path,
                p.inner_stroke_color,
                inner_r * 2.0,
                Transform::identity(),
            );
        }
    }

    // 4. Vertical linear gradient fill per line
    let (ft_r, ft_g, ft_b) = p.fill_top;
    let (fb_r, fb_g, fb_b) = p.fill_bottom;
    for (i, path_opt) in line_paths.iter().enumerate() {
        let Some(path) = path_opt else {
            continue;
        };
        let by = baselines[i];
        let shader = LinearGradient::new(
            Point::from_xy(0.0, by - cap_h),
            Point::from_xy(0.0, by),
            vec![
                GradientStop::new(0.0, Color::from_rgba8(ft_r, ft_g, ft_b, 255)),
                GradientStop::new(1.0, Color::from_rgba8(fb_r, fb_g, fb_b, 255)),
            ],
            SpreadMode::Pad,
            Transform::identity(),
        );
        if let Some(sh) = shader {
            let paint = Paint {
                shader: sh,
                anti_alias: true,
                ..Paint::default()
            };
            canvas.fill_path(path, &paint, FillRule::Winding, Transform::identity(), None);
        } else {
            let paint = solid_paint(p.fill_bottom, 255);
            canvas.fill_path(path, &paint, FillRule::Winding, Transform::identity(), None);
        }
    }

    // 5. Ribbon label layers (kicker, then tag)
    for rb in &ribbons {
        let tr = rb.layout.transform();
        if let Some(ref poly) = rb.poly {
            if label_stroke_r > 0.0 {
                fill_and_stroke(&mut canvas, poly, p.label_stroke_color, label_stroke_r * 2.0, tr);
            }
            let fill_paint = solid_paint(p.label_fill, 255);
            canvas.fill_path(poly, &fill_paint, FillRule::Winding, tr, None);
        }
        if let Some(ref tp) = rb.text_path {
            if label_stroke_r > 0.0 {
                fill_and_stroke(&mut canvas, tp, p.label_stroke_color, label_stroke_r * 2.0, tr);
            }
            let text_paint = solid_paint(p.label_text_color, 255);
            canvas.fill_path(tp, &text_paint, FillRule::Winding, tr, None);
        }
    }

    Ok(Some(canvas))
}

/// Renders a Sticker or Sticker Label hook directly to a transparent PNG file.
/// Returns `Ok(true)` if written, or `Ok(false)` if text & labels are empty.
pub fn render_sticker_hook_png(
    hook: &HookConfig,
    fallback_title: &str,
    out_w: u32,
    out_h: u32,
    output_path: &Path,
) -> Result<bool, String> {
    render_hook_overlay_png(hook, fallback_title, out_w, out_h, output_path)
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedComicParams {
    pub box_color: (u8, u8, u8),
    pub border_color: (u8, u8, u8),
    pub border_em: f32,
    pub shadow_color: (u8, u8, u8),
    pub shadow_em: f32,
    pub accent_color: (u8, u8, u8),
    pub pad_em: f32,
    pub line_height: f32,
    pub tilt_deg: f32,
}

pub fn resolve_comic_params(p: &ComicHookParams) -> ResolvedComicParams {
    ResolvedComicParams {
        box_color: parse_hex_color(&p.box_color, "#FFFFFF"),
        border_color: parse_hex_color(&p.border_color, "#000000"),
        border_em: clamp_f32(p.border_em, 0.0, 0.3, 0.08),
        shadow_color: parse_hex_color(&p.shadow_color, "#2E7BFF"),
        shadow_em: clamp_f32(p.shadow_em, 0.0, 0.5, 0.14),
        accent_color: parse_hex_color(&p.accent_color, "#2E7BFF"),
        pad_em: clamp_f32(p.pad_em, 0.05, 1.0, 0.30),
        line_height: clamp_f32(p.line_height, 0.7, 1.5, 1.08),
        tilt_deg: clamp_f32(p.tilt_deg, -10.0, 10.0, -2.0),
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedPunchlineParams {
    pub accent_color: (u8, u8, u8),
    pub accent_width_em: f32,
    pub accent_gap_em: f32,
    pub line_height: f32,
    pub shadow_color: (u8, u8, u8),
    pub shadow_opacity: f32,
    pub shadow_blur_em: f32,
    pub shadow_offset_y_em: f32,
}

pub fn resolve_punchline_params(p: &PunchlineHookParams) -> ResolvedPunchlineParams {
    ResolvedPunchlineParams {
        accent_color: parse_hex_color(&p.accent_color, "#D9FF38"),
        accent_width_em: clamp_f32(p.accent_width_em, 0.02, 0.2, 0.075),
        accent_gap_em: clamp_f32(p.accent_gap_em, 0.0, 0.6, 0.18),
        line_height: clamp_f32(p.line_height, 0.7, 1.5, 0.98),
        shadow_color: parse_hex_color(&p.shadow_color, "#000000"),
        shadow_opacity: clamp_f32(p.shadow_opacity, 0.0, 1.0, 0.58),
        shadow_blur_em: clamp_f32(p.shadow_blur_em, 0.0, 0.5, 0.065),
        shadow_offset_y_em: clamp_f32(p.shadow_offset_y_em, -0.5, 0.5, 0.07),
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedClassicParams {
    pub backdrop_color: (u8, u8, u8),
    pub backdrop_opacity: f32,
    pub corner_radius_px: f32,
    pub padding_px: f32,
    pub outline_color: (u8, u8, u8),
    pub outline_px: f32,
    pub gradient_height_pct: f32,
    pub gradient_opacity_max: f32,
}

pub fn resolve_classic_params(p: &ClassicHookParams) -> ResolvedClassicParams {
    ResolvedClassicParams {
        backdrop_color: parse_hex_color(&p.backdrop_color, "#000000"),
        backdrop_opacity: clamp_f32(p.backdrop_opacity, 0.0, 1.0, 0.62),
        corner_radius_px: (p.corner_radius_px.min(120)) as f32,
        padding_px: (p.padding_px.min(200)) as f32,
        outline_color: parse_hex_color(&p.outline_color, "#000000"),
        outline_px: (p.outline_px.min(20)) as f32,
        gradient_height_pct: clamp_f32(p.gradient_height_pct, 0.0, 1.0, 0.46),
        gradient_opacity_max: clamp_f32(p.gradient_opacity_max, 0.0, 1.0, 0.85),
    }
}

fn build_rounded_rect_path(x: f32, y: f32, w: f32, h: f32, rx: f32) -> Option<SkiaPath> {
    let r = rx.max(0.0).min(w * 0.5).min(h * 0.5);
    if r <= 0.1 {
        let mut pb = PathBuilder::new();
        pb.push_rect(Rect::from_xywh(x, y, w, h)?);
        return pb.finish();
    }
    let k = 0.5522848_f32 * r;
    let mut pb = PathBuilder::new();
    pb.move_to(x + r, y);
    pb.line_to(x + w - r, y);
    pb.cubic_to(x + w - r + k, y, x + w, y + r - k, x + w, y + r);
    pb.line_to(x + w, y + h - r);
    pb.cubic_to(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h);
    pb.line_to(x + r, y + h);
    pb.cubic_to(x + r - k, y + h, x, y + h - r + k, x, y + h - r);
    pb.line_to(x, y + r);
    pb.cubic_to(x, y + r - k, x + r - k, y, x + r, y);
    pb.close();
    pb.finish()
}

fn resolve_hook_text_for_render(hook: &HookConfig, fallback_title: &str) -> String {
    let raw_text = if hook.text.trim().is_empty() {
        fallback_title
    } else {
        hook.text.as_str()
    };
    truncate_hook_text(raw_text, hook.uppercase, hook.max_chars)
}

fn render_comic_hook_pixmap(
    hook: &HookConfig,
    fallback_title: &str,
    out_w: u32,
    out_h: u32,
) -> Result<Option<Pixmap>, String> {
    let text = resolve_hook_text_for_render(hook, fallback_title);
    if text.is_empty() {
        return Ok(None);
    }
    let face = Face::parse(THE_BOLD_FONT_TTF, 0)
        .map_err(|e| format!("Failed to parse theboldfont: {e}"))?;
    let p = resolve_comic_params(&hook.comic);
    let text_col = parse_hex_color(&hook.text_color, "#111111");

    let frame_w = out_w as f32;
    let frame_h = out_h as f32;
    let em = (hook.font_size.clamp(20, 200) as f32) * (frame_w / 1080.0);
    let wrap_frac = if hook.wrap_width_frac.is_finite() {
        (hook.wrap_width_frac as f32).clamp(0.4, 1.0)
    } else {
        0.72
    };
    let cap_h = measure_cap_height(&face, em);
    let lines = wrap_lines(&text, frame_w * wrap_frac, |s| measure_text_width(&face, em, s));
    if lines.is_empty() {
        return Ok(None);
    }
    let line_widths: Vec<f32> = lines
        .iter()
        .map(|l| measure_text_width(&face, em, l))
        .collect();
    let max_w = line_widths.iter().copied().fold(0.0_f32, f32::max);
    let line_h = p.line_height * em;
    let block_h = line_h * (lines.len() as f32);

    let center_x = frame_w * 0.5;
    let center_y = frame_h * ((hook.y_percent.clamp(6, 90) as f32) / 100.0);
    let block_left = center_x - max_w * 0.5;
    let block_top = center_y - block_h * 0.5;

    let pad = p.pad_em * em;
    let box_x = block_left - pad;
    let box_y = block_top - pad;
    let box_w = max_w + pad * 2.0;
    let box_h = block_h + pad * 2.0;
    let border = p.border_em * em;
    let shadow = p.shadow_em * em;
    let tr = Transform::from_rotate_at(p.tilt_deg, box_x + box_w * 0.5, box_y + box_h * 0.5);

    let mut canvas = Pixmap::new(out_w, out_h).ok_or("Failed to allocate comic pixmap")?;

    if let Some(sh_rect) = Rect::from_xywh(
        box_x + shadow - border,
        box_y + shadow - border,
        box_w + border * 2.0,
        box_h + border * 2.0,
    ) {
        let mut pb = PathBuilder::new();
        pb.push_rect(sh_rect);
        if let Some(path) = pb.finish() {
            canvas.fill_path(&path, &solid_paint(p.shadow_color, 255), FillRule::Winding, tr, None);
        }
    }

    if border > 0.0 {
        if let Some(bd_rect) = Rect::from_xywh(
            box_x - border,
            box_y - border,
            box_w + border * 2.0,
            box_h + border * 2.0,
        ) {
            let mut pb = PathBuilder::new();
            pb.push_rect(bd_rect);
            if let Some(path) = pb.finish() {
                canvas.fill_path(&path, &solid_paint(p.border_color, 255), FillRule::Winding, tr, None);
            }
        }
    }

    if let Some(inner_rect) = Rect::from_xywh(box_x, box_y, box_w, box_h) {
        let mut pb = PathBuilder::new();
        pb.push_rect(inner_rect);
        if let Some(path) = pb.finish() {
            canvas.fill_path(&path, &solid_paint(p.box_color, 255), FillRule::Winding, tr, None);
        }
    }

    let multi = lines.len() > 1;
    for (i, line) in lines.iter().enumerate() {
        let lx = block_left + (max_w - line_widths[i]) * 0.5;
        let by = block_top + line_h * (i as f32) + line_h * 0.5 + cap_h * 0.5;
        if let Some(path) = build_text_path(&face, em, lx, by, line) {
            let col = if multi && i + 1 == lines.len() {
                p.accent_color
            } else {
                text_col
            };
            canvas.fill_path(&path, &solid_paint(col, 255), FillRule::Winding, tr, None);
        }
    }

    Ok(Some(canvas))
}

fn render_punchline_hook_pixmap(
    hook: &HookConfig,
    fallback_title: &str,
    out_w: u32,
    out_h: u32,
) -> Result<Option<Pixmap>, String> {
    let text = resolve_hook_text_for_render(hook, fallback_title);
    if text.is_empty() {
        return Ok(None);
    }
    let face = Face::parse(POPPINS_BOLD_TTF, 0)
        .map_err(|e| format!("Failed to parse Poppins-Bold: {e}"))?;
    let p = resolve_punchline_params(&hook.punchline);
    let text_col = parse_hex_color(&hook.text_color, "#FFFFFF");

    let frame_w = out_w as f32;
    let frame_h = out_h as f32;
    let em = (hook.font_size.clamp(20, 200) as f32) * (frame_w / 1080.0);
    let wrap_frac = if hook.wrap_width_frac.is_finite() {
        (hook.wrap_width_frac as f32).clamp(0.4, 1.0)
    } else {
        0.78
    };
    let cap_h = measure_cap_height(&face, em);
    let lines = wrap_lines(&text, frame_w * wrap_frac, |s| measure_text_width(&face, em, s));
    if lines.is_empty() {
        return Ok(None);
    }
    let line_widths: Vec<f32> = lines
        .iter()
        .map(|l| measure_text_width(&face, em, l))
        .collect();
    let max_w = line_widths.iter().copied().fold(0.0_f32, f32::max);
    let line_h = p.line_height * em;
    let block_h = line_h * (lines.len() as f32);

    let center_x = frame_w * 0.5;
    let center_y = frame_h * ((hook.y_percent.clamp(6, 90) as f32) / 100.0);
    let block_left = center_x - max_w * 0.5;
    let block_top = center_y - block_h * 0.5;

    let mut line_paths: Vec<Option<SkiaPath>> = Vec::with_capacity(lines.len());
    for (i, line) in lines.iter().enumerate() {
        let by = block_top + line_h * (i as f32) + line_h * 0.5 + cap_h * 0.5;
        line_paths.push(build_text_path(&face, em, block_left, by, line));
    }

    let mut canvas = Pixmap::new(out_w, out_h).ok_or("Failed to allocate punchline pixmap")?;

    if p.shadow_opacity > 0.0 {
        let mut shadow_pm =
            Pixmap::new(out_w, out_h).ok_or("Failed to allocate punchline shadow pixmap")?;
        let sh_dy = p.shadow_offset_y_em * em;
        let sh_tr = Transform::from_translate(0.0, sh_dy);
        let sh_paint = solid_paint(p.shadow_color, 255);
        for path in line_paths.iter().flatten() {
            shadow_pm.fill_path(path, &sh_paint, FillRule::Winding, sh_tr, None);
        }
        let blur = p.shadow_blur_em * em;
        let pad_m = em * 0.5;
        let dx0 = (block_left - pad_m).floor() as i32;
        let dx1 = (block_left + max_w + pad_m).ceil() as i32;
        let dy0 = (block_top + sh_dy.min(0.0) - pad_m).floor() as i32;
        let dy1 = (block_top + block_h + sh_dy.max(0.0) + pad_m).ceil() as i32;
        gaussian_blur_premultiplied(&mut shadow_pm, blur, dx0, dy0, dx1, dy1);

        let pm_paint = PixmapPaint {
            opacity: p.shadow_opacity,
            blend_mode: BlendMode::SourceOver,
            quality: tiny_skia::FilterQuality::Nearest,
        };
        canvas.draw_pixmap(0, 0, shadow_pm.as_ref(), &pm_paint, Transform::identity(), None);
    }

    let bar_w = p.accent_width_em * em;
    let bar_x = block_left - (p.accent_gap_em * em + bar_w);
    let bar_y = block_top + em * 0.16;
    let bar_h = (block_h - em * 0.30).max(em * 0.30);
    if let Some(bar_path) = build_rounded_rect_path(bar_x, bar_y, bar_w, bar_h, bar_w * 0.5) {
        canvas.fill_path(
            &bar_path,
            &solid_paint(p.accent_color, 255),
            FillRule::Winding,
            Transform::identity(),
            None,
        );
    }

    for (i, path_opt) in line_paths.iter().enumerate() {
        let Some(path) = path_opt else {
            continue;
        };
        let col = if i + 1 == lines.len() {
            p.accent_color
        } else {
            text_col
        };
        canvas.fill_path(
            path,
            &solid_paint(col, 255),
            FillRule::Winding,
            Transform::identity(),
            None,
        );
    }

    Ok(Some(canvas))
}

fn render_gradient_or_note_pixmap(
    hook: &HookConfig,
    fallback_title: &str,
    out_w: u32,
    out_h: u32,
    is_note: bool,
) -> Result<Option<Pixmap>, String> {
    let text = resolve_hook_text_for_render(hook, fallback_title);
    if text.is_empty() {
        return Ok(None);
    }
    let face = Face::parse(THE_BOLD_FONT_TTF, 0)
        .map_err(|e| format!("Failed to parse theboldfont: {e}"))?;
    let c = resolve_classic_params(&hook.classic);
    let text_col = parse_hex_color(&hook.text_color, "#FFFFFF");

    let frame_w = out_w as f32;
    let frame_h = out_h as f32;
    let scale_x = frame_w / 1080.0;
    let em = (hook.font_size.clamp(20, 200) as f32) * scale_x;
    let wrap_frac = if hook.wrap_width_frac.is_finite() {
        (hook.wrap_width_frac as f32).clamp(0.4, 1.0)
    } else {
        0.85
    };
    let cap_h = measure_cap_height(&face, em);
    let lines = wrap_lines(&text, frame_w * wrap_frac, |s| measure_text_width(&face, em, s));
    if lines.is_empty() {
        return Ok(None);
    }
    let line_widths: Vec<f32> = lines
        .iter()
        .map(|l| measure_text_width(&face, em, l))
        .collect();
    let max_w = line_widths.iter().copied().fold(0.0_f32, f32::max);
    let line_h = 1.10 * em;
    let block_h = line_h * (lines.len() as f32);

    let center_x = frame_w * 0.5;
    let center_y = frame_h * ((hook.y_percent.clamp(6, 90) as f32) / 100.0);
    let block_top = center_y - block_h * 0.5;

    let mut canvas = Pixmap::new(out_w, out_h).ok_or("Failed to allocate classic hook pixmap")?;

    if !is_note {
        let gh = frame_h * c.gradient_height_pct;
        if gh > 1.0 && c.gradient_opacity_max > 0.0 {
            let gy0 = frame_h - gh;
            let (br, bg, bb) = c.backdrop_color;
            let max_a = (c.gradient_opacity_max * 255.0).round().clamp(0.0, 255.0) as u8;
            if let (Some(rect), Some(grad)) = (
                Rect::from_xywh(0.0, gy0, frame_w, gh),
                LinearGradient::new(
                    Point::from_xy(0.0, gy0),
                    Point::from_xy(0.0, frame_h),
                    vec![
                        GradientStop::new(0.0, Color::from_rgba8(br, bg, bb, 0)),
                        GradientStop::new(1.0, Color::from_rgba8(br, bg, bb, max_a)),
                    ],
                    SpreadMode::Pad,
                    Transform::identity(),
                ),
            ) {
                let mut pb = PathBuilder::new();
                pb.push_rect(rect);
                if let Some(path) = pb.finish() {
                    let paint = Paint {
                        shader: grad,
                        anti_alias: true,
                        ..Paint::default()
                    };
                    canvas.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
                }
            }
        }
    } else if c.backdrop_opacity > 0.0 {
        let pad_x = c.padding_px * scale_x;
        let pad_y = pad_x * 0.6;
        let radius = c.corner_radius_px * scale_x;
        let card_x = center_x - max_w * 0.5 - pad_x;
        let card_y = block_top - pad_y;
        let card_w = max_w + pad_x * 2.0;
        let card_h = block_h + pad_y * 2.0;
        if let Some(card_path) = build_rounded_rect_path(card_x, card_y, card_w, card_h, radius) {
            let a = (c.backdrop_opacity * 255.0).round().clamp(0.0, 255.0) as u8;
            canvas.fill_path(
                &card_path,
                &solid_paint(c.backdrop_color, a),
                FillRule::Winding,
                Transform::identity(),
                None,
            );
        }
    }

    let outline_w = c.outline_px * scale_x;
    for (i, line) in lines.iter().enumerate() {
        let lx = center_x - line_widths[i] * 0.5;
        let by = block_top + line_h * (i as f32) + line_h * 0.5 + cap_h * 0.5;
        if let Some(path) = build_text_path(&face, em, lx, by, line) {
            if outline_w > 0.0 {
                let stroke = round_stroke(outline_w * 2.0);
                canvas.stroke_path(
                    &path,
                    &solid_paint(c.outline_color, 255),
                    &stroke,
                    Transform::identity(),
                    None,
                );
            }
            canvas.fill_path(
                &path,
                &solid_paint(text_col, 255),
                FillRule::Winding,
                Transform::identity(),
                None,
            );
        }
    }

    Ok(Some(canvas))
}

/// Renders any PNG-backed Loka Clip hook style (`sticker`, `sticker_label`, `comic`, `punchline`, `gradient`, `note`).
pub fn render_hook_overlay_pixmap(
    hook: &HookConfig,
    fallback_title: &str,
    out_w: u32,
    out_h: u32,
) -> Result<Option<Pixmap>, String> {
    if out_w < 16 || out_h < 16 {
        return Err("Invalid output dimensions for hook overlay".to_string());
    }
    match hook.style.as_str() {
        "sticker" | "sticker_label" => {
            render_sticker_hook_pixmap(hook, fallback_title, out_w, out_h)
        }
        "comic" => render_comic_hook_pixmap(hook, fallback_title, out_w, out_h),
        "punchline" => render_punchline_hook_pixmap(hook, fallback_title, out_w, out_h),
        "gradient" => render_gradient_or_note_pixmap(hook, fallback_title, out_w, out_h, false),
        "note" => render_gradient_or_note_pixmap(hook, fallback_title, out_w, out_h, true),
        other => Err(format!("Unsupported PNG hook style: {other}")),
    }
}

/// Materializes bundled TTF fonts into `fonts_dir` so FFmpeg/libass can resolve them without
/// requiring system-wide font installation.
pub fn ensure_bundled_fonts_dir(fonts_dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(fonts_dir)
        .map_err(|e| format!("Failed to create fonts dir {}: {e}", fonts_dir.display()))?;
    let fonts: [(&str, &[u8]); 3] = [
        ("LilitaOne-Regular.ttf", LILITA_ONE_TTF),
        ("theboldfont.ttf", THE_BOLD_FONT_TTF),
        ("Poppins-Bold.ttf", POPPINS_BOLD_TTF),
    ];
    for (name, bytes) in fonts {
        let dst = fonts_dir.join(name);
        let needs_write = std::fs::metadata(&dst)
            .map(|m| m.len() != (bytes.len() as u64))
            .unwrap_or(true);
        if needs_write {
            std::fs::write(&dst, bytes)
                .map_err(|e| format!("Failed to write font {}: {e}", dst.display()))?;
        }
    }
    Ok(())
}

/// Renders any PNG-backed Loka Clip hook style to disk.
pub fn render_hook_overlay_png(
    hook: &HookConfig,
    fallback_title: &str,
    out_w: u32,
    out_h: u32,
    output_path: &Path,
) -> Result<bool, String> {
    let Some(pixmap) = render_hook_overlay_pixmap(hook, fallback_title, out_w, out_h)? else {
        return Ok(false);
    };
    pixmap
        .save_png(output_path)
        .map_err(|e| format!("Failed to save hook overlay PNG: {e}"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prng_is_deterministic_and_normalized() {
        let a = sticker_prng(1, 0);
        let b = sticker_prng(1, 0);
        let c = sticker_prng(2, 0);
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert!((0.0..1.0).contains(&a));
        assert!((0.0..1.0).contains(&c));
    }

    #[test]
    fn torn_ribbon_polygon_has_expected_vertex_count_and_bounds() {
        let pts = build_torn_ribbon_polygon(100.0, 200.0, 300.0, 60.0, 10.8, 1);
        // l = round(300 / 30) = 10, c = 3 -> (10 + 3) * 2 = 26 vertices
        assert_eq!(pts.len(), 26);
        for &(x, y) in &pts {
            assert!((90.0..=410.0).contains(&x));
            assert!((190.0..=270.0).contains(&y));
        }
    }

    #[test]
    fn truncates_hook_text_at_word_boundary_and_caps_labels() {
        let out = truncate_hook_text("Strategi konten yang bikin viral banget di indonesia", true, 25);
        assert!(out.chars().count() <= 25);
        assert_eq!(out, "STRATEGI KONTEN YANG");

        let lbl = sanitize_label("  cerita reza arap yang sangat panjang sekali  ", true).unwrap();
        assert_eq!(lbl.chars().count(), 26);
        assert!(lbl.starts_with("CERITA REZA ARAP"));
    }

    #[test]
    fn renders_sticker_and_sticker_label_pngs_with_visible_pixels() {
        let mut hook = HookConfig::default();
        hook.enabled = true;
        hook.style = "sticker".to_string();
        hook.text = "KENAPA VIRAL?".to_string();
        hook.font_size = 96;
        hook.y_percent = 72;

        let tmp = std::env::temp_dir().join("klipadja_test_sticker.png");
        let wrote = render_sticker_hook_png(&hook, "Fallback", 1080, 1920, &tmp).unwrap();
        assert!(wrote);
        let bytes = std::fs::read(&tmp).unwrap();
        assert!(bytes.starts_with(&[0x89, b'P', b'N', b'G']));
        let _ = std::fs::remove_file(&tmp);

        let pm_sticker = render_sticker_hook_pixmap(&hook, "Fallback", 1080, 1920)
            .unwrap()
            .unwrap();
        let alpha_sticker = pm_sticker.pixels().iter().filter(|px| px.alpha() > 0).count();
        assert!(alpha_sticker > 10_000);

        hook.style = "sticker_label".to_string();
        hook.kicker = "CERITA".to_string();
        hook.tag = "VIRAL!".to_string();
        let pm_label = render_sticker_hook_pixmap(&hook, "Fallback", 1080, 1920)
            .unwrap()
            .unwrap();
        let alpha_label = pm_label.pixels().iter().filter(|px| px.alpha() > 0).count();
        assert!(alpha_label > alpha_sticker + 5_000);
    }

    #[test]
    fn empty_sticker_text_returns_none() {
        let mut hook = HookConfig::default();
        hook.enabled = true;
        hook.style = "sticker".to_string();
        hook.text = "   ".to_string();
        assert!(render_sticker_hook_pixmap(&hook, "", 1080, 1920).unwrap().is_none());
    }

    #[test]
    fn renders_comic_punchline_gradient_and_note_hook_overlays() {
        // 1. Comic: multi-line has #2E7BFF accent/shadow and white box
        let mut comic = HookConfig::default();
        comic.enabled = true;
        comic.style = "comic".to_string();
        comic.text = "KENAPA INI VIRAL".to_string();
        comic.font_size = 80;
        comic.y_percent = 68;
        comic.text_color = "#111111".to_string();
        let pm_comic = render_hook_overlay_pixmap(&comic, "Fallback", 1080, 1920)
            .unwrap()
            .unwrap();
        let has_blue = pm_comic
            .pixels()
            .iter()
            .any(|p| p.alpha() > 200 && p.blue() > 200 && p.red() < 80);
        assert!(has_blue, "comic hook must render #2E7BFF shadow/accent pixels");

        // 2. Punchline: Poppins + #D9FF38 bar & last-line accent
        let mut punch = HookConfig::default();
        punch.enabled = true;
        punch.style = "punchline".to_string();
        punch.text = "Strategi konten yang bikin viral".to_string();
        punch.uppercase = false;
        punch.font_size = 84;
        punch.y_percent = 66;
        punch.text_color = "#FFFFFF".to_string();
        let pm_punch = render_hook_overlay_pixmap(&punch, "Fallback", 1080, 1920)
            .unwrap()
            .unwrap();
        let has_lime = pm_punch
            .pixels()
            .iter()
            .any(|p| p.alpha() > 200 && p.green() > 230 && p.red() > 190 && p.blue() < 80);
        assert!(has_lime, "punchline hook must render #D9FF38 accent pixels");

        // 3. Gradient: bottom scrim must produce non-zero alpha at bottom row
        let mut grad = HookConfig::default();
        grad.enabled = true;
        grad.style = "gradient".to_string();
        grad.text = "GRADASI BAWAH".to_string();
        grad.font_size = 84;
        grad.y_percent = 72;
        grad.text_color = "#FFFFFF".to_string();
        let pm_grad = render_hook_overlay_pixmap(&grad, "Fallback", 1080, 1920)
            .unwrap()
            .unwrap();
        assert!(pm_grad.pixel(540, 1919).unwrap().alpha() > 180);

        // 4. Note: translucent rounded card + white text
        let mut note = HookConfig::default();
        note.enabled = true;
        note.style = "note".to_string();
        note.text = "KARTU MEMBULAT".to_string();
        note.font_size = 76;
        note.y_percent = 72;
        note.text_color = "#FFFFFF".to_string();
        note.classic.corner_radius_px = 28;
        note.classic.padding_px = 38;
        note.classic.backdrop_opacity = 0.68;
        note.classic.outline_px = 0;
        let pm_note = render_hook_overlay_pixmap(&note, "Fallback", 1080, 1920)
            .unwrap()
            .unwrap();
        let note_pixels = pm_note.pixels().iter().filter(|p| p.alpha() > 100).count();
        assert!(note_pixels > 20_000);
    }
}
