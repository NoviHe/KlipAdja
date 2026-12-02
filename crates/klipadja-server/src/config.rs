use klipadja_core::models::{AppSettings, GpuStatus, SystemProbe, ToolStatus};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub root_dir: PathBuf,
    pub bin_dir: PathBuf,
    pub data_dir: PathBuf,
    pub projects_dir: PathBuf,
    pub models_dir: PathBuf,
    pub db_path: PathBuf,
    pub settings_path: PathBuf,
}

fn is_portable_root(dir: &Path) -> bool {
    dir.join("frontend").join("dist").join("index.html").is_file() || dir.join("bin").is_dir()
}

fn resolve_root_dir(
    env_override: Option<std::ffi::OsString>,
    exe_dir: Option<&Path>,
    cwd: PathBuf,
) -> PathBuf {
    if let Some(val) = env_override {
        if !val.is_empty() {
            return PathBuf::from(val);
        }
    }
    if let Some(dir) = exe_dir {
        if is_portable_root(dir) {
            return dir.to_path_buf();
        }
    }
    cwd
}

impl AppPaths {
    pub fn discover() -> anyhow::Result<Self> {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf));
        let root_dir = resolve_root_dir(
            std::env::var_os("KLIPADJA_ROOT"),
            exe_dir.as_deref(),
            std::env::current_dir()?,
        );
        let bin_dir = root_dir.join("bin");
        let data_dir = root_dir.join("data");
        let projects_dir = data_dir.join("projects");
        let models_dir = data_dir.join("models");
        let db_path = data_dir.join("klipadja.db");
        let settings_path = data_dir.join("settings.json");

        std::fs::create_dir_all(&bin_dir)?;
        std::fs::create_dir_all(&projects_dir)?;
        std::fs::create_dir_all(&models_dir)?;

        Ok(Self {
            root_dir,
            bin_dir,
            data_dir,
            projects_dir,
            models_dir,
            db_path,
            settings_path,
        })
    }
}

pub fn load_settings(path: &Path) -> AppSettings {
    if let Ok(raw) = std::fs::read_to_string(path) {
        if let Ok(parsed) = serde_json::from_str::<AppSettings>(&raw) {
            return parsed;
        }
    }
    AppSettings::default()
}

pub fn save_settings(path: &Path, settings: &AppSettings) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(settings)?;
    std::fs::write(path, json)?;
    Ok(())
}

/// Resolves an external executable by checking:
/// 1. Explicit non-empty settings override path
/// 2. `<root>/bin/<exe_name>`
/// 3. System `PATH`
pub fn resolve_tool(override_path: &str, bin_dir: &Path, exe_name: &str) -> Option<(PathBuf, &'static str)> {
    let trimmed = override_path.trim();
    if !trimmed.is_empty() {
        let candidate = PathBuf::from(trimmed);
        if candidate.is_file() {
            return Some((candidate, "override"));
        }
    }

    let local_bin = bin_dir.join(exe_name);
    if local_bin.is_file() {
        return Some((local_bin, "bin"));
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(exe_name);
            if candidate.is_file() {
                return Some((candidate, "path"));
            }
        }
    }

    None
}

fn run_first_line(exe: &Path, args: &[&str]) -> Option<String> {
    let output = Command::new(exe).args(args).output().ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let text = if stdout.trim().is_empty() { stderr } else { stdout };
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(ToOwned::to_owned)
}

fn probe_tool(override_path: &str, bin_dir: &Path, exe_name: &str, version_args: &[&str]) -> ToolStatus {
    match resolve_tool(override_path, bin_dir, exe_name) {
        Some((path, source)) => {
            let version = run_first_line(&path, version_args);
            ToolStatus {
                available: true,
                path: Some(path.to_string_lossy().into_owned()),
                version,
                source: Some(source.to_string()),
            }
        }
        None => ToolStatus {
            available: false,
            path: None,
            version: None,
            source: None,
        },
    }
}

fn probe_nvenc(ffmpeg_path: Option<&str>) -> bool {
    let Some(path) = ffmpeg_path else {
        return false;
    };
    let Ok(output) = Command::new(path)
        .args(["-hide_banner", "-encoders"])
        .output()
    else {
        return false;
    };
    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout.contains("h264_nvenc")
}

fn probe_nvidia_smi() -> (Option<String>, Option<u32>, Option<String>) {
    let Ok(output) = Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,memory.total,driver_version",
            "--format=csv,noheader",
        ])
        .output()
    else {
        return (None, None, None);
    };
    if !output.status.success() {
        return (None, None, None);
    }
    let line = String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    if line.is_empty() {
        return (None, None, None);
    }
    let parts: Vec<&str> = line.split(',').map(str::trim).collect();
    let name = parts.first().filter(|s| !s.is_empty()).map(|s| (*s).to_string());
    let vram_mib = parts.get(1).and_then(|s| {
        s.split_whitespace()
            .next()
            .and_then(|n| n.parse::<u32>().ok())
    });
    let driver = parts.get(2).filter(|s| !s.is_empty()).map(|s| (*s).to_string());
    (name, vram_mib, driver)
}

fn list_whisper_models(models_dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(models_dir) else {
        return Vec::new();
    };
    let mut models: Vec<String> = entries
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if p.is_file() && p.extension().and_then(|ext| ext.to_str()) == Some("bin") {
                p.file_name().map(|n| n.to_string_lossy().into_owned())
            } else {
                None
            }
        })
        .collect();
    models.sort();
    models
}

fn list_face_models(models_dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(models_dir) else {
        return Vec::new();
    };
    let mut models: Vec<String> = entries
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if p.is_file()
                && p.extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("onnx"))
            {
                p.file_name().map(|n| n.to_string_lossy().into_owned())
            } else {
                None
            }
        })
        .collect();
    models.sort();
    models
}

pub fn probe_system(paths: &AppPaths, settings: &AppSettings) -> SystemProbe {
    let ffmpeg = probe_tool(&settings.ffmpeg_path, &paths.bin_dir, "ffmpeg.exe", &["-version"]);
    let ffprobe = probe_tool(&settings.ffprobe_path, &paths.bin_dir, "ffprobe.exe", &["-version"]);
    let yt_dlp = probe_tool(&settings.yt_dlp_path, &paths.bin_dir, "yt-dlp.exe", &["--version"]);
    let whisper_cli = probe_tool(
        &settings.whisper_cli_path,
        &paths.bin_dir,
        "whisper-cli.exe",
        &["--help"],
    );

    let (gpu_name, vram_mib, driver_version) = probe_nvidia_smi();
    let cuda_backend_present = whisper_cli
        .path
        .as_deref()
        .and_then(|p| Path::new(p).parent())
        .is_some_and(|dir| dir.join("ggml-cuda.dll").is_file())
        || paths.bin_dir.join("ggml-cuda.dll").is_file();
    let vulkan_dll_present = Path::new(r"C:\Windows\System32\vulkan-1.dll").is_file();
    let nvenc_available = probe_nvenc(ffmpeg.path.as_deref());

    SystemProbe {
        gpu: GpuStatus {
            name: gpu_name,
            vram_mib,
            driver_version,
            cuda_backend_present,
            vulkan_dll_present,
            nvenc_available,
        },
        ffmpeg,
        ffprobe,
        yt_dlp,
        whisper_cli,
        whisper_models: list_whisper_models(&paths.models_dir),
        face_models: list_face_models(&paths.models_dir),
        bin_dir: paths.bin_dir.to_string_lossy().into_owned(),
        data_dir: paths.data_dir.to_string_lossy().into_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::resolve_root_dir;
    use std::ffi::OsString;

    #[test]
    fn resolves_portable_exe_dir_when_dist_or_bin_present() {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_root = std::env::temp_dir().join(format!("klipadja_cfg_test_{stamp}"));
        let portable_dir = temp_root.join("portable");
        let cwd_dir = temp_root.join("cwd");
        std::fs::create_dir_all(portable_dir.join("frontend").join("dist")).unwrap();
        std::fs::write(portable_dir.join("frontend").join("dist").join("index.html"), "<html></html>").unwrap();
        std::fs::create_dir_all(&cwd_dir).unwrap();

        let resolved = resolve_root_dir(None, Some(&portable_dir), cwd_dir.clone());
        assert_eq!(resolved, portable_dir);

        let override_dir = temp_root.join("override");
        let resolved_override = resolve_root_dir(
            Some(OsString::from(override_dir.as_os_str())),
            Some(&portable_dir),
            cwd_dir,
        );
        assert_eq!(resolved_override, override_dir);

        let _ = std::fs::remove_dir_all(&temp_root);
    }

    #[test]
    fn falls_back_to_cwd_when_exe_dir_is_target_debug() {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let temp_root = std::env::temp_dir().join(format!("klipadja_cfg_cwd_{stamp}"));
        let debug_dir = temp_root.join("target").join("debug");
        let cwd_dir = temp_root.clone();
        std::fs::create_dir_all(&debug_dir).unwrap();

        let resolved = resolve_root_dir(Some(OsString::new()), Some(&debug_dir), cwd_dir.clone());
        assert_eq!(resolved, cwd_dir);

        let _ = std::fs::remove_dir_all(&temp_root);
    }
}
