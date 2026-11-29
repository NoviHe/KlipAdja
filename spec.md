# KlipAdja — Technical Specification (Rust Edition)

**License:** MIT (Clean-Room Open Source)  
**Target Platform:** Windows 11 (x64, NVIDIA RTX GPU / Vulkan / NVENC) with CPU fallback  
**Workspace:** `E:\AI\KlipAdja`

---

## 1. Product Overview & Core Differentiators

**KlipAdja** is a local-first, open-source YouTube-to-Shorts/TikTok/Reels clipping workstation powered by a **Rust** core (`klipadja-core` + `axum` server) wrapped in **Tauri v2** with a **React / TypeScript** studio UI. It is built around four core requirements:

1. **GPU-Accelerated Transcription (No Slow CPU Bottlenecks)**
   - Behind a clean Rust `trait Transcriber`, the default backend (`WhisperCppCli`) runs a prebuilt GPU **`whisper-cli.exe`** (`whisper.cpp` Vulkan or CUDA Windows release) using quantized GGML models (`ggml-small.bin`, `ggml-medium.bin`, `ggml-large-v3-turbo-q5_0.bin`).
   - Avoids needing a local CUDA Toolkit (`nvcc`) install while leveraging the RTX 2060 at full GPU speed (`-ojf` full JSON word/token timestamps, `-pp` live progress parsed into WebSocket events), with automatic CPU fallback only if GPU execution fails.
   - Process isolation guarantees **instant 100% VRAM release** when transcription exits, before `ffmpeg -c:v h264_nvenc` begins rendering.
2. **Interactive Pre-Render Clip Studio**
   - After transcription and clip discovery, the user previews every clip in a live `1080×1920` browser/WebView2 studio *before* invoking FFmpeg render.
   - Users scrub, adjust trim start/end, edit transcript typos, drag crop boxes and split ratios, and preview animated word-level captions in real time.
3. **Facecam-on-Top Split Layout (First-Class Dual-Crop Engine)**
   - Dedicated `facecam_top` layout mode alongside `full_vertical`, `auto_facetrack`, and `blur_fill`.
   - Interactive dual-crop editor overlays two independent boxes (**Top: Facecam** and **Bottom: Gameplay / Main Content**) on a source frame view while rendering a live `1080×1920` composite preview.
   - Configurable split ratio (`20%–60%`, default `35%` top / `65%` bottom), optional divider bar (`divider_px`, `divider_color`), corner quick-presets, optional auto facecam detection helper (ONNX YuNet via `ort`), per-pane fit modes (`cover` / `contain`), reusable channel presets, and one-click **"Apply Layout to Selected / All Clips"**.
4. **Unlimited ("Infinite") Clips**
   - Zero artificial 10-clip limit.
   - Sliding-window transcript analysis in Rust processes arbitrary-length VODs/podcasts (`max_clips: Option<usize>`, where `None` = Unlimited).
   - Users can create unlimited manual clips from transcript word selections or timeline In/Out markers and enqueue any number of clips into a persistent `tokio` + SQLite batch render queue.

---

## 2. Verified Host Environment & External Tooling (`bin/`)

Measured on the target Windows 11 workstation prior to implementation:

| Component | Measured Status | Notes / Strategy |
| :--- | :--- | :--- |
| **GPU** | `NVIDIA GeForce RTX 2060` (`6144 MiB` VRAM, driver `621.40`) | Supports Vulkan, CUDA runtime, and `h264_nvenc` hardware encoding. |
| **Rust** | `rustc 1.99.1`, `cargo 1.99.1` | Core engine, local HTTP/WS server, and Tauri v2 backend. |
| **Native Tools** | `cmake 4.4.4`, `clang 23.1.3` (`x86_64-pc-windows-msvc`) | Installed on host. |
| **Node.js** | `v24.22.3` | Used for Vite + React + TypeScript frontend (`frontend/`). |
| **Windows Runtimes** | `WebView2` (`True`), `vulkan-1.dll` (`True`) | Tauri v2 WebView2 runtime and Vulkan ICD already present. |
| **nvcc (CUDA Toolkit)** | `NOT FOUND` | Not required when using prebuilt `whisper-cli.exe` (Vulkan/CUDA release). |
| **cl.exe (MSVC Build Tools)** | Not detected on `PATH` / `vswhere` empty | **Important M1 check:** verify `cargo check` linker behavior first and prefer pure-Rust crates where possible before adding C-compiled crates (e.g., evaluate `sqlx` pure-Rust SQLite vs `rusqlite` bundled C build). |
| **ffmpeg / ffprobe** | `NOT FOUND` on `PATH` | Place portable binaries in `bin/ffmpeg.exe` & `bin/ffprobe.exe` (or configure path in Settings / `winget install Gyan.FFmpeg`). |
| **yt-dlp** | `NOT FOUND` on `PATH` | Place `bin/yt-dlp.exe` (or configure path in Settings). |
| **whisper-cli** | `NOT FOUND` on `PATH` | Place prebuilt GPU `bin/whisper-cli.exe` (`whisper.cpp` Vulkan or CUDA Windows release) + GGML models in `data/models/`. |

### Startup Dependency Probe (`GET /api/system/probe`)
- Resolves tools from `Settings` -> `./bin/` -> system `PATH`.
- Reports exact status and versions for:
  - `ffmpeg.exe` + `ffprobe.exe` + `h264_nvenc` probe result (falls back to `libx264` if NVENC probe fails).
  - `yt-dlp.exe` version.
  - `whisper-cli.exe` availability + detected GPU (`RTX 2060` / Vulkan readiness) + installed GGML models in `data/models/`.
  - Optional future feature flag: in-process `whisper-rs` crate can be added behind a Cargo feature flag if CUDA/Vulkan SDK + MSVC Build Tools are installed later.

---

## 3. Rust Architecture & Workspace Layout

**Chosen Stack:** **Rust Cargo Workspace (`klipadja-core` + `klipadja-server`) + Tauri v2 desktop wrapper + React / TypeScript / Vite / Tailwind CSS UI + SQLite**.  
**Reason:** It runs natively on Windows via the already-installed WebView2 runtime, keeps all media orchestration, layout math, subtitle generation, and job scheduling in fast memory-safe Rust, and embeds a local `axum` HTTP Range server (`127.0.0.1`) so instant `<video>` seeking works identically in Tauri and browser dev mode.

```mermaid
flowchart LR
    UI["Tauri v2 WebView2 / React Studio UI"] -->|REST + HTTP Range Video| Server["axum Server (klipadja-server)"]
    UI <-->|WebSocket Progress| Server
    Server --> Core["klipadja-core (Pure Rust Logic)"]
    Server --> DB["SQLite Database"]
    Server --> Queue["Tokio Job Worker Queue"]
    Queue --> Ingest["yt-dlp.exe + ffprobe.exe"]
    Queue --> Whisper["whisper-cli.exe (GPU Vulkan/CUDA)"]
    Queue --> Highlights["Sliding-Window Scorer (Heuristic / LLM)"]
    Queue --> Render["ffmpeg.exe (h264_nvenc + ASS)"]
    Ingest --> Storage["data/projects Storage"]
    Whisper --> Storage
    Render --> Storage
```

### Cargo Workspace & Repository Layout
```text
E:\AI\KlipAdja\
├── spec.md
├── Cargo.toml                   # Workspace root (resolver = "2")
├── crates/
│   ├── klipadja-core/           # Pure Rust, zero-side-effect domain logic + unit tests
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── models.rs        # Serde structs: LayoutConfig, CaptionConfig, Clip, Transcript
│   │       ├── layout_math.rs   # Normalized->pixel & even rounding math
│   │       ├── subtitles.rs     # Pure .ass generator (word timestamps + active highlight)
│   │       ├── ffmpeg_cmd.rs    # Pure filter_complex & NVENC/x264 command builder
│   │       ├── highlights.rs    # Sliding-window chunker, IoU dedup, offline heuristic
│   │       └── facetrack.rs     # Feature-gated ("facetrack") YuNet ONNX + EMA smoothing
│   └── klipadja-server/         # Axum REST/WS server, SQLite, tokio process workers
│       ├── Cargo.toml
│       └── src/
│           ├── main.rs
│           ├── config.rs        # bin/ path resolution, settings, hardware probe
│           ├── db.rs            # SQLite schema & queries
│           ├── routes/          # system, projects, clips, presets, render, media, ws
│           └── workers/
│               ├── ingest.rs    # yt-dlp + ffprobe runner
│               ├── transcribe.rs# Transcriber trait + WhisperCppCli (-ojf, -pp)
│               ├── llm.rs       # reqwest Ollama / BYOK LLM clients
│               ├── render.rs    # ffmpeg -progress pipe:1 runner + job cancellation
│               └── queue.rs     # Persistent tokio job queue
├── src-tauri/                   # Tauri v2 native Windows desktop shell (spawns/embeds server)
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── src/main.rs
├── frontend/                    # React + TypeScript + Vite + Tailwind Studio UI
│   ├── package.json
│   └── src/
│       ├── api/                 # Typed REST + WebSocket client
│       ├── components/
│       │   ├── ProjectIngest.tsx
│       │   ├── ClipList.tsx     # Unlimited clips list + bulk actions
│       │   ├── StudioPlayer.tsx # Live 9:16 pre-render compositor + safe zones
│       │   ├── DualCropEditor.tsx # Facecam-on-Top interactive source overlay
│       │   ├── TranscriptEditor.tsx # Clickable word timestamps + inline edit
│       │   ├── CaptionStylePanel.tsx
│       │   └── RenderQueueDrawer.tsx
│       └── types/
├── bin/                         # Portable tools (ffmpeg.exe, ffprobe.exe, yt-dlp.exe, whisper-cli.exe)
└── data/
    ├── models/                  # GGML whisper models + optional yunet.onnx
    └── projects/                # Per-project media, transcript.json, renders/
```

### 6 GB VRAM Lifecycle Rules (RTX 2060)
- **Single Heavy GPU Job at a Time:** Transcription (`whisper-cli.exe`) and NVENC rendering (`ffmpeg.exe`) are serialized across GPU-heavy workers (or concurrency = 1 for NVENC queue).
- **Zero Residual VRAM:** Because `whisper-cli.exe` runs as an external child process, Windows/driver reclaims 100% of its VRAM immediately on exit—even on cancellation or crash.
- **Model Sizing for 6144 MiB VRAM:** Default to `ggml-medium.bin` or `ggml-large-v3-turbo-q5_0.bin` so GPU transcription leaves comfortable headroom alongside desktop WDDM allocations.

---

## 4. End-to-End Pipeline Specification

### Stage 1: Ingest (`workers/ingest.rs`)
- **Sources:**
  - **YouTube URL via `yt-dlp.exe`:** Downloads best H.264/MP4 + AAC (or remuxes compatible streams to MP4 for instant `<video>` seeking) and `--write-info-json` to capture title, duration, chapters, and YouTube **"Most Replayed" heatmap** (`heatmap` array when present).
  - **Local File Import:** Accepts local path directly (zero duplicate copy if already MP4/H.264, or fast remux/proxy if MKV/WEBM).
- **Inspection:** Runs `ffprobe.exe -v quiet -print_format json -show_format -show_streams` to record `width`, `height`, `fps`, `duration_sec`, `video_codec`, `audio_codec`.
- **Browser Streaming:** `GET /api/projects/{id}/media` uses `tokio::fs::File` + HTTP `Range` (`206 Partial Content`) so scrubbing multi-hour VODs is instant.

### Stage 2: GPU Transcription (`workers/transcribe.rs`)
- **Rust Abstraction:**
  ```rust
  #[async_trait]
  pub trait Transcriber: Send + Sync {
      async fn transcribe(
          &self,
          audio_path: &Path,
          opts: &TranscribeOptions,
          on_progress: ProgressCallback,
      ) -> Result<Transcript>;
  }
  ```
- **Default `WhisperCppCli` Implementation:**
  1. Extracts 16 kHz mono WAV via `ffmpeg.exe -vn -acodec pcm_s16le -ar 16000 -ac 1` into `data/projects/{id}/audio_16k.wav`.
  2. Spawns `whisper-cli.exe -m <model_path> -f audio_16k.wav -ojf -pp -l <lang>` (adds `-ng` only if CPU fallback is selected).
  3. Parses stderr/stdout progress percentages (`-pp`) and streams updates to `/ws/jobs`.
  4. Normalizes `-ojf` token timestamps into KlipAdja's canonical `transcript.json` (`segments[]` containing `words[{ word, start, end, probability }]`) and caches it on disk.

### Stage 3: Unlimited Highlight Discovery & Manual Clipping (`klipadja-core::highlights`, `workers/llm.rs`)
- **Zero 10-Clip Ceiling:** `max_clips: Option<usize>` defaults to `None` (**Unlimited**).
- **Sliding-Window Chunker:**
  - Splits `transcript.json` into `600s` windows with `60s` overlap so long streams never exceed LLM context limits.
  - Merges/deduplicates overlapping candidate intervals when IoU > `0.55`, keeping the higher-scored clip.
- **Pluggable Discovery Providers:**
  1. **Offline Free Heuristic:** Combines YouTube heatmap peaks (if available) + FFmpeg audio RMS energy spikes and snaps boundaries to nearest sentence boundaries from `transcript.json` within `[min_sec, max_sec]` (default `20s–90s`).
  2. **Local LLM (Ollama / OpenAI-compatible endpoint via `reqwest`):** Sends windowed timestamped transcript; deserializes strict JSON array.
  3. **BYOK Cloud LLM (Gemini / OpenAI / Anthropic / Groq / OpenRouter via `reqwest`):** Uses user-supplied API key stored locally.
- **Manual Infinite Clipping:** User selects any word span in `TranscriptEditor` or sets timeline In/Out markers and clicks **"+ Add Clip"** without limit.

### Stage 4: Interactive Pre-Render Clip Studio & Layout Engine
- **Normalized Coordinate System:** All crops use `[0.0, 1.0]` normalized rectangles `{ x, y, w, h }` relative to `(src_w, src_h)` so layouts stay identical across 720p, 1080p, 1440p, and 4K sources.
- **Virtual Output Canvas:** `1080 × 1920` (9:16), configurable `30` or `60` fps.
- **Supported Layout Modes:**
  1. **`facecam_top` (Default Priority):**
     - **Top Pane (`top_crop`):** Facecam region rendered into `1080 × top_h_out` where `top_h_out = even_round(1920 * split_ratio)`.
     - **Divider (optional):** Horizontal bar of `divider_px` (`0–16` even pixels) in `divider_color`.
     - **Bottom Pane (`bottom_crop`):** Gameplay/main content rendered into `1080 × (1920 - top_h_out - divider_px)`.
     - **Studio Controls:** Interactive `DualCropEditor` (draggable/resizable **Top: Facecam** and **Bottom: Main** boxes over source frame), split-ratio slider (`0.20–0.60`, default `0.35`), corner quick-presets (`Top-Left`, `Top-Right`, `Bottom-Left`, `Bottom-Right`, `Center Cam`), optional **"Detect Facecam"** helper (`ort` YuNet ONNX on sampled frames, feature-gated for M5/optional M3), per-pane fit (`cover` vs `contain`), **"Apply Layout to Selected / All Clips"**, and save/load channel layout preset.
  2. **`full_vertical`:** Single movable 9:16 crop box (`1080 × 1920`).
  3. **`auto_facetrack` (Feature-gated `facetrack`):** Samples faces across clip frames via `ort` + YuNet `.onnx` (~230 KB, pure Rust runtime, no OpenCV/Python), smooths X-center with EMA + deadzone.
  4. **`blur_fill`:** Centered main content over Gaussian-blurred `1080 × 1920` background.
- **Pre-Render Live Preview & Caption Editor:**
  - Single `<video>` source drives live CSS/Canvas 9:16 viewport composition synced via `requestVideoFrameCallback` (fallback `requestAnimationFrame`), with platform safe-zone overlays (Shorts / TikTok / Reels).
  - **Editable Transcript Tokens:** Click any word to seek; inline edit fixes ASR typos in `clips.words_override_json` before `.ass` export.
  - **Caption Style Controls:** Font family, size, primary/highlight/outline colors, outline width, active-word scale pop, vertical `y_percent`, `max_words_per_line` (`1–5`), uppercase toggle.

### Stage 5: FFmpeg Render Pipeline & Batch Queue (`klipadja-core::ffmpeg_cmd`, `subtitles`, `workers/render.rs`)
- **Deterministic Pixel Math (`klipadja-core::layout_math`):**
  - Clamps normalized crops strictly within `[0, src_w]` and `[0, src_h]`.
  - Forces even dimensions (`val & !1`) for `yuv420p` compatibility.
  - Guarantees `top_h_out + divider_px + bottom_h_out == 1920` with all values even.
- **Concrete `facecam_top` FFmpeg `filter_complex` (`cover` mode, `divider_px > 0`):**
  ```text
  [0:v]trim=start={start}:end={end},setpts=PTS-STARTPTS,split=2[v_top_src][v_bot_src];
  [v_top_src]crop={top_w}:{top_h_src}:{top_x}:{top_y},scale=1080:{top_h_out}:force_original_aspect_ratio=increase,crop=1080:{top_h_out},setsar=1[v_top];
  [v_bot_src]crop={bot_w}:{bot_h_src}:{bot_x}:{bot_y},scale=1080:{bot_h_out}:force_original_aspect_ratio=increase,crop=1080:{bot_h_out},setsar=1[v_bot];
  color=c={divider_color}:s=1080x{divider_px}:r={fps}[v_div];
  [v_top][v_div][v_bot]vstack=inputs=3:shortest=1[v_stack];
  [v_stack]ass='{escaped_ass_path}'[v_out]
  ```
  - If `divider_px == 0`, omits `color` and uses `[v_top][v_bot]vstack=inputs=2[v_stack]`.
  - If pane `fit == Contain`, uses `scale=1080:{pane_h}:force_original_aspect_ratio=decrease,pad=1080:{pane_h}:(ow-iw)/2:(oh-ih)/2:black`.
  - Audio chain: `[0:a]atrim=start={start}:end={end},asetpts=PTS-STARTPTS[a_out]` (optional `loudnorm=I=-14:TP=-1.5:LRA=11`).
- **ASS Subtitle Generation (`klipadja-core::subtitles`):**
  - Emits `PlayResX: 1080`, `PlayResY: 1920` `.ass` file with clip-relative timestamps (`word_ts - clip_start_sec`) and per-word highlight/scale override tags matching the browser preview.
- **Encoder Selection:**
  - Primary (RTX 2060): `-c:v h264_nvenc -preset p4 -cq 20 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart`.
  - Fallback (if NVENC probe fails): `-c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart`.
- **Persistent Batch Queue:** Processes unlimited queued clips sequentially, parses `-progress pipe:1` (`out_time_us`), supports cancel/retry, and saves MP4s to `data/projects/{id}/renders/{index:03}_{slug}.mp4`.

---

## 5. Data Model (SQLite Schema & Serde JSON)

### SQLite Tables
1. **`projects`**: `id` (TEXT PK), `title` (TEXT), `source_type` (`youtube` | `local`), `source_url` (TEXT NULL), `media_path` (TEXT), `width` (INTEGER), `height` (INTEGER), `fps` (REAL), `duration_sec` (REAL), `heatmap_json` (TEXT NULL), `transcript_path` (TEXT NULL), `status` (TEXT), `created_at` (TEXT).
2. **`clips`**: `id` (TEXT PK), `project_id` (TEXT FK), `order_index` (INTEGER), `title` (TEXT), `start_sec` (REAL), `end_sec` (REAL), `hook_score` (REAL NULL), `reason` (TEXT NULL), `source` (`ai` | `heatmap` | `manual`), `layout_config_json` (TEXT), `caption_config_json` (TEXT), `words_override_json` (TEXT NULL), `render_status` (`idle` | `queued` | `rendering` | `done` | `error`), `render_path` (TEXT NULL), `created_at` (TEXT).
3. **`layout_presets`**: `id` (TEXT PK), `name` (TEXT), `layout_config_json` (TEXT), `created_at` (TEXT).
4. **`caption_presets`**: `id` (TEXT PK), `name` (TEXT), `caption_config_json` (TEXT), `created_at` (TEXT).
5. **`jobs`**: `id` (TEXT PK), `project_id` (TEXT FK), `clip_id` (TEXT NULL), `type` (`ingest` | `transcribe` | `highlights` | `render`), `status` (`queued` | `running` | `done` | `error` | `cancelled`), `progress` (REAL), `message` (TEXT NULL), `error` (TEXT NULL), `created_at` (TEXT), `updated_at` (TEXT).

### JSON Schemas (`serde` serialized)
**`layout_config` (`facecam_top` example):**
```json
{
  "mode": "facecam_top",
  "output_width": 1080,
  "output_height": 1920,
  "fps": 30,
  "split_ratio": 0.35,
  "divider_px": 4,
  "divider_color": "#111111",
  "top_fit": "cover",
  "bottom_fit": "cover",
  "top_crop": { "x": 0.72, "y": 0.62, "w": 0.25, "h": 0.33 },
  "bottom_crop": { "x": 0.18, "y": 0.0, "w": 0.64, "h": 1.0 }
}
```

**`caption_config` example:**
```json
{
  "enabled": true,
  "font_family": "Montserrat",
  "font_size": 68,
  "primary_color": "#FFFFFF",
  "highlight_color": "#FFE600",
  "outline_color": "#000000",
  "outline_width": 6,
  "active_scale_pct": 112,
  "y_percent": 72,
  "max_words_per_line": 3,
  "uppercase": true
}
```

---

## 6. REST API & WebSocket Contract

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/system/probe` | `GET` | Return GPU/Vulkan readiness, FFmpeg/NVENC check, `yt-dlp.exe`, `whisper-cli.exe`, models, and paths. |
| `/api/settings` | `GET` / `PUT` | Configure binary paths (`bin/` overrides), Whisper GGML model, LLM provider/API keys, default FPS. |
| `/api/projects` | `GET` / `POST` | List projects or ingest YouTube URL / local file path. |
| `/api/projects/{id}` | `GET` / `DELETE` | Fetch project metadata, transcript summary, clips, or delete project & files. |
| `/api/projects/{id}/media` | `GET` | Stream source video with HTTP `Range` (`206`) support. |
| `/api/projects/{id}/transcribe` | `POST` | Enqueue GPU `whisper-cli.exe` transcription (`model`, `language`, `use_gpu`). |
| `/api/projects/{id}/highlights` | `POST` | Run highlight discovery (`provider`, `min_sec`, `max_sec`, `max_clips: null` for unlimited). |
| `/api/projects/{id}/detect-facecam` | `POST` | Sample frames via `ffmpeg` + YuNet ONNX to suggest `top_crop`. |
| `/api/projects/{id}/clips` | `POST` | Manually create a new clip (`start_sec`, `end_sec`, `title`). |
| `/api/clips/{clip_id}` | `PATCH` / `DELETE` | Update trim bounds, title, `layout_config`, `caption_config`, or `words_override`. |
| `/api/projects/{id}/clips/apply-layout` | `POST` | Bulk-apply `layout_config` (and optionally `caption_config`) to selected or all clips. |
| `/api/presets/layouts` | `GET` / `POST` / `DELETE` | Manage saved channel layout presets. |
| `/api/presets/captions` | `GET` / `POST` / `DELETE` | Manage saved caption style presets. |
| `/api/render/enqueue` | `POST` | Enqueue one clip, selected clips, or all clips (`unlimited` batch). |
| `/api/jobs/{job_id}/cancel` | `POST` | Cancel queued/running job (terminates child `whisper-cli.exe` or `ffmpeg.exe`). |
| `/api/clips/{clip_id}/render-file` | `GET` | Download or preview rendered MP4 file. |
| `/ws/jobs` | `WS` | Live JSON updates: `{ job_id, project_id, clip_id, type, status, progress, message, eta_sec }`. |

---

## 7. Verification Strategy & Edge Cases

### Toolchain Gate (First Step of Milestone 1)
- Verify `cargo check` compiles and links cleanly on this host (`rustc 1.99.1`, `clang 23.1.3`, `cl.exe` absent from `PATH`), locking in SQLite/HTTP crate choices that build reliably without Visual Studio Build Tools surprises.

### Pure Rust Unit Tests (`cargo test -p klipadja-core`)
- `layout_math`: Normalized `[0..1]` -> pixel crop clamping across 16:9, 21:9, and 4:3 inputs; even-pixel enforcement (`val & !1`); invariant `top_h_out + divider_px + bottom_h_out == 1920`.
- `ffmpeg_cmd`: Exact `filter_complex` output for `facecam_top` (divider on/off, `cover` vs `contain`), `full_vertical`, `blur_fill`, and Windows `.ass` path escaping (`C\:/...`).
- `subtitles`: Clip-relative timestamp shifting, `max_words_per_line` grouping, empty/punctuation tokens, valid `.ass` dialogue syntax.
- `highlights`: Sliding-window chunk overlap + IoU deduplication, proving `max_clips: None` preserves >10 non-overlapping clips.

### Hardware Smoke Tests (RTX 2060 Workstation)
- **`whisper-cli.exe` GPU Smoke Test:** Transcribe a short test WAV on RTX 2060 (Vulkan/CUDA release), verify `-ojf` JSON word timestamps and process exit (0 residual VRAM).
- **`ffmpeg.exe` NVENC Smoke Test:** Generate a synthetic `1920×1080` testsrc, execute the `facecam_top` `filter_complex` with `-c:v h264_nvenc`, and verify with `ffprobe` (`1080×1920`, `h264`, `yuv420p`, exact duration).

### End-to-End Acceptance Criteria
1. Ingest a YouTube URL or local 1080p gaming/podcast MP4 and scrub smoothly in the Studio UI.
2. GPU transcription via `whisper-cli.exe` completes quickly on RTX 2060, populates clickable word-level transcript, and exits cleanly.
3. Highlight discovery (`Unlimited`) + manual additions produce >10 clips with zero cap errors.
4. User configures `facecam_top` (top facecam + bottom gameplay + split ratio), previews live 9:16 video + captions before render, clicks **"Apply Layout to All Clips"**, and sees every target clip update.
5. Batch render queue exports all selected clips via `h264_nvenc` with burned-in word-highlighted `.ass` captions matching the pre-render preview.

---

## 8. Implementation Milestones (Rust + Tauri v2)

- **Milestone 1 — Cargo Workspace, Linker Check, Probe & Ingest:** Initialize `Cargo.toml` workspace (`klipadja-core`, `klipadja-server`), verify Windows linking, SQLite schema, `/api/system/probe`, `yt-dlp.exe`/`ffprobe.exe` ingest, HTTP Range streaming, and React/Vite UI shell.
- **Milestone 2 — GPU `whisper-cli` Transcription & Unlimited Clips:** `Transcriber` trait + `WhisperCppCli` (`-ojf`, `-pp`), cached `transcript.json`, sliding-window highlight scorer + offline heuristic + LLM clients, unlimited manual clip creation, clickable transcript editor.
- **Milestone 3 — Pre-Render Studio & Facecam-on-Top:** Live 9:16 `StudioPlayer`, interactive `DualCropEditor` (`facecam_top`, split slider, corner presets, Apply-to-All), live caption preview & platform safe-zone overlays.
- **Milestone 4 — FFmpeg NVENC Render Queue & Presets:** Pure `layout_math.rs`, `subtitles.rs` (`.ass`), `ffmpeg_cmd.rs` (`h264_nvenc` / `libx264`), persistent `tokio` render queue with `-progress pipe:1`, layout & caption presets CRUD.
- **Milestone 5 — Tauri v2 Desktop App & Advanced Layouts:** Tauri v2 wrapper (`src-tauri/`) with WebView2 + embedded `axum` server, ONNX YuNet (`ort`) facecam detection & `auto_facetrack` EMA smoothing, `blur_fill`, `full_vertical`.
