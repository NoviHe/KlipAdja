use anyhow::{Context, Result};
use klipadja_core::facetrack::{
    decode_yunet_outputs, detect_face_regions_rgb, FaceDetection, YunetStrideOutputs,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use tract_onnx::prelude::*;

pub const DEFAULT_YUNET_MODEL: &str = "face_detection_yunet_2023mar.onnx";
pub const YUNET_INPUT_W: u32 = 320;
pub const YUNET_INPUT_H: u32 = 180;
pub const YUNET_SCORE_THRESHOLD: f32 = 0.50;
pub const YUNET_NMS_THRESHOLD: f32 = 0.30;

pub const FACECAM_INPUT_W: u32 = 640;
pub const FACECAM_INPUT_H: u32 = 360;
pub const FACECAM_SCORE_THRESHOLD: f32 = 0.42;

type YunetPlan = Arc<RunnableModel<TypedFact, Box<dyn TypedOp>>>;

#[derive(Debug, Clone, Copy)]
struct YunetIndices {
    cls_8: usize,
    cls_16: usize,
    cls_32: usize,
    obj_8: usize,
    obj_16: usize,
    obj_32: usize,
    bbox_8: usize,
    bbox_16: usize,
    bbox_32: usize,
    kps_8: usize,
    kps_16: usize,
    kps_32: usize,
}

pub struct YunetDetector {
    input_w: u32,
    input_h: u32,
    pad_w: u32,
    pad_h: u32,
    plan: YunetPlan,
    indices: YunetIndices,
}

type DetectorCache = HashMap<(PathBuf, u32, u32), Arc<YunetDetector>>;
static CACHED_DETECTOR: OnceLock<Mutex<DetectorCache>> = OnceLock::new();

fn pad_to_32(dim: u32) -> u32 {
    if dim == 0 {
        32
    } else {
        ((dim - 1) / 32 + 1) * 32
    }
}

/// Resolves an installed ONNX face detection model in `models_dir`.
/// Prefers `face_detection_yunet_2023mar.onnx`, then any `*yunet*.onnx`, then any `*.onnx`.
pub fn resolve_face_model_path(models_dir: &Path) -> Option<PathBuf> {
    let default_path = models_dir.join(DEFAULT_YUNET_MODEL);
    if default_path.is_file() {
        return Some(default_path);
    }

    let entries = std::fs::read_dir(models_dir).ok()?;
    let mut onnx_files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("onnx"))
        })
        .collect();
    onnx_files.sort();

    if let Some(yunet) = onnx_files.iter().find(|p| {
        p.file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.to_ascii_lowercase().contains("yunet"))
    }) {
        return Some(yunet.clone());
    }

    onnx_files.into_iter().next()
}

fn find_output_idx(labels: &HashMap<String, usize>, expected: &str) -> Result<usize> {
    labels
        .get(expected)
        .copied()
        .with_context(|| format!("YuNet ONNX model missing expected output '{expected}'"))
}

fn tv_to_f32_cow<'a>(tv: &'a TValue) -> Result<Vec<f32>> {
    let view = tv.to_plain_array_view::<f32>()?;
    Ok(if let Some(s) = view.as_slice() {
        s.to_vec()
    } else {
        view.iter().copied().collect()
    })
}

impl YunetDetector {
    pub fn load(model_path: &Path) -> Result<Self> {
        Self::load_for_size(model_path, YUNET_INPUT_W, YUNET_INPUT_H)
    }

    pub fn load_for_size(model_path: &Path, input_w: u32, input_h: u32) -> Result<Self> {
        if input_w < 32 || input_h < 32 {
            anyhow::bail!("YuNet input dimensions too small: {input_w}x{input_h}");
        }
        let pad_w = pad_to_32(input_w);
        let pad_h = pad_to_32(input_h);

        let model = tract_onnx::onnx()
            .with_ignore_value_info(true)
            .with_ignore_output_shapes(true)
            .model_for_path(model_path)
            .with_context(|| format!("Failed to read ONNX model {}", model_path.display()))?
            .with_input_fact(
                0,
                f32::fact([1usize, 3, pad_h as usize, pad_w as usize]).into(),
            )
            .context("Failed to bind YuNet NCHW input tensor shape")?;

        let mut labels = HashMap::new();
        for (idx, outlet) in model.output_outlets()?.iter().enumerate() {
            if let Some(label) = model.outlet_label(*outlet) {
                labels.insert(label.to_string(), idx);
            }
        }

        let indices = YunetIndices {
            cls_8: find_output_idx(&labels, "cls_8")?,
            cls_16: find_output_idx(&labels, "cls_16")?,
            cls_32: find_output_idx(&labels, "cls_32")?,
            obj_8: find_output_idx(&labels, "obj_8")?,
            obj_16: find_output_idx(&labels, "obj_16")?,
            obj_32: find_output_idx(&labels, "obj_32")?,
            bbox_8: find_output_idx(&labels, "bbox_8")?,
            bbox_16: find_output_idx(&labels, "bbox_16")?,
            bbox_32: find_output_idx(&labels, "bbox_32")?,
            kps_8: find_output_idx(&labels, "kps_8")?,
            kps_16: find_output_idx(&labels, "kps_16")?,
            kps_32: find_output_idx(&labels, "kps_32")?,
        };

        let runnable = model
            .into_optimized()
            .context("Failed to optimize YuNet ONNX graph")?
            .into_runnable()
            .context("Failed to build runnable YuNet ONNX plan")?;

        Ok(Self {
            input_w,
            input_h,
            pad_w,
            pad_h,
            plan: runnable,
            indices,
        })
    }

    pub fn detect_rgb(
        &self,
        rgb: &[u8],
        width: u32,
        height: u32,
        score_threshold: f32,
    ) -> Result<Vec<FaceDetection>> {
        if width != self.input_w || height != self.input_h {
            anyhow::bail!(
                "YuNet expects {}x{} frames, got {}x{}",
                self.input_w,
                self.input_h,
                width,
                height
            );
        }
        let expected_bytes = (width as usize) * (height as usize) * 3;
        if rgb.len() < expected_bytes {
            anyhow::bail!(
                "RGB buffer too short ({} < {})",
                rgb.len(),
                expected_bytes
            );
        }

        let pad_w = self.pad_w as usize;
        let pad_h = self.pad_h as usize;
        let plane_len = pad_w * pad_h;
        let mut nchw = vec![0.0_f32; 3 * plane_len];

        // OpenCV FaceDetectorYN expects NCHW in BGR channel order, raw 0..255 float pixels,
        // bottom/right-padded with zeros to multiples of 32.
        for y in 0..(height as usize) {
            let src_row = y * (width as usize) * 3;
            let dst_row = y * pad_w;
            for x in 0..(width as usize) {
                let s = src_row + x * 3;
                let d = dst_row + x;
                nchw[d] = rgb[s + 2] as f32; // B
                nchw[plane_len + d] = rgb[s + 1] as f32; // G
                nchw[2 * plane_len + d] = rgb[s] as f32; // R
            }
        }

        let input = Tensor::from_shape(&[1, 3, pad_h, pad_w], &nchw)?;
        let outputs = self.plan.run(tvec!(input.into()))?;

        let idx = &self.indices;
        let cls_8 = tv_to_f32_cow(&outputs[idx.cls_8])?;
        let obj_8 = tv_to_f32_cow(&outputs[idx.obj_8])?;
        let bbox_8 = tv_to_f32_cow(&outputs[idx.bbox_8])?;
        let kps_8 = tv_to_f32_cow(&outputs[idx.kps_8])?;

        let cls_16 = tv_to_f32_cow(&outputs[idx.cls_16])?;
        let obj_16 = tv_to_f32_cow(&outputs[idx.obj_16])?;
        let bbox_16 = tv_to_f32_cow(&outputs[idx.bbox_16])?;
        let kps_16 = tv_to_f32_cow(&outputs[idx.kps_16])?;

        let cls_32 = tv_to_f32_cow(&outputs[idx.cls_32])?;
        let obj_32 = tv_to_f32_cow(&outputs[idx.obj_32])?;
        let bbox_32 = tv_to_f32_cow(&outputs[idx.bbox_32])?;
        let kps_32 = tv_to_f32_cow(&outputs[idx.kps_32])?;

        let stride_outputs = [
            YunetStrideOutputs {
                stride: 8,
                cls: &cls_8,
                obj: &obj_8,
                bbox: &bbox_8,
                kps: &kps_8,
            },
            YunetStrideOutputs {
                stride: 16,
                cls: &cls_16,
                obj: &obj_16,
                bbox: &bbox_16,
                kps: &kps_16,
            },
            YunetStrideOutputs {
                stride: 32,
                cls: &cls_32,
                obj: &obj_32,
                bbox: &bbox_32,
                kps: &kps_32,
            },
        ];

        Ok(decode_yunet_outputs(
            &stride_outputs,
            self.input_w,
            self.input_h,
            self.pad_w,
            self.pad_h,
            score_threshold,
            YUNET_NMS_THRESHOLD,
        ))
    }
}

fn get_or_load_detector(
    models_dir: &Path,
    width: u32,
    height: u32,
) -> Result<Option<Arc<YunetDetector>>> {
    let Some(model_path) = resolve_face_model_path(models_dir) else {
        return Ok(None);
    };
    let key = (model_path.clone(), width, height);
    let cache = CACHED_DETECTOR.get_or_init(|| Mutex::new(HashMap::new()));
    {
        let guard = cache.lock().expect("detector cache lock");
        if let Some(detector) = guard.get(&key) {
            return Ok(Some(detector.clone()));
        }
    }

    let detector = Arc::new(YunetDetector::load_for_size(&model_path, width, height)?);
    let mut guard = cache.lock().expect("detector cache lock");
    guard.insert(key, detector.clone());
    Ok(Some(detector))
}

/// Runs YuNet ONNX face & landmark detection on sampled RGB24 frames with custom confidence
/// threshold, falling back to the pure-Rust skin-tone heuristic if no `.onnx` model is available.
pub fn detect_frames_with_threshold(
    models_dir: &Path,
    frames: &[(f64, Vec<u8>)],
    width: u32,
    height: u32,
    score_threshold: f32,
) -> (Vec<Vec<FaceDetection>>, &'static str) {
    if width >= 32 && height >= 32 {
        match get_or_load_detector(models_dir, width, height) {
            Ok(Some(detector)) => {
                let mut all = Vec::with_capacity(frames.len());
                let mut failed = false;
                for (_, rgb) in frames {
                    match detector.detect_rgb(rgb, width, height, score_threshold) {
                        Ok(dets) => all.push(dets),
                        Err(err) => {
                            tracing::warn!(
                                "YuNet inference failed; falling back to heuristic: {err}"
                            );
                            failed = true;
                            break;
                        }
                    }
                }
                if !failed {
                    return (all, "onnx_yunet");
                }
            }
            Ok(None) => {}
            Err(err) => {
                tracing::warn!("Failed to load YuNet ONNX model; using heuristic fallback: {err}");
            }
        }
    }

    let fallback = frames
        .iter()
        .map(|(_, rgb)| detect_face_regions_rgb(rgb, width, height))
        .collect();
    (fallback, "heuristic")
}

/// Runs YuNet ONNX face & landmark detection on sampled RGB24 frames using default threshold.
pub fn detect_frames(
    models_dir: &Path,
    frames: &[(f64, Vec<u8>)],
    width: u32,
    height: u32,
) -> (Vec<Vec<FaceDetection>>, &'static str) {
    detect_frames_with_threshold(models_dir, frames, width, height, YUNET_SCORE_THRESHOLD)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn falls_back_to_heuristic_when_no_onnx_model_exists() {
        let empty_dir =
            std::env::temp_dir().join(format!("klipadja_ai_empty_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&empty_dir).unwrap();

        let frames = vec![(0.0, vec![0u8; (320 * 180 * 3) as usize])];
        let (dets, engine) = detect_frames(&empty_dir, &frames, 320, 180);
        let _ = std::fs::remove_dir_all(&empty_dir);

        assert_eq!(engine, "heuristic");
        assert_eq!(dets.len(), 1);
    }

    #[test]
    fn loads_and_runs_bundled_yunet_model_if_present() {
        let models_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("data")
            .join("models");
        let model_path = models_dir.join(DEFAULT_YUNET_MODEL);
        if !model_path.is_file() {
            return;
        }
        let detector = YunetDetector::load(&model_path).expect("YuNet ONNX 320x180 load failed");
        let frames = vec![(0.0, vec![20u8; (320 * 180 * 3) as usize])];
        let direct = detector
            .detect_rgb(&frames[0].1, 320, 180, YUNET_SCORE_THRESHOLD)
            .expect("YuNet detect_rgb failed");
        let (dets, engine) = detect_frames(&models_dir, &frames, 320, 180);
        assert_eq!(engine, "onnx_yunet");
        assert_eq!(dets.len(), 1);
        assert_eq!(dets[0].len(), direct.len());
    }

    #[test]
    fn loads_and_runs_high_res_640x360_yunet_for_facecam_if_present() {
        let models_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("data")
            .join("models");
        let model_path = models_dir.join(DEFAULT_YUNET_MODEL);
        if !model_path.is_file() {
            return;
        }
        let detector = YunetDetector::load_for_size(&model_path, FACECAM_INPUT_W, FACECAM_INPUT_H)
            .expect("YuNet ONNX 640x360 load failed");
        let frames = vec![(
            0.0,
            vec![20u8; (FACECAM_INPUT_W * FACECAM_INPUT_H * 3) as usize],
        )];
        let direct = detector
            .detect_rgb(
                &frames[0].1,
                FACECAM_INPUT_W,
                FACECAM_INPUT_H,
                FACECAM_SCORE_THRESHOLD,
            )
            .expect("YuNet 640x360 detect_rgb failed");
        let (dets, engine) = detect_frames_with_threshold(
            &models_dir,
            &frames,
            FACECAM_INPUT_W,
            FACECAM_INPUT_H,
            FACECAM_SCORE_THRESHOLD,
        );
        assert_eq!(engine, "onnx_yunet");
        assert_eq!(dets.len(), 1);
        assert_eq!(dets[0].len(), direct.len());
    }
}
