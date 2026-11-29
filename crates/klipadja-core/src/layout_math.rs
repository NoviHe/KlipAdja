use crate::models::{NormalizedRect, PixelRect, SplitHeights};
use thiserror::Error;

#[derive(Debug, Error, PartialEq)]
pub enum LayoutMathError {
    #[error("source dimensions must be at least 2x2 (got {0}x{1})")]
    InvalidSourceDimensions(u32, u32),
    #[error("normalized rectangle contains non-finite value")]
    NonFiniteRect,
    #[error("split_ratio must be finite (got {0})")]
    NonFiniteSplitRatio(f64),
    #[error("output_height must be even and at least 64 (got {0})")]
    InvalidOutputHeight(u32),
}

/// Floors an integer to the nearest even number (`v & !1`).
pub fn even_floor(v: u32) -> u32 {
    v & !1
}

/// Resolves a `[0.0, 1.0]` normalized crop rectangle into even-sized pixel coordinates
/// strictly clamped within `[0, src_w] x [0, src_h]`.
pub fn resolve_crop_rect(
    norm: NormalizedRect,
    src_w: u32,
    src_h: u32,
) -> Result<PixelRect, LayoutMathError> {
    if src_w < 2 || src_h < 2 {
        return Err(LayoutMathError::InvalidSourceDimensions(src_w, src_h));
    }
    if !norm.x.is_finite() || !norm.y.is_finite() || !norm.w.is_finite() || !norm.h.is_finite() {
        return Err(LayoutMathError::NonFiniteRect);
    }

    let max_x = src_w - 2;
    let max_y = src_h - 2;

    let nx = norm.x.clamp(0.0, 1.0);
    let ny = norm.y.clamp(0.0, 1.0);
    let nw = norm.w.clamp(0.0, 1.0);
    let nh = norm.h.clamp(0.0, 1.0);

    let x = even_floor(((nx * src_w as f64).round() as u32).min(max_x));
    let y = even_floor(((ny * src_h as f64).round() as u32).min(max_y));

    let avail_w = even_floor(src_w - x).max(2);
    let avail_h = even_floor(src_h - y).max(2);

    let raw_w = ((nw * src_w as f64).round() as u32).max(2);
    let raw_h = ((nh * src_h as f64).round() as u32).max(2);

    let w = even_floor(raw_w).clamp(2, avail_w);
    let h = even_floor(raw_h).clamp(2, avail_h);

    Ok(PixelRect { x, y, w, h })
}

/// Computes even pane heights and divider thickness for the `facecam_top` split layout,
/// guaranteeing `top_h + divider_px + bottom_h == output_h`.
pub fn compute_facecam_split(
    output_h: u32,
    split_ratio: f64,
    divider_px: u32,
) -> Result<SplitHeights, LayoutMathError> {
    if output_h < 64 || output_h % 2 != 0 {
        return Err(LayoutMathError::InvalidOutputHeight(output_h));
    }
    if !split_ratio.is_finite() {
        return Err(LayoutMathError::NonFiniteSplitRatio(split_ratio));
    }

    let clamped_ratio = split_ratio.clamp(0.20, 0.60);
    let divider_even = even_floor(divider_px.min(16));

    let max_top = even_floor(output_h - divider_even - 2);
    let raw_top = (output_h as f64 * clamped_ratio).round() as u32;
    let top_h = even_floor(raw_top).clamp(2, max_top);
    let bottom_h = output_h - top_h - divider_even;

    Ok(SplitHeights {
        top_h,
        divider_px: divider_even,
        bottom_h,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_16_9_crops_with_even_dimensions() {
        let rect = NormalizedRect {
            x: 0.72,
            y: 0.62,
            w: 0.25,
            h: 0.33,
        };
        let px = resolve_crop_rect(rect, 1920, 1080).unwrap();
        assert_eq!(px.w % 2, 0);
        assert_eq!(px.h % 2, 0);
        assert!(px.x + px.w <= 1920);
        assert!(px.y + px.h <= 1080);
    }

    #[test]
    fn resolves_21_9_and_4_3_sources_within_bounds() {
        let rect = NormalizedRect {
            x: 0.15,
            y: 0.1,
            w: 0.7,
            h: 0.8,
        };
        for (src_w, src_h) in [(2560, 1080), (1440, 1080), (1281, 721)] {
            let px = resolve_crop_rect(rect, src_w, src_h).unwrap();
            assert_eq!(px.w % 2, 0);
            assert_eq!(px.h % 2, 0);
            assert!(px.x + px.w <= src_w);
            assert!(px.y + px.h <= src_h);
        }
    }

    #[test]
    fn clamps_out_of_bounds_rectangles() {
        let rect = NormalizedRect {
            x: 0.95,
            y: 0.95,
            w: 0.8,
            h: 0.8,
        };
        let px = resolve_crop_rect(rect, 1920, 1080).unwrap();
        assert!(px.w >= 2);
        assert!(px.h >= 2);
        assert!(px.x + px.w <= 1920);
        assert!(px.y + px.h <= 1080);

        let neg = NormalizedRect {
            x: -0.5,
            y: -0.2,
            w: 2.0,
            h: 2.0,
        };
        let px_neg = resolve_crop_rect(neg, 1920, 1080).unwrap();
        assert_eq!(
            px_neg,
            PixelRect {
                x: 0,
                y: 0,
                w: 1920,
                h: 1080
            }
        );
    }

    #[test]
    fn rejects_nan_and_tiny_sources() {
        let nan_rect = NormalizedRect {
            x: f64::NAN,
            y: 0.0,
            w: 0.5,
            h: 0.5,
        };
        assert_eq!(
            resolve_crop_rect(nan_rect, 1920, 1080),
            Err(LayoutMathError::NonFiniteRect)
        );
        assert_eq!(
            resolve_crop_rect(
                NormalizedRect {
                    x: 0.0,
                    y: 0.0,
                    w: 1.0,
                    h: 1.0
                },
                1,
                1080
            ),
            Err(LayoutMathError::InvalidSourceDimensions(1, 1080))
        );
    }

    #[test]
    fn preserves_facecam_split_height_invariant() {
        for ratio in [0.10, 0.20, 0.35, 0.45, 0.60, 0.90] {
            for div in [0, 3, 4, 9, 16, 24] {
                let s = compute_facecam_split(1920, ratio, div).unwrap();
                assert_eq!(s.top_h % 2, 0);
                assert_eq!(s.divider_px % 2, 0);
                assert_eq!(s.bottom_h % 2, 0);
                assert_eq!(s.top_h + s.divider_px + s.bottom_h, 1920);
            }
        }
    }
}
