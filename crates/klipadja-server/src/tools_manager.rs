use crate::config::{probe_system, AppPaths};
use chrono::Utc;
use klipadja_core::models::AppSettings;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::sync::RwLock;

const USER_AGENT: &str = "KlipAdja-Setup/0.1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolUpdateItem {
    pub id: String,
    pub name: String,
    pub installed: bool,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub size_bytes: Option<u64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolsUpdateCheckResponse {
    pub checked_at: String,
    pub tools: Vec<ToolUpdateItem>,
    pub missing_required: Vec<String>,
    pub updates_available: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolDownloadProgress {
    pub id: String,
    pub status: String,
    pub progress: f32,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub message: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct InstallToolRequest {
    pub id: String,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    size: u64,
    browser_download_url: String,
}

#[derive(Debug, Clone)]
struct ResolvedAsset {
    version: String,
    asset_name: String,
    download_url: String,
    size_bytes: u64,
}

pub fn manifest_path(paths: &AppPaths) -> PathBuf {
    paths.data_dir.join("tools-manifest.json")
}

pub fn load_manifest(path: &Path) -> HashMap<String, String> {
    if let Ok(raw) = std::fs::read_to_string(path) {
        if let Ok(parsed) = serde_json::from_str::<HashMap<String, String>>(&raw) {
            return parsed;
        }
    }
    HashMap::new()
}

pub fn save_manifest(path: &Path, map: &HashMap<String, String>) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(map)?;
    std::fs::write(path, json)?;
    Ok(())
}

pub fn normalize_version(raw: &str) -> String {
    raw.trim()
        .trim_start_matches('v')
        .trim_start_matches('V')
        .to_string()
}

pub fn parse_ffmpeg_version(first_line: &str) -> Option<String> {
    let after = first_line
        .trim()
        .strip_prefix("ffmpeg version ")
        .or_else(|| first_line.trim().strip_prefix("ffprobe version "))?;
    let token = after.split_whitespace().next()?.trim();
    if token.is_empty() {
        return None;
    }
    if token.chars().next().is_some_and(|c| c.is_ascii_digit()) {
        return token.split('-').next().map(ToOwned::to_owned);
    }
    Some(token.to_string())
}

pub fn parse_yt_dlp_version(first_line: &str) -> Option<String> {
    let trimmed = normalize_version(first_line);
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

fn build_http_client(timeout_secs: u64) -> anyhow::Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(timeout_secs))
        .build()?)
}

async fn fetch_ffmpeg_latest(client: &reqwest::Client) -> Result<ResolvedAsset, String> {
    let resp = client
        .get("https://api.github.com/repos/GyanD/codexffmpeg/releases/latest")
        .send()
        .await
        .map_err(|e| format!("FFmpeg check failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API HTTP {}", resp.status()));
    }
    let rel: GitHubRelease = resp
        .json()
        .await
        .map_err(|e| format!("Invalid FFmpeg release JSON: {e}"))?;
    let asset = rel
        .assets
        .into_iter()
        .find(|a| a.name.ends_with("-essentials_build.zip"))
        .ok_or_else(|| "FFmpeg essentials zip asset not found in latest release".to_string())?;
    Ok(ResolvedAsset {
        version: normalize_version(&rel.tag_name),
        asset_name: asset.name,
        download_url: asset.browser_download_url,
        size_bytes: asset.size,
    })
}

async fn fetch_yt_dlp_latest(client: &reqwest::Client) -> Result<ResolvedAsset, String> {
    let resp = client
        .get("https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest")
        .send()
        .await
        .map_err(|e| format!("yt-dlp check failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("GitHub API HTTP {}", resp.status()));
    }
    let rel: GitHubRelease = resp
        .json()
        .await
        .map_err(|e| format!("Invalid yt-dlp release JSON: {e}"))?;
    let asset = rel
        .assets
        .into_iter()
        .find(|a| a.name.eq_ignore_ascii_case("yt-dlp.exe"))
        .ok_or_else(|| "yt-dlp.exe asset not found in latest release".to_string())?;
    Ok(ResolvedAsset {
        version: normalize_version(&rel.tag_name),
        asset_name: asset.name,
        download_url: asset.browser_download_url,
        size_bytes: asset.size,
    })
}

async fn fetch_whisper_latest(
    client: &reqwest::Client,
) -> (Result<ResolvedAsset, String>, Result<ResolvedAsset, String>) {
    let resp = match client
        .get("https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let msg = format!("whisper.cpp check failed: {e}");
            return (Err(msg.clone()), Err(msg));
        }
    };
    if !resp.status().is_success() {
        let msg = format!("GitHub API HTTP {}", resp.status());
        return (Err(msg.clone()), Err(msg));
    }
    let releases: Vec<GitHubRelease> = match resp.json().await {
        Ok(r) => r,
        Err(e) => {
            let msg = format!("Invalid whisper.cpp release JSON: {e}");
            return (Err(msg.clone()), Err(msg));
        }
    };

    let mut cpu_res: Option<ResolvedAsset> = None;
    let mut cuda_res: Option<ResolvedAsset> = None;
    for rel in releases {
        let ver = normalize_version(&rel.tag_name);
        for asset in rel.assets {
            if cpu_res.is_none() && asset.name.eq_ignore_ascii_case("whisper-bin-x64.zip") {
                cpu_res = Some(ResolvedAsset {
                    version: ver.clone(),
                    asset_name: asset.name,
                    download_url: asset.browser_download_url,
                    size_bytes: asset.size,
                });
            } else if cuda_res.is_none()
                && asset.name.starts_with("whisper-bin-win-cuda-")
                && asset.name.ends_with("-x64.zip")
            {
                cuda_res = Some(ResolvedAsset {
                    version: ver.clone(),
                    asset_name: asset.name,
                    download_url: asset.browser_download_url,
                    size_bytes: asset.size,
                });
            }
        }
        if cpu_res.is_some() && cuda_res.is_some() {
            break;
        }
    }

    (
        cpu_res.ok_or_else(|| "whisper-bin-x64.zip not found in recent releases".to_string()),
        cuda_res.ok_or_else(|| {
            "whisper-bin-win-cuda-*-x64.zip not found in recent releases".to_string()
        }),
    )
}

pub async fn check_tools_updates(
    paths: &AppPaths,
    settings: &AppSettings,
) -> ToolsUpdateCheckResponse {
    let paths_c = paths.clone();
    let settings_c = settings.clone();
    let probe = tokio::task::spawn_blocking(move || probe_system(&paths_c, &settings_c))
        .await
        .expect("probe task panicked");
    let manifest = load_manifest(&manifest_path(paths));

    let (ffmpeg_res, yt_res, (whisper_cpu_res, whisper_cuda_res)) =
        match build_http_client(10) {
            Ok(client) => tokio::join!(
                fetch_ffmpeg_latest(&client),
                fetch_yt_dlp_latest(&client),
                fetch_whisper_latest(&client)
            ),
            Err(e) => {
                let msg = format!("HTTP client error: {e}");
                (
                    Err(msg.clone()),
                    Err(msg.clone()),
                    (Err(msg.clone()), Err(msg)),
                )
            }
        };

    let mut tools = Vec::new();
    let mut updates_available = Vec::new();

    // FFmpeg & FFprobe
    let ffmpeg_installed = probe.ffmpeg.available && probe.ffprobe.available;
    let ffmpeg_local_ver = if ffmpeg_installed {
        manifest.get("ffmpeg").cloned().or_else(|| {
            probe
                .ffmpeg
                .version
                .as_deref()
                .and_then(parse_ffmpeg_version)
        })
    } else {
        None
    };
    let ffmpeg_item = match ffmpeg_res {
        Ok(asset) => {
            let upd = ffmpeg_installed
                && ffmpeg_local_ver
                    .as_deref()
                    .is_some_and(|local| normalize_version(local) != asset.version);
            if upd {
                updates_available.push("ffmpeg".to_string());
            }
            ToolUpdateItem {
                id: "ffmpeg".to_string(),
                name: "FFmpeg & FFprobe".to_string(),
                installed: ffmpeg_installed,
                installed_version: ffmpeg_local_ver,
                latest_version: Some(asset.version),
                update_available: upd,
                download_url: Some(asset.download_url),
                asset_name: Some(asset.asset_name),
                size_bytes: Some(asset.size_bytes),
                error: None,
            }
        }
        Err(err) => ToolUpdateItem {
            id: "ffmpeg".to_string(),
            name: "FFmpeg & FFprobe".to_string(),
            installed: ffmpeg_installed,
            installed_version: ffmpeg_local_ver,
            latest_version: None,
            update_available: false,
            download_url: None,
            asset_name: None,
            size_bytes: None,
            error: Some(err),
        },
    };
    tools.push(ffmpeg_item);

    // yt-dlp
    let yt_installed = probe.yt_dlp.available;
    let yt_local_ver = if yt_installed {
        manifest
            .get("yt_dlp")
            .cloned()
            .or_else(|| probe.yt_dlp.version.as_deref().and_then(parse_yt_dlp_version))
    } else {
        None
    };
    let yt_item = match yt_res {
        Ok(asset) => {
            let upd = yt_installed
                && yt_local_ver
                    .as_deref()
                    .is_some_and(|local| normalize_version(local) != asset.version);
            if upd {
                updates_available.push("yt_dlp".to_string());
            }
            ToolUpdateItem {
                id: "yt_dlp".to_string(),
                name: "yt-dlp".to_string(),
                installed: yt_installed,
                installed_version: yt_local_ver,
                latest_version: Some(asset.version),
                update_available: upd,
                download_url: Some(asset.download_url),
                asset_name: Some(asset.asset_name),
                size_bytes: Some(asset.size_bytes),
                error: None,
            }
        }
        Err(err) => ToolUpdateItem {
            id: "yt_dlp".to_string(),
            name: "yt-dlp".to_string(),
            installed: yt_installed,
            installed_version: yt_local_ver,
            latest_version: None,
            update_available: false,
            download_url: None,
            asset_name: None,
            size_bytes: None,
            error: Some(err),
        },
    };
    tools.push(yt_item);

    // whisper-cli (CPU) & (CUDA GPU)
    let whisper_installed = probe.whisper_cli.available;
    let cuda_manifest_ver = manifest.get("whisper_cli_cuda").cloned();
    let cpu_manifest_ver = manifest.get("whisper_cli").cloned();

    let whisper_cpu_item = match whisper_cpu_res {
        Ok(asset) => {
            let upd = whisper_installed
                && cuda_manifest_ver.is_none()
                && cpu_manifest_ver
                    .as_deref()
                    .is_some_and(|local| normalize_version(local) != asset.version);
            if upd {
                updates_available.push("whisper_cli".to_string());
            }
            ToolUpdateItem {
                id: "whisper_cli".to_string(),
                name: "whisper-cli (CPU)".to_string(),
                installed: whisper_installed,
                installed_version: cpu_manifest_ver.clone(),
                latest_version: Some(asset.version),
                update_available: upd,
                download_url: Some(asset.download_url),
                asset_name: Some(asset.asset_name),
                size_bytes: Some(asset.size_bytes),
                error: None,
            }
        }
        Err(err) => ToolUpdateItem {
            id: "whisper_cli".to_string(),
            name: "whisper-cli (CPU)".to_string(),
            installed: whisper_installed,
            installed_version: cpu_manifest_ver.clone(),
            latest_version: None,
            update_available: false,
            download_url: None,
            asset_name: None,
            size_bytes: None,
            error: Some(err),
        },
    };
    tools.push(whisper_cpu_item);

    let cuda_installed = whisper_installed && probe.gpu.cuda_backend_present;
    let whisper_cuda_item = match whisper_cuda_res {
        Ok(asset) => {
            let upd = cuda_installed
                && cuda_manifest_ver
                    .as_deref()
                    .is_some_and(|local| normalize_version(local) != asset.version);
            if upd {
                updates_available.push("whisper_cli_cuda".to_string());
            }
            ToolUpdateItem {
                id: "whisper_cli_cuda".to_string(),
                name: "whisper-cli (CUDA GPU)".to_string(),
                installed: cuda_installed,
                installed_version: cuda_manifest_ver,
                latest_version: Some(asset.version),
                update_available: upd,
                download_url: Some(asset.download_url),
                asset_name: Some(asset.asset_name),
                size_bytes: Some(asset.size_bytes),
                error: None,
            }
        }
        Err(err) => ToolUpdateItem {
            id: "whisper_cli_cuda".to_string(),
            name: "whisper-cli (CUDA GPU)".to_string(),
            installed: cuda_installed,
            installed_version: cuda_manifest_ver,
            latest_version: None,
            update_available: false,
            download_url: None,
            asset_name: None,
            size_bytes: None,
            error: Some(err),
        },
    };
    tools.push(whisper_cuda_item);

    let mut missing_required = Vec::new();
    if !probe.ffmpeg.available {
        missing_required.push("ffmpeg".to_string());
    }
    if !probe.ffprobe.available {
        missing_required.push("ffprobe".to_string());
    }
    if !probe.yt_dlp.available {
        missing_required.push("yt_dlp".to_string());
    }
    if !probe.whisper_cli.available {
        missing_required.push("whisper_cli".to_string());
    }
    if probe.whisper_models.is_empty() {
        missing_required.push("whisper_model".to_string());
    }

    ToolsUpdateCheckResponse {
        checked_at: Utc::now().to_rfc3339(),
        tools,
        missing_required,
        updates_available,
    }
}

pub fn is_supported_tool_id(id: &str) -> bool {
    matches!(
        id,
        "ffmpeg"
            | "yt_dlp"
            | "whisper_cli"
            | "whisper_cli_cuda"
            | "model_whisper_base"
            | "model_whisper_small"
            | "model_whisper_medium"
            | "model_whisper_large_v3_turbo"
            | "model_face_yunet"
    )
}

async fn set_progress(
    downloads: &Arc<RwLock<HashMap<String, ToolDownloadProgress>>>,
    id: &str,
    progress: ToolDownloadProgress,
) {
    downloads.write().await.insert(id.to_string(), progress);
}

async fn stream_download_to_file(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    id: &str,
    label: &str,
    downloads: &Arc<RwLock<HashMap<String, ToolDownloadProgress>>>,
) -> anyhow::Result<()> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let mut resp = client.get(url).send().await?.error_for_status()?;
    let total_bytes = resp.content_length();

    let mut file = tokio::fs::File::create(dest).await?;
    let mut downloaded_bytes: u64 = 0;
    let mut last_report_bytes: u64 = 0;

    while let Some(chunk) = resp.chunk().await? {
        file.write_all(&chunk).await?;
        downloaded_bytes += chunk.len() as u64;

        if downloaded_bytes - last_report_bytes >= 64 * 1024
            || total_bytes.is_some_and(|t| downloaded_bytes >= t)
        {
            last_report_bytes = downloaded_bytes;
            let pct = total_bytes
                .filter(|&t| t > 0)
                .map(|t| ((downloaded_bytes as f64 / t as f64) * 100.0).min(100.0) as f32)
                .unwrap_or(0.0);
            set_progress(
                downloads,
                id,
                ToolDownloadProgress {
                    id: id.to_string(),
                    status: "downloading".to_string(),
                    progress: pct,
                    downloaded_bytes,
                    total_bytes,
                    message: Some(format!("Downloading {label}...")),
                    error: None,
                },
            )
            .await;
        }
    }

    file.flush().await?;
    Ok(())
}

fn extract_zip_archive(zip_path: &Path, dest_dir: &Path) -> anyhow::Result<()> {
    if dest_dir.exists() {
        let _ = std::fs::remove_dir_all(dest_dir);
    }
    std::fs::create_dir_all(dest_dir)?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        if let Ok(out) = std::process::Command::new("tar.exe")
            .arg("-xf")
            .arg(zip_path)
            .arg("-C")
            .arg(dest_dir)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if out.status.success() {
                return Ok(());
            }
        }

        let z = zip_path.to_string_lossy().replace('\'', "''");
        let d = dest_dir.to_string_lossy().replace('\'', "''");
        let ps = format!(
            "Expand-Archive -LiteralPath '{z}' -DestinationPath '{d}' -Force"
        );
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps])
            .creation_flags(CREATE_NO_WINDOW)
            .output()?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            anyhow::bail!("Zip extraction failed: {stderr}");
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let out = std::process::Command::new("unzip")
            .arg("-o")
            .arg(zip_path)
            .arg("-d")
            .arg(dest_dir)
            .output()?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            anyhow::bail!("Zip extraction failed: {stderr}");
        }
    }

    Ok(())
}

fn collect_files_recursive(dir: &Path, out: &mut Vec<PathBuf>) -> anyhow::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() {
            collect_files_recursive(&path, out)?;
        } else if path.is_file() {
            out.push(path);
        }
    }
    Ok(())
}

fn should_copy_whisper_file(file_name_lower: &str, include_cuda: bool) -> bool {
    if file_name_lower == "whisper-cli.exe"
        || file_name_lower == "whisper.dll"
        || (file_name_lower.starts_with("ggml") && file_name_lower.ends_with(".dll"))
    {
        if !include_cuda && file_name_lower.contains("cuda") {
            return false;
        }
        return true;
    }
    if include_cuda
        && file_name_lower.ends_with(".dll")
        && (file_name_lower.starts_with("cublas")
            || file_name_lower.starts_with("cudart")
            || file_name_lower.starts_with("nvrtc")
            || file_name_lower.starts_with("nvblas"))
    {
        return true;
    }
    false
}

async fn execute_install(
    id: &str,
    paths: &AppPaths,
    downloads: &Arc<RwLock<HashMap<String, ToolDownloadProgress>>>,
) -> anyhow::Result<()> {
    let client = build_http_client(1800)?;
    let tmp_root = paths.data_dir.join(".tmp");
    std::fs::create_dir_all(&tmp_root)?;
    std::fs::create_dir_all(&paths.bin_dir)?;
    std::fs::create_dir_all(&paths.models_dir)?;

    let part_path = tmp_root.join(format!("{id}.part"));
    let extract_dir = tmp_root.join(format!("{id}_extract"));

    let res: anyhow::Result<()> = async {
        match id {
            "ffmpeg" => {
                let api_client = build_http_client(20)?;
                let asset = fetch_ffmpeg_latest(&api_client)
                    .await
                    .map_err(|e| anyhow::anyhow!(e))?;
                stream_download_to_file(
                    &client,
                    &asset.download_url,
                    &part_path,
                    id,
                    "FFmpeg & FFprobe",
                    downloads,
                )
                .await?;
                set_progress(
                    downloads,
                    id,
                    ToolDownloadProgress {
                        id: id.to_string(),
                        status: "extracting".to_string(),
                        progress: 100.0,
                        downloaded_bytes: asset.size_bytes,
                        total_bytes: Some(asset.size_bytes),
                        message: Some("Extracting ffmpeg.exe & ffprobe.exe...".to_string()),
                        error: None,
                    },
                )
                .await;

                let p_c = part_path.clone();
                let e_c = extract_dir.clone();
                let bin_c = paths.bin_dir.clone();
                tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
                    extract_zip_archive(&p_c, &e_c)?;
                    let mut files = Vec::new();
                    collect_files_recursive(&e_c, &mut files)?;
                    let mut copied_ffmpeg = false;
                    let mut copied_ffprobe = false;
                    for f in files {
                        let Some(name) = f.file_name().and_then(|n| n.to_str()) else {
                            continue;
                        };
                        if name.eq_ignore_ascii_case("ffmpeg.exe") {
                            std::fs::copy(&f, bin_c.join("ffmpeg.exe"))?;
                            copied_ffmpeg = true;
                        } else if name.eq_ignore_ascii_case("ffprobe.exe") {
                            std::fs::copy(&f, bin_c.join("ffprobe.exe"))?;
                            copied_ffprobe = true;
                        }
                    }
                    if !copied_ffmpeg || !copied_ffprobe {
                        anyhow::bail!("ffmpeg.exe or ffprobe.exe not found inside archive");
                    }
                    Ok(())
                })
                .await??;

                let mpath = manifest_path(paths);
                let mut m = load_manifest(&mpath);
                m.insert("ffmpeg".to_string(), asset.version);
                save_manifest(&mpath, &m)?;
            }
            "yt_dlp" => {
                let api_client = build_http_client(20)?;
                let asset = fetch_yt_dlp_latest(&api_client)
                    .await
                    .map_err(|e| anyhow::anyhow!(e))?;
                stream_download_to_file(
                    &client,
                    &asset.download_url,
                    &part_path,
                    id,
                    "yt-dlp.exe",
                    downloads,
                )
                .await?;
                let dest = paths.bin_dir.join("yt-dlp.exe");
                std::fs::copy(&part_path, &dest)?;

                let mpath = manifest_path(paths);
                let mut m = load_manifest(&mpath);
                m.insert("yt_dlp".to_string(), asset.version);
                save_manifest(&mpath, &m)?;
            }
            "whisper_cli" | "whisper_cli_cuda" => {
                let include_cuda = id == "whisper_cli_cuda";
                let api_client = build_http_client(20)?;
                let (cpu_res, cuda_res) = fetch_whisper_latest(&api_client).await;
                let asset = if include_cuda { cuda_res } else { cpu_res }
                    .map_err(|e| anyhow::anyhow!(e))?;
                let label = if include_cuda {
                    "whisper-cli (CUDA GPU)"
                } else {
                    "whisper-cli (CPU)"
                };
                stream_download_to_file(
                    &client,
                    &asset.download_url,
                    &part_path,
                    id,
                    label,
                    downloads,
                )
                .await?;
                set_progress(
                    downloads,
                    id,
                    ToolDownloadProgress {
                        id: id.to_string(),
                        status: "extracting".to_string(),
                        progress: 100.0,
                        downloaded_bytes: asset.size_bytes,
                        total_bytes: Some(asset.size_bytes),
                        message: Some(format!("Extracting {label}...")),
                        error: None,
                    },
                )
                .await;

                let p_c = part_path.clone();
                let e_c = extract_dir.clone();
                let bin_c = paths.bin_dir.clone();
                tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
                    extract_zip_archive(&p_c, &e_c)?;
                    let mut files = Vec::new();
                    collect_files_recursive(&e_c, &mut files)?;
                    let mut copied_exe = false;
                    for f in files {
                        let Some(name) = f.file_name().and_then(|n| n.to_str()) else {
                            continue;
                        };
                        let lower = name.to_ascii_lowercase();
                        if should_copy_whisper_file(&lower, include_cuda) {
                            std::fs::copy(&f, bin_c.join(name))?;
                            if lower == "whisper-cli.exe" {
                                copied_exe = true;
                            }
                        }
                    }
                    if !copied_exe {
                        anyhow::bail!("whisper-cli.exe not found inside archive");
                    }
                    Ok(())
                })
                .await??;

                let mpath = manifest_path(paths);
                let mut m = load_manifest(&mpath);
                if include_cuda {
                    m.insert("whisper_cli_cuda".to_string(), asset.version.clone());
                    m.insert("whisper_cli".to_string(), asset.version);
                } else {
                    m.remove("whisper_cli_cuda");
                    m.insert("whisper_cli".to_string(), asset.version);
                }
                save_manifest(&mpath, &m)?;
            }
            "model_whisper_base"
            | "model_whisper_small"
            | "model_whisper_medium"
            | "model_whisper_large_v3_turbo"
            | "model_face_yunet" => {
                let (url, filename, label) = match id {
                    "model_whisper_base" => (
                        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin",
                        "ggml-base-q5_1.bin",
                        "Whisper Base Q5",
                    ),
                    "model_whisper_small" => (
                        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
                        "ggml-small-q5_1.bin",
                        "Whisper Small Q5",
                    ),
                    "model_whisper_medium" => (
                        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium-q5_0.bin",
                        "ggml-medium-q5_0.bin",
                        "Whisper Medium Q5",
                    ),
                    "model_whisper_large_v3_turbo" => (
                        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
                        "ggml-large-v3-turbo-q5_0.bin",
                        "Whisper Large-v3-Turbo Q5",
                    ),
                    _ => (
                        "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx",
                        "face_detection_yunet_2023mar.onnx",
                        "YuNet Face Detection",
                    ),
                };
                stream_download_to_file(&client, url, &part_path, id, label, downloads).await?;
                let dest = paths.models_dir.join(filename);
                if dest.exists() {
                    let _ = std::fs::remove_file(&dest);
                }
                if std::fs::rename(&part_path, &dest).is_err() {
                    std::fs::copy(&part_path, &dest)?;
                }
            }
            other => anyhow::bail!("Unknown tool/model id: {other}"),
        }
        Ok(())
    }
    .await;

    let _ = std::fs::remove_file(&part_path);
    let _ = std::fs::remove_dir_all(&extract_dir);
    res
}

pub async fn start_tool_install(
    id: String,
    paths: AppPaths,
    downloads: Arc<RwLock<HashMap<String, ToolDownloadProgress>>>,
) -> ToolDownloadProgress {
    {
        let guard = downloads.read().await;
        if let Some(existing) = guard.get(&id) {
            if existing.status == "downloading" || existing.status == "extracting" {
                return existing.clone();
            }
        }
    }

    let initial = ToolDownloadProgress {
        id: id.clone(),
        status: "downloading".to_string(),
        progress: 0.0,
        downloaded_bytes: 0,
        total_bytes: None,
        message: Some("Starting download...".to_string()),
        error: None,
    };
    set_progress(&downloads, &id, initial.clone()).await;

    let downloads_bg = downloads.clone();
    let id_bg = id.clone();
    tokio::spawn(async move {
        match execute_install(&id_bg, &paths, &downloads_bg).await {
            Ok(()) => {
                let prev = downloads_bg.read().await.get(&id_bg).cloned();
                let final_bytes = prev
                    .as_ref()
                    .and_then(|p| p.total_bytes.or(Some(p.downloaded_bytes)))
                    .unwrap_or(0);
                set_progress(
                    &downloads_bg,
                    &id_bg,
                    ToolDownloadProgress {
                        id: id_bg.clone(),
                        status: "done".to_string(),
                        progress: 100.0,
                        downloaded_bytes: final_bytes,
                        total_bytes: Some(final_bytes),
                        message: Some("Installed successfully".to_string()),
                        error: None,
                    },
                )
                .await;
            }
            Err(err) => {
                set_progress(
                    &downloads_bg,
                    &id_bg,
                    ToolDownloadProgress {
                        id: id_bg.clone(),
                        status: "error".to_string(),
                        progress: 0.0,
                        downloaded_bytes: 0,
                        total_bytes: None,
                        message: None,
                        error: Some(err.to_string()),
                    },
                )
                .await;
            }
        }
    });

    initial
}

#[cfg(test)]
mod tests {
    use super::{
        load_manifest, parse_ffmpeg_version, parse_yt_dlp_version, save_manifest,
        should_copy_whisper_file,
    };
    use std::collections::HashMap;

    #[test]
    fn parses_ffmpeg_and_yt_dlp_versions() {
        assert_eq!(
            parse_ffmpeg_version(
                "ffmpeg version 9.1-essentials_build-www.gyan.dev Copyright (c) 2000-2026"
            ),
            Some("9.1".to_string())
        );
        assert_eq!(
            parse_ffmpeg_version("ffmpeg version N-118000-gabcdef Copyright"),
            Some("N-118000-gabcdef".to_string())
        );
        assert_eq!(parse_yt_dlp_version("  2026.11.23  "), Some("2026.11.23".to_string()));
    }

    #[test]
    fn manifest_round_trips() {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("klipadja_manifest_test_{stamp}"));
        let file = dir.join("tools-manifest.json");
        let mut map = HashMap::new();
        map.insert("ffmpeg".to_string(), "9.1".to_string());
        map.insert("yt_dlp".to_string(), "2026.11.23".to_string());
        save_manifest(&file, &map).unwrap();
        let loaded = load_manifest(&file);
        assert_eq!(loaded.get("ffmpeg").map(String::as_str), Some("9.1"));
        assert_eq!(loaded.get("yt_dlp").map(String::as_str), Some("2026.11.23"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn filters_whisper_runtime_files_for_cpu_vs_cuda() {
        assert!(should_copy_whisper_file("whisper-cli.exe", false));
        assert!(should_copy_whisper_file("whisper.dll", false));
        assert!(should_copy_whisper_file("ggml-base.dll", false));
        assert!(!should_copy_whisper_file("ggml-cuda.dll", false));
        assert!(!should_copy_whisper_file("cublas64_12.dll", false));

        assert!(should_copy_whisper_file("ggml-cuda.dll", true));
        assert!(should_copy_whisper_file("cublas64_12.dll", true));
        assert!(should_copy_whisper_file("cudart64_12.dll", true));
        assert!(!should_copy_whisper_file("llama.dll", true));
        assert!(!should_copy_whisper_file("sdl2.dll", true));
    }
}
