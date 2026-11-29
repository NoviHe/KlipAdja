use crate::models::{NormalizedRect, SpeakerKeyframe};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FaceDetection {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub score: f64,
    #[serde(default)]
    pub mouth_rect: Option<NormalizedRect>,
}

/// Raw output slices for one YuNet FPN stride (`8`, `16`, or `32`).
pub struct YunetStrideOutputs<'a> {
    pub stride: u32,
    pub cls: &'a [f32],
    pub obj: &'a [f32],
    pub bbox: &'a [f32],
    pub kps: &'a [f32],
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FaceKeyframe {
    pub time_sec: f64,
    pub center_x: f64,
}

fn is_skin_rgb(r: u8, g: u8, b: u8) -> bool {
    let rf = r as f64;
    let gf = g as f64;
    let bf = b as f64;
    let y = 0.299 * rf + 0.587 * gf + 0.114 * bf;
    if y <= 40.0 {
        return false;
    }
    let cb = 128.0 - 0.168736 * rf - 0.331264 * gf + 0.5 * bf;
    let cr = 128.0 + 0.5 * rf - 0.418688 * gf - 0.081312 * bf;
    (77.0..=127.0).contains(&cb) && (133.0..=173.0).contains(&cr)
}

/// Detects plausible face/webcam regions on an RGB24 frame using a coarse YCbCr skin-tone
/// grid and 4-connected component clustering.
pub fn detect_face_regions_rgb(rgb: &[u8], width: u32, height: u32) -> Vec<FaceDetection> {
    if width < 16 || height < 16 || rgb.len() < (width as usize) * (height as usize) * 3 {
        return Vec::new();
    }

    const GW: usize = 32;
    const GH: usize = 18;
    let mut active = [[false; GW]; GH];
    let mut cell_density = [[0.0_f64; GW]; GH];

    for gy in 0..GH {
        let y0 = (gy * height as usize) / GH;
        let y1 = (((gy + 1) * height as usize) / GH).max(y0 + 1);
        for gx in 0..GW {
            let x0 = (gx * width as usize) / GW;
            let x1 = (((gx + 1) * width as usize) / GW).max(x0 + 1);

            let mut total = 0usize;
            let mut hits = 0usize;
            for py in y0..y1 {
                let row_off = py * (width as usize) * 3;
                for px in x0..x1 {
                    let i = row_off + px * 3;
                    total += 1;
                    if is_skin_rgb(rgb[i], rgb[i + 1], rgb[i + 2]) {
                        hits += 1;
                    }
                }
            }
            let frac = if total > 0 {
                (hits as f64) / (total as f64)
            } else {
                0.0
            };
            cell_density[gy][gx] = frac;
            active[gy][gx] = frac >= 0.30;
        }
    }

    let mut visited = [[false; GW]; GH];
    let mut detections = Vec::new();

    for sy in 0..GH {
        for sx in 0..GW {
            if !active[sy][sx] || visited[sy][sx] {
                continue;
            }
            let mut queue = VecDeque::new();
            queue.push_back((sx, sy));
            visited[sy][sx] = true;

            let mut min_x = sx;
            let mut max_x = sx;
            let mut min_y = sy;
            let mut max_y = sy;
            let mut count = 0usize;
            let mut density_sum = 0.0;

            while let Some((cx, cy)) = queue.pop_front() {
                count += 1;
                density_sum += cell_density[cy][cx];
                min_x = min_x.min(cx);
                max_x = max_x.max(cx);
                min_y = min_y.min(cy);
                max_y = max_y.max(cy);

                let neighbors = [
                    (cx.wrapping_sub(1), cy, cx > 0),
                    (cx + 1, cy, cx + 1 < GW),
                    (cx, cy.wrapping_sub(1), cy > 0),
                    (cx, cy + 1, cy + 1 < GH),
                ];
                for (nx, ny, ok) in neighbors {
                    if ok && active[ny][nx] && !visited[ny][nx] {
                        visited[ny][nx] = true;
                        queue.push_back((nx, ny));
                    }
                }
            }

            if count < 2 {
                continue;
            }

            let nx = (min_x as f64) / (GW as f64);
            let ny = (min_y as f64) / (GH as f64);
            let nw = ((max_x - min_x + 1) as f64) / (GW as f64);
            let nh = ((max_y - min_y + 1) as f64) / (GH as f64);

            if nw * nh > 0.45 {
                continue;
            }

            let avg_density = density_sum / (count as f64);
            let aspect = (nw * 16.0) / (nh * 9.0).max(0.01);
            let aspect_bonus = if (0.55..=1.8).contains(&aspect) { 1.2 } else { 0.85 };
            let score = avg_density * (count as f64).min(12.0) * aspect_bonus;

            detections.push(FaceDetection {
                x: (nx * 10000.0).round() / 10000.0,
                y: (ny * 10000.0).round() / 10000.0,
                w: (nw * 10000.0).round() / 10000.0,
                h: (nh * 10000.0).round() / 10000.0,
                score,
                mouth_rect: None,
            });
        }
    }

    detections.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    detections
}

fn round4(v: f64) -> f64 {
    (v * 10000.0).round() / 10000.0
}

fn rect_iou(a: &FaceDetection, b: &FaceDetection) -> f64 {
    let ax2 = a.x + a.w;
    let ay2 = a.y + a.h;
    let bx2 = b.x + b.w;
    let by2 = b.y + b.h;
    let ix1 = a.x.max(b.x);
    let iy1 = a.y.max(b.y);
    let ix2 = ax2.min(bx2);
    let iy2 = ay2.min(by2);
    let iw = (ix2 - ix1).max(0.0);
    let ih = (iy2 - iy1).max(0.0);
    let inter = iw * ih;
    let union = (a.w * a.h) + (b.w * b.h) - inter;
    if union <= 1e-9 {
        0.0
    } else {
        inter / union
    }
}

/// Decodes OpenCV Zoo YuNet (`cls_*`, `obj_*`, `bbox_*`, `kps_*`) stride tensors,
/// computes normalized mouth-landmark boxes, and applies greedy IoU NMS.
pub fn decode_yunet_outputs(
    outputs: &[YunetStrideOutputs<'_>],
    input_w: u32,
    input_h: u32,
    pad_w: u32,
    pad_h: u32,
    score_threshold: f32,
    nms_threshold: f32,
) -> Vec<FaceDetection> {
    if input_w == 0 || input_h == 0 || pad_w == 0 || pad_h == 0 {
        return Vec::new();
    }

    let inv_w = 1.0 / (input_w as f64);
    let inv_h = 1.0 / (input_h as f64);
    let mut candidates = Vec::new();

    for out in outputs {
        if out.stride == 0 {
            continue;
        }
        let cols = (pad_w / out.stride) as usize;
        let rows = (pad_h / out.stride) as usize;
        let cells = cols * rows;
        if cells == 0
            || out.cls.len() < cells
            || out.obj.len() < cells
            || out.bbox.len() < cells * 4
            || out.kps.len() < cells * 10
        {
            continue;
        }

        let sf = out.stride as f32;
        for r in 0..rows {
            for c in 0..cols {
                let idx = r * cols + c;
                let cls_score = out.cls[idx].clamp(0.0, 1.0);
                let obj_score = out.obj[idx].clamp(0.0, 1.0);
                let score = (cls_score * obj_score).sqrt();
                if !score.is_finite() || score < score_threshold {
                    continue;
                }

                let cx = ((c as f32) + out.bbox[idx * 4]) * sf;
                let cy = ((r as f32) + out.bbox[idx * 4 + 1]) * sf;
                let bw = out.bbox[idx * 4 + 2].min(12.0).exp() * sf;
                let bh = out.bbox[idx * 4 + 3].min(12.0).exp() * sf;
                if !cx.is_finite() || !cy.is_finite() || !bw.is_finite() || !bh.is_finite() || bw <= 1.0 || bh <= 1.0 {
                    continue;
                }

                let x1 = (cx - bw * 0.5) as f64;
                let y1 = (cy - bh * 0.5) as f64;
                let nx1 = (x1 * inv_w).clamp(0.0, 1.0);
                let ny1 = (y1 * inv_h).clamp(0.0, 1.0);
                let nx2 = ((x1 + bw as f64) * inv_w).clamp(0.0, 1.0);
                let ny2 = ((y1 + bh as f64) * inv_h).clamp(0.0, 1.0);
                let nw = nx2 - nx1;
                let nh = ny2 - ny1;
                if nw <= 0.005 || nh <= 0.005 {
                    continue;
                }

                // YuNet landmark 3 = right mouth corner, landmark 4 = left mouth corner.
                let rcm_x = ((out.kps[idx * 10 + 6] + c as f32) * sf) as f64;
                let rcm_y = ((out.kps[idx * 10 + 7] + r as f32) * sf) as f64;
                let lcm_x = ((out.kps[idx * 10 + 8] + c as f32) * sf) as f64;
                let lcm_y = ((out.kps[idx * 10 + 9] + r as f32) * sf) as f64;

                let mouth_rect = if rcm_x.is_finite()
                    && rcm_y.is_finite()
                    && lcm_x.is_finite()
                    && lcm_y.is_finite()
                {
                    let mcx = (rcm_x + lcm_x) * 0.5;
                    let mcy = (rcm_y + lcm_y) * 0.5;
                    let span = (lcm_x - rcm_x)
                        .hypot(lcm_y - rcm_y)
                        .max((bw as f64) * 0.25);
                    let mw = (span * 1.45).clamp((bw as f64) * 0.28, (bw as f64) * 0.75);
                    let mh = (span * 1.10).clamp((bh as f64) * 0.18, (bh as f64) * 0.45);
                    let mx1 = ((mcx - mw * 0.5) * inv_w).clamp(0.0, 1.0);
                    let my1 = ((mcy - mh * 0.5) * inv_h).clamp(0.0, 1.0);
                    let mx2 = ((mcx + mw * 0.5) * inv_w).clamp(0.0, 1.0);
                    let my2 = ((mcy + mh * 0.5) * inv_h).clamp(0.0, 1.0);
                    if mx2 > mx1 + 0.002 && my2 > my1 + 0.002 {
                        Some(NormalizedRect {
                            x: round4(mx1),
                            y: round4(my1),
                            w: round4(mx2 - mx1),
                            h: round4(my2 - my1),
                        })
                    } else {
                        None
                    }
                } else {
                    None
                };

                candidates.push(FaceDetection {
                    x: round4(nx1),
                    y: round4(ny1),
                    w: round4(nw),
                    h: round4(nh),
                    score: score as f64,
                    mouth_rect,
                });
            }
        }
    }

    candidates.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut kept: Vec<FaceDetection> = Vec::new();
    let nms_thresh = nms_threshold as f64;
    for cand in candidates {
        if kept.iter().all(|k| rect_iou(k, &cand) <= nms_thresh) {
            kept.push(cand);
        }
    }
    kept
}

/// Suggests a padded webcam `top_crop` rectangle from multi-frame face detections,
/// preferring stationary corner regions.
pub fn suggest_facecam_crop(frame_detections: &[Vec<FaceDetection>]) -> Option<NormalizedRect> {
    struct Cluster {
        sum_x: f64,
        sum_y: f64,
        sum_w: f64,
        sum_h: f64,
        sum_cx: f64,
        sum_cy: f64,
        score_sum: f64,
        count: usize,
        distinct_frames: usize,
        last_frame_idx: usize,
    }

    let mut clusters: Vec<Cluster> = Vec::new();

    for (frame_idx, dets) in frame_detections.iter().enumerate() {
        for det in dets.iter().take(4) {
            let cx = det.x + det.w * 0.5;
            let cy = det.y + det.h * 0.5;
            let mut matched = None;
            for (ci, c) in clusters.iter().enumerate() {
                let c_cx = c.sum_cx / (c.count as f64);
                let c_cy = c.sum_cy / (c.count as f64);
                if (cx - c_cx).abs() <= 0.09 && (cy - c_cy).abs() <= 0.09 {
                    matched = Some(ci);
                    break;
                }
            }
            if let Some(ci) = matched {
                let c = &mut clusters[ci];
                c.sum_x += det.x;
                c.sum_y += det.y;
                c.sum_w += det.w;
                c.sum_h += det.h;
                c.sum_cx += cx;
                c.sum_cy += cy;
                c.score_sum += det.score;
                c.count += 1;
                if c.last_frame_idx != frame_idx {
                    c.distinct_frames += 1;
                    c.last_frame_idx = frame_idx;
                }
            } else {
                clusters.push(Cluster {
                    sum_x: det.x,
                    sum_y: det.y,
                    sum_w: det.w,
                    sum_h: det.h,
                    sum_cx: cx,
                    sum_cy: cy,
                    score_sum: det.score,
                    count: 1,
                    distinct_frames: 1,
                    last_frame_idx: frame_idx,
                });
            }
        }
    }

    let best = clusters.into_iter().max_by(|a, b| {
        let rank = |c: &Cluster| -> f64 {
            let n = c.count as f64;
            let avg_score = c.score_sum / n;
            let avg_cx = c.sum_cx / n;
            let avg_cy = c.sum_cy / n;
            let avg_w = c.sum_w / n;
            let avg_h = c.sum_h / n;
            let corner_bonus = if avg_cx < 0.35 || avg_cx > 0.65 || avg_cy < 0.35 || avg_cy > 0.65 {
                1.8
            } else {
                1.0
            };
            let size_factor = if avg_w > 0.30 || avg_h > 0.42 {
                0.5
            } else {
                1.0
            };
            (c.distinct_frames as f64).powi(2) * avg_score * corner_bonus * size_factor
        };
        rank(a)
            .partial_cmp(&rank(b))
            .unwrap_or(std::cmp::Ordering::Equal)
    })?;

    let n = best.count as f64;
    let avg_x = best.sum_x / n;
    let avg_y = best.sum_y / n;
    let avg_w = best.sum_w / n;
    let avg_h = best.sum_h / n;
    let cx = avg_x + avg_w * 0.5;
    let cy = avg_y + avg_h * 0.5;

    let pad_w = (avg_w * 2.4).clamp(0.18, 0.45);
    let pad_h = (avg_h * 2.6).clamp(0.24, 0.55);
    let x = (cx - pad_w * 0.5).clamp(0.0, 1.0 - pad_w);
    let y = (cy - pad_h * 0.45).clamp(0.0, 1.0 - pad_h);

    Some(NormalizedRect {
        x: round4(x),
        y: round4(y),
        w: round4(pad_w),
        h: round4(pad_h),
    })
}

/// Smooths raw `(time_sec, center_x)` face detections using deadzone suppression and EMA.
pub fn smooth_facetrack_keyframes(
    raw: &[(f64, f64)],
    alpha: f64,
    deadzone: f64,
) -> Vec<FaceKeyframe> {
    if raw.is_empty() {
        return Vec::new();
    }
    let a = alpha.clamp(0.05, 1.0);
    let dz = deadzone.max(0.0);

    let mut out = Vec::with_capacity(raw.len());
    let mut cur = raw[0].1.clamp(0.0, 1.0);
    out.push(FaceKeyframe {
        time_sec: raw[0].0.max(0.0),
        center_x: cur,
    });

    for &(t, target_raw) in raw.iter().skip(1) {
        let target = target_raw.clamp(0.0, 1.0);
        if (target - cur).abs() >= dz {
            cur = cur + a * (target - cur);
        }
        out.push(FaceKeyframe {
            time_sec: t.max(0.0),
            center_x: (cur * 10000.0).round() / 10000.0,
        });
    }
    out
}

/// Builds a piecewise-linear FFmpeg `crop` X-coordinate expression over time `t`.
pub fn build_facetrack_x_expr(keyframes: &[FaceKeyframe], crop_w: u32, src_w: u32) -> String {
    let max_x = src_w.saturating_sub(crop_w) as f64;
    let to_px = |cx: f64| -> f64 {
        let raw = cx * (src_w as f64) - (crop_w as f64) * 0.5;
        raw.clamp(0.0, max_x).round()
    };

    if keyframes.is_empty() {
        return format!("{:.0}", (max_x * 0.5).round());
    }
    if keyframes.len() == 1 {
        return format!("{:.0}", to_px(keyframes[0].center_x));
    }

    // Downsample to <= 40 points to keep FFmpeg expression compact.
    let step = (keyframes.len() / 40).max(1);
    let mut sampled: Vec<FaceKeyframe> = keyframes.iter().step_by(step).cloned().collect();
    if let Some(last) = keyframes.last() {
        if sampled.last().map(|k| k.time_sec) != Some(last.time_sec) {
            sampled.push(last.clone());
        }
    }

    if sampled.len() < 2 {
        return format!("{:.0}", to_px(sampled[0].center_x));
    }

    let last_px = to_px(sampled.last().unwrap().center_x);
    let mut expr = format!("{last_px:.0}");

    for pair in sampled.windows(2).rev() {
        let t0 = pair[0].time_sec;
        let t1 = pair[1].time_sec;
        let dt = t1 - t0;
        if dt <= 0.001 {
            continue;
        }
        let x0 = to_px(pair[0].center_x);
        let x1 = to_px(pair[1].center_x);
        let dx = x1 - x0;
        let seg = if dx.abs() < 0.5 {
            format!("{x0:.0}")
        } else {
            format!("{x0:.0}+({dx:.0})*(t-{t0:.3})/{dt:.3}")
        };
        expr = format!("if(lt(t,{t1:.3}),{seg},{expr})");
    }

    expr
}

fn mouth_motion_energy(
    prev_rgb: &[u8],
    curr_rgb: &[u8],
    width: u32,
    height: u32,
    det: &FaceDetection,
) -> f64 {
    let expected = (width as usize) * (height as usize) * 3;
    if prev_rgb.len() < expected || curr_rgb.len() < expected {
        return 0.0;
    }
    let (rx, ry, rw, rh) = match det.mouth_rect {
        Some(mr) if mr.w > 0.0 && mr.h > 0.0 => (mr.x, mr.y, mr.w, mr.h),
        // Fallback: lower 45% of face box approximates jaw / mouth speech movement.
        _ => (det.x, det.y + det.h * 0.55, det.w, det.h * 0.45),
    };
    let x0 = ((rx * width as f64).floor() as usize).min(width as usize - 1);
    let x1 = (((rx + rw) * width as f64).ceil() as usize).clamp(x0 + 1, width as usize);
    let y0 = ((ry * height as f64).floor() as usize).min(height as usize - 1);
    let y1 = (((ry + rh) * height as f64).ceil() as usize).clamp(y0 + 1, height as usize);

    let mut diff_sum = 0u64;
    let mut count = 0u64;
    for py in y0..y1 {
        let row = py * (width as usize) * 3;
        for px in x0..x1 {
            let i = row + px * 3;
            let dr = (curr_rgb[i] as i32 - prev_rgb[i] as i32).unsigned_abs() as u64;
            let dg = (curr_rgb[i + 1] as i32 - prev_rgb[i + 1] as i32).unsigned_abs() as u64;
            let db = (curr_rgb[i + 2] as i32 - prev_rgb[i + 2] as i32).unsigned_abs() as u64;
            diff_sum += dr + dg + db;
            count += 3;
        }
    }
    if count == 0 {
        0.0
    } else {
        (diff_sum as f64) / (count as f64)
    }
}

/// Tracks the active speaker across multi-person RGB frames using precomputed face detections,
/// mouth-region motion energy, and dwell-time hysteresis to avoid switching on brief glances.
pub fn track_active_speaker_with_detections(
    frames: &[(f64, Vec<u8>)],
    frame_detections: &[Vec<FaceDetection>],
    width: u32,
    height: u32,
    switch_mode: &str,
) -> (Vec<SpeakerKeyframe>, usize) {
    let n_frames = frames.len().min(frame_detections.len());
    if n_frames == 0 {
        return (Vec::new(), 0);
    }

    let mut raw_points: Vec<(f64, f64, f64)> = Vec::new();
    let mut current_cx: Option<f64> = None;
    let mut current_cy: f64 = 0.5;
    let mut candidate_streak = 0usize;
    let mut speaker_switches = 0usize;

    for idx in 0..n_frames {
        let (t, ref rgb) = frames[idx];
        let mut dets = frame_detections[idx].clone();
        dets.truncate(4);
        if dets.is_empty() {
            if let Some(cx) = current_cx {
                candidate_streak = 0;
                raw_points.push((t.max(0.0), cx, current_cy));
            }
            continue;
        }

        let cmp_rgb = if idx > 0 {
            Some(&frames[idx - 1].1)
        } else if n_frames >= 2 {
            Some(&frames[1].1)
        } else {
            None
        };

        let chosen_idx = if dets.len() == 1 || cmp_rgb.is_none() {
            0
        } else {
            let neighbor_rgb = cmp_rgb.unwrap();
            let mut best_i = 0usize;
            let mut best_weight = -1.0_f64;
            for (di, d) in dets.iter().enumerate() {
                let motion = mouth_motion_energy(neighbor_rgb, rgb, width, height, d);
                let cx = d.x + d.w * 0.5;
                let stay_bonus = if current_cx.is_some_and(|c| (c - cx).abs() < 0.14) {
                    2.5
                } else {
                    0.0
                };
                let weight = motion + d.score * 0.4 + stay_bonus;
                if weight > best_weight {
                    best_weight = weight;
                    best_i = di;
                }
            }
            best_i
        };

        let chosen = &dets[chosen_idx];
        let target_cx = (chosen.x + chosen.w * 0.5).clamp(0.0, 1.0);
        let target_cy = (chosen.y + chosen.h * 0.5).clamp(0.0, 1.0);

        match current_cx {
            None => {
                current_cx = Some(target_cx);
                current_cy = target_cy;
            }
            Some(prev_c) => {
                if (target_cx - prev_c).abs() > 0.14 {
                    candidate_streak += 1;
                    if candidate_streak >= 2 {
                        current_cx = Some(target_cx);
                        current_cy = target_cy;
                        candidate_streak = 0;
                        speaker_switches += 1;
                    }
                } else {
                    candidate_streak = 0;
                    current_cx = Some(target_cx);
                    current_cy = target_cy;
                }
            }
        }

        if let Some(cx) = current_cx {
            raw_points.push((t.max(0.0), cx, current_cy));
        }
    }

    if raw_points.is_empty() {
        return (Vec::new(), 0);
    }

    if switch_mode == "cut" {
        let mut out = Vec::with_capacity(raw_points.len());
        let mut locked_x = raw_points[0].1;
        let mut locked_y = raw_points[0].2;
        for (t, cx, cy) in raw_points {
            if (cx - locked_x).abs() > 0.12 {
                locked_x = cx;
                locked_y = cy;
            }
            out.push(SpeakerKeyframe {
                time_sec: (t * 1000.0).round() / 1000.0,
                center_x: (locked_x * 10000.0).round() / 10000.0,
                center_y: (locked_y * 10000.0).round() / 10000.0,
            });
        }
        return (out, speaker_switches);
    }

    let pairs: Vec<(f64, f64)> = raw_points.iter().map(|&(t, x, _)| (t, x)).collect();
    let smoothed = smooth_facetrack_keyframes(&pairs, 0.30, 0.03);
    let out = smoothed
        .into_iter()
        .zip(raw_points.iter())
        .map(|(k, &(_, _, cy))| SpeakerKeyframe {
            time_sec: (k.time_sec * 1000.0).round() / 1000.0,
            center_x: k.center_x,
            center_y: (cy * 10000.0).round() / 10000.0,
        })
        .collect();

    (out, speaker_switches)
}

/// Tracks the active speaker across multi-person RGB frames using the built-in skin-tone heuristic
/// and lower-face mouth motion energy.
pub fn track_active_speaker_frames(
    frames: &[(f64, Vec<u8>)],
    width: u32,
    height: u32,
    switch_mode: &str,
) -> (Vec<SpeakerKeyframe>, usize) {
    let frame_dets: Vec<Vec<FaceDetection>> = frames
        .iter()
        .map(|(_, rgb)| detect_face_regions_rgb(rgb, width, height))
        .collect();
    track_active_speaker_with_detections(frames, &frame_dets, width, height, switch_mode)
}

/// Builds an FFmpeg X-crop expression for `SpeakerKeyframe`s in either `"cut"` or `"smooth"` mode.
pub fn build_speaker_track_x_expr(
    keyframes: &[SpeakerKeyframe],
    crop_w: u32,
    src_w: u32,
    switch_mode: &str,
) -> String {
    let max_x = src_w.saturating_sub(crop_w) as f64;
    let to_px = |cx: f64| -> f64 {
        let raw = cx * (src_w as f64) - (crop_w as f64) * 0.5;
        raw.clamp(0.0, max_x).round()
    };

    if keyframes.is_empty() {
        return format!("{:.0}", (max_x * 0.5).round());
    }
    if keyframes.len() == 1 {
        return format!("{:.0}", to_px(keyframes[0].center_x));
    }

    if switch_mode != "cut" {
        let legacy: Vec<FaceKeyframe> = keyframes
            .iter()
            .map(|k| FaceKeyframe {
                time_sec: k.time_sec,
                center_x: k.center_x,
            })
            .collect();
        return build_facetrack_x_expr(&legacy, crop_w, src_w);
    }

    // Emit crisp step-cut segments where speaker center actually changes.
    let mut transitions: Vec<(f64, f64)> = Vec::new();
    let mut last_px = to_px(keyframes[0].center_x);
    transitions.push((keyframes[0].time_sec, last_px));
    for kf in keyframes.iter().skip(1) {
        let px = to_px(kf.center_x);
        if (px - last_px).abs() >= 2.0 {
            transitions.push((kf.time_sec, px));
            last_px = px;
        }
    }

    if transitions.len() == 1 {
        return format!("{:.0}", transitions[0].1);
    }

    let mut expr = format!("{:.0}", transitions.last().unwrap().1);
    for pair in transitions.windows(2).rev() {
        let t_switch = pair[1].0;
        let x_val = pair[0].1;
        expr = format!("if(lt(t,{t_switch:.3}),{x_val:.0},{expr})");
    }
    expr
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_skin_face_block_in_bottom_right_corner() {
        let w = 320u32;
        let h = 180u32;
        let mut rgb = vec![20u8; (w * h * 3) as usize]; // dark background

        // Draw skin-toned face block around bottom-right (x: 240..290, y: 115..160)
        for py in 115..160 {
            for px in 240..290 {
                let idx = ((py * w + px) * 3) as usize;
                rgb[idx] = 215; // R
                rgb[idx + 1] = 165; // G
                rgb[idx + 2] = 135; // B
            }
        }

        let dets = detect_face_regions_rgb(&rgb, w, h);
        assert!(!dets.is_empty());
        assert!(dets[0].x >= 0.65);
        assert!(dets[0].y >= 0.55);

        let crop = suggest_facecam_crop(&[dets.clone(), dets]).unwrap();
        assert!(crop.x >= 0.55);
        assert!(crop.y >= 0.45);
        assert!(crop.x + crop.w <= 1.0);
        assert!(crop.y + crop.h <= 1.0);
    }

    #[test]
    fn deadzone_suppresses_micro_jitter_and_tracks_pan() {
        let raw = vec![
            (0.0, 0.50),
            (1.0, 0.51), // inside 0.03 deadzone -> held at 0.50
            (2.0, 0.49), // inside 0.03 deadzone -> held at 0.50
            (3.0, 0.80), // outside deadzone -> moves toward 0.80
        ];
        let smoothed = smooth_facetrack_keyframes(&raw, 0.5, 0.03);
        assert_eq!(smoothed[1].center_x, 0.50);
        assert_eq!(smoothed[2].center_x, 0.50);
        assert!((smoothed[3].center_x - 0.65).abs() < 1e-4);
    }

    #[test]
    fn builds_piecewise_ffmpeg_facetrack_expression() {
        let kfs = vec![
            FaceKeyframe {
                time_sec: 0.0,
                center_x: 0.2,
            },
            FaceKeyframe {
                time_sec: 5.0,
                center_x: 0.8,
            },
        ];
        let expr = build_facetrack_x_expr(&kfs, 608, 1920);
        assert!(expr.starts_with("if(lt(t,5.000),"));
        assert!(expr.contains("t-0.000"));
    }

    #[test]
    fn tracks_active_speaker_switch_left_to_right() {
        let w = 320u32;
        let h = 180u32;

        let make_frame = |left_mouth: u8, right_mouth: u8| -> Vec<u8> {
            let mut rgb = vec![20u8; (w * h * 3) as usize];
            // Left speaker face: x 30..80, y 40..100
            for py in 40..100 {
                for px in 30..80 {
                    let i = ((py * w + px) * 3) as usize;
                    let is_mouth = (75..95).contains(&py) && (42..68).contains(&px);
                    rgb[i] = if is_mouth { left_mouth } else { 215 };
                    rgb[i + 1] = 165;
                    rgb[i + 2] = 135;
                }
            }
            // Right speaker face: x 240..290, y 40..100
            for py in 40..100 {
                for px in 240..290 {
                    let i = ((py * w + px) * 3) as usize;
                    let is_mouth = (75..95).contains(&py) && (252..278).contains(&px);
                    rgb[i] = if is_mouth { right_mouth } else { 215 };
                    rgb[i + 1] = 165;
                    rgb[i + 2] = 135;
                }
            }
            rgb
        };

        let mut frames = Vec::new();
        for i in 0..4 {
            let m = if i % 2 == 0 { 160 } else { 245 }; // left speaks
            frames.push((i as f64 * 0.5, make_frame(m, 210)));
        }
        for i in 4..9 {
            let m = if i % 2 == 0 { 155 } else { 250 }; // right speaks
            frames.push((i as f64 * 0.5, make_frame(210, m)));
        }

        let (kfs, switches) = track_active_speaker_frames(&frames, w, h, "cut");
        assert!(!kfs.is_empty());
        assert!(kfs[0].center_x < 0.4, "started at {}", kfs[0].center_x);
        assert!(switches >= 1, "expected speaker switch, got {switches}");
        assert!(
            kfs.last().unwrap().center_x > 0.6,
            "ended at {}",
            kfs.last().unwrap().center_x
        );
    }

    #[test]
    fn builds_cut_and_smooth_speaker_expressions() {
        let kfs = vec![
            SpeakerKeyframe {
                time_sec: 0.0,
                center_x: 0.25,
                center_y: 0.5,
            },
            SpeakerKeyframe {
                time_sec: 2.5,
                center_x: 0.75,
                center_y: 0.5,
            },
        ];
        let cut = build_speaker_track_x_expr(&kfs, 608, 1920, "cut");
        assert_eq!(cut, "if(lt(t,2.500),176,1136)");

        let smooth = build_speaker_track_x_expr(&kfs, 608, 1920, "smooth");
        assert!(smooth.contains("+(960)*(t-0.000)/2.500"));
    }

    #[test]
    fn decodes_yunet_outputs_with_mouth_landmarks_and_nms() {
        let input_w = 320u32;
        let input_h = 180u32;
        let pad_w = 320u32;
        let pad_h = 192u32;
        let stride = 8u32;
        let cols = (pad_w / stride) as usize; // 40
        let rows = (pad_h / stride) as usize; // 24
        let cells = cols * rows;

        let mut cls = vec![0.0_f32; cells];
        let mut obj = vec![0.0_f32; cells];
        let mut bbox = vec![0.0_f32; cells * 4];
        let mut kps = vec![0.0_f32; cells * 10];

        // Primary face at cell (r=10, c=30) -> center ~(240, 80), size ~32x40
        let idx1 = 10 * cols + 30;
        cls[idx1] = 0.90;
        obj[idx1] = 0.90;
        bbox[idx1 * 4] = 0.0;
        bbox[idx1 * 4 + 1] = 0.0;
        bbox[idx1 * 4 + 2] = (32.0_f32 / stride as f32).ln();
        bbox[idx1 * 4 + 3] = (40.0_f32 / stride as f32).ln();
        // Mouth corners at y offset +1.5*8 (+12px), x offsets -0.8*8 and +0.8*8
        kps[idx1 * 10 + 6] = -0.8;
        kps[idx1 * 10 + 7] = 1.5;
        kps[idx1 * 10 + 8] = 0.8;
        kps[idx1 * 10 + 9] = 1.5;

        // Overlapping lower-score duplicate at adjacent cell (r=10, c=31) -> should be suppressed by NMS
        let idx2 = 10 * cols + 31;
        cls[idx2] = 0.70;
        obj[idx2] = 0.70;
        bbox[idx2 * 4 + 2] = (32.0_f32 / stride as f32).ln();
        bbox[idx2 * 4 + 3] = (40.0_f32 / stride as f32).ln();

        let outputs = [YunetStrideOutputs {
            stride,
            cls: &cls,
            obj: &obj,
            bbox: &bbox,
            kps: &kps,
        }];
        let dets = decode_yunet_outputs(&outputs, input_w, input_h, pad_w, pad_h, 0.60, 0.30);
        assert_eq!(dets.len(), 1, "expected overlapping box suppressed by NMS");
        let face = &dets[0];
        assert!((face.score - 0.90).abs() < 1e-4);
        assert!(((face.x + face.w * 0.5) - 0.75).abs() < 0.02);
        let mr = face.mouth_rect.expect("expected mouth_rect from landmarks");
        assert!(mr.x >= face.x && mr.x + mr.w <= face.x + face.w + 1e-4);
        assert!(mr.y > face.y + face.h * 0.5);
    }

    #[test]
    fn suggest_facecam_prefers_stationary_corner_over_transient_center_face() {
        let corner = FaceDetection {
            x: 0.75,
            y: 0.70,
            w: 0.12,
            h: 0.16,
            score: 0.85,
            mouth_rect: None,
        };
        let transient_center = FaceDetection {
            x: 0.42,
            y: 0.25,
            w: 0.16,
            h: 0.22,
            score: 0.95,
            mouth_rect: None,
        };
        let frames = vec![
            vec![transient_center.clone(), corner.clone()],
            vec![corner.clone()],
            vec![corner.clone()],
            vec![corner],
        ];
        let crop = suggest_facecam_crop(&frames).expect("corner facecam should win");
        assert!(crop.x > 0.55, "expected right-corner crop, got {}", crop.x);
        assert!(crop.y > 0.45, "expected bottom-corner crop, got {}", crop.y);
    }

    #[test]
    fn suggest_facecam_smaller_corner_webcam_beats_huge_center_face() {
        let corner_cam = FaceDetection {
            x: 0.04,
            y: 0.68,
            w: 0.11,
            h: 0.17,
            score: 0.62,
            mouth_rect: None,
        };
        let center_giant = FaceDetection {
            x: 0.32,
            y: 0.18,
            w: 0.34,
            h: 0.48,
            score: 0.94,
            mouth_rect: None,
        };
        let frames = vec![
            vec![center_giant.clone(), corner_cam.clone()],
            vec![center_giant.clone(), corner_cam.clone()],
            vec![center_giant, corner_cam.clone()],
            vec![corner_cam],
        ];
        let crop = suggest_facecam_crop(&frames).expect("small corner webcam should win");
        assert!(crop.x < 0.10, "expected left-corner crop, got {}", crop.x);
        assert!(crop.y > 0.50, "expected bottom-corner crop, got {}", crop.y);
    }

    #[test]
    fn tracks_speaker_using_landmark_mouth_rect() {
        let w = 320u32;
        let h = 180u32;

        let make_frame = |left_mouth: u8, right_mouth: u8| -> Vec<u8> {
            let mut rgb = vec![30u8; (w * h * 3) as usize];
            for py in 76..92 {
                for px in 54..74 {
                    let i = ((py * w + px) * 3) as usize;
                    rgb[i] = left_mouth;
                    rgb[i + 1] = left_mouth / 2;
                    rgb[i + 2] = left_mouth / 2;
                }
                for px in 246..266 {
                    let i = ((py * w + px) * 3) as usize;
                    rgb[i] = right_mouth;
                    rgb[i + 1] = right_mouth / 2;
                    rgb[i + 2] = right_mouth / 2;
                }
            }
            rgb
        };

        // Forehead area is static; only exact mouth_rect changes.
        let left_det = FaceDetection {
            x: 0.12,
            y: 0.20,
            w: 0.16,
            h: 0.35,
            score: 0.90,
            mouth_rect: Some(NormalizedRect {
                x: 54.0 / 320.0,
                y: 76.0 / 180.0,
                w: 20.0 / 320.0,
                h: 16.0 / 180.0,
            }),
        };
        let right_det = FaceDetection {
            x: 0.72,
            y: 0.20,
            w: 0.16,
            h: 0.35,
            score: 0.90,
            mouth_rect: Some(NormalizedRect {
                x: 246.0 / 320.0,
                y: 76.0 / 180.0,
                w: 20.0 / 320.0,
                h: 16.0 / 180.0,
            }),
        };

        let mut frames = Vec::new();
        let mut frame_dets = Vec::new();
        for i in 0..4 {
            let lm = if i % 2 == 0 { 80 } else { 220 };
            frames.push((i as f64 * 0.5, make_frame(lm, 140)));
            frame_dets.push(vec![left_det.clone(), right_det.clone()]);
        }
        for i in 4..8 {
            let rm = if i % 2 == 0 { 70 } else { 235 };
            frames.push((i as f64 * 0.5, make_frame(140, rm)));
            frame_dets.push(vec![left_det.clone(), right_det.clone()]);
        }

        let (kfs, switches) =
            track_active_speaker_with_detections(&frames, &frame_dets, w, h, "cut");
        assert!(!kfs.is_empty());
        assert!(kfs[0].center_x < 0.35, "started at {}", kfs[0].center_x);
        assert!(switches >= 1, "expected switch, got {switches}");
        assert!(
            kfs.last().unwrap().center_x > 0.65,
            "ended at {}",
            kfs.last().unwrap().center_x
        );
    }
}
