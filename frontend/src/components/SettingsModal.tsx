import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderOpen,
  PlugZap,
  RefreshCw,
  Save,
  Sparkles,
  Stamp,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import type {
  AppSettings,
  SystemProbe,
  ToolDownloadProgress,
  ToolsUpdateCheckResponse,
  ToolUpdateItem,
  WatermarkConfig,
} from "../types/api";
import { api } from "../api/client";
import { Expander, InfoBar, SettingsCard, ToggleSwitch } from "./ui";

const DEFAULT_WATERMARK: WatermarkConfig = {
  enabled: false,
  kind: "text",
  text: "@KlipAdja",
  image_path: "",
  position: "top_right",
  opacity: 0.75,
  scale_pct: 18,
  margin_px: 36,
};

const MODEL_CATALOG = [
  {
    id: "model_whisper_base",
    label: "Whisper Base Q5",
    sizeHint: "~57 MB",
    filename: "ggml-base-q5_1.bin",
    kind: "whisper" as const,
  },
  {
    id: "model_whisper_small",
    label: "Whisper Small Q5",
    sizeHint: "~181 MB",
    filename: "ggml-small-q5_1.bin",
    kind: "whisper" as const,
  },
  {
    id: "model_whisper_medium",
    label: "Whisper Medium Q5",
    sizeHint: "~514 MB",
    filename: "ggml-medium-q5_0.bin",
    kind: "whisper" as const,
  },
  {
    id: "model_whisper_large_v3_turbo",
    label: "Whisper Large-v3-Turbo Q5",
    sizeHint: "~547 MB",
    filename: "ggml-large-v3-turbo-q5_0.bin",
    kind: "whisper" as const,
  },
  {
    id: "model_face_yunet",
    label: "YuNet Face Detection ONNX",
    sizeHint: "0.2 MB",
    filename: "face_detection_yunet_2023mar.onnx",
    kind: "face" as const,
  },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface Props {
  open: boolean;
  settings: AppSettings;
  probe: SystemProbe | null;
  toolUpdates: ToolsUpdateCheckResponse | null;
  checkingUpdates: boolean;
  onCheckToolUpdates: () => Promise<void>;
  onRefreshProbe: () => Promise<void>;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void>;
}

export function SettingsModal({
  open,
  settings,
  probe,
  toolUpdates,
  checkingUpdates,
  onCheckToolUpdates,
  onRefreshProbe,
  onClose,
  onSave,
}: Props) {
  const [form, setForm] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<{
    ok: boolean;
    status_code: number | null;
    latency_ms: number;
    reply_preview: string | null;
    error: string | null;
  } | null>(null);
  const [downloads, setDownloads] = useState<Record<string, ToolDownloadProgress>>({});
  const [showCustomPaths, setShowCustomPaths] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const wmFileRef = useRef<HTMLInputElement | null>(null);
  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const wm: WatermarkConfig = { ...DEFAULT_WATERMARK, ...(form.default_watermark ?? {}) };

  useEffect(() => {
    setForm(settings);
    setLlmTestResult(null);
    setErr(null);
  }, [settings, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const pollDownloads = useCallback(async () => {
    try {
      const map = await api.getToolDownloads();
      setDownloads(map);

      const nextActive = new Set<string>();
      let completedAny = false;
      for (const [id, item] of Object.entries(map)) {
        if (item.status === "downloading" || item.status === "extracting") {
          nextActive.add(id);
        } else if (item.status === "done" && prevActiveIdsRef.current.has(id)) {
          completedAny = true;
        }
      }
      prevActiveIdsRef.current = nextActive;

      if (completedAny) {
        await onRefreshProbe();
        await onCheckToolUpdates();
      }
    } catch {
      // ignore polling error
    }
  }, [onRefreshProbe, onCheckToolUpdates]);

  useEffect(() => {
    if (!open) return;
    void pollDownloads();
  }, [open, pollDownloads]);

  const hasActiveDownloads = Object.values(downloads).some(
    (d) => d.status === "downloading" || d.status === "extracting"
  );

  useEffect(() => {
    if (!open || !hasActiveDownloads) return;
    const id = window.setInterval(() => {
      void pollDownloads();
    }, 600);
    return () => window.clearInterval(id);
  }, [open, hasActiveDownloads, pollDownloads]);

  useEffect(() => {
    if (!probe || probe.whisper_models.length === 0) return;
    setForm((prev) =>
      probe.whisper_models.includes(prev.whisper_model)
        ? prev
        : { ...prev, whisper_model: probe.whisper_models[0] }
    );
  }, [probe]);

  if (!open) return null;

  const handleInstall = async (id: string) => {
    setErr(null);
    try {
      const progress = await api.installTool(id);
      prevActiveIdsRef.current.add(id);
      setDownloads((prev) => ({ ...prev, [id]: progress }));
    } catch (error) {
      setErr(error instanceof Error ? error.message : `Failed to start download for ${id}`);
    }
  };

  const handleInstallMissing = async () => {
    const missingIds: string[] = [];
    if (!probe?.ffmpeg.available || !probe?.ffprobe.available) missingIds.push("ffmpeg");
    if (!probe?.yt_dlp.available) missingIds.push("yt_dlp");
    if (!probe?.whisper_cli.available) missingIds.push("whisper_cli");
    if (!(probe?.face_models ?? []).includes("face_detection_yunet_2023mar.onnx")) {
      missingIds.push("model_face_yunet");
    }
    for (const id of missingIds) {
      await handleInstall(id);
    }
  };

  const handleBrowse = async (
    key: "ffmpeg_path" | "ffprobe_path" | "yt_dlp_path" | "whisper_cli_path",
    title: string
  ) => {
    try {
      const res = await api.pickFile({ title });
      if (res.path) {
        setForm((prev) => ({ ...prev, [key]: res.path ?? "" }));
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Failed to open file picker");
    }
  };

  const findUpdateItem = (id: string): ToolUpdateItem | undefined =>
    toolUpdates?.tools.find((t) => t.id === id);

  const renderProgress = (dl: ToolDownloadProgress | undefined) => {
    if (!dl) return null;
    if (dl.status === "error") {
      return (
        <div
          style={{ color: "var(--status-error)" }}
          className="mt-1.5 text-[11px] break-words"
        >
          Error: {dl.error ?? "Download failed"}
        </div>
      );
    }
    if (dl.status === "done") {
      return (
        <div
          style={{ color: "var(--status-success)" }}
          className="mt-1.5 text-[11px]"
        >
          {dl.message ?? "Installed"}
        </div>
      );
    }
    const pct = Math.max(0, Math.min(100, Math.round(dl.progress)));
    return (
      <div className="mt-2 space-y-1">
        <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
          <span>{dl.message ?? (dl.status === "extracting" ? "Extracting..." : "Downloading...")}</span>
          <span className="tabular-nums">
            {dl.status === "extracting"
              ? "Extracting"
              : `${pct}%${dl.total_bytes ? ` · ${formatBytes(dl.downloaded_bytes)} / ${formatBytes(dl.total_bytes)}` : dl.downloaded_bytes > 0 ? ` · ${formatBytes(dl.downloaded_bytes)}` : ""}`}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--control-bg)]">
          <div
            style={{
              width: `${dl.status === "extracting" ? 100 : pct}%`,
              backgroundColor: "var(--accent-primary)",
            }}
            className="h-full transition-all duration-200"
          />
        </div>
      </div>
    );
  };

  const statusBadge = (
    installed: boolean,
    label: string,
    updateAvailable: boolean
  ) => {
    if (installed && updateAvailable) {
      return (
        <span
          style={{
            backgroundColor: "var(--status-warning-bg)",
            borderColor: "var(--status-warning-border)",
            color: "var(--status-warning)",
          }}
          className="rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium"
        >
          {label}
        </span>
      );
    }
    if (installed) {
      return (
        <span
          style={{
            backgroundColor: "var(--status-success-bg)",
            borderColor: "var(--status-success-border)",
            color: "var(--status-success)",
          }}
          className="rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium"
        >
          {label}
        </span>
      );
    }
    return (
      <span
        style={{
          backgroundColor: "var(--status-error-bg)",
          borderColor: "var(--status-error-border)",
          color: "var(--status-error)",
        }}
        className="rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium"
      >
        Missing
      </span>
    );
  };

  const ffmpegUpd = findUpdateItem("ffmpeg");
  const ytUpd = findUpdateItem("yt_dlp");
  const whisperCpuUpd = findUpdateItem("whisper_cli");
  const whisperCudaUpd = findUpdateItem("whisper_cli_cuda");

  const missingToolCount =
    (probe?.ffmpeg.available && probe?.ffprobe.available ? 0 : 1) +
    (probe?.yt_dlp.available ? 0 : 1) +
    (probe?.whisper_cli.available ? 0 : 1) +
    ((probe?.face_models ?? []).includes("face_detection_yunet_2023mar.onnx") ? 0 : 1);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      await onSave(form);
      onClose();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const ffmpegInstalled = Boolean(probe?.ffmpeg.available && probe?.ffprobe.available);
  const ytInstalled = Boolean(probe?.yt_dlp.available);
  const whisperInstalled = Boolean(probe?.whisper_cli.available);
  const whisperDl =
    downloads["whisper_cli_cuda"] &&
    (downloads["whisper_cli_cuda"].status === "downloading" ||
      downloads["whisper_cli_cuda"].status === "extracting")
      ? downloads["whisper_cli_cuda"]
      : downloads["whisper_cli"] ?? downloads["whisper_cli_cuda"];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[8px] border border-[var(--stroke-strong)] bg-[var(--layer-default)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--stroke-divider)] bg-[var(--layer-alt)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Setup Tools, Whisper &amp; LLM Settings
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Download runtime &amp; AI models langsung ke sebelah aplikasi, cek update, dan atur
              provider LLM/watermark.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="rounded-[4px] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-5 text-xs">
          <InfoBar severity="info" title="Lokasi Portable (Zero AppData)">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Tools di <code className="text-[var(--text-primary)]">{probe?.bin_dir ?? "bin/"}</code>{" "}
                  · Models di{" "}
                  <code className="text-[var(--text-primary)]">
                    {probe?.data_dir ?? "data"}\models
                  </code>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void api.openFolder("bin")}
                  className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
                >
                  Open bin/
                </button>
                <button
                  type="button"
                  onClick={() => void api.openFolder("models")}
                  className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
                >
                  Open models/
                </button>
              </div>
            </div>
          </InfoBar>

          <Expander
            title="Setup Tools & Runtime (1-Click Download)"
            subtitle={`${3 - ((ffmpegInstalled ? 0 : 1) + (ytInstalled ? 0 : 1) + (whisperInstalled ? 0 : 1))}/3 tools ready`}
            icon={<Terminal className="h-4 w-4" />}
            defaultOpen={true}
            headerAction={
              <div className="flex items-center gap-1.5">
                {missingToolCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleInstallMissing()}
                    style={{
                      backgroundColor: "var(--accent-primary)",
                      color: "var(--accent-text)",
                    }}
                    className="inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                  >
                    <Download className="h-3 w-3" />
                    Install Missing
                  </button>
                )}
                <button
                  type="button"
                  disabled={checkingUpdates}
                  onClick={() => void onCheckToolUpdates()}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${checkingUpdates ? "animate-spin" : ""}`} />
                  {checkingUpdates ? "Checking..." : "Check Updates"}
                </button>
              </div>
            }
          >
            <div className="space-y-2.5">
              {/* FFmpeg & FFprobe */}
              <div className="rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">
                        FFmpeg &amp; FFprobe
                      </span>
                      {statusBadge(
                        ffmpegInstalled,
                        ffmpegUpd?.update_available
                          ? `Update ${ffmpegUpd.installed_version ?? ""} -> ${ffmpegUpd.latest_version ?? ""}`
                          : `Ready${ffmpegUpd?.installed_version ? ` v${ffmpegUpd.installed_version}` : ""}${probe?.ffmpeg.source ? ` · ${probe.ffmpeg.source}` : ""}`,
                        Boolean(ffmpegUpd?.update_available)
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Video transcoding, aspect framing 9:16 &amp; media inspection (GyanD essentials ~114 MB zip).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      downloads["ffmpeg"]?.status === "downloading" ||
                      downloads["ffmpeg"]?.status === "extracting"
                    }
                    onClick={() => void handleInstall("ffmpeg")}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" />
                    {ffmpegUpd?.update_available
                      ? `Update ${ffmpegUpd.latest_version ?? ""}`
                      : ffmpegInstalled
                        ? "Reinstall"
                        : "Download"}
                  </button>
                </div>
                {renderProgress(downloads["ffmpeg"])}
              </div>

              {/* yt-dlp */}
              <div className="rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">yt-dlp</span>
                      {statusBadge(
                        ytInstalled,
                        ytUpd?.update_available
                          ? `Update ${ytUpd.installed_version ?? ""} -> ${ytUpd.latest_version ?? ""}`
                          : `Ready${ytUpd?.installed_version ? ` ${ytUpd.installed_version}` : ""}${probe?.yt_dlp.source ? ` · ${probe.yt_dlp.source}` : ""}`,
                        Boolean(ytUpd?.update_available)
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      YouTube VOD downloader &amp; heatmap ingest (~23 MB exe).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      downloads["yt_dlp"]?.status === "downloading" ||
                      downloads["yt_dlp"]?.status === "extracting"
                    }
                    onClick={() => void handleInstall("yt_dlp")}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" />
                    {ytUpd?.update_available
                      ? `Update ${ytUpd.latest_version ?? ""}`
                      : ytInstalled
                        ? "Reinstall"
                        : "Download"}
                  </button>
                </div>
                {renderProgress(downloads["yt_dlp"])}
              </div>

              {/* whisper-cli */}
              <div className="rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">whisper-cli</span>
                      {statusBadge(
                        whisperInstalled,
                        whisperCudaUpd?.update_available || whisperCpuUpd?.update_available
                          ? `Update -> ${whisperCudaUpd?.latest_version ?? whisperCpuUpd?.latest_version ?? ""}`
                          : `Ready (${probe?.gpu.cuda_backend_present ? "CUDA" : "CPU"}${probe?.whisper_cli.source ? ` · ${probe.whisper_cli.source}` : ""})`,
                        Boolean(whisperCudaUpd?.update_available || whisperCpuUpd?.update_available)
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Cukup file minimal: <code className="text-[var(--text-primary)]">whisper-cli.exe</code> +{" "}
                      <code className="text-[var(--text-primary)]">whisper.dll</code> +{" "}
                      <code className="text-[var(--text-primary)]">ggml*.dll</code> (+ CUDA DLLs jika pakai GPU NVIDIA).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={
                        downloads["whisper_cli"]?.status === "downloading" ||
                        downloads["whisper_cli"]?.status === "extracting"
                      }
                      onClick={() => void handleInstall("whisper_cli")}
                      className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-50"
                    >
                      <Download className="h-3 w-3" />
                      {whisperCpuUpd?.update_available ? "Update CPU" : "CPU (~9 MB)"}
                    </button>
                    <button
                      type="button"
                      disabled={
                        downloads["whisper_cli_cuda"]?.status === "downloading" ||
                        downloads["whisper_cli_cuda"]?.status === "extracting"
                      }
                      onClick={() => void handleInstall("whisper_cli_cuda")}
                      className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-50"
                    >
                      <Download className="h-3 w-3" />
                      {whisperCudaUpd?.update_available ? "Update CUDA" : "CUDA GPU (~700 MB)"}
                    </button>
                  </div>
                </div>
                {renderProgress(whisperDl)}
              </div>

              {/* Optional Manual Path Overrides */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowCustomPaths((v) => !v)}
                  className="text-[11px] font-medium text-[var(--text-secondary)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
                >
                  {showCustomPaths
                    ? "Sembunyikan Custom Path Override"
                    : "Pakai lokasi binary sendiri? Atur Custom Path Override"}
                </button>
                {showCustomPaths && (
                  <div className="mt-2 space-y-2">
                    {(
                      [
                        ["ffmpeg_path", "ffmpeg.exe Override", "Select ffmpeg.exe"],
                        ["ffprobe_path", "ffprobe.exe Override", "Select ffprobe.exe"],
                        ["yt_dlp_path", "yt-dlp.exe Override", "Select yt-dlp.exe"],
                        ["whisper_cli_path", "whisper-cli.exe Override", "Select whisper-cli.exe"],
                      ] as const
                    ).map(([key, title, dialogTitle]) => (
                      <SettingsCard key={key} title={title} description="Kosongkan untuk auto (bin/ atau PATH)">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={form[key]}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            placeholder="Auto (bin/ or PATH)"
                            className="w-48 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleBrowse(key, dialogTitle)}
                            className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
                          >
                            Browse
                          </button>
                        </div>
                      </SettingsCard>
                    ))}
                  </div>
                )}
              </div>

              <SettingsCard
                title="Default Output FPS"
                description="Frame rate for newly created clips"
              >
                <select
                  value={form.default_fps}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, default_fps: Number(e.target.value) }))
                  }
                  className="w-36 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </SettingsCard>
            </div>
          </Expander>

          <Expander
            title="AI Models (Whisper & Face Detection)"
            subtitle={`${probe?.whisper_models.length ?? 0} Whisper · ${probe?.face_models?.length ?? 0} Face ONNX`}
            icon={<Cpu className="h-4 w-4" />}
            defaultOpen={true}
          >
            <div className="space-y-2.5">
              <SettingsCard
                title="Active Whisper Model"
                description="Model yang dipilih default saat Transcribe"
              >
                {probe && probe.whisper_models.length > 0 ? (
                  <select
                    value={
                      probe.whisper_models.includes(form.whisper_model)
                        ? form.whisper_model
                        : probe.whisper_models[0]
                    }
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, whisper_model: e.target.value }))
                    }
                    className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  >
                    {probe.whisper_models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={form.whisper_model}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, whisper_model: e.target.value }))
                    }
                    placeholder="Download salah satu model di bawah"
                    className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                )}
              </SettingsCard>

              <div className="space-y-1.5">
                {MODEL_CATALOG.map((m) => {
                  const installed =
                    m.kind === "whisper"
                      ? Boolean(probe?.whisper_models.includes(m.filename))
                      : Boolean((probe?.face_models ?? []).includes(m.filename));
                  const dl = downloads[m.id];
                  const busy = dl?.status === "downloading" || dl?.status === "extracting";
                  return (
                    <div
                      key={m.id}
                      className="rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] px-3 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[var(--text-primary)]">
                              {m.label}
                            </span>
                            <span className="text-[10px] text-[var(--text-tertiary)]">
                              {m.sizeHint}
                            </span>
                          </div>
                          <div className="truncate text-[10px] text-[var(--text-secondary)]">
                            {m.filename}
                          </div>
                        </div>
                        {installed ? (
                          <span
                            style={{
                              backgroundColor: "var(--status-success-bg)",
                              borderColor: "var(--status-success-border)",
                              color: "var(--status-success)",
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[10px] font-medium"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Installed
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleInstall(m.id)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-50"
                          >
                            <Download className="h-3 w-3" />
                            Download
                          </button>
                        )}
                      </div>
                      {renderProgress(dl)}
                    </div>
                  );
                })}
              </div>
            </div>
          </Expander>

          <Expander
            title="Highlight Discovery LLM (Optional)"
            subtitle={`Provider: ${form.llm_provider}`}
            icon={<Sparkles className="h-4 w-4" />}
            defaultOpen={true}
            headerAction={
              <button
                type="button"
                disabled={testingLlm || form.llm_provider === "heuristic"}
                onClick={() => {
                  setTestingLlm(true);
                  setLlmTestResult(null);
                  void api
                    .testLlmConnection({
                      llm_provider: form.llm_provider,
                      llm_base_url: form.llm_base_url,
                      llm_model: form.llm_model,
                      llm_api_key: form.llm_api_key,
                    })
                    .then((res) => setLlmTestResult(res))
                    .catch((e) =>
                      setLlmTestResult({
                        ok: false,
                        status_code: null,
                        latency_ms: 0,
                        reply_preview: null,
                        error: e instanceof Error ? e.message : "Test request failed",
                      })
                    )
                    .finally(() => setTestingLlm(false));
                }}
                style={{
                  backgroundColor: "var(--status-info-bg)",
                  borderColor: "var(--status-info-border)",
                  color: "var(--status-info)",
                }}
                className="inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1 text-[11px] font-medium hover:opacity-90 disabled:opacity-40"
              >
                <PlugZap className="h-3.5 w-3.5" />
                {testingLlm ? "Testing..." : "Test BYOK / LLM"}
              </button>
            }
          >
            <div className="space-y-2">
              <SettingsCard title="Default Provider" description="Discovery scoring engine">
                <select
                  value={form.llm_provider}
                  onChange={(e) => {
                    const next = e.target.value;
                    setLlmTestResult(null);
                    setForm((prev) => {
                      if (next === "anthropic") {
                        const base = prev.llm_base_url.trim();
                        const shouldSwapUrl =
                          !base ||
                          base.includes("127.0.0.1:11434") ||
                          base.includes("localhost:11434") ||
                          base.includes("generativelanguage.googleapis.com");
                        const m = prev.llm_model.trim().toLowerCase();
                        const shouldSwapModel =
                          !m || m === "llama3.1:8b" || m.startsWith("gemini-");
                        return {
                          ...prev,
                          llm_provider: next,
                          llm_base_url: shouldSwapUrl
                            ? "https://api.anthropic.com/v1"
                            : prev.llm_base_url,
                          llm_model: shouldSwapModel
                            ? "claude-sonnet-4-20250514"
                            : prev.llm_model,
                        };
                      }
                      return { ...prev, llm_provider: next };
                    });
                  }}
                  className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value="heuristic">Offline Heuristic / Heatmap (Free)</option>
                  <option value="ollama">Local Ollama (OpenAI-compat)</option>
                  <option value="openai_compat">BYOK OpenAI-Compatible API</option>
                  <option value="anthropic">Anthropic Claude API (Messages)</option>
                </select>
              </SettingsCard>

              <SettingsCard title="LLM Model" description="Model ID sent to endpoint">
                <input
                  type="text"
                  value={form.llm_model}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_model: e.target.value }));
                  }}
                  placeholder={
                    form.llm_provider === "anthropic"
                      ? "claude-sonnet-4-20250514"
                      : "llama3.1:8b / gemini-3.8-flash"
                  }
                  className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </SettingsCard>

              <SettingsCard
                title="LLM Base URL"
                description={
                  form.llm_provider === "anthropic"
                    ? "Anthropic Messages base (/v1)"
                    : "OpenAI-compatible /v1 endpoint"
                }
              >
                <input
                  type="text"
                  value={form.llm_base_url}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_base_url: e.target.value }));
                  }}
                  placeholder={
                    form.llm_provider === "anthropic"
                      ? "https://api.anthropic.com/v1"
                      : "http://127.0.0.1:11434/v1"
                  }
                  className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </SettingsCard>

              <SettingsCard
                title="API Key"
                description={
                  form.llm_provider === "anthropic"
                    ? "Anthropic x-api-key"
                    : "Leave blank for local Ollama"
                }
              >
                <input
                  type="password"
                  value={form.llm_api_key}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_api_key: e.target.value }));
                  }}
                  placeholder={form.llm_provider === "anthropic" ? "sk-ant-..." : "sk-..."}
                  className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </SettingsCard>

              {llmTestResult && (
                <InfoBar
                  severity={llmTestResult.ok ? "success" : "error"}
                  title={
                    llmTestResult.ok
                      ? `Connected (${llmTestResult.latency_ms}ms)`
                      : `Connection Failed${llmTestResult.status_code ? ` (HTTP ${llmTestResult.status_code})` : ""}`
                  }
                >
                  <span className="break-words">
                    {llmTestResult.ok
                      ? llmTestResult.reply_preview ?? "OK"
                      : llmTestResult.error ?? "Unknown error"}
                  </span>
                </InfoBar>
              )}
            </div>
          </Expander>

          <Expander
            title="Default Watermark (All New Clips)"
            subtitle={wm.enabled ? `${wm.kind} • ${wm.position}` : "Disabled"}
            icon={<Stamp className="h-4 w-4" />}
            defaultOpen={true}
          >
            <div className="space-y-2.5">
              <SettingsCard
                title="Enable Default Watermark"
                description="Automatically applied to newly discovered/created clips"
              >
                <ToggleSwitch
                  checked={wm.enabled}
                  onChange={(checked) =>
                    setForm((prev) => ({
                      ...prev,
                      default_watermark: { ...wm, enabled: checked },
                    }))
                  }
                />
              </SettingsCard>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">Mode</span>
                  <select
                    value={wm.kind}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        default_watermark: { ...wm, kind: e.target.value },
                      }))
                    }
                    className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  >
                    <option value="text">Text Handle</option>
                    <option value="image">Logo PNG</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">Position</span>
                  <select
                    value={wm.position}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        default_watermark: { ...wm, position: e.target.value },
                      }))
                    }
                    className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  >
                    <option value="top_right">Top-Right</option>
                    <option value="top_left">Top-Left</option>
                    <option value="bottom_right">Bottom-Right</option>
                    <option value="bottom_left">Bottom-Left</option>
                    <option value="center">Center</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                    Opacity ({Math.round(wm.opacity * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    value={wm.opacity}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        default_watermark: { ...wm, opacity: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-amber-500"
                  />
                </label>
              </div>

              {wm.kind === "text" ? (
                <input
                  type="text"
                  value={wm.text}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      default_watermark: { ...wm, text: e.target.value },
                    }))
                  }
                  placeholder="@KlipAdja"
                  className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-3 py-1.5 text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] p-2.5">
                  <input
                    ref={wmFileRef}
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.currentTarget.value = "";
                      if (f) {
                        void api
                          .uploadWatermarkImage(f)
                          .then((r) => setForm(r.settings))
                          .catch((err2) =>
                            setErr(err2 instanceof Error ? err2.message : "Upload failed")
                          );
                      }
                    }}
                  />
                  <span className="truncate text-[var(--text-secondary)]">
                    {wm.image_path || "No logo PNG uploaded yet"}
                  </span>
                  <button
                    type="button"
                    onClick={() => wmFileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload Logo
                  </button>
                </div>
              )}
            </div>
          </Expander>
        </div>

        {/* Sticky Footer */}
        <div className="space-y-2 border-t border-[var(--stroke-divider)] bg-[var(--layer-alt)] px-5 py-3">
          {err && (
            <InfoBar severity="error" onDismiss={() => setErr(null)}>
              {err}
            </InfoBar>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{
                backgroundColor: "var(--accent-primary)",
                color: "var(--accent-text)",
              }}
              className="inline-flex items-center gap-1.5 rounded-[4px] px-3.5 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
