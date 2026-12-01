import { useEffect, useRef, useState } from "react";
import {
  Cpu,
  FolderOpen,
  PlugZap,
  Save,
  Sparkles,
  Stamp,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import type { AppSettings, SystemProbe, WatermarkConfig } from "../types/api";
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

interface Props {
  open: boolean;
  settings: AppSettings;
  probe: SystemProbe | null;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void>;
}

export function SettingsModal({ open, settings, probe, onClose, onSave }: Props) {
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
  const [err, setErr] = useState<string | null>(null);
  const wmFileRef = useRef<HTMLInputElement | null>(null);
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

  if (!open) return null;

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
              Tool Paths, Whisper &amp; LLM Settings
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Configure portable binaries, Whisper model, AI highlight provider, and default
              watermark.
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
          <InfoBar severity="info" title="Portable Tool & Model Folders">
            <div className="flex items-center gap-1.5">
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span>
                Binaries auto-resolve from{" "}
                <code className="text-[var(--text-primary)]">{probe?.bin_dir ?? "bin/"}</code> or{" "}
                <code className="text-[var(--text-primary)]">PATH</code>. GGML Whisper models live
                in{" "}
                <code className="text-[var(--text-primary)]">
                  {probe?.data_dir ?? "data"}\models
                </code>
                .
              </span>
            </div>
          </InfoBar>

          <Expander
            title="Binary Overrides & Whisper Engine"
            subtitle="Auto-detected from bin/ or system PATH unless overridden"
            icon={<Terminal className="h-4 w-4" />}
            defaultOpen={true}
          >
            <div className="space-y-2">
              {(
                [
                  ["ffmpeg_path", "ffmpeg.exe Override", "Video transcoding & 9:16 render"],
                  ["ffprobe_path", "ffprobe.exe Override", "Media dimension & FPS inspection"],
                  ["yt_dlp_path", "yt-dlp.exe Override", "YouTube VOD ingest downloader"],
                  ["whisper_cli_path", "whisper-cli.exe Override", "Local CUDA/CPU speech-to-text"],
                ] as const
              ).map(([key, title, desc]) => (
                <SettingsCard key={key} title={title} description={desc}>
                  <input
                    type="text"
                    value={form[key]}
                    onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                    placeholder="Auto (bin/ or PATH)"
                    className="w-56 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </SettingsCard>
              ))}

              <SettingsCard
                icon={<Cpu className="h-4 w-4" />}
                title="Whisper GGML Model"
                description="Model file in data/models/"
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
                    className="w-56 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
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
                    className="w-56 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                )}
              </SettingsCard>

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
            title="Highlight Discovery LLM (Optional)"
            subtitle={`Provider: ${form.llm_provider}`}
            icon={<Sparkles className="h-4 w-4" />}
            defaultOpen={true}
            headerAction={
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setLlmTestResult(null);
                    setForm((prev) => ({
                      ...prev,
                      llm_provider: "openai_compat",
                      llm_base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
                      llm_model: "gemini-3.8-flash",
                    }));
                  }}
                  className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
                >
                  Use Gemini Preset
                </button>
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
              </div>
            }
          >
            <div className="space-y-2">
              <SettingsCard title="Default Provider" description="Discovery scoring engine">
                <select
                  value={form.llm_provider}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_provider: e.target.value }));
                  }}
                  className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value="heuristic">Offline Heuristic / Heatmap (Free)</option>
                  <option value="ollama">Local Ollama (OpenAI-compat)</option>
                  <option value="openai_compat">BYOK OpenAI-Compatible API</option>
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
                  placeholder="llama3.1:8b / gemini-3.8-flash"
                  className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </SettingsCard>

              <SettingsCard title="LLM Base URL" description="OpenAI-compatible /v1 endpoint">
                <input
                  type="text"
                  value={form.llm_base_url}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_base_url: e.target.value }));
                  }}
                  placeholder="http://127.0.0.1:11434/v1"
                  className="w-60 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </SettingsCard>

              <SettingsCard
                title="API Key"
                description="Leave blank for local Ollama"
              >
                <input
                  type="password"
                  value={form.llm_api_key}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_api_key: e.target.value }));
                  }}
                  placeholder="sk-..."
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
