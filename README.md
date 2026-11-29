# KlipAdja

Clean-room, open-source (MIT) local YouTube-to-Shorts/Reels/TikTok clipper written in **Rust** (`axum` + **Tauri v2**) and **React + TypeScript**.

## Key Features
- **GPU Transcription (No CUDA SDK Needed):** Spawns prebuilt `whisper-cli.exe` (`whisper.cpp` CUDA 12 or Vulkan Windows release) with GGML models, parses `-ojf` word-level timestamps & live progress, and releases 100% of GPU VRAM immediately on completion.
- **Pre-Render Clip Studio (9:16):** Review clips, trim start/end, edit transcript typos, drag/resize **Facecam-on-Top** dual crops (`top_crop` + `bottom_crop`, split slider, divider bar, corner presets, auto **Detect Facecam**, **Apply to All / Selected**), toggle Shorts/TikTok/Reels safe zones, and preview live word-highlighted captions *before* rendering.
- **Unlimited ("Infinite") Clips:** Sliding-window discovery (offline heatmap/RMS heuristic, local Ollama, or BYOK OpenAI-compatible LLM) plus unlimited manual In/Out clipping with zero artificial 10-clip caps.
- **NVENC Batch Export:** Sequential `tokio` render queue generating deterministic FFmpeg `filter_complex` graphs (`facecam_top`, `full_vertical`, `blur_fill`, `auto_facetrack`) and `.ass` word-highlighted subtitles using `h264_nvenc` (automatic fallback to `libx264`).

## External Tools (`bin/` & `data/models/`)
Run the setup checklist script:
```powershell
.\scripts\setup-tools.ps1
```
Drop portable Windows binaries into `bin/`:
- `ffmpeg.exe` & `ffprobe.exe`
- `yt-dlp.exe`
- `whisper-cli.exe` (+ its bundled CUDA/Vulkan DLLs from the official `whisper.cpp` release zip)

Drop one or more GGML `.bin` models (e.g., `ggml-medium.bin`, `ggml-large-v3-turbo-q5_0.bin`) into `data/models/`.

## Quick Start
Launch native Windows desktop app (Tauri v2 + WebView2):
```powershell
.\start.ps1
```
Or run in browser mode (`http://127.0.0.1:8787`):
```powershell
.\start.ps1 -Web
```

## Build & Test
```powershell
cd frontend; npm install; npm run build; cd ..
cargo test --workspace
cargo build --workspace
```
